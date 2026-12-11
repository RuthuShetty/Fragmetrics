import {
  GAME_LIST,
  GAME_REGISTRY,
  SUPPORTED_GAME_IDS,
  isSupportedGameId,
  type GameId,
  type GameVisualMeta,
} from "../config/games";

export {
  GAME_LIST,
  GAME_REGISTRY,
  GAME_REGISTRY as GAME_METAS,
  SUPPORTED_GAME_IDS,
  isSupportedGameId,
  type GameId,
  type GameVisualMeta,
};

export type ThemeMode = "dark" | "light" | "system";
export type ResolvedThemeMode = "dark" | "light";
export type AccentId =
  | "electric_blue"
  | "neon_teal"
  | "violet_circuit"
  | "crimson_pulse"
  | "toxic_green"
  | "amber_signal";

export interface AccentPaletteMeta {
  id: AccentId;
  label: string;
  dark: string;
  light: string;
  softDark: string;
  softLight: string;
}

export const ACCENT_PALETTES: Record<AccentId, AccentPaletteMeta> = {
  electric_blue: {
    id: "electric_blue",
    label: "Electric Blue",
    dark: "#4C8DFF",
    light: "#1F5FD6",
    softDark: "rgba(76, 141, 255, 0.14)",
    softLight: "rgba(31, 95, 214, 0.12)",
  },
  neon_teal: {
    id: "neon_teal",
    label: "Neon Teal",
    dark: "#22D3C0",
    light: "#0D8579",
    softDark: "rgba(34, 211, 192, 0.14)",
    softLight: "rgba(13, 133, 121, 0.12)",
  },
  violet_circuit: {
    id: "violet_circuit",
    label: "Violet Circuit",
    dark: "#9B82FF",
    light: "#5F42D6",
    softDark: "rgba(155, 130, 255, 0.14)",
    softLight: "rgba(95, 66, 214, 0.12)",
  },
  crimson_pulse: {
    id: "crimson_pulse",
    label: "Crimson Pulse",
    dark: "#F0566B",
    light: "#C4253B",
    softDark: "rgba(240, 86, 107, 0.14)",
    softLight: "rgba(196, 37, 59, 0.12)",
  },
  toxic_green: {
    id: "toxic_green",
    label: "Toxic Green",
    dark: "#9BE02E",
    light: "#4D7F0A",
    softDark: "rgba(155, 224, 46, 0.14)",
    softLight: "rgba(77, 127, 10, 0.12)",
  },
  amber_signal: {
    id: "amber_signal",
    label: "Amber Signal",
    dark: "#F5B041",
    light: "#A36300",
    softDark: "rgba(245, 176, 65, 0.15)",
    softLight: "rgba(163, 99, 0, 0.12)",
  },
};

export const ACCENT_LIST: AccentPaletteMeta[] = Object.values(ACCENT_PALETTES);
