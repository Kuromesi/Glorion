-- The tool_results column was only ever read, never written (always NULL).
-- Structured UI payloads are persisted in tool_calls instead. Drop it.
ALTER TABLE ai_messages DROP COLUMN IF EXISTS tool_results;
