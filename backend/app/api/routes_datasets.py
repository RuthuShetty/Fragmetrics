"""Dataset upload, ownership, ETL execution, cleaning preview, PostgreSQL persistence, and export routes."""

from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from app.api.routes_auth import has_refresh_session_cookie, resolve_request_session

from app.config import get_settings
from app.core.auth_store import auth_store
from app.core.canonical_schema import CANONICAL_FIELDS
from app.core.game_profiles import SUPPORTED_GAME_IDS
from app.core.roles import detect_unrecognised_roles, get_roles_for_game
from app.core.store import DatasetRecord, dataset_store
from app.db.postgres_repo import postgres_repo
from app.services.analytics.engine import build_analytics_payload
from app.services.demo.demo_generator import DEMO_FILENAME, build_demo_valorant_csv
from app.services.etl.pipeline import execute_etl_pipeline, run_initial_extract_profile_stages
from app.services.exports.exporter import (
    export_analytical_summary,
    export_excel_report,
    export_mapping_config,
    export_pdf_report,
    export_pipeline_json,
    export_quality_json,
    export_standardised_csv,
)
from app.services.ingestion.file_reader import FileIngestionError, read_uploaded_dataset
from app.services.ingestion.profiling import (
    detect_game,
    detect_granularity,
    profile_dataframe,
)
from app.services.mapping.auto_mapper import suggest_column_mappings
from app.services.processing.cleaner import (
    build_cleaning_preview,
    validate_dataset,
)

router = APIRouter(prefix="/api/datasets", tags=["datasets"])

TEMPLATE_HEADERS = {
    "valorant": "match_id,match_date,game_mode,map,player,team,role,agent,weapon,kills,deaths,assists,damage_dealt,headshots,shots_fired,shots_hit,acs,match_duration,match_result\n",
}


def _serialize_record(record: DatasetRecord) -> Dict[str, Any]:
    preview = record.raw_df.head(500).copy()
    for col in preview.columns:
        if preview[col].dtype.kind == "M":
            preview[col] = preview[col].astype(str)
    preview_rows = preview.where(preview.notna(), None).to_dict(orient="records")

    return {
        "dataset_id": record.dataset_id,
        "game_id": record.confirmed_game,
        "source": record.source,
        "is_demo": record.source == "demo_data",
        "session_id": record.session_id,
        "owner_email": record.owner_email,
        "is_guest": record.is_guest,
        "uploaded_at": record.uploaded_at,
        "file_hash": record.file_hash,
        "schema_version": record.schema_version,
        "processing_status": record.processing_status,
        "filename": record.filename,
        "file_size_bytes": record.file_size_bytes,
        "sheet_names": record.sheet_names,
        "selected_sheet": record.selected_sheet,
        "row_count": len(record.raw_df),
        "column_count": len(record.raw_df.columns),
        "duplicate_row_count": record.duplicate_row_count,
        "detected_game": record.detected_game,
        "game_confidence": record.game_confidence,
        "confirmed_game": record.confirmed_game,
        "detected_grain": record.detected_grain,
        "grain_confidence": record.grain_confidence,
        "grain_warnings": record.grain_warnings,
        "confirmed_grain": record.confirmed_grain,
        "preview_rows": preview_rows,
        "columns": record.columns_profile,
        "mapping_suggestions": record.mapping_suggestions,
        "confirmed_mappings": record.confirmed_mappings,
        "role_overrides": record.role_overrides,
        "unrecognised_roles": record.unrecognised_roles,
        "allowed_roles": get_roles_for_game(record.confirmed_game),
        "headshot_denominator": record.headshot_denominator,
        "duration_unit": record.duration_unit,
        "validation_errors": record.validation_errors,
        "validation_warnings": record.validation_warnings,
        "cleaning_applied": record.cleaning_applied,
        "cleaning_summary": record.cleaning_summary,
        "standardised": record.standardised,
        "etl_run": record.etl_run,
        "transformed_entity_counts": {
            k: len(v) for k, v in (record.transformed_entities or {}).items()
        },
        "transformed_preview": {
            "matches": (record.transformed_entities or {}).get("matches", [])[:2500],
            "players": (record.transformed_entities or {}).get("players", [])[:2500],
            "performances": (record.transformed_entities or {}).get("performances", [])[:2500],
        },
        "postgres_persisted": record.postgres_persisted,
        "postgres_message": record.postgres_message,
    }


