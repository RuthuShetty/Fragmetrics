"""Tests for VCT Regions/Championships, removed comparison routes, 9-stage ETL, PostgreSQL repo, PDF reports, and owner isolation."""

from io import BytesIO
from pathlib import Path
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from app.config import Settings
from app.core.auth_store import AuthStore
from app.db.postgres_repo import PostgresRepository
from app.main import create_app

client = TestClient(create_app())


def test_vct_regions_and_championships_intact_and_compare_removed() -> None:
    reg = client.get("/api/vct/regions")
    assert reg.status_code == 200
    regions = reg.json()["regions"]
    assert [r["region_id"] for r in regions] == ["americas", "cn", "emea", "pacific"]
    assert sum(len(r["teams"]) for r in regions) == 32

    ch = client.get("/api/vct/championships")
    assert ch.status_code == 200
    champs = ch.json()["champions"]
    assert any(c["winning_team_name"] == "LOUD" and c["year"] == 2026 for c in champs)
    assert any(c["winning_team_name"] == "LOUD" and c["year"] == 2022 for c in champs)

    # Old Compare Players & Explore Players endpoints are completely removed
    assert client.get("/api/esports/valorant/catalog").status_code == 404
    assert client.get("/api/players/directory").status_code == 404
    assert client.post("/api/esports/valorant/compare/players", json={}).status_code == 404


