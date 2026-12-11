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
