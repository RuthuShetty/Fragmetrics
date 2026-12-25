"""Analytics query route enforcing strict dataset-to-game and owner isolation."""

from typing import Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.api.routes_auth import has_refresh_session_cookie, resolve_request_session
from app.core.auth_store import auth_store
from app.core.store import dataset_store
from app.services.analytics.engine import build_analytics_payload

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


class AnalyticsQueryRequest(BaseModel):
    game_id: Optional[str] = None
    filters: Optional[Dict[str, List[str]]] = None
    date_from: Optional[str] = None
    date_to: Optional[str] = None


@router.post("/{dataset_id}/query")
def query_dataset_analytics(
    dataset_id: str,
    body: AnalyticsQueryRequest,
    session_token: Optional[str] = Depends(resolve_request_session),
    has_refresh: bool = Depends(has_refresh_session_cookie),
) -> dict:
    owner_key, _, is_guest = auth_store.resolve_session_owner(session_token, has_refresh_cookie=has_refresh)
    record = dataset_store.get_authorized(dataset_id, owner_key, is_guest)
    if not record.standardised:
        raise HTTPException(
            status_code=400,
            detail="Dataset has not been standardised yet. Complete mapping & ETL processing first.",
        )
    if body.game_id and body.game_id.lower().strip() != record.confirmed_game:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Game isolation error: dataset '{record.filename}' belongs to "
                f"'{record.confirmed_game}' and cannot be queried under '{body.game_id}'."
            ),
        )

    return build_analytics_payload(
        record,
        filters=body.filters,
        date_from=body.date_from,
        date_to=body.date_to,
    )
