"""Modular metric registry with strict required-field & denominator validation."""

from typing import Any, Dict, List, Optional
import numpy as np
import pandas as pd


def _has_cols(df: pd.DataFrame, cols: List[str]) -> List[str]:
    return [c for c in cols if c not in df.columns or df[c].dropna().empty]


def calculate_metric_registry(
    df: pd.DataFrame,
    game_id: str,
    headshot_denominator: Optional[str] = None,
    duration_unit: str = "minutes",
) -> List[Dict[str, Any]]:
    results: List[Dict[str, Any]] = []
    n = len(df)

    # 1. Total Records / Unique Matches
    unique_matches = int(df["match_id"].dropna().nunique()) if "match_id" in df.columns else None
    results.append(
        {
            "id": "total_records",
            "name": "Records / Matches",
            "description": "Total valid rows and unique match identifiers in the filtered slice.",
            "state": "available",
            "value": n,
            "formatted": f"{n:,}",
            "sublabel": f"{unique_matches:,} unique matches" if unique_matches is not None else "No match_id mapped",
            "required_fields": [],
            "missing_fields": [],
            "reason": None,
        }
    )

    # 2. K/D Ratio
    missing_kd = _has_cols(df, ["kills", "deaths"])
    if missing_kd:
        results.append(
            {
                "id": "kd_ratio",
                "name": "K/D Ratio",
                "description": "Total kills divided by total deaths. Displays N/A when total deaths = 0.",
                "state": "unavailable",
                "value": None,
                "formatted": "Unavailable",
                "sublabel": f"Requires: {', '.join(missing_kd)}",
                "required_fields": ["kills", "deaths"],
                "missing_fields": missing_kd,
                "reason": f"Missing required field(s): {', '.join(missing_kd)}",
            }
        )
    else:
        valid = df[["kills", "deaths"]].dropna()
        total_k = float(valid["kills"].sum())
        total_d = float(valid["deaths"].sum())
        if total_d <= 0:
            results.append(
                {
                    "id": "kd_ratio",
                    "name": "K/D Ratio",
                    "description": "Total kills divided by total deaths.",
                    "state": "available",
                    "value": None,
                    "formatted": "N/A (0 deaths)",
                    "sublabel": f"{int(total_k)} K / 0 D",
                    "required_fields": ["kills", "deaths"],
                    "missing_fields": [],
                    "reason": "Zero deaths denominator handled safely without division by zero.",
                }
            )
        else:
            kd = round(total_k / total_d, 2)
            results.append(
                {
                    "id": "kd_ratio",
                    "name": "K/D Ratio",
                    "description": "Total kills divided by total deaths.",
                    "state": "available",
                    "value": kd,
                    "formatted": f"{kd:.2f}",
                    "sublabel": f"{int(total_k):,} K / {int(total_d):,} D",
                    "required_fields": ["kills", "deaths"],
                    "missing_fields": [],
                    "reason": None,
                }
            )

    # 3. KDA Ratio
    missing_kda = _has_cols(df, ["kills", "deaths", "assists"])
    if missing_kda:
        results.append(
            {
                "id": "kda_ratio",
                "name": "KDA Ratio",
                "description": "(Kills + Assists) divided by Deaths.",
                "state": "unavailable",
                "value": None,
                "formatted": "Unavailable",
                "sublabel": f"Requires: {', '.join(missing_kda)}",
                "required_fields": ["kills", "deaths", "assists"],
                "missing_fields": missing_kda,
                "reason": f"Missing required field(s): {', '.join(missing_kda)}",
            }
        )
    else:
        valid = df[["kills", "deaths", "assists"]].dropna()
        k = float(valid["kills"].sum())
        d = float(valid["deaths"].sum())
        a = float(valid["assists"].sum())
        if d <= 0:
            results.append(
                {
                    "id": "kda_ratio",
                    "name": "KDA Ratio",
                    "description": "(Kills + Assists) divided by Deaths.",
                    "state": "available",
                    "value": None,
                    "formatted": "N/A (0 deaths)",
                    "sublabel": f"{int(k)}/{int(d)}/{int(a)}",
                    "required_fields": ["kills", "deaths", "assists"],
                    "missing_fields": [],
                    "reason": "Zero deaths handled safely.",
                }
            )
        else:
            kda = round((k + a) / d, 2)
            results.append(
                {
                    "id": "kda_ratio",
                    "name": "KDA Ratio",
                    "description": "(Kills + Assists) divided by Deaths.",
                    "state": "available",
                    "value": kda,
                    "formatted": f"{kda:.2f}",
                    "sublabel": f"{int(k):,} / {int(d):,} / {int(a):,}",
                    "required_fields": ["kills", "deaths", "assists"],
                    "missing_fields": [],
                    "reason": None,
                }
            )

    # 4. Win Rate (requires valid Win/Loss match_result; placement alone is never used)
    if "match_result" not in df.columns or df["match_result"].dropna().empty:
        results.append(
            {
                "id": "win_rate",
                "name": "Win Rate",
                "description": "Wins / (Wins + Losses) × 100. Excludes Unknown/Draw outcomes; never inferred from placement.",
                "state": "unavailable",
                "value": None,
                "formatted": "Unavailable",
                "sublabel": "Requires match_result",
                "required_fields": ["match_result"],
                "missing_fields": ["match_result"],
                "reason": "Requires valid win/loss outcome column.",
            }
        )
    else:
        outcomes = df["match_result"].dropna()
        decided = outcomes[outcomes.isin(["Win", "Loss"])]
        if len(decided) == 0:
            results.append(
                {
                    "id": "win_rate",
                    "name": "Win Rate",
                    "description": "Wins / decided matches × 100.",
                    "state": "unavailable",
                    "value": None,
                    "formatted": "No Win/Loss rows",
                    "sublabel": "All outcomes were Draw or Unknown",
                    "required_fields": ["match_result"],
                    "missing_fields": [],
                    "reason": "No decided Win/Loss records remain.",
                }
            )
        else:
            wins = int((decided == "Win").sum())
            wr = round((wins / len(decided)) * 100, 1)
            results.append(
                {
                    "id": "win_rate",
                    "name": "Win Rate",
                    "description": "Wins / decided matches × 100 (excludes Unknown outcomes).",
                    "state": "available",
                    "value": wr,
                    "formatted": f"{wr:.1f}%",
                    "sublabel": f"{wins:,} / {len(decided):,} decided",
                    "required_fields": ["match_result"],
                    "missing_fields": [],
                    "reason": None,
                }
            )

    # 5. Headshot Rate (must have confirmed denominator)
    has_hs = "headshots" in df.columns and not df["headshots"].dropna().empty
    has_hs_pct = "headshot_rate" in df.columns and not df["headshot_rate"].dropna().empty
    if not has_hs and not has_hs_pct:
        results.append(
            {
                "id": "headshot_rate",
                "name": "Headshot Rate",
                "description": "Headshots relative to confirmed denominator (kills or shots_hit).",
                "state": "unavailable",
                "value": None,
                "formatted": "Unavailable",
                "sublabel": "Requires headshots or headshot_rate",
                "required_fields": ["headshots"],
                "missing_fields": ["headshots"],
                "reason": "No headshot column mapped.",
            }
        )
    elif not headshot_denominator:
        results.append(
            {
                "id": "headshot_rate",
                "name": "Headshot Rate",
                "description": "Headshots relative to confirmed denominator.",
                "state": "needs_confirmation",
                "value": None,
                "formatted": "Confirm Denominator",
                "sublabel": "Ambiguous denominator (kills vs shots_hit)",
                "required_fields": ["headshots"],
                "missing_fields": [],
                "reason": "Confirm whether headshots are divided by kills, shots_hit, or precomputed %.",
            }
        )
    else:
        if headshot_denominator == "precomputed" and has_hs_pct:
            vals = df["headshot_rate"].dropna()
            hs_val = round(float(vals.mean()), 1)
            results.append(
                {
                    "id": "headshot_rate",
                    "name": "Headshot Rate",
                    "description": "Mean precomputed headshot percentage.",
                    "state": "available",
                    "value": hs_val,
                    "formatted": f"{hs_val:.1f}%",
                    "sublabel": f"Precomputed (n={len(vals)})",
                    "required_fields": ["headshot_rate"],
                    "missing_fields": [],
                    "reason": None,
                }
            )
        elif headshot_denominator in {"kills", "shots_hit"} and has_hs and headshot_denominator in df.columns:
            valid = df[["headshots", headshot_denominator]].dropna()
            denom = float(valid[headshot_denominator].sum())
            num = float(valid["headshots"].sum())
            if denom <= 0:
                results.append(
                    {
                        "id": "headshot_rate",
                        "name": "Headshot Rate",
                        "description": f"Headshots / {headshot_denominator} × 100.",
                        "state": "available",
                        "value": None,
                        "formatted": "N/A (0 denom)",
                        "sublabel": f"0 {headshot_denominator}",
                        "required_fields": ["headshots", headshot_denominator],
                        "missing_fields": [],
                        "reason": "Denominator sum is zero.",
                    }
                )
            else:
                hs_val = round((num / denom) * 100, 1)
                results.append(
                    {
                        "id": "headshot_rate",
                        "name": "Headshot Rate",
                        "description": f"Headshots / {headshot_denominator} × 100.",
                        "state": "available",
                        "value": hs_val,
                        "formatted": f"{hs_val:.1f}%",
                        "sublabel": f"{int(num):,} HS / {int(denom):,} {headshot_denominator}",
                        "required_fields": ["headshots", headshot_denominator],
                        "missing_fields": [],
                        "reason": None,
                    }
                )
        else:
            results.append(
                {
                    "id": "headshot_rate",
                    "name": "Headshot Rate",
                    "description": "Headshots relative to confirmed denominator.",
                    "state": "unavailable",
                    "value": None,
                    "formatted": "Missing Denominator",
                    "sublabel": f"Selected '{headshot_denominator}' not in dataset",
                    "required_fields": ["headshots", headshot_denominator],
                    "missing_fields": [headshot_denominator],
                    "reason": f"Confirmed denominator '{headshot_denominator}' is missing.",
                }
            )

    # 6. Average Damage
    if "damage_dealt" in df.columns and not df["damage_dealt"].dropna().empty:
        dmg = df["damage_dealt"].dropna()
        avg_dmg = round(float(dmg.mean()), 1)
        results.append(
            {
                "id": "avg_damage",
                "name": "Avg Damage",
                "description": "Mean damage_dealt across valid records.",
                "state": "available",
                "value": avg_dmg,
                "formatted": f"{avg_dmg:,.1f}",
                "sublabel": f"Median {float(dmg.median()):,.1f}",
                "required_fields": ["damage_dealt"],
                "missing_fields": [],
                "reason": None,
            }
        )
    else:
        results.append(
            {
                "id": "avg_damage",
                "name": "Avg Damage",
                "description": "Mean damage_dealt across valid records.",
                "state": "unavailable",
                "value": None,
                "formatted": "Unavailable",
                "sublabel": "Requires damage_dealt",
                "required_fields": ["damage_dealt"],
                "missing_fields": ["damage_dealt"],
                "reason": "damage_dealt is not mapped.",
            }
        )

    # 7. Shooting Accuracy
    missing_acc = _has_cols(df, ["shots_hit", "shots_fired"])
    if not missing_acc:
        valid = df[["shots_hit", "shots_fired"]].dropna()
        fired = float(valid["shots_fired"].sum())
        hit = float(valid["shots_hit"].sum())
        if fired > 0:
            acc = round((hit / fired) * 100, 1)
            results.append(
                {
                    "id": "accuracy",
                    "name": "Accuracy",
                    "description": "shots_hit / shots_fired × 100.",
                    "state": "available",
                    "value": acc,
                    "formatted": f"{acc:.1f}%",
                    "sublabel": f"{int(hit):,} / {int(fired):,} shots",
                    "required_fields": ["shots_hit", "shots_fired"],
                    "missing_fields": [],
                    "reason": None,
                }
            )
    elif "accuracy" in df.columns and not df["accuracy"].dropna().empty:
        acc_mean = round(float(df["accuracy"].dropna().mean()), 1)
        results.append(
            {
                "id": "accuracy",
                "name": "Accuracy",
                "description": "Mean precomputed accuracy %.",
                "state": "available",
                "value": acc_mean,
                "formatted": f"{acc_mean:.1f}%",
                "sublabel": f"n={len(df['accuracy'].dropna())}",
                "required_fields": ["accuracy"],
                "missing_fields": [],
                "reason": None,
            }
        )

    # 8. Match Duration
    if "match_duration" in df.columns and not df["match_duration"].dropna().empty:
        dur = df["match_duration"].dropna()
        mean_dur = float(dur.mean())
        unit_label = "sec" if duration_unit == "seconds" else "min"
        results.append(
            {
                "id": "avg_duration",
                "name": "Avg Duration",
                "description": f"Mean match duration ({unit_label}).",
                "state": "available",
                "value": round(mean_dur, 1),
                "formatted": f"{mean_dur:.1f} {unit_label}",
                "sublabel": f"n={len(dur)} matches",
                "required_fields": ["match_duration"],
                "missing_fields": [],
                "reason": None,
            }
        )

    # 9. Game-specific optional metrics (VALORANT-only)
    game_specific = [
        ("valorant", "rating", "Avg ACS / Rating", "Mean combat rating / ACS."),
    ]
    for g_id, col, label, desc in game_specific:
        if game_id == g_id and col in df.columns and not df[col].dropna().empty:
            vals = df[col].dropna()
            m_val = round(float(vals.mean()), 1)
            results.append(
                {
                    "id": col,
                    "name": label,
                    "description": desc,
                    "state": "available",
                    "value": m_val,
                    "formatted": f"{m_val:,.1f}",
                    "sublabel": f"n={len(vals)}",
                    "required_fields": [col],
                    "missing_fields": [],
                    "reason": None,
                }
            )

    return results