def _populate_profile_and_suggestions(
    record: DatasetRecord,
    forced_game_id: Optional[str] = None,
) -> None:
    cols_profile, dup_count = profile_dataframe(record.raw_df)
    det_game, game_conf = detect_game(record.raw_df)
    det_grain, grain_conf, grain_warns = detect_granularity(record.raw_df)
    suggestions, default_map = suggest_column_mappings(record.raw_df, cols_profile)

    chosen_game = forced_game_id if forced_game_id in SUPPORTED_GAME_IDS else det_game

    record.columns_profile = cols_profile
    record.duplicate_row_count = dup_count
    record.detected_game = det_game
    record.game_confidence = game_conf
    record.confirmed_game = chosen_game
    record.detected_grain = det_grain
    record.grain_confidence = grain_conf
    record.grain_warnings = grain_warns
    record.confirmed_grain = det_grain
    record.mapping_suggestions = suggestions
    record.confirmed_mappings = default_map
    record.unrecognised_roles = detect_unrecognised_roles(
        record.raw_df, default_map, chosen_game, record.role_overrides
    )
    record.validation_errors, record.validation_warnings = validate_dataset(
        record.raw_df,
        default_map,
        det_grain,
        record.headshot_denominator,
        game_id=chosen_game,
        role_overrides=record.role_overrides,
    )
    record.processing_status = "error" if record.validation_errors else "validated"
    run_initial_extract_profile_stages(record)


