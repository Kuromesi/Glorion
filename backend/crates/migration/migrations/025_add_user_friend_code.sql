-- Encode the first 40 random UUID bits with an unambiguous, human-friendly
-- base32 alphabet. Five bytes become exactly eight characters.
CREATE FUNCTION generate_friend_code() RETURNS TEXT
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    alphabet CONSTANT TEXT := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    bytes BYTEA := DECODE(SUBSTRING(REPLACE(uuid_generate_v4()::TEXT, '-', ''), 1, 10), 'hex');
    value BIGINT := 0;
    result TEXT := '';
    i INTEGER;
BEGIN
    FOR i IN 0..4 LOOP
        value := (value << 8) | GET_BYTE(bytes, i);
    END LOOP;
    FOR i IN REVERSE 7..0 LOOP
        result := result || SUBSTRING(alphabet, (((value >> (i * 5)) & 31) + 1)::INTEGER, 1);
    END LOOP;
    RETURN result;
END;
$$;

ALTER TABLE users ADD COLUMN friend_code TEXT;
UPDATE users SET friend_code = generate_friend_code();
ALTER TABLE users ALTER COLUMN friend_code SET DEFAULT generate_friend_code();
ALTER TABLE users ALTER COLUMN friend_code SET NOT NULL;
ALTER TABLE users ADD CONSTRAINT uq_users_friend_code UNIQUE (friend_code);
