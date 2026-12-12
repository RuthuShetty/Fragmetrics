-- FRAGMETRICS persistent authentication, session tracking, TOTP 2FA, and recovery code storage

CREATE TABLE IF NOT EXISTS fm_users (
    email TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    is_verified INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    verified_at TEXT,
    totp_secret TEXT,
    pending_totp_secret TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    totp_attempts INTEGER NOT NULL DEFAULT 0,
    totp_locked_until BIGINT NOT NULL DEFAULT 0
);

ALTER TABLE fm_users ADD COLUMN IF NOT EXISTS totp_secret TEXT;
ALTER TABLE fm_users ADD COLUMN IF NOT EXISTS pending_totp_secret TEXT;
ALTER TABLE fm_users ADD COLUMN IF NOT EXISTS totp_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE fm_users ADD COLUMN IF NOT EXISTS totp_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE fm_users ADD COLUMN IF NOT EXISTS totp_locked_until BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS fm_verification_codes (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL,
    purpose TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    consumed INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fm_verification_codes_lookup
    ON fm_verification_codes (email, purpose, consumed, id DESC);

CREATE TABLE IF NOT EXISTS fm_sessions (
    token TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    email TEXT,
    display_name TEXT NOT NULL,
    email_verified INTEGER NOT NULL DEFAULT 0,
    expires_at BIGINT NOT NULL,
    access_expires_at BIGINT NOT NULL DEFAULT 0,
    refresh_token_hash TEXT,
    prev_token TEXT,
    prev_refresh_token_hash TEXT,
    rotated_at BIGINT NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    user_agent TEXT,
    last_seen_at TEXT
);

ALTER TABLE fm_sessions ADD COLUMN IF NOT EXISTS session_id TEXT;
ALTER TABLE fm_sessions ADD COLUMN IF NOT EXISTS access_expires_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE fm_sessions ADD COLUMN IF NOT EXISTS refresh_token_hash TEXT;
ALTER TABLE fm_sessions ADD COLUMN IF NOT EXISTS prev_token TEXT;
ALTER TABLE fm_sessions ADD COLUMN IF NOT EXISTS prev_refresh_token_hash TEXT;
ALTER TABLE fm_sessions ADD COLUMN IF NOT EXISTS rotated_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE fm_sessions ADD COLUMN IF NOT EXISTS user_agent TEXT;
ALTER TABLE fm_sessions ADD COLUMN IF NOT EXISTS last_seen_at TEXT;

CREATE INDEX IF NOT EXISTS idx_fm_sessions_email ON fm_sessions (email);
CREATE INDEX IF NOT EXISTS idx_fm_sessions_expires ON fm_sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_fm_sessions_refresh_hash ON fm_sessions (refresh_token_hash);
CREATE INDEX IF NOT EXISTS idx_fm_sessions_prev_token ON fm_sessions (prev_token);
CREATE INDEX IF NOT EXISTS idx_fm_sessions_prev_refresh_hash ON fm_sessions (prev_refresh_token_hash);

CREATE TABLE IF NOT EXISTS fm_recovery_codes (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL REFERENCES fm_users (email) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    used_at TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fm_recovery_codes_lookup
    ON fm_recovery_codes (email, used);

CREATE TABLE IF NOT EXISTS fm_two_factor_challenges (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL REFERENCES fm_users (email) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    consumed INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
);

ALTER TABLE fm_two_factor_challenges ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_fm_2fa_challenges_email
    ON fm_two_factor_challenges (email, consumed);
