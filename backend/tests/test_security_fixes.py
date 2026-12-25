"""Regression tests for security, persistence, rate-limiting, and export fixes."""

from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.config import Settings
from app.core.auth_store import AuthStore
from app.core.store import DatasetStore
from app.main import create_app


def _dev_settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        app_env="development",
        auth_secret_key="test-sec-key-for-suite",
        auth_db_path=str(tmp_path / "sec_auth.db"),
        smtp_host="",
        smtp_user="",
        smtp_password="",
        smtp_from_email="",
    )


def test_1_anonymous_blocked_and_guest_owner_isolated_across_refresh(tmp_path: Path) -> None:
    cfg = _dev_settings(tmp_path)
    test_auth = AuthStore(db_path=tmp_path / "sec_auth.db")
    test_ds_store = DatasetStore()
    app = create_app()
    client_anon = TestClient(app)
    client_a = TestClient(app)
    client_b = TestClient(app)

    csv_bytes = (
        b"match_id,match_date,map,agent,kills,deaths,assists,match_result\n"
        b"M1,2026-11-01,Ascent,Jett,20,10,5,Win\n"
    )

    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_auth.auth_store", test_auth),
        patch("app.api.routes_datasets.auth_store", test_auth),
        patch("app.api.routes_analytics.auth_store", test_auth),
        patch("app.core.auth_store.get_settings", lambda: cfg),
        patch("app.api.routes_datasets.dataset_store", test_ds_store),
        patch("app.api.routes_analytics.dataset_store", test_ds_store),
    ):
        # 1. Anonymous requests without a session must return 401
        assert client_anon.get("/api/datasets/my").status_code == 401
        assert (
            client_anon.post(
                "/api/datasets/upload",
                files={"file": ("a.csv", BytesIO(csv_bytes), "text/csv")},
            ).status_code
            == 401
        )
        assert client_anon.post("/api/datasets/demo").status_code == 401

        # 2. Client A explicitly creates a guest session and uploads a dataset
        ga = client_a.post("/api/auth/guest")
        assert ga.status_code == 200
        sess_a_id = ga.json()["session"]["session_id"]

        up_a = client_a.post(
            "/api/datasets/upload",
            files={"file": ("a.csv", BytesIO(csv_bytes), "text/csv")},
        )
        assert up_a.status_code == 200
        ds_id = up_a.json()["dataset_id"]

        proc_a = client_a.post(f"/api/datasets/{ds_id}/process", json={"persist_to_postgres": False})
        assert proc_a.status_code == 200

        # Refresh rotates Client A's access token, yet Client A retains ownership via session_id
        ref_a = client_a.post("/api/auth/refresh")
        assert ref_a.status_code == 200
        assert ref_a.json()["session"]["session_id"] == sess_a_id
        assert client_a.get(f"/api/datasets/{ds_id}").status_code == 200
        list_a = client_a.get("/api/datasets/my").json()
        assert any(d["dataset_id"] == ds_id for d in list_a["datasets"])

        # 3. Client B (another guest session) cannot list, read, query, export, modify or delete Client A's dataset
        gb = client_b.post("/api/auth/guest")
        assert gb.status_code == 200
        assert gb.json()["session"]["session_id"] != sess_a_id

        list_b = client_b.get("/api/datasets/my")
        assert list_b.status_code == 200
        assert list_b.json()["datasets"] == []

        assert client_b.get(f"/api/datasets/{ds_id}").status_code == 404
        assert (
            client_b.post(f"/api/analytics/{ds_id}/query", json={"game_id": "valorant"}).status_code
            == 404
        )
        assert client_b.get(f"/api/datasets/{ds_id}/export/csv").status_code == 404
        assert (
            client_b.put(
                f"/api/datasets/{ds_id}/mapping",
                json={
                    "confirmed_game": "valorant",
                    "confirmed_grain": "player_match",
                    "confirmed_mappings": {},
                },
            ).status_code
            == 404
        )
        assert (
            client_b.post(f"/api/datasets/{ds_id}/cleaning-preview", json={}).status_code == 404
        )
        assert (
            client_b.post(
                f"/api/datasets/{ds_id}/process", json={"persist_to_postgres": False}
            ).status_code
            == 404
        )
        assert client_b.delete(f"/api/datasets/{ds_id}").status_code == 404

        # Anonymous client also blocked on dataset-specific endpoints (401)
        assert client_anon.get(f"/api/datasets/{ds_id}").status_code == 401
        assert (
            client_anon.post(
                f"/api/analytics/{ds_id}/query", json={"game_id": "valorant"}
            ).status_code
            == 401
        )
        assert client_anon.delete(f"/api/datasets/{ds_id}").status_code == 401


