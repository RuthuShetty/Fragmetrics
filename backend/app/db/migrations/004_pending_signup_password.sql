-- Bind pending signup password hash & salt to verification code until verified

ALTER TABLE fm_verification_codes ADD COLUMN IF NOT EXISTS pending_password_hash TEXT;
ALTER TABLE fm_verification_codes ADD COLUMN IF NOT EXISTS pending_password_salt TEXT;
