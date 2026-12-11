-- FRAGMETRICS VALORANT ETL & Personal Dataset Persistence Schema
-- Idempotent PostgreSQL migration executed cleanly on startup or via migration runner.

CREATE TABLE IF NOT EXISTS fm_schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fm_datasets (
    dataset_id TEXT PRIMARY KEY,
    owner_key TEXT NOT NULL,
    owner_email TEXT,
    is_guest BOOLEAN NOT NULL DEFAULT FALSE,
    filename TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes >= 0),
    file_hash TEXT NOT NULL,
    selected_sheet TEXT,
    detected_game TEXT NOT NULL DEFAULT 'valorant',
    confirmed_game TEXT NOT NULL DEFAULT 'valorant',
    confirmed_grain TEXT NOT NULL DEFAULT 'player_match',
    row_count INTEGER NOT NULL CHECK (row_count >= 0),
    column_count INTEGER NOT NULL CHECK (column_count >= 0),
    processing_status TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_fm_owner_file_hash UNIQUE (owner_key, file_hash, filename)
);

CREATE TABLE IF NOT EXISTS fm_etl_runs (
    run_id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES fm_datasets(dataset_id) ON DELETE CASCADE,
    owner_key TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    completed_at TIMESTAMPTZ,
    duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
    rows_processed INTEGER NOT NULL DEFAULT 0 CHECK (rows_processed >= 0),
    rows_rejected INTEGER NOT NULL DEFAULT 0 CHECK (rows_rejected >= 0),
    rows_loaded INTEGER NOT NULL DEFAULT 0 CHECK (rows_loaded >= 0),
    status TEXT NOT NULL,
    stages_json JSONB NOT NULL,
    errors_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS fm_players (
    id BIGSERIAL PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES fm_datasets(dataset_id) ON DELETE CASCADE,
    player_id TEXT,
    player_name TEXT NOT NULL,
    rank TEXT,
    CONSTRAINT uq_fm_dataset_player UNIQUE (dataset_id, player_name)
);

CREATE TABLE IF NOT EXISTS fm_matches (
    id BIGSERIAL PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES fm_datasets(dataset_id) ON DELETE CASCADE,
    match_id TEXT NOT NULL,
    match_date TEXT,
    map TEXT,
    mode TEXT,
    duration_minutes DOUBLE PRECISION CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
    result TEXT,
    CONSTRAINT uq_fm_dataset_match UNIQUE (dataset_id, match_id)
);

CREATE TABLE IF NOT EXISTS fm_performances (
    id BIGSERIAL PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES fm_datasets(dataset_id) ON DELETE CASCADE,
    match_id TEXT NOT NULL,
    player_name TEXT,
    agent TEXT,
    kills INTEGER CHECK (kills IS NULL OR kills >= 0),
    deaths INTEGER CHECK (deaths IS NULL OR deaths >= 0),
    assists INTEGER CHECK (assists IS NULL OR assists >= 0),
    damage DOUBLE PRECISION CHECK (damage IS NULL OR damage >= 0),
    headshots INTEGER CHECK (headshots IS NULL OR headshots >= 0),
    shots_fired INTEGER CHECK (shots_fired IS NULL OR shots_fired >= 0),
    shots_hit INTEGER CHECK (shots_hit IS NULL OR shots_hit >= 0),
    FOREIGN KEY (dataset_id, match_id) REFERENCES fm_matches(dataset_id, match_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fm_user_preferences (
    email TEXT PRIMARY KEY,
    preferences_json JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fm_datasets_owner ON fm_datasets(owner_key, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_fm_etl_runs_dataset ON fm_etl_runs(dataset_id);
CREATE INDEX IF NOT EXISTS idx_fm_performances_dataset ON fm_performances(dataset_id);