def test_2_delete_removes_postgres_dataset_and_db_only_rows(tmp_path: Path) -> None:
    from unittest.mock import MagicMock

    cfg = Settings(
        _env_file=None,
        app_env="development",
        auth_secret_key="test-sec-key-for-suite",
        auth_db_path=str(tmp_path / "pg_del_auth.db"),
        database_url="",
        smtp_host="",
        smtp_from_email="",
    )
    test_auth = AuthStore(db_path=tmp_path / "pg_del_auth.db")
    reg_a = test_auth.register("owner@example.com", "Valorant123", "Valorant123", settings=cfg)
    tok_a = test_auth.verify_email("owner@example.com", reg_a["dev_only_verification_code"], settings=cfg)["session_token"]
    reg_b = test_auth.register("other@example.com", "Valorant123", "Valorant123", settings=cfg)
    tok_b = test_auth.verify_email("other@example.com", reg_b["dev_only_verification_code"], settings=cfg)["session_token"]

    test_ds_store = DatasetStore()
    app = create_app()
    client = TestClient(app)

    pg_cfg = Settings(
        _env_file=None,
        app_env="development",
        auth_secret_key="test-sec-key-for-suite",
        auth_db_path=str(tmp_path / "pg_del_auth.db"),
        database_url="postgresql://user:pass@localhost:5432/fragmetrics",
        smtp_host="",
        smtp_from_email="",
    )

    from app.db.postgres_repo import PostgresRepository

    repo = PostgresRepository()
    mock_conn = MagicMock()
    mock_cur = MagicMock()
    mock_conn.__enter__.return_value = mock_conn
    mock_conn.transaction.return_value.__enter__.return_value = mock_conn
    mock_conn.cursor.return_value.__enter__.return_value = mock_cur

    def fake_execute(sql: str, params=()):
        sql_u = sql.upper()
        if "DELETE FROM FM_DATASETS" in sql_u:
            ds_p, owner_p = params
            mock_cur.rowcount = 1 if (ds_p == "pgonly123" and owner_p == "user:owner@example.com") else 0
        else:
            mock_cur.rowcount = 0
        return mock_cur

    mock_cur.execute.side_effect = fake_execute

    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_datasets.auth_store", test_auth),
        patch("app.api.routes_datasets.dataset_store", test_ds_store),
        patch("app.api.routes_datasets.postgres_repo", repo),
        patch("app.core.auth_store.get_settings", lambda: cfg),
        patch("app.db.postgres_repo.get_settings", lambda: pg_cfg),
        patch("psycopg.connect", return_value=mock_conn),
    ):
        # Other user cannot delete DB-only row -> 404
        res_other = client.delete("/api/datasets/pgonly123", headers={"X-FM-Session": tok_b})
        assert res_other.status_code == 404

        # Owner CAN delete DB-only row even when not in memory -> 200
        res_owner = client.delete("/api/datasets/pgonly123", headers={"X-FM-Session": tok_a})
        assert res_owner.status_code == 200
        assert res_owner.json() == {"deleted": True, "dataset_id": "pgonly123"}

        # If PostgreSQL delete fails, endpoint must not report deleted=True
        mock_cur.execute.side_effect = RuntimeError("pg down")
        import pandas as pd

        rec = test_ds_store.create(
            filename="inmem.csv",
            file_size_bytes=12,
            raw_bytes=b"a,b\n1,2\n",
            sheet_names=[],
            selected_sheet=None,
            raw_df=pd.DataFrame([{"a": 1, "b": 2}]),
            owner_key="user:owner@example.com",
            owner_email="owner@example.com",
            is_guest=False,
        )
        res_fail = client.delete(f"/api/datasets/{rec.dataset_id}", headers={"X-FM-Session": tok_a})
        assert res_fail.status_code == 503


