CREATE TABLE plan_points (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES trip_plans(id) ON DELETE CASCADE,
    day_index INT NOT NULL,
    sort_order INT NOT NULL,
    name TEXT NOT NULL,
    address TEXT,
    amap_poi_id TEXT,
    longitude DECIMAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    latitude DECIMAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    stay_minutes INT CHECK (stay_minutes >= 0),
    tags TEXT[] NOT NULL DEFAULT '{}',
    note TEXT,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_plan_points_plan_day_sort ON plan_points (plan_id, day_index, sort_order)
    WHERE deleted_at IS NULL;
