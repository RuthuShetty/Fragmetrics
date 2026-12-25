-- Persist dataset raw file bytes + full pipeline/mapping state in PostgreSQL with guest expiry

ALTER TABLE fm_datasets DROP CONSTRAINT IF EXISTS uq_fm_owner_file_hash;

ALTER TABLE fm_datasets ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'user_upload';
ALTER TABLE fm_datasets ADD COLUMN IF NOT EXISTS raw_bytes BYTEA;
ALTER TABLE fm_datasets ADD COLUMN IF NOT EXISTS sheet_names_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE fm_datasets ADD COLUMN IF NOT EXISTS state_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE fm_datasets ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_fm_datasets_expires ON fm_datasets(expires_at) WHERE expires_at IS NOT NULL;
