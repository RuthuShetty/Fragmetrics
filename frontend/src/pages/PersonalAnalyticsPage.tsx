import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  RotateCcw,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import type { EChartsOption } from "echarts";
import { useDataset } from "../state/DatasetContext";
import { useAuth } from "../state/AuthContext";
import { useTheme } from "../theme/ThemeProvider";
import {
  baseChartOption,
  getChartPalette,
  responsiveTimeAxisConfig,
  sliceTrendsByWindow,
  type ChartWindowMode,
} from "../theme/echartsTheme";
import {
  deleteDatasetSession,
  downloadDatasetExport,
  fetchCanonicalFields,
  fetchDatasetState,
  fetchMyDatasets,
  getBlankTemplateUrl,
  loadDemoDataset,
  processDataset,
  queryDatasetAnalytics,
  selectExcelSheet,
  updateDatasetMapping,
  uploadDatasetFileWithProgress,
  type CanonicalFieldDef,
  type OwnedDatasetSummary,
} from "../services/api";
import { AgentPerformanceAnalysis } from "../components/AgentPerformanceAnalysis";
import { DemoModeBadge } from "../components/DemoModeBadge";
import { EChart } from "../components/EChart";
import { GameLogo } from "../components/GameEmblem";
import { CollapsibleDataTable } from "../components/CollapsibleDataSection";
import { ChartWindowBar } from "../components/ChartWindowBar";
import { ScrollSection } from "../components/ScrollReveal";
import "./OverviewPage.css";

const GRAINS = [
  { id: "match", label: "Match-level" },
  { id: "player_match", label: "Player-match-level" },
  { id: "round", label: "Round-level" },
  { id: "event", label: "Event-level" },
];

