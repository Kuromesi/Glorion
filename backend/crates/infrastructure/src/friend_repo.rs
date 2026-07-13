use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::{PgPool, Postgres, Row, Transaction};
use uuid::Uuid;

use application::ports::FriendRepository;
use domain::error::DomainError;
use domain::friend::{
    FeedAction, FeedActor, FeedEvent, FeedTrip, FriendStatus, Friendship, MutualFriend,
    UserSearchResult,
};

pub struct PgFriendRepository {
    pool: PgPool,
}

impl PgFriendRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

const FRIEND_SELECT: &str = "SELECT f.id, f.requester_id, f.addressee_id, f.status::TEXT AS status, f.source, \
            f.created_at, f.updated_at, u.id AS friend_id, u.display_name AS friend_display_name, \
            u.avatar_url AS friend_avatar_url, \
            u.last_seen_at AS friend_last_seen_at, \
            COALESCE(u.last_seen_at > NOW() - INTERVAL '2 minutes', FALSE) AS friend_online, \
            (SELECT COUNT(*)::BIGINT FROM trip_plans tp \
             WHERE tp.deleted_at IS NULL \
               AND (tp.owner_id = $1 OR EXISTS (SELECT 1 FROM plan_members pm WHERE pm.plan_id = tp.id AND pm.user_id = $1 AND pm.status = 'accepted')) \
               AND (tp.owner_id = u.id OR EXISTS (SELECT 1 FROM plan_members pm WHERE pm.plan_id = tp.id AND pm.user_id = u.id AND pm.status = 'accepted'))) AS shared_trips \
     FROM friendships f \
     JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END";

fn map_friend(row: &PgRow) -> Result<Friendship, DomainError> {
    let status: String = row.try_get("status").map_err(crate::map_db_err)?;
    let status = FriendStatus::parse(&status)
        .ok_or_else(|| DomainError::Internal(format!("unknown friendship status: {status}")))?;
    let raw_online = row.try_get("friend_online").map_err(crate::map_db_err)?;
    let raw_last_seen_at = row
        .try_get("friend_last_seen_at")
        .map_err(crate::map_db_err)?;
    let (online, last_seen_at) = visible_presence(status, raw_online, raw_last_seen_at);
    Ok(Friendship {
        id: row.try_get("id").map_err(crate::map_db_err)?,
        requester_id: row.try_get("requester_id").map_err(crate::map_db_err)?,
        addressee_id: row.try_get("addressee_id").map_err(crate::map_db_err)?,
        status,
        source: row.try_get("source").map_err(crate::map_db_err)?,
        created_at: row.try_get("created_at").map_err(crate::map_db_err)?,
        updated_at: row.try_get("updated_at").map_err(crate::map_db_err)?,
        friend_id: row.try_get("friend_id").map_err(crate::map_db_err)?,
        friend_display_name: row
            .try_get("friend_display_name")
            .map_err(crate::map_db_err)?,
        friend_avatar_url: row
            .try_get("friend_avatar_url")
            .map_err(crate::map_db_err)?,
        shared_trips: row.try_get("shared_trips").map_err(crate::map_db_err)?,
        online,
        last_seen_at,
        is_editing: false,
    })
}

fn visible_presence(
    status: FriendStatus,
    online: bool,
    last_seen_at: Option<DateTime<Utc>>,
) -> (bool, Option<DateTime<Utc>>) {
    if status == FriendStatus::Accepted {
        (online, last_seen_at)
    } else {
        (false, None)
    }
}