@router.get("/canonical-fields")
def get_canonical_fields(
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    return {"fields": [f.model_dump() for f in CANONICAL_FIELDS]}


@router.get("/postgres/status")
def get_postgres_status(
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    return postgres_repo.status()


@router.post("/postgres/migrate")
def run_postgres_migrations() -> dict:
    res = postgres_repo.run_migrations()
    if not res.get("applied"):
        raise HTTPException(
            status_code=503,
            detail=res.get("reason") or res.get("error") or "PostgreSQL migration unavailable.",
        )
    return res


@router.get("/my")
def list_my_datasets(
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    owner_key, owner_email, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    in_memory = [
        {
            "dataset_id": r.dataset_id,
            "filename": r.filename,
            "row_count": len(r.raw_df),
            "column_count": len(r.raw_df.columns),
            "confirmed_grain": r.confirmed_grain,
            "processing_status": r.processing_status,
            "uploaded_at": r.uploaded_at,
            "is_guest": r.is_guest,
            "postgres_persisted": r.postgres_persisted,
            "storage": "postgresql" if r.postgres_persisted else ("temporary_guest" if r.is_guest else "session_memory"),
        }
        for r in dataset_store.list_for_owner(owner_key, is_guest)
    ]
    pg_rows = postgres_repo.list_user_datasets(owner_key, is_guest=is_guest)
    merged: List[Dict[str, Any]] = list(in_memory)
    seen_ids = {d["dataset_id"] for d in merged}
    for row in pg_rows:
        if row["dataset_id"] not in seen_ids:
            merged.append(row)
            seen_ids.add(row["dataset_id"])
    pg_status = postgres_repo.status()
    return {
        "owner_email": owner_email,
        "is_guest": is_guest,
        "datasets": merged,
        "postgres_datasets": [] if is_guest else pg_rows,
        "postgres": pg_status,
    }


@router.get("/template/{game_id}")
def download_blank_template(
    game_id: str,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> Response:
    """Return an empty header-only CSV schema template for VALORANT."""
    auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    gid = game_id.lower().strip()
    if gid not in TEMPLATE_HEADERS:
        raise HTTPException(status_code=404, detail=f"Unsupported game template: {game_id}")
    return Response(
        content=TEMPLATE_HEADERS[gid].encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="fragmetrics_{gid}_template.csv"'},
    )


@router.post("/demo")
def create_demo_dataset(
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    """Generate and process synthetic VALORANT demo data through the full ETL pipeline.

    Isolated from user-uploaded datasets and never written to user PostgreSQL tables.
    """
    owner_key, owner_email, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    raw_bytes = build_demo_valorant_csv()
    df, sheets, chosen_sheet = read_uploaded_dataset(filename=DEMO_FILENAME, raw_bytes=raw_bytes)

    record = dataset_store.create(
        filename=DEMO_FILENAME,
        file_size_bytes=len(raw_bytes),
        raw_bytes=raw_bytes,
        sheet_names=sheets,
        selected_sheet=chosen_sheet,
        raw_df=df,
        owner_key=owner_key,
        owner_email=owner_email,
        is_guest=is_guest,
        source="demo_data",
    )
    _populate_profile_and_suggestions(record, forced_game_id="valorant")
    record.headshot_denominator = "shots_hit"
    record.duration_unit = "minutes"

    run = execute_etl_pipeline(
        record,
        drop_duplicates=False,
        coerce_negatives_to_nan=True,
        persist_to_postgres=False,
    )
    if run["status"] == "failed":
        raise HTTPException(status_code=500, detail="Demo ETL pipeline failed validation.")
    dataset_store.persist(record)
    return _serialize_record(record)


async def _read_upload_limited(
    file: UploadFile, max_bytes: int, max_mb: int, request: Request
) -> bytes:
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            # Allow modest multipart boundary/header framing overhead (64 KB)
            if int(content_length) > max_bytes + 65_536:
                raise HTTPException(
                    status_code=413,
                    detail=f"File exceeds maximum allowed size of {max_mb} MB.",
                )
        except ValueError:
            pass

    if getattr(file, "size", None) is not None and int(file.size) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds maximum allowed size of {max_mb} MB.",
        )

    chunks: list[bytes] = []
    total = 0
    chunk_size = 65_536
    while True:
        chunk = await file.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"File exceeds maximum allowed size of {max_mb} MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/upload")
async def upload_dataset(
    request: Request,
    file: UploadFile = File(...),
    sheet_name: Optional[str] = Query(default=None),
    game_id: Optional[str] = Query(default=None),
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    if game_id and game_id.lower().strip() not in SUPPORTED_GAME_IDS:
        raise HTTPException(status_code=400, detail=f"Unsupported game_id: {game_id}")

    owner_key, owner_email, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    settings = get_settings()
    filename = file.filename or "uploaded_dataset.csv"
    raw_bytes = await _read_upload_limited(
        file, settings.max_upload_bytes, settings.max_upload_mb, request
    )

    def _parse_and_store() -> dict:
        try:
            df, sheets, chosen_sheet = read_uploaded_dataset(
                filename=filename, raw_bytes=raw_bytes, sheet_name=sheet_name
            )
        except FileIngestionError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        record = dataset_store.create(
            filename=filename,
            file_size_bytes=len(raw_bytes),
            raw_bytes=raw_bytes,
            sheet_names=sheets,
            selected_sheet=chosen_sheet,
            raw_df=df,
            owner_key=owner_key,
            owner_email=owner_email,
            is_guest=is_guest,
        )
        _populate_profile_and_suggestions(
            record, forced_game_id=game_id.lower().strip() if game_id else None
        )
        dataset_store.persist(record)
        return _serialize_record(record)

    return await run_in_threadpool(_parse_and_store)


@router.get("/{dataset_id}")
def get_dataset_state(
    dataset_id: str,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    owner_key, _, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    record = dataset_store.get_authorized(dataset_id, owner_key, is_guest)
    return _serialize_record(record)


@router.post("/{dataset_id}/select-sheet")
def select_excel_sheet(
    dataset_id: str,
    sheet_name: str = Query(...),
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    owner_key, _, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    record = dataset_store.get_authorized(dataset_id, owner_key, is_guest)
    if not record.sheet_names:
        raise HTTPException(status_code=400, detail="Active dataset is not a multi-sheet workbook.")

    try:
        df, sheets, chosen = read_uploaded_dataset(
            record.filename, record.raw_bytes, sheet_name=sheet_name
        )
    except FileIngestionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    prev_game = record.confirmed_game
    record.raw_df = df
    record.sheet_names = sheets
    record.selected_sheet = chosen
    record.clean_df = None
    record.cleaning_applied = False
    record.cleaning_summary = None
    record.standardised = False
    record.transformed_entities = None
    _populate_profile_and_suggestions(record, forced_game_id=prev_game)
    dataset_store.persist(record)
    return _serialize_record(record)


class MappingUpdateRequest(BaseModel):
    confirmed_game: str
    confirmed_grain: str
    confirmed_mappings: Dict[str, Optional[str]]
    role_overrides: Optional[Dict[str, Optional[str]]] = None
    headshot_denominator: Optional[str] = None
    duration_unit: str = "minutes"


@router.put("/{dataset_id}/mapping")
def update_mapping_and_validate(
    dataset_id: str,
    body: MappingUpdateRequest,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    owner_key, _, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    record = dataset_store.get_authorized(dataset_id, owner_key, is_guest)

    gid = body.confirmed_game.lower().strip()
    if gid not in SUPPORTED_GAME_IDS:
        raise HTTPException(status_code=400, detail=f"Unsupported game: {body.confirmed_game}")

    record.confirmed_game = gid
    record.confirmed_grain = body.confirmed_grain
    record.confirmed_mappings = body.confirmed_mappings
    if body.role_overrides is not None:
        record.role_overrides = body.role_overrides
    record.headshot_denominator = body.headshot_denominator
    record.duration_unit = body.duration_unit

    record.unrecognised_roles = detect_unrecognised_roles(
        record.raw_df,
        record.confirmed_mappings,
        record.confirmed_game,
        record.role_overrides,
    )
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
    record.processing_status = "error" if errors else "validated"
    run_initial_extract_profile_stages(record)
    dataset_store.persist(record)
    return _serialize_record(record)


class ProcessDatasetRequest(BaseModel):
    drop_duplicates: bool = False
    coerce_negatives_to_nan: bool = False
    persist_to_postgres: bool = True


@router.post("/{dataset_id}/cleaning-preview")
def preview_cleaning(
    dataset_id: str,
    body: ProcessDatasetRequest,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    owner_key, _, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    record = dataset_store.get_authorized(dataset_id, owner_key, is_guest)
    return build_cleaning_preview(
        record.raw_df,
        record.confirmed_mappings,
        drop_duplicates=body.drop_duplicates,
        coerce_negatives_to_nan=body.coerce_negatives_to_nan,
        game_id=record.confirmed_game,
        role_overrides=record.role_overrides,
    )


@router.post("/{dataset_id}/process")
def process_and_standardise(
    dataset_id: str,
    body: ProcessDatasetRequest,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    owner_key, _, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    record = dataset_store.get_authorized(dataset_id, owner_key, is_guest)

    run = execute_etl_pipeline(
        record,
        drop_duplicates=body.drop_duplicates,
        coerce_negatives_to_nan=body.coerce_negatives_to_nan,
        persist_to_postgres=body.persist_to_postgres,
    )
    if run["status"] == "failed":
        errs = run.get("validation_errors", [])
        msg = errs[0]["message"] if errs else "Validation blocked ETL execution."
        raise HTTPException(
            status_code=400,
            detail=f"Cannot process dataset due to {len(errs)} blocking error(s): {msg}",
        )
    dataset_store.persist(record)
    return _serialize_record(record)


@router.get("/{dataset_id}/export/{fmt}")
def export_dataset(
    dataset_id: str,
    fmt: str,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> Response:
    owner_key, _, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    record = dataset_store.get_authorized(dataset_id, owner_key, is_guest)

    if fmt == "csv":
        data, fname = export_standardised_csv(record)
        media = "text/csv; charset=utf-8"
    elif fmt == "xlsx":
        data, fname = export_excel_report(record)
        media = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    elif fmt == "pdf":
        data, fname = export_pdf_report(record)
        media = "application/pdf"
    elif fmt == "mapping":
        data, fname = export_mapping_config(record)
        media = "application/json"
    elif fmt == "quality_json":
        data, fname = export_quality_json(record)
        media = "application/json"
    elif fmt == "pipeline_json":
        data, fname = export_pipeline_json(record)
        media = "application/json"
    elif fmt == "summary":
        data, fname = export_analytical_summary(record)
        media = "text/markdown; charset=utf-8"
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported export format: {fmt}")

    return Response(
        content=data,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.delete("/{dataset_id}")
def delete_dataset(
    dataset_id: str,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    owner_key, _, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    record = dataset_store.get(dataset_id)
    if record is not None:
        if not owner_key or record.owner_key != owner_key or bool(record.is_guest) != bool(is_guest):
            raise HTTPException(status_code=404, detail="Dataset session not found.")

    pg_res = postgres_repo.delete_dataset(dataset_id, owner_key)
    if pg_res.get("error"):
        raise HTTPException(
            status_code=503,
            detail="Unable to delete dataset from persistent database.",
        )

    mem_deleted = dataset_store.delete(dataset_id) if record is not None else False
    pg_deleted = bool(pg_res.get("deleted"))
    if not mem_deleted and not pg_deleted:
        raise HTTPException(status_code=404, detail="Dataset session not found.")
    return {"deleted": True, "dataset_id": dataset_id}
