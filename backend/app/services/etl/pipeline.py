"""
Real 9-Stage VALORANT Data Engineering Pipeline (ETL) Execution Engine:
UPLOAD -> EXTRACT -> PROFILE -> VALIDATE -> CLEAN -> TRANSFORM -> STANDARDISE -> LOAD -> ANALYSE
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import time
import uuid
import pandas as pd

from app.core.store import DatasetRecord
from app.data.character_registry import resolve_character
from app.db.postgres_repo import postgres_repo
from app.services.ingestion.profiling import detect_game, detect_granularity, profile_dataframe
from app.services.processing.cleaner import apply_standardisation_and_cleaning, validate_dataset


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _stage_entry(
    stage_id: str,
    label: str,
    status: str,
    started_at: str,
    completed_at: Optional[str],
    duration_ms: int,
    detail: str,
    rows_in: int = 0,
    rows_out: int = 0,
) -> Dict[str, Any]:
    return {
        "id": stage_id,
        "label": label,
        "status": status,  # pending | running | completed | failed
        "started_at": started_at,
        "completed_at": completed_at,
        "duration_ms": duration_ms,
        "detail": detail,
        "rows_in": rows_in,
        "rows_out": rows_out,
    }


def _safe_val(val: Any) -> Any:
    if val is None or pd.isna(val):
        return None
    if isinstance(val, pd.Timestamp):
        return val.strftime("%Y-%m-%d")
    if hasattr(val, "item"):
        val = val.item()
    return val


def _extract_entities(df: pd.DataFrame) -> Dict[str, List[Dict[str, Any]]]:
    """Project standardised rows into canonical MATCH, PLAYER, and PERFORMANCE entities."""
    matches_map: Dict[str, Dict[str, Any]] = {}
    players_map: Dict[str, Dict[str, Any]] = {}
    performances: List[Dict[str, Any]] = []

    for idx, row in df.iterrows():
        raw_mid = _safe_val(row.get("match_id")) if "match_id" in df.columns else None
        mid = str(raw_mid) if raw_mid is not None and str(raw_mid).strip() != "" else f"row-{idx + 1}"

        if mid not in matches_map:
            matches_map[mid] = {
                "match_id": mid,
                "match_date": _safe_val(row.get("match_date")) if "match_date" in df.columns else None,
                "map": _safe_val(row.get("map_name")) if "map_name" in df.columns else None,
                "mode": _safe_val(row.get("game_mode")) if "game_mode" in df.columns else None,
                "duration": _safe_val(row.get("match_duration")) if "match_duration" in df.columns else None,
                "result": _safe_val(row.get("match_result")) if "match_result" in df.columns else None,
            }

        pname_raw = _safe_val(row.get("player_name")) if "player_name" in df.columns else None
        pid_raw = _safe_val(row.get("player_id")) if "player_id" in df.columns else None
        pname = str(pname_raw) if pname_raw is not None else (str(pid_raw) if pid_raw is not None else "Personal Player")
        if pname not in players_map:
            players_map[pname] = {
                "player_id": str(pid_raw) if pid_raw is not None else None,
                "player_name": pname,
                "rank": _safe_val(row.get("rank")) if "rank" in df.columns else None,
            }

        raw_agent_val = _safe_val(row.get("agent")) if "agent" in df.columns else None
        reg_agent = resolve_character("valorant", str(raw_agent_val)) if raw_agent_val is not None else None
        performances.append(
            {
                "match_id": mid,
                "player_id": str(pid_raw) if pid_raw is not None else None,
                "player_name": pname,
                "agent": reg_agent["name"] if reg_agent else None,
                "kills": int(row["kills"]) if "kills" in df.columns and pd.notna(row.get("kills")) else None,
                "deaths": int(row["deaths"]) if "deaths" in df.columns and pd.notna(row.get("deaths")) else None,
                "assists": int(row["assists"]) if "assists" in df.columns and pd.notna(row.get("assists")) else None,
                "damage": float(row["damage_dealt"]) if "damage_dealt" in df.columns and pd.notna(row.get("damage_dealt")) else None,
                "headshots": int(row["headshots"]) if "headshots" in df.columns and pd.notna(row.get("headshots")) else None,
                "shots_fired": int(row["shots_fired"]) if "shots_fired" in df.columns and pd.notna(row.get("shots_fired")) else None,
                "shots_hit": int(row["shots_hit"]) if "shots_hit" in df.columns and pd.notna(row.get("shots_hit")) else None,
            }
        )

    return {
        "matches": list(matches_map.values()),
        "players": list(players_map.values()),
        "performances": performances,
    }


def run_initial_extract_profile_stages(record: DatasetRecord) -> Dict[str, Any]:
    """Record genuine UPLOAD -> EXTRACT -> PROFILE -> VALIDATE stage snapshot right on ingestion."""
    run_id = f"etl-{uuid.uuid4().hex[:10]}"
    now = _now_iso()
    rows = len(record.raw_df)
    cols = len(record.raw_df.columns)
    val_status = "failed" if record.validation_errors else "completed"

    stages = [
        _stage_entry("upload", "UPLOAD", "completed", record.uploaded_at, now, 1, f"Ingested {record.filename} ({record.file_size_bytes:,} bytes).", 0, rows),
        _stage_entry("extract", "EXTRACT", "completed", now, now, 1, f"Extracted {rows} rows across {cols} columns (sheet: {record.selected_sheet or 'CSV'}).", rows, rows),
        _stage_entry("profile", "PROFILE", "completed", now, now, 1, f"Profiled {cols} columns, detected {record.duplicate_row_count} duplicates.", rows, rows),
        _stage_entry(
            "validate",
            "VALIDATE",
            val_status,
            now,
            now,
            1,
            f"{len(record.validation_errors)} error(s), {len(record.validation_warnings)} warning(s).",
            rows,
            rows if val_status == "completed" else 0,
        ),
        _stage_entry("clean", "CLEAN", "pending", now, None, 0, "Awaiting mapping confirmation & cleaning execution.", 0, 0),
        _stage_entry("transform", "TRANSFORM", "pending", now, None, 0, "Pending entity transformation (MATCH / PLAYER / PERFORMANCE).", 0, 0),
        _stage_entry("standardise", "STANDARDISE", "pending", now, None, 0, "Pending canonical VALORANT schema output.", 0, 0),
        _stage_entry("load", "LOAD", "pending", now, None, 0, "Pending PostgreSQL persistence check.", 0, 0),
        _stage_entry("analyse", "ANALYSE", "pending", now, None, 0, "Pending analytics & Performance Intelligence engine.", 0, 0),
    ]
    run = {
        "run_id": run_id,
        "dataset_id": record.dataset_id,
        "dataset_name": record.filename,
        "source": record.source,
        "owner_key": record.owner_key,
        "started_at": record.uploaded_at,
        "completed_at": None,
        "duration_ms": 0,
        "rows_processed": rows,
        "rows_rejected": 0,
        "rows_loaded": 0,
        "validation_errors": record.validation_errors,
        "status": "failed" if record.validation_errors else "awaiting_processing",
        "stages": stages,
        "errors": record.validation_errors,
    }
    record.etl_run = run
    return run


def execute_etl_pipeline(
    record: DatasetRecord,
    *,
    drop_duplicates: bool = False,
    coerce_negatives_to_nan: bool = False,
    persist_to_postgres: bool = True,
) -> Dict[str, Any]:
    """Execute full deterministic ETL workflow from validated raw_df through Analyse."""
    t_start = time.perf_counter()
    started_iso = _now_iso()
    run_id = f"etl-{uuid.uuid4().hex[:10]}"
    raw_rows = len(record.raw_df)
    raw_cols = len(record.raw_df.columns)
    stages: List[Dict[str, Any]] = []

    # UPLOAD & EXTRACT & PROFILE snapshots
    stages.append(
        _stage_entry("upload", "UPLOAD", "completed", record.uploaded_at, record.uploaded_at, 1, f"Stored raw dataset {record.filename} ({record.file_size_bytes:,} bytes).", 0, raw_rows)
    )
    t0 = time.perf_counter()
    s0 = _now_iso()
    det_game, _ = detect_game(record.raw_df)
    det_grain, _, _ = detect_granularity(record.raw_df)
    cols_prof, dup_cnt = profile_dataframe(record.raw_df)
    record.columns_profile = cols_prof
    record.duplicate_row_count = dup_cnt
    s1 = _now_iso()
    prof_ms = max(1, int((time.perf_counter() - t0) * 1000))
    stages.append(
        _stage_entry("extract", "EXTRACT", "completed", s0, s1, 1, f"Read {raw_rows} raw rows, {raw_cols} columns (sheet: {record.selected_sheet or 'CSV'}).", raw_rows, raw_rows)
    )
    stages.append(
        _stage_entry("profile", "PROFILE", "completed", s0, s1, prof_ms, f"Identified {det_game.upper()} / {det_grain}; {dup_cnt} duplicate rows flagged.", raw_rows, raw_rows)
    )

    # VALIDATE
    tv0 = time.perf_counter()
    sv0 = _now_iso()
    errors, warnings = validate_dataset(
        record.raw_df,
        record.confirmed_mappings,
        record.confirmed_grain,
        record.headshot_denominator,
        game_id=record.confirmed_game,
        role_overrides=record.role_overrides,
    )
    record.validation_errors = errors
    record.validation_warnings = warnings
    sv1 = _now_iso()
    v_ms = max(1, int((time.perf_counter() - tv0) * 1000))

    if errors:
        record.processing_status = "error"
        stages.append(_stage_entry("validate", "VALIDATE", "failed", sv0, sv1, v_ms, f"Blocked by {len(errors)} validation error(s): {errors[0]['message']}", raw_rows, 0))
        for sid, lbl in [("clean", "CLEAN"), ("transform", "TRANSFORM"), ("standardise", "STANDARDISE"), ("load", "LOAD"), ("analyse", "ANALYSE")]:
            stages.append(_stage_entry(sid, lbl, "failed", sv1, sv1, 0, "Blocked due to validation failure.", 0, 0))
        total_ms = max(1, int((time.perf_counter() - t_start) * 1000))
        run = {
            "run_id": run_id,
            "dataset_id": record.dataset_id,
            "dataset_name": record.filename,
            "owner_key": record.owner_key,
            "started_at": started_iso,
            "completed_at": sv1,
            "duration_ms": total_ms,
            "rows_processed": raw_rows,
            "rows_rejected": raw_rows,
            "rows_loaded": 0,
            "validation_errors": errors,
            "status": "failed",
            "stages": stages,
            "errors": errors,
        }
        record.etl_run = run
        return run

    stages.append(_stage_entry("validate", "VALIDATE", "completed", sv0, sv1, v_ms, f"Passed with 0 blocking errors, {len(warnings)} warning(s).", raw_rows, raw_rows))

    # CLEAN & STANDARDISE
    tc0 = time.perf_counter()
    sc0 = _now_iso()
    clean_df, clean_summary = apply_standardisation_and_cleaning(
        record.raw_df,
        record.confirmed_mappings,
        drop_duplicates=drop_duplicates,
        coerce_negatives_to_nan=coerce_negatives_to_nan,
        game_id=record.confirmed_game,
        role_overrides=record.role_overrides,
    )
    record.clean_df = clean_df
    record.cleaning_summary = clean_summary
    record.cleaning_applied = True
    record.cleaning_options = {
        "drop_duplicates": bool(drop_duplicates),
        "coerce_negatives_to_nan": bool(coerce_negatives_to_nan),
    }
    record.standardised = True
    record.processing_status = "standardised"
    sc1 = _now_iso()
    c_ms = max(1, int((time.perf_counter() - tc0) * 1000))
    retained = int(clean_summary["retained_rows"])
    rejected = int(clean_summary["excluded_rows"])
    stages.append(
        _stage_entry(
            "clean",
            "CLEAN",
            "completed",
            sc0,
            sc1,
            c_ms,
            f"Retained {retained} rows (removed {rejected} duplicate(s), modified {clean_summary['changed_values']} value(s)).",
            raw_rows,
            retained,
        )
    )

    # TRANSFORM into MATCH / PLAYER / PERFORMANCE
    tt0 = time.perf_counter()
    st0 = _now_iso()
    entities = _extract_entities(clean_df)
    record.transformed_entities = entities
    st1 = _now_iso()
    t_ms = max(1, int((time.perf_counter() - tt0) * 1000))
    stages.append(
        _stage_entry(
            "transform",
            "TRANSFORM",
            "completed",
            st0,
            st1,
            t_ms,
            f"Projected {len(entities['matches'])} MATCH, {len(entities['players'])} PLAYER, {len(entities['performances'])} PERFORMANCE rows.",
            retained,
            len(entities["performances"]),
        )
    )
    stages.append(
        _stage_entry(
            "standardise",
            "STANDARDISE",
            "completed",
            st0,
            st1,
            1,
            f"Confirmed VALORANT schema ({record.confirmed_grain} grain, {len([v for v in record.confirmed_mappings.values() if v])} canonical fields).",
            retained,
            retained,
        )
    )

    # LOAD into PostgreSQL (strictly skipped for demo_data, honest if DATABASE_URL unconfigured)
    tl0 = time.perf_counter()
    sl0 = _now_iso()
    if record.source == "demo_data":
        pg_res = {
            "persisted": False,
            "reason": "demo_isolated",
            "message": "Demo Mode isolated: synthetic dataset bypassed user PostgreSQL storage cleanly.",
        }
    elif persist_to_postgres:
        pg_res = postgres_repo.save_etl_bundle(
            dataset_id=record.dataset_id,
            owner_key=record.owner_key,
            owner_email=record.owner_email,
            is_guest=record.is_guest,
            filename=record.filename,
            file_size_bytes=record.file_size_bytes,
            file_hash=record.file_hash,
            selected_sheet=record.selected_sheet,
            confirmed_game=record.confirmed_game,
            confirmed_grain=record.confirmed_grain,
            row_count=retained,
            column_count=raw_cols,
            processing_status="standardised",
            etl_run={
                "run_id": run_id,
                "started_at": started_iso,
                "completed_at": _now_iso(),
                "duration_ms": int((time.perf_counter() - t_start) * 1000),
                "rows_processed": raw_rows,
                "rows_rejected": rejected,
                "rows_loaded": retained,
                "status": "completed",
                "stages": stages,
                "errors": [],
            },
            entities=entities,
        )
    else:
        pg_res = {"persisted": False, "reason": "skipped", "message": "PostgreSQL save disabled for this run."}
    sl1 = _now_iso()
    l_ms = max(1, int((time.perf_counter() - tl0) * 1000))
    record.postgres_persisted = bool(pg_res.get("persisted"))
    record.postgres_message = str(pg_res.get("message", ""))

    load_status = "completed" if pg_res.get("persisted") else ("failed" if pg_res.get("reason") in {"error", "migration_failed"} else "completed")
    stages.append(
        _stage_entry(
            "load",
            "LOAD",
            load_status,
            sl0,
            sl1,
            l_ms,
            record.postgres_message,
            retained,
            retained if pg_res.get("persisted") else 0,
        )
    )

    # ANALYSE
    ta0 = time.perf_counter()
    sa0 = _now_iso()
    from app.services.analytics.engine import build_analytics_payload

    payload = build_analytics_payload(record)
    sa1 = _now_iso()
    a_ms = max(1, int((time.perf_counter() - ta0) * 1000))
    stages.append(
        _stage_entry(
            "analyse",
            "ANALYSE",
            "completed",
            sa0,
            sa1,
            a_ms,
            f"Computed {len([m for m in payload['metrics'] if m['state'] == 'available'])} metrics & {len(payload['insights'])} observational insights.",
            retained,
            retained,
        )
    )

    completed_iso = _now_iso()
    total_ms = max(1, int((time.perf_counter() - t_start) * 1000))
    run = {
        "run_id": run_id,
        "dataset_id": record.dataset_id,
        "dataset_name": record.filename,
        "source": record.source,
        "owner_key": record.owner_key,
        "started_at": started_iso,
        "completed_at": completed_iso,
        "duration_ms": total_ms,
        "rows_processed": raw_rows,
        "rows_rejected": rejected,
        "rows_loaded": retained if pg_res.get("persisted") else 0,
        "postgres_persisted": record.postgres_persisted,
        "postgres_message": record.postgres_message,
        "validation_errors": [],
        "status": "completed",
        "stages": stages,
        "errors": [],
    }
    record.etl_run = run
    return run