def test_etl_pipeline_intelligence_pdf_and_owner_isolation(tmp_path: Path) -> None:
    # Create two verified authenticated users via AuthStore (isolated dev DB via monkeypatch)
    auth_db = tmp_path / "iso_auth.db"
    test_auth = AuthStore(db_path=auth_db)
    cfg = Settings(
        _env_file=None,
        app_env="development",
        auth_secret_key="iso-secret",
        auth_db_path=str(auth_db),
        smtp_host="",
        smtp_from_email="",
    )

    with patch("app.api.routes_datasets.auth_store", test_auth), patch(
        "app.api.routes_analytics.auth_store", test_auth
    ):
        r1 = test_auth.register("usera@example.com", "Valorant123", "Valorant123", settings=cfg)
        sess_a = test_auth.verify_email("usera@example.com", r1["dev_only_verification_code"], settings=cfg)["session_token"]

        r2 = test_auth.register("userb@example.com", "Valorant123", "Valorant123", settings=cfg)
        sess_b = test_auth.verify_email("userb@example.com", r2["dev_only_verification_code"], settings=cfg)["session_token"]

        csv_rows = [
            "match_id,match_date,map,agent,kills,deaths,assists,damage_dealt,headshots,shots_hit,match_result,match_duration"
        ]
        sample = [
            ("m1", "2026-11-01", "ascent", "clove", 18, 12, 8, 2200, 10, 40, "Win", 34),
            ("m2", "2026-11-02", "ascent", "clove", 20, 14, 7, 2500, 12, 42, "Win", 36),
            ("m3", "2026-11-03", "ascent", "clove", 17, 13, 6, 2100, 9, 38, "Win", 35),
            ("m4", "2026-11-04", "bind", "jett", 24, 15, 3, 2900, 15, 45, "Win", 38),
            ("m5", "2026-11-05", "bind", "jett", 12, 16, 2, 1600, 5, 30, "Loss", 31),
            ("m6", "2026-11-06", "haven", "clove", 22, 11, 9, 2700, 14, 44, "Win", 37),
            ("m6", "2026-11-06", "haven", "clove", 22, 11, 9, 2700, 14, 44, "Win", 37),  # duplicate row
        ]
        for row in sample:
            csv_rows.append(",".join(map(str, row)))
        csv_bytes = ("\n".join(csv_rows)).encode("utf-8")

        up = client.post(
            "/api/datasets/upload",
            headers={"X-FM-Session": sess_a},
            files={"file": ("my_matches.csv", BytesIO(csv_bytes), "text/csv")},
        )
        assert up.status_code == 200
        ds_id = up.json()["dataset_id"]
        assert up.json()["duplicate_row_count"] == 1
        assert up.json()["is_guest"] is False

        # Cleaning preview reflects duplicate removal + map/agent standardisation
        prev = client.post(
            f"/api/datasets/{ds_id}/cleaning-preview",
            headers={"X-FM-Session": sess_a},
            json={"drop_duplicates": True, "coerce_negatives_to_nan": True},
        )
        assert prev.status_code == 200
        assert prev.json()["projected_rows"] == 6

        # Run full 9-stage ETL pipeline
        proc = client.post(
            f"/api/datasets/{ds_id}/process",
            headers={"X-FM-Session": sess_a},
            json={"drop_duplicates": True, "coerce_negatives_to_nan": True, "persist_to_postgres": True},
        )
        assert proc.status_code == 200
        body = proc.json()
        assert body["etl_run"]["status"] == "completed"
        assert [s["label"] for s in body["etl_run"]["stages"]] == [
            "UPLOAD", "EXTRACT", "PROFILE", "VALIDATE", "CLEAN", "TRANSFORM", "STANDARDISE", "LOAD", "ANALYSE"
        ]
        assert body["transformed_entity_counts"]["matches"] == 6
        assert body["transformed_entity_counts"]["performances"] == 6

        # Query analytics + Performance Intelligence
        an = client.post(
            f"/api/analytics/{ds_id}/query",
            headers={"X-FM-Session": sess_a},
            json={"game_id": "valorant"},
        )
        assert an.status_code == 200
        intel = an.json()["performance_intelligence"]
        assert intel["available"] is True
        assert intel["personal_summary"]["total_matches"] == 6
        assert intel["personal_summary"]["kd_ratio"] == round((18 + 20 + 17 + 24 + 12 + 22) / (12 + 14 + 13 + 15 + 16 + 11), 2)
        assert intel["personal_summary"]["kd_zero_deaths"] is False
        assert "Total Kills" in intel["personal_summary"]["kd_note"]
        assert intel["agent_intelligence"]["most_played"] == "Clove"
        assert intel["agent_intelligence"]["best_agent_detail"]["agent"] == "Clove"
        assert intel["agent_intelligence"]["best_agent_detail"]["qualified"] is True
        assert intel["map_intelligence"]["most_played"] == "Ascent"
        assert intel["map_intelligence"]["best_map_detail"]["map"] == "Ascent"
        assert intel["map_intelligence"]["best_map_detail"]["avg_kills"] == round((18 + 20 + 17) / 3, 2)
        assert len(intel["trends"]["deaths"]) == 6
        assert intel["consistency"]["available"] is True
        assert len(intel["intelligence_insights"]) >= 1

        # Export PDF & Excel reports
        pdf_res = client.get(f"/api/datasets/{ds_id}/export/pdf", headers={"X-FM-Session": sess_a})
        assert pdf_res.status_code == 200
        assert pdf_res.content.startswith(b"%PDF-")

        xlsx_res = client.get(f"/api/datasets/{ds_id}/export/xlsx", headers={"X-FM-Session": sess_a})
        assert xlsx_res.status_code == 200
        assert len(xlsx_res.content) > 500

        # Owner isolation: User B & anonymous client cannot access User A's private dataset
        assert client.get(f"/api/datasets/{ds_id}", headers={"X-FM-Session": sess_b}).status_code == 404
        assert client.post(f"/api/analytics/{ds_id}/query", headers={"X-FM-Session": sess_b}, json={"game_id": "valorant"}).status_code == 404
        assert client.get(f"/api/datasets/{ds_id}").status_code == 401
        assert client.delete(f"/api/datasets/{ds_id}", headers={"X-FM-Session": sess_b}).status_code == 404


