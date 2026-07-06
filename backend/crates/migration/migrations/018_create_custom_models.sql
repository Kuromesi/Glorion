CREATE TABLE custom_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    model_id TEXT NOT NULL,
    display_name TEXT,
    api_format TEXT NOT NULL CHECK (api_format IN ('openai', 'anthropic')),
    base_url TEXT,
    api_key BYTEA NOT NULL,
    key_hint TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, model_id)
);

CREATE INDEX idx_custom_models_user ON custom_models (user_id);