def test_3_login_rate_limiting_per_account_per_ip_and_antispoof(tmp_path: Path, monkeypatch) -> None:
    cfg = _dev_settings(tmp_path)
    test_auth = AuthStore(db_path=tmp_path / "rate_auth.db")
    reg = test_auth.register("victim@example.com", "CorrectPass1", "CorrectPass1", settings=cfg)
    test_auth.verify_email("victim@example.com", reg["dev_only_verification_code"], settings=cfg)

    app = create_app()
    client = TestClient(app)

    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_auth.auth_store", test_auth),
        patch("app.core.auth_store.get_settings", lambda: cfg),
    ):
        # 1. Per-account limit: spoofing X-Forwarded-For must NOT bypass account throttle -> 429
        statuses_acct = []
        for i in range(10):
            r = client.post(
                "/api/auth/login",
                headers={"X-Forwarded-For": f"10.0.0.{i}"},
                json={"email": "victim@example.com", "password": "WrongPassword9"},
            )
            statuses_acct.append(r.status_code)
            if r.status_code == 429:
                break
        assert 429 in statuses_acct, f"Expected 429 per-account lockout, got {statuses_acct}"

        # 2. Per-IP limit under Vercel edge header: 30 wrong logins across distinct emails from one IP hit 429
        monkeypatch.setenv("VERCEL", "1")
        statuses_ip = []
        for i in range(30):
            r = client.post(
                "/api/auth/login",
                headers={
                    "X-Vercel-Forwarded-For": "203.0.113.55",
                    "X-Forwarded-For": f"198.51.100.{i}",
                },
                json={"email": f"guess{i}@example.com", "password": "WrongPassword9"},
            )
            statuses_ip.append(r.status_code)
            if r.status_code == 429:
                break
        assert 429 in statuses_ip, f"Expected 429 per-IP lockout, got {statuses_ip}"

        # A different trusted client IP trying a fresh non-locked account still gets 401 (not blocked by attacker's IP)
        r_other_ip = client.post(
            "/api/auth/login",
            headers={"X-Vercel-Forwarded-For": "203.0.113.99"},
            json={"email": "fresh@example.com", "password": "WrongPassword9"},
        )
        assert r_other_ip.status_code == 401


def test_4_unverified_signup_password_cannot_overwrite_until_verified(tmp_path: Path) -> None:
    import sqlite3

    cfg = _dev_settings(tmp_path)
    test_auth = AuthStore(db_path=tmp_path / "pw_bind_auth.db")

    # Case A: Owner signs up, attacker re-registers unverified email with a different password
    reg1 = test_auth.register("signup@example.com", "OwnerPass1", "OwnerPass1", settings=cfg)
    code1 = reg1["dev_only_verification_code"]

    with sqlite3.connect(str(tmp_path / "pw_bind_auth.db")) as conn:
        orig_row = conn.execute(
            "SELECT password_hash, password_salt FROM users WHERE email = ?",
            ("signup@example.com",),
        ).fetchone()
        conn.execute("UPDATE verification_codes SET created_at = created_at - 30")
        conn.commit()

    reg2 = test_auth.register("signup@example.com", "AttackerPass9", "AttackerPass9", settings=cfg)
    code2 = reg2["dev_only_verification_code"]
    assert code2 != code1

    # DB user password MUST NOT be overwritten before verification!
    with sqlite3.connect(str(tmp_path / "pw_bind_auth.db")) as conn:
        after_row = conn.execute(
            "SELECT password_hash, password_salt FROM users WHERE email = ?",
            ("signup@example.com",),
        ).fetchone()
        conn.execute("UPDATE verification_codes SET created_at = created_at - 30")
        conn.commit()
    assert after_row == orig_row

    # Older code1 must stop working
    try:
        test_auth.verify_email("signup@example.com", code1, settings=cfg)
        assert False, "Older verification code must fail"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 400

    # Owner requests resend_code and verifies -> OwnerPass1 still works, AttackerPass9 does not
    res3 = test_auth.resend_code("signup@example.com", settings=cfg)
    code3 = res3["dev_only_verification_code"]
    test_auth.verify_email("signup@example.com", code3, settings=cfg)
    login_ok = test_auth.login("signup@example.com", "OwnerPass1", settings=cfg)
    assert login_ok["session"]["email"] == "signup@example.com"

    # Case B: Re-registering and verifying WITH the newly issued code applies the new password
    r_b1 = test_auth.register("second@example.com", "FirstPass1", "FirstPass1", settings=cfg)
    assert r_b1["dev_only_verification_code"]
    with sqlite3.connect(str(tmp_path / "pw_bind_auth.db")) as conn:
        conn.execute("UPDATE verification_codes SET created_at = created_at - 30 WHERE email = ?", ("second@example.com",))
        conn.commit()
    r_b2 = test_auth.register("second@example.com", "SecondPass2", "SecondPass2", settings=cfg)
    c_b2 = r_b2["dev_only_verification_code"]
    test_auth.verify_email("second@example.com", c_b2, settings=cfg)
    assert test_auth.login("second@example.com", "SecondPass2", settings=cfg)["session"]["email"] == "second@example.com"


