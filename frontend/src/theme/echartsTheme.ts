import type { EChartsOption } from "echarts";
import {
  ACCENT_PALETTES,
  GAME_METAS,
  type AccentId,
  type GameId,
  type ResolvedThemeMode,
} from "./tokens";

export interface ChartPalette {
  text: string;
  muted: string;
  gridLine: string;
  surface: string;
  border: string;
  userAccent: string;
  gameAccent: string;
  series: string[];
  good: string;
  bad: string;
}

export function getChartPalette(
  gameId: GameId,
  accentId: AccentId,
  mode: ResolvedThemeMode
): ChartPalette {
  const game = GAME_METAS[gameId];
  const accent = ACCENT_PALETTES[accentId];
  const isDark = mode === "dark";

  const userAccent = isDark ? accent.dark : accent.light;
  const gameAccent = isDark ? game.accent : game.accentLight;

  return {
    text: isDark ? "#F1F3F6" : "#11141A",
    muted: isDark ? "#7F8896" : "#5D6777",
    gridLine: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(15, 23, 42, 0.08)",
    surface: isDark ? "#111317" : "#FFFFFF",
    border: isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.15)",
    userAccent,
    gameAccent,
    series: [
      gameAccent,
      userAccent,
      isDark ? "#3DD68C" : "#0E8A52",
      game.secondary,
      isDark ? "#8B98A8" : "#475262",
    ],
    good: isDark ? "#3DD68C" : "#0E8A52",
    bad: isDark ? "#E54856" : "#C92A38",
  };
}

export function baseChartOption(palette: ChartPalette): Partial<EChartsOption> {
  return {
    backgroundColor: "transparent",
    textStyle: {
      fontFamily: "Inter, sans-serif",
      color: palette.text,
    },
    tooltip: {
      trigger: "axis",
      backgroundColor: palette.surface,
      borderColor: palette.border,
      borderWidth: 1,
      textStyle: {
        color: palette.text,
        fontSize: 12,
        fontFamily: "JetBrains Mono, monospace",
      },
    },
    grid: {
      left: 44,
      right: 16,
      top: 24,
      bottom: 28,
      containLabel: true,
    },
  };
}

export type ChartWindowMode = "10" | "20" | "50" | "100" | "all" | "custom";

export interface TrendSliceInput {
  labels: string[];
  dates?: Array<string | null>;
  win_rate_rolling: Array<number | null>;
  kd: Array<number | null>;
  rolling_3_kd: Array<number | null>;
  rolling_5_kd: Array<number | null>;
  kda: Array<number | null>;
  kills: Array<number | null>;
  deaths?: Array<number | null>;
  damage: Array<number | null>;
  headshot_pct: Array<number | null>;
}

export function sliceTrendsByWindow(
  trends: TrendSliceInput | null | undefined,
  mode: ChartWindowMode,
  customStart: string,
  customEnd: string
): TrendSliceInput | null {
  if (!trends || trends.labels.length === 0) return null;
  const total = trends.labels.length;
  let indices: number[] = [];

  if (mode === "custom" && trends.dates && trends.dates.some(Boolean)) {
    for (let i = 0; i < total; i++) {
      const d = trends.dates[i];
      if (!d) continue;
      if (customStart && d < customStart) continue;
      if (customEnd && d > customEnd) continue;
      indices.push(i);
    }
  } else if (mode === "10" || mode === "20" || mode === "50" || mode === "100") {
    const cap = Number(mode);
    const start = Math.max(0, total - cap);
    for (let i = start; i < total; i++) indices.push(i);
  } else {
    for (let i = 0; i < total; i++) indices.push(i);
  }

  const pick = <T,>(arr: T[] | undefined): T[] =>
    arr ? indices.map((idx) => arr[idx]) : [];

  return {
    labels: pick(trends.labels),
    dates: trends.dates ? pick(trends.dates) : undefined,
    win_rate_rolling: pick(trends.win_rate_rolling),
    kd: pick(trends.kd),
    rolling_3_kd: pick(trends.rolling_3_kd),
    rolling_5_kd: pick(trends.rolling_5_kd),
    kda: pick(trends.kda),
    kills: pick(trends.kills),
    deaths: trends.deaths ? pick(trends.deaths) : undefined,
    damage: pick(trends.damage),
    headshot_pct: pick(trends.headshot_pct),
  };
}

export function responsiveTimeAxisConfig(labels: string[], palette: ChartPalette) {
  const count = labels.length;
  const interval = count <= 12 ? 0 : Math.max(0, Math.ceil(count / 8) - 1);
  const needsZoom = count > 24;
  return {
    xAxis: {
      type: "category" as const,
      data: labels,
      boundaryGap: false,
      axisLabel: {
        color: palette.muted,
        fontSize: 10.5,
        fontFamily: "JetBrains Mono, monospace",
        interval,
        hideOverlap: true,
        rotate: count > 10 && count <= 24 ? 22 : 0,
      },
      axisTick: { show: true, alignWithLabel: true, lineStyle: { color: palette.border } },
    },
    gridBottom: needsZoom ? 54 : 30,
    showSymbols: count <= 35,
    dataZoom: needsZoom
      ? [
          { type: "inside" as const, startValue: Math.max(0, count - 30), endValue: count - 1 },
          {
            type: "slider" as const,
            height: 18,
            bottom: 6,
            startValue: Math.max(0, count - 30),
            endValue: count - 1,
            borderColor: palette.border,
            backgroundColor: "rgba(255,255,255,0.03)",
            fillerColor: "rgba(225,59,69,0.18)",
            handleStyle: { color: palette.gameAccent },
            textStyle: { color: palette.muted, fontSize: 10 },
          },
        ]
      : undefined,
  };
}
