-- 031_create_user_travel_profile.sql
CREATE TABLE user_travel_profile (
    user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    budget_level  TEXT CHECK (budget_level IN ('budget','moderate','comfort','luxury')),
    travel_pace   TEXT CHECK (travel_pace IN ('relaxed','balanced','packed')),
    extra         JSONB NOT NULL DEFAULT '{}',
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
