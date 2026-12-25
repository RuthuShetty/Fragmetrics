"""Tests for real email authentication, verification codes, password reset, security, and guest mode."""

from pathlib import Path
import sqlite3
from unittest.mock import MagicMock, patch

from app.config import Settings
from app.core.auth_store import AuthStore


def _make_settings(tmp_path: Path, app_env: str = "development") -> Settings:
    return Settings(
        _env_file=None,
        app_env=app_env,
        auth_secret_key="test-hmac-secret-key",
        auth_db_path=str(tmp_path / "test_auth.db"),
        smtp_host="",
        smtp_user="",
        smtp_password="",
        smtp_from_email="",
    )


def test_full_email_registration_verification_login_and_reset(tmp_path: Path) -> None:
    store = AuthStore(db_path=tmp_path / "auth.db")
    cfg = _make_settings(tmp_path, app_env="development")

    # 1. Register with valid credentials
    reg = store.register("Player.One@example.com", "Valorant123", "Valorant123", settings=cfg)
    assert reg["status"] == "verification_required"
    assert reg["email"] == "player.one@example.com"
    assert reg["delivery_status"] == "smtp_not_configured"
    code = reg["dev_only_verification_code"]
    assert code is not None and len(code) == 6 and code.isdigit()

    # Verify DB stores neither plaintext password nor plaintext code
    with sqlite3.connect(str(tmp_path / "auth.db")) as conn:
        user_row = conn.execute("SELECT password_hash FROM users WHERE email = ?", ("player.one@example.com",)).fetchone()
        code_row = conn.execute("SELECT code_hash FROM verification_codes ORDER BY id DESC LIMIT 1").fetchone()
    assert user_row is not None and "Valorant123" not in user_row[0]
    assert code_row is not None and code_row[0] != code

    # 2. Cannot sign in before verification
    try:
        store.login("player.one@example.com", "Valorant123", settings=cfg)
        assert False, "Should have blocked unverified login"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 403

    # 3. Verify email with code
    verified = store.verify_email("player.one@example.com", code, settings=cfg)
    assert verified["session"]["mode"] == "authenticated"
    assert verified["session"]["email"] == "player.one@example.com"
    assert verified["session"]["email_verified"] is True

    # 4. Subsequent logins work directly with password WITHOUT requiring a new verification code
    login2 = store.login("player.one@example.com", "Valorant123", settings=cfg)
    assert login2["session"]["mode"] == "authenticated"
    assert login2["session"]["email_verified"] is True

    # 5. Duplicate registration rejected
    try:
        store.register("player.one@example.com", "OtherPass99", "OtherPass99", settings=cfg)
        assert False, "Duplicate verified email must fail"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 409

    # 6. Forgot password -> reset password -> old session invalidated
    forgot = store.forgot_password("player.one@example.com", settings=cfg)
    reset_code = forgot["dev_only_verification_code"]
    assert reset_code is not None and len(reset_code) == 6

    res = store.reset_password("player.one@example.com", reset_code, "NewSecret2026", "NewSecret2026", settings=cfg)
    assert res["status"] == "password_reset"

    assert store.get_status(login2["session_token"], settings=cfg)["session"] is None
    relogin = store.login("player.one@example.com", "NewSecret2026", settings=cfg)
    assert relogin["session"]["email"] == "player.one@example.com"


def test_verification_rate_limit_and_production_smtp_guard(tmp_path: Path) -> None:
    store = AuthStore(db_path=tmp_path / "auth.db")
    dev_cfg = _make_settings(tmp_path, app_env="development")

    store.register("rate@example.com", "Password99", "Password99", settings=dev_cfg)

    # 5 wrong verification attempts trigger lockout (429)
    for attempt in range(5):
        try:
            store.verify_email("rate@example.com", "000000", settings=dev_cfg)
            assert False, "Wrong code must fail"
        except Exception as exc:
            expected_status = 429 if attempt == 4 else 400
            assert getattr(exc, "status_code", None) == expected_status

    # Production environment without SMTP never generates dev fallback codes (returns 503)
    prod_cfg = _make_settings(tmp_path, app_env="production")
    assert prod_cfg.dev_verification_enabled is False
    try:
        store.register("produser@example.com", "Password99", "Password99", settings=prod_cfg)
        assert False, "Unconfigured SMTP in production must fail cleanly"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 503


