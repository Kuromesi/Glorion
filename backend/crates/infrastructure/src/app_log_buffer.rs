use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use application::admin_service::{AppLogProvider, AppLogStats as SvcAppLogStats};
use application::ports::AppLogEntry;
use tracing::field::{Field, Visit};
use tracing::{Event, Subscriber};
use tracing_subscriber::Layer;
use tracing_subscriber::layer::Context;

/// In-memory ring buffer that captures tracing events for the admin log viewer.
#[derive(Clone)]
pub struct AppLogBuffer {
    inner: Arc<Mutex<VecDeque<AppLogEntry>>>,
    capacity: usize,
}

impl AppLogBuffer {
    pub fn new(capacity: usize) -> Self {
        Self {
            inner: Arc::new(Mutex::new(VecDeque::with_capacity(capacity))),
            capacity,
        }
    }

    pub fn entries(
        &self,
        level_filter: Option<&str>,
        search: Option<&str>,
        limit: usize,
    ) -> Vec<AppLogEntry> {
        let guard = self.inner.lock().unwrap();
        guard
            .iter()
            .filter(|e| {
                if let Some(lvl) = level_filter {
                    if !e.level.eq_ignore_ascii_case(lvl) {
                        return false;
                    }
                }
                if let Some(term) = search {
                    let term_lower = term.to_lowercase();
                    if !e.message.to_lowercase().contains(&term_lower)
                        && !e.module.to_lowercase().contains(&term_lower)
                    {
                        return false;
                    }
                }
                true
            })
            .rev()
            .take(limit)
            .cloned()
            .collect()
    }

    pub fn stats(&self) -> AppLogStats {
        let guard = self.inner.lock().unwrap();
        let mut stats = AppLogStats::default();
        for e in guard.iter() {
            match e.level.as_str() {
                "error" => stats.error += 1,
                "warn" => stats.warn += 1,
                "info" => stats.info += 1,
                "debug" => stats.debug += 1,
                _ => {}
            }
        }
        stats
    }

    fn push(&self, entry: AppLogEntry) {
        let mut guard = self.inner.lock().unwrap();
        if guard.len() >= self.capacity {
            guard.pop_front();
        }
        guard.push_back(entry);
    }
}

#[derive(Debug, Clone, Default, serde::Serialize)]
pub struct AppLogStats {
    pub error: u64,
    pub warn: u64,
    pub info: u64,
    pub debug: u64,
}

/// Visitor that extracts the `message` field from a tracing event.
struct MessageVisitor(Option<String>);

impl Visit for MessageVisitor {
    fn record_debug(&mut self, _field: &Field, value: &dyn std::fmt::Debug) {
        if self.0.is_none() {
            self.0 = Some(format!("{:?}", value));
        }
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        if field.name() == "message" {
            self.0 = Some(value.to_string());
        } else if self.0.is_none() {
            self.0 = Some(format!("{}={}", field.name(), value));
        }
    }
}

impl<S: Subscriber> Layer<S> for AppLogBuffer {
    fn on_event(&self, event: &Event<'_>, _ctx: Context<'_, S>) {
        let metadata = event.metadata();
        let level = match *metadata.level() {
            tracing::Level::ERROR => "error",
            tracing::Level::WARN => "warn",
            tracing::Level::INFO => "info",
            tracing::Level::DEBUG => "debug",
            tracing::Level::TRACE => "debug",
        };

        let mut visitor = MessageVisitor(None);
        event.record(&mut visitor);
        let message = visitor.0.unwrap_or_default();

        let module = metadata.module_path().unwrap_or("unknown").to_string();

        self.push(AppLogEntry {
            timestamp: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            level: level.to_string(),
            module,
            message,
        });
    }
}

impl AppLogProvider for AppLogBuffer {
    fn entries(&self, level: Option<&str>, search: Option<&str>, limit: usize) -> Vec<AppLogEntry> {
        self.entries(level, search, limit)
    }

    fn stats(&self) -> SvcAppLogStats {
        let s = self.stats();
        SvcAppLogStats {
            error: s.error,
            warn: s.warn,
            info: s.info,
            debug: s.debug,
        }
    }

    fn clear(&self) {
        let mut guard = self.inner.lock().unwrap();
        guard.clear();
    }
}
