CREATE TYPE member_role AS ENUM ('owner', 'editor');
CREATE TYPE member_status AS ENUM ('pending', 'accepted', 'declined', 'revoked');

CREATE TABLE plan_members (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES trip_plans(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role member_role NOT NULL,
    status member_status NOT NULL DEFAULT 'pending',
    invited_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_plan_member UNIQUE (plan_id, user_id)
);

CREATE INDEX idx_plan_members_user ON plan_members (user_id, status) WHERE status = 'accepted';
CREATE INDEX idx_plan_members_plan ON plan_members (plan_id, status);