def test_gmail_smtp_dispatch_and_no_code_leak(tmp_path: Path) -> None:
    store = AuthStore(db_path=tmp_path / "smtp_auth.db")
    cfg = Settings(
        app_env="development",
        auth_secret_key="test-hmac-secret-key",
        auth_db_path=str(tmp_path / "smtp_auth.db"),
        smtp_host="smtp.gmail.com",
        smtp_port=587,
        smtp_user="sender@gmail.com",
        smtp_password="abcd efgh ijkl mnop",
        smtp_from_email="sender@gmail.com",
        smtp_use_tls=True,
        smtp_use_ssl=False,
    )
    assert cfg.smtp_configured is True
    assert cfg.dev_verification_enabled is False

    smtp_instance = MagicMock()
    with patch("smtplib.SMTP") as mock_smtp:
        mock_smtp.return_value.__enter__.return_value = smtp_instance
        res = store.register("recipient@example.com", "Valorant123", "Valorant123", settings=cfg)

    assert res["delivery_status"] == "email_sent"
    assert res["dev_only_verification_code"] is None
    mock_smtp.assert_called_once_with("smtp.gmail.com", 587, timeout=15)
    smtp_instance.starttls.assert_called_once()
    smtp_instance.login.assert_called_once_with("sender@gmail.com", "abcdefghijklmnop")
    smtp_instance.send_message.assert_called_once()


