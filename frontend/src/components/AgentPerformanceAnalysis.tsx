import { useEffect, useMemo, useState } from "react";
import { Clock, Layers, ShieldAlert, TrendingUp } from "lucide-react";
import type { EChartsOption } from "echarts";
import type {
  AnalyticsOverviewResponse,
  CharacterStatRow,
} from "../types/dataset";
import { useTheme } from "../theme/ThemeProvider";
import { baseChartOption, getChartPalette } from "../theme/echartsTheme";
import { EChart } from "./EChart";
import { CollapsibleDataTable } from "./CollapsibleDataSection";

function fmtVal(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return Number(v).toFixed(digits);
}

function AgentAvatar({
  name,
  imageUrl,
  size = 44,
}: {
  name: string;
  imageUrl?: string | null;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);

  if (!imageUrl || broken) {
    return (
      <span
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: "6px",
          border: "1px solid var(--border-strong)",
          background: "var(--bg-canvas)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "var(--font-mono)",
          fontWeight: 700,
          fontSize: size >= 40 ? "14px" : "11px",
          color: "var(--game-primary)",
          flexShrink: 0,
        }}
      >
        {name.slice(0, 2).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={imageUrl}
      alt={name}
      loading="eager"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "6px",
        objectFit: "cover",
        border: "1px solid var(--border-subtle)",
        background: "var(--bg-canvas)",
        flexShrink: 0,
      }}
    />
  );
}

