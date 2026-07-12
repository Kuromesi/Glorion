-- Postgres 不能直接删除 enum 值,故重建类型:private/shared/public → private/friends/public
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