def test_security_totp_qr_recovery_sessions_preferences_and_support(tmp_path: Path) -> None:
    import base64
    from fastapi.testclient import TestClient
    from app.core.auth_store import AuthStore, compute_totp
    from app.main import app

    db_file = tmp_path / "sec.db"
    store = AuthStore(db_path=db_file)
    # Test blank auth_secret_key -> persisted random .key file on disk
    cfg = Settings(
        _env_file=None,
        app_env="development",
        auth_secret_key="",
        auth_db_path=str(db_file),
        smtp_host="",
        smtp_user="",
        smtp_password="",
        smtp_from_email="",
    )

    # Register & verify user
    reg = store.register("sec@example.com", "Password11", "Password11", settings=cfg)
    sess1 = store.verify_email("sec@example.com", reg["dev_only_verification_code"], settings=cfg)
    tok1 = sess1["session_token"]

    # Create a 2nd session for multi-device testing
    sess2 = store.login("sec@example.com", "Password11", user_agent="Mobile Browser", settings=cfg)
    tok2 = sess2["session_token"]
    assert tok2 != tok1

    sessions = store.list_active_sessions(tok1, settings=cfg)
    assert len(sessions) == 2
    assert any(s["is_current"] for s in sessions)

    # Change password via Settings endpoint/method is completely removed (use Forgot/Reset instead)
    assert not hasattr(store, "change_password")

    # Setup TOTP 2FA: generates real PNG QR code data URL & encrypts pending secret at rest
    setup = store.setup_two_factor(tok1, settings=cfg)
    assert setup["enabled"] is False
    assert setup["pending_verification"] is True
    assert setup["otpauth_uri"].startswith("otpauth://totp/")
    assert setup["qr_code_data_url"].startswith("data:image/png;base64,")
    png_bytes = base64.b64decode(setup["qr_code_data_url"].split(",", 1)[1])
    assert png_bytes.startswith(b"\x89PNG\r\n\x1a\n")

    secret = setup["secret"]
    with sqlite3.connect(str(db_file)) as conn:
        pending_col = conn.execute(
            "SELECT pending_totp_secret, totp_enabled FROM users WHERE email = ?",
            ("sec@example.com",),
        ).fetchone()
    assert pending_col is not None
    assert str(pending_col[0]).startswith("enc:v1:")
    assert secret not in str(pending_col[0])
    assert pending_col[1] == 0

    # Wrong 6-digit TOTP code must not enable 2FA
    try:
        store.enable_two_factor(tok1, "000000", settings=cfg)
        assert False, "Invalid TOTP code must fail"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 400

    # Verify with valid RFC 6238 code -> enables 2FA & generates 8 one-time recovery codes
    valid_totp = compute_totp(secret)
    enabled = store.enable_two_factor(tok1, valid_totp, settings=cfg)
    assert enabled["enabled"] is True
    recovery_codes = enabled["recovery_codes"]
    assert isinstance(recovery_codes, list) and len(recovery_codes) == 8
    assert enabled["recovery_codes_remaining"] == 8

    # Raw DB must hold encrypted TOTP secret, never returned in get_status
    with sqlite3.connect(str(db_file)) as conn:
        active_col = conn.execute(
            "SELECT totp_secret, pending_totp_secret, totp_enabled FROM users WHERE email = ?",
            ("sec@example.com",),
        ).fetchone()
    assert active_col is not None and str(active_col[0]).startswith("enc:v1:")
    assert secret not in str(active_col[0])
    assert active_col[1] is None and active_col[2] == 1

    status_payload = store.get_status(tok1, settings=cfg)
    assert status_payload["session"]["two_factor_enabled"] is True
    assert status_payload["session"]["recovery_codes_remaining"] == 8
    assert secret not in repr(status_payload)

    # Simulate backend restart (fresh AuthStore instance) -> still decrypts .key & requires 2FA challenge
    restarted_store = AuthStore(db_path=db_file)
    chal = restarted_store.login("sec@example.com", "Password11", settings=cfg)
    assert chal["status"] == "two_factor_required"
    assert "challenge_token" in chal and len(chal["challenge_token"]) > 16

    logged = restarted_store.verify_two_factor_login(chal["challenge_token"], valid_totp, settings=cfg)
    assert logged["session"]["two_factor_enabled"] is True

    # Replaying consumed challenge_token must fail
    try:
        restarted_store.verify_two_factor_login(chal["challenge_token"], valid_totp, settings=cfg)
        assert False, "Consumed 2FA challenge token must fail"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 401

    # Single-use backup recovery code login succeeds once, then is rejected on reuse
    chal2 = restarted_store.login("sec@example.com", "Password11", settings=cfg)
    logged_rc = restarted_store.verify_two_factor_login(
        chal2["challenge_token"], recovery_codes[0], settings=cfg
    )
    assert logged_rc["session"]["recovery_codes_remaining"] == 7

    chal3 = restarted_store.login("sec@example.com", "Password11", settings=cfg)
    try:
        restarted_store.verify_two_factor_login(chal3["challenge_token"], recovery_codes[0], settings=cfg)
        assert False, "Reused backup recovery code must fail"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 401

    # Regenerate backup recovery codes with password confirmation
    regen_rc = restarted_store.regenerate_recovery_codes(tok1, "Password11", settings=cfg)
    assert len(regen_rc["recovery_codes"]) == 8
    assert regen_rc["recovery_codes_remaining"] == 8

    # Regenerate authenticator QR setup (requires password while enabled; rotates after TOTP verify)
    regen_setup = restarted_store.regenerate_two_factor_setup(tok1, password="Password11", settings=cfg)
    assert regen_setup["secret"] != secret
    assert regen_setup["qr_code_data_url"].startswith("data:image/png;base64,")
    rotated = restarted_store.enable_two_factor(tok1, compute_totp(regen_setup["secret"]), settings=cfg)
    assert rotated["enabled"] is True

    # Revoke single non-current session, then revoke remaining other sessions
    other = [s for s in store.list_active_sessions(tok1, settings=cfg) if not s["is_current"]][0]
    rev1 = store.revoke_session_by_id(tok1, other["session_id"], settings=cfg)
    assert rev1["status"] == "revoked"
    rev_all = store.revoke_other_sessions(tok1, settings=cfg)
    assert rev_all["revoked_count"] >= 1
    assert len(store.list_active_sessions(tok1, settings=cfg)) == 1

    # Preferences persist cleanly per account; guests stay temporary
    guest = store.start_guest(settings=cfg)
    g_prefs = store.get_preferences(guest["session_token"], settings=cfg)
    assert g_prefs["scope"] == "guest_temporary" and g_prefs["persisted"] is False

    saved = store.save_preferences(
        tok1,
        {
            "default_dashboard": "/app/intelligence",
            "default_date_range": "30d",
            "default_export_format": "pdf",
            "visible_metric_cards": {"average_kd": True, "best_agent": False},
            "notifications": {"email_notifications": True, "account_security_alerts": True},
        },
        settings=cfg,
    )
    assert saved["persisted"] is True
    loaded = store.get_preferences(tok1, settings=cfg)
    assert loaded["preferences"]["default_dashboard"] == "/app/intelligence"
    assert loaded["preferences"]["default_date_range"] == "30d"
    assert loaded["preferences"]["default_export_format"] == "pdf"
    assert loaded["preferences"]["visible_metric_cards"]["best_agent"] is False

    # Disable 2FA cleanly with updated secret TOTP
    dis = store.disable_two_factor(tok1, "Password11", compute_totp(regen_setup["secret"]), settings=cfg)
    assert dis["enabled"] is False
    assert dis["recovery_codes_remaining"] == 0

    # API route sanity check via TestClient & confirm /change-password was removed
    client = TestClient(app)
    res_pref = client.get("/api/settings/preferences")
    assert res_pref.status_code == 200
    assert res_pref.json()["scope"] == "guest_temporary"
    res_chg = client.post(
        "/api/auth/change-password",
        json={"current_password": "a", "new_password": "Password22", "confirm_password": "Password22"},
    )
    assert res_chg.status_code == 404


