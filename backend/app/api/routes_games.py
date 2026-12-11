"""Game profile endpoints."""

from fastapi import APIRouter, HTTPException
from app.core.game_profiles import get_game_profile, list_game_profiles
from app.data.character_registry import list_characters_for_game

router = APIRouter(prefix="/api/games", tags=["games"])


@router.get("")
def get_all_games() -> dict:
    profiles = list_game_profiles()
    return {"games": [p.model_dump() for p in profiles]}


@router.get("/{game_id}")
def get_single_game(game_id: str) -> dict:
    profile = get_game_profile(game_id)
    if not profile:
        raise HTTPException(status_code=404, detail=f"Unsupported game profile: {game_id}")
    return profile.model_dump()


@router.get("/{game_id}/characters")
def get_game_characters(game_id: str) -> dict:
    profile = get_game_profile(game_id)
    if not profile:
        raise HTTPException(status_code=404, detail=f"Unsupported game profile: {game_id}")
    chars = list_characters_for_game(game_id)
    return {"game_id": game_id, "count": len(chars), "characters": chars}