def test_5_expired_session_returns_401_session_expired_and_allows_refresh(tmp_path: Path) -> None:
    import sqlite3

    cfg = _dev_settings(tmp_path)
    test_auth = AuthStore(db_path=tmp_path / "exp_auth.db")
    reg = test_auth.register("expire@example.com", "Valorant123", "Valorant123", settings=cfg)
    test_auth.verify_email("expire@example.com", reg["dev_only_verification_code"], settings=cfg)

    app = create_app()
    client = TestClient(app)

    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_auth.auth_store", test_auth),
        patch("app.api.routes_datasets.auth_store", test_auth),
        patch("app.api.routes_analytics.auth_store", test_auth),
        patch("app.core.auth_store.get_settings", lambda: cfg),
    ):
        assert client.post("/api/auth/login", json={"email": "expire@example.com", "password": "Valorant123"}).status_code == 200
        # Upload a dataset while active
        csv_bytes = b"match_id,kills,deaths\nM1,15,5\n"
        up = client.post("/api/datasets/upload", files={"file": ("e.csv", BytesIO(csv_bytes), "text/csv")})
        assert up.status_code == 200
        ds_id = up.json()["dataset_id"]

        # Simulate 30-min access token expiry in DB (while refresh cookie remains valid)
        with sqlite3.connect(str(tmp_path / "exp_auth.db")) as conn:
            conn.execute("UPDATE sessions SET access_expires_at = 1 WHERE email = ?", ("expire@example.com",))
            conn.commit()

        # Case A: access cookie still present but expired -> 401 containing "session expired"
        r_exp = client.get("/api/datasets/my")
        assert r_exp.status_code == 401
        assert "session expired" in r_exp.json()["detail"].lower()

        # Case B: browser evicted expired fm_session cookie, only fm_refresh cookie sent -> 401 containing "session expired"
        client.cookies.delete("fm_session")
        r_only_ref = client.get(f"/api/datasets/{ds_id}")
        assert r_only_ref.status_code == 401
        assert "session expired" in r_only_ref.json()["detail"].lower()

        # Refresh succeeds and restores user's access to their private dataset
        assert client.post("/api/auth/refresh").status_code == 200
        r_ok = client.get(f"/api/datasets/{ds_id}")
        assert r_ok.status_code == 200
        assert r_ok.json()["owner_email"] == "expire@example.com"
        assert r_ok.json()["is_guest"] is False


