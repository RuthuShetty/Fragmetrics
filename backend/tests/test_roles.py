"""Strict VALORANT-only role registry and dataset role validation tests."""

import pytest
from fastapi.testclient import TestClient
from app.core.roles import GAME_ROLES, get_roles_for_game
from app.main import create_app


@pytest.fixture(autouse=True)
def _guest_session_client():
    global client
    client = TestClient(create_app())
    assert client.post("/api/auth/guest").status_code == 200
    yield


client: TestClient = TestClient(create_app())


def test_strict_valorant_role_registry() -> None:
    assert get_roles_for_game("valorant") == ["Duelist", "Controller", "Sentinel", "Initiator"]
    assert get_roles_for_game("lol") == []
    assert get_roles_for_game("overwatch") == []
    assert set(GAME_ROLES.keys()) == {"valorant"}


def test_unrecognised_role_is_flagged_and_can_be_manually_mapped() -> None:
    csv_text = (
        "player,role,agent,kills,deaths\n"
        "Alpha,Duelist,Jett,18,10\n"
        "Beta,FlexFragger,Omen,14,11\n"
    )
    up = client.post(
        "/api/datasets/upload?game_id=valorant",
        files={"file": ("roles.csv", csv_text.encode("utf-8"), "text/csv")},
    )
    assert up.status_code == 200
    body = up.json()
    assert body["unrecognised_roles"] == ["FlexFragger"]
    assert "UNRECOGNISED_ROLE_VALUES" in {w["code"] for w in body["validation_warnings"]}

    upd = client.put(
        f"/api/datasets/{body['dataset_id']}/mapping",
        json={
            "confirmed_game": "valorant",
            "confirmed_grain": "player_match",
            "confirmed_mappings": body["confirmed_mappings"],
            "role_overrides": {"FlexFragger": "Controller"},
        },
    )
    assert upd.status_code == 200
    assert upd.json()["unrecognised_roles"] == []
    assert "UNRECOGNISED_ROLE_VALUES" not in {w["code"] for w in upd.json()["validation_warnings"]}
