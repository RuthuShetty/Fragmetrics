"""Comprehensive tests for ingestion, profiling, mapping, validation, cleaning, metrics, analytics, and exports."""

from io import BytesIO
import io
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from app.main import create_app


@pytest.fixture(autouse=True)
def _guest_session_client():
    global client
    client = TestClient(create_app())
    res = client.post("/api/auth/guest")
    assert res.status_code == 200
    yield


client: TestClient = TestClient(create_app())


def _upload_csv(filename: str, csv_text: str):
    return client.post(
        "/api/datasets/upload",
        files={"file": (filename, csv_text.encode("utf-8"), "text/csv")},
    )


def test_reject_empty_and_unsupported_files() -> None:
    res_empty = client.post(
        "/api/datasets/upload",
        files={"file": ("empty.csv", b"", "text/csv")},
    )
    assert res_empty.status_code == 400

    res_bad_ext = client.post(
        "/api/datasets/upload",
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
    )
    assert res_bad_ext.status_code == 400


def test_alias_mapping_zero_deaths_duplicates_and_missing_values() -> None:
    csv_text = (
        "IGN,K,D,A,Arena,Win,HS,Date\n"
        "AceZero,20,0,4,Ascent,W,10,2026-11-01\n"
        "AceZero,20,0,4,Ascent,W,10,2026-11-01\n"
        "PlayerTwo,,5,2,Bind,L,,2026-11-02\n"
    )
    up = _upload_csv("messy.csv", csv_text)
    assert up.status_code == 200
    data = up.json()
    ds_id = data["dataset_id"]

    # Check alias detection
    mapped = data["confirmed_mappings"]
    assert mapped["IGN"] == "player_name"
    assert mapped["K"] == "kills"
    assert mapped["D"] == "deaths"
    assert mapped["A"] == "assists"
    assert mapped["Arena"] == "map_name"
    assert mapped["Win"] == "match_result"
    assert data["duplicate_row_count"] == 1

    # Headshot denominator is unconfirmed -> warning present
    warn_codes = {w["code"] for w in data["validation_warnings"]}
    assert "DUPLICATE_ROWS" in warn_codes
    assert "HEADSHOT_DENOMINATOR_UNCONFIRMED" in warn_codes

    # Process without dropping duplicates first, then check metrics
    proc = client.post(
        f"/api/datasets/{ds_id}/process",
        json={"drop_duplicates": True, "coerce_negatives_to_nan": False},
    )
    assert proc.status_code == 200
    assert proc.json()["cleaning_summary"]["retained_rows"] == 2

    # Query analytics: filter down to AceZero (0 deaths) -> safe K/D, unconfirmed HS
    q = client.post(
        f"/api/analytics/{ds_id}/query",
        json={"filters": {"player": ["AceZero"]}},
    )
    assert q.status_code == 200
    metrics = {m["id"]: m for m in q.json()["metrics"]}
    assert metrics["kd_ratio"]["formatted"] == "N/A (0 deaths)"
    assert metrics["headshot_rate"]["state"] == "needs_confirmation"
    # Weapon column not present -> weapons section disabled
    assert q.json()["sections_available"]["weapons"] is False

    # Confirm headshot denominator = kills and re-process
    upd = client.put(
        f"/api/datasets/{ds_id}/mapping",
        json={
            "confirmed_game": data["confirmed_game"],
            "confirmed_grain": data["confirmed_grain"],
            "confirmed_mappings": mapped,
            "headshot_denominator": "kills",
            "duration_unit": "minutes",
        },
    )
    assert upd.status_code == 200
    client.post(
        f"/api/datasets/{ds_id}/process",
        json={"drop_duplicates": True, "coerce_negatives_to_nan": False},
    )
    q2 = client.post(
        f"/api/analytics/{ds_id}/query",
        json={"filters": {"player": ["AceZero"]}},
    )
    metrics2 = {m["id"]: m for m in q2.json()["metrics"]}
    assert metrics2["headshot_rate"]["state"] == "available"
    assert metrics2["headshot_rate"]["formatted"] == "50.0%"


def test_duplicate_target_mapping_creates_blocking_error() -> None:
    csv_text = "k1,k2,deaths\n10,12,5\n"
    up = _upload_csv("dup_map.csv", csv_text)
    ds_id = up.json()["dataset_id"]

    upd = client.put(
        f"/api/datasets/{ds_id}/mapping",
        json={
            "confirmed_game": "valorant",
            "confirmed_grain": "player_match",
            "confirmed_mappings": {"k1": "kills", "k2": "kills", "deaths": "deaths"},
        },
    )
    assert upd.status_code == 200
    err_codes = {e["code"] for e in upd.json()["validation_errors"]}
    assert "DUPLICATE_TARGET_MAPPING" in err_codes

    proc = client.post(f"/api/datasets/{ds_id}/process", json={})
    assert proc.status_code == 400