def test_6_dataset_survives_serverless_restart_no_pickle_and_guest_expires(tmp_path: Path) -> None:
    import app.core.store as store_mod
    from datetime import datetime, timedelta, timezone
    from unittest.mock import MagicMock

    # 1. Pickle cache must be completely removed from core/store.py
    assert not hasattr(store_mod, "pickle")

    cfg = _dev_settings(tmp_path)
    pg_cfg = Settings(
        _env_file=None,
        app_env="development",
        auth_secret_key="test-sec-key-for-suite",
        auth_db_path=str(tmp_path / "srv_auth.db"),
        database_url="postgresql://user:pass@localhost:5432/fragmetrics",
        smtp_host="",
        smtp_from_email="",
    )
    test_auth = AuthStore(db_path=tmp_path / "srv_auth.db")
    reg = test_auth.register("cloud@example.com", "Valorant123", "Valorant123", settings=cfg)
    tok_user = test_auth.verify_email("cloud@example.com", reg["dev_only_verification_code"], settings=cfg)["session_token"]
    tok_other = test_auth.start_guest(settings=cfg)["session_token"]

    from app.db.postgres_repo import PostgresRepository

    repo = PostgresRepository()
    pg_rows: dict[str, dict] = {}

    def fake_save_snapshot(**kwargs):
        pg_rows[kwargs["dataset_id"]] = dict(kwargs)
        return {"persisted": True, "reason": "ok", "message": "Saved snapshot"}

    def fake_load_snapshot(dataset_id: str, owner_key: str, is_guest: bool, settings=None):
        row = pg_rows.get(dataset_id)
        if not row or row["owner_key"] != owner_key or bool(row["is_guest"]) != bool(is_guest):
            return None
        exp = row.get("expires_at")
        if exp is not None and exp <= datetime.now(timezone.utc):
            return None
        return row

    app = create_app()
    client = TestClient(app)

    store_instance_1 = DatasetStore()
    store_instance_2 = DatasetStore()

    csv_bytes = (
        b"match_id,match_date,map,agent,kills,deaths,assists,match_result\n"
        b"M1,2026-11-01,Ascent,Jett,20,10,5,Win\n"
        b"M2,2026-11-02,Bind,Clove,18,12,7,Win\n"
    )

    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_auth.auth_store", test_auth),
        patch("app.api.routes_datasets.auth_store", test_auth),
        patch("app.api.routes_analytics.auth_store", test_auth),
        patch("app.core.auth_store.get_settings", lambda: cfg),
        patch("app.db.postgres_repo.postgres_repo", repo),
        patch("app.core.store.postgres_repo", repo),
        patch("app.api.routes_datasets.postgres_repo", repo),
        patch.object(repo, "save_dataset_snapshot", side_effect=fake_save_snapshot),
        patch.object(repo, "load_dataset_snapshot", side_effect=fake_load_snapshot),
        patch("app.api.routes_datasets.dataset_store", store_instance_1),
        patch("app.api.routes_analytics.dataset_store", store_instance_1),
    ):
        up = client.post(
            "/api/datasets/upload",
            headers={"X-FM-Session": tok_user},
            files={"file": ("cloud.csv", BytesIO(csv_bytes), "text/csv")},
        )
        assert up.status_code == 200
        ds_id = up.json()["dataset_id"]
        assert client.post(
            f"/api/datasets/{ds_id}/process",
            headers={"X-FM-Session": tok_user},
            json={"persist_to_postgres": False},
        ).status_code == 200
        assert ds_id in pg_rows
        assert pg_rows[ds_id]["expires_at"] is None  # permanent account dataset

        # Guest upload receives non-null expiry
        up_g = client.post(
            "/api/datasets/upload",
            headers={"X-FM-Session": tok_other},
            files={"file": ("guest.csv", BytesIO(csv_bytes), "text/csv")},
        )
        assert up_g.status_code == 200
        g_id = up_g.json()["dataset_id"]
        assert pg_rows[g_id]["expires_at"] is not None

    # Simulate completely fresh serverless instance (empty RAM store_instance_2)
    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_datasets.auth_store", test_auth),
        patch("app.api.routes_analytics.auth_store", test_auth),
        patch("app.core.auth_store.get_settings", lambda: cfg),
        patch("app.db.postgres_repo.postgres_repo", repo),
        patch("app.core.store.postgres_repo", repo),
        patch("app.api.routes_datasets.postgres_repo", repo),
        patch.object(repo, "save_dataset_snapshot", side_effect=fake_save_snapshot),
        patch.object(repo, "load_dataset_snapshot", side_effect=fake_load_snapshot),
        patch("app.api.routes_datasets.dataset_store", store_instance_2),
        patch("app.api.routes_analytics.dataset_store", store_instance_2),
    ):
        # Owner rebuilds dataset cleanly from PostgreSQL snapshot on instance 2
        reopened = client.get(f"/api/datasets/{ds_id}", headers={"X-FM-Session": tok_user})
        assert reopened.status_code == 200
        assert reopened.json()["standardised"] is True
        q2 = client.post(
            f"/api/analytics/{ds_id}/query",
            headers={"X-FM-Session": tok_user},
            json={"game_id": "valorant"},
        )
        assert q2.status_code == 200
        assert q2.json()["row_count"] == 2
        assert client.get(f"/api/datasets/{ds_id}/export/csv", headers={"X-FM-Session": tok_user}).status_code == 200

        # Non-owner still blocked with 404 on instance 2
        assert client.get(f"/api/datasets/{ds_id}", headers={"X-FM-Session": tok_other}).status_code == 404

        # Expired guest dataset cannot be loaded (404)
        pg_rows[g_id]["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=5)
        assert client.get(f"/api/datasets/{g_id}", headers={"X-FM-Session": tok_other}).status_code == 404


def test_7_realistic_4mb_upload_limit_early_reject_and_xlsx_row_col_limits(tmp_path: Path) -> None:
    import io
    import openpyxl
    from app.config import Settings
    from app.services.ingestion.file_reader import (
        FileIngestionError,
        MAX_XLSX_COLS,
        MAX_XLSX_ROWS,
        read_uploaded_dataset,
    )

    # 1. Default backend upload limit fits safely inside Vercel's ~4.5 MB serverless body cap (4 MB)
    default_cfg = Settings(_env_file=None)
    assert default_cfg.max_upload_mb <= 4
    assert MAX_XLSX_ROWS <= 50_000
    assert MAX_XLSX_COLS <= 100

    # 2. XLSX exceeding column cap is rejected cleanly without materialising unbounded rows
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append([f"c{i}" for i in range(MAX_XLSX_COLS + 5)])
    ws.append([1] * (MAX_XLSX_COLS + 5))
    buf = io.BytesIO()
    wb.save(buf)
    try:
        read_uploaded_dataset("wide.xlsx", buf.getvalue())
        assert False, "XLSX exceeding max column limit must raise FileIngestionError"
    except FileIngestionError as exc:
        assert "column" in str(exc).lower()

    # 3. Upload endpoint rejects Content-Length > max_upload_bytes BEFORE parsing & rejects chunked > 4MB streams early
    cfg = _dev_settings(tmp_path)
    test_auth = AuthStore(db_path=tmp_path / "up_lim_auth.db")
    tok = test_auth.start_guest(settings=cfg)["session_token"]
    app = create_app()
    client = TestClient(app)

    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_datasets.auth_store", test_auth),
        patch("app.core.auth_store.get_settings", lambda: cfg),
        patch("app.api.routes_datasets.get_settings", lambda: cfg),
    ):
        oversize = b"match_id,kills,deaths\n" + (b"M1,10,5\n" * 600_000)  # ~4.8 MB > 4 MB
        assert len(oversize) > cfg.max_upload_bytes
        res = client.post(
            "/api/datasets/upload",
            headers={"X-FM-Session": tok},
            files={"file": ("too_big.csv", BytesIO(oversize), "text/csv")},
        )
        assert res.status_code == 413
        assert "4 MB" in res.json()["detail"]