export function AgentPerformanceAnalysis({
  characterAnalytics,
  agentIntelligence,
}: {
  characterAnalytics?: AnalyticsOverviewResponse["character_analytics"];
  agentIntelligence?: NonNullable<AnalyticsOverviewResponse["performance_intelligence"]>["agent_intelligence"];
}) {
  const { gameId, accentId, resolvedTheme } = useTheme();
  const palette = useMemo(
    () => getChartPalette(gameId, accentId, resolvedTheme),
    [gameId, accentId, resolvedTheme]
  );

  const agents = agentIntelligence?.agents ?? [];
  const charRowsByName = useMemo(() => {
    const map = new Map<string, CharacterStatRow>();
    for (const c of characterAnalytics?.characters ?? []) {
      map.set(c.name.toLowerCase(), c);
    }
    return map;
  }, [characterAnalytics?.characters]);

  const [selectedAgentName, setSelectedAgentName] = useState<string>("");

  useEffect(() => {
    if (agents.length === 0) {
      setSelectedAgentName("");
      return;
    }
    const stillExists = agents.some((a) => a.agent === selectedAgentName);
    if (!stillExists) {
      setSelectedAgentName(agentIntelligence?.most_played ?? agents[0].agent);
    }
  }, [agents, agentIntelligence?.most_played, selectedAgentName]);

  const hasAgentData = Boolean(
    (agentIntelligence?.available && agents.length > 0) ||
      (characterAnalytics?.available && (characterAnalytics.characters?.length ?? 0) > 0)
  );

  const unrecognised = useMemo(() => {
    const combined = new Set<string>([
      ...(characterAnalytics?.unrecognised_characters ?? []),
      ...(agentIntelligence?.unrecognised_agents ?? []),
    ]);
    return Array.from(combined);
  }, [characterAnalytics?.unrecognised_characters, agentIntelligence?.unrecognised_agents]);

  const excludedCount =
    characterAnalytics?.excluded_selections ??
    agentIntelligence?.excluded_agent_records ??
    unrecognised.length;

  const selectedAgent =
    agents.find((a) => a.agent === selectedAgentName) ?? agents[0] ?? null;
  const selectedCharRow = selectedAgent
    ? charRowsByName.get(selectedAgent.agent.toLowerCase()) ?? null
    : null;

  const mostPlayed =
    agents.find((a) => a.agent === agentIntelligence?.most_played) ?? agents[0] ?? null;
  const bestAgent =
    agents.find((a) => a.agent === agentIntelligence?.best_performing) ?? null;
  const steadiestAgent = useMemo(() => {
    const qualified = agents.filter((a) => a.kd_std !== null && a.matches >= 2);
    if (qualified.length === 0) return null;
    return qualified.reduce((best, cur) =>
      (cur.kd_std ?? 999) < (best.kd_std ?? 999) ? cur : best
    );
  }, [agents]);

  // Chart 1: Agent Usage Distribution & K/D Comparison (Connected-Dot / Slope Comparison, zero bars)
  const usageKdOption = useMemo<EChartsOption | null>(() => {
    if (agents.length === 0) return null;
    const base = baseChartOption(palette);
    const hasKd = agents.some((a) => a.avg_kd !== null);
    return {
      ...base,
      grid: { left: 52, right: hasKd ? 52 : 24, top: 42, bottom: 32, containLabel: true },
      legend: { top: 2, left: "center", textStyle: { color: palette.text, fontSize: 11 } },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: {
        type: "category",
        data: agents.map((a) => `${a.agent} (${a.matches}m)`),
        axisLabel: {
          color: palette.muted,
          fontSize: 11,
          fontFamily: "JetBrains Mono, monospace",
          interval: 0,
          rotate: agents.length > 6 ? 18 : 0,
        },
      },
      yAxis: [
        {
          type: "value",
          name: "Usage %",
          min: 0,
          max: 100,
          splitLine: { lineStyle: { color: palette.gridLine } },
          axisLabel: { color: palette.muted, fontSize: 11, formatter: "{value}%" },
        },
        ...(hasKd
          ? [
              {
                type: "value" as const,
                name: "Avg K/D",
                splitLine: { show: false },
                axisLabel: { color: palette.muted, fontSize: 11 },
              },
            ]
          : []),
      ],
      series: [
        {
          name: "Usage Distribution %",
          type: "line",
          yAxisIndex: 0,
          smooth: false,
          symbol: "circle",
          symbolSize: 10,
          lineStyle: { color: palette.luminous.crimson, width: 2.2, type: "dotted" },
          itemStyle: { color: palette.luminous.crimson },
          data: agents.map((a) => a.usage_pct),
        },
        ...(hasKd
          ? [
              {
                name: "Average K/D",
                type: "line" as const,
                yAxisIndex: 1,
                smooth: false,
                symbol: "diamond",
                symbolSize: 10,
                lineStyle: { color: palette.luminous.teal, width: 2.2, type: "dashed" as const },
                itemStyle: { color: palette.luminous.teal },
                data: agents.map((a) => a.avg_kd),
              },
            ]
          : []),
      ],
    };
  }, [agents, palette]);

  // Chart 2: Agent-wise Win Rate %, Avg Kills & Avg Deaths Comparison (Connected-Dot Plot)
  const agentWinCombatOption = useMemo<EChartsOption | null>(() => {
    if (agents.length === 0) return null;
    const hasWr = agents.some((a) => a.win_rate !== null);
    const hasKills = agents.some((a) => a.avg_kills !== null && a.avg_kills !== undefined);
    const hasDeaths = agents.some((a) => a.avg_deaths !== null && a.avg_deaths !== undefined);
    if (!hasWr && !hasKills) return null;

    const base = baseChartOption(palette);
    return {
      ...base,
      grid: { left: 52, right: hasWr && hasKills ? 52 : 24, top: 42, bottom: 32, containLabel: true },
      legend: { top: 2, left: "center", textStyle: { color: palette.text, fontSize: 11 } },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: {
        type: "category",
        data: agents.map((a) => a.agent),
        axisLabel: {
          color: palette.muted,
          fontSize: 11,
          fontFamily: "JetBrains Mono, monospace",
          interval: 0,
        },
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
        ...(hasKills
          ? [
              {
                type: "value" as const,
                name: "Avg K / D",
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
                name: "Win Rate %",
                type: "line" as const,
                yAxisIndex: 0,
                smooth: false,
                symbol: "circle",
                symbolSize: 10,
                lineStyle: { color: palette.luminous.green, width: 2.2, type: "dotted" as const },
                itemStyle: { color: palette.luminous.green },
                data: agents.map((a) => a.win_rate),
              },
            ]
          : []),
        ...(hasKills
          ? [
              {
                name: "Avg Kills",
                type: "line" as const,
                yAxisIndex: hasWr ? 1 : 0,
                smooth: false,
                symbol: "triangle",
                symbolSize: 9.5,
                lineStyle: { color: palette.luminous.amber, width: 2.2, type: "dashed" as const },
                itemStyle: { color: palette.luminous.amber },
                data: agents.map((a) => a.avg_kills ?? null),
              },
            ]
          : []),
        ...(hasDeaths
          ? [
              {
                name: "Avg Deaths",
                type: "line" as const,
                yAxisIndex: hasWr ? 1 : 0,
                smooth: false,
                symbol: "rect",
                symbolSize: 8.5,
                lineStyle: { color: palette.luminous.cyan, width: 2, type: "dotted" as const },
                itemStyle: { color: palette.luminous.cyan },
                data: agents.map((a) => a.avg_deaths ?? null),
              },
            ]
          : []),
      ],
    };
  }, [agents, palette]);

  // Chart 3: Selected Agent Time-Series Progression (ACS & K/D Across Matches)
  const agentTrendOption = useMemo<EChartsOption | null>(() => {
    const pts = selectedAgent?.trend_points ?? [];
    if (!selectedAgent || pts.length < 2) return null;
    const hasAcs = pts.some((p) => p.acs !== null);
    const hasKd = pts.some((p) => p.kd !== null);
    if (!hasAcs && !hasKd) return null;

    const base = baseChartOption(palette);
    return {
      ...base,
      grid: { left: 52, right: hasAcs && hasKd ? 52 : 24, top: 44, bottom: 32, containLabel: true },
      legend: { top: 2, left: "center", textStyle: { color: palette.text, fontSize: 11 } },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.label),
        axisLabel: { color: palette.muted, fontSize: 10.5, fontFamily: "JetBrains Mono, monospace", hideOverlap: true },
      },
      yAxis: [
        ...(hasKd
          ? [
              {
                type: "value" as const,
                name: "Match K/D",
                splitLine: { lineStyle: { color: palette.gridLine } },
                axisLabel: { color: palette.muted, fontSize: 11 },
              },
            ]
          : []),
        ...(hasAcs
          ? [
              {
                type: "value" as const,
                name: "ACS",
                splitLine: { show: !hasKd, lineStyle: { color: palette.gridLine } },
                axisLabel: { color: palette.muted, fontSize: 11 },
              },
            ]
          : []),
      ],
      series: [
        ...(hasKd
          ? [
              {
                name: `${selectedAgent.agent} Match K/D`,
                type: "line" as const,
                yAxisIndex: 0,
                smooth: 0.25,
                symbol: "circle",
                symbolSize: 6.5,
                lineStyle: { color: palette.luminous.crimson, width: 2.4 },
                itemStyle: { color: palette.luminous.crimson },
                data: pts.map((p) => p.kd),
              },
            ]
          : []),
        ...(hasAcs
          ? [
              {
                name: `${selectedAgent.agent} Match ACS`,
                type: "line" as const,
                yAxisIndex: hasKd ? 1 : 0,
                smooth: 0.25,
                symbol: "diamond",
                symbolSize: 6.5,
                lineStyle: { color: palette.luminous.teal, width: 2.3, type: "dashed" as const },
                itemStyle: { color: palette.luminous.teal },
                data: pts.map((p) => p.acs),
              },
            ]
          : []),
      ],
    };
  }, [selectedAgent, palette]);

  return (
    <section
      data-testid="agent-performance-analysis"
      aria-label="Agent Performance Analysis"
      className="fm-panel"
      style={{ padding: "18px 20px", display: "grid", gap: "14px", width: "100%" }}
    >
      {/* Section Heading */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <Layers size={16} color="var(--game-primary)" style={{ filter: "drop-shadow(0 0 6px rgba(255, 59, 78, 0.5))" }} />
          <h2 className="display-font" style={{ margin: 0, fontSize: "17px", letterSpacing: "0.04em" }}>
            AGENT PERFORMANCE ANALYSIS
          </h2>
          {hasAgentData && (
            <span
              className="fm-tag"
              style={{
                color: "var(--status-good)",
                borderColor: "var(--status-good)",
                boxShadow: "var(--glow-good)",
                textShadow: "var(--glow-text-good)",
              }}
            >
              {agents.length} VERIFIED AGENT{agents.length === 1 ? "" : "S"}
            </span>
          )}
        </div>

        {characterAnalytics && (
          <div className="mono" style={{ fontSize: "11px", color: characterAnalytics.playtime_supported ? "var(--text-muted)" : "var(--status-warn)", display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <Clock size={12} />
            <span>{characterAnalytics.playtime_reason}</span>
          </div>
        )}
      </div>

      {/* Excluded non-agent entries warning (preserved telemetry guard) */}
      {unrecognised.length > 0 && (
        <div
          data-testid="agent-telemetry-warning"
          className="fm-panel-elevated"
          style={{
            padding: "10px 12px",
            borderLeft: "2px solid var(--status-warn)",
            display: "grid",
            gap: "4px",
            fontSize: "12px",
            color: "var(--status-warn)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 600 }}>
            <ShieldAlert size={14} />
            <span>Excluded {excludedCount} non-agent entry/entries from verified agent metrics</span>
          </div>
          <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)", wordBreak: "break-word" }}>
            Only verified VALORANT agents are analysed. Flagged values:{" "}
            {unrecognised.slice(0, 6).join(", ")}
            {unrecognised.length > 6 ? ` (+${unrecognised.length - 6} more)` : ""}
          </div>
        </div>
      )}

      {/* Missing / Unmapped Agent Column State */}
      {!hasAgentData ? (
        <div
          data-testid="agent-analysis-unavailable"
          className="fm-panel-elevated"
          style={{ padding: "18px", display: "grid", gap: "6px", borderLeft: "2px solid var(--status-warn)" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, fontSize: "13.5px" }}>
            <ShieldAlert size={16} color="var(--status-warn)" />
            <span>Agent-level analysis unavailable. Map an agent column in your dataset to unlock agent performance insights.</span>
          </div>
          <p style={{ margin: 0, fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.5 }}>
            No verified agent column or values were detected in this dataset slice. Overall K/D, KDA, win rate, match graphs,
            and map statistics remain unaffected.
          </p>
        </div>
      ) : (
        <>
          {/* Agent Summary Highlights Grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "10px" }}>
            {mostPlayed && (
              <div className="fm-panel-elevated" style={{ padding: "12px 14px", borderTop: "2px solid var(--game-primary)", boxShadow: "var(--glow-red)", display: "flex", alignItems: "center", gap: "12px" }}>
                <AgentAvatar name={mostPlayed.agent} imageUrl={mostPlayed.image_url} size={46} />
                <div style={{ minWidth: 0 }}>
                  <div className="mono" style={{ fontSize: "10px", color: "var(--game-primary)", textShadow: "var(--glow-text-red)" }}>MOST PLAYED AGENT</div>
                  <div className="display-font" style={{ fontSize: "17px", fontWeight: 700 }}>{mostPlayed.agent}</div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                    {mostPlayed.matches} matches ({mostPlayed.usage_pct}% share) ·{" "}
                    {charRowsByName.get(mostPlayed.agent.toLowerCase())?.hours_played !== null &&
                    charRowsByName.get(mostPlayed.agent.toLowerCase())?.hours_played !== undefined
                      ? `${charRowsByName.get(mostPlayed.agent.toLowerCase())?.hours_played}h`
                      : "Playtime N/A"}
                  </div>
                </div>
              </div>
            )}

            {bestAgent && (
              <div className="fm-panel-elevated" style={{ padding: "12px 14px", borderTop: "2px solid var(--status-good)", boxShadow: "var(--glow-good)", display: "flex", alignItems: "center", gap: "12px" }}>
                <AgentAvatar name={bestAgent.agent} imageUrl={bestAgent.image_url} size={46} />
                <div style={{ minWidth: 0 }}>
                  <div className="mono" style={{ fontSize: "10px", color: "var(--status-good)", textShadow: "var(--glow-text-good)" }}>HIGHEST PERFORMING AGENT</div>
                  <div className="display-font" style={{ fontSize: "17px", fontWeight: 700 }}>{bestAgent.agent}</div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                    K/D {fmtVal(bestAgent.avg_kd)} · WR {bestAgent.win_rate !== null ? `${bestAgent.win_rate}%` : "—"}
                    {bestAgent.avg_acs !== null && bestAgent.avg_acs !== undefined ? ` · ACS ${fmtVal(bestAgent.avg_acs, 1)}` : ""}
                  </div>
                </div>
              </div>
            )}

            <div className="fm-panel-elevated" style={{ padding: "12px 14px", borderTop: "2px solid var(--game-hover)", boxShadow: "var(--glow-teal)", display: "grid", gap: "4px", alignContent: "center" }}>
              <div className="mono" style={{ fontSize: "10px", color: "var(--game-hover)", textShadow: "var(--glow-text-teal)" }}>MOST CONSISTENT AGENT</div>
              {steadiestAgent ? (
                <>
                  <div className="display-font" style={{ fontSize: "17px", fontWeight: 700 }}>{steadiestAgent.agent}</div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                    Lowest K/D σ: {fmtVal(steadiestAgent.kd_std, 2)} across {steadiestAgent.matches} matches
                  </div>
                </>
              ) : (
                <div className="mono" style={{ fontSize: "11.5px", color: "var(--text-secondary)" }}>
                  Requires at least 2 matches per agent to compute K/D standard deviation (σ).
                </div>
              )}
            </div>
          </div>

          {/* Interactive Agent Selector + Individual Agent Detail Inspector */}
          {selectedAgent && (
            <div className="fm-panel-elevated" style={{ padding: "14px", display: "grid", gap: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
                  SELECT VERIFIED AGENT TO INSPECT TELEMETRY &amp; MATCH PROGRESSION
                </span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                  {agents.map((ag) => (
                    <button
                      key={ag.agent}
                      type="button"
                      className={`fm-btn ${selectedAgent.agent === ag.agent ? "fm-btn-primary is-selected" : ""}`}
                      onClick={() => setSelectedAgentName(ag.agent)}
                      style={{ padding: "4px 10px", fontSize: "11.5px" }}
                    >
                      {ag.agent} ({ag.matches})
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
                <AgentAvatar name={selectedAgent.agent} imageUrl={selectedAgent.image_url} size={52} />
                <div style={{ minWidth: "140px" }}>
                  <div className="display-font" style={{ fontSize: "19px", fontWeight: 700 }}>{selectedAgent.agent}</div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                    {selectedAgent.role ?? "VALORANT Agent"} · {selectedAgent.matches} matches · {selectedAgent.usage_pct}% usage
                  </div>
                </div>

                <div style={{ flex: "1 1 260px", minWidth: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))", gap: "8px" }}>
                  <div>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>WIN RATE</div>
                    <div
                      className="mono"
                      style={{
                        fontSize: "14px",
                        fontWeight: 700,
                        color: selectedAgent.win_rate !== null && selectedAgent.win_rate >= 50 ? "var(--status-good)" : undefined,
                        textShadow: selectedAgent.win_rate !== null && selectedAgent.win_rate >= 50 ? "var(--glow-text-good)" : undefined,
                      }}
                    >
                      {selectedAgent.win_rate !== null ? `${selectedAgent.win_rate}%` : "N/A"}
                    </div>
                  </div>
                  <div>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>AVG K/D</div>
                    <div className="mono" style={{ fontSize: "14px", fontWeight: 700 }}>{fmtVal(selectedAgent.avg_kd)}</div>
                  </div>
                  <div>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>AVG KDA</div>
                    <div className="mono" style={{ fontSize: "14px", fontWeight: 700 }}>{fmtVal(selectedAgent.avg_kda)}</div>
                  </div>
                  <div>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>AVG ACS</div>
                    <div className="mono" style={{ fontSize: "14px", fontWeight: 700 }}>{fmtVal(selectedAgent.avg_acs, 1)}</div>
                  </div>
                  <div>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>KILLS / DEATHS</div>
                    <div className="mono" style={{ fontSize: "14px", fontWeight: 700 }}>
                      {fmtVal(selectedAgent.avg_kills, 1)} / {fmtVal(selectedAgent.avg_deaths, 1)}
                    </div>
                  </div>
                  <div>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>CONSISTENCY (σ)</div>
                    <div className="mono" style={{ fontSize: "14px", fontWeight: 700 }}>{fmtVal(selectedAgent.kd_std)}</div>
                  </div>
                  <div>
                    <div className="mono" style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>PLAYTIME</div>
                    <div className="mono" style={{ fontSize: "14px", fontWeight: 700 }}>
                      {selectedCharRow?.hours_played !== null && selectedCharRow?.hours_played !== undefined
                        ? `${selectedCharRow.hours_played}h`
                        : "Unavailable"}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Full-width Agent Statistical Charts (One Chart Per Row, Zero Bar Charts) */}
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "12px" }}>
            {usageKdOption && (
              <div className="fm-panel-elevated" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  AGENT USAGE DISTRIBUTION &amp; K/D COMPARISON (CONNECTED-DOT STATISTICAL PLOT)
                </div>
                <EChart option={usageKdOption} height={250} ariaLabel="Agent usage distribution and K/D connected-dot chart" />
              </div>
            )}

            {agentWinCombatOption && (
              <div className="fm-panel-elevated" style={{ padding: "14px 16px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                  AGENT WIN RATE % &amp; AVERAGE KILLS / DEATHS COMPARISON
                </div>
                <EChart option={agentWinCombatOption} height={250} ariaLabel="Agent win rate and kills deaths comparison chart" />
              </div>
            )}

            {agentTrendOption && selectedAgent && (
              <div className="fm-panel-elevated" style={{ padding: "14px 16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "4px" }}>
                  <span className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                    {selectedAgent.agent.toUpperCase()} — PERFORMANCE &amp; ACS PROGRESSION ACROSS MATCHES
                  </span>
                  <TrendingUp size={13} color="var(--game-primary)" />
                </div>
                <EChart
                  option={agentTrendOption}
                  height={250}
                  ariaLabel={`${selectedAgent.agent} match performance and ACS progression line chart`}
                />
              </div>
            )}
          </div>

          {/* Collapsible Complete Agent Breakdown Table */}
          <CollapsibleDataTable
            title="AGENT ANALYTICS"
            rows={agents}
            columns={[
              { key: "agent", label: "Agent" },
              { key: "role", label: "Role" },
              { key: "matches", label: "Matches", numeric: true },
              { key: "usage_pct", label: "Usage %", numeric: true },
              { key: "win_rate", label: "Win %", numeric: true },
              { key: "avg_kd", label: "Avg K/D", numeric: true },
              { key: "avg_kda", label: "Avg KDA", numeric: true },
              { key: "avg_acs", label: "Avg ACS", numeric: true },
              { key: "avg_kills", label: "Avg Kills", numeric: true },
              { key: "avg_deaths", label: "Avg Deaths", numeric: true },
              { key: "kd_std", label: "K/D σ", numeric: true },
            ]}
            summary={`${agents.length} verified agents analysed · Click any agent row to inspect metrics & match trend`}
            defaultOpen={false}
            pageSizeDefault={25}
            onRowClick={(row) => {
              if (row.agent) setSelectedAgentName(String(row.agent));
            }}
          />
        </>
      )}
    </section>
  );
}
