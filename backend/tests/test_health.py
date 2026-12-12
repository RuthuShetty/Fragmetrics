"""VALORANT-only health, game profile, and removed-game validation tests."""

from fastapi.testclient import TestClient
from app.main import create_app

client = TestClient(create_app())


def test_health_endpoint_returns_ok_and_no_secrets() -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["game_scope"] == "valorant"
    assert "riot_api_key" not in body
    assert "riot_rso_client_secret" not in body
    assert "providers_configured" in body


def test_games_endpoint_is_valorant_only() -> None:
    res = client.get("/api/games")
    assert res.status_code == 200
    games = res.json()["games"]
    ids = {g["id"] for g in games}
    assert ids == {"valorant"}


def test_removed_games_return_404() -> None:
    for removed in ("lol", "overwatch", "r6", "cod", "unknown_game"):
        res = client.get(f"/api/games/{removed}")
        assert res.status_code == 404


def test_production_cors_headers_and_vercel_tmp_db_path(monkeypatch) -> None:
    from pathlib import Path
    from app.config import Settings
    from app.core.auth_store import _default_db_path

    # Production frontend origin and preview subdomains must be permitted cleanly without wildcard '*'
    for origin in ("https://fragmetrics.vercel.app", "https://fragmetrics-git-main.vercel.app"):
        pre = client.options(
            "/api/vct/regions",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "X-FM-Session, Content-Type",
            },
        )
        assert pre.status_code in (200, 204)
        assert pre.headers.get("access-control-allow-origin") == origin
        assert pre.headers.get("access-control-allow-credentials") == "true"

    res = client.get("/api/vct/regions", headers={"Origin": "https://fragmetrics.vercel.app"})
    assert res.status_code == 200
    assert res.headers.get("access-control-allow-origin") == "https://fragmetrics.vercel.app"
    assert "Content-Disposition" in (res.headers.get("access-control-expose-headers") or "")

    monkeypatch.setenv("VERCEL", "1")
    cfg = Settings(_env_file=None, auth_db_path="")
    p = _default_db_path(cfg)
    assert p == Path("/tmp/fragmetrics_auth.db")
