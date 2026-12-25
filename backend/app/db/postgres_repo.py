"""
PostgreSQL Persistent Repository & Migration Runner for VALORANT Datasets & ETL Runs.

Uses environment variables (`DATABASE_URL`). If unconfigured, explicitly reports
unconfigured status without pretending persistence succeeded.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional
import json
import logging
import urllib.parse

from app.config import Settings, get_settings

logger = logging.getLogger("fragmetrics.postgres")
MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"
MIGRATION_FILE = MIGRATIONS_DIR / "001_init_valorant_etl.sql"

REQUIRED_POSTGRES_TABLES = (
    "fm_schema_migrations",
    "fm_datasets",
    "fm_etl_runs",
    "fm_players",
    "fm_matches",
    "fm_performances",
    "fm_user_preferences",
    "fm_users",
    "fm_verification_codes",
    "fm_sessions",
    "fm_recovery_codes",
    "fm_two_factor_challenges",
    "fm_rate_limits",
)


def normalise_postgres_url(raw_url: str) -> str:
    """Normalize PostgreSQL/Neon DSN for psycopg 3 + SSL on remote hosts."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    if not url:
        return ""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    if host and host not in {"localhost", "127.0.0.1", "::1"}:
        params = dict(urllib.parse.parse_qsl(parsed.query, keep_blank_values=True))
        if "sslmode" not in params:
            params["sslmode"] = "require"
            url = urllib.parse.urlunparse(
                parsed._replace(query=urllib.parse.urlencode(params))
            )
    return url


def split_sql_statements(sql_script: str) -> List[str]:
    statements: List[str] = []
    for chunk in sql_script.split(";"):
        lines = [ln for ln in chunk.splitlines() if not ln.strip().startswith("--")]
        stmt = "\n".join(lines).strip()
        if stmt:
            statements.append(stmt)
    return statements


