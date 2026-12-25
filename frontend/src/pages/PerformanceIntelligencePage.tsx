import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  Award,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Map as MapIcon,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Workflow,
} from "lucide-react";
import type { EChartsOption } from "echarts";
import { useDataset } from "../state/DatasetContext";
import { useTheme } from "../theme/ThemeProvider";
import {
  baseChartOption,
  getChartPalette,
  responsiveTimeAxisConfig,
  sliceTrendsByWindow,
  type ChartWindowMode,
} from "../theme/echartsTheme";
import { deleteDatasetSession, downloadDatasetExport, queryDatasetAnalytics } from "../services/api";
import { DemoModeBadge } from "../components/DemoModeBadge";
import { EChart } from "../components/EChart";
import { GameLogo } from "../components/GameEmblem";
import { CollapsibleDataTable, CollapsibleSection } from "../components/CollapsibleDataSection";
import { ChartWindowBar } from "../components/ChartWindowBar";
import { ScrollSection } from "../components/ScrollReveal";
import "./OverviewPage.css";

function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return Number(v).toFixed(digits);
}

export default function PerformanceIntelligencePage() {
  const { session, analytics, isDemoMode, setAnalytics, exitDemoMode, createRequestSignal, isCurrentRequest } = useDataset();
  const { gameId, accentId, resolvedTheme } = useTheme();
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [windowMode, setWindowMode] = useState<ChartWindowMode>("all");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [outlierViewMode, setOutlierViewMode] = useState<"grouped" | "table">("grouped");
  const [expandedOutlierGroups, setExpandedOutlierGroups] = useState<Record<string, boolean>>({});

  const palette = useMemo(
    () => getChartPalette(gameId, accentId, resolvedTheme),
    [gameId, accentId, resolvedTheme]
  );

  useEffect(() => {
    if (!session?.standardised || analytics) return;
    const { signal, gameAtStart, seq } = createRequestSignal();
    setLoading(true);
    setError(null);
    queryDatasetAnalytics(session.dataset_id, { game_id: "valorant" }, signal)
      .then((res) => {
        if (!isCurrentRequest(gameAtStart, seq)) return;
        setAnalytics(res);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to compute intelligence report.");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [session?.dataset_id, session?.standardised, analytics]);

  const intel = analytics?.performance_intelligence;
  const rawTrends = intel?.trends;
  const trends = useMemo(
    () => sliceTrendsByWindow(rawTrends, windowMode, customStart, customEnd),
    [rawTrends, windowMode, customStart, customEnd]
  );

  const kdProgressionOption = useMemo((): EChartsOption | null => {
    if (!intel?.available || !trends || trends.labels.length === 0) return null;
    const base = baseChartOption(palette);
    const axis = responsiveTimeAxisConfig(trends.labels, palette);
    const has3 = trends.rolling_3_kd.some((v) => v !== null);
    const has5 = trends.rolling_5_kd.some((v) => v !== null);
    const series: any[] = [
      {
        name: "Match K/D",
        type: "line",
        data: trends.kd,
        smooth: 0.25,
        showSymbol: axis.showSymbols,
        symbol: "circle",
        symbolSize: 6.5,
        lineStyle: { width: 2.4, color: palette.luminous.crimson },
        itemStyle: { color: palette.luminous.crimson },
      },
    ];
    if (has3) {
      series.push({
        name: "3-Match Rolling K/D",
        type: "line",
        data: trends.rolling_3_kd,
        smooth: 0.35,
        showSymbol: false,
        symbol: "none",
        lineStyle: { width: 2.2, color: palette.luminous.teal, type: "dashed" },
        itemStyle: { color: palette.luminous.teal },
      });
    }
    if (has5) {
      series.push({
        name: "5-Match Rolling K/D",
        type: "line",
        data: trends.rolling_5_kd,
        smooth: 0.35,
        showSymbol: false,
        symbol: "none",
        lineStyle: { width: 2.2, color: palette.luminous.green },
        itemStyle: { color: palette.luminous.green },
      });
    }
    return {
      ...base,
      grid: { left: 48, right: 20, top: 44, bottom: axis.gridBottom, containLabel: true },
      tooltip: { ...(base.tooltip as object), trigger: "axis" },
      legend: { top: 0, textStyle: { color: palette.text, fontSize: 11 } },
      xAxis: { ...(base.xAxis as object), ...axis.xAxis },
      yAxis: { ...(base.yAxis as object), type: "value", name: "K/D", nameGap: 14 },
      dataZoom: axis.dataZoom,
      series,
    };
  }, [intel, trends, palette]);

  const winRateOption = useMemo((): EChartsOption | null => {
    if (!intel?.available || !trends || !trends.win_rate_rolling.some((v) => v !== null)) {
      return null;
    }
    const base = baseChartOption(palette);
    const axis = responsiveTimeAxisConfig(trends.labels, palette);
    return {
      ...base,
      grid: { left: 48, right: 20, top: 38, bottom: axis.gridBottom, containLabel: true },
      tooltip: {
        ...(base.tooltip as object),
        trigger: "axis",
        valueFormatter: (val) => (val !== null && val !== undefined ? `${val}%` : "—"),
      },
      xAxis: { ...(base.xAxis as object), ...axis.xAxis },
      yAxis: { ...(base.yAxis as object), type: "value", min: 0, max: 100, name: "Win %", nameGap: 14 },
      dataZoom: axis.dataZoom,
      series: [
        {
          name: "Cumulative Win Rate %",
          type: "line",
          data: trends.win_rate_rolling,
          smooth: 0.3,
          showSymbol: axis.showSymbols,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { width: 2.4, color: palette.luminous.green },
          itemStyle: { color: palette.luminous.green },
          areaStyle: { color: "rgba(52, 245, 153, 0.14)" },
        },
      ],
    };
  }, [intel, trends, palette]);

  const kdaKillsOption = useMemo((): EChartsOption | null => {
    if (!intel?.available || !trends || trends.labels.length === 0) return null;
    const base = baseChartOption(palette);
    const axis = responsiveTimeAxisConfig(trends.labels, palette);
    return {
      ...base,
      grid: { left: 48, right: 44, top: 44, bottom: axis.gridBottom, containLabel: true },
      tooltip: { ...(base.tooltip as object), trigger: "axis" },
      legend: { top: 0, textStyle: { color: palette.text, fontSize: 11 } },
      xAxis: { ...(base.xAxis as object), ...axis.xAxis },
      yAxis: [
        { ...(base.yAxis as object), type: "value", name: "Kills", nameGap: 14 },
        { ...(base.yAxis as object), type: "value", name: "KDA", nameGap: 14, splitLine: { show: false } },
      ],
      dataZoom: axis.dataZoom,
      series: [
        {
          name: "Kills",
          type: "line",
          yAxisIndex: 0,
          data: trends.kills,
          smooth: 0.25,
          showSymbol: axis.showSymbols,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { width: 2.3, color: palette.luminous.cyan },
          itemStyle: { color: palette.luminous.cyan },
        },
        {
          name: "KDA",
          type: "line",
          yAxisIndex: 1,
          data: trends.kda,
          smooth: 0.25,
          showSymbol: axis.showSymbols,
          symbol: "diamond",
          symbolSize: 6.5,
          lineStyle: { width: 2.3, color: palette.luminous.crimson },
          itemStyle: { color: palette.luminous.crimson },
        },
      ],
    };
  }, [intel, trends, palette]);

  const combatQualityOption = useMemo((): EChartsOption | null => {
    if (!intel?.available || !trends) return null;
    const hasDmg = trends.damage.some((v) => v !== null);
    const hasHs = trends.headshot_pct.some((v) => v !== null);
    if (!hasDmg && !hasHs) return null;
    const base = baseChartOption(palette);
    const axis = responsiveTimeAxisConfig(trends.labels, palette);
    const series: any[] = [];
    if (hasDmg) {
      series.push({
        name: "Damage / ADR",
        type: "line",
        yAxisIndex: 0,
        data: trends.damage,
        smooth: 0.25,
        showSymbol: axis.showSymbols,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { width: 2.3, color: palette.luminous.amber },
        itemStyle: { color: palette.luminous.amber },
      });
    }
    if (hasHs) {
      series.push({
        name: "Headshot %",
        type: "line",
        yAxisIndex: hasDmg ? 1 : 0,
        data: trends.headshot_pct,
        smooth: 0.25,
        showSymbol: axis.showSymbols,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { width: 2.3, color: palette.luminous.teal },
        itemStyle: { color: palette.luminous.teal },
      });
    }
    return {
      ...base,
      grid: { left: 54, right: 44, top: 44, bottom: axis.gridBottom, containLabel: true },
      tooltip: { ...(base.tooltip as object), trigger: "axis" },
      legend: { top: 0, textStyle: { color: palette.text, fontSize: 11 } },
      xAxis: { ...(base.xAxis as object), ...axis.xAxis },
      yAxis:
        hasDmg && hasHs
          ? [
              { ...(base.yAxis as object), type: "value", name: "Damage", nameGap: 14 },
              { ...(base.yAxis as object), type: "value", name: "HS %", nameGap: 14, splitLine: { show: false } },
            ]
          : { ...(base.yAxis as object), type: "value", name: hasDmg ? "Damage" : "HS %", nameGap: 14 },
      dataZoom: axis.dataZoom,
      series,
    };
  }, [intel, trends, palette]);

  const kdDistOption = useMemo((): EChartsOption | null => {
    const dist = intel?.consistency?.kd_distribution;
    if (!dist || dist.counts.length === 0) return null;
    const base = baseChartOption(palette);
    return {
      ...base,
      grid: { left: 46, right: 20, top: 32, bottom: 30, containLabel: true },
      tooltip: { ...(base.tooltip as object), trigger: "axis" },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: dist.ranges,
        axisLabel: { color: palette.muted, fontSize: 10.5, fontFamily: "JetBrains Mono, monospace", hideOverlap: true },
      },
      yAxis: {
        type: "value",
        name: "Records",
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.muted, fontSize: 11 },
      },
      series: [
        {
          name: "Frequency Curve",
          type: "line",
          smooth: 0.35,
          symbol: "circle",
          symbolSize: 6.5,
          lineStyle: { width: 2.5, color: palette.luminous.crimson },
          itemStyle: { color: palette.luminous.crimson },
          areaStyle: { color: "rgba(255, 59, 78, 0.16)" },
          data: dist.counts,
        },
      ],
    };
  }, [intel?.consistency?.kd_distribution, palette]);

  const scatterCorrelationOption = useMemo((): EChartsOption | null => {
    const pts = intel?.consistency?.scatter_damage_kd;
    if (!pts || pts.length < 3) return null;
    const base = baseChartOption(palette);
    return {
      ...base,
      grid: { left: 50, right: 24, top: 28, bottom: 42, containLabel: true },
      tooltip: {
        ...(base.tooltip as object),
        trigger: "item",
        formatter: (p: unknown) => {
          const item = p as { data?: [number, number, string] };
          const d = item.data;
          return d ? `${d[2]}<br/>Damage: <strong>${d[0]}</strong><br/>K/D: <strong>${d[1]}</strong>` : "";
        },
      },
      xAxis: {
        type: "value",
        name: "Damage",
        nameLocation: "middle",
        nameGap: 24,
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.muted, fontSize: 11 },
      },
      yAxis: {
        type: "value",
        name: "K/D",
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.muted, fontSize: 11 },
      },
      series: [
        {
          name: "Damage vs K/D",
          type: "scatter",
          symbolSize: 9,
          itemStyle: { color: palette.luminous.teal, opacity: 0.9 },
          data: pts.map((pt) => [pt.damage, pt.kd, pt.label]),
        },
      ],
    };
  }, [intel?.consistency?.scatter_damage_kd, palette]);

  const handleReportDownload = async (fmt: "pdf" | "xlsx") => {
    if (!session) return;
    setExporting(fmt);
    setError(null);
    try {
      const stem = session.filename.replace(/\.[^.]+$/, "");
      await downloadDatasetExport(
        session.dataset_id,
        fmt,
        `${stem}_fragmetrics_report.${fmt}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to export ${fmt.toUpperCase()} report.`);
    } finally {
      setExporting(null);
    }
  };

  if (!session || !session.standardised) {
    return (
      <div className="fm-page">
        <div className="dash-grid">
          <div className="dash-header">
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <GameLogo gameId="valorant" size={22} />
              <h1 className="display-font" style={{ margin: 0, fontSize: "20px", letterSpacing: "0.06em" }}>
                PERFORMANCE INTELLIGENCE
              </h1>
            </div>
          </div>

          <div className="fm-panel" style={{ padding: "28px" }}>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)", marginBottom: "6px" }}>
              STATISTICAL TRENDS · AGENT &amp; MAP INTELLIGENCE · CONSISTENCY ANALYSIS
            </div>
            <h2 className="display-font" style={{ margin: "0 0 8px", fontSize: "24px" }}>
              Standardised Match Dataset Required
            </h2>
            <p style={{ margin: "0 0 18px", color: "var(--text-secondary)", fontSize: "13.5px", lineHeight: 1.6 }}>
              Upload a personal VALORANT CSV or Excel dataset in Personal Analytics and confirm its column mapping,
              or execute the 9-stage workflow in Data Engineering Pipeline to unlock trend graphs, agent/map diagnostics,
              statistical consistency metrics, and downloadable PDF &amp; Excel reports.
            </p>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <Link to="/app/personal-analytics" className="fm-btn fm-btn-primary">
                <Activity size={14} /> Open Personal Analytics
              </Link>
              <Link to="/app/pipeline" className="fm-btn">
                <Workflow size={14} /> Open ETL Pipeline
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const summary = intel?.personal_summary;
  const consistency = intel?.consistency;
  const consistencyExplanations = Object.entries(consistency?.explanations ?? {});
  const outliers = consistency?.outliers ?? [];
  const outlierGroups = consistency?.outlier_groups ?? [];
  const uniqueOutlierMatches = consistency?.unique_outlier_matches ?? outlierGroups.length;
  const peakOutlier = outliers.reduce<(typeof outliers)[number] | null>(
    (best, cur) => (!best || Math.abs(cur.z_score) > Math.abs(best.z_score) ? cur : best),
    null
  );

  const mostPlayedAgent = intel?.agent_intelligence.most_played
    ? intel.agent_intelligence.agents.find((a) => a.agent === intel.agent_intelligence.most_played)
    : undefined;
  const bestAgent = intel?.agent_intelligence.best_performing
    ? intel.agent_intelligence.agents.find((a) => a.agent === intel.agent_intelligence.best_performing)
    : undefined;

  const mostPlayedMap = intel?.map_intelligence.most_played
    ? intel.map_intelligence.maps.find((m) => m.map === intel.map_intelligence.most_played)
    : undefined;
  const bestMap = intel?.map_intelligence.best_performing
    ? intel.map_intelligence.maps.find((m) => m.map === intel.map_intelligence.best_performing)
    : undefined;
  const worstMap = intel?.map_intelligence.worst_performing
    ? intel.map_intelligence.maps.find((m) => m.map === intel.map_intelligence.worst_performing)
    : undefined;

  return (
    <div className="fm-page">
      <div className="dash-grid">
        <ScrollSection>
          <div className="dash-header">
            <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
              <GameLogo gameId="valorant" size={24} />
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <h1 className="display-font" style={{ margin: 0, fontSize: "20px", letterSpacing: "0.06em" }}>
                    PERFORMANCE INTELLIGENCE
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
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                  {session.filename} · {summary ? `${summary.total_matches ?? 0} analysed rows` : "computing metrics"}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="fm-btn fm-btn-primary"
                disabled={exporting !== null}
                onClick={() => handleReportDownload("pdf")}
              >
                <FileText size={13} /> {exporting === "pdf" ? "Generating PDF..." : "Download PDF Report"}
              </button>
              <button
                type="button"
                className="fm-btn"
                disabled={exporting !== null}
                onClick={() => handleReportDownload("xlsx")}
              >
                <FileSpreadsheet size={13} /> {exporting === "xlsx" ? "Generating Excel..." : "Download Excel Report"}
              </button>
              <Link to="/app/pipeline" className="fm-btn">
                <Workflow size={13} /> ETL Monitor
              </Link>
            </div>
          </div>
        </ScrollSection>

        {error && (
          <div role="alert" className="fm-panel" style={{ padding: "10px 14px", borderColor: "var(--status-bad)", color: "var(--status-bad)", fontSize: "13px" }}>
            {error}
          </div>
        )}

        {loading && (
          <div className="fm-panel" style={{ padding: "20px", color: "var(--text-secondary)", fontSize: "13px" }}>
            Running trend curves, agent &amp; map breakdowns, and statistical consistency diagnostics...
          </div>
        )}

        {intel && !intel.available && (
          <div className="fm-panel" style={{ padding: "20px", color: "var(--text-secondary)", fontSize: "13px" }}>
            The uploaded dataset has 0 valid numeric rows after standardisation. Check your column mapping in Personal Analytics.
          </div>
        )}

        {intel?.available && summary && (
          <>
            <ScrollSection>
              <div className="kpi-matrix">
                <div className="kpi-cell">
                  <div className="kpi-label">Matches</div>
                  <div className="kpi-value">{summary.total_matches ?? 0}</div>
                  <div className="kpi-sub">
                    {summary.wins !== undefined && summary.losses !== undefined
                      ? `${summary.wins}W - ${summary.losses}L`
                      : "No result column"}
                  </div>
                </div>
                <div className="kpi-cell">
                  <div className="kpi-label">Win Rate</div>
                  <div className="kpi-value" style={{ color: "var(--status-good)", textShadow: "var(--glow-text-good)" }}>
                    {summary.win_rate !== null && summary.win_rate !== undefined ? `${summary.win_rate}%` : "—"}
                  </div>
                  <div className="kpi-sub">Cumulative match outcomes</div>
                </div>
                <div className="kpi-cell">
                  <div className="kpi-label">Overall K/D</div>
                  <div className="kpi-value" style={{ color: "var(--game-primary)", textShadow: "var(--glow-text-red)" }}>
                    {fmtNum(summary.kd_ratio)}
                  </div>
                  <div className="kpi-sub">
                    {summary.total_kills ?? 0}K / {summary.total_deaths ?? 0}D
                  </div>
                </div>
                <div className="kpi-cell">
                  <div className="kpi-label">Overall KDA</div>
                  <div className="kpi-value">{fmtNum(summary.kda_ratio)}</div>
                  <div className="kpi-sub">{summary.total_assists ?? 0} assists</div>
                </div>
                <div className="kpi-cell">
                  <div className="kpi-label">Avg ACS</div>
                  <div className="kpi-value" style={{ color: "var(--game-hover)", textShadow: "var(--glow-text-teal)" }}>
                    {summary.avg_acs !== null && summary.avg_acs !== undefined ? fmtNum(summary.avg_acs, 1) : "—"}
                  </div>
                  <div className="kpi-sub">
                    Avg Kills: {fmtNum(summary.avg_kills, 1)}
                  </div>
                </div>
                <div className="kpi-cell">
                  <div className="kpi-label">Avg Damage</div>
                  <div className="kpi-value">
                    {summary.avg_damage !== null && summary.avg_damage !== undefined ? fmtNum(summary.avg_damage, 1) : "—"}
                  </div>
                  <div className="kpi-sub">
                    HS%: {summary.headshot_pct !== null && summary.headshot_pct !== undefined ? `${summary.headshot_pct}%` : "N/A"}
                  </div>
                </div>
              </div>
            </ScrollSection>

            {(summary.best_match || summary.worst_match) && (
              <ScrollSection>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 290px), 1fr))", gap: "12px" }}>
                  {summary.best_match && (
                    <div className="fm-panel" style={{ padding: "14px 16px", borderLeft: "2px solid var(--status-good)" }}>
                      <div className="mono" style={{ fontSize: "10px", color: "var(--status-good)" }}>
                        PEAK MATCH PERFORMANCE
                      </div>
                      <div style={{ fontSize: "15px", fontWeight: 700, marginTop: "4px" }}>
                        {summary.best_match.map ?? "Unknown Map"} · {summary.best_match.agent ?? "Unknown Agent"} ({summary.best_match.result ?? "—"})
                      </div>
                      <div className="mono" style={{ fontSize: "12px", color: "var(--text-secondary)", marginTop: "2px" }}>
                        {summary.best_match.kills ?? "—"}/{summary.best_match.deaths ?? "—"}/{summary.best_match.assists ?? "—"} · K/D {fmtNum(summary.best_match.kd)}
                      </div>
                    </div>
                  )}
                  {summary.worst_match && (
                    <div className="fm-panel" style={{ padding: "14px 16px", borderLeft: "2px solid var(--status-bad)", boxShadow: "var(--glow-red)" }}>
                      <div className="mono" style={{ fontSize: "10px", color: "var(--status-bad)", textShadow: "var(--glow-text-red)" }}>
                        LOWEST MATCH PERFORMANCE
                      </div>
                      <div style={{ fontSize: "15px", fontWeight: 700, marginTop: "4px" }}>
                        {summary.worst_match.map ?? "Unknown Map"} · {summary.worst_match.agent ?? "Unknown Agent"} ({summary.worst_match.result ?? "—"})
                      </div>
                      <div className="mono" style={{ fontSize: "12px", color: "var(--text-secondary)", marginTop: "2px" }}>
                        {summary.worst_match.kills ?? "—"}/{summary.worst_match.deaths ?? "—"}/{summary.worst_match.assists ?? "—"} · K/D {fmtNum(summary.worst_match.kd)}
                      </div>
                    </div>
                  )}
                </div>
              </ScrollSection>
            )}

            {/* 5.1 Performance Trends */}
            <ScrollSection>
              <div style={{ display: "grid", gap: "12px" }}>
                {rawTrends && rawTrends.labels.length > 0 && (
                  <ChartWindowBar
                    windowMode={windowMode}
                    onChangeMode={setWindowMode}
                    customStart={customStart}
                    customEnd={customEnd}
                    onChangeStart={setCustomStart}
                    onChangeEnd={setCustomEnd}
                    totalMatches={rawTrends.labels.length}
                    shownMatches={trends?.labels.length ?? 0}
                    hasDates={Boolean(rawTrends.dates && rawTrends.dates.some(Boolean))}
                  />
                )}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))", gap: "12px" }}>
                  {kdProgressionOption && (
                    <div className="fm-panel chart-card">
                      <div className="chart-title">
                        <span className="mono" style={{ fontSize: "10.5px", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                          K/D &amp; Rolling Form Progression
                        </span>
                        <TrendingUp
                          size={13}
                          color="var(--game-primary)"
                          style={{ filter: "drop-shadow(0 0 6px rgba(255, 59, 78, 0.5))" }}
                        />
                      </div>
                      <EChart option={kdProgressionOption} height={275} />
                    </div>
                  )}

                  {winRateOption && (
                    <div className="fm-panel chart-card">
                      <div className="chart-title">
                        <span className="mono" style={{ fontSize: "10.5px", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                          Win-Rate Progression (%)
                        </span>
                        <Award
                          size={13}
                          color="var(--status-good)"
                          style={{ filter: "drop-shadow(0 0 6px rgba(46, 255, 159, 0.5))" }}
                        />
                      </div>
                      <EChart option={winRateOption} height={275} />
                    </div>
                  )}

                  {kdaKillsOption && (
                    <div className="fm-panel chart-card">
                      <div className="chart-title">
                        <span className="mono" style={{ fontSize: "10.5px", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                          Kills &amp; KDA Match Trajectory
                        </span>
                        <Crosshair
                          size={13}
                          color="var(--game-hover)"
                          style={{ filter: "drop-shadow(0 0 6px rgba(0, 245, 220, 0.5))" }}
                        />
                      </div>
                      <EChart option={kdaKillsOption} height={275} />
                    </div>
                  )}

                  {combatQualityOption && (
                    <div className="fm-panel chart-card">
                      <div className="chart-title">
                        <span className="mono" style={{ fontSize: "10.5px", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                          Damage &amp; Headshot Percentage Trends
                        </span>
                        <Activity
                          size={13}
                          color="var(--status-warn)"
                          style={{ filter: "drop-shadow(0 0 6px rgba(255, 184, 48, 0.5))" }}
                        />
                      </div>
                      <EChart option={combatQualityOption} height={275} />
                    </div>
                  )}

                  {kdDistOption && (
                    <div className="fm-panel chart-card">
                      <div className="chart-title" style={{ gap: "8px", flexWrap: "wrap" }}>
                        <span className="mono" style={{ fontSize: "10.5px", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                          K/D Statistical Distribution Curve
                        </span>
                        <span className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>
                          {consistency?.kd_distribution
                            ? `Min ${consistency.kd_distribution.boxplot[0]} · Med ${consistency.kd_distribution.boxplot[2]} · Max ${consistency.kd_distribution.boxplot[4]}`
                            : ""}
                        </span>
                      </div>
                      <EChart option={kdDistOption} height={250} />
                    </div>
                  )}

                  {scatterCorrelationOption && (
                    <div className="fm-panel chart-card">
                      <div className="chart-title">
                        <span className="mono" style={{ fontSize: "10.5px", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                          Damage vs K/D Correlation (Scatter Plot)
                        </span>
                        <Crosshair
                          size={13}
                          color="var(--game-hover)"
                          style={{ filter: "drop-shadow(0 0 6px rgba(0, 245, 220, 0.5))" }}
                        />
                      </div>
                      <EChart option={scatterCorrelationOption} height={250} />
                    </div>
                  )}
                </div>
              </div>
            </ScrollSection>

            {/* 5.4 Consistency Analysis + 5.5 Evidence-Backed Insights */}
            <ScrollSection>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))", gap: "12px" }}>
                <div className="fm-panel" style={{ padding: "18px", display: "grid", gap: "12px", alignContent: "start" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
                      STATISTICAL CONSISTENCY ANALYSIS
                    </span>
                    <ShieldCheck size={15} color="var(--game-primary)" />
                  </div>

                  {consistency?.available ? (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
                        <div className="fm-panel-elevated" style={{ padding: "10px" }}>
                          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>STD DEV (σ)</div>
                          <div className="mono" style={{ fontSize: "16px", fontWeight: 700 }}>{fmtNum(consistency.kd_std_dev, 3)}</div>
                        </div>
                        <div className="fm-panel-elevated" style={{ padding: "10px" }}>
                          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>VARIANCE (σ²)</div>
                          <div className="mono" style={{ fontSize: "16px", fontWeight: 700 }}>{fmtNum(consistency.kd_variance, 4)}</div>
                        </div>
                        <div className="fm-panel-elevated" style={{ padding: "10px" }}>
                          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>CV %</div>
                          <div className="mono" style={{ fontSize: "16px", fontWeight: 700 }}>
                            {consistency.coefficient_of_variation_pct !== null && consistency.coefficient_of_variation_pct !== undefined
                              ? `${consistency.coefficient_of_variation_pct}%`
                              : "—"}
                          </div>
                        </div>
                        <div className="fm-panel-elevated" style={{ padding: "10px" }}>
                          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>AVG SWING</div>
                          <div className="mono" style={{ fontSize: "16px", fontWeight: 700 }}>{fmtNum(consistency.avg_match_to_match_swing, 3)}</div>
                        </div>
                        <div className="fm-panel-elevated" style={{ padding: "10px" }}>
                          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>RECENT WINDOW</div>
                          <div className="mono" style={{ fontSize: "16px", fontWeight: 700 }}>{fmtNum(consistency.recent_kd_mean, 2)}</div>
                        </div>
                        <div className="fm-panel-elevated" style={{ padding: "10px" }}>
                          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>SAMPLE N</div>
                          <div className="mono" style={{ fontSize: "16px", fontWeight: 700 }}>{consistency.sample_size ?? 0}</div>
                        </div>
                      </div>

                      <div style={{ display: "grid", gap: "6px" }}>
                        {consistencyExplanations.map(([key, text]) => (
                          <div key={key} style={{ fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                            <strong className="mono" style={{ color: "var(--text-primary)", fontSize: "11px" }}>
                              {key.toUpperCase()}:
                            </strong>{" "}
                            {text}
                          </div>
                        ))}
                      </div>

                      {outliers.length > 0 && (
                        <CollapsibleSection
                          title="STATISTICAL OUTLIERS (|Z| ≥ 2.0)"
                          count={outliers.length}
                          countLabel={`${uniqueOutlierMatches} UNIQUE MATCH${uniqueOutlierMatches === 1 ? "" : "ES"}`}
                          badgeColor="var(--status-warn)"
                          defaultOpen={false}
                          summary={
                            peakOutlier
                              ? `Peak deviation: ${peakOutlier.label} (${peakOutlier.kd} K/D, z = ${peakOutlier.z_score}) across ${uniqueOutlierMatches} distinct match(es). Grouped by match ID to avoid double-counting.`
                              : `${outliers.length} outlier entries across ${uniqueOutlierMatches} matches.`
                          }
                          testId="statistical-outliers-section"
                        >
                          <div style={{ display: "grid", gap: "10px", paddingTop: "4px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                              <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                                Showing {outliers.length} outlier entries across {uniqueOutlierMatches} match(es)
                              </div>
                              <div style={{ display: "flex", gap: "6px" }}>
                                <button
                                  type="button"
                                  className={`fm-btn ${outlierViewMode === "grouped" ? "is-selected" : ""}`}
                                  style={{ fontSize: "11px", padding: "4px 10px" }}
                                  onClick={() => setOutlierViewMode("grouped")}
                                >
                                  Grouped by Match ({outlierGroups.length})
                                </button>
                                <button
                                  type="button"
                                  className={`fm-btn ${outlierViewMode === "table" ? "is-selected" : ""}`}
                                  style={{ fontSize: "11px", padding: "4px 10px" }}
                                  onClick={() => setOutlierViewMode("table")}
                                >
                                  All Records Table ({outliers.length})
                                </button>
                              </div>
                            </div>

                            {outlierViewMode === "grouped" ? (
                              <div style={{ maxHeight: "420px", overflowY: "auto", display: "grid", gap: "6px", paddingRight: "4px" }}>
                                {outlierGroups.map((grp) => {
                                  const isOpen = Boolean(expandedOutlierGroups[grp.group_key]);
                                  return (
                                    <div key={grp.group_key} className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedOutlierGroups((prev) => ({
                                            ...prev,
                                            [grp.group_key]: !prev[grp.group_key],
                                          }))
                                        }
                                        style={{
                                          width: "100%",
                                          background: "none",
                                          border: "none",
                                          padding: 0,
                                          display: "flex",
                                          justifyContent: "space-between",
                                          alignItems: "center",
                                          gap: "10px",
                                          cursor: "pointer",
                                          color: "var(--text-primary)",
                                          textAlign: "left",
                                        }}
                                      >
                                        <span className="mono" style={{ fontSize: "12px", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "6px" }}>
                                          {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                          Match {grp.match_id ?? grp.group_key}
                                          {grp.date ? ` · ${grp.date}` : ""}
                                        </span>
                                        <span className="mono" style={{ fontSize: "11px", color: "var(--status-warn)" }}>
                                          {grp.count} {grp.count === 1 ? "entry" : "entries"} · max |z| = {grp.max_abs_z}
                                        </span>
                                      </button>
                                      {isOpen && (
                                        <div style={{ marginTop: "8px", borderTop: "1px solid var(--border-subtle)", paddingTop: "8px", display: "grid", gap: "4px" }}>
                                          {grp.entries.map((e, eIdx) => (
                                            <div key={eIdx} className="mono" style={{ display: "flex", justifyContent: "space-between", gap: "10px", fontSize: "11.5px", color: "var(--text-secondary)", flexWrap: "wrap" }}>
                                              <span>
                                                {e.player ? `${e.player} · ` : ""}
                                                {e.agent ? `${e.agent} · ` : ""}
                                                {e.direction}
                                              </span>
                                              <span>
                                                {e.metric ?? "K/D"} {e.kd} · z = {e.z_score}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <CollapsibleDataTable
                                title="ALL STATISTICAL OUTLIER ENTRIES"
                                rows={outliers}
                                columns={[
                                  { key: "match_id", label: "Match ID" },
                                  { key: "label", label: "Observation" },
                                  { key: "player", label: "Player" },
                                  { key: "agent", label: "Agent" },
                                  { key: "metric", label: "Metric" },
                                  { key: "kd", label: "K/D", numeric: true },
                                  { key: "z_score", label: "Z-Score", numeric: true },
                                  { key: "direction", label: "Direction" },
                                ]}
                                defaultOpen={true}
                                pageSizeDefault={25}
                              />
                            )}
                          </div>
                        </CollapsibleSection>
                      )}
                    </>
                  ) : (
                    <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                      Need at least 2 matches with numeric K/D for dispersion and variance metrics.
                    </div>
                  )}
                </div>

                <div className="fm-panel" style={{ padding: "18px", display: "grid", gap: "10px", alignContent: "start" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="mono" style={{ fontSize: "11px", color: "var(--game-hover)" }}>
                      EVIDENCE-BACKED AUTOMATED INSIGHTS
                    </span>
                    <Download size={14} color="var(--game-hover)" />
                  </div>

                  {intel.intelligence_insights.map((item, idx) => (
                    <div
                      key={idx}
                      className="fm-panel-elevated"
                      style={{
                        padding: "11px 13px",
                        borderLeft: "2px solid var(--game-primary)",
                        display: "grid",
                        gap: "4px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
                        <span className="mono" style={{ fontSize: "10px", color: "var(--game-primary)" }}>
                          {item.category}
                        </span>
                        <span className="fm-tag">n = {item.sample_size}</span>
                      </div>
                      <div style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--text-primary)" }}>
                        {item.headline}
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                        {item.evidence}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </ScrollSection>

            {/* 5.2 Agent Intelligence + 5.3 Map Intelligence */}
            <ScrollSection>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))", gap: "12px" }}>
                <div className="fm-panel" style={{ padding: "18px", display: "grid", gap: "12px", alignContent: "start" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
                      AGENT INTELLIGENCE
                    </span>
                    <Layers size={14} color="var(--game-primary)" />
                  </div>

                  {intel.agent_intelligence.available ? (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "8px" }}>
                        {intel.agent_intelligence.most_played && (
                          <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>MOST PLAYED AGENT</div>
                            <div style={{ fontSize: "15px", fontWeight: 700 }}>{intel.agent_intelligence.most_played}</div>
                            {mostPlayedAgent && (
                              <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                                {mostPlayedAgent.matches} matches ({mostPlayedAgent.usage_pct}%)
                              </div>
                            )}
                          </div>
                        )}
                        {intel.agent_intelligence.best_performing && (
                          <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>TOP PERFORMING AGENT</div>
                            <div style={{ fontSize: "15px", fontWeight: 700, color: "var(--status-good)" }}>
                              {intel.agent_intelligence.best_performing}
                            </div>
                            {bestAgent && (
                              <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                                K/D {fmtNum(bestAgent.avg_kd)} · WR{" "}
                                {bestAgent.win_rate !== null ? `${bestAgent.win_rate}%` : "—"}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {(intel.agent_intelligence.unrecognised_agents?.length ?? 0) > 0 && (
                        <div className="fm-panel-elevated" style={{ padding: "8px 10px", borderLeft: "2px solid var(--status-warn)", fontSize: "11.5px", color: "var(--status-warn)", display: "flex", gap: "8px", alignItems: "center" }}>
                          <ShieldAlert size={14} style={{ flexShrink: 0 }} />
                          <span>
                            Excluded {intel.agent_intelligence.excluded_agent_records ?? intel.agent_intelligence.unrecognised_agents?.length} non-agent entry/entries ({intel.agent_intelligence.unrecognised_agents?.slice(0, 4).join(", ")}). Only verified VALORANT agents appear below.
                          </span>
                        </div>
                      )}

                      <CollapsibleDataTable
                        title="VERIFIED AGENT INTELLIGENCE TABLE"
                        rows={intel.agent_intelligence.agents}
                        columns={[
                          { key: "agent", label: "Agent" },
                          { key: "matches", label: "Matches", numeric: true },
                          { key: "usage_pct", label: "Usage %", numeric: true },
                          { key: "win_rate", label: "Win %", numeric: true },
                          { key: "avg_kd", label: "Avg K/D", numeric: true },
                          { key: "avg_acs", label: "Avg ACS", numeric: true },
                          { key: "kd_std", label: "K/D σ", numeric: true },
                        ]}
                        summary={
                          mostPlayedAgent
                            ? `Most played: ${mostPlayedAgent.agent} (${mostPlayedAgent.matches} matches) · ${intel.agent_intelligence.agents.length} verified agents.`
                            : `${intel.agent_intelligence.agents.length} verified agents analysed.`
                        }
                        defaultOpen={false}
                        pageSizeDefault={25}
                      />
                    </>
                  ) : (
                    <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                      No agent column mapped in this dataset. Agent metrics are not fabricated when absent.
                    </div>
                  )}
                </div>

                <div className="fm-panel" style={{ padding: "18px", display: "grid", gap: "12px", alignContent: "start" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="mono" style={{ fontSize: "11px", color: "var(--game-hover)" }}>
                      MAP INTELLIGENCE
                    </span>
                    <MapIcon size={14} color="var(--game-hover)" />
                  </div>

                  {intel.map_intelligence.available ? (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: "8px" }}>
                        {intel.map_intelligence.most_played && (
                          <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>MOST PLAYED MAP</div>
                            <div style={{ fontSize: "15px", fontWeight: 700 }}>{intel.map_intelligence.most_played}</div>
                            {mostPlayedMap && (
                              <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                                {mostPlayedMap.matches} matches
                              </div>
                            )}
                          </div>
                        )}
                        {intel.map_intelligence.best_performing && (
                          <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>STRONGEST MAP</div>
                            <div style={{ fontSize: "15px", fontWeight: 700, color: "var(--status-good)" }}>
                              {intel.map_intelligence.best_performing}
                            </div>
                            {bestMap && (
                              <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                                {bestMap.win_rate !== null
                                  ? `${bestMap.win_rate}% WR`
                                  : `K/D ${fmtNum(bestMap.avg_kd)}`}
                              </div>
                            )}
                          </div>
                        )}
                        {intel.map_intelligence.worst_performing && (
                          <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>WEAKEST MAP</div>
                            <div style={{ fontSize: "15px", fontWeight: 700, color: "var(--status-bad)" }}>
                              {intel.map_intelligence.worst_performing}
                            </div>
                            {worstMap && (
                              <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                                {worstMap.win_rate !== null
                                  ? `${worstMap.win_rate}% WR`
                                  : `K/D ${fmtNum(worstMap.avg_kd)}`}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <CollapsibleDataTable
                        title="MAP PERFORMANCE BREAKDOWN"
                        rows={intel.map_intelligence.maps}
                        columns={[
                          { key: "map", label: "Map" },
                          { key: "matches", label: "Matches", numeric: true },
                          { key: "wins", label: "Wins", numeric: true },
                          { key: "win_rate", label: "Win %", numeric: true },
                          { key: "avg_kd", label: "Avg K/D", numeric: true },
                          { key: "avg_acs", label: "Avg ACS", numeric: true },
                          { key: "avg_damage", label: "Avg Damage", numeric: true },
                        ]}
                        summary={
                          bestMap
                            ? `Strongest: ${bestMap.map} (${bestMap.win_rate ?? "—"}% WR) · ${intel.map_intelligence.maps.length} maps tracked.`
                            : `${intel.map_intelligence.maps.length} maps tracked.`
                        }
                        defaultOpen={false}
                        pageSizeDefault={25}
                      />
                    </>
                  ) : (
                    <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                      No map column mapped in this dataset. Map metrics are only shown when map values exist.
                    </div>
                  )}
                </div>
              </div>
            </ScrollSection>
          </>
        )}
      </div>
    </div>
  );
}
