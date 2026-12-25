import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { useDataset } from "../state/DatasetContext";
import { useTheme } from "../theme/ThemeProvider";
import { baseChartOption, getChartPalette, responsiveTimeAxisConfig } from "../theme/echartsTheme";
import { EChart } from "../components/EChart";
import { AgentPerformanceAnalysis } from "../components/AgentPerformanceAnalysis";
import { CollapsibleDataTable, CollapsibleSection } from "../components/CollapsibleDataSection";
import { GameLogo } from "../components/GameEmblem";
import { ScrollSection } from "../components/ScrollReveal";

function EmptyDatasetNotice({ title }: { title: string }) {
  const { gameMeta } = useTheme();
  return (
    <div className="fm-page">
      <div className="fm-panel" style={{ padding: "28px", maxWidth: "660px", display: "grid", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <GameLogo gameId="valorant" size={28} />
          <span className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
            {gameMeta.name} // VERIFIED TELEMETRY VIEW
          </span>
        </div>
        <h2 className="display-font" style={{ margin: 0 }}>{title}</h2>
        <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "13.5px", lineHeight: 1.55 }}>
          Upload and standardise a VALORANT CSV or XLSX dataset in Personal Analytics to unlock this
          granular view.
        </p>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <Link to="/app/personal-analytics" className="fm-btn fm-btn-primary">
            Open Personal Analytics
          </Link>
          <Link to="/app/pipeline" className="fm-btn">
            Open Data Engineering Pipeline
          </Link>
        </div>
      </div>
    </div>
  );
}

export function MatchAnalyticsPage() {
  const { analytics } = useDataset();
  const { gameId, gameMeta } = useTheme();

  if (!analytics) return <EmptyDatasetNotice title="Match Analytics" />;
  const matches = analytics.charts.matches ?? [];
  if (matches.length === 0) {
    return (
      <div className="fm-page">
        <div className="fm-panel" style={{ padding: "24px" }}>
          Match-level columns are not available in the active {gameMeta.name} dataset.
        </div>
      </div>
    );
  }

  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId={gameId} size={32} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              MATCH TELEMETRY // {gameMeta.name}
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "21px" }}>
              Match Analytics ({analytics.filtered_row_count} filtered records)
            </h1>
          </div>
        </div>
      </header>

      <CollapsibleDataTable
        title="MATCH LOG RECORDS"
        rows={matches}
        totalCount={analytics.charts.total_match_rows ?? matches.length}
        summary={`${matches.length.toLocaleString()} loaded match rows (${analytics.filtered_row_count.toLocaleString()} total in filter). Search, sort & paginate below.`}
        defaultOpen={false}
        pageSizeDefault={25}
      />
    </div>
  );
}