def test_placement_alone_does_not_fabricate_win_rate() -> None:
    csv_text = "player,placement,kills,deaths\nAlpha,1,12,4\nBeta,3,6,5\n"
    up = _upload_csv("br.csv", csv_text)
    ds_id = up.json()["dataset_id"]
    client.post(f"/api/datasets/{ds_id}/process", json={})
    q = client.post(f"/api/analytics/{ds_id}/query", json={})
    metrics = {m["id"]: m for m in q.json()["metrics"]}
    assert metrics["win_rate"]["state"] == "unavailable"


def test_multi_sheet_xlsx_and_exports() -> None:
    df1 = pd.DataFrame([{"match_id": "M1", "round_number": 1, "kills": 2, "deaths": 1, "map": "Ascent"}])
    df2 = pd.DataFrame([{"match_id": "M2", "map": "Bind", "match_duration": 35, "match_result": "Win"}])
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as w:
        df1.to_excel(w, sheet_name="Rounds", index=False)
        df2.to_excel(w, sheet_name="Matches", index=False)
    buf.seek(0)

    up = client.post(
        "/api/datasets/upload",
        files={
            "file": (
                "multi.xlsx",
                buf.read(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert up.status_code == 200
    body = up.json()
    assert body["sheet_names"] == ["Rounds", "Matches"]
    assert body["selected_sheet"] == "Rounds"
    assert body["detected_grain"] == "round"

    # Switch sheet to Matches
    sw = client.post(f"/api/datasets/{body['dataset_id']}/select-sheet?sheet_name=Matches")
    assert sw.status_code == 200
    assert sw.json()["selected_sheet"] == "Matches"
    assert sw.json()["detected_grain"] == "match"

    # Standardise and test all 4 exports
    client.post(f"/api/datasets/{body['dataset_id']}/process", json={})
    for fmt in ("csv", "xlsx", "mapping", "summary"):
        exp = client.get(f"/api/datasets/{body['dataset_id']}/export/{fmt}")
        assert exp.status_code == 200
        assert len(exp.content) > 20


def test_valorant_stats_insights_and_game_isolation() -> None:
    rows = ["match_id,match_date,map,player,team,role,agent,weapon,kills,deaths,assists,damage_dealt,match_duration,match_result"]
    for i in range(14):
        rows.append(
            f"M{i},2026-11-{(i % 10) + 1:02d},Ascent,Player{i % 3},TeamA,Duelist,Jett,Vandal,{14 + i % 7},{8 + i % 4},4,{2200 + i * 80},35,{'Win' if i % 2 == 0 else 'Loss'}"
        )
    up = _upload_csv("val_test.csv", "\n".join(rows))
    assert up.status_code == 200
    ds_id = up.json()["dataset_id"]
    assert up.json()["detected_game"] == "valorant"

    client.post(f"/api/datasets/{ds_id}/process", json={})

    # Querying under mismatched game_id must fail with 409 Conflict
    bad_q = client.post(f"/api/analytics/{ds_id}/query", json={"game_id": "lol"})
    assert bad_q.status_code == 409

    # Querying under matching game_id succeeds
    q = client.post(f"/api/analytics/{ds_id}/query", json={"game_id": "valorant"})
    assert q.status_code == 200
    payload = q.json()
    assert payload["sections_available"]["maps"] is True
    assert payload["sections_available"]["weapons"] is True
    assert payload["sections_available"]["players"] is True
    assert len(payload["statistical_tests"]) >= 1
    assert len(payload["insights"]) >= 1


def test_multi_row_match_aggregation_and_grouped_outliers() -> None:
    rows = ["match_id,match_date,map,player,agent,kills,deaths,assists,damage_dealt,match_result"]
    # 24 baseline records across 8 matches + 3 extreme outlier rows sharing match ID 542195 (|z| > 2.5)
    for idx in range(24):
        mid = f"54{(idx // 3) + 100}"
        rows.append(f"{mid},2026-11-{(idx // 3) + 1:02d},Ascent,Player{idx % 3},Omen,10,10,4,1800,Win")
    for p_i in range(3):
        rows.append(f"542195,2026-11-20,Bind,Star{p_i},Jett,50,1,2,4500,Win")

    up = _upload_csv("multi_player_matches.csv", "\n".join(rows))
    assert up.status_code == 200
    ds_id = up.json()["dataset_id"]
    client.post(f"/api/datasets/{ds_id}/process", json={})

    q = client.post(f"/api/analytics/{ds_id}/query", json={"game_id": "valorant"})
    assert q.status_code == 200
    pi = q.json()["performance_intelligence"]

    # Match-level trends should aggregate by unique match_id (9 unique matches, not 27 repeated rows)
    assert len(pi["trends"]["labels"]) == 9
    assert pi["trends"]["dates"] is not None and len(pi["trends"]["dates"]) == 9

    # Outlier grouping should group all 3 high-Z rows under 1 distinct match_id (542195)
    cons = pi["consistency"]
    assert cons["unique_outlier_matches"] == 1
    assert len(cons["outlier_groups"]) == 1
    assert cons["outlier_groups"][0]["match_id"] == "542195"
    assert cons["outlier_groups"][0]["count"] == 3
    assert cons["kd_distribution"]["boxplot"][4] >= 10.0
    assert len(cons["scatter_damage_kd"]) == 27
