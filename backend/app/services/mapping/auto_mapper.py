"""Column alias matching, conservative fuzzy suggestions, and mapping validation."""

from difflib import SequenceMatcher
import re
from typing import Any, Dict, List, Optional, Tuple
import pandas as pd
from app.core.canonical_schema import CANONICAL_FIELD_MAP
from app.data.character_registry import resolve_character

NON_AGENT_HEADER_TOKENS = (
    "tournament",
    "event",
    "league",
    "circuit",
    "championship",
    "series",
    "qualifier",
    "tourney",
    "split",
    "stage",
    "competition",
    "bracket",
    "team",
    "org",
    "map",
    "arena",
)

# Canonical field -> known aliases (lowercase, normalized)
ALIASES: Dict[str, List[str]] = {
    "match_id": ["match_id", "game_id", "match", "series_game_id", "lobby_id", "fixture_id"],
    "match_date": ["match_date", "date", "game_date", "start_time", "played_at", "timestamp"],
    "game_mode": ["game_mode", "mode", "queue", "playlist", "match_type"],
    "map_name": ["map_name", "map", "arena", "battleground", "stage"],
    "match_duration": ["match_duration", "duration", "game_length", "length_sec", "duration_min"],
    "patch_version": ["patch_version", "patch", "version", "game_version"],
    "player_id": ["player_id", "puuid", "account_id", "user_id"],
    "player_name": ["player_name", "player", "username", "gamer_tag", "ign", "handle", "summoner", "riot_id"],
    "team_id": ["team_id", "clan_id"],
    "team_name": ["team_name", "team", "squad", "side_name", "org"],
    "role": ["role", "position", "lane", "class"],
    "rank": ["rank", "tier", "division", "elo", "mmr"],
    "kills": ["kills", "kill", "k", "player_kills", "total_kills", "elims", "eliminations", "frags"],
    "deaths": ["deaths", "death", "d", "player_deaths", "total_deaths"],
    "assists": ["assists", "assist", "a", "player_assists"],
    "damage_dealt": ["damage_dealt", "damage", "total_damage", "dmg", "adr_damage", "hero_damage"],
    "damage_received": ["damage_received", "damage_taken", "dmg_taken"],
    "headshots": ["headshots", "hs", "headshot_kills", "hs_count"],
    "shots_fired": ["shots_fired", "bullets_fired", "total_shots"],
    "shots_hit": ["shots_hit", "hits", "shots_landed"],
    "headshot_rate": ["headshot_rate", "hs_pct", "hs%", "headshot_pct", "headshot_percentage"],
    "accuracy": ["accuracy", "acc", "shot_accuracy", "accuracy_pct"],
    "weapon_name": ["weapon_name", "weapon", "gun", "primary_weapon"],
    "agent": ["agent", "agent_name"],
    "champion": ["champion", "champion_name", "champ"],
    "hero": ["hero", "hero_name"],
    "match_result": ["match_result", "result", "outcome", "win", "won", "w_l", "status"],
    "rounds_played": ["rounds_played", "total_rounds", "rounds"],
    "rounds_won": ["rounds_won", "score_for", "team_rounds"],
    "rounds_lost": ["rounds_lost", "score_against", "opp_rounds"],
    "placement": ["placement", "place", "finish", "rank_finish"],
    "objectives": ["objectives", "obj", "plants", "captures", "hill_time"],
    "round_number": ["round_number", "round", "round_num", "rnd"],
    "event_timestamp": ["event_timestamp", "event_time", "round_time"],
    "event_type": ["event_type", "event", "action_type"],
    "rating": ["rating", "acs", "combat_score", "sabr_score", "hltv_rating"],
    "cs_per_min": ["cs_per_min", "cspm", "cs_min"],
    "gold_per_min": ["gold_per_min", "gpm", "gold_min"],
    "healing": ["healing", "heals", "healing_done"],
    "first_kills": ["first_kills", "fk", "opening_kills", "first_bloods"],
    "first_deaths": ["first_deaths", "fd", "opening_deaths"],
}


def _norm(name: str) -> str:
    s = name.strip().lower()
    s = re.sub(r"[^a-z0-9%]+", "_", s)
    return s.strip("_")


