CREATE TYPE route_mode AS ENUM ('walking', 'driving', 'transit', 'bicycling');

CREATE TABLE plan_routes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES trip_plans(id) ON DELETE CASCADE,
    day_index INT NOT NULL,
    mode route_mode NOT NULL,
    provider TEXT NOT NULL DEFAULT 'amap',
    distance_meters INT NOT NULL,
    duration_seconds INT NOT NULL,
    polyline JSONB NOT NULL DEFAULT '[]',
    steps JSONB NOT NULL DEFAULT '[]',
    raw_snapshot JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_plan_routes_plan_day ON plan_routes (plan_id, day_index) WHERE deleted_at IS NULL;
