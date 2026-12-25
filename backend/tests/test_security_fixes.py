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