async fn lock_pair(
    tx: &mut Transaction<'_, Postgres>,
    first: Uuid,
    second: Uuid,
) -> Result<(), DomainError> {
    let (low, high) = if first.as_bytes() <= second.as_bytes() {
        (first, second)
    } else {
        (second, first)
    };
    let key = format!("{low}:{high}");
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(key)
        .execute(&mut **tx)
        .await
        .map_err(crate::map_db_err)?;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ExistingRequestAction {
    Accept,
    Restart,
    Conflict,
}

fn classify_existing_request(
    status: FriendStatus,
    previous_requester: Uuid,
    requester_id: Uuid,
    addressee_id: Uuid,
) -> ExistingRequestAction {
    match status {
        FriendStatus::Pending if previous_requester == addressee_id => {
            ExistingRequestAction::Accept
        }
        FriendStatus::Pending if previous_requester == requester_id => {
            ExistingRequestAction::Conflict
        }
        FriendStatus::Declined => ExistingRequestAction::Restart,
        FriendStatus::Pending | FriendStatus::Accepted | FriendStatus::Blocked => {
            ExistingRequestAction::Conflict
        }
    }
}

#[async_trait]
impl FriendRepository for PgFriendRepository {
    async fn send_request(
        &self,
        requester_id: Uuid,
        addressee_id: Uuid,
        source: &str,
    ) -> Result<Friendship, DomainError> {
        let mut tx = self.pool.begin().await.map_err(crate::map_db_err)?;
        lock_pair(&mut tx, requester_id, addressee_id).await?;
        let existing = sqlx::query(
            "SELECT id, requester_id, addressee_id, status::TEXT AS status \
             FROM friendships \
             WHERE LEAST(requester_id, addressee_id) = LEAST($1::UUID, $2::UUID) \
               AND GREATEST(requester_id, addressee_id) = GREATEST($1::UUID, $2::UUID) \
             FOR UPDATE",
        )
        .bind(requester_id)
        .bind(addressee_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(crate::map_db_err)?;

        let id = if let Some(row) = existing {
            let id: Uuid = row.try_get("id").map_err(crate::map_db_err)?;
            let previous_requester: Uuid =
                row.try_get("requester_id").map_err(crate::map_db_err)?;
            let status_text: String = row.try_get("status").map_err(crate::map_db_err)?;
            let status = FriendStatus::parse(&status_text).ok_or_else(|| {
                DomainError::Internal(format!("unknown friendship status: {status_text}"))
            })?;
            match classify_existing_request(status, previous_requester, requester_id, addressee_id)
            {
                ExistingRequestAction::Accept => {
                    sqlx::query(
                        "UPDATE friendships SET status = 'accepted'::friendship_status, updated_at = NOW() WHERE id = $1",
                    )
                    .bind(id)
                    .execute(&mut *tx)
                    .await
                    .map_err(crate::map_db_err)?;
                    id
                }
                ExistingRequestAction::Restart => {
                    sqlx::query(
                        "UPDATE friendships SET requester_id = $2, addressee_id = $3, \
                         source = $4, status = 'pending'::friendship_status, updated_at = NOW() \
                         WHERE id = $1",
                    )
                    .bind(id)
                    .bind(requester_id)
                    .bind(addressee_id)
                    .bind(source)
                    .execute(&mut *tx)
                    .await
                    .map_err(crate::map_db_err)?;
                    id
                }
                ExistingRequestAction::Conflict => {
                    return Err(DomainError::Conflict(
                        "friendship or friend request already exists".into(),
                    ));
                }
            }
        } else {
            let row = sqlx::query(
                "INSERT INTO friendships (requester_id, addressee_id, source) VALUES ($1, $2, $3) RETURNING id",
            )
            .bind(requester_id)
            .bind(addressee_id)
            .bind(source)
            .fetch_one(&mut *tx)
            .await
            .map_err(crate::map_db_err)?;
            row.try_get("id").map_err(crate::map_db_err)?
        };
        tx.commit().await.map_err(crate::map_db_err)?;
        self.find_by_id(id, requester_id)
            .await?
            .ok_or_else(|| DomainError::Internal("failed to load friend request".into()))
    }

    async fn find_by_id(
        &self,
        id: Uuid,
        viewer_id: Uuid,
    ) -> Result<Option<Friendship>, DomainError> {
        let sql = format!(
            "{FRIEND_SELECT} WHERE f.id = $2 AND (f.requester_id = $1 OR f.addressee_id = $1)"
        );
        let row = sqlx::query(&sql)
            .bind(viewer_id)
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.as_ref().map(map_friend).transpose()
    }

    async fn find_between(
        &self,
        first: Uuid,
        second: Uuid,
    ) -> Result<Option<Friendship>, DomainError> {
        let sql = format!(
            "{FRIEND_SELECT} WHERE LEAST(f.requester_id, f.addressee_id) = LEAST($1::UUID, $2::UUID) \
             AND GREATEST(f.requester_id, f.addressee_id) = GREATEST($1::UUID, $2::UUID)"
        );
        let row = sqlx::query(&sql)
            .bind(first)
            .bind(second)
            .fetch_optional(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        row.as_ref().map(map_friend).transpose()
    }

    async fn list_accepted(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError> {
        list_for_user(&self.pool, user_id, "accepted", false).await
    }

    async fn list_incoming(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError> {
        list_for_user(&self.pool, user_id, "pending", true).await
    }

    async fn list_outgoing(&self, user_id: Uuid) -> Result<Vec<Friendship>, DomainError> {
        let sql = format!(
            "{FRIEND_SELECT} WHERE f.requester_id = $1 AND f.status = 'pending' ORDER BY f.created_at DESC"
        );
        let rows = sqlx::query(&sql)
            .bind(user_id)
            .fetch_all(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        rows.iter().map(map_friend).collect()
    }

    async fn respond(
        &self,
        id: Uuid,
        addressee_id: Uuid,
        status: FriendStatus,
    ) -> Result<Option<Friendship>, DomainError> {
        let row = sqlx::query(
            "UPDATE friendships SET status = $3::friendship_status, updated_at = NOW() \
             WHERE id = $1 AND addressee_id = $2 AND status = 'pending' RETURNING id",
        )
        .bind(id)
        .bind(addressee_id)
        .bind(status.as_str())
        .fetch_optional(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        if row.is_none() {
            return Ok(None);
        }
        self.find_by_id(id, addressee_id).await
    }

    async fn delete(&self, id: Uuid, actor_id: Uuid) -> Result<bool, DomainError> {
        let result = sqlx::query(
            "DELETE FROM friendships WHERE id = $1 \
             AND (requester_id = $2 OR addressee_id = $2) AND status <> 'blocked'",
        )
        .bind(id)
        .bind(actor_id)
        .execute(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        Ok(result.rows_affected() == 1)
    }

    async fn list_suggestions(
        &self,
        user_id: Uuid,
        limit: i64,
    ) -> Result<Vec<UserSearchResult>, DomainError> {
        let rows = sqlx::query(
            "WITH participants AS ( \
                SELECT id AS plan_id, owner_id AS user_id FROM trip_plans WHERE deleted_at IS NULL \
                UNION \
                SELECT pm.plan_id, pm.user_id FROM plan_members pm JOIN trip_plans tp ON tp.id = pm.plan_id \
                 WHERE pm.status = 'accepted' AND tp.deleted_at IS NULL \
             ), candidates AS ( \
                SELECT other.user_id, COUNT(DISTINCT mine.plan_id)::BIGINT AS shared_trips \
                FROM participants mine JOIN participants other ON other.plan_id = mine.plan_id AND other.user_id <> mine.user_id \
                WHERE mine.user_id = $1 GROUP BY other.user_id \
             ) \
             SELECT u.id AS user_id, u.display_name, u.avatar_url, c.shared_trips \
             FROM candidates c JOIN users u ON u.id = c.user_id \
             WHERE u.status = 'active' AND NOT EXISTS ( \
                 SELECT 1 FROM friendships f WHERE LEAST(f.requester_id, f.addressee_id) = LEAST($1::UUID, u.id) \
                 AND GREATEST(f.requester_id, f.addressee_id) = GREATEST($1::UUID, u.id) \
             ) ORDER BY c.shared_trips DESC, u.display_name LIMIT $2",
        )
        .bind(user_id)
        .bind(limit.clamp(1, 20))
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        rows.iter()
            .map(|row| {
                Ok(UserSearchResult {
                    user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
                    display_name: row.try_get("display_name").map_err(crate::map_db_err)?,
                    avatar_url: row.try_get("avatar_url").map_err(crate::map_db_err)?,
                    shared_trips: row.try_get("shared_trips").map_err(crate::map_db_err)?,
                    friendship_id: None,
                    status: None,
                    direction: None,
                })
            })
            .collect()
    }

    async fn search_users(
        &self,
        viewer_id: Uuid,
        display_name: &str,
        limit: i64,
    ) -> Result<Vec<UserSearchResult>, DomainError> {
        let pattern = format!("%{}%", escape_like(display_name));
        let rows = sqlx::query(
            "SELECT u.id AS user_id, u.display_name, u.avatar_url, \
                    f.id AS friendship_id, f.status::TEXT AS friendship_status, f.requester_id, \
                    (SELECT COUNT(*)::BIGINT FROM trip_plans tp \
                     WHERE tp.deleted_at IS NULL \
                       AND (tp.owner_id = $1 OR EXISTS (SELECT 1 FROM plan_members pm WHERE pm.plan_id = tp.id AND pm.user_id = $1 AND pm.status = 'accepted')) \
                       AND (tp.owner_id = u.id OR EXISTS (SELECT 1 FROM plan_members pm WHERE pm.plan_id = tp.id AND pm.user_id = u.id AND pm.status = 'accepted'))) AS shared_trips \
             FROM users u LEFT JOIN friendships f ON \
                LEAST(f.requester_id, f.addressee_id) = LEAST($1::UUID, u.id) AND \
                GREATEST(f.requester_id, f.addressee_id) = GREATEST($1::UUID, u.id) \
             WHERE u.status = 'active' AND u.id <> $1 AND u.display_name ILIKE $2 ESCAPE '\\' \
             ORDER BY u.display_name, u.id LIMIT $3",
        )
        .bind(viewer_id)
        .bind(pattern)
        .bind(limit.clamp(1, 20))
        .fetch_all(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        rows.iter()
            .map(|row| {
                let friendship_id: Option<Uuid> =
                    row.try_get("friendship_id").map_err(crate::map_db_err)?;
                let status = row
                    .try_get::<Option<String>, _>("friendship_status")
                    .map_err(crate::map_db_err)?
                    .map(|value| {
                        FriendStatus::parse(&value).ok_or_else(|| {
                            DomainError::Internal(format!("unknown friendship status: {value}"))
                        })
                    })
                    .transpose()?;
                let requester_id: Option<Uuid> =
                    row.try_get("requester_id").map_err(crate::map_db_err)?;
                Ok(UserSearchResult {
                    user_id: row.try_get("user_id").map_err(crate::map_db_err)?,
                    display_name: row.try_get("display_name").map_err(crate::map_db_err)?,
                    avatar_url: row.try_get("avatar_url").map_err(crate::map_db_err)?,
                    shared_trips: row.try_get("shared_trips").map_err(crate::map_db_err)?,
                    friendship_id,
                    status,
                    direction: friendship_id.map(|_| {
                        if requester_id == Some(viewer_id) {
                            "outgoing".to_string()
                        } else {
                            "incoming".to_string()
                        }
                    }),
                })
            })
            .collect()
    }

    async fn shared_trip_count(&self, first: Uuid, second: Uuid) -> Result<i64, DomainError> {
        let row = sqlx::query(
            "SELECT COUNT(*)::BIGINT AS count FROM trip_plans tp WHERE tp.deleted_at IS NULL \
             AND (tp.owner_id = $1 OR EXISTS (SELECT 1 FROM plan_members pm WHERE pm.plan_id = tp.id AND pm.user_id = $1 AND pm.status = 'accepted')) \
             AND (tp.owner_id = $2 OR EXISTS (SELECT 1 FROM plan_members pm WHERE pm.plan_id = tp.id AND pm.user_id = $2 AND pm.status = 'accepted'))",
        )
        .bind(first)
        .bind(second)
        .fetch_one(&self.pool)
        .await
        .map_err(crate::map_db_err)?;
        row.try_get("count").map_err(crate::map_db_err)
    }

    async fn mutual_friends(
        &self,
        a: Uuid,
        b: Uuid,
        limit: i64,
    ) -> Result<Vec<MutualFriend>, DomainError> {
        let sql = "WITH fa AS ( \
              SELECT CASE WHEN requester_id = $1 THEN addressee_id ELSE requester_id END AS uid \
              FROM friendships WHERE status = 'accepted' AND ($1 IN (requester_id, addressee_id)) \
            ), fb AS ( \
              SELECT CASE WHEN requester_id = $2 THEN addressee_id ELSE requester_id END AS uid \
              FROM friendships WHERE status = 'accepted' AND ($2 IN (requester_id, addressee_id)) \
            ) \
            SELECT u.id, u.display_name, u.avatar_url \
            FROM fa JOIN fb ON fa.uid = fb.uid \
            JOIN users u ON u.id = fa.uid \
            WHERE u.id NOT IN ($1, $2) \
            ORDER BY u.display_name, u.id \
            LIMIT $3";
        let rows = sqlx::query(sql)
            .bind(a)
            .bind(b)
            .bind(limit)
            .fetch_all(&self.pool)
            .await
            .map_err(crate::map_db_err)?;
        rows.iter()
            .map(|r| {
                Ok(MutualFriend {
                    id: r.try_get("id").map_err(crate::map_db_err)?,
                    display_name: r.try_get("display_name").map_err(crate::map_db_err)?,
                    avatar_url: r.try_get("avatar_url").map_err(crate::map_db_err)?,
                })
            })
            .collect()
    }

    async fn list_feed(&self, user_id: Uuid, limit: i64) -> Result<Vec<FeedEvent>, DomainError> {
        let cap = limit.clamp(1, 50);
        let mut events = public_plan_events(&self.pool, user_id, cap).await?;
        events.extend(invite_events(&self.pool, user_id, cap).await?);
        events.extend(new_friend_events(&self.pool, user_id, cap).await?);
        events.sort_by(|a, b| b.time.cmp(&a.time));
        events.truncate(cap as usize);
        Ok(events)
    }
}

async fn list_for_user(
    pool: &PgPool,
    user_id: Uuid,
    status: &str,
    incoming_only: bool,
) -> Result<Vec<Friendship>, DomainError> {
    let predicate = if incoming_only {
        "f.addressee_id = $1"
    } else {
        "(f.requester_id = $1 OR f.addressee_id = $1)"
    };
    let sql = format!(
        "{FRIEND_SELECT} WHERE {predicate} AND f.status = $2::friendship_status ORDER BY f.updated_at DESC"
    );
    let rows = sqlx::query(&sql)
        .bind(user_id)
        .bind(status)
        .fetch_all(pool)
        .await
        .map_err(crate::map_db_err)?;
    rows.iter().map(map_friend).collect()
}

async fn public_plan_events(
    pool: &PgPool,
    user_id: Uuid,
    limit: i64,
) -> Result<Vec<FeedEvent>, DomainError> {
    let rows = sqlx::query(
        "SELECT tp.id, tp.title, tp.cities, tp.updated_at, u.id AS actor_id, \
                u.display_name, u.avatar_url, u.last_seen_at AS actor_last_seen_at \
         FROM trip_plans tp JOIN users u ON u.id = tp.owner_id \
         WHERE tp.visibility = 'public' AND tp.deleted_at IS NULL AND EXISTS ( \
             SELECT 1 FROM friendships f WHERE f.status = 'accepted' \
             AND ((f.requester_id = $1 AND f.addressee_id = tp.owner_id) \
               OR (f.addressee_id = $1 AND f.requester_id = tp.owner_id)) \
         ) ORDER BY tp.updated_at DESC LIMIT $2",
    )
    .bind(user_id)
    .bind(limit)
    .fetch_all(pool)
    .await
    .map_err(crate::map_db_err)?;
    rows.iter()
        .map(|row| {
            Ok(FeedEvent {
                id: row.try_get("id").map_err(crate::map_db_err)?,
                event_type: "public_trip_updated".into(),
                actor: feed_actor(row)?,
                time: row.try_get("updated_at").map_err(crate::map_db_err)?,
                trip: Some(FeedTrip {
                    id: row.try_get("id").map_err(crate::map_db_err)?,
                    title: row.try_get("title").map_err(crate::map_db_err)?,
                    meta: row
                        .try_get::<Vec<String>, _>("cities")
                        .map_err(crate::map_db_err)?
                        .into_iter()
                        .next(),
                }),
                action: None,
                online: actor_online(row)?,
                is_editing: false,
            })
        })
        .collect()
}

async fn invite_events(
    pool: &PgPool,
    user_id: Uuid,
    limit: i64,
) -> Result<Vec<FeedEvent>, DomainError> {
    let rows = sqlx::query(
        "SELECT pm.id, pm.plan_id, pm.created_at, tp.title, tp.cities, \
                u.id AS actor_id, u.display_name, u.avatar_url, u.last_seen_at AS actor_last_seen_at \
         FROM plan_members pm JOIN trip_plans tp ON tp.id = pm.plan_id AND tp.deleted_at IS NULL \
         JOIN users u ON u.id = pm.invited_by \
         WHERE pm.user_id = $1 AND pm.status = 'pending' AND EXISTS ( \
             SELECT 1 FROM friendships f WHERE f.status = 'accepted' \
             AND ((f.requester_id = $1 AND f.addressee_id = pm.invited_by) \
               OR (f.addressee_id = $1 AND f.requester_id = pm.invited_by)) \
         ) ORDER BY pm.created_at DESC LIMIT $2",
    )
    .bind(user_id)
    .bind(limit)
    .fetch_all(pool)
    .await
    .map_err(crate::map_db_err)?;
    rows.iter()
        .map(|row| {
            let member_id: Uuid = row.try_get("id").map_err(crate::map_db_err)?;
            let plan_id: Uuid = row.try_get("plan_id").map_err(crate::map_db_err)?;
            Ok(FeedEvent {
                id: member_id,
                event_type: "trip_invitation".into(),
                actor: feed_actor(row)?,
                time: row.try_get("created_at").map_err(crate::map_db_err)?,
                trip: Some(FeedTrip {
                    id: plan_id,
                    title: row.try_get("title").map_err(crate::map_db_err)?,
                    meta: row
                        .try_get::<Vec<String>, _>("cities")
                        .map_err(crate::map_db_err)?
                        .into_iter()
                        .next(),
                }),
                action: Some(FeedAction {
                    action_type: "accept_trip_invitation".into(),
                    target_id: member_id,
                    plan_id: Some(plan_id),
                }),
                online: actor_online(row)?,
                is_editing: false,
            })
        })
        .collect()
}

async fn new_friend_events(
    pool: &PgPool,
    user_id: Uuid,
    limit: i64,
) -> Result<Vec<FeedEvent>, DomainError> {
    let rows = sqlx::query(
        "SELECT f.id, f.updated_at, u.id AS actor_id, u.display_name, u.avatar_url, \
                u.last_seen_at AS actor_last_seen_at \
         FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END \
         WHERE f.status = 'accepted' AND (f.requester_id = $1 OR f.addressee_id = $1) \
           AND f.updated_at > NOW() - INTERVAL '30 days' ORDER BY f.updated_at DESC LIMIT $2",
    )
    .bind(user_id)
    .bind(limit)
    .fetch_all(pool)
    .await
    .map_err(crate::map_db_err)?;
    rows.iter()
        .map(|row| {
            Ok(FeedEvent {
                id: row.try_get("id").map_err(crate::map_db_err)?,
                event_type: "friendship_accepted".into(),
                actor: feed_actor(row)?,
                time: row.try_get("updated_at").map_err(crate::map_db_err)?,
                trip: None,
                action: None,
                online: actor_online(row)?,
                is_editing: false,
            })
        })
        .collect()
}

fn feed_actor(row: &PgRow) -> Result<FeedActor, DomainError> {
    Ok(FeedActor {
        id: row.try_get("actor_id").map_err(crate::map_db_err)?,
        name: row.try_get("display_name").map_err(crate::map_db_err)?,
        avatar_url: row.try_get("avatar_url").map_err(crate::map_db_err)?,
    })
}

fn actor_online(row: &PgRow) -> Result<bool, DomainError> {
    let last_seen: Option<DateTime<Utc>> = row
        .try_get("actor_last_seen_at")
        .map_err(crate::map_db_err)?;
    Ok(last_seen.is_some_and(|seen| seen > Utc::now() - chrono::Duration::minutes(2)))
}

fn escape_like(term: &str) -> String {
    term.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn declined_relationship_is_restarted_as_pending() {
        let requester = Uuid::new_v4();
        let addressee = Uuid::new_v4();
        assert_eq!(
            classify_existing_request(FriendStatus::Declined, addressee, requester, addressee),
            ExistingRequestAction::Restart
        );
    }

    #[test]
    fn reverse_pending_is_accepted_but_same_direction_conflicts() {
        let requester = Uuid::new_v4();
        let addressee = Uuid::new_v4();
        assert_eq!(
            classify_existing_request(FriendStatus::Pending, addressee, requester, addressee),
            ExistingRequestAction::Accept
        );
        assert_eq!(
            classify_existing_request(FriendStatus::Pending, requester, requester, addressee),
            ExistingRequestAction::Conflict
        );
    }

    #[test]
    fn presence_is_hidden_until_friendship_is_accepted() {
        let last_seen = Utc::now();

        assert_eq!(
            visible_presence(FriendStatus::Pending, true, Some(last_seen)),
            (false, None)
        );
        assert_eq!(
            visible_presence(FriendStatus::Accepted, true, Some(last_seen)),
            (true, Some(last_seen))
        );
    }
}
