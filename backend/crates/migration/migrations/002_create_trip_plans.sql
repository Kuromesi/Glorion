CREATE TYPE plan_visibility AS ENUM ('private', 'shared', 'public');

CREATE TABLE trip_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    destination_city TEXT NOT NULL,
    start_date DATE,
    end_date DATE,
    description TEXT,
    visibility plan_visibility NOT NULL DEFAULT 'private',
    cover_image_url TEXT,
    version INT NOT NULL DEFAULT 1,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_trip_plans_owner ON trip_plans (owner_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_trip_plans_city_published ON trip_plans (destination_city, published_at DESC)
    WHERE visibility = 'public' AND deleted_at IS NULL;
CREATE INDEX idx_trip_plans_visibility ON trip_plans (visibility, published_at DESC)
    WHERE deleted_at IS NULL;
