"""FRAGMETRICS FastAPI entrypoint."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.api.routes_health import router as health_router
from app.api.routes_games import router as games_router
from app.api.routes_datasets import router as datasets_router
from app.api.routes_analytics import router as analytics_router
from app.api.routes_vct import router as vct_router
from app.api.routes_auth import router as auth_router
from app.api.routes_settings import router as settings_router


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="VALORANT Personal Analytics, Data Engineering Pipeline & VCT Intelligence API",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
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
