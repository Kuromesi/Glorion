-- 033_add_ai_memory_enabled.sql
ALTER TABLE user_settings ADD COLUMN ai_memory_enabled BOOLEAN NOT NULL DEFAULT true;
