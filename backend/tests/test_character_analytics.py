"""Character analytics, selection frequency, and duration-guarded playtime tests (VALORANT)."""

import pytest
from fastapi.testclient import TestClient
from app.main import create_app


@pytest.fixture(autouse=True)
def _guest_session_client():
    global client
    client = TestClient(create_app())
    assert client.post("/api/auth/guest").status_code == 200
    yield


client: TestClient = TestClient(create_app())


def test_character_analytics_with_duration_and_top_character() -> None:
    csv_text = (
        "match_id,player,agent,kills,deaths,match_duration,match_result\n"
        "M1,Alpha,Jett,22,12,40,Win\n"
        "M2,Alpha,Jett,18,14,20,Loss\n"
        "M3,Alpha,Omen,15,10,60,Win\n"
    )
    up = client.post(
        "/api/datasets/upload?game_id=valorant",
        files={"file": ("char_dur.csv", csv_text.encode("utf-8"), "text/csv")},
    )
    ds_id = up.json()["dataset_id"]
    client.post(f"/api/datasets/{ds_id}/process", json={})
    q = client.post(f"/api/analytics/{ds_id}/query", json={"game_id": "valorant"})
    assert q.status_code == 200

    ca = q.json()["character_analytics"]
    assert ca["available"] is True
    assert ca["playtime_supported"] is True
    assert ca["top_character"]["name"] == "Jett"
    assert ca["top_character"]["selections"] == 2
    assert ca["top_character"]["selection_pct"] == 66.7
    assert ca["top_character"]["hours_played"] == 1.0
    assert ca["top_character"]["image_url"].startswith("https://")


def test_character_analytics_without_duration_reports_unavailable_playtime() -> None:
    csv_text = (
        "match_id,player,agent,kills,deaths,match_result\n"
        "V1,Alpha,Jett,20,11,Win\n"
        "V2,Alpha,UnknownAgentXYZ,14,13,Loss\n"
    )
    up = client.post(
        "/api/datasets/upload?game_id=valorant",
        files={"file": ("val_nodur.csv", csv_text.encode("utf-8"), "text/csv")},
    )
    ds_id = up.json()["dataset_id"]
    client.post(f"/api/datasets/{ds_id}/process", json={})
    q = client.post(f"/api/analytics/{ds_id}/query", json={"game_id": "valorant"})
    assert q.status_code == 200

    ca = q.json()["character_analytics"]
    assert ca["available"] is True
    assert ca["playtime_supported"] is False
    assert ca["top_character"]["name"] == "Jett"
    assert ca["top_character"]["hours_played"] is None
    assert [c["name"] for c in ca["characters"]] == ["Jett"]
    assert ca["excluded_selections"] == 1
    assert ca["unrecognised_characters"] == ["UnknownAgentXYZ"]


def test_tournament_columns_and_non_agent_values_never_pollute_agent_telemetry() -> None:
    # Even if CSV has an "event" or "tournament" column, auto_mapper must not map it to agent
    csv_text = (
        "match_id,event,tournament,player,map,kills,deaths,match_result\n"
        "542195,VCT 2027: America Kickoff - LATAM North,VCT Americas,Alpha,Ascent,22,12,Win\n"
        "542196,Predator League 2027: Oceania,Predator League,Alpha,Bind,18,14,Loss\n"
    )
    up = client.post(
        "/api/datasets/upload?game_id=valorant",
        files={"file": ("tourney_event.csv", csv_text.encode("utf-8"), "text/csv")},
    )
    assert up.status_code == 200
    assert up.json()["confirmed_mappings"].get("event") not in {"agent", "champion", "hero"}
    assert up.json()["confirmed_mappings"].get("tournament") not in {"agent", "champion", "hero"}

    # Even if non-agent values appear inside an "agent" column, only verified VALORANT agents enter Agent Telemetry
    bad_agent_csv = (
        "match_id,player,agent,kills,deaths,match_result\n"
        "M1,Alpha,VCT 2027: America Kickoff,20,10,Win\n"
        "M2,Alpha,Predator League 2027: Oceania,18,12,Loss\n"
        "M3,Alpha,Clove,24,11,Win\n"
    )
    up2 = client.post(
        "/api/datasets/upload?game_id=valorant",
        files={"file": ("mixed_agents.csv", bad_agent_csv.encode("utf-8"), "text/csv")},
    )
    assert up2.status_code == 200
    assert "UNRECOGNISED_AGENT_VALUES" in {w["code"] for w in up2.json()["validation_warnings"]}
    ds_id = up2.json()["dataset_id"]
    client.post(f"/api/datasets/{ds_id}/process", json={})
    q = client.post(f"/api/analytics/{ds_id}/query", json={"game_id": "valorant"})
    assert q.status_code == 200

    ca = q.json()["character_analytics"]
    assert ca["available"] is True
    assert ca["top_character"]["name"] == "Clove"
    assert [c["name"] for c in ca["characters"]] == ["Clove"]
    assert ca["excluded_selections"] == 2
    assert "VCT 2027: America Kickoff" in ca["unrecognised_characters"]
    intel_agents = q.json()["performance_intelligence"]["agent_intelligence"]
    assert [a["agent"] for a in intel_agents["agents"]] == ["Clove"]
    assert intel_agents["excluded_agent_records"] == 2


def test_missing_character_column_returns_unavailable() -> None:
    csv_text = "match_id,player,kills,deaths\nM1,Alpha,10,5\n"
    up = client.post(
        "/api/datasets/upload?game_id=valorant",
        files={"file": ("val_nochar.csv", csv_text.encode("utf-8"), "text/csv")},
    )
    ds_id = up.json()["dataset_id"]
    client.post(f"/api/datasets/{ds_id}/process", json={})
    q = client.post(f"/api/analytics/{ds_id}/query", json={"game_id": "valorant"})
    ca = q.json()["character_analytics"]
    assert ca["available"] is False
