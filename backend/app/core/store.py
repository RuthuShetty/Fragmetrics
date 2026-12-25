"""Local dataset store with per-user ownership and ETL execution tracking."""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
import hashlib
import pickle
import tempfile
import uuid
import pandas as pd
from fastapi import HTTPException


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
    owner_key: str = "guest:anon"
    owner_email: Optional[str] = None
    is_guest: bool = True
    uploaded_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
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
    standardised: bool = False
    etl_run: Optional[Dict[str, Any]] = None
    transformed_entities: Optional[Dict[str, List[Dict[str, Any]]]] = None
    postgres_persisted: bool = False
    postgres_message: str = "Not saved to PostgreSQL yet."


class DatasetStore:
    """Owner-isolated dataset store backed in memory with optional PostgreSQL persistence."""

    def __init__(self) -> None:
        self._datasets: Dict[str, DatasetRecord] = {}
        self._cache_dir = Path(tempfile.gettempdir()) / "fragmetrics_datasets"

    def _safe_cache_path(self, dataset_id: str) -> Optional[Path]:
        if not dataset_id or "/" in dataset_id or "\\" in dataset_id or ".." in dataset_id:
            return None
        return self._cache_dir / f"{dataset_id}.pkl"

    def persist(self, record: DatasetRecord) -> None:
        path = self._safe_cache_path(record.dataset_id)
        if not path:
            return
        try:
            self._cache_dir.mkdir(parents=True, exist_ok=True)
            with path.open("wb") as fp:
                pickle.dump(record, fp)
        except Exception:
            pass

    def _try_load_cached(self, dataset_id: str) -> Optional[DatasetRecord]:
        path = self._safe_cache_path(dataset_id)
        if not path or not path.exists():
            return None
        try:
            with path.open("rb") as fp:
                loaded = pickle.load(fp)
            if isinstance(loaded, DatasetRecord):
                self._datasets[dataset_id] = loaded
                return loaded
        except Exception:
            return None
        return None

    def create(
        self,
        filename: str,
        file_size_bytes: int,
        raw_bytes: bytes,
        sheet_names: List[str],
        selected_sheet: Optional[str],
        raw_df: pd.DataFrame,
        session_id: Optional[str] = None,
        owner_key: str = "guest:anon",
        owner_email: Optional[str] = None,
        is_guest: bool = True,
        source: str = "user_upload",
    ) -> DatasetRecord:
        dataset_id = str(uuid.uuid4())[:12]
        digest = hashlib.sha256(raw_bytes).hexdigest()[:16]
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
            file_hash=digest,
        )
        self._datasets[dataset_id] = record
        self.persist(record)
        return record

    def get(self, dataset_id: str) -> Optional[DatasetRecord]:
        return self._datasets.get(dataset_id) or self._try_load_cached(dataset_id)

    def get_authorized(self, dataset_id: str, owner_key: str, is_guest: bool) -> DatasetRecord:
        record = self.get(dataset_id)
        if not record:
            raise HTTPException(status_code=404, detail="Dataset session not found.")
        if not record.is_guest and record.owner_key != owner_key:
            raise HTTPException(
                status_code=403,
                detail="Access denied: you do not own this private dataset.",
            )
        if record.is_guest and not is_guest:
            return record
        return record

    def list_for_owner(
        self, owner_key: str, is_guest: bool, *, include_demo: bool = False
    ) -> List[DatasetRecord]:
        records = [
            r
            for r in self._datasets.values()
            if (include_demo or r.source != "demo_data")
        ]
        if is_guest:
            return [r for r in records if r.is_guest and r.owner_key == owner_key]
        return [r for r in records if not r.is_guest and r.owner_key == owner_key]

    def delete(self, dataset_id: str) -> bool:
        path = self._safe_cache_path(dataset_id)
        if path and path.exists():
            try:
                path.unlink()
            except OSError:
                pass
        return self._datasets.pop(dataset_id, None) is not None


dataset_store = DatasetStore()
