"""Strict role registry and validation for VALORANT."""

from typing import Dict, List, Optional
import pandas as pd

GAME_ROLES: Dict[str, List[str]] = {
    "valorant": ["Duelist", "Controller", "Sentinel", "Initiator"],
}

EXACT_CASE_LOOKUP: Dict[str, Dict[str, str]] = {
    gid: {r.lower(): r for r in roles}
    for gid, roles in GAME_ROLES.items()
}


def get_roles_for_game(game_id: str) -> List[str]:
    return list(GAME_ROLES.get(game_id.lower(), []))


def detect_unrecognised_roles(
    df: pd.DataFrame,
    mappings: Dict[str, Optional[str]],
    game_id: str,
    role_overrides: Optional[Dict[str, Optional[str]]] = None,
) -> List[str]:
    """Return distinct non-null role values in dataset that are not official VALORANT roles."""
    role_src = next((src for src, tgt in mappings.items() if tgt == "role"), None)
    if not role_src or role_src not in df.columns:
        return []

    allowed = EXACT_CASE_LOOKUP.get(game_id.lower(), {})
    overrides = role_overrides or {}
    unrecognised: List[str] = []

    for val in df[role_src].dropna().astype(str).str.strip().unique():
        if not val:
            continue
        if val.lower() in allowed:
            continue
        if val in overrides:
            continue
        unrecognised.append(val)

    return sorted(unrecognised)


def apply_role_mapping(
    series: pd.Series,
    game_id: str,
    role_overrides: Optional[Dict[str, Optional[str]]] = None,
) -> pd.Series:
    """Normalise exact case matches and user-approved overrides; preserve unrecognised values flagged."""
    allowed = EXACT_CASE_LOOKUP.get(game_id.lower(), {})
    overrides = role_overrides or {}

    def _map(val):
        if pd.isna(val):
            return pd.NA
        s = str(val).strip()
        if not s:
            return pd.NA
        if s in overrides:
            mapped = overrides[s]
            return mapped if mapped else pd.NA
        if s.lower() in allowed:
            return allowed[s.lower()]
        return s

    return series.apply(_map).astype("string")
