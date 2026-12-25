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
    dark: "#4DA8FF",
    light: "#1F5FD6",
    softDark: "rgba(77, 168, 255, 0.16)",
    softLight: "rgba(31, 95, 214, 0.12)",
  },
  neon_teal: {
    id: "neon_teal",
    label: "Neon Teal",
    dark: "#00F5DC",
    light: "#0D8579",
    softDark: "rgba(0, 245, 220, 0.16)",
    softLight: "rgba(13, 133, 121, 0.12)",
  },
  violet_circuit: {
    id: "violet_circuit",
    label: "Violet Circuit",
    dark: "#AE94FF",
    light: "#5F42D6",
    softDark: "rgba(174, 148, 255, 0.16)",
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
    dark: "#A8FF35",
    light: "#4D7F0A",
    softDark: "rgba(168, 255, 53, 0.16)",
    softLight: "rgba(77, 127, 10, 0.12)",
  },
  amber_signal: {
    id: "amber_signal",
    label: "Amber Signal",
    dark: "#FFC23C",
    light: "#A36300",
    softDark: "rgba(255, 194, 60, 0.16)",
    softLight: "rgba(163, 99, 0, 0.12)",
  },
};

export const ACCENT_LIST: AccentPaletteMeta[] = Object.values(ACCENT_PALETTES);