def test_postgres_repository_unconfigured_and_mocked_transaction() -> None:
    repo = PostgresRepository()
    unconf = Settings(_env_file=None, database_url="")
    st = repo.status(settings=unconf)
    assert st["configured"] is False
    assert "not configured" in st["message"].lower()

    save_unconf = repo.save_etl_bundle(
        dataset_id="d1",
        owner_key="user:a@b.com",
        owner_email="a@b.com",
        is_guest=False,
        filename="f.csv",
        file_size_bytes=10,
        file_hash="abc",
        selected_sheet=None,
        confirmed_game="valorant",
        confirmed_grain="player_match",
        row_count=1,
        column_count=1,
        processing_status="standardised",
        etl_run={"run_id": "r1", "started_at": "2026-12-10T00:00:00Z", "status": "completed", "stages": [], "errors": []},
        entities={"players": [], "matches": [], "performances": []},
        settings=unconf,
    )
    assert save_unconf["persisted"] is False

    # Verify transactional persistence & migration when DATABASE_URL is configured
    conf = Settings(_env_file=None, database_url="postgresql://user:pass@localhost:5432/fragmetrics")
    mock_conn = MagicMock()
    mock_conn.__enter__.return_value = mock_conn
    mock_conn.transaction.return_value.__enter__.return_value = mock_conn
    with patch("psycopg.connect", return_value=mock_conn):
        res = repo.save_etl_bundle(
            dataset_id="d1",
            owner_key="user:a@b.com",
            owner_email="a@b.com",
            is_guest=False,
            filename="f.csv",
            file_size_bytes=120,
            file_hash="abc",
            selected_sheet=None,
            confirmed_game="valorant",
            confirmed_grain="player_match",
            row_count=1,
            column_count=2,
            processing_status="standardised",
            etl_run={"run_id": "r1", "started_at": "2026-12-10T00:00:00Z", "status": "completed", "rows_loaded": 1, "stages": [], "errors": []},
            entities={
                "players": [{"player_id": "p1", "player_name": "Hero", "rank": "Ascendant"}],
                "matches": [{"match_id": "m1", "match_date": "2026-12-01", "map": "Ascent", "mode": "Comp", "duration": 35.0, "result": "Win"}],
                "performances": [{"match_id": "m1", "player_name": "Hero", "agent": "Clove", "kills": 20, "deaths": 12, "assists": 8, "damage": 2400.0, "headshots": 11, "shots_fired": 50, "shots_hit": 20}],
            },
            settings=conf,
        )
    assert res["persisted"] is True
    assert mock_conn.execute.call_count >= 5


def test_neon_postgres_url_normalisation_pooler_flags_and_idempotent_migrations() -> None:
    from app.db.postgres_repo import PostgresRepository, normalise_postgres_url

    # 1. Normalises postgres:// scheme and automatically enables sslmode=require for Neon remote hosts
    neon_url = normalise_postgres_url(
        "postgres://neondb_owner:secret@ep-cool-hall-pooler.us-east-2.aws.neon.tech/neondb"
    )
    assert neon_url.startswith("postgresql://")
    assert "sslmode=require" in neon_url

    # Preserves existing sslmode and avoids forcing SSL on localhost dev Postgres
    assert "sslmode=verify-full" in normalise_postgres_url(
        "postgresql://u:p@ep-host.aws.neon.tech/db?sslmode=verify-full"
    )
    assert "sslmode=" not in normalise_postgres_url("postgresql://u:p@localhost:5432/fragmetrics")

    # 2. Verify psycopg.connect passes PgBouncer/Neon serverless-safe arguments (prepare_threshold=None, connect_timeout=10)
    repo = PostgresRepository()
    neon_cfg = Settings(
        _env_file=None,
        database_url="postgresql://neondb_owner:secret@ep-cool-hall-pooler.us-east-2.aws.neon.tech/neondb",
    )
    mock_conn = MagicMock()
    mock_conn.__enter__.return_value = mock_conn
    mock_conn.transaction.return_value.__enter__.return_value = mock_conn
    with patch("psycopg.connect", return_value=mock_conn) as mock_connect:
        mig = repo.run_migrations(settings=neon_cfg)
        assert mig["applied"] is True
        assert "001_init_valorant_etl" in mig["versions"]
        assert "002_init_auth_2fa" in mig["versions"]
        assert "003_security_rate_limits" in mig["versions"]
        assert "004_pending_signup_password" in mig["versions"]
        assert "005_dataset_snapshot_and_expiry" in mig["versions"]
        _, kwargs = mock_connect.call_args
        assert kwargs.get("prepare_threshold") is None
        assert kwargs.get("connect_timeout") == 10
        assert "sslmode=require" in mock_connect.call_args[0][0]