def suggest_column_mappings(
    df: pd.DataFrame,
    column_profiles: List[Dict[str, Any]],
) -> Tuple[List[Dict[str, Any]], Dict[str, Optional[str]]]:
    """Propose conservative column mappings; ambiguous/low-confidence columns remain unassigned."""
    profile_by_name = {p["name"]: p for p in column_profiles}
    suggestions: List[Dict[str, Any]] = []
    confirmed_defaults: Dict[str, Optional[str]] = {}
    used_targets = set()

    for col in df.columns:
        norm_col = _norm(col)
        prof = profile_by_name.get(col, {})
        inferred_type = prof.get("inferred_type", "text")
        samples = prof.get("sample_values", [])

        best_target: Optional[str] = None
        best_score = 0.0
        reason = "No reliable alias match"
        header_is_non_agent = any(tok in norm_col for tok in NON_AGENT_HEADER_TOKENS)

        # 1. Exact alias dictionary match
        for canonical, alias_list in ALIASES.items():
            if header_is_non_agent and canonical in {"agent", "champion", "hero"}:
                continue
            if norm_col in alias_list or col.strip().lower() in alias_list:
                best_target = canonical
                best_score = 0.98
                reason = f"Exact alias match for '{col}'"
                break

        # 2. Value pattern boost for date fields
        if best_target is None and prof.get("is_date_candidate"):
            best_target = "match_date"
            best_score = 0.78
            reason = f"Values parse as dates ({prof.get('date_parse_rate', 0)}%)"

        # 3. Conservative fuzzy match
        if best_target is None and len(norm_col) >= 3:
            for canonical, alias_list in ALIASES.items():
                if header_is_non_agent and canonical in {"agent", "champion", "hero"}:
                    continue
                for alias in alias_list:
                    if len(alias) < 3:
                        continue
                    ratio = SequenceMatcher(None, norm_col, alias).ratio()
                    if ratio > best_score:
                        best_score = ratio
                        best_target = canonical
                        reason = f"Fuzzy name similarity with '{alias}' ({round(ratio * 100)}%)"

        if best_score >= 0.90:
            confidence = "High"
        elif best_score >= 0.75:
            confidence = "Medium"
        else:
            confidence = "Low"
            if best_score < 0.75:
                best_target = None
                reason = "Low confidence — left unmapped for manual selection"

        # Registry-backed verification for VALORANT agents: never auto-map tournament/event columns as agent
        if best_target in {"agent", "champion", "hero"}:
            non_blank_samples = [
                str(v).strip()
                for v in df[col].dropna().head(50).tolist()
                if str(v).strip()
            ]
            if non_blank_samples:
                recognised_cnt = sum(
                    1 for v in non_blank_samples if resolve_character("valorant", v) is not None
                )
                if recognised_cnt == 0:
                    best_target = None
                    confidence = "Low"
                    best_score = 0.0
                    reason = (
                        f"Column values in '{col}' do not match any verified VALORANT agent "
                        "(e.g. tournament/event labels); left unmapped for manual review"
                    )
                elif recognised_cnt / len(non_blank_samples) < 0.25 and confidence != "High":
                    best_target = None
                    confidence = "Low"
                    best_score = 0.35
                    reason = f"Fewer than 25% of sampled values in '{col}' match verified VALORANT agents"

        # Prevent two columns silently grabbing the same canonical field
        if best_target and best_target in used_targets:
            best_target = None
            confidence = "Low"
            best_score = 0.4
            reason = "Duplicate target conflict — assign manually or ignore"
        elif best_target:
            used_targets.add(best_target)

        # Type sanity check: avoid auto-mapping text into numeric-only stats
        if best_target and best_target in CANONICAL_FIELD_MAP:
            exp = CANONICAL_FIELD_MAP[best_target].expected_type
            if exp in {"number", "integer"} and inferred_type in {"text", "datetime", "empty"}:
                confidence = "Low"
                reason = f"Header matches '{best_target}' but values look non-numeric ({inferred_type})"
                best_target = None

        suggestions.append(
            {
                "source_column": col,
                "proposed_field": best_target,
                "confidence": confidence,
                "score": round(best_score, 2),
                "reason": reason,
                "inferred_type": inferred_type,
                "sample_values": samples,
            }
        )
        confirmed_defaults[col] = best_target

    return suggestions, confirmed_defaults


def validate_mapping_dict(mappings: Dict[str, Optional[str]]) -> List[Dict[str, Any]]:
    """Ensure no conflicting duplicate canonical targets or unknown canonical field names."""
    issues: List[Dict[str, Any]] = []
    target_sources: Dict[str, List[str]] = {}

    for src, target in mappings.items():
        if not target:
            continue
        if target not in CANONICAL_FIELD_MAP:
            issues.append(
                {
                    "severity": "error",
                    "code": "UNKNOWN_CANONICAL_FIELD",
                    "message": f"Unknown canonical field '{target}' mapped from '{src}'.",
                    "affected_rows": 0,
                    "column": src,
                    "requires_confirmation": False,
                }
            )
            continue
        target_sources.setdefault(target, []).append(src)

    for target, sources in target_sources.items():
        if len(sources) > 1:
            issues.append(
                {
                    "severity": "error",
                    "code": "DUPLICATE_TARGET_MAPPING",
                    "message": f"Multiple source columns ({', '.join(sources)}) map to '{target}'. Choose one or ignore duplicates.",
                    "affected_rows": 0,
                    "column": target,
                    "requires_confirmation": False,
                }
            )
    return issues
