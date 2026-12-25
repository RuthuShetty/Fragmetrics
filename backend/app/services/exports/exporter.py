"""Export standardised CSV, multi-sheet XLSX, mapping JSON, and analytical markdown summary."""

import io
import json
from typing import Tuple
import pandas as pd
from app.core.store import DatasetRecord
from app.services.analytics.engine import build_analytics_payload


_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _sanitize_cell(val: object) -> object:
    if isinstance(val, str) and val and val[0] in _FORMULA_PREFIXES:
        return "'" + val
    return val


def _sanitize_frame(df: pd.DataFrame) -> pd.DataFrame:
    safe_df = df.copy()
    safe_df.columns = [_sanitize_cell(str(col)) for col in safe_df.columns]
    for col in safe_df.columns:
        if pd.api.types.is_object_dtype(safe_df[col]) or pd.api.types.is_string_dtype(safe_df[col]):
            safe_df[col] = safe_df[col].map(_sanitize_cell)
    return safe_df


def export_standardised_csv(record: DatasetRecord) -> Tuple[bytes, str]:
    df = record.clean_df if record.clean_df is not None else record.raw_df
    safe_df = _sanitize_frame(df)
    buf = io.StringIO()
    safe_df.to_csv(buf, index=False)
    filename = f"fragmetrics_{record.dataset_id}_standardised.csv"
    return buf.getvalue().encode("utf-8"), filename


def export_excel_report(record: DatasetRecord) -> Tuple[bytes, str]:
    df = record.clean_df if record.clean_df is not None else record.raw_df
    payload = build_analytics_payload(record)

    metrics_df = pd.DataFrame(
        [
            {
                "Metric": m["name"],
                "State": m["state"],
                "Value": m["formatted"],
                "Detail": m.get("sublabel") or "",
                "Notes": m.get("reason") or "",
            }
            for m in payload["metrics"]
        ]
    )
    quality_df = pd.DataFrame(
        [
            {
                "Column": c["name"],
                "Inferred Type": c["inferred_type"],
                "Non-Null": c["non_null_count"],
                "Missing %": c["null_pct"],
                "Distinct": c["distinct_count"],
                "Mapped To": record.confirmed_mappings.get(c["name"]) or "Ignored",
            }
            for c in record.columns_profile
        ]
    )

    # Strip timezone info if any datetimes are tz-aware for Excel compatibility
    export_df = df.copy()
    for col in export_df.columns:
        if isinstance(export_df[col].dtype, pd.DatetimeTZDtype):
            export_df[col] = export_df[col].dt.tz_localize(None)

    safe_export_df = _sanitize_frame(export_df)
    safe_metrics_df = _sanitize_frame(metrics_df)
    safe_quality_df = _sanitize_frame(quality_df)

    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        safe_export_df.to_excel(writer, sheet_name="Standardised Data", index=False)
        safe_metrics_df.to_excel(writer, sheet_name="Calculated Metrics", index=False)
        safe_quality_df.to_excel(writer, sheet_name="Data Quality", index=False)

    filename = f"fragmetrics_{record.dataset_id}_report.xlsx"
    return buf.getvalue(), filename


def export_mapping_config(record: DatasetRecord) -> Tuple[bytes, str]:
    cfg = {
        "dataset_id": record.dataset_id,
        "source_file": record.filename,
        "selected_sheet": record.selected_sheet,
        "game_id": record.confirmed_game,
        "grain": record.confirmed_grain,
        "headshot_denominator": record.headshot_denominator,
        "duration_unit": record.duration_unit,
        "mappings": record.confirmed_mappings,
    }
    filename = f"fragmetrics_{record.dataset_id}_mapping.json"
    return json.dumps(cfg, indent=2).encode("utf-8"), filename


def export_analytical_summary(record: DatasetRecord) -> Tuple[bytes, str]:
    payload = build_analytics_payload(record)
    lines = [
        f"# FRAGMETRICS Analytical & Data Quality Report",
        "",
        f"- **Dataset:** {record.filename}",
        f"- **Game Profile:** {record.confirmed_game}",
        f"- **Confirmed Grain:** {record.confirmed_grain}",
        f"- **Rows:** {payload['row_count']} (Completeness: {payload['data_quality']['completeness_pct']}%)",
        f"- **Duplicate Rows:** {record.duplicate_row_count}",
        "",
        "## Calculated Metrics",
    ]
    for m in payload["metrics"]:
        lines.append(f"- **{m['name']}** (`{m['state']}`): {m['formatted']} — {m.get('sublabel') or ''}")

    lines.append("")
    lines.append("## Observed Insights (Non-Causal)")
    if payload["insights"]:
        for ins in payload["insights"]:
            lines.append(f"- **{ins['title']}**: {ins['observation']} (n={ins['sample_size']}; *{ins['caveat']}*)")
    else:
        lines.append("- No eligible segment insights met sample-size rules.")

    lines.append("")
    lines.append("## Data Quality Warnings")
    if record.validation_warnings:
        for w in record.validation_warnings:
            lines.append(f"- [{w['code']}] {w['message']}")
    else:
        lines.append("- None")

    filename = f"fragmetrics_{record.dataset_id}_summary.md"
    return "\n".join(lines).encode("utf-8"), filename


def export_quality_json(record: DatasetRecord) -> Tuple[bytes, str]:
    payload = build_analytics_payload(record)
    report = {
        "dataset_id": record.dataset_id,
        "filename": record.filename,
        "row_count": len(record.raw_df),
        "column_count": len(record.raw_df.columns),
        "duplicate_rows": record.duplicate_row_count,
        "completeness_pct": payload["data_quality"]["completeness_pct"],
        "columns": record.columns_profile,
        "mappings": record.confirmed_mappings,
        "cleaning_summary": record.cleaning_summary,
        "warnings": record.validation_warnings,
    }
    return json.dumps(report, indent=2).encode("utf-8"), f"fragmetrics_{record.dataset_id}_quality.json"