export default function PersonalAnalyticsPage() {
  const {
    session,
    analytics,
    filters,
    dateFrom,
    dateTo,
    isDemoMode,
    hasPersonalDataset,
    setSession,
    setAnalytics,
    enterDemoMode,
    exitDemoMode,
    setFilters,
    setDateFrom,
    setDateTo,
    setActiveBusy,
    resetAll,
    createRequestSignal,
    isCurrentRequest,
  } = useDataset();
  const { session: authSession, continueAsGuest } = useAuth();
  const { gameId, accentId, resolvedTheme } = useTheme();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [dragOver, setDragOver] = useState(false);
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [inspectedMatch, setInspectedMatch] = useState<Record<string, unknown> | null>(null);

  const [canonicalFields, setCanonicalFields] = useState<CanonicalFieldDef[]>([]);
  const [myDatasets, setMyDatasets] = useState<OwnedDatasetSummary[]>([]);
  const [mappings, setMappings] = useState<Record<string, string | null>>({});
  const [confirmedGrain, setConfirmedGrain] = useState<string>("player_match");
  const [hsDenom, setHsDenom] = useState<string>("");
  const [dropDuplicates, setDropDuplicates] = useState(false);
  const [showMappingEditor, setShowMappingEditor] = useState(true);
  const [windowMode, setWindowMode] = useState<ChartWindowMode>("all");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  const palette = useMemo(
    () => getChartPalette(gameId, accentId, resolvedTheme),
    [gameId, accentId, resolvedTheme]
  );

  const refreshSavedList = () => {
    fetchMyDatasets()
      .then((res) => setMyDatasets(res.datasets))
      .catch(() => setMyDatasets([]));
  };

  useEffect(() => {
    fetchCanonicalFields().then((r) => setCanonicalFields(r.fields)).catch(() => undefined);
    refreshSavedList();
  }, [authSession?.mode, authSession?.email]);

  useEffect(() => {
    if (!session) return;
    setMappings(session.confirmed_mappings ?? {});
    setConfirmedGrain(session.confirmed_grain ?? "player_match");
    setHsDenom(session.headshot_denominator ?? "");
  }, [session?.dataset_id, session?.selected_sheet]);

  useEffect(() => {
    if (!session?.standardised) return;
    const { signal, gameAtStart, seq } = createRequestSignal();
    queryDatasetAnalytics(
      session.dataset_id,
      {
        game_id: "valorant",
        filters,
        date_from: dateFrom || null,
        date_to: dateTo || null,
      },
      signal
    )
      .then((res) => {
        if (isCurrentRequest(gameAtStart, seq)) setAnalytics(res, "valorant");
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Analytics calculation failed");
      });
  }, [session?.dataset_id, session?.standardised, filters, dateFrom, dateTo]);

  useEffect(() => {
    setInspectedMatch(null);
  }, [session?.dataset_id, isDemoMode]);

  useEffect(() => {
    if (searchParams.get("demo") === "1" && !isDemoMode && !demoLoading) {
      setSearchParams({}, { replace: true });
      void handleExploreDemo();
    }
  }, [searchParams, isDemoMode, demoLoading, setSearchParams]);

  const handleUpload = async (file: File) => {
    setError(null);
    setNotice(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".xlsx")) {
      setError("Unsupported file format. Please upload a .csv or .xlsx VALORANT dataset.");
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setError("File exceeds the 100 MB upload limit.");
      return;
    }

    setUploading(true);
    setActiveBusy(true);
    setUploadPct(12);
    try {
      if (!authSession) {
        await continueAsGuest();
      }
      const ds = await uploadDatasetFileWithProgress(file, setUploadPct);
      setSession(ds, "valorant");
      setAnalytics(null, "valorant");
      setShowMappingEditor(true);
      setInspectedMatch(null);
      setNotice(
        `Uploaded ${ds.filename} (${ds.row_count} rows, ${ds.column_count} cols). Review column mapping below and click Run Analysis.`
      );
      refreshSavedList();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      setActiveBusy(false);
      setUploadPct(0);
    }
  };

  const handleExploreDemo = async () => {
    setError(null);
    setNotice(null);
    setDemoLoading(true);
    setActiveBusy(true);
    try {
      if (!authSession) {
        await continueAsGuest();
      }
      const ds = await loadDemoDataset();
      const an = await queryDatasetAnalytics(ds.dataset_id, { game_id: "valorant" });
      enterDemoMode(ds, an, "valorant");
      setShowMappingEditor(false);
      setInspectedMatch(null);
      setNotice(
        `Demo Mode active: loaded ${ds.row_count} synthetic VALORANT matches through the 9-stage ETL pipeline (isolated from personal account data).`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed loading demo dataset");
    } finally {
      setDemoLoading(false);
      setActiveBusy(false);
    }
  };

  const handleExitDemo = () => {
    const demoId = isDemoMode ? session?.dataset_id : undefined;
    setInspectedMatch(null);
    exitDemoMode("valorant");
    if (demoId) {
      void deleteDatasetSession(demoId).catch(() => undefined);
    }
    setNotice(
      hasPersonalDataset
        ? "Exited Demo Mode and restored your active personal dataset."
        : "Exited Demo Mode. Upload a CSV or XLSX dataset whenever ready."
    );
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleUpload(file);
  };

  const handleSheetChange = async (sheet: string) => {
    if (!session) return;
    setError(null);
    setProcessing(true);
    setActiveBusy(true);
    try {
      const updated = await selectExcelSheet(session.dataset_id, sheet);
      setSession(updated, "valorant");
      setAnalytics(null, "valorant");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed changing Excel worksheet");
    } finally {
      setProcessing(false);
      setActiveBusy(false);
    }
  };

  const handleConfirmAndAnalyse = async () => {
    if (!session) return;
    setError(null);
    setNotice(null);
    setProcessing(true);
    setActiveBusy(true);
    try {
      const mapped = await updateDatasetMapping(session.dataset_id, {
        confirmed_game: "valorant",
        confirmed_grain: confirmedGrain,
        confirmed_mappings: mappings,
        headshot_denominator: hsDenom || null,
        duration_unit: session.duration_unit ?? "minutes",
      });
      if (mapped.validation_errors.length > 0) {
        setSession(mapped, "valorant");
        setError(mapped.validation_errors[0].message);
        return;
      }
      const processed = await processDataset(session.dataset_id, {
        drop_duplicates: dropDuplicates,
        coerce_negatives_to_nan: true,
        persist_to_postgres: true,
      });
      setSession(processed, "valorant");
      const res = await queryDatasetAnalytics(processed.dataset_id, { game_id: "valorant" });
      setAnalytics(res, "valorant");
      setShowMappingEditor(false);
      refreshSavedList();
      setNotice(`Analysed ${processed.row_count} rows cleanly.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed processing dataset");
    } finally {
      setProcessing(false);
      setActiveBusy(false);
    }
  };

  const handleDeleteActive = async () => {
    if (!session) return;
    try {
      await deleteDatasetSession(session.dataset_id);
      resetAll("valorant");
      refreshSavedList();
      setNotice("Dataset removed from active workspace.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed deleting dataset");
    }
  };

  const handleSwitchDataset = async (dsId: string) => {
    setError(null);
    try {
      const ds = await fetchDatasetState(dsId);
      setSession(ds, "valorant");
      if (ds.standardised) {
        const res = await queryDatasetAnalytics(ds.dataset_id, { game_id: "valorant" });
        setAnalytics(res, "valorant");
        setShowMappingEditor(false);
      } else {
        setAnalytics(null, "valorant");
        setShowMappingEditor(true);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to load dataset");
    }
  };

  const rawTrends = analytics?.performance_intelligence?.trends;
  const slicedTrends = useMemo(
    () => sliceTrendsByWindow(rawTrends, windowMode, customStart, customEnd),
    [rawTrends, windowMode, customStart, customEnd]
  );

  const kdLineOption = useMemo<EChartsOption | null>(() => {
    const t = slicedTrends;
    if (!t || t.labels.length === 0) return null;
    const axis = responsiveTimeAxisConfig(t.labels, palette);
    return {
      ...baseChartOption(palette),
      grid: { left: 48, right: 24, top: 38, bottom: axis.gridBottom, containLabel: true },
      legend: { top: 4, left: "center", textStyle: { color: palette.muted, fontSize: 11 } },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: axis.xAxis,
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.muted, fontSize: 11 },
      },
      dataZoom: axis.dataZoom,
      series: [
        {
          name: "Match K/D",
          type: "line",
          smooth: 0.25,
          showSymbol: axis.showSymbols,
          symbol: "circle",
          symbolSize: 6.5,
          lineStyle: { color: palette.luminous.crimson, width: 2.4 },
          itemStyle: { color: palette.luminous.crimson },
          data: t.kd,
        },
        {
          name: "Rolling 3-Match K/D",
          type: "line",
          smooth: 0.3,
          showSymbol: axis.showSymbols,
          symbol: "diamond",
          symbolSize: 6,
          lineStyle: { color: palette.luminous.teal, width: 2.2, type: "dashed" },
          itemStyle: { color: palette.luminous.teal },
          data: t.rolling_3_kd,
        },
      ],
    };
  }, [slicedTrends, palette]);

  const winRateLineOption = useMemo<EChartsOption | null>(() => {
    const t = slicedTrends;
    if (!t || !t.win_rate_rolling.some((v) => v !== null)) return null;
    const axis = responsiveTimeAxisConfig(t.labels, palette);
    return {
      ...baseChartOption(palette),
      grid: { left: 48, right: 24, top: 38, bottom: axis.gridBottom, containLabel: true },
      legend: { top: 4, left: "center", textStyle: { color: palette.muted, fontSize: 11 } },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: axis.xAxis,
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.muted, fontSize: 11, formatter: "{value}%" },
      },
      dataZoom: axis.dataZoom,
      series: [
        {
          name: "Rolling Win Rate %",
          type: "line",
          smooth: 0.25,
          showSymbol: axis.showSymbols,
          symbol: "circle",
          symbolSize: 6.5,
          lineStyle: { color: palette.luminous.green, width: 2.5 },
          itemStyle: { color: palette.luminous.green },
          areaStyle: { color: "rgba(52, 245, 153, 0.14)" },
          data: t.win_rate_rolling,
        },
      ],
    };
  }, [slicedTrends, palette]);

  const killsDeathsLineOption = useMemo<EChartsOption | null>(() => {
    const t = slicedTrends;
    if (!t || t.labels.length === 0) return null;
    const hasDeaths = (t.deaths ?? []).some((v) => v !== null);
    const axis = responsiveTimeAxisConfig(t.labels, palette);
    return {
      ...baseChartOption(palette),
      grid: { left: 48, right: 24, top: 40, bottom: axis.gridBottom, containLabel: true },
      legend: { top: 4, left: "center", textStyle: { color: palette.muted, fontSize: 11 } },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: axis.xAxis,
      yAxis: {
        type: "value",
        name: "Count",
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.muted, fontSize: 11 },
      },
      dataZoom: axis.dataZoom,
      series: [
        {
          name: "Kills",
          type: "line",
          smooth: 0.25,
          showSymbol: axis.showSymbols,
          symbol: "circle",
          symbolSize: 6.5,
          lineStyle: { color: palette.luminous.crimson, width: 2.4 },
          itemStyle: { color: palette.luminous.crimson },
          data: t.kills,
        },
        ...(hasDeaths
          ? [
              {
                name: "Deaths",
                type: "line" as const,
                smooth: 0.25,
                showSymbol: axis.showSymbols,
                symbol: "circle",
                symbolSize: 5.5,
                lineStyle: { color: palette.luminous.cyan, width: 2.2, type: "dashed" as const },
                itemStyle: { color: palette.luminous.cyan },
                data: t.deaths ?? [],
              },
            ]
          : []),
      ],
    };
  }, [slicedTrends, palette]);

  const combatTrendOption = useMemo<EChartsOption | null>(() => {
    const t = slicedTrends;
    if (!t || t.labels.length === 0) return null;
    const hasDmg = t.damage.some((v) => v !== null);
    const hasHs = t.headshot_pct.some((v) => v !== null);
    if (!hasDmg && !hasHs) return null;
    const axis = responsiveTimeAxisConfig(t.labels, palette);
    return {
      ...baseChartOption(palette),
      grid: { left: 52, right: 44, top: 40, bottom: axis.gridBottom, containLabel: true },
      legend: { top: 4, left: "center", textStyle: { color: palette.muted, fontSize: 11 } },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: axis.xAxis,
      yAxis:
        hasDmg && hasHs
          ? [
              { type: "value", name: "Damage", splitLine: { lineStyle: { color: palette.gridLine } }, axisLabel: { color: palette.muted, fontSize: 11 } },
              { type: "value", name: "HS %", splitLine: { show: false }, axisLabel: { color: palette.muted, fontSize: 11, formatter: "{value}%" } },
            ]
          : { type: "value", name: hasDmg ? "Damage" : "HS %", splitLine: { lineStyle: { color: palette.gridLine } }, axisLabel: { color: palette.muted, fontSize: 11 } },
      dataZoom: axis.dataZoom,
      series: [
        ...(hasDmg
          ? [
              {
                name: "Damage Dealt",
                type: "line" as const,
                yAxisIndex: 0,
                smooth: 0.25,
                showSymbol: axis.showSymbols,
                symbol: "circle",
                symbolSize: 6.5,
                lineStyle: { color: palette.luminous.amber, width: 2.4 },
                itemStyle: { color: palette.luminous.amber },
                data: t.damage,
              },
            ]
          : []),
        ...(hasHs
          ? [
              {
                name: "Headshot %",
                type: "line" as const,
                yAxisIndex: hasDmg ? 1 : 0,
                smooth: 0.25,
                showSymbol: axis.showSymbols,
                symbol: "diamond",
                symbolSize: 6,
                lineStyle: { color: palette.luminous.teal, width: 2.3 },
                itemStyle: { color: palette.luminous.teal },
                data: t.headshot_pct,
              },
            ]
          : []),
      ],
    };
  }, [slicedTrends, palette]);

  const kdDistributionOption = useMemo<EChartsOption | null>(() => {
    const dist = analytics?.performance_intelligence?.consistency?.kd_distribution;
    if (!dist || dist.counts.length === 0) return null;
    return {
      ...baseChartOption(palette),
      grid: { left: 48, right: 20, top: 32, bottom: 32, containLabel: true },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: {
        type: "category",
        data: dist.ranges,
        boundaryGap: false,
        axisLabel: { color: palette.muted, fontSize: 10.5, fontFamily: "JetBrains Mono, monospace", hideOverlap: true },
      },
      yAxis: {
        type: "value",
        name: "Matches",
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.gridLine } },
        axisLabel: { color: palette.muted, fontSize: 11 },
      },
      series: [
        {
          name: "Match Frequency",
          type: "line",
          smooth: 0.35,
          symbol: "circle",
          symbolSize: 6.5,
          lineStyle: { color: palette.luminous.crimson, width: 2.5 },
          itemStyle: { color: palette.luminous.crimson },
          areaStyle: { color: "rgba(255, 59, 78, 0.16)" },
          data: dist.counts,
        },
      ],
    };
  }, [analytics?.performance_intelligence?.consistency?.kd_distribution, palette]);

  const scatterDamageKdOption = useMemo<EChartsOption | null>(() => {
    const pts = analytics?.performance_intelligence?.consistency?.scatter_damage_kd;
    if (!pts || pts.length < 3) return null;
    return {
      ...baseChartOption(palette),
      grid: { left: 52, right: 24, top: 28, bottom: 42, containLabel: true },
      tooltip: {
        trigger: "item",
        backgroundColor: palette.surface,
        borderColor: palette.border,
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
  }, [analytics?.performance_intelligence?.consistency?.scatter_damage_kd, palette]);

  const mapProfileLineOption = useMemo<EChartsOption | null>(() => {
    const maps = analytics?.performance_intelligence?.map_intelligence?.maps;
    if (!maps || maps.length === 0) return null;
    const hasWr = maps.some((m) => m.win_rate !== null);
    const hasKd = maps.some((m) => m.avg_kd !== null);
    if (!hasWr && !hasKd) return null;
    return {
      ...baseChartOption(palette),
      grid: { left: 48, right: 44, top: 44, bottom: 26, containLabel: true },
      legend: { top: 4, left: "center", textStyle: { color: palette.muted, fontSize: 11 } },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: {
        type: "category",
        data: maps.map((m) => `${m.map} (n=${m.matches})`),
        axisLabel: { color: palette.muted, fontSize: 11, fontFamily: "JetBrains Mono, monospace" },
      },
      yAxis: [
        ...(hasWr
          ? [
              {
                type: "value" as const,
                name: "Win %",
                min: 0,
                max: 100,
                splitLine: { lineStyle: { color: palette.gridLine } },
                axisLabel: { color: palette.muted, fontSize: 11, formatter: "{value}%" },
              },
            ]
          : []),
        ...(hasKd
          ? [
              {
                type: "value" as const,
                name: "Map K/D",
                splitLine: { show: !hasWr, lineStyle: { color: palette.gridLine } },
                axisLabel: { color: palette.muted, fontSize: 11 },
              },
            ]
          : []),
      ],
      series: [
        ...(hasWr
          ? [
              {
                name: "Map Win Rate %",
                type: "line" as const,
                yAxisIndex: 0,
                smooth: false,
                symbol: "circle",
                symbolSize: 9.5,
                lineStyle: { color: palette.luminous.crimson, width: 2.2, type: "dotted" as const },
                itemStyle: { color: palette.luminous.crimson },
                data: maps.map((m) => m.win_rate),
              },
            ]
          : []),
        ...(hasKd
          ? [
              {
                name: "Map Avg K/D",
                type: "line" as const,
                yAxisIndex: hasWr ? 1 : 0,
                smooth: false,
                symbol: "diamond",
                symbolSize: 9.5,
                lineStyle: { color: palette.luminous.teal, width: 2.2, type: "dashed" as const },
                itemStyle: { color: palette.luminous.teal },
                data: maps.map((m) => m.avg_kd),
              },
            ]
          : []),
      ],
    };
  }, [analytics?.performance_intelligence?.map_intelligence, palette]);

  const ps = analytics?.performance_intelligence?.personal_summary;
  const bestAgentDetail = analytics?.performance_intelligence?.agent_intelligence?.best_agent_detail;
  const bestMapDetail = analytics?.performance_intelligence?.map_intelligence?.best_map_detail;

  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId="valorant" size={36} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              PERSONAL VALORANT WORKSPACE // {authSession?.mode === "authenticated" ? `OWNER: ${authSession.email}` : "TEMPORARY GUEST SESSION"}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <h1 className="display-font" style={{ margin: "2px 0 4px", fontSize: "22px" }}>
                Personal Analytics &amp; Match Dataset Studio
              </h1>
              {isDemoMode && <DemoModeBadge onExit={handleExitDemo} compact />}
            </div>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)" }}>
              Upload CSV or XLSX match logs, inspect &amp; map columns accurately, and analyse
              personal K/D, win rate, agent usage, and map metrics.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <a href={getBlankTemplateUrl("valorant")} download className="fm-btn" style={{ fontSize: "12px" }}>
            <Download size={13} /> Blank CSV Template
          </a>
          {session && (
            <button type="button" className="fm-btn" onClick={() => setShowMappingEditor((v) => !v)} style={{ fontSize: "12px" }}>
              {showMappingEditor ? "Hide Inspection & Mapping" : "Review Mapping"}
            </button>
          )}
          {session && !isDemoMode && (
            <button type="button" className="fm-btn" onClick={handleDeleteActive} style={{ fontSize: "12px", color: "var(--status-bad)" }}>
              <Trash2 size={13} /> Remove Dataset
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

      {/* Upload Dropzone & Saved Session Switcher */}
      <ScrollSection>
        <div style={{ display: "grid", gridTemplateColumns: myDatasets.length > 0 ? "1.6fr 1fr" : "1fr", gap: "12px" }}>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className="fm-panel"
            style={{
              padding: "22px",
              borderStyle: "dashed",
              borderWidth: "1.5px",
              borderColor: dragOver ? "var(--game-hover)" : "var(--border-strong)",
              background: dragOver ? "var(--game-accent-soft)" : "var(--bg-surface)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "14px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <UploadCloud size={28} color="var(--game-primary)" />
              <div>
                <div className="display-font" style={{ fontSize: "15.5px", fontWeight: 700 }}>
                  {session
                    ? isDemoMode
                      ? `Upload Personal File to Replace Demo (${session.filename})`
                      : `Replace Active File (${session.filename})`
                    : "Drop VALORANT CSV or XLSX Dataset Here"}
                </div>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginTop: "3px" }}>
                  CSV or multi-sheet XLSX · Max 100 MB ·{" "}
                  {isDemoMode
                    ? "Currently exploring synthetic Demo Data — uploading transitions straight to your personal data"
                    : authSession?.mode === "authenticated"
                      ? "Private to your verified account"
                      : "Temporary guest session unless exported"}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx"
                aria-label="Upload VALORANT CSV or XLSX dataset"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUpload(f);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="fm-btn fm-btn-primary"
                disabled={uploading || demoLoading}
                onClick={() => fileInputRef.current?.click()}
              >
                <FolderOpen size={14} /> {uploading ? `Uploading ${uploadPct}%...` : "Browse CSV / XLSX"}
              </button>
              {!isDemoMode && (
                <button
                  type="button"
                  data-testid="explore-demo-btn"
                  className="fm-btn"
                  disabled={uploading || demoLoading}
                  onClick={() => void handleExploreDemo()}
                >
                  {demoLoading ? "Loading Demo..." : "EXPLORE DEMO DATA"}
                </button>
              )}
            </div>
          </div>

          {myDatasets.length > 0 && (
            <div className="fm-panel" style={{ padding: "14px", display: "grid", gap: "8px", alignContent: "start" }}>
              <div className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
                SESSION DATASETS ({myDatasets.length})
              </div>
              <div style={{ display: "grid", gap: "6px", maxHeight: "120px", overflowY: "auto" }}>
                {myDatasets.map((d) => (
                  <button
                    key={d.dataset_id}
                    type="button"
                    onClick={() => void handleSwitchDataset(d.dataset_id)}
                    className={`fm-btn ${session?.dataset_id === d.dataset_id ? "is-selected" : ""}`}
                    style={{ justifyContent: "space-between", padding: "6px 10px", fontSize: "12px" }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {d.filename} ({d.row_count}r)
                    </span>
                    <span className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>
                      {d.storage === "postgresql" ? "PGSQL" : d.is_guest ? "GUEST" : "MEM"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </ScrollSection>

      {/* Inspection Summary + Sheet Selector + Column Mapping */}
      {session && showMappingEditor && (
        <ScrollSection>
          <section className="fm-panel" style={{ padding: "18px", display: "grid", gap: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <div>
                <div className="mono" style={{ fontSize: "10.5px", color: "var(--game-primary)" }}>
                  DATASET INSPECTION // {session.filename}
                </div>
                <h2 className="display-font" style={{ margin: "2px 0 0", fontSize: "17px" }}>
                  {session.row_count} Rows · {session.column_count} Columns · {session.duplicate_row_count} Duplicate(s)
                </h2>
              </div>

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                {session.sheet_names.length > 0 && (
                  <select
                    className="fm-select"
                    aria-label="Select Excel worksheet"
                    value={session.selected_sheet ?? session.sheet_names[0]}
                    onChange={(e) => void handleSheetChange(e.target.value)}
                    style={{ width: "auto", minWidth: "150px" }}
                  >
                    {session.sheet_names.map((sh) => (
                      <option key={sh} value={sh}>
                        Sheet: {sh}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  className="fm-select"
                  aria-label="Dataset granularity"
                  value={confirmedGrain}
                  onChange={(e) => setConfirmedGrain(e.target.value)}
                  style={{ width: "auto" }}
                >
                  {GRAINS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Profiling quick tags */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <span className="fm-tag">
                Numeric: {session.columns.filter((c) => ["integer", "number"].includes(c.inferred_type)).length}
              </span>
              <span className="fm-tag">
                Dates: {session.columns.filter((c) => c.is_date_candidate).length}
              </span>
              <span className="fm-tag">
                Categorical: {session.columns.filter((c) => c.is_categorical).length}
              </span>
              <span className="fm-tag">
                Missing Cells: {session.columns.reduce((acc, c) => acc + c.null_count, 0)}
              </span>
            </div>

            {/* Mapping Table */}
            <div style={{ overflowX: "auto" }}>
              <table className="fm-table">
                <thead>
                  <tr>
                    <th>Source Column</th>
                    <th>Type</th>
                    <th>Missing %</th>
                    <th>Samples</th>
                    <th>Confidence</th>
                    <th>Canonical Field Mapping</th>
                  </tr>
                </thead>
                <tbody>
                  {session.mapping_suggestions.map((sug) => {
                    const prof = session.columns.find((c) => c.name === sug.source_column);
                    return (
                      <tr key={sug.source_column}>
                        <td className="mono" style={{ fontWeight: 600 }}>{sug.source_column}</td>
                        <td className="mono">{sug.inferred_type}</td>
                        <td className="mono">{prof ? `${prof.null_pct}%` : "0%"}</td>
                        <td className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                          {sug.sample_values.slice(0, 3).join(", ") || "—"}
                        </td>
                        <td>
                          <span
                            className="fm-tag"
                            style={{
                              color:
                                sug.confidence === "High"
                                  ? "var(--status-good)"
                                  : sug.confidence === "Medium"
                                    ? "var(--status-warn)"
                                    : "var(--text-muted)",
                            }}
                          >
                            {sug.confidence}
                          </span>
                        </td>
                        <td>
                          <select
                            className="fm-select"
                            aria-label={`Map column ${sug.source_column}`}
                            value={mappings[sug.source_column] ?? ""}
                            onChange={(e) =>
                              setMappings((prev) => ({
                                ...prev,
                                [sug.source_column]: e.target.value || null,
                              }))
                            }
                            style={{ padding: "4px 8px", fontSize: "12px" }}
                          >
                            <option value="">Ignore Column</option>
                            {canonicalFields.map((f) => (
                              <option key={f.name} value={f.name}>
                                {f.name} ({f.domain})
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Data Preview Rows (Collapsible + Paginated) */}
            {session.preview_rows.length > 0 && (
              <CollapsibleDataTable
                title="RAW DATASET PREVIEW"
                rows={session.preview_rows}
                totalCount={session.row_count}
                countLabel={`${session.column_count} COLUMNS · ${session.duplicate_row_count} DUPLICATES`}
                summary={`Showing up to ${session.preview_rows.length.toLocaleString()} raw uploaded rows (${session.row_count.toLocaleString()} total in file).`}
                defaultOpen={false}
                pageSizeDefault={25}
              />
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
              <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "center" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px" }}>
                  <input
                    type="checkbox"
                    checked={dropDuplicates}
                    onChange={(e) => setDropDuplicates(e.target.checked)}
                  />
                  Remove {session.duplicate_row_count} exact duplicate row(s)
                </label>

                {Object.values(mappings).includes("headshots") && (
                  <select
                    className="fm-select"
                    aria-label="Headshot denominator"
                    value={hsDenom}
                    onChange={(e) => setHsDenom(e.target.value)}
                    style={{ width: "auto", fontSize: "12px", padding: "4px 8px" }}
                  >
                    <option value="">Headshot Ratio Denominator...</option>
                    <option value="shots_hit">Headshots / Shots Hit</option>
                    <option value="kills">Headshots / Kills</option>
                  </select>
                )}
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <Link to="/app/pipeline" className="fm-btn" style={{ fontSize: "12px" }}>
                  Inspect ETL Pipeline →
                </Link>
                <button
                  type="button"
                  className="fm-btn fm-btn-primary"
                  disabled={processing}
                  onClick={() => void handleConfirmAndAnalyse()}
                >
                  <CheckCircle2 size={14} /> {processing ? "Processing..." : "Confirm Mappings & Run Analytics"}
                </button>
              </div>
            </div>
          </section>
        </ScrollSection>
      )}

      {/* Personal Analytics Dashboard (Full-Width, Graphs-First 6-Section Architecture) */}
      {analytics && ps ? (
        <div className="dash-grid" data-testid="personal-analytics-dashboard">
          {/* SECTION 1 — FILTERS AND EXPORT CONTROLS */}
          <div className="filter-bar" data-testid="analytics-filters-bar">
            {Object.entries(analytics.available_filters).map(([dim, opts]) => (
              <div key={dim} style={{ minWidth: "130px" }}>
                <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "3px" }}>
                  {dim.toUpperCase()}
                </label>
                <select
                  className="fm-select"
                  value={filters[dim]?.[0] ?? ""}
                  onChange={(e) => setFilters({ ...filters, [dim]: e.target.value ? [e.target.value] : [] })}
                  style={{ padding: "4px 8px", fontSize: "12px" }}
                >
                  <option value="">All ({opts.length})</option>
                  {opts.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
            ))}
            {analytics.date_range.min && (
              <>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "3px" }}>FROM</label>
                  <input type="date" className="fm-input" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={{ padding: "4px 8px", fontSize: "12px" }} />
                </div>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "3px" }}>TO</label>
                  <input type="date" className="fm-input" value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={{ padding: "4px 8px", fontSize: "12px" }} />
                </div>
              </>
            )}
            {(Object.values(filters).some((v) => v.length > 0) || dateFrom || dateTo) && (
              <button type="button" className="fm-btn" style={{ padding: "5px 10px", fontSize: "11px" }} onClick={() => { setFilters({}); setDateFrom(""); setDateTo(""); }}>
                <RotateCcw size={12} /> Reset
              </button>
            )}

            <div style={{ marginLeft: "auto", display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <button type="button" className="fm-btn" style={{ fontSize: "11px", padding: "5px 9px" }} onClick={() => session && void downloadDatasetExport(session.dataset_id, "csv", "cleaned.csv")}>
                <FileText size={12} /> CSV
              </button>
              <button type="button" className="fm-btn" style={{ fontSize: "11px", padding: "5px 9px" }} onClick={() => session && void downloadDatasetExport(session.dataset_id, "xlsx", "report.xlsx")}>
                <FileSpreadsheet size={12} /> Excel
              </button>
              <button type="button" className="fm-btn fm-btn-primary" style={{ fontSize: "11px", padding: "5px 9px" }} onClick={() => session && void downloadDatasetExport(session.dataset_id, "pdf", "report.pdf")}>
                <Download size={12} /> PDF Report
              </button>
            </div>
          </div>

          {/* SECTION 2 — STATISTICAL GRAPHS (Full-Width, Stacked One Per Row) */}
          <div data-testid="personal-analytics-graphs" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "12px" }}>
            {rawTrends && rawTrends.labels.length > 0 && (
              <ChartWindowBar
                windowMode={windowMode}
                onChangeMode={setWindowMode}
                customStart={customStart}
                customEnd={customEnd}
                onChangeStart={setCustomStart}
                onChangeEnd={setCustomEnd}
                totalMatches={rawTrends.labels.length}
                shownMatches={slicedTrends?.labels.length ?? 0}
                hasDates={Boolean(rawTrends.dates && rawTrends.dates.some(Boolean))}
              />
            )}

            {kdLineOption && (
              <div className="fm-panel" data-testid="fullwidth-chart-row" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  K/D PROGRESSION OVER MATCHES
                </div>
                <EChart option={kdLineOption} height={275} ariaLabel="Match K/D progression line chart" />
              </div>
            )}
            {winRateLineOption && (
              <div className="fm-panel" data-testid="fullwidth-chart-row" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  ROLLING WIN RATE % PROGRESSION
                </div>
                <EChart option={winRateLineOption} height={275} ariaLabel="Rolling win rate line chart" />
              </div>
            )}
            {killsDeathsLineOption && (
              <div className="fm-panel" data-testid="fullwidth-chart-row" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  KILLS &amp; DEATHS PROGRESSION OVER MATCHES
                </div>
                <EChart option={killsDeathsLineOption} height={275} ariaLabel="Kills and deaths progression line chart" />
              </div>
            )}
            {combatTrendOption && (
              <div className="fm-panel" data-testid="fullwidth-chart-row" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  DAMAGE &amp; HEADSHOT % PROGRESSION
                </div>
                <EChart option={combatTrendOption} height={275} ariaLabel="Damage and headshot progression line chart" />
              </div>
            )}
            {kdDistributionOption && (
              <div className="fm-panel" data-testid="fullwidth-chart-row" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  K/D FREQUENCY DISTRIBUTION CURVE
                </div>
                <EChart option={kdDistributionOption} height={255} ariaLabel="K/D frequency distribution curve" />
              </div>
            )}
            {scatterDamageKdOption && (
              <div className="fm-panel" data-testid="fullwidth-chart-row" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  DAMAGE DEALT VS K/D CORRELATION (SCATTER)
                </div>
                <EChart option={scatterDamageKdOption} height={255} ariaLabel="Damage versus K/D scatter correlation plot" />
              </div>
            )}
            {mapProfileLineOption && (
              <div className="fm-panel" data-testid="fullwidth-chart-row" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  MAP WIN RATE % &amp; K/D PROFILE (CONNECTED-DOT CATEGORICAL COMPARISON)
                </div>
                <EChart option={mapProfileLineOption} height={255} ariaLabel="Map win rate and K/D connected-dot chart" />
              </div>
            )}
          </div>

          {/* SECTION 3 — ANALYTICS SUMMARY CARDS */}
          <div data-testid="analytics-summary-cards" style={{ display: "grid", gap: "12px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "10px" }}>
              {/* 1. AVERAGE K/D */}
              <div className="fm-panel" style={{ padding: "14px 16px", borderTop: "2px solid var(--game-primary)", boxShadow: "var(--glow-red)", display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="kpi-label">AVERAGE K/D</span>
                  <span className="fm-tag">{ps.total_matches ?? 0} MATCHES</span>
                </div>
                <div className="kpi-value" style={{ color: "var(--status-good)", textShadow: "var(--glow-text-good)", margin: "2px 0" }}>
                  {ps.kd_zero_deaths
                    ? "No Deaths"
                    : ps.kd_ratio != null
                      ? ps.kd_ratio.toFixed(2)
                      : "N/A"}
                </div>
                <div className="kpi-sub">
                  Kills: <strong>{ps.total_kills ?? "—"}</strong> · Deaths: <strong>{ps.total_deaths ?? "—"}</strong>
                </div>
                <div style={{ fontSize: "11px", color: "var(--text-muted)", lineHeight: 1.4 }}>
                  {ps.kd_note ?? "Calculated as Total Kills / Total Deaths."}
                </div>
              </div>

              {/* 2. BEST AGENT */}
              <div className="fm-panel" style={{ padding: "14px 16px", borderTop: "2px solid var(--game-hover)", boxShadow: "var(--glow-teal)", display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="kpi-label">BEST AGENT</span>
                  {bestAgentDetail && (
                    <span className="fm-tag" style={{ color: bestAgentDetail.qualified ? "var(--status-good)" : "var(--status-warn)" }}>
                      {bestAgentDetail.qualified ? `n = ${bestAgentDetail.matches}` : `Low n = ${bestAgentDetail.matches}`}
                    </span>
                  )}
                </div>
                {bestAgentDetail ? (
                  <>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      {bestAgentDetail.image_url ? (
                        <img
                          src={bestAgentDetail.image_url}
                          alt={bestAgentDetail.agent}
                          style={{
                            width: "40px",
                            height: "40px",
                            borderRadius: "4px",
                            objectFit: "cover",
                            border: "1px solid var(--border-subtle)",
                            flexShrink: 0,
                          }}
                        />
                      ) : null}
                      <div>
                        <div className="display-font" style={{ fontSize: "20px", fontWeight: 700, lineHeight: 1.1 }}>
                          {bestAgentDetail.agent}
                        </div>
                        <div className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
                          {bestAgentDetail.role ?? "VALORANT Agent"}
                        </div>
                      </div>
                    </div>
                    <div className="kpi-sub">
                      K/D: <strong>{bestAgentDetail.avg_kd ?? "—"}</strong> · WR:{" "}
                      <strong>{bestAgentDetail.win_rate != null ? `${bestAgentDetail.win_rate}%` : "—"}</strong> ·{" "}
                      {bestAgentDetail.matches} matches
                    </div>
                    <div style={{ fontSize: "11px", color: "var(--text-muted)", lineHeight: 1.4 }}>
                      {bestAgentDetail.qualification_note}
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                    Map an agent column in your dataset to evaluate best agent performance.
                  </div>
                )}
              </div>

              {/* 3. BEST MAP */}
              <div className="fm-panel" style={{ padding: "14px 16px", borderTop: "2px solid var(--status-good)", boxShadow: "var(--glow-good)", display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="kpi-label">BEST MAP</span>
                  {bestMapDetail && (
                    <span className="fm-tag" style={{ color: bestMapDetail.qualified ? "var(--status-good)" : "var(--status-warn)" }}>
                      {bestMapDetail.qualified ? `n = ${bestMapDetail.matches}` : `Low n = ${bestMapDetail.matches}`}
                    </span>
                  )}
                </div>
                {bestMapDetail ? (
                  <>
                    <div className="kpi-value" style={{ fontSize: "22px", margin: "2px 0" }}>
                      {bestMapDetail.map}
                    </div>
                    <div className="kpi-sub">
                      WR: <strong>{bestMapDetail.win_rate != null ? `${bestMapDetail.win_rate}%` : "—"}</strong> · K/D:{" "}
                      <strong>{bestMapDetail.avg_kd ?? "—"}</strong> · Avg K:{" "}
                      <strong>{bestMapDetail.avg_kills ?? "—"}</strong>
                    </div>
                    <div style={{ fontSize: "11px", color: "var(--text-muted)", lineHeight: 1.4 }}>
                      {bestMapDetail.matches} matches played · {bestMapDetail.qualification_note}
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                    Map a map column in your dataset to evaluate best map performance.
                  </div>
                )}
              </div>
            </div>

            {/* Secondary KPI Matrix */}
            <div className="kpi-matrix">
              <div className="kpi-cell">
                <div className="kpi-label">Matches &amp; Win Rate</div>
                <div className="kpi-value" style={{ color: "var(--status-good)", textShadow: "var(--glow-text-good)" }}>
                  {ps.win_rate != null ? `${ps.win_rate}%` : "N/A"}
                </div>
                <div className="kpi-sub">{ps.total_matches} matches ({ps.wins}W / {ps.losses}L)</div>
              </div>
              <div className="kpi-cell">
                <div className="kpi-label">Overall KDA Ratio</div>
                <div className="kpi-value">
                  {ps.kda_ratio ?? "N/A"}
                </div>
                <div className="kpi-sub">
                  {ps.total_kills ?? "—"}K / {ps.total_deaths ?? "—"}D / {ps.total_assists ?? "—"}A
                </div>
              </div>
              <div className="kpi-cell">
                <div className="kpi-label">Average ACS</div>
                <div className="kpi-value" style={{ color: "var(--game-hover)", textShadow: "var(--glow-text-teal)" }}>
                  {ps.avg_acs != null ? ps.avg_acs.toFixed(1) : "N/A"}
                </div>
                <div className="kpi-sub">
                  Headshot %: {ps.headshot_pct != null ? `${ps.headshot_pct}%` : "Unconfirmed"}
                </div>
              </div>
              <div className="kpi-cell">
                <div className="kpi-label">Avg Kills / Damage / HS%</div>
                <div className="kpi-value">{ps.avg_kills ?? "N/A"}</div>
                <div className="kpi-sub">
                  Avg Dmg: {ps.avg_damage ?? "N/A"} · HS: {ps.headshot_pct != null ? `${ps.headshot_pct}%` : "Unconfirmed"}
                </div>
              </div>
            </div>

            {/* Best & Worst Match Highlights */}
            {(ps.best_match || ps.worst_match) && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "10px" }}>
                {ps.best_match && (
                  <div className="fm-panel" style={{ padding: "12px 14px", borderLeft: "2px solid var(--status-good)", boxShadow: "var(--glow-good)" }}>
                    <div className="mono" style={{ fontSize: "10px", color: "var(--status-good)", textShadow: "var(--glow-text-good)" }}>BEST MATCH</div>
                    <div style={{ fontSize: "14px", fontWeight: 700, marginTop: "3px" }}>
                      {ps.best_match.map ?? "Unknown Map"} · {ps.best_match.agent ?? "Agent"} ({ps.best_match.kd ?? "—"} K/D)
                    </div>
                    <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                      {ps.best_match.kills}/{ps.best_match.deaths}/{ps.best_match.assists} · {ps.best_match.date ?? ps.best_match.match_id}
                    </div>
                  </div>
                )}
                {ps.worst_match && (
                  <div className="fm-panel" style={{ padding: "12px 14px", borderLeft: "2px solid var(--status-bad)", boxShadow: "var(--glow-red)" }}>
                    <div className="mono" style={{ fontSize: "10px", color: "var(--status-bad)", textShadow: "var(--glow-text-red)" }}>TOUGHEST MATCH</div>
                    <div style={{ fontSize: "14px", fontWeight: 700, marginTop: "3px" }}>
                      {ps.worst_match.map ?? "Unknown Map"} · {ps.worst_match.agent ?? "Agent"} ({ps.worst_match.kd ?? "—"} K/D)
                    </div>
                    <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                      {ps.worst_match.kills}/{ps.worst_match.deaths}/{ps.worst_match.assists} · {ps.worst_match.date ?? ps.worst_match.match_id}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* SECTION 4 — INTEGRATED AGENT PERFORMANCE ANALYSIS */}
          <AgentPerformanceAnalysis
            characterAnalytics={analytics.character_analytics}
            agentIntelligence={analytics.performance_intelligence?.agent_intelligence}
          />

          {/* SECTION 5 — REMAINING ANALYTICS AND INSIGHTS */}
          <div data-testid="remaining-analytics-section" style={{ display: "grid", gap: "12px" }}>
            {analytics.performance_intelligence?.map_intelligence?.available && (
              <CollapsibleDataTable
                title="MAP ANALYTICS"
                rows={analytics.performance_intelligence.map_intelligence.maps}
                columns={[
                  { key: "map", label: "Map" },
                  { key: "matches", label: "Matches", numeric: true },
                  { key: "wins", label: "Wins", numeric: true },
                  { key: "win_rate", label: "Win %", numeric: true },
                  { key: "avg_kd", label: "Avg K/D", numeric: true },
                  { key: "avg_acs", label: "Avg ACS", numeric: true },
                  { key: "avg_damage", label: "Avg Damage", numeric: true },
                ]}
                summary={`${analytics.performance_intelligence.map_intelligence.maps.length} maps analysed · Best: ${bestMapDetail?.map ?? "—"}`}
                defaultOpen={false}
                pageSizeDefault={25}
              />
            )}

            {(analytics.performance_intelligence?.consistency?.available ||
              (analytics.insights && analytics.insights.length > 0)) && (
              <section className="fm-panel" style={{ padding: "16px 18px", display: "grid", gap: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <span className="mono" style={{ fontSize: "11px", color: "var(--game-primary)", textShadow: "var(--glow-text-red)" }}>
                    STATISTICAL CONSISTENCY &amp; PERFORMANCE INTELLIGENCE SUMMARY
                  </span>
                  <Link to="/app/intelligence" className="mono" style={{ fontSize: "11px", color: "var(--game-hover)" }}>
                    Open Deep Performance Intelligence →
                  </Link>
                </div>

                {analytics.performance_intelligence?.consistency?.available && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px" }}>
                    <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                      <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>K/D STD DEV (σ)</div>
                      <div className="mono" style={{ fontSize: "15px", fontWeight: 700 }}>
                        {analytics.performance_intelligence.consistency.kd_std_dev?.toFixed(2) ?? "—"}
                      </div>
                    </div>
                    <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                      <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>CV VOLATILITY</div>
                      <div className="mono" style={{ fontSize: "15px", fontWeight: 700 }}>
                        {analytics.performance_intelligence.consistency.coefficient_of_variation_pct != null
                          ? `${analytics.performance_intelligence.consistency.coefficient_of_variation_pct}%`
                          : "—"}
                      </div>
                    </div>
                    <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                      <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>RECENT WINDOW K/D</div>
                      <div className="mono" style={{ fontSize: "15px", fontWeight: 700 }}>
                        {analytics.performance_intelligence.consistency.recent_kd_mean?.toFixed(2) ?? "—"}
                      </div>
                    </div>
                    <div className="fm-panel-elevated" style={{ padding: "10px 12px" }}>
                      <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>OUTLIER MATCHES</div>
                      <div className="mono" style={{ fontSize: "15px", fontWeight: 700 }}>
                        {analytics.performance_intelligence.consistency.unique_outlier_matches ?? 0}
                      </div>
                    </div>
                  </div>
                )}

                {analytics.performance_intelligence?.intelligence_insights &&
                  analytics.performance_intelligence.intelligence_insights.length > 0 && (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "8px" }}>
                      {analytics.performance_intelligence.intelligence_insights.map((ins, i) => (
                        <div key={i} className="fm-panel-elevated" style={{ padding: "10px 12px", display: "grid", gap: "4px" }}>
                          <div className="mono" style={{ fontSize: "10px", color: "var(--game-primary)" }}>
                            {ins.category} · n = {ins.sample_size}
                          </div>
                          <div style={{ fontSize: "13px", fontWeight: 600 }}>{ins.headline}</div>
                          <div style={{ fontSize: "11.5px", color: "var(--text-secondary)" }}>{ins.evidence}</div>
                        </div>
                      ))}
                    </div>
                  )}
              </section>
            )}
          </div>

          {/* SECTION 6 — MATCH HISTORY */}
          <div data-testid="match-history-section" style={{ display: "grid", gap: "12px" }}>
            {inspectedMatch && (
              <section
                data-testid="match-inspector-panel"
                className="fm-panel"
                style={{
                  padding: "16px 18px",
                  borderLeft: "3px solid var(--game-primary)",
                  display: "grid",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div>
                    <div className="mono" style={{ fontSize: "10.5px", color: "var(--game-primary)" }}>
                      MATCH INSPECTOR // {String(inspectedMatch.match_id ?? "MATCH")}
                    </div>
                    <div className="display-font" style={{ fontSize: "17px", fontWeight: 700, marginTop: "2px" }}>
                      {String(inspectedMatch.map_name ?? "Unknown Map")} · {String(inspectedMatch.agent ?? "Agent")} ·{" "}
                      {String(inspectedMatch.match_result ?? "—")}
                    </div>
                  </div>
                  <button type="button" className="fm-btn" onClick={() => setInspectedMatch(null)} style={{ fontSize: "11px", padding: "4px 10px" }}>
                    <X size={12} /> Close Inspector
                  </button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "8px" }}>
                  <div className="fm-panel-elevated" style={{ padding: "8px 10px" }}>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>DATE</div>
                    <div className="mono" style={{ fontSize: "13px", fontWeight: 700 }}>{String(inspectedMatch.match_date ?? "—")}</div>
                  </div>
                  <div className="fm-panel-elevated" style={{ padding: "8px 10px" }}>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>K / D / A</div>
                    <div className="mono" style={{ fontSize: "13px", fontWeight: 700 }}>
                      {String(inspectedMatch.kills ?? "—")}/{String(inspectedMatch.deaths ?? "—")}/{String(inspectedMatch.assists ?? "—")}
                    </div>
                  </div>
                  <div className="fm-panel-elevated" style={{ padding: "8px 10px" }}>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>K/D · ACS</div>
                    <div className="mono" style={{ fontSize: "13px", fontWeight: 700 }}>
                      {String(inspectedMatch.kd_ratio ?? "—")} · {String(inspectedMatch.acs ?? "—")}
                    </div>
                  </div>
                  <div className="fm-panel-elevated" style={{ padding: "8px 10px" }}>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>DAMAGE · HS%</div>
                    <div className="mono" style={{ fontSize: "13px", fontWeight: 700 }}>
                      {String(inspectedMatch.damage_dealt ?? "—")} ·{" "}
                      {inspectedMatch.headshot_rate != null ? `${inspectedMatch.headshot_rate}%` : "—"}
                    </div>
                  </div>
                  <div className="fm-panel-elevated" style={{ padding: "8px 10px" }}>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>FK / FD · ROUNDS</div>
                    <div className="mono" style={{ fontSize: "13px", fontWeight: 700 }}>
                      {String(inspectedMatch.first_kills ?? "—")}/{String(inspectedMatch.first_deaths ?? "—")} ·{" "}
                      {String(inspectedMatch.rounds_played ?? "—")}R
                    </div>
                  </div>
                  <div className="fm-panel-elevated" style={{ padding: "8px 10px" }}>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>DURATION</div>
                    <div className="mono" style={{ fontSize: "13px", fontWeight: 700 }}>
                      {inspectedMatch.match_duration != null ? `${inspectedMatch.match_duration}m` : "—"}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {analytics.charts.matches && analytics.charts.matches.length > 0 && (
              <CollapsibleDataTable
                title="MATCH HISTORY"
                rows={analytics.charts.matches}
                totalCount={analytics.charts.total_match_rows ?? analytics.charts.matches.length}
                summary={`Overall K/D ${ps.kd_ratio ?? "N/A"} · Win Rate ${ps.win_rate != null ? `${ps.win_rate}%` : "N/A"} · Click any row to inspect individual match details`}
                defaultOpen={false}
                pageSizeDefault={25}
                onRowClick={(row) => setInspectedMatch(row)}
                rightExtra={
                  <Link to="/app/intelligence" className="mono" style={{ fontSize: "11px", color: "var(--game-hover)" }}>
                    Open Deep Performance Intelligence →
                  </Link>
                }
              />
            )}
          </div>
        </div>
      ) : (
        <div className="fm-panel" style={{ padding: "26px", display: "grid", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--game-primary)" }}>
            <Activity size={17} />
            <span className="mono" style={{ fontSize: "11px" }}>WAITING FOR STANDARDISED DATASET</span>
          </div>
          <div className="display-font" style={{ fontSize: "16px", fontWeight: 700 }}>
            Upload a VALORANT CSV or XLSX file above to begin.
          </div>
          <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)", maxWidth: "62ch" }}>
            {demoLoading
              ? "Loading synthetic Demo Mode dataset through the 9-stage ETL pipeline..."
              : "No synthetic or placeholder matches are preloaded. All KPIs, progression graphs, agent statistics, map win rates, and insights calculate live strictly from your uploaded records."}
          </p>
        </div>
      )}
    </div>
  );
}
