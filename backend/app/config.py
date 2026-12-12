"""Application configuration via environment variables (backend-only)."""

from functools import lru_cache
import os
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_ENV_FILE = str(Path(__file__).resolve().parents[1] / ".env")
_PLACEHOLDER_VALUES = {"yourgmail@gmail.com", "your_16_character_app_password", ""}


class Settings(BaseSettings):
    app_name: str = "FRAGMETRICS API"
    app_version: str = "2.1.0"
    app_env: str = "development"
    max_upload_mb: int = 100
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,https://fragmetrics.vercel.app"
    cors_origin_regex: str = r"^https://fragmetrics(?:-[a-z0-9-]+)?\.vercel\.app$"
    cache_ttl_seconds: int = 300

    # PostgreSQL persistent dataset storage (backend env only)
    database_url: str = ""
    pg_schema: str = "public"

    # Optional Official / Authorised API Keys (backend env only — never exposed to frontend)
    riot_api_key: str = ""
    tracker_gg_api_key: str = ""

    # Email authentication & SMTP delivery (backend env only — never exposed to frontend)
    auth_secret_key: str = ""
    auth_db_path: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""
    smtp_use_tls: bool = True
    smtp_use_ssl: bool = False

    model_config = SettingsConfigDict(
        env_file=_BACKEND_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def postgres_configured(self) -> bool:
        return bool(self.database_url.strip())

    @property
    def is_production_runtime(self) -> bool:
        return self.app_env.strip().lower() == "production" or bool(os.environ.get("VERCEL"))

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def smtp_configured(self) -> bool:
        host = self.smtp_host.strip()
        sender = self.smtp_from_email.strip()
        user = self.smtp_user.strip()
        pwd = self.smtp_password.strip()
        if not host or sender.lower() in _PLACEHOLDER_VALUES:
            return False
        if host.lower() == "smtp.gmail.com":
            if user.lower() in _PLACEHOLDER_VALUES or pwd in _PLACEHOLDER_VALUES:
                return False
        return True

    @property
    def dev_verification_enabled(self) -> bool:
        """Development-only verification fallback; strictly disabled outside development."""
        return self.app_env.strip().lower() == "development" and not self.smtp_configured


@lru_cache
def get_settings() -> Settings:
    return Settings()
