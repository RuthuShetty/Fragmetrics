"""Descriptive analytics, SciPy/Statsmodels hypothesis tests, and rule-based non-causal insights."""

from typing import Any, Dict, List, Optional
import numpy as np
import pandas as pd
from scipy import stats
from app.core.store import DatasetRecord
from app.data.character_registry import resolve_character
from app.services.analytics.character_analytics import compute_character_analytics
from app.services.metrics.registry import calculate_metric_registry


FILTERABLE_COLUMNS = [
    ("map_name", "map"),
    ("game_mode", "mode"),
    ("team_name", "team"),
    ("player_name", "player"),
    ("weapon_name", "weapon"),
    ("rank", "rank"),
    ("patch_version", "patch"),
    ("agent", "agent"),
    ("champion", "champion"),
    ("hero", "hero"),
]


def _safe_kd(kills: float, deaths: float) -> Optional[float]:
    if deaths <= 0:
        return None
    return round(kills / deaths, 2)


def build_analytics_payload(
    record: DatasetRecord,
    filters: Optional[Dict[str, List[str]]] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> Dict[str, Any]:
    df = record.clean_df if record.clean_df is not None else record.raw_df.copy()

    # Available filter dimensions from full dataset
    available_filters: Dict[str, List[str]] = {}
    for col, key in FILTERABLE_COLUMNS:
        if col in df.columns:
            vals = sorted({str(v) for v in df[col].dropna().tolist() if str(v).strip() != ""})
            if vals:
                available_filters[key] = vals[:200]

    date_range: Dict[str, Optional[str]] = {"min": None, "max": None}
    if "match_date" in df.columns:
        valid_dates = df["match_date"].dropna()
        if not valid_dates.empty:
            date_range["min"] = valid_dates.min().strftime("%Y-%m-%d")
            date_range["max"] = valid_dates.max().strftime("%Y-%m-%d")

    # Apply active filters
    filtered = df.copy()
    if filters:
        key_to_col = {key: col for col, key in FILTERABLE_COLUMNS}
        for key, selected in filters.items():
            col = key_to_col.get(key)
            if col and col in filtered.columns and selected:
                filtered = filtered[filtered[col].astype(str).isin(selected)]

    if "match_date" in filtered.columns:
        if date_from:
            dt_from = pd.to_datetime(date_from, errors="coerce")
            if pd.notna(dt_from):
                filtered = filtered[filtered["match_date"] >= dt_from]
        if date_to:
            dt_to = pd.to_datetime(date_to, errors="coerce")
            if pd.notna(dt_to):
                filtered = filtered[filtered["match_date"] <= dt_to]

    metrics = calculate_metric_registry(
        filtered,
        game_id=record.confirmed_game,
        headshot_denominator=record.headshot_denominator,
        duration_unit=record.duration_unit,
    )

    sections = {
        "matches": bool(
            {"match_id", "match_date", "match_result", "map_name", "match_duration"}
            & set(filtered.columns)
        ),
        "players": bool(
            ({"player_name", "player_id"} & set(filtered.columns))
            and ({"kills", "deaths", "assists", "damage_dealt", "rating"} & set(filtered.columns))
        ),
        "weapons": "weapon_name" in filtered.columns and not filtered["weapon_name"].dropna().empty,
        "maps": "map_name" in filtered.columns and not filtered["map_name"].dropna().empty,
        "teams": "team_name" in filtered.columns and not filtered["team_name"].dropna().empty,
        "rounds_events": record.confirmed_grain in {"round", "event"}
        or bool({"round_number", "event_type"} & set(filtered.columns)),
    }

    charts = _build_charts(filtered, record.confirmed_game)
    insights = _generate_insights(filtered, record.confirmed_game)
    stat_tests = _run_statistical_tests(filtered)
    character_analytics = compute_character_analytics(
        filtered,
        game_id=record.confirmed_game,
        duration_unit=record.duration_unit,
    )
    performance_intelligence = _build_performance_intelligence(
        filtered,
        metrics=metrics,
        headshot_denominator=record.headshot_denominator,
        character_analytics=character_analytics,
    )

    # Data quality completeness across mapped canonical fields
    canonical_cols = [c for c in df.columns if not c.startswith("raw__")]
    completeness_pct = 0.0
    if canonical_cols and len(df) > 0:
        completeness_pct = round(
            float(df[canonical_cols].notna().mean().mean()) * 100, 1
        )

    return {
        "dataset_id": record.dataset_id,
        "game_id": record.confirmed_game,
        "grain": record.confirmed_grain,
        "row_count": len(df),
        "filtered_row_count": len(filtered),
        "available_filters": available_filters,
        "date_range": date_range,
        "metrics": metrics,
        "sections_available": sections,
        "charts": charts,
        "insights": insights,
        "statistical_tests": stat_tests,
        "character_analytics": character_analytics,
        "performance_intelligence": performance_intelligence,
        "data_quality": {
            "completeness_pct": completeness_pct,
            "duplicate_rows": record.duplicate_row_count,
            "columns": record.columns_profile,
            "mappings": record.confirmed_mappings,
            "cleaning_summary": record.cleaning_summary,
            "warnings": record.validation_warnings,
        },
    }


def _build_charts(df: pd.DataFrame, game_id: str) -> Dict[str, Any]:
    charts: Dict[str, Any] = {
        "trend": None,
        "outcomes": None,
        "maps": None,
        "weapons": None,
        "players": None,
        "teams": None,
        "matches": None,
        "rounds": None,
        "distribution": None,
    }
    if df.empty:
        return charts

    # 1. Trend over time
    if "match_date" in df.columns and not df["match_date"].dropna().empty:
        dated = df.dropna(subset=["match_date"]).copy()
        dated["day"] = dated["match_date"].dt.strftime("%Y-%m-%d")
        if "match_result" in dated.columns and dated["match_result"].isin(["Win", "Loss"]).any():
            decided = dated[dated["match_result"].isin(["Win", "Loss"])].copy()
            decided["is_win"] = (decided["match_result"] == "Win").astype(float) * 100.0
            grouped = decided.groupby("day", sort=True)["is_win"].mean().round(1)
            rolling = grouped.rolling(window=min(7, len(grouped)), min_periods=1).mean().round(1)
            charts["trend"] = {
                "labels": grouped.index.tolist(),
                "values": grouped.values.tolist(),
                "secondary": rolling.values.tolist(),
                "label": "Win Rate %",
                "secondary_label": "Rolling Trend",
            }
        elif "kills" in dated.columns:
            grouped = dated.groupby("day", sort=True)["kills"].mean().round(2)
            rolling = grouped.rolling(window=min(7, len(grouped)), min_periods=1).mean().round(2)
            charts["trend"] = {
                "labels": grouped.index.tolist(),
                "values": grouped.values.tolist(),
                "secondary": rolling.values.tolist(),
                "label": "Avg Kills",
                "secondary_label": "Rolling Avg",
            }
        else:
            grouped = dated.groupby("day", sort=True).size()
            charts["trend"] = {
                "labels": grouped.index.tolist(),
                "values": grouped.values.tolist(),
                "label": "Record Count",
            }

    # 2. Outcomes distribution
    if "match_result" in df.columns and not df["match_result"].dropna().empty:
        vc = df["match_result"].dropna().value_counts()
        charts["outcomes"] = {
            "labels": vc.index.tolist(),
            "counts": [int(x) for x in vc.values.tolist()],
        }

    # 3. Map performance
    if "map_name" in df.columns and not df["map_name"].dropna().empty:
        map_rows = []
        for map_name, grp in df.groupby("map_name"):
            wr = None
            if "match_result" in grp.columns:
                dec = grp[grp["match_result"].isin(["Win", "Loss"])]
                if len(dec) > 0:
                    wr = round(float((dec["match_result"] == "Win").mean()) * 100, 1)
            kd = None
            if "kills" in grp.columns and "deaths" in grp.columns:
                k = float(grp["kills"].dropna().sum())
                d = float(grp["deaths"].dropna().sum())
                kd = _safe_kd(k, d)
            map_rows.append(
                {
                    "name": str(map_name),
                    "matches": int(len(grp)),
                    "win_rate": wr,
                    "avg_kd": kd,
                }
            )
        map_rows.sort(key=lambda r: r["matches"], reverse=True)
        charts["maps"] = map_rows[:12]

    # 4. Weapon analytics
    if "weapon_name" in df.columns and not df["weapon_name"].dropna().empty:
        weapon_rows = []
        for wname, grp in df.groupby("weapon_name"):
            kills = int(grp["kills"].dropna().sum()) if "kills" in grp.columns else int(len(grp))
            dmg = round(float(grp["damage_dealt"].dropna().mean()), 1) if "damage_dealt" in grp.columns and not grp["damage_dealt"].dropna().empty else None
            hs = round(float(grp["headshot_rate"].dropna().mean()), 1) if "headshot_rate" in grp.columns and not grp["headshot_rate"].dropna().empty else None
            weapon_rows.append(
                {
                    "name": str(wname),
                    "kills": kills,
                    "damage": dmg,
                    "usage": int(len(grp)),
                    "headshot_rate": hs,
                }
            )
        weapon_rows.sort(key=lambda r: r["kills"], reverse=True)
        charts["weapons"] = weapon_rows[:15]

    # 5. Player leaderboard
    player_col = "player_name" if "player_name" in df.columns else ("player_id" if "player_id" in df.columns else None)
    if player_col and not df[player_col].dropna().empty:
        p_rows = []
        for pname, grp in df.groupby(player_col):
            k = float(grp["kills"].dropna().sum()) if "kills" in grp.columns else 0.0
            d = float(grp["deaths"].dropna().sum()) if "deaths" in grp.columns else 0.0
            a = float(grp["assists"].dropna().sum()) if "assists" in grp.columns else 0.0
            wr = None
            if "match_result" in grp.columns:
                dec = grp[grp["match_result"].isin(["Win", "Loss"])]
                if len(dec) > 0:
                    wr = round(float((dec["match_result"] == "Win").mean()) * 100, 1)
            avg_dmg = round(float(grp["damage_dealt"].dropna().mean()), 1) if "damage_dealt" in grp.columns and not grp["damage_dealt"].dropna().empty else None
            p_rows.append(
                {
                    "player": str(pname),
                    "matches": int(len(grp)),
                    "kills": int(k) if "kills" in grp.columns else None,
                    "deaths": int(d) if "deaths" in grp.columns else None,
                    "assists": int(a) if "assists" in grp.columns else None,
                    "kd": _safe_kd(k, d) if {"kills", "deaths"} <= set(grp.columns) else None,
                    "kda": round((k + a) / d, 2) if ({"kills", "deaths", "assists"} <= set(grp.columns) and d > 0) else None,
                    "avg_damage": avg_dmg,
                    "win_rate": wr,
                    "team": str(grp["team_name"].dropna().iloc[0]) if "team_name" in grp.columns and not grp["team_name"].dropna().empty else None,
                }
            )
        p_rows.sort(key=lambda r: (r["kd"] or 0, r["matches"]), reverse=True)
        charts["players"] = p_rows[:300]

    # 6. Team breakdown
    if "team_name" in df.columns and not df["team_name"].dropna().empty:
        t_rows = []
        for tname, grp in df.groupby("team_name"):
            wr = None
            if "match_result" in grp.columns:
                dec = grp[grp["match_result"].isin(["Win", "Loss"])]
                if len(dec) > 0:
                    wr = round(float((dec["match_result"] == "Win").mean()) * 100, 1)
            kd = None
            if {"kills", "deaths"} <= set(grp.columns):
                kd = _safe_kd(float(grp["kills"].dropna().sum()), float(grp["deaths"].dropna().sum()))
            t_rows.append({"team": str(tname), "records": int(len(grp)), "win_rate": wr, "kd": kd})
        t_rows.sort(key=lambda r: r["records"], reverse=True)
        charts["teams"] = t_rows[:100]

    # 7. Match list (up to 2500 rows for full client pagination without silent 25-row loss)
    match_cols = [
        c
        for c in [
            "match_id",
            "match_date",
            "map_name",
            "agent",
            "game_mode",
            "match_result",
            "player_name",
            "team_name",
            "kills",
            "deaths",
            "assists",
            "rating",
            "damage_dealt",
            "headshot_rate",
            "rounds_played",
            "first_kills",
            "first_deaths",
            "match_duration",
        ]
        if c in df.columns
    ]
    if match_cols:
        sample = df[match_cols].head(2500).copy()
        if "match_date" in sample.columns:
            sample["match_date"] = sample["match_date"].dt.strftime("%Y-%m-%d")
        if "kills" in sample.columns and "deaths" in sample.columns:
            k_ser = pd.to_numeric(sample["kills"], errors="coerce")
            d_ser = pd.to_numeric(sample["deaths"], errors="coerce")
            sample["kd_ratio"] = np.where(d_ser > 0, (k_ser / d_ser).round(2), np.where(k_ser.notna() & (d_ser == 0), k_ser, np.nan))
        if "rating" in sample.columns:
            sample = sample.rename(columns={"rating": "acs"})
        charts["matches"] = sample.where(pd.notna(sample), None).to_dict(orient="records")
        charts["total_match_rows"] = int(len(df))

    # 8. Rounds / events table
    round_cols = [c for c in ["match_id", "round_number", "event_timestamp", "event_type", "player_name", "weapon_name", "match_result", "map_name"] if c in df.columns]
    if {"round_number", "event_type"} & set(df.columns) and round_cols:
        rsample = df[round_cols].head(1000).copy()
        charts["rounds"] = rsample.where(pd.notna(rsample), None).to_dict(orient="records")

    # 9. Distribution histogram (kills or damage_dealt)
    dist_col = "kills" if "kills" in df.columns and not df["kills"].dropna().empty else (
        "damage_dealt" if "damage_dealt" in df.columns and not df["damage_dealt"].dropna().empty else None
    )
    if dist_col:
        vals = df[dist_col].dropna().astype(float)
        if len(vals) >= 3:
            counts, edges = np.histogram(vals, bins=min(10, max(4, int(np.sqrt(len(vals))))))
            bins = [f"{edges[i]:.0f}-{edges[i+1]:.0f}" for i in range(len(counts))]
            charts["distribution"] = {
                "bins": bins,
                "counts": [int(c) for c in counts],
                "metric_label": dist_col,
            }

    return charts


def _generate_insights(df: pd.DataFrame, game_id: str) -> List[Dict[str, Any]]:
    insights: List[Dict[str, Any]] = []
    if df.empty:
        return insights

    if "map_name" in df.columns and "match_result" in df.columns:
        dec = df[df["match_result"].isin(["Win", "Loss"])].dropna(subset=["map_name"])
        if not dec.empty:
            grouped = dec.groupby("map_name").agg(
                n=("match_result", "count"),
                wr=("match_result", lambda s: float((s == "Win").mean()) * 100),
            )
            eligible = grouped[grouped["n"] >= 3]
            if not eligible.empty:
                best_map = eligible["wr"].idxmax()
                best_row = eligible.loc[best_map]
                insights.append(
                    {
                        "title": f"Highest Observed Win Rate Map: {best_map}",
                        "observation": f"{best_map} has a {best_row['wr']:.1f}% observed win rate across {int(best_row['n'])} decided records.",
                        "metric": "Win Rate",
                        "sample_size": int(best_row["n"]),
                        "caveat": "Observational pattern only; sample size and opponent/team context are not controlled.",
                    }
                )

    if "weapon_name" in df.columns and "kills" in df.columns:
        w = df.dropna(subset=["weapon_name", "kills"]).groupby("weapon_name")["kills"].agg(["sum", "count"])
        if not w.empty:
            top_w = w["sum"].idxmax()
            insights.append(
                {
                    "title": f"Top Frag Contributor: {top_w}",
                    "observation": f"{top_w} accounts for {int(w.loc[top_w, 'sum']):,} kills across {int(w.loc[top_w, 'count'])} records.",
                    "metric": "Kills",
                    "sample_size": int(w.loc[top_w, "count"]),
                    "caveat": "Higher total kills may reflect higher usage frequency rather than per-shot efficiency.",
                }
            )

    player_col = "player_name" if "player_name" in df.columns else None
    if player_col and {"kills", "deaths"} <= set(df.columns):
        p = df.dropna(subset=[player_col, "kills", "deaths"]).groupby(player_col).agg(
            n=("kills", "count"),
            k=("kills", "sum"),
            d=("deaths", "sum"),
        )
        p = p[(p["n"] >= 3) & (p["d"] > 0)].copy()
        if not p.empty:
            p["kd"] = p["k"] / p["d"]
            top_p = p["kd"].idxmax()
            insights.append(
                {
                    "title": f"Highest Observed K/D (n≥3): {top_p}",
                    "observation": f"{top_p} recorded a {p.loc[top_p, 'kd']:.2f} K/D ({int(p.loc[top_p, 'k'])}/{int(p.loc[top_p, 'd'])}) over {int(p.loc[top_p, 'n'])} records.",
                    "metric": "K/D Ratio",
                    "sample_size": int(p.loc[top_p, "n"]),
                    "caveat": "Minimum threshold n≥3 applied; role and lobby MMR differences are uncontrolled.",
                }
            )

    if "kills" in df.columns and len(df["kills"].dropna()) >= 5:
        k_vals = df["kills"].dropna().astype(float)
        insights.append(
            {
                "title": "Elimination Spread & Consistency",
                "observation": f"Kills span median {k_vals.median():.1f} (IQR {k_vals.quantile(0.25):.1f}–{k_vals.quantile(0.75):.1f}, std {k_vals.std(ddof=1):.1f}).",
                "metric": "Kills",
                "sample_size": int(len(k_vals)),
                "caveat": f"Descriptive summary for active {game_id.upper()} slice.",
            }
        )

    return insights


def _run_statistical_tests(df: pd.DataFrame) -> List[Dict[str, Any]]:
    tests: List[Dict[str, Any]] = []
    if len(df) < 10:
        return tests

    # 1. Welch's t-test: Kills in Wins vs Losses
    if "match_result" in df.columns and "kills" in df.columns:
        sub = df[df["match_result"].isin(["Win", "Loss"])].dropna(subset=["kills"])
        wins = sub[sub["match_result"] == "Win"]["kills"].astype(float)
        losses = sub[sub["match_result"] == "Loss"]["kills"].astype(float)
        if len(wins) >= 5 and len(losses) >= 5 and wins.std() > 0 and losses.std() > 0:
            stat, pval = stats.ttest_ind(wins, losses, equal_var=False)
            tests.append(
                {
                    "question": "Do kills differ between Wins and Losses?",
                    "test_name": "Welch's t-test",
                    "null_hypothesis": "Mean kills in Wins equals mean kills in Losses.",
                    "sample_size": int(len(wins) + len(losses)),
                    "statistic": round(float(stat), 3),
                    "p_value": round(float(pval), 4),
                    "interpretation": (
                        f"Statistically significant difference observed (Win mean {wins.mean():.2f} vs Loss mean {losses.mean():.2f}, p={pval:.4f})."
                        if pval < 0.05
                        else f"No statistically significant difference at α=0.05 (Win mean {wins.mean():.2f} vs Loss mean {losses.mean():.2f}, p={pval:.4f})."
                    ),
                    "caution": "Association only — higher kills in wins does not prove kills alone caused the win.",
                }
            )

    # 2. Spearman correlation: Kills vs Damage Dealt
    if {"kills", "damage_dealt"} <= set(df.columns):
        sub = df[["kills", "damage_dealt"]].dropna().astype(float)
        if len(sub) >= 10 and sub["kills"].nunique() > 2 and sub["damage_dealt"].nunique() > 2:
            rho, pval = stats.spearmanr(sub["kills"], sub["damage_dealt"])
            tests.append(
                {
                    "question": "Are kills and damage dealt correlated?",
                    "test_name": "Spearman rank correlation",
                    "null_hypothesis": "Monotonic correlation between kills and damage_dealt is 0.",
                    "sample_size": int(len(sub)),
                    "statistic": round(float(rho), 3),
                    "p_value": round(float(pval), 4),
                    "interpretation": f"Spearman ρ = {rho:.3f} (p={pval:.4f}).",
                    "caution": "Correlation is not causation; match duration confounds raw totals.",
                }
            )

    return tests


def _compute_hs_series(df: pd.DataFrame, hs_denom: Optional[str]) -> Optional[pd.Series]:
    if "headshot_rate" in df.columns and not df["headshot_rate"].dropna().empty:
        return pd.to_numeric(df["headshot_rate"], errors="coerce")
    if "headshots" in df.columns and hs_denom == "shots_hit" and "shots_hit" in df.columns:
        hits = pd.to_numeric(df["shots_hit"], errors="coerce")
        hs = pd.to_numeric(df["headshots"], errors="coerce")
        return (hs / hits.where(hits > 0)) * 100.0
    if "headshots" in df.columns and hs_denom == "kills" and "kills" in df.columns:
        k = pd.to_numeric(df["kills"], errors="coerce")
        hs = pd.to_numeric(df["headshots"], errors="coerce")
        return (hs / k.where(k > 0)) * 100.0
    return None


def _build_performance_intelligence(
    df: pd.DataFrame,
    *,
    metrics: List[Dict[str, Any]],
    headshot_denominator: Optional[str],
    character_analytics: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Compute personal VALORANT trends, agent/map intelligence, consistency, and insights."""
    if df.empty:
        return {
            "available": False,
            "personal_summary": {},
            "trends": None,
            "agent_intelligence": {"available": False, "agents": []},
            "map_intelligence": {"available": False, "maps": []},
            "consistency": {"available": False},
            "intelligence_insights": [],
        }

    char_meta_map: Dict[str, Dict[str, Any]] = {}
    for ch in (character_analytics or {}).get("characters", []):
        for key in [ch.get("name"), ch.get("raw_name")]:
            if key:
                char_meta_map[str(key).strip().lower()] = {
                    "image_url": ch.get("image_url"),
                    "role": ch.get("role"),
                }

    ordered = df.copy()
    if "match_date" in ordered.columns and ordered["match_date"].notna().any():
        ordered = ordered.sort_values("match_date", kind="stable").reset_index(drop=True)
    else:
        ordered = ordered.reset_index(drop=True)

    ordered["_kills"] = pd.to_numeric(ordered["kills"], errors="coerce") if "kills" in ordered.columns else np.nan
    ordered["_deaths"] = pd.to_numeric(ordered["deaths"], errors="coerce") if "deaths" in ordered.columns else np.nan
    ordered["_assists"] = pd.to_numeric(ordered["assists"], errors="coerce") if "assists" in ordered.columns else np.nan
    ordered["_dmg"] = pd.to_numeric(ordered["damage_dealt"], errors="coerce") if "damage_dealt" in ordered.columns else np.nan
    ordered["_acs"] = pd.to_numeric(ordered["rating"], errors="coerce") if "rating" in ordered.columns else np.nan
    hs_ser = _compute_hs_series(ordered, headshot_denominator)
    ordered["_hs"] = hs_ser if hs_ser is not None else np.nan

    # Match-level K/D & KDA (only valid when deaths > 0)
    ordered["_kd"] = np.where(
        ordered["_deaths"] > 0,
        ordered["_kills"] / ordered["_deaths"],
        np.where(ordered["_kills"].notna() & (ordered["_deaths"] == 0), ordered["_kills"], np.nan),
    )
    ordered["_kda"] = np.where(
        (ordered["_deaths"] > 0) & ordered["_assists"].notna(),
        (ordered["_kills"] + ordered["_assists"]) / ordered["_deaths"],
        np.nan,
    )

    wins = int((ordered["match_result"] == "Win").sum()) if "match_result" in ordered.columns else 0
    losses = int((ordered["match_result"] == "Loss").sum()) if "match_result" in ordered.columns else 0
    decided = wins + losses
    win_rate = round((wins / decided) * 100.0, 1) if decided > 0 else None

    tot_k = int(ordered["_kills"].dropna().sum()) if ordered["_kills"].notna().any() else None
    tot_d = int(ordered["_deaths"].dropna().sum()) if ordered["_deaths"].notna().any() else None
    tot_a = int(ordered["_assists"].dropna().sum()) if ordered["_assists"].notna().any() else None
    kd_zero_deaths = bool(tot_k is not None and tot_d is not None and tot_d == 0)
    overall_kd = round(tot_k / tot_d, 2) if (tot_k is not None and tot_d is not None and tot_d > 0) else None
    if kd_zero_deaths:
        kd_note = f"Total kills ({tot_k}) with 0 recorded deaths across {len(ordered)} match(es); division by zero safely avoided."
    elif overall_kd is not None:
        kd_note = f"Total Kills ({tot_k}) / Total Deaths ({tot_d}) across {len(ordered)} match(es)."
    else:
        kd_note = "Kills and deaths columns required to compute ratio of totals."
    overall_kda = round((tot_k + tot_a) / tot_d, 2) if (tot_k is not None and tot_a is not None and tot_d and tot_d > 0) else None
    avg_kills = round(float(ordered["_kills"].dropna().mean()), 2) if ordered["_kills"].notna().any() else None
    avg_dmg = round(float(ordered["_dmg"].dropna().mean()), 1) if ordered["_dmg"].notna().any() else None
    avg_acs = round(float(ordered["_acs"].dropna().mean()), 1) if ordered["_acs"].notna().any() else None
    avg_hs = round(float(ordered["_hs"].dropna().mean()), 1) if ordered["_hs"].notna().any() else None

    # Best and worst match by K/D (or Kills fallback)
    best_match = None
    worst_match = None
    score_col = "_kd" if ordered["_kd"].notna().any() else ("_kills" if ordered["_kills"].notna().any() else None)
    if score_col:
        valid_idx = ordered[ordered[score_col].notna()].index
        if len(valid_idx) > 0:
            bi = ordered.loc[valid_idx, score_col].idxmax()
            wi = ordered.loc[valid_idx, score_col].idxmin()

            def _row_brief(i: Any) -> Dict[str, Any]:
                r = ordered.loc[i]
                dt = r.get("match_date")
                dt_str = dt.strftime("%Y-%m-%d") if isinstance(dt, pd.Timestamp) and pd.notna(dt) else None
                raw_ag = r.get("agent")
                reg_ag = resolve_character("valorant", str(raw_ag)) if pd.notna(raw_ag) else None
                return {
                    "match_id": None if pd.isna(r.get("match_id")) else str(r.get("match_id")),
                    "date": dt_str,
                    "map": None if pd.isna(r.get("map_name")) else str(r.get("map_name")),
                    "agent": reg_ag["name"] if reg_ag else None,
                    "result": None if pd.isna(r.get("match_result")) else str(r.get("match_result")),
                    "kills": None if pd.isna(r["_kills"]) else int(r["_kills"]),
                    "deaths": None if pd.isna(r["_deaths"]) else int(r["_deaths"]),
                    "assists": None if pd.isna(r["_assists"]) else int(r["_assists"]),
                    "kd": None if pd.isna(r["_kd"]) else round(float(r["_kd"]), 2),
                }

            best_match = _row_brief(bi)
            worst_match = _row_brief(wi)

    # Trends (match-aggregated when multiple rows share one match_id so lines never become jagged vertical spikes)
    unique_matches = (
        int(ordered["match_id"].dropna().nunique())
        if "match_id" in ordered.columns and ordered["match_id"].notna().any()
        else int(len(ordered))
    )
    if "match_id" in ordered.columns and ordered["match_id"].notna().any() and unique_matches < len(ordered):
        agg_rows: List[Dict[str, Any]] = []
        for mid, grp in ordered.groupby("match_id", sort=False, dropna=False):
            k_v = float(grp["_kills"].dropna().sum()) if grp["_kills"].notna().any() else np.nan
            d_v = float(grp["_deaths"].dropna().sum()) if grp["_deaths"].notna().any() else np.nan
            a_v = float(grp["_assists"].dropna().sum()) if grp["_assists"].notna().any() else np.nan
            dmg_v = float(grp["_dmg"].dropna().mean()) if grp["_dmg"].notna().any() else np.nan
            hs_v = float(grp["_hs"].dropna().mean()) if grp["_hs"].notna().any() else np.nan
            kd_v = (k_v / d_v) if (pd.notna(k_v) and pd.notna(d_v) and d_v > 0) else (k_v if (pd.notna(k_v) and pd.notna(d_v) and d_v == 0) else np.nan)
            kda_v = ((k_v + a_v) / d_v) if (pd.notna(k_v) and pd.notna(a_v) and pd.notna(d_v) and d_v > 0) else np.nan
            dt_ser = grp["match_date"].dropna() if "match_date" in grp.columns else pd.Series(dtype="datetime64[ns]")
            dt_first = dt_ser.iloc[0] if not dt_ser.empty else pd.NaT
            res_first = None
            if "match_result" in grp.columns:
                uniq_res = grp["match_result"].dropna().unique().tolist()
                if len(uniq_res) == 1:
                    res_first = uniq_res[0]
            agg_rows.append(
                {
                    "match_id": mid,
                    "match_date": dt_first,
                    "match_result": res_first,
                    "_kills": k_v,
                    "_deaths": d_v,
                    "_assists": a_v,
                    "_dmg": dmg_v,
                    "_hs": hs_v,
                    "_kd": kd_v,
                    "_kda": kda_v,
                }
            )
        trend_df = pd.DataFrame(agg_rows).reset_index(drop=True)
    else:
        trend_df = ordered.reset_index(drop=True)

    labels: List[str] = []
    dates: List[Optional[str]] = []
    for i, r in trend_df.iterrows():
        dt = r.get("match_date")
        if isinstance(dt, pd.Timestamp) and pd.notna(dt):
            dates.append(dt.strftime("%Y-%m-%d"))
            labels.append(f"M{i+1} ({dt.strftime('%m-%d')})")
        elif pd.notna(r.get("match_id")):
            dates.append(None)
            labels.append(str(r.get("match_id")))
        else:
            dates.append(None)
            labels.append(f"M{i+1}")

    kd_list = [None if pd.isna(v) else round(float(v), 2) for v in trend_df["_kd"]]
    kda_list = [None if pd.isna(v) else round(float(v), 2) for v in trend_df["_kda"]]
    kills_list = [None if pd.isna(v) else round(float(v), 1) for v in trend_df["_kills"]]
    deaths_list = [None if pd.isna(v) else round(float(v), 1) for v in trend_df["_deaths"]]
    dmg_list = [None if pd.isna(v) else round(float(v), 1) for v in trend_df["_dmg"]]
    hs_list = [None if pd.isna(v) else round(float(v), 1) for v in trend_df["_hs"]]

    win_rate_rolling: List[Optional[float]] = []
    if "match_result" in trend_df.columns:
        wr_binary = trend_df["match_result"].apply(lambda x: 100.0 if x == "Win" else (0.0 if x == "Loss" else np.nan))
        wr_roll = wr_binary.rolling(window=min(5, max(1, len(trend_df))), min_periods=1).mean()
        win_rate_rolling = [None if pd.isna(v) else round(float(v), 1) for v in wr_roll]

    kd_roll_3 = [None if pd.isna(v) else round(float(v), 2) for v in trend_df["_kd"].rolling(window=3, min_periods=1).mean()]
    kd_roll_5 = [None if pd.isna(v) else round(float(v), 2) for v in trend_df["_kd"].rolling(window=5, min_periods=1).mean()]

    # Agent Intelligence (strictly verified VALORANT agents only — never tournaments/events)
    agent_rows: List[Dict[str, Any]] = []
    unrecognised_agents: List[str] = []
    excluded_agent_records = 0
    if "agent" in ordered.columns and not ordered["agent"].dropna().empty:
        verified_agent_groups: Dict[str, List[pd.DataFrame]] = {}
        verified_agent_records = 0
        for ag_name, grp in ordered.dropna(subset=["agent"]).groupby("agent"):
            reg = resolve_character("valorant", str(ag_name))
            if not reg:
                unrecognised_agents.append(str(ag_name))
                excluded_agent_records += int(len(grp))
                continue
            canon_name = reg["name"]
            verified_agent_groups.setdefault(canon_name, []).append(grp)
            verified_agent_records += int(len(grp))

        for canon_name, parts in verified_agent_groups.items():
            grp = pd.concat(parts, ignore_index=True)
            n = int(len(grp))
            dec = grp[grp["match_result"].isin(["Win", "Loss"])] if "match_result" in grp.columns else grp.iloc[0:0]
            w_cnt = int((dec["match_result"] == "Win").sum()) if len(dec) > 0 else 0
            ag_wr = round((w_cnt / len(dec)) * 100.0, 1) if len(dec) > 0 else None
            k_sum = float(grp["_kills"].dropna().sum())
            d_sum = float(grp["_deaths"].dropna().sum())
            a_sum = float(grp["_assists"].dropna().sum())
            ag_kd = round(k_sum / d_sum, 2) if d_sum > 0 else None
            ag_kda = round((k_sum + a_sum) / d_sum, 2) if (d_sum > 0 and grp["_assists"].notna().any()) else None
            ag_kills = round(float(grp["_kills"].dropna().mean()), 1) if grp["_kills"].notna().any() else None
            ag_deaths = round(float(grp["_deaths"].dropna().mean()), 1) if grp["_deaths"].notna().any() else None
            ag_dmg = round(float(grp["_dmg"].dropna().mean()), 1) if grp["_dmg"].notna().any() else None
            ag_acs = round(float(grp["_acs"].dropna().mean()), 1) if grp["_acs"].notna().any() else None
            ag_std = round(float(grp["_kd"].dropna().std(ddof=1)), 2) if grp["_kd"].dropna().shape[0] >= 2 else None
            ag_meta = char_meta_map.get(canon_name.strip().lower(), {})

            # Chronological match trend points for this agent (strictly from real/demo observations)
            ag_points: List[Dict[str, Any]] = []
            for p_idx, (_, pr) in enumerate(grp.iterrows()):
                dt_v = pr.get("match_date")
                dt_s = dt_v.strftime("%Y-%m-%d") if isinstance(dt_v, pd.Timestamp) and pd.notna(dt_v) else None
                mid_s = None if pd.isna(pr.get("match_id")) else str(pr.get("match_id"))
                lbl_s = f"M{p_idx + 1} ({dt_s[5:]})" if dt_s else (mid_s or f"M{p_idx + 1}")
                ag_points.append(
                    {
                        "label": lbl_s,
                        "date": dt_s,
                        "match_id": mid_s,
                        "map": None if pd.isna(pr.get("map_name")) else str(pr.get("map_name")),
                        "result": None if pd.isna(pr.get("match_result")) else str(pr.get("match_result")),
                        "kd": None if pd.isna(pr.get("_kd")) else round(float(pr["_kd"]), 2),
                        "acs": None if pd.isna(pr.get("_acs")) else round(float(pr["_acs"]), 1),
                        "kills": None if pd.isna(pr.get("_kills")) else int(pr["_kills"]),
                        "deaths": None if pd.isna(pr.get("_deaths")) else int(pr["_deaths"]),
                    }
                )

            agent_rows.append(
                {
                    "agent": canon_name,
                    "role": ag_meta.get("role"),
                    "image_url": ag_meta.get("image_url"),
                    "matches": n,
                    "usage_pct": round((n / verified_agent_records) * 100.0, 1) if verified_agent_records > 0 else 0.0,
                    "wins": w_cnt,
                    "win_rate": ag_wr,
                    "avg_kd": ag_kd,
                    "avg_kda": ag_kda,
                    "avg_acs": ag_acs,
                    "avg_kills": ag_kills,
                    "avg_deaths": ag_deaths,
                    "avg_damage": ag_dmg,
                    "kd_std": ag_std,
                    "trend_points": ag_points[:120],
                }
            )
        agent_rows.sort(key=lambda r: (r["matches"], r["avg_kd"] or 0), reverse=True)

    most_played_agent = agent_rows[0]["agent"] if agent_rows else None
    min_agent_req = 2 if len(ordered) >= 4 else 1
    best_agent_pool = [a for a in agent_rows if a["matches"] >= min_agent_req and a["avg_kd"] is not None]
    best_agent = None
    best_agent_detail = None
    if best_agent_pool:
        ba = max(
            best_agent_pool,
            key=lambda r: (
                r["avg_kd"] or 0,
                r["win_rate"] if r["win_rate"] is not None else -1,
                r["avg_damage"] if r["avg_damage"] is not None else -1,
            ),
        )
        best_agent = ba["agent"]
        best_agent_detail = {
            **ba,
            "qualified": True,
            "min_required": min_agent_req,
            "ranking_method": "Ranked by Agent K/D (total kills/deaths), Win Rate tiebreak, with minimum match threshold.",
            "qualification_note": f"Meets minimum sample ({ba['matches']} matches >= {min_agent_req} required).",
        }
    elif agent_rows:
        fallback_ag = max(agent_rows, key=lambda r: (r["matches"], r["avg_kd"] or 0))
        best_agent_detail = {
            **fallback_ag,
            "qualified": False,
            "min_required": min_agent_req,
            "ranking_method": "Minimum sample threshold not met; ranked by highest matches & K/D.",
            "qualification_note": f"Insufficient sample (no agent has >= {min_agent_req} matches; showing candidate with n={fallback_ag['matches']}).",
        }

    # Map Intelligence
    map_rows: List[Dict[str, Any]] = []
    if "map_name" in ordered.columns and not ordered["map_name"].dropna().empty:
        for m_name, grp in ordered.dropna(subset=["map_name"]).groupby("map_name"):
            n = int(len(grp))
            dec = grp[grp["match_result"].isin(["Win", "Loss"])] if "match_result" in grp.columns else grp.iloc[0:0]
            w_cnt = int((dec["match_result"] == "Win").sum()) if len(dec) > 0 else 0
            m_wr = round((w_cnt / len(dec)) * 100.0, 1) if len(dec) > 0 else None
            k_sum = float(grp["_kills"].dropna().sum())
            d_sum = float(grp["_deaths"].dropna().sum())
            m_kd = round(k_sum / d_sum, 2) if d_sum > 0 else None
            m_kills = round(float(grp["_kills"].dropna().mean()), 2) if grp["_kills"].notna().any() else None
            m_dmg = round(float(grp["_dmg"].dropna().mean()), 1) if grp["_dmg"].notna().any() else None
            m_acs = round(float(grp["_acs"].dropna().mean()), 1) if grp["_acs"].notna().any() else None
            map_rows.append(
                {
                    "map": str(m_name),
                    "matches": n,
                    "wins": w_cnt,
                    "win_rate": m_wr,
                    "avg_kd": m_kd,
                    "avg_kills": m_kills,
                    "avg_acs": m_acs,
                    "avg_damage": m_dmg,
                }
            )
        map_rows.sort(key=lambda r: (r["matches"], r["win_rate"] or 0), reverse=True)

    most_played_map = map_rows[0]["map"] if map_rows else None
    min_map_req = 2 if len(ordered) >= 4 else 1
    qualified_maps = [
        m
        for m in map_rows
        if m["matches"] >= min_map_req and (m["win_rate"] is not None or m["avg_kd"] is not None)
    ]
    wr_maps = [m for m in map_rows if m["win_rate"] is not None and m["matches"] >= min_map_req]
    best_map = None
    best_map_detail = None
    if qualified_maps:
        bm = max(
            qualified_maps,
            key=lambda r: (
                r["win_rate"] if r["win_rate"] is not None else -1,
                r["avg_kd"] if r["avg_kd"] is not None else -1,
                r["avg_kills"] if r["avg_kills"] is not None else -1,
            ),
        )
        best_map = bm["map"]
        best_map_detail = {
            **bm,
            "qualified": True,
            "min_required": min_map_req,
            "ranking_method": "Ranked by Map Win Rate + Map K/D + Avg Kills with minimum match threshold.",
            "qualification_note": f"Meets minimum sample ({bm['matches']} matches >= {min_map_req} required).",
        }
    elif map_rows:
        fallback_mp = max(
            map_rows,
            key=lambda r: (r["matches"], r["win_rate"] if r["win_rate"] is not None else -1, r["avg_kd"] or 0),
        )
        best_map_detail = {
            **fallback_mp,
            "qualified": False,
            "min_required": min_map_req,
            "ranking_method": "Minimum sample threshold not met; single-match flukes excluded from guaranteed best rank.",
            "qualification_note": f"Insufficient sample (all maps have < {min_map_req} matches; showing top candidate with n={fallback_mp['matches']}).",
        }
    worst_map = min(wr_maps, key=lambda r: (r["win_rate"] or 0, r["avg_kd"] or 0))["map"] if len(wr_maps) >= 2 else None

    # Consistency Statistical Analysis
    consistency: Dict[str, Any] = {"available": False}
    kd_valid = ordered["_kd"].dropna()
    if len(kd_valid) >= 3:
        mean_kd = float(kd_valid.mean())
        std_kd = float(kd_valid.std(ddof=1))
        var_kd = float(kd_valid.var(ddof=1))
        cv_pct = round((std_kd / mean_kd) * 100.0, 1) if mean_kd > 0 else None
        fluctuations = kd_valid.diff().abs().dropna()
        avg_match_swing = round(float(fluctuations.mean()), 2) if not fluctuations.empty else None

        outliers: List[Dict[str, Any]] = []
        outlier_groups_map: Dict[str, Dict[str, Any]] = {}
        if std_kd > 0:
            for idx, val in kd_valid.items():
                z = (float(val) - mean_kd) / std_kd
                if abs(z) >= 2.0:
                    row_obj = ordered.loc[int(idx)]
                    mid = None if pd.isna(row_obj.get("match_id")) else str(row_obj.get("match_id"))
                    dt_val = row_obj.get("match_date")
                    dt_str = dt_val.strftime("%Y-%m-%d") if isinstance(dt_val, pd.Timestamp) and pd.notna(dt_val) else None
                    pl_val = None if pd.isna(row_obj.get("player_name")) else str(row_obj.get("player_name"))
                    raw_ag = row_obj.get("agent")
                    reg_ag = resolve_character("valorant", str(raw_ag)) if pd.notna(raw_ag) else None
                    ag_val = reg_ag["name"] if reg_ag else None
                    lbl = f"M{int(idx)+1} ({dt_str})" if dt_str else (mid or f"Row {int(idx)+1}")
                    entry = {
                        "match_id": mid,
                        "label": lbl,
                        "date": dt_str,
                        "player": pl_val,
                        "agent": ag_val,
                        "metric": "K/D",
                        "kd": round(float(val), 2),
                        "z_score": round(z, 2),
                        "direction": "High outlier" if z > 0 else "Low outlier",
                    }
                    outliers.append(entry)
                    grp_key = mid or lbl
                    if grp_key not in outlier_groups_map:
                        outlier_groups_map[grp_key] = {
                            "group_key": grp_key,
                            "match_id": mid,
                            "date": dt_str,
                            "count": 0,
                            "max_abs_z": 0.0,
                            "entries": [],
                        }
                    outlier_groups_map[grp_key]["count"] += 1
                    outlier_groups_map[grp_key]["max_abs_z"] = max(
                        outlier_groups_map[grp_key]["max_abs_z"], round(abs(z), 2)
                    )
                    outlier_groups_map[grp_key]["entries"].append(entry)

        outlier_groups = sorted(
            outlier_groups_map.values(),
            key=lambda g: (g["max_abs_z"], g["count"]),
            reverse=True,
        )

        # Distribution curve + box-plot quantiles (non-bar statistical plots)
        q_vals = np.quantile(kd_valid.astype(float), [0.0, 0.25, 0.5, 0.75, 1.0])
        hist_counts, hist_edges = np.histogram(kd_valid.astype(float), bins=min(12, max(4, int(np.sqrt(len(kd_valid))))))
        dist_midpoints = [round(float((hist_edges[i] + hist_edges[i + 1]) / 2.0), 2) for i in range(len(hist_counts))]
        dist_ranges = [f"{hist_edges[i]:.2f}-{hist_edges[i+1]:.2f}" for i in range(len(hist_counts))]
        scatter_pairs: List[Dict[str, Any]] = []
        valid_scatter = ordered[ordered["_dmg"].notna() & ordered["_kd"].notna()].head(400)
        for s_idx, s_row in valid_scatter.iterrows():
            s_lbl = str(s_row.get("match_id")) if pd.notna(s_row.get("match_id")) else f"M{int(s_idx)+1}"
            scatter_pairs.append(
                {
                    "label": s_lbl,
                    "damage": round(float(s_row["_dmg"]), 1),
                    "kd": round(float(s_row["_kd"]), 2),
                }
            )

        recent_n = min(10, len(kd_valid))
        recent_mean = float(kd_valid.tail(recent_n).mean())
        prior = kd_valid.iloc[:-recent_n] if len(kd_valid) > recent_n else kd_valid
        prior_mean = float(prior.mean())

        consistency = {
            "available": True,
            "sample_size": int(len(kd_valid)),
            "kd_mean": round(mean_kd, 2),
            "kd_std_dev": round(std_kd, 2),
            "kd_variance": round(var_kd, 3),
            "coefficient_of_variation_pct": cv_pct,
            "avg_match_to_match_swing": avg_match_swing,
            "recent_window": recent_n,
            "recent_kd_mean": round(recent_mean, 2),
            "prior_kd_mean": round(prior_mean, 2),
            "outliers": outliers,
            "outlier_groups": outlier_groups,
            "unique_outlier_matches": len(outlier_groups),
            "kd_distribution": {
                "boxplot": [round(float(x), 2) for x in q_vals],
                "midpoints": dist_midpoints,
                "ranges": dist_ranges,
                "counts": [int(c) for c in hist_counts],
            },
            "scatter_damage_kd": scatter_pairs,
            "explanations": {
                "std_dev": "Sample standard deviation (ddof=1) quantifies average K/D spread around your mean performance; lower means steadier match output.",
                "variance": "Sample variance equals squared standard deviation; higher variance indicates wide swings between pop-off and cold matches.",
                "cv": "Coefficient of variation (std_dev / mean × 100%) normalises volatility relative to average K/D.",
                "outliers": "Entries with |z-score| >= 2.0 deviate at least 2 standard deviations from your dataset mean; repeated IDs are grouped under their match.",
            },
        }

    # Evidence-backed Performance Intelligence insights (strict sample-size guards)
    intel_insights: List[Dict[str, Any]] = []
    if len(kd_valid) >= 6:
        half = min(10, len(kd_valid) // 2)
        recent_k = float(kd_valid.tail(half).mean())
        earlier_k = float(kd_valid.iloc[:-half].mean())
        diff = round(recent_k - earlier_k, 2)
        direction = "increased" if diff > 0.03 else ("decreased" if diff < -0.03 else "stayed steady")
        intel_insights.append(
            {
                "category": "TREND",
                "headline": f"Your average K/D {direction} over your last {half} matches.",
                "evidence": f"Last {half} matches K/D mean {recent_k:.2f} vs prior baseline {earlier_k:.2f} (Δ {diff:+.2f}).",
                "sample_size": int(len(kd_valid)),
            }
        )

    if win_rate is not None and wr_maps:
        best_m_obj = max(wr_maps, key=lambda r: r["win_rate"] or 0)
        if best_m_obj["matches"] >= 3 and best_m_obj["win_rate"] is not None:
            relation = "higher than" if best_m_obj["win_rate"] > win_rate else "lower than"
            intel_insights.append(
                {
                    "category": "MAP",
                    "headline": f"Your win rate on {best_m_obj['map']} is {relation} your overall win rate.",
                    "evidence": f"{best_m_obj['map']}: {best_m_obj['win_rate']}% over {best_m_obj['matches']} matches vs overall {win_rate}%.",
                    "sample_size": best_m_obj["matches"],
                }
            )

    consistent_agents = [a for a in agent_rows if a["kd_std"] is not None and a["matches"] >= 3]
    if consistent_agents:
        steadiest = min(consistent_agents, key=lambda a: a["kd_std"] or 999)
        intel_insights.append(
            {
                "category": "CONSISTENCY",
                "headline": f"Your performance is most consistent when playing {steadiest['agent']}.",
                "evidence": f"Lowest K/D standard deviation ({steadiest['kd_std']:.2f}) across {steadiest['matches']} {steadiest['agent']} matches (avg K/D {steadiest['avg_kd']}).",
                "sample_size": steadiest["matches"],
            }
        )

    if consistency.get("available") and consistency.get("outliers"):
        top_out = consistency["outliers"][0]
        intel_insights.append(
            {
                "category": "OUTLIER",
                "headline": f"Statistical {top_out['direction'].lower()} detected at {top_out['label']}.",
                "evidence": f"Recorded {top_out['kd']} K/D (z = {top_out['z_score']:+.2f}, sample n={consistency['sample_size']}).",
                "sample_size": int(consistency["sample_size"]),
            }
        )

    return {
        "available": True,
        "personal_summary": {
            "total_matches": int(len(ordered)),
            "wins": wins,
            "losses": losses,
            "win_rate": win_rate,
            "total_kills": tot_k,
            "total_deaths": tot_d,
            "total_assists": tot_a,
            "kd_ratio": overall_kd,
            "kd_zero_deaths": kd_zero_deaths,
            "kd_note": kd_note,
            "kda_ratio": overall_kda,
            "avg_kills": avg_kills,
            "avg_damage": avg_dmg,
            "avg_acs": avg_acs,
            "headshot_pct": avg_hs,
            "best_match": best_match,
            "worst_match": worst_match,
        },
        "trends": {
            "labels": labels,
            "dates": dates,
            "win_rate_rolling": win_rate_rolling,
            "kd": kd_list,
            "rolling_3_kd": kd_roll_3,
            "rolling_5_kd": kd_roll_5,
            "kda": kda_list,
            "kills": kills_list,
            "deaths": deaths_list,
            "damage": dmg_list,
            "headshot_pct": hs_list,
        },
        "agent_intelligence": {
            "available": len(agent_rows) > 0,
            "most_played": most_played_agent,
            "best_performing": best_agent,
            "best_agent_detail": best_agent_detail,
            "agents": agent_rows,
            "unrecognised_agents": sorted(set(unrecognised_agents)),
            "excluded_agent_records": excluded_agent_records,
        },
        "map_intelligence": {
            "available": len(map_rows) > 0,
            "most_played": most_played_map,
            "best_performing": best_map,
            "best_map_detail": best_map_detail,
            "worst_performing": worst_map,
            "maps": map_rows,
        },
        "consistency": consistency,
        "intelligence_insights": intel_insights,
    }
