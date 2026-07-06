CREATE TABLE user_settings (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    default_model TEXT NOT NULL DEFAULT 'claude-sonnet-4',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
