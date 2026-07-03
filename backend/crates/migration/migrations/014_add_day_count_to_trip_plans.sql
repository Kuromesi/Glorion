ALTER TABLE trip_plans
ADD COLUMN day_count INT NOT NULL DEFAULT 1 CHECK (day_count >= 1);
