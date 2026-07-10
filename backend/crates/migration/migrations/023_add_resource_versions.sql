-- Add resource_version to all entities for optimistic concurrency control
ALTER TABLE trip_plans ADD COLUMN resource_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plan_points ADD COLUMN resource_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plan_connections ADD COLUMN resource_version INTEGER NOT NULL DEFAULT 1;

-- Migrate existing version data to resource_version before dropping
UPDATE trip_plans SET resource_version = version WHERE version IS NOT NULL;

-- Drop old version field
ALTER TABLE trip_plans DROP COLUMN version;
