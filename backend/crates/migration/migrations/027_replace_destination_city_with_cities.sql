-- 027_replace_destination_city_with_cities.sql
-- Replace single destination_city with a derived cities[] set.

ALTER TABLE trip_plans ADD COLUMN cities TEXT[] NOT NULL DEFAULT '{}';

-- Backfill from points: distinct city per plan, ordered by point count desc then first seen.
UPDATE trip_plans tp
SET cities = sub.cities
FROM (
    SELECT plan_id,
           array_agg(city ORDER BY cnt DESC, first_seen ASC) AS cities
    FROM (
        SELECT plan_id, city, COUNT(*) AS cnt, MIN(created_at) AS first_seen
        FROM plan_points
        WHERE city IS NOT NULL AND btrim(city) <> '' AND deleted_at IS NULL
        GROUP BY plan_id, city
    ) g
    GROUP BY plan_id
) sub
WHERE tp.id = sub.plan_id;

-- Fallback for point-less plans: keep the legacy destination_city so history is not lost.
UPDATE trip_plans
SET cities = ARRAY[destination_city]
WHERE cities = '{}'
  AND destination_city IS NOT NULL
  AND btrim(destination_city) <> '';

DROP INDEX IF EXISTS idx_trip_plans_city_published;

CREATE INDEX idx_trip_plans_cities ON trip_plans USING GIN (cities)
    WHERE visibility = 'public' AND deleted_at IS NULL;

ALTER TABLE trip_plans DROP COLUMN destination_city;
