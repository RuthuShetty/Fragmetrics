import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  ACCENT_PALETTES,
  GAME_METAS,
  SUPPORTED_GAME_IDS,
  type AccentId,
  type GameId,
  type GameVisualMeta,
  type ResolvedThemeMode,
  type ThemeMode,
} from "./tokens";

interface ThemeContextValue {
  gameId: GameId;
  gameMeta: GameVisualMeta;
  setGameId: (id: GameId) => void;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  accentId: AccentId;
  setAccentId: (id: AccentId) => void;
  reducedMotion: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEYS = {
  game: "fragmetrics_game_id",
  theme: "fragmetrics_theme_mode",
  accent: "fragmetrics_accent_id",
};

function readStored<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  try {
    const val = localStorage.getItem(key) as T | null;
    if (val && valid.includes(val)) return val;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [gameId, setGameIdState] = useState<GameId>(() =>
    readStored(STORAGE_KEYS.game, SUPPORTED_GAME_IDS, "valorant")
  );
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() =>
    readStored(STORAGE_KEYS.theme, ["dark", "light", "system"] as const, "dark")
  );
  const [accentId, setAccentIdState] = useState<AccentId>(() =>
    readStored(
      STORAGE_KEYS.accent,
      [
        "electric_blue",
        "neon_teal",
        "violet_circuit",
        "crimson_pulse",
        "toxic_green",
        "amber_signal",
      ] as const,
      "crimson_pulse"
    )
  );

  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : true
  );

  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mqTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const mqMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const onTheme = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    const onMotion = (e: MediaQueryListEvent) => setReducedMotion(e.matches);

    mqTheme.addEventListener?.("change", onTheme);
    mqMotion.addEventListener?.("change", onMotion);
    return () => {
      mqTheme.removeEventListener?.("change", onTheme);
      mqMotion.removeEventListener?.("change", onMotion);
    };
  }, []);

  const resolvedTheme: ResolvedThemeMode =
    themeMode === "system" ? (systemDark ? "dark" : "light") : themeMode;

  const setGameId = (id: GameId) => {
    setGameIdState(id);
    try {
      localStorage.setItem(STORAGE_KEYS.game, id);
    } catch {
      // ignore
    }
  };

  const setThemeMode = (mode: ThemeMode) => {
    setThemeModeState(mode);
    try {
      localStorage.setItem(STORAGE_KEYS.theme, mode);
    } catch {
      // ignore
    }
  };

  const setAccentId = (id: AccentId) => {
    setAccentIdState(id);
    try {
      localStorage.setItem(STORAGE_KEYS.accent, id);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const root = document.documentElement;
    const game = GAME_METAS[gameId];
    const accent = ACCENT_PALETTES[accentId];

    root.setAttribute("data-theme", resolvedTheme);
    root.setAttribute("data-game", gameId);
    root.setAttribute("data-accent", accentId);

    const gamePrimary = resolvedTheme === "dark" ? game.accent : game.accentLight;
    const gameHover = resolvedTheme === "dark" ? game.hover : game.hoverLight;
    const userAccent = resolvedTheme === "dark" ? accent.dark : accent.light;
    const userSoft = resolvedTheme === "dark" ? accent.softDark : accent.softLight;

    root.style.setProperty("--game-primary", gamePrimary);
    root.style.setProperty("--game-accent", gamePrimary);
    root.style.setProperty("--game-accent-soft", `${gamePrimary}22`);
    root.style.setProperty("--game-secondary", game.secondary);
    root.style.setProperty("--game-hover", gameHover);
    root.style.setProperty("--game-hover-soft", `${gameHover}1F`);
    root.style.setProperty("--game-highlight", game.highlight);
    root.style.setProperty("--game-ambient", game.ambient);
    root.style.setProperty("--user-accent", userAccent);
    root.style.setProperty("--user-accent-soft", userSoft);
    root.style.setProperty("--user-accent-glow", `0 0 14px ${userAccent}66`);
  }, [gameId, resolvedTheme, accentId]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      gameId,
      gameMeta: GAME_METAS[gameId],
      setGameId,
      themeMode,
      resolvedTheme,
      setThemeMode,
      accentId,
      setAccentId,
      reducedMotion,
    }),
    [gameId, themeMode, resolvedTheme, accentId, reducedMotion]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
