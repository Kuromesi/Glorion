-- Add require_approval system setting for user registration approval workflow
INSERT INTO system_settings (key, value)
VALUES ('require_approval', 'false')
ON CONFLICT (key) DO NOTHING;
