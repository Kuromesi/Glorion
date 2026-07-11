use application::ports::UserActivityRepository;
use domain::error::DomainError;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use uuid::Uuid;

const DEFAULT_TOUCH_INTERVAL: Duration = Duration::from_secs(30);
const TRACKER_CLEANUP_THRESHOLD: usize = 10_000;

/// Coalesces frequent authenticated requests into an occasional last-seen write.
///
/// The timestamp is reserved before the database call, making concurrent
/// requests for one user collapse into one write. A failed write removes that
/// reservation so the next request can retry immediately.
pub struct ActivityTracker {
    repository: Arc<dyn UserActivityRepository>,
    touch_interval: Duration,
    last_touches: Mutex<HashMap<Uuid, Instant>>,
}

impl ActivityTracker {
    pub fn new(repository: Arc<dyn UserActivityRepository>) -> Self {
        Self::with_interval(repository, DEFAULT_TOUCH_INTERVAL)
    }

    fn with_interval(
        repository: Arc<dyn UserActivityRepository>,
        touch_interval: Duration,
    ) -> Self {
        Self {
            repository,
            touch_interval,
            last_touches: Mutex::new(HashMap::new()),
        }
    }

    pub async fn touch(&self, user_id: Uuid) -> Result<(), DomainError> {
        let now = Instant::now();
        let should_write = {
            let mut touches = self
                .last_touches
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if touches.len() >= TRACKER_CLEANUP_THRESHOLD {
                let retention = self.touch_interval.saturating_mul(2);
                touches.retain(|_, touched_at| now.duration_since(*touched_at) < retention);
            }
            match touches.get(&user_id) {
                Some(touched_at) if now.duration_since(*touched_at) < self.touch_interval => false,
                _ => {
                    touches.insert(user_id, now);
                    true
                }
            }
        };

        if !should_write {
            return Ok(());
        }

        if let Err(error) = self.repository.touch_last_seen(user_id).await {
            let mut touches = self
                .last_touches
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if touches.get(&user_id) == Some(&now) {
                touches.remove(&user_id);
            }
            return Err(error);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    struct ActivityRepository {
        calls: AtomicUsize,
        fail_next: AtomicBool,
    }

    #[async_trait]
    impl UserActivityRepository for ActivityRepository {
        async fn touch_last_seen(&self, _user_id: Uuid) -> Result<(), DomainError> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            if self.fail_next.swap(false, Ordering::SeqCst) {
                return Err(DomainError::Internal("activity write failed".into()));
            }
            Ok(())
        }
    }

    fn repository() -> Arc<ActivityRepository> {
        Arc::new(ActivityRepository {
            calls: AtomicUsize::new(0),
            fail_next: AtomicBool::new(false),
        })
    }

    #[tokio::test]
    async fn coalesces_concurrent_and_repeated_touches() {
        let repository = repository();
        let tracker = ActivityTracker::with_interval(repository.clone(), Duration::from_millis(20));
        let user_id = Uuid::new_v4();

        let (first, second, third) = tokio::join!(
            tracker.touch(user_id),
            tracker.touch(user_id),
            tracker.touch(user_id)
        );
        first.unwrap();
        second.unwrap();
        third.unwrap();
        tracker.touch(user_id).await.unwrap();

        assert_eq!(repository.calls.load(Ordering::SeqCst), 1);

        tokio::time::sleep(Duration::from_millis(25)).await;
        tracker.touch(user_id).await.unwrap();
        assert_eq!(repository.calls.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn failed_touch_can_retry_without_waiting_for_throttle() {
        let repository = repository();
        repository.fail_next.store(true, Ordering::SeqCst);
        let tracker = ActivityTracker::with_interval(repository.clone(), Duration::from_secs(60));
        let user_id = Uuid::new_v4();

        assert!(tracker.touch(user_id).await.is_err());
        tracker.touch(user_id).await.unwrap();

        assert_eq!(repository.calls.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn tracks_users_independently() {
        let repository = repository();
        let tracker = ActivityTracker::with_interval(repository.clone(), Duration::from_secs(60));

        tracker.touch(Uuid::new_v4()).await.unwrap();
        tracker.touch(Uuid::new_v4()).await.unwrap();

        assert_eq!(repository.calls.load(Ordering::SeqCst), 2);
    }
}
