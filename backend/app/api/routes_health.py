"""Health and metadata endpoints."""

from fastapi import APIRouter
from app.config import get_settings
from app.core.auth_store import auth_store
from app.db.postgres_repo import postgres_repo

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
def health_check() -> dict:
    settings = get_settings()
    pg = postgres_repo.status(settings)
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "game_scope": "valorant",
        "providers_configured": {
            "email_smtp": settings.smtp_configured,
            "postgres": pg["configured"] and pg["connected"],
        },
        "postgres": pg,
        "auth_storage": auth_store.storage_status(settings),
    }