export function PlayerAnalyticsPage() {
  const { analytics } = useDataset();
  const { gameId, gameMeta, accentId, resolvedTheme } = useTheme();
  const [minMatches, setMinMatches] = useState(1);
  const [sortBy, setSortBy] = useState<"kd" | "kills" | "win_rate" | "avg_damage">("kd");

  const palette = useMemo(
    () => getChartPalette(gameId, accentId, resolvedTheme),
    [gameId, accentId, resolvedTheme]
  );

  if (!analytics) return <EmptyDatasetNotice title="Player Analytics" />;
  const rawPlayers = analytics.charts.players ?? [];
  const filtered = rawPlayers
    .filter((p) => Number(p.matches ?? 0) >= minMatches)
    .sort((a, b) => Number(b[sortBy] ?? -1) - Number(a[sortBy] ?? -1));

  const playerLabels = filtered.slice(0, 15).map((p) => String(p.player));
  const playerAxis = responsiveTimeAxisConfig(playerLabels, palette);
  const lineOption: EChartsOption = {
    ...baseChartOption(palette),
    grid: { left: 48, right: 20, top: 28, bottom: playerAxis.gridBottom, containLabel: true },
    xAxis: { ...playerAxis.xAxis, type: "category", data: playerLabels },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: palette.gridLine } },
      axisLabel: { color: palette.muted, fontSize: 11 },
    },
    series: [
      {
        name: sortBy.toUpperCase(),
        type: "line",
        smooth: false,
        symbol: "circle",
        symbolSize: 8,
        lineStyle: { color: palette.luminous.crimson, width: 2.2, type: "dotted" },
        itemStyle: { color: palette.luminous.crimson },
        data: filtered.slice(0, 15).map((p) => Number(p[sortBy] ?? 0)),
      },
    ],
  };

  return (
    <div className="fm-page" style={{ maxWidth: "none" }}>
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId={gameId} size={32} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              PLAYER PERFORMANCE // {gameMeta.name}
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "21px" }}>
              Player Leaderboard &amp; Distribution
            </h1>
          </div>
        </div>
        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <label className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
            MIN RECORDS:
            <input
              type="number"
              min={1}
              max={50}
              value={minMatches}
              onChange={(e) => setMinMatches(Math.max(1, Number(e.target.value) || 1))}
              className="fm-input"
              style={{ width: "68px", marginLeft: "6px", display: "inline-block", padding: "4px 6px" }}
            />
          </label>
          <select
            className="fm-select"
            style={{ width: "160px", padding: "5px 8px" }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          >
            <option value="kd">Sort by K/D</option>
            <option value="kills">Sort by Kills</option>
            <option value="win_rate">Sort by Win Rate</option>
            <option value="avg_damage">Sort by Avg Damage</option>
          </select>
        </div>
      </header>

      {filtered.length > 0 && (
        <div style={{ display: "grid", gap: "14px", minWidth: 0 }}>
          <div className="fm-panel" style={{ padding: "14px" }}>
            <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
              PLAYER PERFORMANCE COMPARISON (CONNECTED-DOT PLOT)
            </div>
            <EChart option={lineOption} height={240} ariaLabel="Player leaderboard connected-dot chart" />
          </div>

          <CollapsibleDataTable
            title="PLAYER LEADERBOARD"
            rows={filtered}
            columns={[
              { key: "player", label: "Player" },
              { key: "team", label: "Team" },
              { key: "matches", label: "Records", numeric: true },
              { key: "kills", label: "Kills", numeric: true },
              { key: "deaths", label: "Deaths", numeric: true },
              { key: "kd", label: "K/D", numeric: true },
              { key: "kda", label: "KDA", numeric: true },
              { key: "avg_damage", label: "Avg Dmg", numeric: true },
              { key: "win_rate", label: "Win Rate %", numeric: true },
            ]}
            summary={`${filtered.length} players ranked by ${sortBy.toUpperCase()}.`}
            defaultOpen={false}
            pageSizeDefault={25}
          />

          <AgentPerformanceAnalysis
            characterAnalytics={analytics.character_analytics}
            agentIntelligence={analytics.performance_intelligence?.agent_intelligence}
          />
        </div>
      )}
    </div>
  );
}

