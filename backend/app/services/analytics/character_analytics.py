"""Character, agent, champion, and hero analytics service with verified playtime rules."""

from typing import Any, Dict, List, Optional
import pandas as pd
from app.core.game_profiles import get_game_profile
from app.data.character_registry import resolve_character


def compute_character_analytics(
    df: pd.DataFrame,
    game_id: str,
    duration_unit: str = "minutes",
) -> Dict[str, Any]:
    profile = get_game_profile(game_id)
    entity_label = profile.entity_label if profile else "Character"
    primary_col = profile.entity_field if profile else "agent"

    # Find matching character column for this game
    char_col: Optional[str] = None
    for candidate in [primary_col, "agent", "champion", "hero"]:
        if candidate in df.columns and not df[candidate].dropna().empty:
            char_col = candidate
            break

    if not char_col:
        return {
            "available": False,
            "entity_label": entity_label,
            "playtime_supported": False,
            "playtime_reason": f"No {entity_label.lower()} column mapped in this dataset.",
            "top_character": None,
            "characters": [],
            "unrecognised_characters": [],
        }

    valid = df.dropna(subset=[char_col]).copy()
    valid[char_col] = valid[char_col].astype(str).str.strip()
    valid = valid[valid[char_col] != ""]
    if valid.empty:
        return {
            "available": False,
            "entity_label": entity_label,
            "playtime_supported": False,
            "playtime_reason": f"No non-empty {entity_label.lower()} selections found.",
            "top_character": None,
            "characters": [],
            "unrecognised_characters": [],
        }

    total_raw_selections = len(valid)
    has_duration = "match_duration" in valid.columns and not valid["match_duration"].dropna().empty
    divisor = 3600.0 if duration_unit == "seconds" else 60.0

    # First pass: strictly separate verified VALORANT agent groups from non-agent labels (tournaments, events, typos)
    verified_groups: List[tuple] = []
    unrecognised: List[str] = []
    excluded_selections = 0
    verified_total_selections = 0

    for cname, grp in valid.groupby(char_col):
        reg = resolve_character(game_id, str(cname))
        if not reg:
            unrecognised.append(str(cname))
            excluded_selections += int(len(grp))
            continue
        verified_groups.append((reg, str(cname), grp))
        verified_total_selections += int(len(grp))

    rows: List[Dict[str, Any]] = []
    for reg, raw_cname, grp in verified_groups:
        selections = int(len(grp))
        matches = (
            int(grp["match_id"].dropna().nunique())
            if "match_id" in grp.columns and not grp["match_id"].dropna().empty
            else selections
        )
        sel_pct = round((selections / verified_total_selections) * 100, 1) if verified_total_selections > 0 else 0.0

        win_rate = None
        if "match_result" in grp.columns:
            dec = grp[grp["match_result"].isin(["Win", "Loss"])]
            if not dec.empty:
                win_rate = round(float((dec["match_result"] == "Win").mean()) * 100, 1)

        kd = None
        if {"kills", "deaths"} <= set(grp.columns):
            k = float(grp["kills"].dropna().sum())
            d = float(grp["deaths"].dropna().sum())
            if d > 0:
                kd = round(k / d, 2)

        avg_dmg = None
        if "damage_dealt" in grp.columns and not grp["damage_dealt"].dropna().empty:
            avg_dmg = round(float(grp["damage_dealt"].dropna().mean()), 1)

        hours_played = None
        if has_duration:
            durs = pd.to_numeric(grp["match_duration"], errors="coerce").dropna()
            durs = durs[durs > 0]
            if not durs.empty:
                # Avoid double counting identical match_id durations if multiple events/rounds share one match_id
                if "match_id" in grp.columns and not grp["match_id"].dropna().empty:
                    per_match = (
                        grp.dropna(subset=["match_id", "match_duration"])
                        .groupby("match_id")["match_duration"]
                        .first()
                    )
                    total_dur = float(pd.to_numeric(per_match, errors="coerce").dropna().sum())
                else:
                    total_dur = float(durs.sum())
                hours_played = round(total_dur / divisor, 2)

        role_val = reg["role"]

        rows.append(
            {
                "name": reg["name"],
                "raw_name": raw_cname,
                "character_id": reg["character_id"],
                "role": role_val,
                "image_url": reg["image_url"],
                "recognised": True,
                "matches": matches,
                "selections": selections,
                "selection_pct": sel_pct,
                "hours_played": hours_played,
                "win_rate": win_rate,
                "kd": kd,
                "avg_damage": avg_dmg,
            }
        )

    rows.sort(key=lambda r: (r["selections"], r["matches"]), reverse=True)

    if not rows:
        return {
            "available": False,
            "entity_label": entity_label,
            "total_selections": 0,
            "total_raw_selections": total_raw_selections,
            "excluded_selections": excluded_selections,
            "playtime_supported": False,
            "playtime_reason": (
                f"No verified {entity_label.lower()} names matched the VALORANT agent registry "
                f"({excluded_selections} non-agent entry/entries flagged for review — check column mapping)."
            ),
            "top_character": None,
            "characters": [],
            "unrecognised_characters": sorted(unrecognised),
        }

    return {
        "available": True,
        "entity_label": entity_label,
        "total_selections": verified_total_selections,
        "total_raw_selections": total_raw_selections,
        "excluded_selections": excluded_selections,
        "playtime_supported": has_duration,
        "playtime_reason": (
            f"Calculated from mapped match_duration ({duration_unit})."
            if has_duration
            else "Playtime unavailable: match_duration column is missing or empty."
        ),
        "top_character": rows[0],
        "characters": rows,
        "unrecognised_characters": sorted(unrecognised),
    }
