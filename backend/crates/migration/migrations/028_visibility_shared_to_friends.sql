-- Postgres cannot drop enum values, so rebuild the type: private/shared/public -> private/friends/public.
-- The partial GIN index idx_trip_plans_cities has a predicate literal ('public'::plan_visibility)
-- bound to the enum type, so it must be dropped before the type swap and recreated after,
-- otherwise ALTER COLUMN TYPE fails with "operator does not exist: plan_visibility = plan_visibility_old".
DROP INDEX IF EXISTS idx_trip_plans_cities;

ALTER TYPE plan_visibility RENAME TO plan_visibility_old;
CREATE TYPE plan_visibility AS ENUM ('private', 'friends', 'public');

ALTER TABLE trip_plans ALTER COLUMN visibility DROP DEFAULT;
ALTER TABLE trip_plans
  ALTER COLUMN visibility TYPE plan_visibility
  USING (
    CASE visibility::text
      WHEN 'shared' THEN 'friends'
      ELSE visibility::text
    END::plan_visibility
  );
ALTER TABLE trip_plans ALTER COLUMN visibility SET DEFAULT 'private';

DROP TYPE plan_visibility_old;

-- Recreate the partial GIN index against the new type (identical to migration 027's definition).
CREATE INDEX idx_trip_plans_cities ON trip_plans USING GIN (cities)
    WHERE visibility = 'public' AND deleted_at IS NULL;
