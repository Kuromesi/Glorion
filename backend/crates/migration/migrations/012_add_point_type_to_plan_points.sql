ALTER TABLE plan_points
ADD COLUMN point_type TEXT;

ALTER TABLE plan_points
ADD CONSTRAINT plan_points_point_type_check
CHECK (point_type IS NULL OR point_type IN ('scenic', 'food', 'hotel', 'transit'));
