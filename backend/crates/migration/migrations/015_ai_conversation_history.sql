ALTER TABLE ai_conversations
    ADD COLUMN summary TEXT;

WITH canonical AS (
    SELECT id AS keep_id, user_id, plan_id, conv_type
    FROM (
        SELECT
            id,
            user_id,
            plan_id,
            conv_type,
            ROW_NUMBER() OVER (
                PARTITION BY user_id, plan_id, conv_type
                ORDER BY updated_at DESC, created_at DESC, id DESC
            ) AS rn
        FROM ai_conversations
        WHERE plan_id IS NOT NULL
    ) ranked
    WHERE rn = 1
),
duplicates AS (
    SELECT c.id AS duplicate_id, canonical.keep_id
    FROM ai_conversations c
    JOIN canonical
      ON canonical.user_id = c.user_id
     AND canonical.plan_id = c.plan_id
     AND canonical.conv_type = c.conv_type
    WHERE c.plan_id IS NOT NULL
      AND c.id <> canonical.keep_id
)
UPDATE ai_messages
SET conversation_id = duplicates.keep_id
FROM duplicates
WHERE ai_messages.conversation_id = duplicates.duplicate_id;

WITH canonical AS (
    SELECT id AS keep_id, user_id, plan_id, conv_type
    FROM (
        SELECT
            id,
            user_id,
            plan_id,
            conv_type,
            ROW_NUMBER() OVER (
                PARTITION BY user_id, plan_id, conv_type
                ORDER BY updated_at DESC, created_at DESC, id DESC
            ) AS rn
        FROM ai_conversations
        WHERE plan_id IS NOT NULL
    ) ranked
    WHERE rn = 1
)
DELETE FROM ai_conversations c
USING canonical
WHERE c.plan_id IS NOT NULL
  AND canonical.user_id = c.user_id
  AND canonical.plan_id = c.plan_id
  AND canonical.conv_type = c.conv_type
  AND c.id <> canonical.keep_id;

CREATE UNIQUE INDEX idx_ai_conversations_one_per_plan
    ON ai_conversations (user_id, plan_id, conv_type)
    WHERE plan_id IS NOT NULL;
