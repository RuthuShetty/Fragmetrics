"""VCT Region Explorer & Championship History routes."""

from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from app.data.championships_registry import CHAMPIONSHIP_HISTORY
from app.data.vct_partner_teams import PARTNER_DIRECTORY_URL, VCT_REGIONS

router = APIRouter(prefix="/api/vct", tags=["vct"])


@router.get("/regions")
def list_vct_regions() -> dict:
    return {
        "directory_source_url": PARTNER_DIRECTORY_URL,
        "regions": [r.model_dump() for r in VCT_REGIONS],
    }


@router.get("/regions/{region_id}")
def get_vct_region(region_id: str) -> dict:
    target = next((r for r in VCT_REGIONS if r.region_id == region_id.lower().strip()), None)
    if not target:
        raise HTTPException(status_code=404, detail=f"Unknown VCT region '{region_id}'.")
    return {
        "directory_source_url": PARTNER_DIRECTORY_URL,
        "region": target.model_dump(),
    }


@router.get("/championships")
def list_vct_championships(
    region: Optional[str] = Query(default=None),
    year: Optional[int] = Query(default=None),
    level: Optional[str] = Query(default=None),
) -> dict:
    all_champs = list(CHAMPIONSHIP_HISTORY)
    years = sorted({c.year for c in all_champs}, reverse=True)
    regions = ["Americas", "EMEA", "Pacific", "China"]

    filtered = all_champs
    if region:
        filtered = [c for c in filtered if region.lower().strip() in c.region.lower()]
    if year:
        filtered = [c for c in filtered if c.year == year]
    if level:
        filtered = [c for c in filtered if c.level.lower() == level.lower().strip()]

    return {
        "game_id": "valorant",
        "circuit": "VCT",
        "regions": regions,
        "years": years,
        "champions": [c.model_dump() for c in filtered],
        "champions_status": (
            "available"
            if filtered
            else f"No verified championship records found for VCT matching region='{region or 'All'}', year='{year or 'All'}'."
        ),
    }