def export_pipeline_json(record: DatasetRecord) -> Tuple[bytes, str]:
    summary = {
        "dataset_id": record.dataset_id,
        "filename": record.filename,
        "postgres_persisted": record.postgres_persisted,
        "postgres_message": record.postgres_message,
        "etl_run": record.etl_run,
        "entity_counts": {
            k: len(v) for k, v in (record.transformed_entities or {}).items()
        },
    }
    return json.dumps(summary, indent=2).encode("utf-8"), f"fragmetrics_{record.dataset_id}_pipeline.json"


def _ascii_safe(text: str) -> str:
    return (
        text.replace("—", "-")
        .replace("–", "-")
        .replace("≥", ">=")
        .replace("Δ", "d")
        .replace("ρ", "rho")
        .replace("α", "alpha")
        .encode("latin-1", "replace")
        .decode("latin-1")
    )


def export_pdf_report(record: DatasetRecord) -> Tuple[bytes, str]:
    """Generate a real downloadable FRAGMETRICS PDF Performance Report using fpdf2."""
    from fpdf import FPDF

    payload = build_analytics_payload(record)
    intel = payload.get("performance_intelligence", {})
    ps = intel.get("personal_summary", {})
    cons = intel.get("consistency", {})
    ag_list = intel.get("agent_intelligence", {}).get("agents", [])
    map_list = intel.get("map_intelligence", {}).get("maps", [])
    intel_insights = intel.get("intelligence_insights", [])

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=14)
    pdf.add_page()

    pdf.set_font("Helvetica", "B", 18)
    pdf.cell(0, 10, "FRAGMETRICS - VALORANT PERFORMANCE REPORT", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(
        0,
        6,
        _ascii_safe(
            f"Dataset: {record.filename} | Grain: {record.confirmed_grain} | Rows: {payload['row_count']} | Completeness: {payload['data_quality']['completeness_pct']}%"
        ),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(4)

    # KPI Section
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "1. Key Performance Indicators", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    kpi_lines = [
        f"Total Matches: {ps.get('total_matches', 'N/A')} | Wins: {ps.get('wins', 0)} | Losses: {ps.get('losses', 0)} | Win Rate: {ps.get('win_rate', 'N/A')}%",
        f"Kills: {ps.get('total_kills', 'N/A')} | Deaths: {ps.get('total_deaths', 'N/A')} | Assists: {ps.get('total_assists', 'N/A')} | K/D: {ps.get('kd_ratio', 'N/A')} | KDA: {ps.get('kda_ratio', 'N/A')}",
        f"Avg Kills/Match: {ps.get('avg_kills', 'N/A')} | Avg Damage: {ps.get('avg_damage', 'N/A')} | Headshot %: {ps.get('headshot_pct', 'N/A')}",
    ]
    for ln in kpi_lines:
        pdf.cell(0, 6, _ascii_safe(ln), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)

    # Agent Intelligence
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "2. Agent Analysis", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    if ag_list:
        for ag in ag_list[:8]:
            pdf.cell(
                0,
                6,
                _ascii_safe(
                    f"- {ag['agent']}: {ag['matches']} matches ({ag['usage_pct']}% usage) | WR {ag['win_rate']}% | K/D {ag['avg_kd']} | Avg Dmg {ag['avg_damage']}"
                ),
                new_x="LMARGIN",
                new_y="NEXT",
            )
    else:
        pdf.cell(0, 6, "Agent column unavailable in uploaded dataset.", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)

    # Map Intelligence
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "3. Map Analysis", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    if map_list:
        for mp in map_list[:8]:
            pdf.cell(
                0,
                6,
                _ascii_safe(f"- {mp['map']}: {mp['matches']} matches | WR {mp['win_rate']}% | K/D {mp['avg_kd']}"),
                new_x="LMARGIN",
                new_y="NEXT",
            )
    else:
        pdf.cell(0, 6, "Map column unavailable in uploaded dataset.", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)

    # Consistency
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "4. Consistency & Statistical Spread", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    if cons.get("available"):
        pdf.cell(
            0,
            6,
            _ascii_safe(
                f"K/D Mean: {cons.get('kd_mean')} | Std Dev: {cons.get('kd_std_dev')} | Variance: {cons.get('kd_variance')} | CV: {cons.get('coefficient_of_variation_pct')}%"
            ),
            new_x="LMARGIN",
            new_y="NEXT",
        )
    else:
        pdf.cell(0, 6, "Insufficient K/D samples (requires >=3 matches).", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)

    # Evidence-backed insights & Data quality
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "5. Evidence-Backed Insights & Quality Notes", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    if intel_insights:
        for ins in intel_insights:
            pdf.set_x(pdf.l_margin)
            pdf.multi_cell(pdf.epw, 5.5, _ascii_safe(f"- [{ins['category']}] {ins['headline']} ({ins['evidence']})"))
    else:
        pdf.cell(0, 6, "No sample-size-eligible automated insights for current data.", new_x="LMARGIN", new_y="NEXT")

    pdf.ln(2)
    pdf.set_x(pdf.l_margin)
    pdf.multi_cell(
        pdf.epw,
        5.5,
        _ascii_safe(
            f"Data Quality: Duplicate rows detected={record.duplicate_row_count}; Warnings={len(record.validation_warnings)}; Missing values preserved as NaN."
        ),
    )

    out_bytes = bytes(pdf.output())
    return out_bytes, f"fragmetrics_{record.dataset_id}_performance_report.pdf"
