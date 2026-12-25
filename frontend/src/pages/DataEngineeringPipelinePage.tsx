import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Play,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useDataset } from "../state/DatasetContext";
import {
  deleteDatasetSession,
  downloadDatasetExport,
  previewDatasetCleaning,
  processDataset,
  queryDatasetAnalytics,
} from "../services/api";
import type { CleaningPreviewResponse, EtlStageRecord } from "../types/dataset";
import { DemoModeBadge } from "../components/DemoModeBadge";
import { GameLogo } from "../components/GameEmblem";
import { CollapsibleDataTable, CollapsibleSection } from "../components/CollapsibleDataSection";
import { ScrollSection } from "../components/ScrollReveal";

export default function DataEngineeringPipelinePage() {
  const { session, isDemoMode, setSession, setAnalytics, exitDemoMode, setActiveBusy } = useDataset();

  const [dropDupes, setDropDupes] = useState(true);
  const [coerceNegatives, setCoerceNegatives] = useState(true);
  const [preview, setPreview] = useState<CleaningPreviewResponse | null>(null);
  const [entityTab, setEntityTab] = useState<"matches" | "players" | "performances">("matches");
  const [selectedStage, setSelectedStage] = useState<EtlStageRecord | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (session?.etl_run?.stages?.length) {
      setSelectedStage(session.etl_run.stages[0]);
    } else {
      setSelectedStage(null);
    }
    setPreview(null);
  }, [session?.dataset_id]);

  const handlePreviewCleaning = async () => {
    if (!session) return;
    setError(null);
    try {
      const p = await previewDatasetCleaning(session.dataset_id, {
        drop_duplicates: dropDupes,
        coerce_negatives_to_nan: coerceNegatives,
      });
      setPreview(p);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to generate cleaning preview");
    }
  };

  const handleRunEtl = async () => {
    if (!session) return;
    setError(null);
    setNotice(null);
    setRunning(true);
    setActiveBusy(true);
    try {
      const updated = await processDataset(session.dataset_id, {
        drop_duplicates: dropDupes,
        coerce_negatives_to_nan: coerceNegatives,
        persist_to_postgres: true,
      });
      setSession(updated, "valorant");
      const an = await queryDatasetAnalytics(updated.dataset_id, { game_id: "valorant" });
      setAnalytics(an, "valorant");
      setNotice(
        `ETL Run ${updated.etl_run?.run_id ?? ""} completed in ${updated.etl_run?.duration_ms ?? 0} ms.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "ETL pipeline execution failed");
    } finally {
      setRunning(false);
      setActiveBusy(false);
    }
  };

  const stageIcon = (status: EtlStageRecord["status"]) => {
    if (status === "completed") {
      return (
        <CheckCircle2
          size={14}
          color="var(--status-good)"
          style={{ filter: "drop-shadow(0 0 5px rgba(46, 255, 159, 0.55))" }}
        />
      );
    }
    if (status === "failed") {
      return (
        <XCircle
          size={14}
          color="var(--status-bad)"
          style={{ filter: "drop-shadow(0 0 5px rgba(255, 59, 78, 0.55))" }}
        />
      );
    }
    if (status === "running") {
      return (
        <RefreshCw
          size={14}
          color="var(--game-hover)"
          style={{ filter: "drop-shadow(0 0 5px rgba(0, 245, 220, 0.55))" }}
        />
      );
    }
    return <Clock size={14} color="var(--text-muted)" />;
  };

  const entityRows =
    entityTab === "matches"
      ? session?.transformed_preview?.matches ?? []
      : entityTab === "players"
        ? session?.transformed_preview?.players ?? []
        : session?.transformed_preview?.performances ?? [];

  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId="valorant" size={36} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)", textShadow: "var(--glow-text-red)" }}>
              DATA ENGINEERING PIPELINE // EXTRACT · TRANSFORM · LOAD
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <h1 className="display-font" style={{ margin: "2px 0 4px", fontSize: "22px" }}>
                VALORANT ETL Execution &amp; Schema Control
              </h1>
              {isDemoMode && (
                <DemoModeBadge
                  onExit={() => {
                    const demoId = session?.dataset_id;
                    exitDemoMode("valorant");
                    if (demoId) void deleteDatasetSession(demoId).catch(() => undefined);
                  }}
                  compact
                />
              )}
            </div>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)" }}>
              Non-destructive profiling, previewable data cleaning, canonical MATCH / PLAYER /
              PERFORMANCE transformation, PostgreSQL loading, and telemetry monitoring.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <Link to="/app/personal-analytics" className="fm-btn">
            Upload / Select Dataset
          </Link>
          {session && (
            <button type="button" className="fm-btn fm-btn-primary" disabled={running} onClick={() => void handleRunEtl()}>
              <Play size={14} /> {running ? "Executing ETL..." : "Execute Full ETL Pipeline"}
            </button>
          )}
        </div>
      </header>

      {error && (
        <div role="alert" className="fm-panel" style={{ padding: "12px 16px", borderColor: "var(--status-bad)", color: "var(--status-bad)", fontSize: "13px" }}>
          {error}
        </div>
      )}

      {notice && (
        <div role="status" className="fm-panel" style={{ padding: "12px 16px", borderColor: "var(--status-good)", color: "var(--status-good)", fontSize: "13px" }}>
          {notice}
        </div>
      )}

      {!session ? (
        <div className="fm-panel" style={{ padding: "28px", display: "grid", gap: "10px" }}>
          <div className="display-font" style={{ fontSize: "17px", fontWeight: 700 }}>
            No Active Dataset Loaded into Pipeline
          </div>
          <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)" }}>
            Upload a CSV or XLSX dataset in Personal Analytics first to inspect all 9 ETL stages,
            preview cleaning transformations, and monitor execution metrics.
          </p>
          <div>
            <Link to="/app/personal-analytics" className="fm-btn fm-btn-primary">
              Go to Personal Analytics Upload →
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* 9-Stage Visual ETL Stepper */}
          <ScrollSection>
            <section className="fm-panel" style={{ padding: "16px 18px", display: "grid", gap: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <span className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
                  9-STAGE ETL WORKFLOW (CLICK ANY STAGE TO INSPECT)
                </span>
                <span className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                  STATUS: {(session.etl_run?.status ?? session.processing_status).toUpperCase()}
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "8px" }}>
                {(session.etl_run?.stages ?? []).map((st) => {
                  const chosen = selectedStage?.id === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSelectedStage(st)}
                      className={`fm-panel-elevated ${chosen ? "is-selected" : ""}`}
                      style={{
                        padding: "10px",
                        textAlign: "left",
                        cursor: "pointer",
                        borderColor: chosen ? "var(--game-primary)" : undefined,
                        display: "grid",
                        gap: "6px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        {stageIcon(st.status)}
                        <span className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>
                          {st.duration_ms}ms
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: "11px", fontWeight: 700, color: "var(--text-primary)" }}>
                        {st.label}
                      </div>
                      <div className="mono" style={{ fontSize: "9.5px", textTransform: "uppercase", color: st.status === "completed" ? "var(--status-good)" : st.status === "failed" ? "var(--status-bad)" : "var(--text-muted)" }}>
                        {st.status}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedStage && (
                <div className="fm-panel-elevated" style={{ padding: "12px 14px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <div
                      className="mono"
                      style={{
                        fontSize: "10.5px",
                        color: "var(--game-hover)",
                        textShadow: "var(--glow-text-teal)",
                      }}
                    >
                      STAGE INSPECTOR // {selectedStage.label} ({selectedStage.status.toUpperCase()})
                    </div>
                    <div style={{ fontSize: "13px", marginTop: "3px" }}>{selectedStage.detail}</div>
                  </div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                    Rows In: {selectedStage.rows_in} · Rows Out: {selectedStage.rows_out}
                  </div>
                </div>
              )}
            </section>
          </ScrollSection>

          {/* Monitoring Telemetry & Extract Metadata */}
          <ScrollSection>
            <div className="kpi-matrix">
              <div className="kpi-cell">
                <div className="kpi-label">Execution ID &amp; Source</div>
                <div className="kpi-value" style={{ fontSize: "16px" }}>{session.etl_run?.run_id ?? "—"}</div>
                <div className="kpi-sub">
                  {isDemoMode ? "Demo Data (Synthetic · Non-Persistent)" : (session.owner_email ?? "Guest Session")} · {session.filename}
                </div>
              </div>
              <div className="kpi-cell">
                <div className="kpi-label">Rows Processed / Rejected / Loaded</div>
                <div className="kpi-value" style={{ fontSize: "20px", color: "var(--status-good)", textShadow: "var(--glow-text-good)" }}>
                  {session.etl_run?.rows_processed ?? session.row_count} / {session.etl_run?.rows_rejected ?? 0} / {session.etl_run?.rows_loaded ?? 0}
                </div>
                <div className="kpi-sub">
                  Duration: {session.etl_run?.duration_ms ?? 0} ms · Duplicates: {session.duplicate_row_count}
                </div>
              </div>
              <div className="kpi-cell">
                <div className="kpi-label">Extracted Entity Projections</div>
                <div className="kpi-value" style={{ fontSize: "17px" }}>
                  {session.transformed_entity_counts?.matches ?? 0}M · {session.transformed_entity_counts?.players ?? 0}P · {session.transformed_entity_counts?.performances ?? 0}Perf
                </div>
                <div className="kpi-sub">Canonical schema projections</div>
              </div>
            </div>
          </ScrollSection>

          {/* Data Quality Report & Interactive Dry-Run Cleaning Preview */}
          <ScrollSection>
            <section className="fm-panel" style={{ padding: "16px 18px", display: "grid", gap: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <div className="mono" style={{ fontSize: "10.5px", color: "var(--game-primary)" }}>
                    PROFILE &amp; CLEANING CONTROLS
                  </div>
                  <h2 className="display-font" style={{ margin: "2px 0 0", fontSize: "17px" }}>
                    Data Quality Report &amp; Dry-Run Cleaning Preview
                  </h2>
                </div>
                <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px" }}>
                    <input type="checkbox" checked={dropDupes} onChange={(e) => setDropDupes(e.target.checked)} />
                    Drop exact duplicates ({session.duplicate_row_count})
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px" }}>
                    <input type="checkbox" checked={coerceNegatives} onChange={(e) => setCoerceNegatives(e.target.checked)} />
                    Coerce negative combat stats to NaN
                  </label>
                  <button type="button" className="fm-btn" onClick={() => void handlePreviewCleaning()}>
                    Preview Cleaning Changes
                  </button>
                </div>
              </div>

              {session.validation_warnings.length > 0 && (
                <CollapsibleSection
                  title="VALIDATION & DATA QUALITY WARNINGS"
                  count={session.validation_warnings.length}
                  badgeColor="var(--status-warn)"
                  defaultOpen={session.validation_warnings.length <= 3}
                  summary={`${session.validation_warnings.length} validation notice(s) flagged — expand to inspect details.`}
                >
                  <div style={{ display: "grid", gap: "6px" }}>
                    {session.validation_warnings.map((w, idx) => (
                      <div key={idx} className="fm-panel-elevated" style={{ padding: "8px 12px", borderLeft: "2px solid var(--status-warn)", fontSize: "12px", display: "flex", gap: "8px", alignItems: "center" }}>
                        <AlertTriangle size={14} color="var(--status-warn)" />
                        <span>[{w.code}] {w.message}</span>
                      </div>
                    ))}
                  </div>
                </CollapsibleSection>
              )}

              {preview && (
                <div className="fm-panel-elevated" style={{ padding: "12px 14px", display: "grid", gap: "8px" }}>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--status-good)" }}>
                    DRY-RUN CLEANING PREVIEW (RAW DATASET PRESERVED UNMODIFIED)
                  </div>
                  <div style={{ fontSize: "13px" }}>
                    Projected Rows: <strong>{preview.projected_rows}</strong> (from {preview.original_rows}) ·
                    Values Standardised: <strong>{preview.changed_values}</strong> · {preview.missing_policy}
                  </div>
                  {preview.sample_diffs.length > 0 && (
                    <CollapsibleDataTable
                      title="CLEANING DIFF SAMPLE RECORDS"
                      rows={preview.sample_diffs}
                      columns={[
                        { key: "row_index", label: "Row", numeric: true },
                        { key: "column", label: "Column" },
                        { key: "before", label: "Raw Value" },
                        { key: "after", label: "Standardised Value" },
                      ]}
                      defaultOpen={false}
                      pageSizeDefault={25}
                    />
                  )}
                </div>
              )}

              <CollapsibleDataTable
                title="COLUMN PROFILING & DATA QUALITY AUDIT"
                rows={session.columns.map((c) => ({
                  name: c.name,
                  inferred_type: c.inferred_type,
                  null_pct: `${c.null_pct}%`,
                  distinct_count: c.distinct_count,
                  stats: c.numeric_stats ? `${c.numeric_stats.min} / ${c.numeric_stats.max} / ${c.numeric_stats.mean}` : "—",
                  mapped: session.confirmed_mappings[c.name] ?? "Ignored",
                }))}
                columns={[
                  { key: "name", label: "Column" },
                  { key: "inferred_type", label: "Type" },
                  { key: "null_pct", label: "Missing %" },
                  { key: "distinct_count", label: "Distinct", numeric: true },
                  { key: "stats", label: "Min / Max / Mean" },
                  { key: "mapped", label: "Mapped Field" },
                ]}
                summary={`${session.columns.length} columns profiled · ${session.duplicate_row_count} duplicate row(s) detected.`}
                defaultOpen={false}
                pageSizeDefault={25}
              />
            </section>
          </ScrollSection>

          {/* Transformed Canonical Schema Inspector (MATCH / PLAYER / PERFORMANCE) + Exports */}
          <ScrollSection>
            <section className="fm-panel" style={{ padding: "16px 18px", display: "grid", gap: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <Layers size={16} color="var(--game-primary)" />
                  <h2 className="display-font" style={{ margin: 0, fontSize: "17px" }}>
                    Standardised VALORANT Entities &amp; Pipeline Exports
                  </h2>
                </div>

                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {(["matches", "players", "performances"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`fm-btn ${entityTab === t ? "is-selected" : ""}`}
                      style={{ padding: "5px 10px", fontSize: "11.5px", textTransform: "uppercase" }}
                      onClick={() => setEntityTab(t)}
                    >
                      {t} ({session.transformed_entity_counts?.[t] ?? 0})
                    </button>
                  ))}
                </div>
              </div>

              {entityRows.length > 0 ? (
                <CollapsibleDataTable
                  title={`STANDARDISED ${entityTab.toUpperCase()} ENTITIES`}
                  rows={entityRows}
                  totalCount={session.transformed_entity_counts?.[entityTab] ?? entityRows.length}
                  summary={`${entityRows.length.toLocaleString()} loaded ${entityTab} entity rows ready for search, sort & pagination.`}
                  defaultOpen={false}
                  pageSizeDefault={25}
                />
              ) : (
                <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                  Click &ldquo;Execute Full ETL Pipeline&rdquo; above to generate standardised MATCH,
                  PLAYER, and PERFORMANCE entity records.
                </div>
              )}

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
                <button type="button" className="fm-btn" style={{ fontSize: "12px" }} onClick={() => void downloadDatasetExport(session.dataset_id, "csv", "cleaned.csv")}>
                  <FileText size={13} /> Download Cleaned CSV
                </button>
                <button type="button" className="fm-btn" style={{ fontSize: "12px" }} onClick={() => void downloadDatasetExport(session.dataset_id, "xlsx", "standardised.xlsx")}>
                  <FileSpreadsheet size={13} /> Download Standardised Excel
                </button>
                <button type="button" className="fm-btn" style={{ fontSize: "12px" }} onClick={() => void downloadDatasetExport(session.dataset_id, "quality_json", "quality.json")}>
                  <Download size={13} /> Data Quality Report (JSON)
                </button>
                <button type="button" className="fm-btn" style={{ fontSize: "12px" }} onClick={() => void downloadDatasetExport(session.dataset_id, "pipeline_json", "pipeline.json")}>
                  <Download size={13} /> Pipeline Execution Summary
                </button>
              </div>
            </section>
          </ScrollSection>
        </>
      )}
    </div>
  );
}
