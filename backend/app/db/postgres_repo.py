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

from app.config import Settings, get_settings

logger = logging.getLogger("fragmetrics.postgres")
MIGRATION_FILE = Path(__file__).resolve().parent / "migrations" / "001_init_valorant_etl.sql"


class PostgresRepository:
    def _get_conn(self, settings: Settings):
        import psycopg

        return psycopg.connect(settings.database_url.strip(), connect_timeout=5)

    def status(self, settings: Optional[Settings] = None) -> Dict[str, Any]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return {
                "configured": False,
                "connected": False,
                "schema_applied": False,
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
                        "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'fm_datasets')"
                    )
                    has_table = bool(cur.fetchone()[0])
            return {
                "configured": True,
                "connected": True,
                "schema_applied": has_table,
                "message": "PostgreSQL connected cleanly.",
            }
        except Exception as exc:
            logger.exception("PostgreSQL status check failed")
            return {
                "configured": True,
                "connected": False,
                "schema_applied": False,
                "message": f"PostgreSQL connection failed: {type(exc).__name__}",
            }

    def run_migrations(self, settings: Optional[Settings] = None) -> Dict[str, Any]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return {"applied": False, "reason": "DATABASE_URL not configured"}

        sql = "\n\n".join(
            p.read_text(encoding="utf-8")
            for p in sorted(MIGRATION_FILE.parent.glob("*.sql"))
        )
        try:
            with self._get_conn(cfg) as conn:
                with conn.transaction():
                    conn.execute(sql)
                    conn.execute(
                        """
                        INSERT INTO fm_schema_migrations (version)
                        VALUES ('001_init_valorant_etl')
                        ON CONFLICT (version) DO NOTHING
                        """
                    )
            return {"applied": True, "version": "001_init_valorant_etl"}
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

    def list_user_datasets(self, owner_key: str, settings: Optional[Settings] = None) -> List[Dict[str, Any]]:
        cfg = settings or get_settings()
        if not cfg.postgres_configured:
            return []
        try:
            with self._get_conn(cfg) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT dataset_id, filename, row_count, column_count,
                               confirmed_grain, processing_status, updated_at
                        FROM fm_datasets
                        WHERE owner_key = %s AND is_guest = FALSE
                        ORDER BY updated_at DESC
                        """,
                        (owner_key,),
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
                    "storage": "postgresql",
                }
                for r in rows
            ]
        except Exception:
            logger.exception("Failed listing PostgreSQL datasets for owner")
            return []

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
