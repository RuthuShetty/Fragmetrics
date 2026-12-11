"""Dataset profiling, game identification, and granularity detection."""

import re
from typing import Any, Dict, List, Tuple
import numpy as np
import pandas as pd
from app.core.game_profiles import GAME_PROFILES


DATE_PATTERN = re.compile(
    r"^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})"
)


def profile_dataframe(df: pd.DataFrame) -> Tuple[List[Dict[str, Any]], int]:
    total_rows = len(df)
    duplicate_rows = int(df.duplicated().sum()) if total_rows > 0 else 0
    profiles: List[Dict[str, Any]] = []

    for col in df.columns:
        series = df[col]
        non_null_series = series.dropna()
        # Treat empty strings as null for profiling accuracy
        if non_null_series.dtype == object:
            non_null_series = non_null_series[
                non_null_series.astype(str).str.strip() != ""
            ]
        non_null_count = int(len(non_null_series))
        null_count = int(total_rows - non_null_count)
        null_pct = round((null_count / total_rows) * 100, 2) if total_rows > 0 else 0.0
        distinct_count = int(non_null_series.nunique()) if non_null_count > 0 else 0
        sample_values = [str(v) for v in non_null_series.head(5).tolist()]

        inferred_type = "text"
        numeric_stats = None
        is_date_candidate = False
        date_parse_rate = None

        if non_null_count == 0:
            inferred_type = "empty"
        else:
            numeric_coerced = pd.to_numeric(non_null_series, errors="coerce")
            num_valid_ratio = float(numeric_coerced.notna().mean())

            if num_valid_ratio >= 0.9:
                valid_nums = numeric_coerced.dropna()
                is_int = bool(np.all(np.isclose(valid_nums % 1, 0)))
                inferred_type = "integer" if is_int else "float"
                numeric_stats = {
                    "min": round(float(valid_nums.min()), 4),
                    "max": round(float(valid_nums.max()), 4),
                    "mean": round(float(valid_nums.mean()), 4),
                    "median": round(float(valid_nums.median()), 4),
                }
            else:
                str_vals = non_null_series.astype(str).str.strip()
                bool_like = str_vals.str.lower().isin(
                    {"true", "false", "yes", "no", "1", "0"}
                )
                if bool_like.mean() >= 0.95 and distinct_count <= 2:
                    inferred_type = "boolean"
                else:
                    # Check date parse rate only on plausible date-like strings or column names
                    looks_like_date = (
                        "date" in col.lower()
                        or "time" in col.lower()
                        or bool(str_vals.head(10).str.match(DATE_PATTERN).mean() >= 0.5)
                    )
                    if looks_like_date:
                        parsed = pd.to_datetime(str_vals, errors="coerce", format="mixed")
                        rate = round(float(parsed.notna().mean()) * 100, 1)
                        if rate >= 60.0:
                            inferred_type = "datetime"
                            is_date_candidate = True
                            date_parse_rate = rate

        col_lower = col.lower()
        is_potential_id = (
            ("id" in col_lower or col_lower in {"player", "ign", "username", "match"})
            or (distinct_count == total_rows and total_rows > 3 and inferred_type in {"string", "text", "integer"})
        )
        is_categorical = (
            inferred_type in {"text", "boolean"}
            and 1 <= distinct_count <= max(25, int(total_rows * 0.35))
        )

        profiles.append(
            {
                "name": col,
                "inferred_type": inferred_type,
                "non_null_count": non_null_count,
                "null_count": null_count,
                "null_pct": null_pct,
                "distinct_count": distinct_count,
                "sample_values": sample_values,
                "is_potential_id": is_potential_id,
                "is_categorical": is_categorical,
                "is_date_candidate": is_date_candidate,
                "date_parse_rate": date_parse_rate,
                "numeric_stats": numeric_stats,
            }
        )

    return profiles, duplicate_rows


def detect_game(df: pd.DataFrame) -> Tuple[str, float]:
    """Identify the most likely supported game from column names and sample cell values."""
    col_tokens = " ".join(c.lower().replace("-", "_") for c in df.columns)
    sample_cells = " ".join(
        str(v).lower()
        for col in df.columns
        for v in df[col].dropna().head(30).tolist()
    )
    haystack = f"{col_tokens} {sample_cells}"

    scores: Dict[str, int] = {}
    for gid, profile in GAME_PROFILES.items():
        score = 0
        for kw in profile.detection_keywords:
            if kw in col_tokens:
                score += 4
            elif kw in haystack:
                score += 2
        if profile.entity_field in col_tokens:
            score += 6
        scores[gid] = score

    best_game = max(scores, key=lambda k: scores[k])
    best_score = scores[best_game]
    total = sum(scores.values())
    if best_score == 0:
        return "valorant", 0.25
    confidence = round(min(0.98, max(0.35, best_score / max(total, best_score + 4))), 2)
    return best_game, confidence


def detect_granularity(df: pd.DataFrame) -> Tuple[str, float, List[str]]:
    """Detect whether rows represent match, player_match, round, or event grain."""
    cols_lower = {c.lower().strip() for c in df.columns}
    joined = " ".join(cols_lower)
    warnings: List[str] = []

    has_event = any(k in joined for k in ("event_type", "event_timestamp", "killer", "victim", "event_id"))
    has_round = any(k in joined for k in ("round_number", "round_num", "round_winner", "round_id"))
    has_player = any(
        k in cols_lower or k in joined
        for k in ("player", "player_name", "player_id", "ign", "username", "gamer_tag", "kills")
    )
    has_match = any(k in joined for k in ("match_id", "game_id", "map", "winner", "match_date"))

    if has_event:
        if has_match and not has_round and "timestamp" not in joined:
            warnings.append("Event fields detected alongside match summary columns; verify rows are not mixed.")
        return "event", 0.88, warnings

    if has_round:
        if has_player and "round_winner" in joined and "kills" in joined:
            warnings.append(
                "Both round-level fields and player combat totals appear; confirm whether rows are round-level or player-round."
            )
        return "round", 0.86, warnings

    if has_player:
        # Check if match_id repeats per player
        match_col = next((c for c in df.columns if c.lower() in {"match_id", "game_id"}), None)
        if match_col and df[match_col].nunique() < len(df):
            return "player_match", 0.92, warnings
        return "player_match", 0.78, warnings

    if has_match:
        return "match", 0.82, warnings

    warnings.append("Could not strongly determine dataset granularity from headers; please confirm manually.")
    return "player_match", 0.45, warnings
