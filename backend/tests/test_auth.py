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