def test_2fa_rate_limiting_isolation_cookie_and_guest_rejection(tmp_path: Path, monkeypatch) -> None:
    from fastapi.testclient import TestClient
    from app.core import auth_store as auth_module
    from app.core.auth_store import AuthStore, compute_totp
    from app.main import app

    db_file = tmp_path / "isolation.db"
    store = AuthStore(db_path=db_file)
    cfg = _make_settings(tmp_path, app_env="development")

    # Helper to create verified accounts cleanly
    def create_verified_user(email: str, password: str) -> str:
        reg = store.register(email, password, password, settings=cfg)
        ver = store.verify_email(email, reg["dev_only_verification_code"], settings=cfg)
        return ver["session_token"]

    tok_a = create_verified_user("alpha@example.com", "AlphaPass1")
    tok_b = create_verified_user("bravo@example.com", "BravoPass1")

    # 1. Guest & unauthenticated requests must be rejected with 401 on 2FA & session endpoints
    guest = store.start_guest(settings=cfg)
    guest_tok = guest["session_token"]
    for bad_tok in (None, guest_tok, "nonexistent-token-123"):
        for fn in (
            lambda t: store.setup_two_factor(t, settings=cfg),
            lambda t: store.list_active_sessions(t, settings=cfg),
            lambda t: store.revoke_other_sessions(t, settings=cfg),
        ):
            try:
                fn(bad_tok)
                assert False, f"Expected 401 for token={bad_tok}"
            except Exception as exc:
                assert getattr(exc, "status_code", None) == 401

    # 2. Cross-account session isolation (bravo cannot revoke alpha's session; each lists only own sessions)
    alpha_sessions = store.list_active_sessions(tok_a, settings=cfg)
    bravo_sessions = store.list_active_sessions(tok_b, settings=cfg)
    assert len(alpha_sessions) == 1 and len(bravo_sessions) == 1
    assert alpha_sessions[0]["session_id"] != bravo_sessions[0]["session_id"]
    try:
        store.revoke_session_by_id(tok_b, alpha_sessions[0]["session_id"], settings=cfg)
        assert False, "Account B must not revoke Account A session"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 404

    # 3. 2FA verification rate limiting on setup & challenge login (5th failure -> 429)
    setup_a = store.setup_two_factor(tok_a, settings=cfg)
    for attempt in range(5):
        try:
            store.enable_two_factor(tok_a, "000000", settings=cfg)
            assert False, "Invalid TOTP must be rejected"
        except Exception as exc:
            expected = 429 if attempt == 4 else 400
            assert getattr(exc, "status_code", None) == expected

    # Unlock after lockout window expires & finish enabling 2FA cleanly
    with sqlite3.connect(str(db_file)) as conn:
        conn.execute("UPDATE users SET totp_attempts = 0, totp_locked_until = 0 WHERE email = ?", ("alpha@example.com",))
        conn.commit()
    valid_a = compute_totp(setup_a["secret"])
    enabled_a = store.enable_two_factor(tok_a, valid_a, settings=cfg)
    assert enabled_a["enabled"] is True

    # Brute forcing a 2FA login challenge invalidates the challenge & locks out (429)
    chal = store.login("alpha@example.com", "AlphaPass1", settings=cfg)
    assert chal["status"] == "two_factor_required"
    for attempt in range(5):
        try:
            store.verify_two_factor_login(chal["challenge_token"], "000000", settings=cfg)
            assert False, "Invalid 2FA login code must be rejected"
        except Exception as exc:
            expected = 429 if attempt == 4 else 401
            assert getattr(exc, "status_code", None) == expected

    # Unlock and verify TestClient HttpOnly cookie + header auth flow end-to-end
    with sqlite3.connect(str(db_file)) as conn:
        conn.execute("UPDATE users SET totp_attempts = 0, totp_locked_until = 0 WHERE email = ?", ("alpha@example.com",))
        conn.commit()

    monkeypatch.setattr(auth_module, "auth_store", store)
    from app.api import routes_auth
    monkeypatch.setattr(routes_auth, "auth_store", store)
    monkeypatch.setattr(routes_auth, "SESSION_TTL_DAYS", 7)
    monkeypatch.setattr("app.config.get_settings", lambda: cfg)
    monkeypatch.setattr(auth_module, "get_settings", lambda: cfg)

    client = TestClient(app)
    r_guest = client.post("/api/auth/guest")
    assert r_guest.status_code == 200
    assert client.post("/api/auth/2fa/setup").status_code == 401

    # Bravo signs in via HTTP -> gets HttpOnly fm_session cookie -> calls /sessions & /2fa/setup via cookie alone
    r_login = client.post("/api/auth/login", json={"email": "bravo@example.com", "password": "BravoPass1"})
    assert r_login.status_code == 200
    assert "fm_session" in r_login.cookies

    r_sess = client.get("/api/auth/sessions")
    assert r_sess.status_code == 200
    assert len(r_sess.json()["sessions"]) == 2

    r_setup = client.post("/api/auth/2fa/setup")
    assert r_setup.status_code == 200
    assert r_setup.json()["qr_code_data_url"].startswith("data:image/png;base64,")

    # Revoking session via API invalidates it immediately
    sid_to_revoke = r_sess.json()["sessions"][0]["session_id"]
    r_rev = client.delete(f"/api/auth/sessions/{sid_to_revoke}")
    assert r_rev.status_code == 200
    assert r_rev.json()["status"] == "revoked"
    if r_rev.json()["logged_out_current"]:
        assert client.get("/api/auth/sessions").status_code == 401