def test_demo_mode_etl_analytics_and_isolation(tmp_path: Path) -> None:
    auth_db = tmp_path / "auth_demo_test.db"
    test_auth = AuthStore(db_path=auth_db)
    cfg = Settings(
        _env_file=None,
        app_env="development",
        auth_secret_key="demo-secret",
        auth_db_path=str(auth_db),
        smtp_host="",
        smtp_from_email="",
    )
    with patch("app.api.routes_datasets.auth_store", test_auth), patch(
        "app.api.routes_analytics.auth_store", test_auth
    ), patch("app.api.routes_auth.auth_store", test_auth):
        # Authenticated user & guest session
        g = client.post("/api/auth/guest")
        assert g.status_code == 200
        guest_sess = g.json()["session_token"]

        reg = test_auth.register("demouser@example.com", "Valorant123", "Valorant123", settings=cfg)
        user_sess = test_auth.verify_email("demouser@example.com", reg["dev_only_verification_code"], settings=cfg)["session_token"]

        # Start Demo Mode for guest -> runs 9-stage ETL cleanly without PostgreSQL writes
        with patch("app.db.postgres_repo.postgres_repo.save_etl_bundle") as mock_pg_save:
            demo_res = client.post("/api/datasets/demo", headers={"X-FM-Session": guest_sess})
            assert demo_res.status_code == 200
            demo_body = demo_res.json()
            assert demo_body["source"] == "demo_data"
            assert demo_body["is_demo"] is True
            assert 50 <= demo_body["row_count"] <= 100
            assert demo_body["standardised"] is True
            assert demo_body["postgres_persisted"] is False
            assert demo_body["etl_run"]["status"] == "completed"
            assert [s["label"] for s in demo_body["etl_run"]["stages"]] == [
                "UPLOAD", "EXTRACT", "PROFILE", "VALIDATE", "CLEAN", "TRANSFORM", "STANDARDISE", "LOAD", "ANALYSE"
            ]
            # Verify even explicit re-execution for registered user never writes demo data to PostgreSQL
            user_demo = client.post("/api/datasets/demo", headers={"X-FM-Session": user_sess})
            assert user_demo.status_code == 200
            re_proc = client.post(
                f"/api/datasets/{user_demo.json()['dataset_id']}/process",
                headers={"X-FM-Session": user_sess},
                json={"drop_duplicates": False, "coerce_negatives_to_nan": True, "persist_to_postgres": True},
            )
            assert re_proc.status_code == 200
            assert re_proc.json()["postgres_persisted"] is False
            assert mock_pg_save.call_count == 0

        # Query full analytics + Performance Intelligence on Demo dataset
        an = client.post(
            f"/api/analytics/{demo_body['dataset_id']}/query",
            headers={"X-FM-Session": guest_sess},
            json={"game_id": "valorant"},
        )
        assert an.status_code == 200
        payload = an.json()
        intel = payload["performance_intelligence"]
        ps = intel["personal_summary"]
        assert ps["total_matches"] == demo_body["row_count"]
        assert ps["wins"] + ps["losses"] == demo_body["row_count"]
        assert ps["kd_ratio"] is not None
        assert ps["avg_acs"] is not None
        assert ps["headshot_pct"] is not None
        assert len(payload["charts"]["matches"]) == demo_body["row_count"]
        assert intel["agent_intelligence"]["available"] is True
        assert len(intel["agent_intelligence"]["agents"]) >= 5
        assert intel["map_intelligence"]["available"] is True
        assert len(intel["map_intelligence"]["maps"]) >= 5
        assert intel["consistency"]["available"] is True
        assert len(intel["consistency"]["outliers"]) >= 1

        # Demo dataset NEVER appears in /api/datasets/my saved user/guest dataset list
        for sess_tok, demo_id in [(guest_sess, demo_body["dataset_id"]), (user_sess, user_demo.json()["dataset_id"])]:
            my_list = client.get("/api/datasets/my", headers={"X-FM-Session": sess_tok})
            assert my_list.status_code == 200
            ids = {d["dataset_id"] for d in my_list.json()["datasets"]}
            assert demo_id not in ids

        # Clean up temporary demo sessions
        assert client.delete(f"/api/datasets/{demo_body['dataset_id']}", headers={"X-FM-Session": guest_sess}).status_code == 200
        assert client.delete(f"/api/datasets/{user_demo.json()['dataset_id']}", headers={"X-FM-Session": user_sess}).status_code == 200