export function WeaponAnalyticsPage() {
  const { analytics } = useDataset();
  const { gameId, gameMeta, accentId, resolvedTheme } = useTheme();
  const palette = useMemo(
    () => getChartPalette(gameId, accentId, resolvedTheme),
    [gameId, accentId, resolvedTheme]
  );

  if (!analytics) return <EmptyDatasetNotice title="Weapon Analytics" />;
  const weapons = analytics.charts.weapons ?? [];
  if (weapons.length === 0) {
    return (
      <div className="fm-page">
        <div className="fm-panel" style={{ padding: "24px" }}>
          Weapon columns are not present in this {gameMeta.name} dataset.
        </div>
      </div>
    );
  }

  const opt: EChartsOption = {
    ...baseChartOption(palette),
    xAxis: { type: "category", data: weapons.map((w) => w.name), axisLabel: { color: palette.muted, fontSize: 11 } },
    yAxis: { type: "value", splitLine: { lineStyle: { color: palette.gridLine } }, axisLabel: { color: palette.muted } },
    series: [{ name: "Kills", type: "line", smooth: 0.2, symbol: "circle", symbolSize: 7.5, lineStyle: { color: palette.luminous.teal, width: 2.5 }, itemStyle: { color: palette.luminous.teal }, data: weapons.map((w) => w.kills) }],
  };

  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId={gameId} size={32} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              LOADOUT TELEMETRY // {gameMeta.name}
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "21px" }}>
              Weapon Analytics
            </h1>
          </div>
        </div>
      </header>
      <ScrollSection>
        <div className="fm-panel" style={{ padding: "14px" }}>
          <EChart option={opt} height={240} ariaLabel="Weapon kills connected-dot chart" />
        </div>
      </ScrollSection>
      <CollapsibleDataTable
        title="WEAPON TELEMETRY BREAKDOWN"
        rows={weapons}
        columns={[
          { key: "name", label: "Weapon" },
          { key: "usage", label: "Records", numeric: true },
          { key: "kills", label: "Total Kills", numeric: true },
          { key: "damage", label: "Avg Damage", numeric: true },
        ]}
        summary={`${weapons.length} weapons tracked.`}
        defaultOpen={false}
        pageSizeDefault={25}
      />
    </div>
  );
}

export function MapAnalyticsPage() {
  const { analytics } = useDataset();
  const { gameId, gameMeta } = useTheme();
  if (!analytics) return <EmptyDatasetNotice title="Map Analytics" />;
  const maps = analytics.charts.maps ?? [];
  if (maps.length === 0) {
    return (
      <div className="fm-page">
        <div className="fm-panel" style={{ padding: "24px" }}>
          No map column mapped in this {gameMeta.name} dataset.
        </div>
      </div>
    );
  }
  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId={gameId} size={32} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              ARENA PERFORMANCE // {gameMeta.name}
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "21px" }}>
              Map Performance Breakdown
            </h1>
          </div>
        </div>
      </header>
      <CollapsibleDataTable
        title="MAP PERFORMANCE BREAKDOWN"
        rows={maps}
        columns={[
          { key: "name", label: "Map" },
          { key: "matches", label: "Records", numeric: true },
          { key: "win_rate", label: "Observed Win Rate %", numeric: true },
          { key: "avg_kd", label: "Avg K/D", numeric: true },
        ]}
        summary={`${maps.length} maps tracked in dataset.`}
        defaultOpen={false}
        pageSizeDefault={25}
      />
    </div>
  );
}

export function TeamAnalyticsPage() {
  const { analytics } = useDataset();
  const { gameId, gameMeta } = useTheme();
  if (!analytics) return <EmptyDatasetNotice title="Team Analytics" />;
  const teams = analytics.charts.teams ?? [];
  if (teams.length === 0) {
    return (
      <div className="fm-page">
        <div className="fm-panel" style={{ padding: "24px" }}>
          No team column mapped in this {gameMeta.name} dataset.
        </div>
      </div>
    );
  }
  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId={gameId} size={32} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              SQUAD TELEMETRY // {gameMeta.name}
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "21px" }}>
              Team Performance
            </h1>
          </div>
        </div>
      </header>
      <CollapsibleDataTable
        title="TEAM PERFORMANCE BREAKDOWN"
        rows={teams}
        columns={[
          { key: "team", label: "Team" },
          { key: "records", label: "Records", numeric: true },
          { key: "win_rate", label: "Win Rate %", numeric: true },
          { key: "kd", label: "Aggregate K/D", numeric: true },
        ]}
        summary={`${teams.length} team entries tracked.`}
        defaultOpen={false}
        pageSizeDefault={25}
      />
    </div>
  );
}