def test_postgres_auth_routing_and_ephemeral_vercel_guard(tmp_path: Path, monkeypatch) -> None:
    from app.core.auth_store import AuthStore, _translate_sql_to_postgres, compute_totp
    from app.db.postgres_repo import postgres_repo

    # 1. Verify SQL translator maps tables -> fm_* and ? -> %s cleanly
    sql = "SELECT totp_secret FROM users WHERE email = ? AND totp_enabled = 1"
    pg_sql = _translate_sql_to_postgres(sql)
    assert pg_sql == "SELECT totp_secret FROM fm_users WHERE email = %s AND totp_enabled = 1"

    # 2. Verify 002_init_auth_2fa.sql declares required PostgreSQL auth/2FA tables
    mig_path = Path(__file__).resolve().parents[1] / "app" / "db" / "migrations" / "002_init_auth_2fa.sql"
    mig_sql = mig_path.read_text(encoding="utf-8")
    for table_name in (
        "fm_users",
        "fm_verification_codes",
        "fm_sessions",
        "fm_recovery_codes",
        "fm_two_factor_challenges",
    ):
        assert table_name in mig_sql

    # 3. Fail-closed production/Vercel guard: no SQLite or /tmp filesystem fallback in production
    ephemeral_store = AuthStore()
    ephemeral_cfg = Settings(
        _env_file=None,
        app_env="production",
        database_url="",
        auth_secret_key="",
        auth_db_path=str(tmp_path / "ephemeral.db"),
    )
    monkeypatch.setenv("VERCEL", "1")
    diag = ephemeral_store.storage_status(ephemeral_cfg)
    assert diag["backend"] == "postgresql_missing"
    assert diag["persistent"] is False
    assert "DATABASE_URL" in diag["missing_config"]
    assert "AUTH_SECRET_KEY" in diag["missing_config"]

    # Unauthenticated caller still receives 401 cleanly before any storage check
    try:
        ephemeral_store.setup_two_factor(None, settings=ephemeral_cfg)
        assert False, "Unauthenticated caller must get 401"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 401

    # Session creation & database access refuse SQLite fallback in production/Vercel (503)
    try:
        ephemeral_store.start_guest(settings=ephemeral_cfg)
        assert False, "Must refuse SQLite /tmp fallback in production without DATABASE_URL"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 503

    # Keystore refuses /tmp .key file generation when AUTH_SECRET_KEY is missing in production/Vercel (503)
    from app.core.auth_store import _stable_keystore_bytes

    try:
        _stable_keystore_bytes(
            Settings(_env_file=None, app_env="production", database_url="postgresql://u:p@ep-test.aws.neon.tech/db", auth_secret_key="")
        )
        assert False, "Must refuse /tmp keystore file fallback in production without AUTH_SECRET_KEY"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 503

    # Authenticated caller without persistent storage receives explicit 503 on 2FA setup
    monkeypatch.setattr(ephemeral_store, "_require_authenticated_email", lambda tok, cfg: "authed@example.com")
    try:
        ephemeral_store.setup_two_factor("valid-sess-tok", settings=ephemeral_cfg)
        assert False, "Must refuse 2FA setup on production storage without DATABASE_URL"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 503

    # 4. Simulate PostgreSQL backend routing via lightweight psycopg-compatible sqlite shim
    pg_sim_db = sqlite3.connect(str(tmp_path / "pg_sim.db"), check_same_thread=False)
    pg_sim_db.executescript(
        """
        CREATE TABLE fm_users (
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
            totp_locked_until INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE fm_verification_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            purpose TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            consumed INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            pending_password_hash TEXT,
            pending_password_salt TEXT
        );
        CREATE TABLE fm_sessions (
            token TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            mode TEXT NOT NULL,
            email TEXT,
            display_name TEXT NOT NULL,
            email_verified INTEGER NOT NULL DEFAULT 0,
            expires_at INTEGER NOT NULL,
            access_expires_at INTEGER NOT NULL DEFAULT 0,
            refresh_token_hash TEXT,
            prev_token TEXT,
            prev_refresh_token_hash TEXT,
            rotated_at INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            user_agent TEXT,
            last_seen_at TEXT
        );
        CREATE TABLE fm_recovery_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            used INTEGER NOT NULL DEFAULT 0,
            used_at TEXT,
            created_at TEXT NOT NULL
        );
        CREATE TABLE fm_two_factor_challenges (
            token_hash TEXT PRIMARY KEY,
            email TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            consumed INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE fm_rate_limits (
            rate_key TEXT PRIMARY KEY,
            attempts INTEGER NOT NULL DEFAULT 0,
            window_start INTEGER NOT NULL,
            locked_until INTEGER NOT NULL DEFAULT 0
        );
        """
    )

    class _FakePgCursor:
        def __init__(self, conn: sqlite3.Connection) -> None:
            self._conn = conn
            self._last_cur = None

        def execute(self, query: str, params=()) -> "_FakePgCursor":
            sqlite_q = query.replace("%s", "?")
            self._last_cur = self._conn.execute(sqlite_q, params)
            return self

        def fetchone(self):
            row = self._last_cur.fetchone() if self._last_cur else None
            return dict(row) if row is not None else None

        def fetchall(self):
            rows = self._last_cur.fetchall() if self._last_cur else []
            return [dict(r) for r in rows]

        @property
        def rowcount(self) -> int:
            return self._last_cur.rowcount if self._last_cur else 0

    class _FakePgConn:
        def __init__(self, inner: sqlite3.Connection) -> None:
            self._inner = inner
            self._inner.row_factory = sqlite3.Row

        def cursor(self, row_factory=None) -> _FakePgCursor:
            return _FakePgCursor(self._inner)

        def commit(self) -> None:
            self._inner.commit()

        def rollback(self) -> None:
            self._inner.rollback()

        def close(self) -> None:
            pass

    pg_store = AuthStore()
    pg_cfg = Settings(
        _env_file=None,
        app_env="development",
        database_url="postgresql://user:pass@localhost:5432/fragmetrics_test",
        auth_secret_key="pg-test-secret",
    )
    pg_store._initialised_pg_urls.add(pg_cfg.database_url)
    monkeypatch.setattr(postgres_repo, "open_auth_connection", lambda settings=None: _FakePgConn(pg_sim_db))

    diag_pg = pg_store.storage_status(pg_cfg)
    assert diag_pg["backend"] == "postgresql" and diag_pg["persistent"] is True

    reg = pg_store.register("pguser@example.com", "PgSecret1", "PgSecret1", settings=pg_cfg)
    ver = pg_store.verify_email("pguser@example.com", reg["dev_only_verification_code"], settings=pg_cfg)
    tok = ver["session_token"]
    ref = ver["_refresh_token"]

    setup = pg_store.setup_two_factor(tok, settings=pg_cfg)
    enabled = pg_store.enable_two_factor(tok, compute_totp(setup["secret"]), settings=pg_cfg)
    assert enabled["enabled"] is True
    recovery_code = enabled["recovery_codes"][0]

    # Simulate fresh serverless instance (new AuthStore) reading & rotating sessions + recovery codes in PostgreSQL
    fresh_instance_store = AuthStore()
    fresh_instance_store._initialised_pg_urls.add(pg_cfg.database_url)
    status = fresh_instance_store.get_status(tok, settings=pg_cfg)
    assert status["session"] is not None
    assert status["session"]["email"] == "pguser@example.com"
    assert status["session"]["two_factor_enabled"] is True
    assert len(fresh_instance_store.list_active_sessions(tok, settings=pg_cfg)) == 1

    # Refresh token rotation succeeds across instances and invalidates old refresh token
    rotated = fresh_instance_store.refresh_session(ref, settings=pg_cfg)
    assert rotated["session_token"] != tok
    try:
        pg_store.refresh_session(ref, settings=pg_cfg)
        assert False, "Old refresh token must be invalidated in PostgreSQL after rotation"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 401

    # Password login + single-use recovery code persists across serverless instances
    chal = fresh_instance_store.login("pguser@example.com", "PgSecret1", settings=pg_cfg)
    assert chal["status"] == "two_factor_required"
    logged = pg_store.verify_two_factor_login(chal["challenge_token"], recovery_code, settings=pg_cfg)
    assert logged["session"]["recovery_codes_remaining"] == 7
    pg_sim_db.close()


