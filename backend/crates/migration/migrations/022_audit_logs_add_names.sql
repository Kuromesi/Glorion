-- Add denormalized name columns for efficient audit log queries.
-- actor_name is populated from users.display_name at insert time;
-- target_name stores the human-readable name of the affected entity.

ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_name TEXT;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS target_name TEXT;

-- Backfill actor_name from users table for existing rows.
UPDATE audit_logs al
SET actor_name = u.display_name
FROM users u
WHERE al.actor_user_id = u.id AND al.actor_name IS NULL;

-- System events default to 'System'.
UPDATE audit_logs SET actor_name = 'System' WHERE actor_name IS NULL AND actor_type = 'system';
