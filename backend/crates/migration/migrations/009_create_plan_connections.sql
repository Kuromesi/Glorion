CREATE TABLE plan_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id UUID NOT NULL REFERENCES trip_plans(id) ON DELETE CASCADE,
    from_point_id UUID NOT NULL REFERENCES plan_points(id) ON DELETE CASCADE,
    to_point_id UUID NOT NULL REFERENCES plan_points(id) ON DELETE CASCADE,
    mode TEXT NOT NULL DEFAULT 'walking' CHECK (mode IN ('walking', 'driving', 'transit', 'bicycling')),
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT uq_plan_connection_pair UNIQUE (plan_id, from_point_id, to_point_id)
);

CREATE INDEX idx_plan_connections_plan_id ON plan_connections(plan_id) WHERE deleted_at IS NULL;