def test_refresh_token_rotation_expiry_and_whitespace_email_login(tmp_path: Path, monkeypatch) -> None:
    from fastapi.testclient import TestClient
    from app.core import auth_store as auth_module
    from app.core.auth_store import AuthStore
    from app.main import app

    db_file = tmp_path / "refresh.db"
    store = AuthStore(db_path=db_file)
    cfg = _make_settings(tmp_path, app_env="development")

    monkeypatch.setattr(auth_module, "auth_store", store)
    from app.api import routes_auth

    monkeypatch.setattr(routes_auth, "auth_store", store)
    monkeypatch.setattr("app.config.get_settings", lambda: cfg)
    monkeypatch.setattr(auth_module, "get_settings", lambda: cfg)

    # 1. Mixed-case & whitespace email normalises cleanly during register, verify, and login
    reg = store.register("  Case.User@Example.COM ", "Valorant99", "Valorant99", settings=cfg)
    assert reg["email"] == "case.user@example.com"
    ver = store.verify_email("CASE.USER@example.com ", reg["dev_only_verification_code"], settings=cfg)
    assert ver["session"]["email"] == "case.user@example.com"

    client = TestClient(app)
    r_bad = client.post(
        "/api/auth/login",
        json={"email": "case.user@example.com", "password": "WrongPassword9"},
    )
    assert r_bad.status_code == 401

    r_ok = client.post(
        "/api/auth/login",
        json={"email": "  CASE.USER@EXAMPLE.COM  ", "password": "Valorant99"},
    )
    assert r_ok.status_code == 200
    assert "_refresh_token" not in r_ok.json()
    first_access = r_ok.cookies.get("fm_session")
    first_refresh = r_ok.cookies.get("fm_refresh")
    assert first_access and first_refresh

    # 2. Refresh-token rotation issues fresh access + refresh cookies and invalidates the old refresh token
    r_ref = client.post("/api/auth/refresh", cookies={"fm_refresh": first_refresh})
    assert r_ref.status_code == 200
    second_access = r_ref.cookies.get("fm_session")
    second_refresh = r_ref.cookies.get("fm_refresh")
    assert second_access and second_access != first_access
    assert second_refresh and second_refresh != first_refresh

    # Replaying old rotated refresh token must fail cleanly with 401
    r_replay = client.post("/api/auth/refresh", cookies={"fm_refresh": first_refresh})
    assert r_replay.status_code == 401

    # 3. Expired short-lived access token seamlessly rotates via valid fm_refresh on /api/auth/status
    with sqlite3.connect(str(db_file)) as conn:
        conn.execute("UPDATE sessions SET access_expires_at = 1 WHERE token = ?", (second_access,))
        conn.commit()

    r_status = client.get(
        "/api/auth/status",
        cookies={"fm_session": second_access, "fm_refresh": second_refresh},
    )
    assert r_status.status_code == 200
    assert r_status.json()["session"]["email"] == "case.user@example.com"
    assert r_status.json()["session_expired"] is False
    rotated_after_status = r_status.cookies.get("fm_refresh")
    assert rotated_after_status and rotated_after_status != second_refresh

    # 3b. Concurrent /api/auth/status with previous access or refresh token within 15s grace window
    # does NOT falsely wipe the user's session or emit Set-Cookie deletion
    r_grace_tok = client.get("/api/auth/status", cookies={"fm_session": second_access})
    assert r_grace_tok.status_code == 200
    assert r_grace_tok.json()["session"]["email"] == "case.user@example.com"
    assert r_grace_tok.json()["session_expired"] is False

    r_grace_ref = client.get("/api/auth/status", cookies={"fm_refresh": second_refresh})
    assert r_grace_ref.status_code == 200
    assert r_grace_ref.json()["session"]["email"] == "case.user@example.com"
    assert r_grace_ref.json()["session_expired"] is False

    # 4. Expired long-lived refresh window explicitly sets session_expired=True
    with sqlite3.connect(str(db_file)) as conn:
        conn.execute("UPDATE sessions SET expires_at = 1 WHERE email = ?", ("case.user@example.com",))
        conn.commit()
    r_exp = client.get(
        "/api/auth/status",
        cookies={"fm_refresh": rotated_after_status},
    )
    assert r_exp.status_code == 200
    assert r_exp.json()["session"] is None
    assert r_exp.json()["session_expired"] is True

    # 5. Re-login -> explicit logout removes DB session even with only refresh cookie
    r_ok2 = client.post(
        "/api/auth/login",
        json={"email": "case.user@example.com", "password": "Valorant99"},
    )
    assert r_ok2.status_code == 200
    ref3 = r_ok2.cookies.get("fm_refresh")
    r_out = client.post("/api/auth/logout", cookies={"fm_refresh": ref3})
    assert r_out.status_code == 200
    assert client.post("/api/auth/refresh", cookies={"fm_refresh": ref3}).status_code == 401
