"""Settings, Analytics Preferences, Notification Toggles, and Support endpoints."""

from typing import Any, Dict, Literal, Optional
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from app.api.routes_auth import (
    extract_trusted_client_ip,
    has_refresh_session_cookie,
    resolve_request_session,
)
from app.core.auth_store import auth_store

router = APIRouter(prefix="/api/settings", tags=["settings"])


class PreferencesUpdateRequest(BaseModel):
    default_dashboard: str = "/app/personal-analytics"
    default_date_range: Literal["7d", "30d", "90d", "all"] = "all"
    visible_metric_cards: Dict[str, bool] = {}
    default_export_format: Literal["csv", "xlsx", "pdf"] = "csv"
    notifications: Dict[str, bool] = {}


class SupportSubmissionRequest(BaseModel):
    category: Literal["bug", "support"] = "support"
    subject: str
    message: str


@router.get("/preferences")
def get_preferences(
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    return auth_store.get_preferences(session_token)


@router.put("/preferences")
def update_preferences(
    body: PreferencesUpdateRequest,
    session_token: Optional[str] = Depends(resolve_request_session),
) -> dict:
    return auth_store.save_preferences(session_token, body.model_dump())


@router.post("/support")
def submit_support_report(
    body: SupportSubmissionRequest,
    request: Request,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    return auth_store.submit_support_report(
        session_token,
        category=body.category,
        subject=body.subject,
        message=body.message,
        client_ip=extract_trusted_client_ip(request),
        has_refresh_cookie=has_refresh,
    )
