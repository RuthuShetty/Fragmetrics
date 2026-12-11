"""Validation, non-destructive cleaning preview, and canonical standardisation."""

from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import json
import pandas as pd
from app.core.canonical_schema import CANONICAL_FIELD_MAP
from app.core.roles import apply_role_mapping, detect_unrecognised_roles, get_roles_for_game
from app.data.character_registry import resolve_character
from app.services.mapping.auto_mapper import validate_mapping_dict


TRUE_OUTCOMES = {"w", "win", "won", "victory", "true", "1", "yes"}
FALSE_OUTCOMES = {"l", "loss", "lost", "lose", "defeat", "false", "0", "no"}
DRAW_OUTCOMES = {"d", "draw", "tie", "tied"}

VALORANT_MAPS: Dict[str, str] = {
    "ascent": "Ascent",
    "bind": "Bind",
    "haven": "Haven",
    "split": "Split",
    "icebox": "Icebox",
    "breeze": "Breeze",
    "fracture": "Fracture",
    "pearl": "Pearl",
    "lotus": "Lotus",
    "sunset": "Sunset",
    "abyss": "Abyss",
    "corrode": "Corrode",
}


def _load_valorant_agents() -> Dict[str, str]:
    path = Path(__file__).resolve().parents[2] / "data" / "characters.json"
    out: Dict[str, str] = {"kayo": "KAY/O", "kay-o": "KAY/O", "kay/o": "KAY/O"}
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8"))
        for item in data.get("valorant", []):
            name = str(item.get("name", "")).strip()
            if name:
                out[name.lower()] = name
                out[name.lower().replace("/", "").replace("-", "")] = name
    return out


VALORANT_AGENT_MAP = _load_valorant_agents()


def standardise_map_name(val: Any) -> Optional[str]:
    if pd.isna(val):
        return None
    s = str(val).strip()
    if not s:
        return None
    key = s.lower()
    return VALORANT_MAPS.get(key, s.title())


def standardise_agent_name(val: Any) -> Optional[str]:
    if pd.isna(val):
        return None
    s = str(val).strip()
    if not s:
        return None
    key = s.lower()
    return VALORANT_AGENT_MAP.get(key) or VALORANT_AGENT_MAP.get(key.replace("/", "").replace("-", ""), s)


def normalise_outcome(val: Any) -> Optional[str]:
    if pd.isna(val):
        return None
    s = str(val).strip().lower()
    if not s:
        return None
    if s in TRUE_OUTCOMES:
        return "Win"
    if s in FALSE_OUTCOMES:
        return "Loss"
    if s in DRAW_OUTCOMES:
        return "Draw"
    return "Unknown"