def test_8_public_postgres_migrate_endpoint_removed() -> None:
    app = create_app()
    client = TestClient(app)
    res = client.post("/api/datasets/postgres/migrate")
    assert res.status_code in (404, 405)


def test_9_atomic_recovery_code_single_use_and_attempt_limits(tmp_path: Path) -> None:
    import sqlite3
    from concurrent.futures import ThreadPoolExecutor
    from app.core.auth_store import compute_totp

    cfg = _dev_settings(tmp_path)
    test_auth = AuthStore(db_path=tmp_path / "race_auth.db")
    reg = test_auth.register("race@example.com", "Valorant123", "Valorant123", settings=cfg)
    ver = test_auth.verify_email("race@example.com", reg["dev_only_verification_code"], settings=cfg)
    tok = ver["session_token"]

    setup = test_auth.setup_two_factor(tok, settings=cfg)
    en = test_auth.enable_two_factor(tok, compute_totp(setup["secret"]), settings=cfg)
    recovery = en["recovery_codes"][0]

    # 1. Verify _consume_recovery_code checks rowcount on atomic UPDATE rather than SELECT-then-UPDATE
    import inspect
    consume_src = inspect.getsource(AuthStore._consume_recovery_code)
    assert "rowcount" in consume_src, "_consume_recovery_code must check rowcount on atomic UPDATE"

    verify_src = inspect.getsource(AuthStore._verify_code)
    assert "rowcount" in verify_src, "_verify_code must use atomic UPDATE checking rowcount"

    # 2. Simulate concurrent verification-code consumption: only 1 thread may verify a valid code
    forgot = test_auth.forgot_password("race@example.com", settings=cfg)
    reset_code = forgot["dev_only_verification_code"]

    def try_reset(_i: int) -> bool:
        try:
            test_auth.reset_password("race@example.com", reset_code, "NewPass999", "NewPass999", settings=cfg)
            return True
        except Exception:
            return False

    with ThreadPoolExecutor(max_workers=4) as pool:
        outcomes = list(pool.map(try_reset, range(4)))
    assert outcomes.count(True) == 1

    # 3. Single recovery code used via concurrent login calls succeeds at most once
    chal1 = test_auth.login("race@example.com", "NewPass999", settings=cfg)["challenge_token"]
    chal2 = test_auth.login("race@example.com", "NewPass999", settings=cfg)["challenge_token"]

    def try_rec(ch: str) -> bool:
        try:
            test_auth.verify_two_factor_login(ch, recovery, settings=cfg)
            return True
        except Exception:
            return False

    with ThreadPoolExecutor(max_workers=2) as pool:
        rec_outcomes = list(pool.map(try_rec, [chal1, chal2]))
    assert rec_outcomes.count(True) == 1