class PostgresRepository:
    def _get_conn(self, settings: Settings):
        import psycopg

        dsn = normalise_postgres_url(settings.database_url)
        # Disable client prepared statements (prepare_threshold=None) for Neon PgBouncer transaction pooling
        return psycopg.connect(dsn, connect_timeout=10, prepare_threshold=None)

    def status(self, settings: Optional[Settings] = None) -> Dict[str, Any]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return {
                "configured": False,
                "connected": False,
                "schema_applied": False,
                "applied_migrations": [],
                "message": (
                    "PostgreSQL is not configured (`DATABASE_URL` is missing). "
                    "Datasets are processed locally in session memory and can be exported as CSV, XLSX, or PDF."
                ),
            }
        try:
            with self._get_conn(cfg) as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1")
                    cur.execute(
                        """
                        SELECT table_name FROM information_schema.tables
                        WHERE table_schema = ANY (current_schemas(false))
                          AND table_name = ANY (%s)
                        """,
                        (list(REQUIRED_POSTGRES_TABLES),),
                    )
                    existing_tables = {str(r[0]) for r in cur.fetchall()}
                    has_all_tables = all(t in existing_tables for t in REQUIRED_POSTGRES_TABLES)
                    applied_migrations: List[str] = []
                    if "fm_schema_migrations" in existing_tables:
                        cur.execute("SELECT version FROM fm_schema_migrations ORDER BY version ASC")
                        applied_migrations = [str(r[0]) for r in cur.fetchall()]
            return {
                "configured": True,
                "connected": True,
                "schema_applied": has_all_tables,
                "applied_migrations": applied_migrations,
                "missing_tables": [t for t in REQUIRED_POSTGRES_TABLES if t not in existing_tables],
                "message": (
                    "PostgreSQL connected cleanly with full schema applied."
                    if has_all_tables
                    else "PostgreSQL connected cleanly; database migrations pending."
                ),
            }
        except Exception as exc:
            logger.exception("PostgreSQL status check failed")
            return {
                "configured": True,
                "connected": False,
                "schema_applied": False,
                "applied_migrations": [],
                "message": f"PostgreSQL connection failed: {type(exc).__name__}",
            }

    def apply_migrations_on_conn(self, conn: Any) -> List[str]:
        """Execute all SQL migrations idempotently inside a transaction on an open connection."""
        files = sorted(MIGRATIONS_DIR.glob("*.sql"))
        applied_versions: List[str] = []
        with conn.cursor() as cur:
            for mig_path in files:
                for stmt in split_sql_statements(mig_path.read_text(encoding="utf-8")):
                    cur.execute(stmt)
            for mig_path in files:
                version = mig_path.stem
                cur.execute(
                    """
                    INSERT INTO fm_schema_migrations (version)
                    VALUES (%s)
                    ON CONFLICT (version) DO NOTHING
                    """,
                    (version,),
                )
                applied_versions.append(version)
        return applied_versions

    def run_migrations(self, settings: Optional[Settings] = None) -> Dict[str, Any]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return {"applied": False, "reason": "DATABASE_URL not configured"}

        try:
            with self._get_conn(cfg) as conn:
                with conn.transaction():
                    applied_versions = self.apply_migrations_on_conn(conn)
            return {
                "applied": True,
                "version": applied_versions[-1] if applied_versions else None,
                "versions": applied_versions,
            }
        except Exception as exc:
            logger.exception("PostgreSQL migration failed")
            return {"applied": False, "error": f"{type(exc).__name__}: {exc}"}

    def save_etl_bundle(
        self,
        *,
        dataset_id: str,
        owner_key: str,
        owner_email: Optional[str],
        is_guest: bool,
        filename: str,
        file_size_bytes: int,
        file_hash: str,
        selected_sheet: Optional[str],
        confirmed_game: str,
        confirmed_grain: str,
        row_count: int,
        column_count: int,
        processing_status: str,
        etl_run: Dict[str, Any],
        entities: Dict[str, List[Dict[str, Any]]],
        settings: Optional[Settings] = None,
    ) -> Dict[str, Any]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return {
                "persisted": False,
                "reason": "unconfigured",
                "message": "PostgreSQL is not configured (`DATABASE_URL` missing); data not persisted to PostgreSQL.",
            }
        if is_guest:
            return {
                "persisted": False,
                "reason": "guest_session",
                "message": "Guest datasets are temporary session records and are not permanently stored in PostgreSQL.",
            }

        mig = self.run_migrations(cfg)
        if not mig.get("applied"):
            return {
                "persisted": False,
                "reason": "migration_failed",
                "message": f"PostgreSQL migration failed: {mig.get('error', 'unknown error')}",
            }

        try:
            with self._get_conn(cfg) as conn:
                with conn.transaction():
                    conn.execute(
                        """
                        INSERT INTO fm_datasets (
                            dataset_id, owner_key, owner_email, is_guest, filename,
                            file_size_bytes, file_hash, selected_sheet, detected_game,
                            confirmed_game, confirmed_grain, row_count, column_count,
                            processing_status
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'valorant', %s, %s, %s, %s, %s)
                        ON CONFLICT (dataset_id) DO UPDATE SET
                            confirmed_grain = EXCLUDED.confirmed_grain,
                            row_count = EXCLUDED.row_count,
                            column_count = EXCLUDED.column_count,
                            processing_status = EXCLUDED.processing_status,
                            updated_at = NOW()
                        """,
                        (
                            dataset_id,
                            owner_key,
                            owner_email,
                            is_guest,
                            filename,
                            file_size_bytes,
                            file_hash,
                            selected_sheet,
                            confirmed_game,
                            confirmed_grain,
                            row_count,
                            column_count,
                            processing_status,
                        ),
                    )

                    conn.execute(
                        """
                        INSERT INTO fm_etl_runs (
                            run_id, dataset_id, owner_key, started_at, completed_at,
                            duration_ms, rows_processed, rows_rejected, rows_loaded,
                            status, stages_json, errors_json
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb)
                        ON CONFLICT (run_id) DO NOTHING
                        """,
                        (
                            etl_run["run_id"],
                            dataset_id,
                            owner_key,
                            etl_run["started_at"],
                            etl_run.get("completed_at"),
                            int(etl_run.get("duration_ms", 0)),
                            int(etl_run.get("rows_processed", 0)),
                            int(etl_run.get("rows_rejected", 0)),
                            int(etl_run.get("rows_loaded", 0)),
                            etl_run["status"],
                            json.dumps(etl_run.get("stages", [])),
                            json.dumps(etl_run.get("errors", [])),
                        ),
                    )

                    # Replace normalized entity projections cleanly on re-process
                    conn.execute("DELETE FROM fm_performances WHERE dataset_id = %s", (dataset_id,))
                    conn.execute("DELETE FROM fm_matches WHERE dataset_id = %s", (dataset_id,))
                    conn.execute("DELETE FROM fm_players WHERE dataset_id = %s", (dataset_id,))

                    for pl in entities.get("players", []):
                        conn.execute(
                            """
                            INSERT INTO fm_players (dataset_id, player_id, player_name, rank)
                            VALUES (%s, %s, %s, %s)
                            ON CONFLICT (dataset_id, player_name) DO NOTHING
                            """,
                            (dataset_id, pl.get("player_id"), pl["player_name"], pl.get("rank")),
                        )

                    for m in entities.get("matches", []):
                        conn.execute(
                            """
                            INSERT INTO fm_matches (dataset_id, match_id, match_date, map, mode, duration_minutes, result)
                            VALUES (%s, %s, %s, %s, %s, %s, %s)
                            ON CONFLICT (dataset_id, match_id) DO NOTHING
                            """,
                            (
                                dataset_id,
                                str(m["match_id"]),
                                m.get("match_date"),
                                m.get("map"),
                                m.get("mode"),
                                m.get("duration"),
                                m.get("result"),
                            ),
                        )

                    for perf in entities.get("performances", []):
                        conn.execute(
                            """
                            INSERT INTO fm_performances (
                                dataset_id, match_id, player_name, agent,
                                kills, deaths, assists, damage, headshots, shots_fired, shots_hit
                            )
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """,
                            (
                                dataset_id,
                                str(perf["match_id"]),
                                perf.get("player_name"),
                                perf.get("agent"),
                                perf.get("kills"),
                                perf.get("deaths"),
                                perf.get("assists"),
                                perf.get("damage"),
                                perf.get("headshots"),
                                perf.get("shots_fired"),
                                perf.get("shots_hit"),
                            ),
                        )

            return {
                "persisted": True,
                "reason": "ok",
                "message": f"Saved dataset + {etl_run.get('rows_loaded', 0)} normalised rows to PostgreSQL.",
            }
        except Exception as exc:
            logger.exception("PostgreSQL save_etl_bundle failed for dataset %s", dataset_id)
            return {
                "persisted": False,
                "reason": "error",
                "message": f"PostgreSQL write error: {type(exc).__name__}",
            }

    def save_dataset_snapshot(
        self,
        *,
        dataset_id: str,
        owner_key: str,
        owner_email: Optional[str],
        is_guest: bool,
        source: str,
        filename: str,
        file_size_bytes: int,
        file_hash: str,
        selected_sheet: Optional[str],
        detected_game: str,
        confirmed_game: str,
        confirmed_grain: str,
        row_count: int,
        column_count: int,
        processing_status: str,
        raw_bytes: bytes,
        sheet_names: List[str],
        state: Dict[str, Any],
        expires_at: Optional[Any],
        settings: Optional[Settings] = None,
    ) -> Dict[str, Any]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return {"persisted": False, "reason": "unconfigured"}

        mig = self.run_migrations(cfg)
        if not mig.get("applied"):
            return {"persisted": False, "reason": "migration_failed"}

        try:
            with self._get_conn(cfg) as conn:
                with conn.transaction():
                    conn.execute(
                        """
                        INSERT INTO fm_datasets (
                            dataset_id, owner_key, owner_email, is_guest, source, filename,
                            file_size_bytes, file_hash, selected_sheet, detected_game,
                            confirmed_game, confirmed_grain, row_count, column_count,
                            processing_status, raw_bytes, sheet_names_json, state_json, expires_at
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s)
                        ON CONFLICT (dataset_id) DO UPDATE SET
                            selected_sheet = EXCLUDED.selected_sheet,
                            detected_game = EXCLUDED.detected_game,
                            confirmed_game = EXCLUDED.confirmed_game,
                            confirmed_grain = EXCLUDED.confirmed_grain,
                            row_count = EXCLUDED.row_count,
                            column_count = EXCLUDED.column_count,
                            processing_status = EXCLUDED.processing_status,
                            raw_bytes = EXCLUDED.raw_bytes,
                            sheet_names_json = EXCLUDED.sheet_names_json,
                            state_json = EXCLUDED.state_json,
                            expires_at = EXCLUDED.expires_at,
                            updated_at = NOW()
                        """,
                        (
                            dataset_id,
                            owner_key,
                            owner_email,
                            is_guest,
                            source,
                            filename,
                            file_size_bytes,
                            file_hash,
                            selected_sheet,
                            detected_game,
                            confirmed_game,
                            confirmed_grain,
                            row_count,
                            column_count,
                            processing_status,
                            bytes(raw_bytes),
                            json.dumps(sheet_names),
                            json.dumps(state),
                            expires_at,
                        ),
                    )
            return {"persisted": True, "reason": "ok"}
        except Exception as exc:
            logger.exception("PostgreSQL save_dataset_snapshot failed for %s", dataset_id)
            return {"persisted": False, "reason": type(exc).__name__}

    def load_dataset_snapshot(
        self,
        dataset_id: str,
        owner_key: str,
        is_guest: bool,
        settings: Optional[Settings] = None,
    ) -> Optional[Dict[str, Any]]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured or not owner_key:
            return None
        try:
            with self._get_conn(cfg) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT dataset_id, owner_key, owner_email, is_guest, source, filename,
                               file_size_bytes, file_hash, selected_sheet, detected_game,
                               confirmed_game, confirmed_grain, processing_status,
                               raw_bytes, sheet_names_json, state_json, expires_at
                        FROM fm_datasets
                        WHERE dataset_id = %s
                          AND owner_key = %s
                          AND is_guest = %s
                          AND (expires_at IS NULL OR expires_at > NOW())
                        """,
                        (dataset_id, owner_key, is_guest),
                    )
                    row = cur.fetchone()
            if not row or row[13] is None:
                return None
            return {
                "dataset_id": row[0],
                "owner_key": row[1],
                "owner_email": row[2],
                "is_guest": bool(row[3]),
                "source": row[4] or "user_upload",
                "filename": row[5],
                "file_size_bytes": int(row[6]),
                "file_hash": row[7],
                "selected_sheet": row[8],
                "detected_game": row[9],
                "confirmed_game": row[10],
                "confirmed_grain": row[11],
                "processing_status": row[12],
                "raw_bytes": bytes(row[13]),
                "sheet_names": row[14] if isinstance(row[14], list) else json.loads(row[14] or "[]"),
                "state": row[15] if isinstance(row[15], dict) else json.loads(row[15] or "{}"),
                "expires_at": row[16],
            }
        except Exception:
            logger.exception("PostgreSQL load_dataset_snapshot failed for %s", dataset_id)
            return None

    def list_user_datasets(
        self, owner_key: str, *, is_guest: bool = False, settings: Optional[Settings] = None
    ) -> List[Dict[str, Any]]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured or not owner_key:
            return []
        try:
            with self._get_conn(cfg) as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        cur.execute(
                            "DELETE FROM fm_datasets WHERE expires_at IS NOT NULL AND expires_at <= NOW()"
                        )
                        cur.execute(
                            """
                            SELECT dataset_id, filename, row_count, column_count,
                                   confirmed_grain, processing_status, updated_at, is_guest
                            FROM fm_datasets
                            WHERE owner_key = %s
                              AND is_guest = %s
                              AND source != 'demo_data'
                              AND (expires_at IS NULL OR expires_at > NOW())
                            ORDER BY updated_at DESC
                            """,
                            (owner_key, is_guest),
                        )
                        rows = cur.fetchall()
            return [
                {
                    "dataset_id": r[0],
                    "filename": r[1],
                    "row_count": r[2],
                    "column_count": r[3],
                    "confirmed_grain": r[4],
                    "processing_status": r[5],
                    "updated_at": r[6].isoformat() if r[6] else None,
                    "is_guest": bool(r[7]),
                    "postgres_persisted": True,
                    "storage": "temporary_guest" if r[7] else "postgresql",
                }
                for r in rows
            ]
        except Exception:
            logger.exception("Failed listing PostgreSQL datasets for owner")
            return []

    def delete_dataset(
        self,
        dataset_id: str,
        owner_key: str,
        settings: Optional[Settings] = None,
    ) -> Dict[str, Any]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return {"configured": False, "deleted": False, "error": False}
        try:
            with self._get_conn(cfg) as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        cur.execute(
                            "DELETE FROM fm_datasets WHERE dataset_id = %s AND owner_key = %s",
                            (dataset_id, owner_key),
                        )
                        deleted = (cur.rowcount or 0) > 0
            return {"configured": True, "deleted": deleted, "error": False}
        except Exception:
            logger.exception("Failed deleting PostgreSQL dataset %s", dataset_id)
            return {"configured": True, "deleted": False, "error": True}

    def get_user_preferences(
        self, email: str, settings: Optional[Settings] = None
    ) -> Optional[Dict[str, Any]]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return None
        try:
            with self._get_conn(cfg) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT preferences_json FROM fm_user_preferences WHERE email = %s",
                        (email,),
                    )
                    row = cur.fetchone()
                    return dict(row[0]) if row and row[0] else None
        except Exception:
            logger.exception("Failed loading PostgreSQL user preferences")
            return None

    def save_user_preferences(
        self, email: str, preferences: Dict[str, Any], settings: Optional[Settings] = None
    ) -> bool:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return False
        try:
            with self._get_conn(cfg) as conn:
                with conn.transaction():
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO fm_user_preferences (email, preferences_json, updated_at)
                            VALUES (%s, %s::jsonb, NOW())
                            ON CONFLICT (email) DO UPDATE SET
                                preferences_json = EXCLUDED.preferences_json,
                                updated_at = NOW()
                            """,
                            (email, json.dumps(preferences)),
                        )
            return True
        except Exception:
            logger.exception("Failed saving PostgreSQL user preferences")
            return False

    def open_auth_connection(self, settings: Optional[Settings] = None):
        """Return a PostgreSQL connection configured for auth/session/2FA queries."""
        cfg = settings or get_settings()
        return self._get_conn(cfg)


postgres_repo = PostgresRepository()