export function RoundEventAnalyticsPage() {
  const { analytics } = useDataset();
  const { gameId, gameMeta } = useTheme();
  if (!analytics) return <EmptyDatasetNotice title="Round & Event Analytics" />;
  const rounds = analytics.charts.rounds ?? [];
  if (rounds.length === 0) {
    return (
      <div className="fm-page">
        <div className="fm-panel" style={{ padding: "24px" }}>
          No round-level or event-level records in this {gameMeta.name} dataset.
        </div>
      </div>
    );
  }
  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId={gameId} size={32} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              ROUND / EVENT LOGS // {gameMeta.name}
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "21px" }}>
              Round &amp; Event Telemetry
            </h1>
          </div>
        </div>
      </header>
      <CollapsibleDataTable
        title="ROUND & EVENT TELEMETRY LOGS"
        rows={rounds}
        summary={`${rounds.length.toLocaleString()} round/event log rows available for search & pagination.`}
        defaultOpen={false}
        pageSizeDefault={25}
      />
    </div>
  );
}

export function DataQualityPage() {
  const { session, analytics } = useDataset();
  const { gameId, gameMeta } = useTheme();
  if (!session || !analytics) return <EmptyDatasetNotice title="Data Quality Report" />;
  const dq = analytics.data_quality;
  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId={gameId} size={32} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              AUDIT &amp; TRANSPARENCY // {gameMeta.name}
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "21px" }}>
              Data Quality &amp; Transparency Report
            </h1>
          </div>
        </div>
        <Link to="/app/mapping" className="fm-btn">
          Adjust Mapping &amp; Cleaning
        </Link>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "10px" }}>
        <div className="fm-panel" style={{ padding: "14px", display: "grid", gap: "6px" }}>
          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>COMPLETENESS</div>
          <div className="mono" style={{ fontSize: "22px", fontWeight: 700, color: "var(--status-good)" }}>{dq.completeness_pct}%</div>
          <div style={{ fontSize: "11px", color: "var(--text-secondary)" }}>Non-missing cell ratio across columns</div>
        </div>
        <div className="fm-panel" style={{ padding: "14px" }}>
          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>DUPLICATE ROWS</div>
          <div className="mono" style={{ fontSize: "22px", fontWeight: 700, marginTop: "6px" }}>{dq.duplicate_rows}</div>
        </div>
        <div className="fm-panel" style={{ padding: "14px" }}>
          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>DATASET GRAIN</div>
          <div className="mono" style={{ fontSize: "18px", fontWeight: 700, marginTop: "6px" }}>{analytics.grain}</div>
        </div>
      </div>

      {dq.warnings.length > 0 && (
        <CollapsibleSection
          title="ACTIVE DATA WARNINGS"
          count={dq.warnings.length}
          badgeColor="var(--status-warn)"
          defaultOpen={dq.warnings.length <= 3}
          summary={`${dq.warnings.length} active warning(s) detected in data validation.`}
        >
          <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", color: "var(--text-secondary)", display: "grid", gap: "4px" }}>
            {dq.warnings.map((w, i) => (
              <li key={i}><strong>[{w.code}]</strong> {w.message}</li>
            ))}
          </ul>
        </CollapsibleSection>
      )}

      <CollapsibleDataTable
        title="COLUMN COMPLETENESS & MAPPING AUDIT"
        rows={dq.columns.map((c) => {
          const presentPct = Math.max(0, Math.min(100, Number((100 - c.null_pct).toFixed(1))));
          return {
            column: c.name,
            mapped_target: dq.mappings[c.name] ?? "Ignored",
            type: c.inferred_type,
            completeness_pct: `${presentPct}%`,
            missing_pct: `${c.null_pct}%`,
            distinct: c.distinct_count,
          };
        })}
        columns={[
          { key: "column", label: "Source Column" },
          { key: "mapped_target", label: "Mapped Target" },
          { key: "type", label: "Type" },
          { key: "completeness_pct", label: "Completeness %", numeric: true },
          { key: "missing_pct", label: "Missing %", numeric: true },
          { key: "distinct", label: "Distinct", numeric: true },
        ]}
        summary={`${dq.columns.length} columns audited · overall completeness ${dq.completeness_pct}%.`}
        defaultOpen={false}
        pageSizeDefault={25}
      />
    </div>
  );
}
