"""Verified VALORANT-only character/agent asset registry tests."""

from fastapi.testclient import TestClient
from app.core.roles import GAME_ROLES
from app.data.character_registry import resolve_character
from app.main import create_app

client = TestClient(create_app())


def test_character_endpoints_and_strict_valorant_roles() -> None:
    res = client.get("/api/games/valorant/characters")
    assert res.status_code == 200
    chars = res.json()["characters"]
    assert len(chars) >= 20
    allowed = set(GAME_ROLES["valorant"])
    for c in chars:
        assert c["game_id"] == "valorant"
        assert c["role"] in allowed
        assert c["image_url"].startswith("https://")
        assert c["source_url"].startswith("https://")

    assert client.get("/api/games/lol/characters").status_code == 404
    assert client.get("/api/games/overwatch/characters").status_code == 404


def test_character_lookup_normalises_punctuation_and_ids() -> None:
    kayo = resolve_character("valorant", "KAY/O")
    assert kayo is not None
    assert kayo["name"] == "KAY/O"
    assert resolve_character("lol", "Ahri") is None
