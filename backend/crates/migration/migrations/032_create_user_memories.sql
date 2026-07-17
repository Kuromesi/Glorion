-- 032_create_user_memories.sql
CREATE TABLE user_memories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category    TEXT NOT NULL CHECK (category IN ('preference','fact','experience')),
    content     TEXT NOT NULL,
    tags        TEXT[] NOT NULL DEFAULT '{}',
    source      TEXT NOT NULL CHECK (source IN ('user_stated','ai_extracted','manual')),
    confidence  REAL NOT NULL DEFAULT 1.0,
    embedding   BYTEA,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_user_memories_user ON user_memories (user_id);
CREATE INDEX idx_user_memories_tags ON user_memories USING GIN (tags);
