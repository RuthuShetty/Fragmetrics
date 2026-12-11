"""Settings, Analytics Preferences, Notification Toggles, and Support endpoints."""

from typing import Any, Dict, Literal, Optional
from fastapi import APIRouter, Header
from pydantic import BaseModel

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
def get_preferences(x_fm_session: Optional[str] = Header(default=None)) -> dict:
    return auth_store.get_preferences(x_fm_session)


@router.put("/preferences")
def update_preferences(
    body: PreferencesUpdateRequest,
    x_fm_session: Optional[str] = Header(default=None),
) -> dict:
    return auth_store.save_preferences(x_fm_session, body.model_dump())


@router.post("/support")
def submit_support_report(
    body: SupportSubmissionRequest,
    x_fm_session: Optional[str] = Header(default=None),
) -> dict:
    return auth_store.submit_support_report(
        x_fm_session,
        category=body.category,
        subject=body.subject,
        message=body.message,
    )
