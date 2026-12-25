-- DB-backed per-account and per-IP rate limiting (PostgreSQL)

CREATE TABLE IF NOT EXISTS fm_rate_limits (
    rate_key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    window_start BIGINT NOT NULL,
    locked_until BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_fm_rate_limits_locked ON fm_rate_limits (locked_until);