def test_10_support_endpoint_requires_session_limits_length_and_rate_and_passes_settings_kwarg(
    tmp_path: Path, monkeypatch
) -> None:
    from unittest.mock import MagicMock

    cfg = Settings(
        _env_file=None,
        app_env="development",
        auth_secret_key="test-sec-key-for-suite",
        auth_db_path=str(tmp_path / "sup_auth.db"),
        smtp_host="smtp.gmail.com",
        smtp_port=587,
        smtp_user="support@fragmetrics.gg",
        smtp_password="app-password",
        smtp_from_email="support@fragmetrics.gg",
        smtp_use_tls=True,
        smtp_use_ssl=False,
    )
    test_auth = AuthStore(db_path=tmp_path / "sup_auth.db")
    tok_g = test_auth.start_guest(settings=cfg)["session_token"]

    app = create_app()
    client = TestClient(app)

    smtp_mock = MagicMock()
    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_settings.auth_store", test_auth),
        patch("app.core.auth_store.get_settings", lambda: cfg),
        patch("smtplib.SMTP") as mock_smtp,
    ):
        mock_smtp.return_value.__enter__.return_value = smtp_mock

        # 1. Anonymous request rejected with 401
        r_anon = client.post(
            "/api/settings/support",
            json={"category": "support", "subject": "Hello", "message": "This is a detailed support question."},
        )
        assert r_anon.status_code == 401

        # 2. Oversized subject (> 140) or message (> 2000) rejected with 400 or 422
        r_big_subj = client.post(
            "/api/settings/support",
            headers={"X-FM-Session": tok_g},
            json={"category": "support", "subject": "S" * 160, "message": "Valid message body text."},
        )
        assert r_big_subj.status_code in (400, 422)

        r_big_msg = client.post(
            "/api/settings/support",
            headers={"X-FM-Session": tok_g},
            json={"category": "support", "subject": "Valid subject", "message": "M" * 2500},
        )
        assert r_big_msg.status_code in (400, 422)

        # 3. Direct call checks settings=cfg isn't treated as refresh_token (check get_status kwargs)
        import inspect
        sup_src = inspect.getsource(AuthStore.submit_support_report)
        assert "settings=cfg" in sup_src

        # 4. Rate limit per session / IP -> triggers 429 cleanly
        monkeypatch.setenv("VERCEL", "1")
        statuses = []
        for i in range(6):
            r = client.post(
                "/api/settings/support",
                headers={
                    "X-FM-Session": tok_g,
                    "X-Vercel-Forwarded-For": "203.0.113.77",
                },
                json={"category": "bug", "subject": f"Issue {i}", "message": "Detailed report content >= 10 chars."},
            )
            statuses.append(r.status_code)
            if r.status_code == 429:
                break
        assert 429 in statuses, f"Expected 429 rate limit on support form, got {statuses}"


