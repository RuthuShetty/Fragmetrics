"""Owner-isolated dataset store backed by in-memory cache and PostgreSQL snapshots."""

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
import hashlib
import uuid
import pandas as pd
from fastapi import HTTPException

from app.db.postgres_repo import postgres_repo

GUEST_DATASET_TTL_SECONDS = 86400  # 24 hours


@dataclass
class DatasetRecord:
    dataset_id: str
    filename: str
    file_size_bytes: int
    raw_bytes: bytes
    sheet_names: List[str]
    selected_sheet: Optional[str]
    raw_df: pd.DataFrame
    clean_df: Optional[pd.DataFrame] = None
    source: str = "user_upload"
    session_id: str = field(default_factory=lambda: str(uuid.uuid4())[:12])
    owner_key: str = ""
    owner_email: Optional[str] = None
    is_guest: bool = True
    uploaded_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    expires_at: Optional[datetime] = None
    file_hash: str = ""
    schema_version: str = "2.0"
    processing_status: str = "uploaded"  # uploaded | validated | standardised | error
    detected_game: str = "valorant"
    game_confidence: float = 0.0
    confirmed_game: str = "valorant"
    detected_grain: str = "player_match"
    grain_confidence: float = 0.0
    grain_warnings: List[str] = field(default_factory=list)
    confirmed_grain: str = "player_match"
    columns_profile: List[Dict[str, Any]] = field(default_factory=list)
    duplicate_row_count: int = 0
    mapping_suggestions: List[Dict[str, Any]] = field(default_factory=list)
    confirmed_mappings: Dict[str, Optional[str]] = field(default_factory=dict)
    role_overrides: Dict[str, Optional[str]] = field(default_factory=dict)
    unrecognised_roles: List[str] = field(default_factory=list)
    headshot_denominator: Optional[str] = None
    duration_unit: str = "minutes"
    validation_errors: List[Dict[str, Any]] = field(default_factory=list)
    validation_warnings: List[Dict[str, Any]] = field(default_factory=list)
    cleaning_applied: bool = False
    cleaning_summary: Optional[Dict[str, Any]] = None
    cleaning_options: Dict[str, bool] = field(
        default_factory=lambda: {"drop_duplicates": False, "coerce_negatives_to_nan": False}
    )
    standardised: bool = False
    etl_run: Optional[Dict[str, Any]] = None
    transformed_entities: Optional[Dict[str, List[Dict[str, Any]]]] = None
    postgres_persisted: bool = False
    postgres_message: str = "Not saved to PostgreSQL yet."


