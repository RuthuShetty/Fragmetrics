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
  luminous: {
    crimson: string;
    teal: string;
    cyan: string;
    green: string;
    amber: string;
    silver: string;
  };
}

const LEGACY_TO_LUMINOUS_DARK: Record<string, string> = {
  "#e13b45": "#FF3B4E",
  "#22d3c0": "#00F5DC",
  "#3dd68c": "#2EFF9F",
  "#f5b041": "#FFC23C",
  "#e09a3e": "#FFB830",
  "#4c8dff": "#4DA8FF",
  "#9b82ff": "#AE94FF",
  "#9be02e": "#A8FF35",
  "#9ba3b4": "#CBD5E1",
};

export function colorWithAlpha(hex: string, alpha: number): string {
  const clean = hex.trim().replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return hex;
}

export function glowGradientArea(hex: string, topAlpha = 0.24, bottomAlpha = 0.01) {
  return {
    color: {
      type: "linear" as const,
      x: 0,
      y: 0,
      x2: 0,
      y2: 1,
      colorStops: [
        { offset: 0, color: colorWithAlpha(hex, topAlpha) },
        { offset: 1, color: colorWithAlpha(hex, bottomAlpha) },
      ],
    },
  };
}

export function getChartPalette(
  gameId: GameId,
  accentId: AccentId,
  mode: ResolvedThemeMode
): ChartPalette {
  const game = GAME_METAS[gameId];
  const accent = ACCENT_PALETTES[accentId];
  const isDark = mode === "dark";

  const luminous = isDark
    ? {
        crimson: "#FF3B4E",
        teal: "#00F5DC",
        cyan: "#38D9FF",
        green: "#2EFF9F",
        amber: "#FFC23C",
        silver: "#CBD5E1",
      }
    : {
        crimson: "#D12030",
        teal: "#0B8F82",
        cyan: "#0284C7",
        green: "#0E9F5E",
        amber: "#D97706",
        silver: "#475569",
      };

  const userAccent = isDark ? accent.dark : accent.light;
  const gameAccent = isDark ? luminous.crimson : game.accentLight;

  return {
    text: isDark ? "#F3F6FA" : "#11141A",
    muted: isDark ? "#8D97A7" : "#5D6777",
    gridLine: isDark ? "rgba(255, 255, 255, 0.075)" : "rgba(15, 23, 42, 0.08)",
    surface: isDark ? "#12151C" : "#FFFFFF",
    border: isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.15)",
    userAccent,
    gameAccent,
    series: [
      luminous.crimson,
      luminous.teal,
      luminous.green,
      luminous.amber,
      luminous.cyan,
    ],
    good: luminous.green,
    bad: isDark ? "#FF4D5E" : "#C92A38",
    luminous,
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
      borderColor: colorWithAlpha(palette.luminous.teal, 0.42),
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

function upgradeColor(color: unknown, isDark: boolean, fallbackIdx: number): string {
  const defaultsDark = ["#FF3B4E", "#00F5DC", "#2EFF9F", "#FFC23C", "#38D9FF"];
  const defaultsLight = ["#D12030", "#0B8F82", "#0E9F5E", "#D97706", "#0284C7"];
  if (typeof color === "string" && color.startsWith("#")) {
    const mapped = isDark ? LEGACY_TO_LUMINOUS_DARK[color.toLowerCase()] : undefined;
    return mapped ?? color;
  }
  return isDark
    ? defaultsDark[fallbackIdx % defaultsDark.length]
    : defaultsLight[fallbackIdx % defaultsLight.length];
}

/**
 * Enhances any ECharts option consistently with restrained luminous strokes,
 * subtle data-point glows, gradient area washes, intensified hover emphasis,
 * and readable glowing crosshairs without altering data values or axis scales.
 */
export function applyLuminousChartTheme(
  option: EChartsOption,
  isDark: boolean,
  reducedMotion: boolean
): EChartsOption {
  const rawSeries = Array.isArray(option.series)
    ? option.series
    : option.series
      ? [option.series]
      : [];

  const lineCount = rawSeries.filter((s) => (s as { type?: string })?.type === "line").length;

  const enhancedSeries = rawSeries.map((s, idx) => {
    const ser = s as Record<string, any>;
    if (!ser || typeof ser !== "object") return s;

    const rawCol = ser.lineStyle?.color ?? ser.itemStyle?.color;
    const col = upgradeColor(rawCol, isDark, idx);

    if (ser.type === "line") {
      const existingLine = ser.lineStyle ?? {};
      const existingItem = ser.itemStyle ?? {};
      const baseWidth = typeof existingLine.width === "number" ? existingLine.width : 2.2;
      const upgradedWidth = Math.max(baseWidth, 2.35);
      const isCategoricalDot = existingLine.type === "dotted";
      const wantsArea = Boolean(ser.areaStyle) || (lineCount === 1 && !isCategoricalDot);

      return {
        ...ser,
        lineStyle: {
          ...existingLine,
          color: col,
          width: upgradedWidth,
          shadowBlur: isDark ? 14 : 4,
          shadowColor: colorWithAlpha(col, isDark ? 0.58 : 0.24),
          shadowOffsetX: 0,
          shadowOffsetY: 0,
        },
        itemStyle: {
          ...existingItem,
          color: col,
          borderColor: isDark ? "#0D1016" : "#FFFFFF",
          borderWidth: 1.5,
          shadowBlur: isDark ? 11 : 3,
          shadowColor: colorWithAlpha(col, isDark ? 0.72 : 0.28),
        },
        ...(wantsArea
          ? {
              areaStyle: glowGradientArea(
                col,
                ser.areaStyle ? (isDark ? 0.22 : 0.14) : isDark ? 0.13 : 0.08,
                0.01
              ),
            }
          : {}),
        emphasis: {
          focus: "series",
          scale: 1.45,
          ...(ser.emphasis ?? {}),
          lineStyle: {
            width: Math.min(4.2, upgradedWidth + 0.8),
            shadowBlur: isDark ? 20 : 6,
            shadowColor: colorWithAlpha(col, isDark ? 0.88 : 0.4),
            ...(ser.emphasis?.lineStyle ?? {}),
          },
          itemStyle: {
            color: col,
            borderColor: "#FFFFFF",
            borderWidth: 2,
            shadowBlur: isDark ? 22 : 8,
            shadowColor: colorWithAlpha(col, 0.94),
            ...(ser.emphasis?.itemStyle ?? {}),
          },
        },
      };
    }

    if (ser.type === "scatter") {
      const existingItem = ser.itemStyle ?? {};
      return {
        ...ser,
        itemStyle: {
          ...existingItem,
          color: col,
          opacity: existingItem.opacity ?? 0.92,
          borderColor: isDark ? "rgba(255, 255, 255, 0.28)" : "rgba(15, 23, 42, 0.2)",
          borderWidth: 1,
          shadowBlur: isDark ? 12 : 3,
          shadowColor: colorWithAlpha(col, isDark ? 0.68 : 0.25),
        },
        emphasis: {
          scale: 1.55,
          ...(ser.emphasis ?? {}),
          itemStyle: {
            opacity: 1,
            color: col,
            borderColor: "#FFFFFF",
            borderWidth: 1.8,
            shadowBlur: isDark ? 24 : 8,
            shadowColor: colorWithAlpha(col, 0.96),
            ...(ser.emphasis?.itemStyle ?? {}),
          },
        },
      };
    }

    return ser;
  });

  const baseTooltip =
    option.tooltip && !Array.isArray(option.tooltip) ? option.tooltip : {};
  const pointerColor = isDark ? "rgba(0, 245, 220, 0.6)" : "rgba(11, 143, 130, 0.45)";

  return {
    ...option,
    tooltip: {
      ...baseTooltip,
      backgroundColor: isDark ? "rgba(14, 17, 24, 0.96)" : "rgba(255, 255, 255, 0.97)",
      borderColor: isDark ? "rgba(0, 245, 220, 0.36)" : "rgba(15, 23, 42, 0.18)",
      borderWidth: 1,
      extraCssText: isDark
        ? "box-shadow: 0 8px 26px rgba(0, 0, 0, 0.65), 0 0 16px rgba(0, 245, 220, 0.18); backdrop-filter: blur(8px); border-radius: 6px;"
        : "box-shadow: 0 6px 20px rgba(15, 23, 42, 0.12); border-radius: 6px;",
      axisPointer: {
        type: baseTooltip.trigger === "item" ? "cross" : "line",
        ...(typeof baseTooltip.axisPointer === "object" ? baseTooltip.axisPointer : {}),
        lineStyle: {
          color: pointerColor,
          width: 1.4,
          type: "dashed",
          shadowBlur: isDark ? 8 : 0,
          shadowColor: pointerColor,
        },
      },
    },
    animation: !reducedMotion,
    animationDuration: reducedMotion ? 0 : 420,
    animationDurationUpdate: reducedMotion ? 0 : 320,
    animationEasing: "cubicOut",
    animationEasingUpdate: "cubicOut",
    series: enhancedSeries as EChartsOption["series"],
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
            fillerColor: colorWithAlpha(palette.luminous.teal, 0.18),
            handleStyle: {
              color: palette.luminous.teal,
              borderColor: palette.luminous.cyan,
              shadowBlur: 8,
              shadowColor: colorWithAlpha(palette.luminous.teal, 0.6),
            },
            dataBackground: {
              lineStyle: { color: colorWithAlpha(palette.luminous.teal, 0.45), width: 1 },
              areaStyle: { color: colorWithAlpha(palette.luminous.teal, 0.08) },
            },
            textStyle: { color: palette.muted, fontSize: 10 },
          },
        ]
      : undefined,
  };
}