def validate_dataset(
    raw_df: pd.DataFrame,
    mappings: Dict[str, Optional[str]],
    grain: str,
    headshot_denominator: Optional[str] = None,
    game_id: str = "valorant",
    role_overrides: Optional[Dict[str, Optional[str]]] = None,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Return (blocking_errors, non_blocking_warnings) without mutating raw_df."""
    errors: List[Dict[str, Any]] = []
    warnings: List[Dict[str, Any]] = []

    if raw_df.empty or len(raw_df.columns) == 0:
        errors.append(
            {
                "severity": "error",
                "code": "EMPTY_DATASET",
                "message": "Dataset has no usable columns or zero rows.",
                "affected_rows": 0,
                "requires_confirmation": False,
            }
        )
        return errors, warnings

    mapping_errors = validate_mapping_dict(mappings)
    errors.extend(mapping_errors)

    mapped_active = {src: tgt for src, tgt in mappings.items() if tgt}
    if not mapped_active:
        errors.append(
            {
                "severity": "error",
                "code": "NO_MAPPED_COLUMNS",
                "message": "No columns are mapped to canonical fields. Map at least one field to proceed.",
                "affected_rows": len(raw_df),
                "requires_confirmation": False,
            }
        )
        return errors, warnings

    # Check grain-required identifier warnings/errors
    mapped_targets = set(mapped_active.values())
    if grain == "player_match" and not ({"player_name", "player_id"} & mapped_targets):
        warnings.append(
            {
                "severity": "warning",
                "code": "MISSING_PLAYER_IDENTIFIER",
                "message": "Grain is Player-Match but neither player_name nor player_id is mapped. Player leaderboards will be unavailable.",
                "affected_rows": len(raw_df),
                "proposed_action": "Map a player identifier column or confirm match-level grain.",
                "requires_confirmation": False,
            }
        )

    dup_count = int(raw_df.duplicated().sum())
    if dup_count > 0:
        warnings.append(
            {
                "severity": "warning",
                "code": "DUPLICATE_ROWS",
                "message": f"Detected {dup_count} exact duplicate row(s).",
                "affected_rows": dup_count,
                "proposed_action": "Remove exact duplicate rows (optional; disabled unless confirmed).",
                "requires_confirmation": True,
            }
        )

    for src, tgt in mapped_active.items():
        if src not in raw_df.columns:
            continue
        series = raw_df[src]
        fdef = CANONICAL_FIELD_MAP[tgt]
        null_count = int(series.isna().sum())
        if series.dtype == object:
            null_count = int((series.isna() | (series.astype(str).str.strip() == "")).sum())

        null_pct = (null_count / len(raw_df)) * 100
        if null_pct > 25.0:
            warnings.append(
                {
                    "severity": "warning",
                    "code": "HIGH_MISSINGNESS",
                    "message": f"Column '{src}' ({tgt}) has {round(null_pct, 1)}% missing values ({null_count} rows).",
                    "affected_rows": null_count,
                    "column": src,
                    "proposed_action": "Keep missing as NaN (never auto-fill with zero).",
                    "requires_confirmation": False,
                }
            )

        if fdef.expected_type in {"number", "integer"}:
            non_blank = series.dropna()
            if non_blank.dtype == object:
                non_blank = non_blank[non_blank.astype(str).str.strip() != ""]
            if len(non_blank) > 0:
                coerced = pd.to_numeric(non_blank, errors="coerce")
                bad_count = int(coerced.isna().sum())
                if bad_count == len(non_blank):
                    errors.append(
                        {
                            "severity": "error",
                            "code": "INCOMPATIBLE_NUMERIC_TYPE",
                            "message": f"Mapped numeric field '{tgt}' (from '{src}') contains no valid numeric values.",
                            "affected_rows": bad_count,
                            "column": src,
                            "requires_confirmation": False,
                        }
                    )
                elif bad_count > 0:
                    warnings.append(
                        {
                            "severity": "warning",
                            "code": "PARTIAL_NUMERIC_COERCION",
                            "message": f"{bad_count} non-numeric value(s) in '{src}' ({tgt}) will become missing (NaN) on standardisation.",
                            "affected_rows": bad_count,
                            "column": src,
                            "proposed_action": "Coerce invalid strings to missing (NaN).",
                            "requires_confirmation": True,
                        }
                    )

                valid_nums = coerced.dropna()
                if fdef.non_negative and len(valid_nums) > 0:
                    neg_count = int((valid_nums < 0).sum())
                    if neg_count > 0:
                        warnings.append(
                            {
                                "severity": "warning",
                                "code": "NEGATIVE_VALUES",
                                "message": f"{neg_count} negative value(s) detected in non-negative metric '{src}' ({tgt}).",
                                "affected_rows": neg_count,
                                "column": src,
                                "proposed_action": "Convert negative values to missing (NaN) if confirmed.",
                                "requires_confirmation": True,
                            }
                        )

        elif fdef.expected_type == "date":
            non_blank = series.dropna().astype(str).str.strip()
            non_blank = non_blank[non_blank != ""]
            if len(non_blank) > 0:
                parsed = pd.to_datetime(non_blank, errors="coerce", format="mixed")
                bad_dates = int(parsed.isna().sum())
                if bad_dates > 0:
                    warnings.append(
                        {
                            "severity": "warning",
                            "code": "DATE_PARSE_FAILURES",
                            "message": f"{bad_dates} row(s) in '{src}' could not be parsed as valid dates.",
                            "affected_rows": bad_dates,
                            "column": src,
                            "proposed_action": "Leave unparseable dates as NaT.",
                            "requires_confirmation": False,
                        }
                    )

        elif fdef.expected_type == "outcome":
            normed = series.apply(normalise_outcome)
            unexpected = int((normed == "Unknown").sum())
            if unexpected > 0:
                warnings.append(
                    {
                        "severity": "warning",
                        "code": "UNEXPECTED_OUTCOME_LABELS",
                        "message": f"{unexpected} row(s) in '{src}' have unrecognised outcome labels (excluded from Win Rate).",
                        "affected_rows": unexpected,
                        "column": src,
                        "proposed_action": "Exclude unrecognised outcomes from win-rate denominators.",
                        "requires_confirmation": False,
                    }
                )

    if ("headshots" in mapped_targets or "headshot_rate" in mapped_targets) and not headshot_denominator:
        warnings.append(
            {
                "severity": "warning",
                "code": "HEADSHOT_DENOMINATOR_UNCONFIRMED",
                "message": "Headshot field is mapped, but its denominator (kills vs shots_hit vs precomputed %) is not yet confirmed.",
                "affected_rows": len(raw_df),
                "proposed_action": "Confirm headshot denominator in Mapping settings to unlock Headshot Rate.",
                "requires_confirmation": True,
            }
        )

    unrecognised_roles = detect_unrecognised_roles(raw_df, mappings, game_id, role_overrides)
    if unrecognised_roles:
        allowed_str = ", ".join(get_roles_for_game(game_id))
        warnings.append(
            {
                "severity": "warning",
                "code": "UNRECOGNISED_ROLE_VALUES",
                "message": (
                    f"Unrecognised role value(s) for {game_id.upper()}: {', '.join(unrecognised_roles)}. "
                    f"Allowed roles are strictly: {allowed_str}."
                ),
                "affected_rows": len(unrecognised_roles),
                "column": "role",
                "proposed_action": "Map unrecognised role values manually or leave unmapped.",
                "requires_confirmation": True,
            }
        )

    for src, tgt in mappings.items():
        if tgt in {"agent", "champion", "hero"} and src in raw_df.columns:
            col_vals = raw_df[src].dropna().astype(str).str.strip()
            col_vals = col_vals[col_vals != ""]
            bad_vals = sorted({v for v in col_vals.unique().tolist() if resolve_character(game_id, v) is None})
            if bad_vals:
                bad_row_cnt = int(col_vals.isin(bad_vals).sum())
                preview_bad = ", ".join(bad_vals[:4]) + ("..." if len(bad_vals) > 4 else "")
                warnings.append(
                    {
                        "severity": "warning",
                        "code": "UNRECOGNISED_AGENT_VALUES",
                        "message": (
                            f"{bad_row_cnt} row(s) in mapped column '{src}' contain non-VALORANT-agent "
                            f"values ({preview_bad}). Only verified VALORANT agents are included in Agent Telemetry."
                        ),
                        "affected_rows": bad_row_cnt,
                        "column": src,
                        "proposed_action": "Unmap non-agent columns (e.g. tournament/event) or review flagged rows.",
                        "requires_confirmation": False,
                    }
                )

    return errors, warnings


def apply_standardisation_and_cleaning(
    raw_df: pd.DataFrame,
    mappings: Dict[str, Optional[str]],
    drop_duplicates: bool = False,
    coerce_negatives_to_nan: bool = False,
    game_id: str = "valorant",
    role_overrides: Optional[Dict[str, Optional[str]]] = None,
) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    """
    Create standardised DataFrame while preserving original source columns with `raw__` prefix
    when needed and keeping raw_df untouched. Never fills missing metrics with zero.
    """
    df = raw_df.copy()
    original_rows = len(df)
    changed_values = 0
    actions_applied: List[str] = ["Trimmed whitespace on text fields"]

    # Trim whitespace on string columns
    for col in df.columns:
        if df[col].dtype == object:
            cleaned = df[col].apply(lambda x: x.strip() if isinstance(x, str) else x)
            cleaned = cleaned.replace("", pd.NA)
            changed_values += int((df[col].astype(str) != cleaned.astype(str)).sum())
            df[col] = cleaned

    if drop_duplicates:
        before = len(df)
        df = df.drop_duplicates().reset_index(drop=True)
        removed = before - len(df)
        if removed > 0:
            actions_applied.append(f"Removed {removed} exact duplicate row(s)")

    # Build canonical columns without destroying original column metadata
    canonical_df = pd.DataFrame(index=df.index)
    for src, tgt in mappings.items():
        if not tgt or src not in df.columns:
            continue
        fdef = CANONICAL_FIELD_MAP[tgt]
        col_series = df[src]

        if fdef.expected_type in {"number", "integer"}:
            numeric = pd.to_numeric(col_series, errors="coerce")
            if coerce_negatives_to_nan and fdef.non_negative:
                neg_mask = numeric < 0
                neg_cnt = int(neg_mask.sum())
                if neg_cnt > 0:
                    numeric = numeric.mask(neg_mask)
                    changed_values += neg_cnt
                    actions_applied.append(
                        f"Converted {neg_cnt} negative value(s) in '{tgt}' to missing (NaN)"
                    )
            canonical_df[tgt] = numeric
        elif fdef.expected_type == "date":
            canonical_df[tgt] = pd.to_datetime(col_series, errors="coerce", format="mixed")
        elif fdef.expected_type == "outcome":
            canonical_df[tgt] = col_series.apply(normalise_outcome)
        elif tgt == "role":
            canonical_df[tgt] = apply_role_mapping(col_series, game_id, role_overrides)
        elif tgt == "map_name":
            std_maps = col_series.apply(standardise_map_name)
            map_changes = int((col_series.astype(str) != std_maps.astype(str)).sum())
            if map_changes > 0:
                changed_values += map_changes
                actions_applied.append(f"Standardised {map_changes} map name value(s) to canonical VALORANT casing")
            canonical_df[tgt] = std_maps.astype("string")
        elif tgt == "agent":
            std_agents = col_series.apply(standardise_agent_name)
            agent_changes = int((col_series.astype(str) != std_agents.astype(str)).sum())
            if agent_changes > 0:
                changed_values += agent_changes
                actions_applied.append(f"Standardised {agent_changes} agent name value(s) to canonical VALORANT registry")
            canonical_df[tgt] = std_agents.astype("string")
        else:
            canonical_df[tgt] = col_series.astype("string")

    # Preserve unmapped original columns under raw__<name> for auditability
    for src in df.columns:
        canonical_df[f"raw__{src}"] = df[src]

    summary = {
        "original_rows": original_rows,
        "retained_rows": len(canonical_df),
        "excluded_rows": original_rows - len(canonical_df),
        "changed_values": changed_values,
        "actions_applied": actions_applied,
    }
    return canonical_df, summary


def build_cleaning_preview(
    raw_df: pd.DataFrame,
    mappings: Dict[str, Optional[str]],
    drop_duplicates: bool = False,
    coerce_negatives_to_nan: bool = False,
    game_id: str = "valorant",
    role_overrides: Optional[Dict[str, Optional[str]]] = None,
) -> Dict[str, Any]:
    """Non-destructive dry-run preview showing proposed changes before committing cleaning."""
    cleaned_df, summary = apply_standardisation_and_cleaning(
        raw_df,
        mappings,
        drop_duplicates=drop_duplicates,
        coerce_negatives_to_nan=coerce_negatives_to_nan,
        game_id=game_id,
        role_overrides=role_overrides,
    )
    dup_count = int(raw_df.duplicated().sum())
    sample_changes: List[Dict[str, Any]] = []
    mapped_cols = [c for c in cleaned_df.columns if not c.startswith("raw__")]
    preview_df = cleaned_df[mapped_cols].head(10).copy()
    for col in preview_df.columns:
        if preview_df[col].dtype.kind == "M":
            preview_df[col] = preview_df[col].dt.strftime("%Y-%m-%d")
    after_rows = preview_df.where(preview_df.notna(), None).to_dict(orient="records")

    for src, tgt in mappings.items():
        if not tgt or src not in raw_df.columns:
            continue
        col_before = raw_df[src].head(10).tolist()
        col_after = preview_df[tgt].tolist() if tgt in preview_df.columns else []
        for idx in range(min(len(col_before), len(col_after))):
            b_val = None if pd.isna(col_before[idx]) else str(col_before[idx])
            a_val = None if col_after[idx] is None or pd.isna(col_after[idx]) else str(col_after[idx])
            if b_val != a_val:
                sample_changes.append(
                    {"row_index": idx + 1, "column": f"{src} -> {tgt}", "before": b_val, "after": a_val}
                )
            if len(sample_changes) >= 12:
                break
        if len(sample_changes) >= 12:
            break

    return {
        "original_rows": summary["original_rows"],
        "projected_rows": summary["retained_rows"],
        "duplicate_rows_detected": dup_count,
        "duplicates_to_remove": summary["excluded_rows"],
        "changed_values": summary["changed_values"],
        "actions_preview": summary["actions_applied"],
        "sample_diffs": sample_changes,
        "after_preview_rows": after_rows,
        "missing_policy": "Missing values remain NaN/null and are never silently replaced with zero.",
    }
