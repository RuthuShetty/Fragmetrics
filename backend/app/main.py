"""FRAGMETRICS FastAPI entrypoint."""

import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.db.postgres_repo import postgres_repo
from app.api.routes_health import router as health_router
from app.api.routes_games import router as games_router
from app.api.routes_datasets import router as datasets_router
from app.api.routes_analytics import router as analytics_router
from app.api.routes_vct import router as vct_router
from app.api.routes_auth import router as auth_router
from app.api.routes_settings import router as settings_router

logger = logging.getLogger("fragmetrics.app")


def create_app() -> FastAPI:
    settings = get_settings()
    if settings.postgres_configured:
        mig = postgres_repo.run_migrations(settings)
        if not mig.get("applied"):
            logger.warning("Startup PostgreSQL migration did not apply: %s", mig)

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="VALORANT Personal Analytics, Data Engineering Pipeline & VCT Intelligence API",
    )

    allow_origins = [o for o in settings.cors_origin_list if o != "*"]
    origin_regex = settings.cors_origin_regex.strip() or None

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_origin_regex=origin_regex,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    app.include_router(health_router)
    app.include_router(games_router)
    app.include_router(datasets_router)
    app.include_router(analytics_router)
    app.include_router(vct_router)
    app.include_router(auth_router)
    app.include_router(settings_router)
    return app


app = create_app()
