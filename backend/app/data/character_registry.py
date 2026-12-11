"""Verified VALORANT agent asset registry with stable ID and fuzzy name lookup."""

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional

CHARACTERS_JSON = Path(__file__).resolve().parent / "characters.json"


def _normalize_key(val: str) -> str:
    return re.sub(r"[^a-z0-9]", "", val.strip().lower())


@lru_cache
def load_character_registry() -> Dict[str, List[Dict[str, Any]]]:
    if not CHARACTERS_JSON.exists():
        return {"valorant": []}
    raw = json.loads(CHARACTERS_JSON.read_text(encoding="utf-8"))
    return {"valorant": raw.get("valorant", [])}


@lru_cache
def _character_index() -> Dict[str, Dict[str, Dict[str, Any]]]:
    reg = load_character_registry()
    idx: Dict[str, Dict[str, Dict[str, Any]]] = {}
    for gid, items in reg.items():
        gmap: Dict[str, Dict[str, Any]] = {}
        for item in items:
            gmap[str(item["character_id"]).lower()] = item
            gmap[_normalize_key(item["name"])] = item
            gmap[_normalize_key(item["slug"])] = item
        idx[gid] = gmap
    return idx


def list_characters_for_game(game_id: str) -> List[Dict[str, Any]]:
    return load_character_registry().get(game_id.lower(), [])


def resolve_character(game_id: str, identifier_or_name: str) -> Optional[Dict[str, Any]]:
    if not identifier_or_name or game_id.lower() != "valorant":
        return None
    gmap = _character_index().get("valorant", {})
    raw = str(identifier_or_name).strip().lower()
    if raw in gmap:
        return gmap[raw]
    norm = _normalize_key(raw)
    return gmap.get(norm)
