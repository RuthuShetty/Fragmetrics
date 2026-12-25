"""
Secure Email Authentication, One-Time Code Verification, Password Reset, and Guest Sessions.
- Passwords hashed with PBKDF2-HMAC-SHA256 + per-user random salt (no plaintext storage).
- Verification & reset codes stored strictly as salted HMAC-SHA256 hashes with expiry & attempt limits.
- Real SMTP delivery via configured environment credentials; strictly never pretends email was sent
  when SMTP is unconfigured. Development-only verification mode is locked to app_env == "development".
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import base64
import copy
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import smtplib
import sqlite3
import ssl
import struct
import time
import urllib.parse

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException
import qrcode

from app.config import Settings, get_settings

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,63}$")
CODE_TTL_SECONDS = 600  # 10 minutes
CODE_RESEND_COOLDOWN_SECONDS = 20
CODE_HOURLY_LIMIT = 5
MAX_CODE_ATTEMPTS = 5
MAX_2FA_ATTEMPTS = 5
TWO_FA_LOCKOUT_SECONDS = 300  # 5 minutes
LOGIN_ATTEMPT_WINDOW_SECONDS = 900  # 15 minutes
LOGIN_LOCKOUT_SECONDS = 900  # 15 minutes
MAX_LOGIN_ATTEMPTS_ACCOUNT = 5
MAX_LOGIN_ATTEMPTS_IP = 15
ACCESS_TOKEN_TTL_SECONDS = 1800  # 30 minutes
SESSION_TTL_DAYS = 7
ROTATION_GRACE_SECONDS = 15
TWO_FA_CHALLENGE_TTL_SECONDS = 300  # 5 minutes
RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
PBKDF2_ITERATIONS = 310_000


def _hash_refresh_token(raw_refresh: str) -> str:
    return hashlib.sha256(f"fm-refresh:{raw_refresh}".encode("utf-8")).hexdigest()

_PG_TABLE_PATTERN = re.compile(
    r"\b(users|verification_codes|sessions|recovery_codes|two_factor_challenges|user_preferences|rate_limits)\b"
)


def _translate_sql_to_postgres(sql: str) -> str:
    translated = _PG_TABLE_PATTERN.sub(lambda m: f"fm_{m.group(1)}", sql)
    return translated.replace("?", "%s")


class _PostgresAuthConnection:
    """Thin context-managed wrapper exposing sqlite3-like execute/commit over psycopg dict_row cursors."""

    def __init__(self, pg_conn: Any, dict_row_factory: Any) -> None:
        self._conn = pg_conn
        self._row_factory = dict_row_factory

    def __enter__(self) -> "_PostgresAuthConnection":
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        try:
            if exc_type is not None:
                self._conn.rollback()
            else:
                self._conn.commit()
        finally:
            self._conn.close()

    def execute(self, sql: str, params: Tuple[Any, ...] = ()) -> Any:
        pg_sql = _translate_sql_to_postgres(sql)
        cur = self._conn.cursor(row_factory=self._row_factory)
        cur.execute(pg_sql, params)
        return cur

    def commit(self) -> None:
        self._conn.commit()

_KEYSTORE_CACHE: Dict[str, bytes] = {}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _now_ts() -> int:
    return int(_now().timestamp())


def _default_db_path(settings: Settings) -> Path:
    if settings.auth_db_path.strip():
        return Path(settings.auth_db_path.strip())
    local_dir = Path(__file__).resolve().parents[2]
    # On Vercel Python serverless (/var/task is read-only), SQLite must use writable temp storage
    if os.environ.get("VERCEL") or not os.access(local_dir, os.W_OK):
        return Path("/tmp/fragmetrics_auth.db")
    return local_dir / "fragmetrics_auth.db"


def _stable_keystore_bytes(settings: Settings) -> bytes:
    configured = settings.auth_secret_key.strip()
    if configured:
        return hashlib.sha256(configured.encode("utf-8")).digest()

    if settings.is_production_runtime:
        raise HTTPException(
            status_code=503,
            detail=(
                "AUTH_SECRET_KEY environment variable is required in production/Vercel so "
                "verification codes, encrypted TOTP secrets, and backup recovery codes persist across serverless instances."
            ),
        )

    db_path = _default_db_path(settings)
    key_path = db_path.with_suffix(".key")
    cache_key = str(key_path.resolve()) if key_path.is_absolute() else str(key_path)
    if cache_key in _KEYSTORE_CACHE:
        return _KEYSTORE_CACHE[cache_key]

    if key_path.exists():
        raw_text = key_path.read_text(encoding="utf-8").strip()
        try:
            decoded = base64.urlsafe_b64decode(raw_text.encode("ascii"))
            if len(decoded) >= 32:
                _KEYSTORE_CACHE[cache_key] = decoded[:32]
                return _KEYSTORE_CACHE[cache_key]
        except Exception:
            pass

    key_path.parent.mkdir(parents=True, exist_ok=True)
    raw32 = secrets.token_bytes(32)
    encoded = base64.urlsafe_b64encode(raw32).decode("ascii")
    key_path.write_text(encoded, encoding="utf-8")
    try:
        os.chmod(key_path, 0o600)
    except OSError:
        pass
    _KEYSTORE_CACHE[cache_key] = raw32
    return raw32


def _hmac_secret(settings: Settings) -> bytes:
    return _stable_keystore_bytes(settings)


def _fernet(settings: Settings) -> Fernet:
    return Fernet(base64.urlsafe_b64encode(_stable_keystore_bytes(settings)))


def _encrypt_totp_secret(settings: Settings, secret: str) -> str:
    token = _fernet(settings).encrypt(secret.encode("utf-8")).decode("ascii")
    return f"enc:v1:{token}"


def _decrypt_totp_secret(settings: Settings, stored: Optional[str]) -> Optional[str]:
    if not stored:
        return None
    raw = str(stored).strip()
    if raw.startswith("enc:v1:"):
        token = raw[len("enc:v1:") :]
        try:
            return _fernet(settings).decrypt(token.encode("ascii")).decode("utf-8")
        except InvalidToken as exc:
            raise HTTPException(
                status_code=500,
                detail="Stored authenticator secret could not be decrypted with the active keystore.",
            ) from exc
    return raw


def normalise_email(email: str) -> str:
    cleaned = email.strip().lower()
    if not EMAIL_REGEX.match(cleaned) or len(cleaned) > 254:
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    return cleaned


def validate_password(password: str, confirm_password: Optional[str] = None) -> None:
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters long.")
    if len(password) > 128:
        raise HTTPException(status_code=400, detail="Password must not exceed 128 characters.")
    if not any(ch.isalpha() for ch in password) or not any(ch.isdigit() for ch in password):
        raise HTTPException(
            status_code=400,
            detail="Password must include at least one letter and one number.",
        )
    if confirm_password is not None and password != confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")


def hash_password(password: str, salt: Optional[bytes] = None) -> Tuple[str, str]:
    raw_salt = salt or os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), raw_salt, PBKDF2_ITERATIONS)
    return digest.hex(), raw_salt.hex()


def verify_password(password: str, expected_hash_hex: str, salt_hex: str) -> bool:
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        bytes.fromhex(salt_hex),
        PBKDF2_ITERATIONS,
    )
    return hmac.compare_digest(digest.hex(), expected_hash_hex)


def hash_verification_code(settings: Settings, email: str, purpose: str, code: str) -> str:
    msg = f"{purpose}:{email}:{code}".encode("utf-8")
    return hmac.new(_hmac_secret(settings), msg, hashlib.sha256).hexdigest()


# ---------------------------------------------------------------------------
# Standard RFC 6238 TOTP Two-Factor Authentication helpers (stdlib only)
# ---------------------------------------------------------------------------
def generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def compute_totp(secret: str, for_time: Optional[int] = None, interval: int = 30, digits: int = 6) -> str:
    padded = secret.upper() + "=" * ((8 - len(secret) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    counter = int((for_time if for_time is not None else int(time.time())) // interval)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (10**digits)
    return f"{code_int:0{digits}d}"


def verify_totp_code(secret: str, code: str, window: int = 1) -> bool:
    cleaned = re.sub(r"\s+", "", str(code or ""))
    if not re.fullmatch(r"\d{6}", cleaned):
        return False
    now_sec = int(time.time())
    for delta in range(-window, window + 1):
        expected = compute_totp(secret, for_time=now_sec + delta * 30)
        if hmac.compare_digest(expected, cleaned):
            return True
    return False


def _build_otpauth_uri(email: str, secret: str) -> str:
    label = urllib.parse.quote(f"FRAGMETRICS:{email}")
    return f"otpauth://totp/{label}?secret={secret}&issuer=FRAGMETRICS&algorithm=SHA1&digits=6&period=30"


def _generate_qr_data_url(otpauth_uri: str) -> str:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=3,
    )
    qr.add_data(otpauth_uri)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def _normalise_recovery_code(raw: str) -> str:
    return re.sub(r"[\s\-]+", "", str(raw or "")).upper()


def _hash_recovery_code(settings: Settings, email: str, norm_code: str) -> str:
    msg = f"recovery:{email}:{norm_code}".encode("utf-8")
    return hmac.new(_hmac_secret(settings), msg, hashlib.sha256).hexdigest()


DEFAULT_DASHBOARDS = {
    "/app/personal-analytics",
    "/app/pipeline",
    "/app/intelligence",
    "/app/regions",
    "/app/championships",
}
DEFAULT_DATE_RANGES = {"7d", "30d", "90d", "all"}
DEFAULT_EXPORT_FORMATS = {"csv", "xlsx", "pdf"}


def default_user_preferences() -> Dict[str, Any]:
    return {
        "default_dashboard": "/app/personal-analytics",
        "default_date_range": "all",
        "visible_metric_cards": {
            "average_kd": True,
            "best_agent": True,
            "best_map": True,
            "matches_win_rate": True,
            "overall_kda": True,
            "avg_kills_damage_hs": True,
        },
        "default_export_format": "csv",
        "notifications": {
            "email_notifications": False,
            "dataset_processing_alerts": False,
            "weekly_performance_summaries": False,
            "account_security_alerts": True,
        },
    }


def normalise_user_preferences(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    merged = default_user_preferences()
    if not isinstance(raw, dict):
        return merged

    dash = str(raw.get("default_dashboard") or "").strip()
    if dash in DEFAULT_DASHBOARDS:
        merged["default_dashboard"] = dash

    dr = str(raw.get("default_date_range") or "").strip()
    if dr in DEFAULT_DATE_RANGES:
        merged["default_date_range"] = dr

    fmt = str(raw.get("default_export_format") or "").strip().lower()
    if fmt in DEFAULT_EXPORT_FORMATS:
        merged["default_export_format"] = fmt

    cards = raw.get("visible_metric_cards")
    if isinstance(cards, dict):
        for k in list(merged["visible_metric_cards"].keys()):
            if k in cards:
                merged["visible_metric_cards"][k] = bool(cards[k])

    notifs = raw.get("notifications")
    if isinstance(notifs, dict):
        for k in list(merged["notifications"].keys()):
            if k in notifs:
                merged["notifications"][k] = bool(notifs[k])

    return merged


class AuthStore:
    def __init__(self, db_path: Optional[Path] = None) -> None:
        self._explicit_db_path = db_path
        self._initialised_paths: set[str] = set()
        self._initialised_pg_urls: set[str] = set()

    def _use_postgres(self, settings: Settings) -> bool:
        return self._explicit_db_path is None and settings.postgres_configured

    def is_ephemeral_serverless(self, settings: Optional[Settings] = None) -> bool:
        cfg = settings or get_settings()
        return cfg.is_production_runtime and not self._use_postgres(cfg) and self._explicit_db_path is None

    def storage_status(self, settings: Optional[Settings] = None) -> Dict[str, Any]:
        cfg = settings or get_settings()
        pg_ok = bool(cfg.postgres_configured)
        prod_runtime = cfg.is_production_runtime
        if self._use_postgres(cfg):
            backend = "postgresql"
            persistent = True
            missing: List[str] = []
            notice = "Authentication, sessions, refresh tokens, TOTP secrets, and recovery codes persist in PostgreSQL."
        elif prod_runtime and self._explicit_db_path is None:
            backend = "postgresql_missing"
            persistent = False
            missing = ["DATABASE_URL"]
            notice = (
                "DATABASE_URL is missing in this production/Vercel environment. "
                "SQLite and temporary filesystem fallbacks are disabled — configure PostgreSQL (DATABASE_URL) in Vercel."
            )
        else:
            backend = "local_sqlite"
            persistent = True
            missing = []
            notice = "Using local disk SQLite authentication storage (development mode)."
        if prod_runtime and not cfg.auth_secret_key.strip() and "AUTH_SECRET_KEY" not in missing:
            missing.append("AUTH_SECRET_KEY")
        return {
            "backend": backend,
            "persistent": persistent,
            "database_url_configured": pg_ok,
            "auth_secret_configured": bool(cfg.auth_secret_key.strip()),
            "missing_config": missing,
            "notice": notice,
        }

    def _require_persistent_2fa_storage(self, settings: Settings) -> None:
        if self.is_ephemeral_serverless(settings):
            raise HTTPException(
                status_code=503,
                detail=(
                    "Persistent PostgreSQL storage (DATABASE_URL) is required in production/Vercel "
                    "before enabling 2FA. Add DATABASE_URL in Vercel Environment Variables."
                ),
            )

    def _init_pg_schema(self, pg_conn: Any) -> None:
        from app.db.postgres_repo import postgres_repo

        postgres_repo.apply_migrations_on_conn(pg_conn)
        pg_conn.commit()

    def _conn(self, settings: Settings) -> Any:
        if self._use_postgres(settings):
            from psycopg.rows import dict_row
            from app.db.postgres_repo import postgres_repo

            try:
                pg_conn = postgres_repo.open_auth_connection(settings)
            except Exception as exc:
                raise HTTPException(
                    status_code=503,
                    detail="Persistent PostgreSQL authentication database is configured but unreachable. Verify DATABASE_URL.",
                ) from exc

            pg_key = settings.database_url.strip()
            if pg_key not in self._initialised_pg_urls:
                try:
                    self._init_pg_schema(pg_conn)
                except Exception as exc:
                    pg_conn.close()
                    raise HTTPException(
                        status_code=503,
                        detail=f"Failed initializing PostgreSQL authentication tables: {type(exc).__name__}.",
                    ) from exc
                self._initialised_pg_urls.add(pg_key)
            return _PostgresAuthConnection(pg_conn, dict_row)

        if self._explicit_db_path is None and settings.is_production_runtime:
            raise HTTPException(
                status_code=503,
                detail=(
                    "PostgreSQL (DATABASE_URL) is required in production/Vercel; "
                    "SQLite and temporary /tmp storage fallbacks are disabled."
                ),
            )

        path = self._explicit_db_path or _default_db_path(settings)
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(path), check_same_thread=False, timeout=15.0)
        conn.row_factory = sqlite3.Row
        key = str(path.resolve())
        if key not in self._initialised_paths:
            self._init_schema(conn)
            self._initialised_paths.add(key)
        return conn

    def _init_schema(self, conn: sqlite3.Connection) -> None:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                email TEXT PRIMARY KEY,
                password_hash TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                is_verified INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                verified_at TEXT
            );

            CREATE TABLE IF NOT EXISTS verification_codes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL,
                purpose TEXT NOT NULL,
                code_hash TEXT NOT NULL,
                expires_at INTEGER NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                consumed INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                mode TEXT NOT NULL,
                email TEXT,
                display_name TEXT NOT NULL,
                email_verified INTEGER NOT NULL DEFAULT 0,
                expires_at INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS user_preferences (
                email TEXT PRIMARY KEY,
                preferences_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS recovery_codes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL,
                code_hash TEXT NOT NULL,
                used INTEGER NOT NULL DEFAULT 0,
                used_at TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS two_factor_challenges (
                token_hash TEXT PRIMARY KEY,
                email TEXT NOT NULL,
                expires_at INTEGER NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                consumed INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS rate_limits (
                rate_key TEXT PRIMARY KEY,
                attempts INTEGER NOT NULL DEFAULT 0,
                window_start INTEGER NOT NULL,
                locked_until INTEGER NOT NULL DEFAULT 0
            );
            """
        )
        # Idempotent schema upgrades for existing databases
        user_cols = {r[1] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
        if "totp_secret" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN totp_secret TEXT")
        if "pending_totp_secret" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN pending_totp_secret TEXT")
        if "totp_enabled" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0")
        if "totp_attempts" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN totp_attempts INTEGER NOT NULL DEFAULT 0")
        if "totp_locked_until" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN totp_locked_until INTEGER NOT NULL DEFAULT 0")

        ch_cols = {r[1] for r in conn.execute("PRAGMA table_info(two_factor_challenges)").fetchall()}
        if "attempts" not in ch_cols:
            conn.execute("ALTER TABLE two_factor_challenges ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0")

        vc_cols = {r[1] for r in conn.execute("PRAGMA table_info(verification_codes)").fetchall()}
        if "pending_password_hash" not in vc_cols:
            conn.execute("ALTER TABLE verification_codes ADD COLUMN pending_password_hash TEXT")
        if "pending_password_salt" not in vc_cols:
            conn.execute("ALTER TABLE verification_codes ADD COLUMN pending_password_salt TEXT")

        sess_cols = {r[1] for r in conn.execute("PRAGMA table_info(sessions)").fetchall()}
        if "session_id" not in sess_cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN session_id TEXT")
        if "access_expires_at" not in sess_cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN access_expires_at INTEGER NOT NULL DEFAULT 0")
        if "refresh_token_hash" not in sess_cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN refresh_token_hash TEXT")
        if "prev_token" not in sess_cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN prev_token TEXT")
        if "prev_refresh_token_hash" not in sess_cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN prev_refresh_token_hash TEXT")
        if "rotated_at" not in sess_cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN rotated_at INTEGER NOT NULL DEFAULT 0")
        if "user_agent" not in sess_cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN user_agent TEXT")
        if "last_seen_at" not in sess_cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN last_seen_at TEXT")
        conn.commit()

    def _send_email_smtp(
        self,
        settings: Settings,
        recipient: str,
        subject: str,
        body: str,
        html_body: Optional[str] = None,
    ) -> None:
        raw_from = settings.smtp_from_email.strip()
        if " " in raw_from and "<" not in raw_from:
            # Handle "FRAGMETRICS user@gmail.com" -> "FRAGMETRICS <user@gmail.com>"
            parts = raw_from.rsplit(" ", 1)
            if "@" in parts[1]:
                raw_from = f"{parts[0]} <{parts[1]}>"

        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = raw_from
        msg["To"] = recipient
        msg.set_content(body)
        if html_body:
            msg.add_alternative(html_body, subtype="html")

        host = settings.smtp_host.strip()
        user = settings.smtp_user.strip()
        pwd = settings.smtp_password.strip()
        if host.lower() == "smtp.gmail.com":
            pwd = pwd.replace(" ", "")

        tls_context = ssl.create_default_context()
        try:
            if settings.smtp_use_ssl:
                with smtplib.SMTP_SSL(host, settings.smtp_port, timeout=15, context=tls_context) as server:
                    server.ehlo()
                    if user:
                        server.login(user, pwd)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(host, settings.smtp_port, timeout=15) as server:
                    server.ehlo()
                    if settings.smtp_use_tls:
                        server.starttls(context=tls_context)
                        server.ehlo()
                    if user:
                        server.login(user, pwd)
                    server.send_message(msg)
        except Exception as exc:
            raise HTTPException(
                status_code=502,
                detail=f"SMTP email delivery failed: {type(exc).__name__}. Verify SMTP credentials.",
            ) from exc

    def _issue_code(
        self,
        conn: sqlite3.Connection,
        settings: Settings,
        email: str,
        purpose: str,
        bypass_cooldown: bool = False,
        pending_password_hash: Optional[str] = None,
        pending_password_salt: Optional[str] = None,
    ) -> Dict[str, Optional[str]]:
        now_ts = _now_ts()

        recent_rows = conn.execute(
            """
            SELECT created_at FROM verification_codes
            WHERE email = ? AND purpose = ? AND created_at >= ?
            ORDER BY created_at DESC
            """,
            (email, purpose, now_ts - 3600),
        ).fetchall()

        if recent_rows and not bypass_cooldown:
            elapsed = now_ts - int(recent_rows[0]["created_at"])
            if elapsed < CODE_RESEND_COOLDOWN_SECONDS:
                wait_s = CODE_RESEND_COOLDOWN_SECONDS - elapsed
                raise HTTPException(
                    status_code=429,
                    detail=f"Please wait {wait_s}s before requesting another verification code.",
                )

        if len(recent_rows) >= CODE_HOURLY_LIMIT:
            raise HTTPException(
                status_code=429,
                detail="Too many verification code requests for this email. Try again later.",
            )

        if not settings.smtp_configured and not settings.dev_verification_enabled:
            raise HTTPException(
                status_code=503,
                detail=(
                    "Email delivery is not configured on this server (SMTP_HOST / SMTP_FROM_EMAIL missing). "
                    "Contact an administrator or configure SMTP credentials."
                ),
            )

        code = f"{secrets.randbelow(900000) + 100000:06d}"
        code_hash = hash_verification_code(settings, email, purpose, code)
        expires_at = now_ts + CODE_TTL_SECONDS

        # Invalidate older active codes for this email+purpose before saving the new hash
        conn.execute(
            "UPDATE verification_codes SET consumed = 1 WHERE email = ? AND purpose = ? AND consumed = 0",
            (email, purpose),
        )
        conn.execute(
            """
            INSERT INTO verification_codes (email, purpose, code_hash, expires_at, attempts, consumed, created_at, pending_password_hash, pending_password_salt)
            VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)
            """,
            (email, purpose, code_hash, expires_at, now_ts, pending_password_hash, pending_password_salt),
        )
        conn.commit()

        subject = (
            "Verify your FRAGMETRICS account"
            if purpose == "register"
            else "Reset your FRAGMETRICS password"
        )
        action_label = "verify your account" if purpose == "register" else "reset your password"
        body = (
            f"Your one-time code to {action_label} is: {code}\n\n"
            f"This code expires in {CODE_TTL_SECONDS // 60} minutes.\n"
            "If you didn't request this, ignore this email."
        )
        html_body = (
            '<div style="font-family:Arial,sans-serif;padding:25px">'
            "<h2>Welcome to FRAGMETRICS!</h2>"
            f"<p>Use the verification code below to {action_label}.</p>"
            f'<h1 style="letter-spacing:8px">{code}</h1>'
            f"<p>This code expires in {CODE_TTL_SECONDS // 60} minutes.</p>"
            "<p>If you didn't request this, ignore this email.</p>"
            "</div>"
        )

        if settings.smtp_configured:
            self._send_email_smtp(settings, email, subject, body, html_body=html_body)
            return {
                "delivery_status": "email_sent",
                "delivery_notice": f"A verification code was dispatched to {email}. Check your inbox.",
                "dev_only_verification_code": None,
            }

        # Strictly development-only fallback (never active in production)
        return {
            "delivery_status": "smtp_not_configured",
            "delivery_notice": (
                "SMTP email credentials are not configured on this server, so no email was sent. "
                "Using development-only verification mode."
            ),
            "dev_only_verification_code": code,
        }

    def _verify_code(
        self,
        conn: sqlite3.Connection,
        settings: Settings,
        email: str,
        purpose: str,
        raw_code: str,
    ) -> Dict[str, Any]:
        code = raw_code.strip()
        if not code.isdigit() or len(code) != 6:
            raise HTTPException(status_code=400, detail="Enter the 6-digit verification code.")

        row = conn.execute(
            """
            SELECT id, code_hash, expires_at, attempts, pending_password_hash, pending_password_salt FROM verification_codes
            WHERE email = ? AND purpose = ? AND consumed = 0
            ORDER BY id DESC LIMIT 1
            """,
            (email, purpose),
        ).fetchone()

        if not row:
            raise HTTPException(
                status_code=400,
                detail="No active verification code found. Request a new code.",
            )

        now_ts = _now_ts()
        if now_ts > int(row["expires_at"]):
            conn.execute(
                "UPDATE verification_codes SET consumed = 1 WHERE id = ? AND consumed = 0",
                (row["id"],),
            )
            conn.commit()
            raise HTTPException(
                status_code=400,
                detail="Verification code has expired. Request a new code.",
            )

        candidate_hash = hash_verification_code(settings, email, purpose, code)
        if not hmac.compare_digest(candidate_hash, row["code_hash"]):
            cur = conn.execute(
                """
                UPDATE verification_codes
                SET attempts = attempts + 1,
                    consumed = CASE WHEN attempts + 1 >= ? THEN 1 ELSE consumed END
                WHERE id = ? AND consumed = 0 AND attempts < ?
                """,
                (MAX_CODE_ATTEMPTS, row["id"], MAX_CODE_ATTEMPTS),
            )
            if (cur.rowcount or 0) == 0:
                conn.execute(
                    "UPDATE verification_codes SET consumed = 1 WHERE id = ? AND consumed = 0",
                    (row["id"],),
                )
                conn.commit()
                raise HTTPException(
                    status_code=429,
                    detail="Too many failed verification attempts. Request a new code.",
                )
            updated = conn.execute(
                "SELECT attempts, consumed FROM verification_codes WHERE id = ?",
                (row["id"],),
            ).fetchone()
            conn.commit()
            new_attempts = int(updated["attempts"]) if updated else MAX_CODE_ATTEMPTS
            if new_attempts >= MAX_CODE_ATTEMPTS or (updated and bool(updated["consumed"])):
                raise HTTPException(
                    status_code=429,
                    detail="Too many incorrect codes. Code invalidated — request a new one.",
                )
            remaining = MAX_CODE_ATTEMPTS - new_attempts
            raise HTTPException(
                status_code=400,
                detail=f"Invalid verification code ({remaining} attempts remaining).",
            )

        consume_cur = conn.execute(
            """
            UPDATE verification_codes
            SET consumed = 1
            WHERE id = ? AND consumed = 0 AND attempts < ? AND expires_at >= ?
            """,
            (row["id"], MAX_CODE_ATTEMPTS, now_ts),
        )
        conn.commit()
        if (consume_cur.rowcount or 0) == 0:
            raise HTTPException(
                status_code=400,
                detail="Verification code already used, expired, or locked. Request a new code.",
            )
        return {
            "pending_password_hash": row["pending_password_hash"],
            "pending_password_salt": row["pending_password_salt"],
        }

    def _create_session(
        self,
        conn: Any,
        mode: str,
        display_name: str,
        email: Optional[str] = None,
        email_verified: bool = False,
        user_agent: Optional[str] = None,
        two_factor_enabled: bool = False,
    ) -> dict:
        token = secrets.token_urlsafe(32)
        refresh_token = secrets.token_urlsafe(32)
        refresh_hash = _hash_refresh_token(refresh_token)
        session_id = secrets.token_hex(6)
        created = _now()
        created_iso = created.isoformat()
        access_expires_at = int((created + timedelta(seconds=ACCESS_TOKEN_TTL_SECONDS)).timestamp())
        expires_at = int((created + timedelta(days=SESSION_TTL_DAYS)).timestamp())
        ua = (user_agent or "Web Browser")[:160]
        conn.execute(
            """
            INSERT INTO sessions (token, session_id, mode, email, display_name, email_verified, expires_at, access_expires_at, refresh_token_hash, created_at, user_agent, last_seen_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                token,
                session_id,
                mode,
                email,
                display_name,
                1 if email_verified else 0,
                expires_at,
                access_expires_at,
                refresh_hash,
                created_iso,
                ua,
                created_iso,
            ),
        )
        remaining_recovery = 0
        if email:
            remaining_recovery = self._count_remaining_recovery_codes(conn, email)
        conn.commit()
        return {
            "session_token": token,
            "_refresh_token": refresh_token,
            "session": {
                "session_id": session_id,
                "mode": mode,
                "email": email,
                "display_name": display_name,
                "email_verified": email_verified,
                "two_factor_enabled": two_factor_enabled,
                "recovery_codes_remaining": remaining_recovery,
                "expires_at": expires_at,
                "created_at": created_iso,
            },
        }

    def _hydrate_session_payload(
        self, conn: Any, row: Any, new_expires_at: int
    ) -> Dict[str, Any]:
        two_fa = False
        remaining_recovery = 0
        if row["email"]:
            urow = conn.execute(
                "SELECT totp_enabled FROM users WHERE email = ?",
                (row["email"],),
            ).fetchone()
            two_fa = bool(urow and urow["totp_enabled"])
            remaining_recovery = self._count_remaining_recovery_codes(conn, str(row["email"]))
        return {
            "session_id": row["session_id"],
            "mode": row["mode"],
            "email": row["email"],
            "display_name": row["display_name"],
            "email_verified": bool(row["email_verified"]),
            "two_factor_enabled": two_fa,
            "recovery_codes_remaining": remaining_recovery,
            "expires_at": new_expires_at,
            "created_at": row["created_at"],
        }

    def _rotate_session_tokens_conn(
        self, conn: Any, refresh_token: str
    ) -> Tuple[Optional[Dict[str, Any]], Optional[str], Optional[str], bool]:
        """Validate a refresh token and atomically rotate both access and refresh tokens."""
        refresh_hash = _hash_refresh_token(refresh_token)
        row = conn.execute(
            "SELECT token, session_id, mode, email, display_name, email_verified, expires_at, refresh_token_hash, created_at FROM sessions WHERE refresh_token_hash = ?",
            (refresh_hash,),
        ).fetchone()
        if not row:
            return None, None, None, True
        now_ts = _now_ts()
        if now_ts > int(row["expires_at"]):
            conn.execute("DELETE FROM sessions WHERE token = ?", (row["token"],))
            conn.commit()
            return None, None, None, True

        new_access = secrets.token_urlsafe(32)
        new_refresh = secrets.token_urlsafe(32)
        new_refresh_hash = _hash_refresh_token(new_refresh)
        now_dt = _now()
        new_access_exp = int((now_dt + timedelta(seconds=ACCESS_TOKEN_TTL_SECONDS)).timestamp())
        new_expires_at = int((now_dt + timedelta(days=SESSION_TTL_DAYS)).timestamp())
        conn.execute(
            """
            UPDATE sessions
            SET prev_token = ?, prev_refresh_token_hash = ?, rotated_at = ?,
                token = ?, refresh_token_hash = ?, access_expires_at = ?, expires_at = ?, last_seen_at = ?
            WHERE token = ?
            """,
            (
                row["token"],
                row["refresh_token_hash"],
                now_ts,
                new_access,
                new_refresh_hash,
                new_access_exp,
                new_expires_at,
                now_dt.isoformat(),
                row["token"],
            ),
        )
        session = self._hydrate_session_payload(conn, row, new_expires_at)
        conn.commit()
        return session, new_access, new_refresh, False

    def refresh_session(
        self, refresh_token: Optional[str], settings: Optional[Settings] = None
    ) -> dict:
        cfg = settings or get_settings()
        cleaned = (refresh_token or "").strip()
        if not cleaned:
            raise HTTPException(status_code=401, detail="Refresh token required.")
        with self._conn(cfg) as conn:
            session, new_access, new_refresh, expired = self._rotate_session_tokens_conn(conn, cleaned)
        if not session or not new_access or not new_refresh:
            raise HTTPException(
                status_code=401,
                detail="Session expired or revoked. Please sign in again.",
            )
        return {
            "session_token": new_access,
            "_refresh_token": new_refresh,
            "session": session,
        }

    def get_status(
        self,
        token: Optional[str],
        refresh_token: Optional[str] = None,
        settings: Optional[Settings] = None,
    ) -> dict:
        cfg = settings or get_settings()
        session = None
        rotated_access: Optional[str] = None
        rotated_refresh: Optional[str] = None
        session_expired = False

        if token or refresh_token:
            with self._conn(cfg) as conn:
                now_ts = _now_ts()
                row = None
                via_grace_prev_token = False
                if token:
                    row = conn.execute(
                        "SELECT token, session_id, mode, email, display_name, email_verified, expires_at, access_expires_at, rotated_at, created_at FROM sessions WHERE token = ?",
                        (token,),
                    ).fetchone()
                    if not row:
                        grace_row = conn.execute(
                            "SELECT token, session_id, mode, email, display_name, email_verified, expires_at, access_expires_at, rotated_at, created_at FROM sessions WHERE prev_token = ? AND rotated_at >= ?",
                            (token, now_ts - ROTATION_GRACE_SECONDS),
                        ).fetchone()
                        if grace_row:
                            row = grace_row
                            via_grace_prev_token = True
                if row:
                    access_exp = int(row["access_expires_at"] or 0)
                    if now_ts > int(row["expires_at"]):
                        conn.execute("DELETE FROM sessions WHERE token = ?", (row["token"],))
                        conn.commit()
                        session_expired = True
                    elif (not via_grace_prev_token) and access_exp and now_ts > access_exp:
                        if refresh_token:
                            session, rotated_access, rotated_refresh, session_expired = self._rotate_session_tokens_conn(
                                conn, refresh_token
                            )
                        else:
                            session_expired = True
                    else:
                        new_expires_at = int((_now() + timedelta(days=SESSION_TTL_DAYS)).timestamp())
                        conn.execute(
                            "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token = ?",
                            (_now().isoformat(), new_expires_at, row["token"]),
                        )
                        session = self._hydrate_session_payload(conn, row, new_expires_at)
                        conn.commit()
                elif refresh_token:
                    session, rotated_access, rotated_refresh, session_expired = self._rotate_session_tokens_conn(
                        conn, refresh_token
                    )
                    if not session and refresh_token:
                        prev_hash = _hash_refresh_token(refresh_token)
                        grace_ref_row = conn.execute(
                            "SELECT token, session_id, mode, email, display_name, email_verified, expires_at, created_at FROM sessions WHERE prev_refresh_token_hash = ? AND rotated_at >= ? AND expires_at > ?",
                            (prev_hash, now_ts - ROTATION_GRACE_SECONDS, now_ts),
                        ).fetchone()
                        if grace_ref_row:
                            session = self._hydrate_session_payload(
                                conn, grace_ref_row, int(grace_ref_row["expires_at"])
                            )
                            session_expired = False
                elif token:
                    session_expired = True

        result = {
            "smtp_configured": cfg.smtp_configured,
            "app_env": cfg.app_env,
            "dev_verification_available": cfg.dev_verification_enabled,
            "auth_storage": self.storage_status(cfg),
            "session_expired": session_expired,
            "email_delivery_notice": (
                "SMTP email delivery is configured."
                if cfg.smtp_configured
                else (
                    "SMTP credentials are not configured on this server; development-only code verification is enabled."
                    if cfg.dev_verification_enabled
                    else "SMTP email delivery is not configured on this server."
                )
            ),
            "session": session,
        }
        if rotated_access and rotated_refresh:
            result["_rotated_access_token"] = rotated_access
            result["_rotated_refresh_token"] = rotated_refresh
        return result

    def register(
        self,
        email: str,
        password: str,
        confirm_password: str,
        settings: Optional[Settings] = None,
    ) -> dict:
        cfg = settings or get_settings()
        norm_email = normalise_email(email)
        validate_password(password, confirm_password)
        pwd_hash, pwd_salt = hash_password(password)

        with self._conn(cfg) as conn:
            existing = conn.execute(
                "SELECT email, is_verified FROM users WHERE email = ?",
                (norm_email,),
            ).fetchone()
            if existing and bool(existing["is_verified"]):
                raise HTTPException(
                    status_code=409,
                    detail="An account with this email address already exists. Sign in instead.",
                )

            delivery = self._issue_code(
                conn,
                cfg,
                norm_email,
                "register",
                bypass_cooldown=existing is None,
                pending_password_hash=pwd_hash,
                pending_password_salt=pwd_salt,
            )
            now_iso = _now().isoformat()
            if not existing:
                conn.execute(
                    "INSERT INTO users (email, password_hash, password_salt, is_verified, created_at) VALUES (?, ?, ?, 0, ?)",
                    (norm_email, pwd_hash, pwd_salt, now_iso),
                )
            conn.commit()

        return {
            "status": "verification_required",
            "email": norm_email,
            **delivery,
        }

    def verify_email(self, email: str, code: str, settings: Optional[Settings] = None) -> dict:
        cfg = settings or get_settings()
        norm_email = normalise_email(email)
        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT email, is_verified FROM users WHERE email = ?",
                (norm_email,),
            ).fetchone()
            if not user:
                raise HTTPException(status_code=404, detail="No pending registration found for this email.")

            verified_meta = self._verify_code(conn, cfg, norm_email, "register", code)
            p_hash = verified_meta.get("pending_password_hash")
            p_salt = verified_meta.get("pending_password_salt")
            if p_hash and p_salt:
                conn.execute(
                    "UPDATE users SET is_verified = 1, verified_at = ?, password_hash = ?, password_salt = ? WHERE email = ?",
                    (_now().isoformat(), p_hash, p_salt, norm_email),
                )
            else:
                conn.execute(
                    "UPDATE users SET is_verified = 1, verified_at = ? WHERE email = ?",
                    (_now().isoformat(), norm_email),
                )
            conn.commit()
            display_name = norm_email.split("@", 1)[0]
            return self._create_session(conn, "authenticated", display_name, email=norm_email, email_verified=True)

    def resend_code(self, email: str, settings: Optional[Settings] = None) -> dict:
        cfg = settings or get_settings()
        norm_email = normalise_email(email)
        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT email, is_verified FROM users WHERE email = ?",
                (norm_email,),
            ).fetchone()
            if not user:
                raise HTTPException(status_code=404, detail="No account found for this email address.")
            if bool(user["is_verified"]):
                raise HTTPException(
                    status_code=400,
                    detail="This email is already verified. Sign in with your email and password.",
                )
            delivery = self._issue_code(conn, cfg, norm_email, "register")
            return {"status": "verification_required", "email": norm_email, **delivery}

    def _count_remaining_recovery_codes(self, conn: sqlite3.Connection, email: str) -> int:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM recovery_codes WHERE email = ? AND used = 0",
            (email,),
        ).fetchone()
        return int(row["cnt"]) if row else 0

    def _generate_and_store_recovery_codes(
        self, conn: sqlite3.Connection, cfg: Settings, email: str, count: int = 8
    ) -> List[str]:
        conn.execute("DELETE FROM recovery_codes WHERE email = ?", (email,))
        created_iso = _now().isoformat()
        codes: List[str] = []
        seen: set[str] = set()
        while len(codes) < count:
            raw = "".join(secrets.choice(RECOVERY_CODE_ALPHABET) for _ in range(8))
            if raw in seen:
                continue
            seen.add(raw)
            formatted = f"{raw[:4]}-{raw[4:]}"
            codes.append(formatted)
            conn.execute(
                "INSERT INTO recovery_codes (email, code_hash, used, created_at) VALUES (?, ?, 0, ?)",
                (email, _hash_recovery_code(cfg, email, raw), created_iso),
            )
        return codes

    def _consume_recovery_code(
        self, conn: sqlite3.Connection, cfg: Settings, email: str, raw_code: str
    ) -> bool:
        norm = _normalise_recovery_code(raw_code)
        if len(norm) != 8:
            return False
        candidate_hash = _hash_recovery_code(cfg, email, norm)
        cur = conn.execute(
            "UPDATE recovery_codes SET used = 1, used_at = ? WHERE email = ? AND code_hash = ? AND used = 0",
            (_now().isoformat(), email, candidate_hash),
        )
        return (cur.rowcount or 0) == 1

    def _verify_totp_or_recovery(
        self,
        conn: Any,
        cfg: Settings,
        email: str,
        encrypted_totp_secret: Optional[str],
        code: str,
    ) -> bool:
        plain_secret = _decrypt_totp_secret(cfg, encrypted_totp_secret)
        if plain_secret and verify_totp_code(plain_secret, code):
            return True
        return self._consume_recovery_code(conn, cfg, email, code)

    def _assert_not_2fa_locked(self, user_row: Any) -> None:
        now_ts = _now_ts()
        locked_until = int(user_row["totp_locked_until"] or 0)
        if locked_until > now_ts:
            wait_s = locked_until - now_ts
            raise HTTPException(
                status_code=429,
                detail=f"Too many failed 2FA attempts. Wait {wait_s}s before trying again.",
            )

    def _reset_2fa_attempts(self, conn: Any, email: str) -> None:
        conn.execute(
            "UPDATE users SET totp_attempts = 0, totp_locked_until = 0 WHERE email = ?",
            (email,),
        )

    def _record_2fa_failure(
        self,
        conn: Any,
        email: str,
        user_row: Any,
        status_code: int = 401,
        label: str = "Invalid 6-digit authenticator code.",
    ) -> None:
        now_ts = _now_ts()
        lock_until = now_ts + TWO_FA_LOCKOUT_SECONDS
        cur = conn.execute(
            """
            UPDATE users
            SET totp_attempts = CASE
                    WHEN totp_locked_until > 0 AND totp_locked_until <= ? THEN 1
                    ELSE totp_attempts + 1
                END,
                totp_locked_until = CASE
                    WHEN (CASE WHEN totp_locked_until > 0 AND totp_locked_until <= ? THEN 1 ELSE totp_attempts + 1 END) >= ?
                    THEN ?
                    ELSE 0
                END
            WHERE email = ? AND (totp_locked_until = 0 OR totp_locked_until <= ?)
            """,
            (now_ts, now_ts, MAX_2FA_ATTEMPTS, lock_until, email, now_ts),
        )
        if (cur.rowcount or 0) == 0:
            conn.commit()
            raise HTTPException(
                status_code=429,
                detail=f"Too many failed 2FA attempts ({MAX_2FA_ATTEMPTS}/{MAX_2FA_ATTEMPTS}). Verification paused.",
            )
        updated = conn.execute(
            "SELECT totp_attempts, totp_locked_until FROM users WHERE email = ?",
            (email,),
        ).fetchone()
        conn.commit()
        new_attempts = int(updated["totp_attempts"]) if updated else MAX_2FA_ATTEMPTS
        locked_val = int(updated["totp_locked_until"]) if updated else lock_until
        if locked_val > now_ts or new_attempts >= MAX_2FA_ATTEMPTS:
            raise HTTPException(
                status_code=429,
                detail=(
                    f"Too many failed 2FA attempts ({MAX_2FA_ATTEMPTS}/{MAX_2FA_ATTEMPTS}). "
                    f"Verification paused for {TWO_FA_LOCKOUT_SECONDS // 60} minutes."
                ),
            )
        remaining = MAX_2FA_ATTEMPTS - new_attempts
        raise HTTPException(
            status_code=status_code,
            detail=f"{label} ({remaining} attempts remaining).",
        )

    def _create_two_factor_challenge(
        self, conn: Any, email: str
    ) -> str:
        now_ts = _now_ts()
        conn.execute("DELETE FROM two_factor_challenges WHERE expires_at <= ? OR consumed = 1", (now_ts,))
        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        conn.execute(
            """
            INSERT INTO two_factor_challenges (token_hash, email, expires_at, attempts, consumed, created_at)
            VALUES (?, ?, ?, 0, 0, ?)
            """,
            (token_hash, email, now_ts + TWO_FA_CHALLENGE_TTL_SECONDS, now_ts),
        )
        conn.commit()
        return raw_token

    def _assert_rate_limit_not_locked(
        self, conn: Any, keys: List[str], now_ts: int, label: str = "Too many attempts."
    ) -> None:
        for key in keys:
            row = conn.execute(
                "SELECT locked_until FROM rate_limits WHERE rate_key = ?",
                (key,),
            ).fetchone()
            if row and int(row["locked_until"] or 0) > now_ts:
                wait_s = int(row["locked_until"]) - now_ts
                raise HTTPException(
                    status_code=429,
                    detail=f"{label} Try again in {wait_s}s.",
                )

    def _record_rate_limit_attempt(
        self,
        conn: Any,
        rate_key: str,
        max_attempts: int,
        window_seconds: int,
        lockout_seconds: int,
        now_ts: int,
    ) -> Tuple[int, int]:
        cutoff = now_ts - window_seconds
        lock_target = now_ts + lockout_seconds
        row = conn.execute(
            """
            INSERT INTO rate_limits (rate_key, attempts, window_start, locked_until)
            VALUES (?, 1, ?, 0)
            ON CONFLICT(rate_key) DO UPDATE SET
                attempts = CASE
                    WHEN rate_limits.window_start < ? OR (rate_limits.locked_until > 0 AND rate_limits.locked_until <= ?) THEN 1
                    ELSE rate_limits.attempts + 1
                END,
                window_start = CASE
                    WHEN rate_limits.window_start < ? OR (rate_limits.locked_until > 0 AND rate_limits.locked_until <= ?) THEN excluded.window_start
                    ELSE rate_limits.window_start
                END,
                locked_until = CASE
                    WHEN (CASE WHEN rate_limits.window_start < ? OR (rate_limits.locked_until > 0 AND rate_limits.locked_until <= ?) THEN 1 ELSE rate_limits.attempts + 1 END) >= ?
                    THEN ?
                    ELSE 0
                END
            RETURNING attempts, locked_until
            """,
            (
                rate_key,
                now_ts,
                cutoff,
                now_ts,
                cutoff,
                now_ts,
                cutoff,
                now_ts,
                max_attempts,
                lock_target,
            ),
        ).fetchone()
        return int(row["attempts"]), int(row["locked_until"])

    def _clear_rate_limit(self, conn: Any, rate_key: str) -> None:
        conn.execute("DELETE FROM rate_limits WHERE rate_key = ?", (rate_key,))

    def login(
        self,
        email: str,
        password: str,
        totp_code: Optional[str] = None,
        user_agent: Optional[str] = None,
        client_ip: Optional[str] = None,
        settings: Optional[Settings] = None,
    ) -> dict:
        cfg = settings or get_settings()
        norm_email = normalise_email(email)
        if not password:
            raise HTTPException(status_code=400, detail="Enter your password.")

        ip_clean = (client_ip or "").strip()[:64]
        acct_key = f"login_acct:{norm_email}"
        ip_key = f"login_ip:{ip_clean}" if ip_clean else None
        limit_keys = [acct_key] + ([ip_key] if ip_key else [])

        with self._conn(cfg) as conn:
            now_ts = _now_ts()
            self._assert_rate_limit_not_locked(
                conn,
                limit_keys,
                now_ts,
                label="Too many failed sign-in attempts.",
            )

            user = conn.execute(
                "SELECT email, password_hash, password_salt, is_verified, totp_secret, totp_enabled, totp_attempts, totp_locked_until FROM users WHERE email = ?",
                (norm_email,),
            ).fetchone()
            if not user or not verify_password(password, user["password_hash"], user["password_salt"]):
                acct_att, acct_locked = self._record_rate_limit_attempt(
                    conn,
                    acct_key,
                    MAX_LOGIN_ATTEMPTS_ACCOUNT,
                    LOGIN_ATTEMPT_WINDOW_SECONDS,
                    LOGIN_LOCKOUT_SECONDS,
                    now_ts,
                )
                ip_locked = 0
                if ip_key:
                    _, ip_locked = self._record_rate_limit_attempt(
                        conn,
                        ip_key,
                        MAX_LOGIN_ATTEMPTS_IP,
                        LOGIN_ATTEMPT_WINDOW_SECONDS,
                        LOGIN_LOCKOUT_SECONDS,
                        now_ts,
                    )
                conn.commit()
                if acct_locked > now_ts or ip_locked > now_ts:
                    raise HTTPException(
                        status_code=429,
                        detail="Too many failed sign-in attempts. Please wait 15 minutes before trying again.",
                    )
                remaining = MAX_LOGIN_ATTEMPTS_ACCOUNT - acct_att
                raise HTTPException(
                    status_code=401,
                    detail=f"Invalid email or password ({remaining} attempts remaining).",
                )

            self._clear_rate_limit(conn, acct_key)
            conn.commit()

            if not bool(user["is_verified"]):
                raise HTTPException(
                    status_code=403,
                    detail="Email address is not verified yet. Enter your verification code or request a new one.",
                )

            two_fa_enabled = bool(user["totp_enabled"] and user["totp_secret"])
            if two_fa_enabled:
                self._assert_not_2fa_locked(user)
                if not totp_code or not str(totp_code).strip():
                    challenge_token = self._create_two_factor_challenge(conn, norm_email)
                    return {
                        "status": "two_factor_required",
                        "challenge_token": challenge_token,
                        "email": norm_email,
                        "message": "Two-factor authentication is enabled. Enter your 6-digit authenticator code or a single-use backup recovery code.",
                    }
                if not self._verify_totp_or_recovery(conn, cfg, norm_email, user["totp_secret"], str(totp_code)):
                    self._record_2fa_failure(
                        conn,
                        norm_email,
                        user,
                        status_code=401,
                        label="Invalid or expired two-factor authentication code.",
                    )
                self._reset_2fa_attempts(conn, norm_email)

            display_name = norm_email.split("@", 1)[0]
            return self._create_session(
                conn,
                "authenticated",
                display_name,
                email=norm_email,
                email_verified=True,
                user_agent=user_agent,
                two_factor_enabled=two_fa_enabled,
            )

    def verify_two_factor_login(
        self,
        challenge_token: str,
        code: str,
        user_agent: Optional[str] = None,
        settings: Optional[Settings] = None,
    ) -> dict:
        cfg = settings or get_settings()
        cleaned_token = (challenge_token or "").strip()
        if not cleaned_token:
            raise HTTPException(status_code=400, detail="Missing two-factor challenge token. Sign in again.")
        cleaned_code = (code or "").strip()
        if not cleaned_code:
            raise HTTPException(status_code=400, detail="Enter your 6-digit authenticator code or backup recovery code.")

        token_hash = hashlib.sha256(cleaned_token.encode("utf-8")).hexdigest()
        now_ts = _now_ts()
        with self._conn(cfg) as conn:
            challenge = conn.execute(
                "SELECT token_hash, email, expires_at, attempts, consumed FROM two_factor_challenges WHERE token_hash = ?",
                (token_hash,),
            ).fetchone()
            if not challenge or bool(challenge["consumed"]):
                raise HTTPException(
                    status_code=401,
                    detail="Two-factor authentication challenge is invalid or already used. Sign in again.",
                )
            if now_ts > int(challenge["expires_at"]):
                conn.execute("UPDATE two_factor_challenges SET consumed = 1 WHERE token_hash = ?", (token_hash,))
                conn.commit()
                raise HTTPException(
                    status_code=401,
                    detail="Two-factor authentication session expired. Please enter your email and password again.",
                )

            email = str(challenge["email"]).lower().strip()
            user = conn.execute(
                "SELECT email, is_verified, totp_secret, totp_enabled, totp_attempts, totp_locked_until FROM users WHERE email = ?",
                (email,),
            ).fetchone()
            if not user or not bool(user["is_verified"]) or not bool(user["totp_enabled"]) or not user["totp_secret"]:
                raise HTTPException(status_code=401, detail="Two-factor configuration unavailable for this account.")

            self._assert_not_2fa_locked(user)

            if not self._verify_totp_or_recovery(conn, cfg, email, user["totp_secret"], cleaned_code):
                conn.execute(
                    """
                    UPDATE two_factor_challenges
                    SET attempts = attempts + 1,
                        consumed = CASE WHEN attempts + 1 >= ? THEN 1 ELSE consumed END
                    WHERE token_hash = ? AND consumed = 0 AND attempts < ?
                    """,
                    (MAX_2FA_ATTEMPTS, token_hash, MAX_2FA_ATTEMPTS),
                )
                self._record_2fa_failure(
                    conn,
                    email,
                    user,
                    status_code=401,
                    label="Invalid or already used authenticator / backup recovery code.",
                )

            consume_ch = conn.execute(
                "UPDATE two_factor_challenges SET consumed = 1 WHERE token_hash = ? AND consumed = 0 AND expires_at >= ?",
                (token_hash, now_ts),
            )
            if (consume_ch.rowcount or 0) == 0:
                conn.rollback()
                raise HTTPException(
                    status_code=401,
                    detail="Two-factor authentication challenge is invalid or already used. Sign in again.",
                )
            self._reset_2fa_attempts(conn, email)
            display_name = email.split("@", 1)[0]
            return self._create_session(
                conn,
                "authenticated",
                display_name,
                email=email,
                email_verified=True,
                user_agent=user_agent,
                two_factor_enabled=True,
            )

    def forgot_password(self, email: str, settings: Optional[Settings] = None) -> dict:
        cfg = settings or get_settings()
        norm_email = normalise_email(email)
        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT email, is_verified FROM users WHERE email = ?",
                (norm_email,),
            ).fetchone()
            if not user or not bool(user["is_verified"]):
                if not cfg.smtp_configured and not cfg.dev_verification_enabled:
                    raise HTTPException(
                        status_code=503,
                        detail="Email delivery is not configured on this server (SMTP_HOST / SMTP_FROM_EMAIL missing).",
                    )
                return {
                    "status": "reset_requested",
                    "email": norm_email,
                    "delivery_status": "smtp_not_configured" if not cfg.smtp_configured else "email_sent",
                    "delivery_notice": (
                        "If a verified account matches this email, a password reset code has been prepared."
                        if cfg.smtp_configured
                        else "No verified account matched this email (and SMTP is not configured on this server)."
                    ),
                    "dev_only_verification_code": None,
                }

            delivery = self._issue_code(conn, cfg, norm_email, "reset")
            return {"status": "reset_requested", "email": norm_email, **delivery}

    def reset_password(
        self,
        email: str,
        code: str,
        new_password: str,
        confirm_password: str,
        settings: Optional[Settings] = None,
    ) -> dict:
        cfg = settings or get_settings()
        norm_email = normalise_email(email)
        validate_password(new_password, confirm_password)

        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT email, is_verified FROM users WHERE email = ?",
                (norm_email,),
            ).fetchone()
            if not user or not bool(user["is_verified"]):
                raise HTTPException(status_code=400, detail="Invalid or expired password reset request.")

            self._verify_code(conn, cfg, norm_email, "reset", code)
            pwd_hash, pwd_salt = hash_password(new_password)
            conn.execute(
                "UPDATE users SET password_hash = ?, password_salt = ? WHERE email = ?",
                (pwd_hash, pwd_salt, norm_email),
            )
            conn.execute("DELETE FROM sessions WHERE email = ?", (norm_email,))
            conn.commit()

        return {"status": "password_reset", "message": "Password updated cleanly. You can now sign in."}

    def start_guest(self, user_agent: Optional[str] = None, settings: Optional[Settings] = None) -> dict:
        cfg = settings or get_settings()
        with self._conn(cfg) as conn:
            return self._create_session(
                conn,
                "guest",
                "Guest Analyst",
                email=None,
                email_verified=False,
                user_agent=user_agent,
            )

    def logout(
        self,
        token: Optional[str],
        refresh_token: Optional[str] = None,
        settings: Optional[Settings] = None,
    ) -> dict:
        cfg = settings or get_settings()
        if token or refresh_token:
            with self._conn(cfg) as conn:
                if token:
                    conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                if refresh_token:
                    conn.execute(
                        "DELETE FROM sessions WHERE refresh_token_hash = ?",
                        (_hash_refresh_token(refresh_token),),
                    )
                conn.commit()
        return {"status": "logged_out"}

    def resolve_session_owner(
        self,
        token: Optional[str],
        refresh_token: Optional[str] = None,
        has_refresh_cookie: bool = False,
        settings: Optional[Settings] = None,
    ) -> Tuple[str, Optional[str], bool]:
        """Require a valid guest or authenticated session and return (owner_key, owner_email, is_guest)."""
        status = self.get_status(token, refresh_token=refresh_token, settings=settings)
        if status.get("session_expired") or (not status.get("session") and has_refresh_cookie):
            raise HTTPException(
                status_code=401,
                detail="Session expired. Please refresh or sign in again.",
            )
        sess = status.get("session")
        if not sess:
            raise HTTPException(
                status_code=401,
                detail="Active account or Guest session required.",
            )
        if sess.get("mode") == "authenticated" and sess.get("email"):
            email = str(sess["email"]).lower().strip()
            return f"user:{email}", email, False
        sid = str(sess.get("session_id") or "").strip()
        if not sid:
            raise HTTPException(
                status_code=401,
                detail="Active account or Guest session required.",
            )
        return f"guest:{sid}", None, True

    def _require_authenticated_email(
        self, token: Optional[str], settings: Optional[Settings] = None
    ) -> str:
        status = self.get_status(token, settings=settings)
        sess = status.get("session")
        if not sess or sess.get("mode") != "authenticated" or not sess.get("email"):
            raise HTTPException(status_code=401, detail="Authenticated account session required.")
        return str(sess["email"]).lower().strip()

    def _maybe_send_security_alert(
        self,
        cfg: Settings,
        conn: sqlite3.Connection,
        email: str,
        subject: str,
        summary_line: str,
    ) -> Dict[str, Any]:
        prefs = self._read_preferences_conn(conn, email, cfg)
        notifs = prefs.get("notifications", {})
        if not notifs.get("email_notifications") or not notifs.get("account_security_alerts"):
            return {"attempted": False, "sent": False, "detail": "Security email alerts disabled in user preferences."}
        if not cfg.smtp_configured:
            return {"attempted": False, "sent": False, "detail": "SMTP delivery is not configured on the server."}
        try:
            self._send_email_smtp(
                cfg,
                email,
                subject,
                f"{summary_line}\n\nTimestamp (UTC): {_now().isoformat()}\n\nIf you did not trigger this action, reset your password immediately.",
            )
            return {"attempted": True, "sent": True, "detail": f"Security alert dispatched to {email}."}
        except HTTPException as exc:
            return {"attempted": True, "sent": False, "detail": str(exc.detail)}

    def setup_two_factor(self, token: Optional[str], settings: Optional[Settings] = None) -> dict:
        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        self._require_persistent_2fa_storage(cfg)
        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT totp_secret, totp_enabled FROM users WHERE email = ?",
                (email,),
            ).fetchone()
            if user and bool(user["totp_enabled"]):
                raise HTTPException(
                    status_code=400,
                    detail="Two-factor authentication is already enabled. Verify your password to regenerate setup.",
                )
            secret = generate_totp_secret()
            encrypted = _encrypt_totp_secret(cfg, secret)
            conn.execute(
                "UPDATE users SET pending_totp_secret = ?, totp_enabled = 0 WHERE email = ?",
                (encrypted, email),
            )
            conn.commit()

        otpauth_uri = _build_otpauth_uri(email, secret)
        qr_code_data_url = _generate_qr_data_url(otpauth_uri)
        return {
            "enabled": False,
            "pending_verification": True,
            "secret": secret,
            "otpauth_uri": otpauth_uri,
            "qr_code_data_url": qr_code_data_url,
            "message": "Scan this QR code (or enter the setup key manually) in your authenticator app, then verify with the 6-digit code.",
        }

    def regenerate_two_factor_setup(
        self, token: Optional[str], password: Optional[str] = None, settings: Optional[Settings] = None
    ) -> dict:
        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        self._require_persistent_2fa_storage(cfg)
        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT password_hash, password_salt, totp_enabled FROM users WHERE email = ?",
                (email,),
            ).fetchone()
            if not user:
                raise HTTPException(status_code=404, detail="Account not found.")
            currently_enabled = bool(user["totp_enabled"])
            if currently_enabled:
                if not password or not verify_password(password, user["password_hash"], user["password_salt"]):
                    raise HTTPException(
                        status_code=401,
                        detail="Enter your current account password to regenerate authenticator setup.",
                    )
            secret = generate_totp_secret()
            encrypted = _encrypt_totp_secret(cfg, secret)
            conn.execute(
                "UPDATE users SET pending_totp_secret = ? WHERE email = ?",
                (encrypted, email),
            )
            conn.commit()

        otpauth_uri = _build_otpauth_uri(email, secret)
        qr_code_data_url = _generate_qr_data_url(otpauth_uri)
        return {
            "enabled": currently_enabled,
            "pending_verification": True,
            "secret": secret,
            "otpauth_uri": otpauth_uri,
            "qr_code_data_url": qr_code_data_url,
            "message": "New authenticator setup generated. Scan the QR code and verify with a 6-digit code to activate it.",
        }

    def enable_two_factor(
        self, token: Optional[str], code: str, settings: Optional[Settings] = None
    ) -> dict:
        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        self._require_persistent_2fa_storage(cfg)
        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT pending_totp_secret, totp_secret, totp_enabled, totp_attempts, totp_locked_until FROM users WHERE email = ?",
                (email,),
            ).fetchone()
            if not user:
                raise HTTPException(status_code=404, detail="Account not found.")
            self._assert_not_2fa_locked(user)
            candidate_encrypted = user["pending_totp_secret"] or (
                user["totp_secret"] if not bool(user["totp_enabled"]) else None
            )
            if not candidate_encrypted:
                if bool(user["totp_enabled"]):
                    return {
                        "enabled": True,
                        "recovery_codes": None,
                        "recovery_codes_remaining": self._count_remaining_recovery_codes(conn, email),
                        "message": "Two-factor authentication is already active.",
                    }
                raise HTTPException(status_code=400, detail="Initiate 2FA setup before verifying a code.")

            plain_secret = _decrypt_totp_secret(cfg, candidate_encrypted)
            if not plain_secret or not verify_totp_code(plain_secret, code):
                self._record_2fa_failure(
                    conn,
                    email,
                    user,
                    status_code=400,
                    label="Invalid 6-digit authenticator code.",
                )

            final_encrypted = _encrypt_totp_secret(cfg, plain_secret)
            conn.execute(
                "UPDATE users SET totp_secret = ?, pending_totp_secret = NULL, totp_enabled = 1, totp_attempts = 0, totp_locked_until = 0 WHERE email = ?",
                (final_encrypted, email),
            )
            recovery_codes = self._generate_and_store_recovery_codes(conn, cfg, email)
            conn.commit()
            alert = self._maybe_send_security_alert(
                cfg,
                conn,
                email,
                "FRAGMETRICS Security Alert — Two-Factor Authentication Enabled",
                "Two-factor authentication (TOTP) was activated or rotated on your FRAGMETRICS account.",
            )
        return {
            "enabled": True,
            "recovery_codes": recovery_codes,
            "recovery_codes_remaining": len(recovery_codes),
            "message": "Two-factor authentication is now enabled. Save your backup recovery codes now — they are only shown once.",
            "security_alert": alert,
        }

    def regenerate_recovery_codes(
        self, token: Optional[str], password: str, settings: Optional[Settings] = None
    ) -> dict:
        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        self._require_persistent_2fa_storage(cfg)
        if not password:
            raise HTTPException(status_code=400, detail="Enter your account password to generate new backup recovery codes.")
        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT password_hash, password_salt, totp_enabled FROM users WHERE email = ?",
                (email,),
            ).fetchone()
            if not user or not verify_password(password, user["password_hash"], user["password_salt"]):
                raise HTTPException(status_code=401, detail="Password is incorrect.")
            if not bool(user["totp_enabled"]):
                raise HTTPException(status_code=400, detail="Enable two-factor authentication before generating backup codes.")
            recovery_codes = self._generate_and_store_recovery_codes(conn, cfg, email)
            conn.commit()
            alert = self._maybe_send_security_alert(
                cfg,
                conn,
                email,
                "FRAGMETRICS Security Alert — Backup Recovery Codes Regenerated",
                "New single-use 2FA backup recovery codes were generated on your FRAGMETRICS account.",
            )
        return {
            "recovery_codes": recovery_codes,
            "recovery_codes_remaining": len(recovery_codes),
            "message": "Generated 8 fresh single-use backup recovery codes. Previous unused codes are now invalidated.",
            "security_alert": alert,
        }

    def disable_two_factor(
        self, token: Optional[str], password: str, code: str, settings: Optional[Settings] = None
    ) -> dict:
        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        if not password:
            raise HTTPException(status_code=400, detail="Enter your account password to disable 2FA.")
        with self._conn(cfg) as conn:
            user = conn.execute(
                "SELECT password_hash, password_salt, totp_secret, totp_enabled, totp_attempts, totp_locked_until FROM users WHERE email = ?",
                (email,),
            ).fetchone()
            if not user or not verify_password(password, user["password_hash"], user["password_salt"]):
                raise HTTPException(status_code=401, detail="Password is incorrect.")
            if not bool(user["totp_enabled"]) or not user["totp_secret"]:
                raise HTTPException(status_code=400, detail="Two-factor authentication is not currently enabled.")
            self._assert_not_2fa_locked(user)
            if not self._verify_totp_or_recovery(conn, cfg, email, user["totp_secret"], code):
                self._record_2fa_failure(
                    conn,
                    email,
                    user,
                    status_code=400,
                    label="Invalid 6-digit authenticator code or backup recovery code.",
                )
            conn.execute(
                "UPDATE users SET totp_enabled = 0, totp_secret = NULL, pending_totp_secret = NULL, totp_attempts = 0, totp_locked_until = 0 WHERE email = ?",
                (email,),
            )
            conn.execute("DELETE FROM recovery_codes WHERE email = ?", (email,))
            conn.commit()
            alert = self._maybe_send_security_alert(
                cfg,
                conn,
                email,
                "FRAGMETRICS Security Alert — Two-Factor Authentication Disabled",
                "Two-factor authentication was disabled on your FRAGMETRICS account.",
            )
        return {
            "enabled": False,
            "recovery_codes_remaining": 0,
            "message": "Two-factor authentication disabled cleanly.",
            "security_alert": alert,
        }

    def list_active_sessions(self, token: Optional[str], settings: Optional[Settings] = None) -> List[dict]:
        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        now_ts = _now_ts()
        with self._conn(cfg) as conn:
            conn.execute("DELETE FROM sessions WHERE email = ? AND expires_at <= ?", (email, now_ts))
            conn.commit()
            rows = conn.execute(
                """
                SELECT token, session_id, user_agent, created_at, last_seen_at, expires_at
                FROM sessions
                WHERE email = ? AND expires_at > ?
                ORDER BY created_at DESC
                """,
                (email, now_ts),
            ).fetchall()
        results: List[dict] = []
        for r in rows:
            sid = r["session_id"] or hashlib.sha256(str(r["token"]).encode()).hexdigest()[:12]
            results.append(
                {
                    "session_id": sid,
                    "user_agent": r["user_agent"] or "Web Browser",
                    "created_at": r["created_at"],
                    "last_seen_at": r["last_seen_at"] or r["created_at"],
                    "expires_at": int(r["expires_at"]),
                    "is_current": bool(token and hmac.compare_digest(str(r["token"]), str(token))),
                }
            )
        return results

    def revoke_session_by_id(
        self, token: Optional[str], target_session_id: str, settings: Optional[Settings] = None
    ) -> dict:
        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        with self._conn(cfg) as conn:
            rows = conn.execute(
                "SELECT token, session_id FROM sessions WHERE email = ?",
                (email,),
            ).fetchall()
            matched_token = None
            for r in rows:
                sid = r["session_id"] or hashlib.sha256(str(r["token"]).encode()).hexdigest()[:12]
                if sid == target_session_id:
                    matched_token = r["token"]
                    break
            if not matched_token:
                raise HTTPException(status_code=404, detail="Active session not found.")
            is_current = bool(token and hmac.compare_digest(str(matched_token), str(token)))
            conn.execute("DELETE FROM sessions WHERE token = ? AND email = ?", (matched_token, email))
            conn.commit()
        return {
            "status": "revoked",
            "session_id": target_session_id,
            "logged_out_current": is_current,
        }

    def revoke_other_sessions(self, token: Optional[str], settings: Optional[Settings] = None) -> dict:
        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        with self._conn(cfg) as conn:
            cur = conn.execute(
                "DELETE FROM sessions WHERE email = ? AND token != ?",
                (email, token or ""),
            )
            revoked = cur.rowcount or 0
            conn.commit()
            alert = self._maybe_send_security_alert(
                cfg,
                conn,
                email,
                "FRAGMETRICS Security Alert — Other Sessions Signed Out",
                f"Revoked {revoked} other active session(s) on your FRAGMETRICS account.",
            )
        return {
            "status": "revoked_others",
            "revoked_count": revoked,
            "message": f"Signed out of {revoked} other session(s).",
            "security_alert": alert,
        }

    def _read_preferences_conn(
        self, conn: Any, email: str, cfg: Settings
    ) -> Dict[str, Any]:
        from app.db.postgres_repo import postgres_repo

        if self._use_postgres(cfg):
            pg_prefs = postgres_repo.get_user_preferences(email, settings=cfg)
            if pg_prefs is not None:
                return normalise_user_preferences(pg_prefs)
            return default_user_preferences()
        row = conn.execute(
            "SELECT preferences_json FROM user_preferences WHERE email = ?",
            (email,),
        ).fetchone()
        if row and row["preferences_json"]:
            try:
                raw_pref = row["preferences_json"]
                parsed = raw_pref if isinstance(raw_pref, dict) else json.loads(raw_pref)
                return normalise_user_preferences(parsed)
            except Exception:
                pass
        return default_user_preferences()

    def get_preferences(self, token: Optional[str], settings: Optional[Settings] = None) -> dict:
        cfg = settings or get_settings()
        status = self.get_status(token, settings=cfg)
        sess = status.get("session")
        if not sess or sess.get("mode") != "authenticated" or not sess.get("email"):
            return {
                "scope": "guest_temporary",
                "persisted": False,
                "storage": "browser_session",
                "preferences": default_user_preferences(),
            }
        email = str(sess["email"]).lower().strip()
        with self._conn(cfg) as conn:
            prefs = self._read_preferences_conn(conn, email, cfg)
        return {
            "scope": "account",
            "persisted": True,
            "storage": "postgresql" if self._use_postgres(cfg) else "sqlite",
            "preferences": prefs,
        }

    def save_preferences(
        self, token: Optional[str], raw_prefs: Dict[str, Any], settings: Optional[Settings] = None
    ) -> dict:
        from app.db.postgres_repo import postgres_repo

        cfg = settings or get_settings()
        email = self._require_authenticated_email(token, cfg)
        normalised = normalise_user_preferences(raw_prefs)
        if self._use_postgres(cfg):
            pg_saved = postgres_repo.save_user_preferences(email, normalised, settings=cfg)
            if not pg_saved:
                raise HTTPException(
                    status_code=503,
                    detail="Failed persisting preferences to PostgreSQL.",
                )
            storage = "postgresql"
        else:
            with self._conn(cfg) as conn:
                conn.execute(
                    """
                    INSERT INTO user_preferences (email, preferences_json, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(email) DO UPDATE SET
                        preferences_json = excluded.preferences_json,
                        updated_at = excluded.updated_at
                    """,
                    (email, json.dumps(normalised), _now().isoformat()),
                )
                conn.commit()
            storage = "sqlite"
        return {
            "scope": "account",
            "persisted": True,
            "storage": storage,
            "preferences": normalised,
        }

    def submit_support_report(
        self,
        token: Optional[str],
        category: str,
        subject: str,
        message: str,
        client_ip: Optional[str] = None,
        has_refresh_cookie: bool = False,
        settings: Optional[Settings] = None,
    ) -> dict:
        cfg = settings or get_settings()
        status = self.get_status(token, settings=cfg)
        if status.get("session_expired") or (not status.get("session") and has_refresh_cookie):
            raise HTTPException(
                status_code=401,
                detail="Session expired. Please refresh or sign in again.",
            )
        sess = status.get("session")
        if not sess:
            raise HTTPException(
                status_code=401,
                detail="Active account or Guest session required.",
            )

        clean_subj = re.sub(r"[\r\n]+", " ", subject).strip()
        clean_msg = message.strip()
        if len(clean_subj) < 3 or len(clean_msg) < 10:
            raise HTTPException(
                status_code=400,
                detail="Provide a brief subject (min 3 chars) and detailed message (min 10 chars).",
            )
        if len(clean_subj) > 140 or len(clean_msg) > 2000:
            raise HTTPException(
                status_code=400,
                detail="Support subject must not exceed 140 characters and message must not exceed 2,000 characters.",
            )

        sid = str(sess.get("session_id") or (token or "")[:16]).strip()
        ip_clean = (client_ip or "").strip()[:64]
        sess_key = f"support_sess:{sid}"
        ip_key = f"support_ip:{ip_clean}" if ip_clean else None
        limit_keys = [sess_key] + ([ip_key] if ip_key else [])

        with self._conn(cfg) as conn:
            now_ts = _now_ts()
            self._assert_rate_limit_not_locked(
                conn,
                limit_keys,
                now_ts,
                label="Support submission limit reached.",
            )
            _, sess_locked = self._record_rate_limit_attempt(
                conn, sess_key, 4, 3600, 3600, now_ts
            )
            ip_locked = 0
            if ip_key:
                _, ip_locked = self._record_rate_limit_attempt(
                    conn, ip_key, 6, 3600, 3600, now_ts
                )
            conn.commit()
            if sess_locked > now_ts or ip_locked > now_ts:
                raise HTTPException(
                    status_code=429,
                    detail="Too many support submissions in a short period. Please try again later.",
                )

        reporter = (
            str(sess["email"])
            if sess.get("mode") == "authenticated" and sess.get("email")
            else f"Guest Analyst ({sid})"
        )
        cat_label = "Bug Report" if category == "bug" else "Support Request"
        recipient = cfg.smtp_user.strip() or cfg.smtp_from_email.strip()
        if not cfg.smtp_configured or not recipient:
            raise HTTPException(
                status_code=503,
                detail="Support email delivery is not configured on this server.",
            )
        self._send_email_smtp(
            cfg,
            recipient,
            f"FRAGMETRICS {cat_label}: {clean_subj}",
            f"Category: {cat_label}\nReporter: {reporter}\nUTC Time: {_now().isoformat()}\n\n{clean_msg}",
        )
        return {
            "delivered": True,
            "message": f"{cat_label} delivered successfully via SMTP.",
        }


auth_store = AuthStore()