def test_11_csv_and_xlsx_exports_neutralise_formula_injection_keeping_numbers(tmp_path: Path) -> None:
    import csv
    import io
    import openpyxl

    cfg = _dev_settings(tmp_path)
    test_auth = AuthStore(db_path=tmp_path / "exp_inj_auth.db")
    tok = test_auth.start_guest(settings=cfg)["session_token"]
    app = create_app()
    client = TestClient(app)

    dangerous_csv = (
        "=CMD,match_id,kills,score_delta,player,notes\n"
        "x,M1,10,-15,=1+1,+SUM(1;2)\n"
        "y,M2,12,-3.5,@HYPERLINK(\"http://evil\"),-evil()\n"
        "z,M3,8,5,\t=2+2,\"\r=3+3\"\n"
    ).encode("utf-8")

    with (
        patch("app.core.auth_store.auth_store", test_auth),
        patch("app.api.routes_datasets.auth_store", test_auth),
        patch("app.core.auth_store.get_settings", lambda: cfg),
    ):
        up = client.post(
            "/api/datasets/upload",
            headers={"X-FM-Session": tok},
            files={"file": ("inj.csv", BytesIO(dangerous_csv), "text/csv")},
        )
        assert up.status_code == 200
        ds_id = up.json()["dataset_id"]

        csv_res = client.get(f"/api/datasets/{ds_id}/export/csv", headers={"X-FM-Session": tok})
        assert csv_res.status_code == 200
        rows = list(csv.reader(io.StringIO(csv_res.content.decode("utf-8"), newline="")))
        headers = rows[0]
        assert headers[0] == "'=CMD"
        assert rows[1][4] == "'=1+1"
        assert rows[1][5] == "'+SUM(1;2)"
        assert rows[2][4].startswith("'@")
        assert rows[2][5] == "'-evil()"
        assert rows[3][4].startswith("'\t")
        assert rows[3][5].startswith("'\r")
        # Real numeric negative values must stay unprefixed numbers
        assert rows[1][3] in ("-15", "-15.0")
        assert rows[2][3] == "-3.5"

        xlsx_res = client.get(f"/api/datasets/{ds_id}/export/xlsx", headers={"X-FM-Session": tok})
        assert xlsx_res.status_code == 200
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_res.content), data_only=False)
        ws = wb["Standardised Data"]
        sheet_rows = list(ws.iter_rows(values_only=True))
        assert sheet_rows[0][0] == "'=CMD"
        assert sheet_rows[1][4] == "'=1+1"
        assert sheet_rows[1][5] == "'+SUM(1;2)"
        assert str(sheet_rows[2][4]).startswith("'@")
        assert sheet_rows[2][5] == "'-evil()"
        # Real numeric negative cells remain numeric
        assert isinstance(sheet_rows[1][3], (int, float)) and sheet_rows[1][3] == -15
        assert isinstance(sheet_rows[2][3], (int, float)) and sheet_rows[2][3] == -3.5

        q_ws = wb["Data Quality"]
        q_rows = list(q_ws.iter_rows(values_only=True))
        col_names = [r[0] for r in q_rows[1:]]
        assert "'=CMD" in col_names