class DatasetStore:
    """Owner-isolated dataset store backed in memory + PostgreSQL snapshot persistence."""

    def __init__(self) -> None:
        self._datasets: Dict[str, DatasetRecord] = {}

    def _is_expired(self, record: DatasetRecord) -> bool:
        if record.expires_at is None:
            return False
        exp = record.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        return exp <= datetime.now(timezone.utc)

    def _snapshot_state(self, record: DatasetRecord) -> Dict[str, Any]:
        return {
            "session_id": record.session_id,
            "uploaded_at": record.uploaded_at,
            "schema_version": record.schema_version,
            "game_confidence": record.game_confidence,
            "detected_grain": record.detected_grain,
            "grain_confidence": record.grain_confidence,
            "grain_warnings": record.grain_warnings,
            "columns_profile": record.columns_profile,
            "duplicate_row_count": record.duplicate_row_count,
            "mapping_suggestions": record.mapping_suggestions,
            "confirmed_mappings": record.confirmed_mappings,
            "role_overrides": record.role_overrides,
            "unrecognised_roles": record.unrecognised_roles,
            "headshot_denominator": record.headshot_denominator,
            "duration_unit": record.duration_unit,
            "validation_errors": record.validation_errors,
            "validation_warnings": record.validation_warnings,
            "cleaning_applied": record.cleaning_applied,
            "cleaning_summary": record.cleaning_summary,
            "cleaning_options": record.cleaning_options,
            "standardised": record.standardised,
            "etl_run": record.etl_run,
            "postgres_persisted": record.postgres_persisted,
            "postgres_message": record.postgres_message,
        }

    def persist(self, record: DatasetRecord) -> None:
        if not record.owner_key or not record.raw_bytes:
            return
        postgres_repo.save_dataset_snapshot(
            dataset_id=record.dataset_id,
            owner_key=record.owner_key,
            owner_email=record.owner_email,
            is_guest=record.is_guest,
            source=record.source,
            filename=record.filename,
            file_size_bytes=record.file_size_bytes,
            file_hash=record.file_hash,
            selected_sheet=record.selected_sheet,
            detected_game=record.detected_game,
            confirmed_game=record.confirmed_game,
            confirmed_grain=record.confirmed_grain,
            row_count=len(record.raw_df),
            column_count=len(record.raw_df.columns),
            processing_status=record.processing_status,
            raw_bytes=record.raw_bytes,
            sheet_names=record.sheet_names,
            state=self._snapshot_state(record),
            expires_at=record.expires_at,
        )

    def _rebuild_from_snapshot(self, snap: Dict[str, Any]) -> DatasetRecord:
        from app.services.etl.pipeline import _extract_entities
        from app.services.ingestion.file_reader import read_uploaded_dataset
        from app.services.processing.cleaner import apply_standardisation_and_cleaning

        state = snap.get("state") or {}
        raw_df, sheets, chosen_sheet = read_uploaded_dataset(
            filename=snap["filename"],
            raw_bytes=snap["raw_bytes"],
            sheet_name=snap.get("selected_sheet"),
        )
        cleaning_opts = state.get("cleaning_options") or {}
        drop_dups = bool(cleaning_opts.get("drop_duplicates", False))
        coerce_neg = bool(cleaning_opts.get("coerce_negatives_to_nan", False))

        record = DatasetRecord(
            dataset_id=snap["dataset_id"],
            filename=snap["filename"],
            file_size_bytes=int(snap["file_size_bytes"]),
            raw_bytes=snap["raw_bytes"],
            sheet_names=snap.get("sheet_names") or sheets,
            selected_sheet=snap.get("selected_sheet") or chosen_sheet,
            raw_df=raw_df,
            source=snap.get("source") or "user_upload",
            session_id=state.get("session_id") or str(uuid.uuid4())[:12],
            owner_key=snap["owner_key"],
            owner_email=snap.get("owner_email"),
            is_guest=bool(snap.get("is_guest", False)),
            uploaded_at=state.get("uploaded_at") or datetime.now(timezone.utc).isoformat(),
            expires_at=snap.get("expires_at"),
            file_hash=snap.get("file_hash") or "",
            schema_version=state.get("schema_version") or "2.0",
            processing_status=snap.get("processing_status") or "uploaded",
            detected_game=snap.get("detected_game") or "valorant",
            game_confidence=float(state.get("game_confidence", 0.0)),
            confirmed_game=snap.get("confirmed_game") or "valorant",
            detected_grain=state.get("detected_grain") or "player_match",
            grain_confidence=float(state.get("grain_confidence", 0.0)),
            grain_warnings=list(state.get("grain_warnings") or []),
            confirmed_grain=snap.get("confirmed_grain") or "player_match",
            columns_profile=list(state.get("columns_profile") or []),
            duplicate_row_count=int(state.get("duplicate_row_count", 0)),
            mapping_suggestions=list(state.get("mapping_suggestions") or []),
            confirmed_mappings=dict(state.get("confirmed_mappings") or {}),
            role_overrides=dict(state.get("role_overrides") or {}),
            unrecognised_roles=list(state.get("unrecognised_roles") or []),
            headshot_denominator=state.get("headshot_denominator"),
            duration_unit=state.get("duration_unit") or "minutes",
            validation_errors=list(state.get("validation_errors") or []),
            validation_warnings=list(state.get("validation_warnings") or []),
            cleaning_applied=bool(state.get("cleaning_applied", False)),
            cleaning_summary=state.get("cleaning_summary"),
            cleaning_options={"drop_duplicates": drop_dups, "coerce_negatives_to_nan": coerce_neg},
            standardised=bool(state.get("standardised", False)),
            etl_run=state.get("etl_run"),
            postgres_persisted=bool(state.get("postgres_persisted", False)),
            postgres_message=str(state.get("postgres_message") or ""),
        )

        if record.cleaning_applied or record.standardised:
            clean_df, clean_summary = apply_standardisation_and_cleaning(
                record.raw_df,
                record.confirmed_mappings,
                drop_duplicates=drop_dups,
                coerce_negatives_to_nan=coerce_neg,
                game_id=record.confirmed_game,
                role_overrides=record.role_overrides,
            )
            record.clean_df = clean_df
            record.cleaning_summary = record.cleaning_summary or clean_summary
            record.transformed_entities = _extract_entities(clean_df)

        self._datasets[record.dataset_id] = record
        return record

    def create(
        self,
        filename: str,
        file_size_bytes: int,
        raw_bytes: bytes,
        sheet_names: List[str],
        selected_sheet: Optional[str],
        raw_df: pd.DataFrame,
        session_id: Optional[str] = None,
        owner_key: str = "",
        owner_email: Optional[str] = None,
        is_guest: bool = True,
        source: str = "user_upload",
    ) -> DatasetRecord:
        dataset_id = str(uuid.uuid4())[:12]
        digest = hashlib.sha256(raw_bytes).hexdigest()[:16]
        expires_at = (
            datetime.now(timezone.utc) + timedelta(seconds=GUEST_DATASET_TTL_SECONDS)
            if is_guest
            else None
        )
        record = DatasetRecord(
            dataset_id=dataset_id,
            filename=filename,
            file_size_bytes=file_size_bytes,
            raw_bytes=raw_bytes,
            sheet_names=sheet_names,
            selected_sheet=selected_sheet,
            raw_df=raw_df,
            source=source,
            session_id=session_id or str(uuid.uuid4())[:12],
            owner_key=owner_key,
            owner_email=owner_email,
            is_guest=is_guest,
            expires_at=expires_at,
            file_hash=digest,
        )
        self._datasets[dataset_id] = record
        self.persist(record)
        return record

    def get(self, dataset_id: str) -> Optional[DatasetRecord]:
        rec = self._datasets.get(dataset_id)
        if rec and self._is_expired(rec):
            self._datasets.pop(dataset_id, None)
            return None
        return rec

    def get_authorized(self, dataset_id: str, owner_key: str, is_guest: bool) -> DatasetRecord:
        if not owner_key:
            raise HTTPException(status_code=404, detail="Dataset session not found.")
        record = self.get(dataset_id)
        if record is None:
            snap = postgres_repo.load_dataset_snapshot(dataset_id, owner_key, is_guest)
            if snap is not None:
                record = self._rebuild_from_snapshot(snap)
        if not record or record.owner_key != owner_key or bool(record.is_guest) != bool(is_guest):
            raise HTTPException(status_code=404, detail="Dataset session not found.")
        if self._is_expired(record):
            self._datasets.pop(dataset_id, None)
            raise HTTPException(status_code=404, detail="Dataset session not found.")
        return record

    def list_for_owner(
        self, owner_key: str, is_guest: bool, *, include_demo: bool = False
    ) -> List[DatasetRecord]:
        expired_ids = [did for did, r in self._datasets.items() if self._is_expired(r)]
        for did in expired_ids:
            self._datasets.pop(did, None)
        records = [
            r
            for r in self._datasets.values()
            if (include_demo or r.source != "demo_data")
        ]
        if is_guest:
            return [r for r in records if r.is_guest and r.owner_key == owner_key]
        return [r for r in records if not r.is_guest and r.owner_key == owner_key]

    def delete(self, dataset_id: str) -> bool:
        return self._datasets.pop(dataset_id, None) is not None


dataset_store = DatasetStore()
