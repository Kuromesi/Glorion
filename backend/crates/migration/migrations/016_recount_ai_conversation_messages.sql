UPDATE ai_conversations c
SET message_count = counts.message_count
FROM (
    SELECT conversation_id, COUNT(*)::int AS message_count
    FROM ai_messages
    GROUP BY conversation_id
) counts
WHERE c.id = counts.conversation_id;

UPDATE ai_conversations
SET message_count = 0
WHERE id NOT IN (
    SELECT DISTINCT conversation_id
    FROM ai_messages
);
