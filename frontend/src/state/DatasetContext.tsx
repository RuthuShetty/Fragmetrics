import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTheme } from "../theme/ThemeProvider";
import type { GameId } from "../config/games";
import type { AnalyticsOverviewResponse, DatasetSessionState } from "../types/dataset";

export interface GameDatasetSlot {
  session: DatasetSessionState | null;
  analytics: AnalyticsOverviewResponse | null;
  filters: Record<string, string[]>;
  dateFrom: string;
  dateTo: string;
}

const emptySlot = (): GameDatasetSlot => ({
  session: null,
  analytics: null,
  filters: {},
  dateFrom: "",
  dateTo: "",
});

interface DatasetContextValue {
  activeGameId: GameId;
  session: DatasetSessionState | null;
  analytics: AnalyticsOverviewResponse | null;
  filters: Record<string, string[]>;
  dateFrom: string;
  dateTo: string;
  activeBusy: boolean;
  setActiveBusy: (busy: boolean) => void;
  setSession: (s: DatasetSessionState | null, targetGame?: GameId) => void;
  setAnalytics: (a: AnalyticsOverviewResponse | null, targetGame?: GameId) => void;
  setFilters: (f: Record<string, string[]>) => void;
  setDateFrom: (d: string) => void;
  setDateTo: (d: string) => void;
  resetAll: (targetGame?: GameId) => void;
  createRequestSignal: () => { signal: AbortSignal; gameAtStart: GameId; seq: number };
  isCurrentRequest: (gameAtStart: GameId, seq: number) => boolean;
}

const DatasetContext = createContext<DatasetContextValue | null>(null);

export function DatasetProvider({ children }: { children: ReactNode }) {
  const { gameId } = useTheme();
  const activeGameRef = useRef<GameId>(gameId);
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef<number>(0);

  const [slots, setSlots] = useState<Record<GameId, GameDatasetSlot>>({
    valorant: emptySlot(),
  });
  const [activeBusy, setActiveBusy] = useState(false);

  useEffect(() => {
    if (!activeBusy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [activeBusy]);

  useEffect(() => {
    activeGameRef.current = gameId;
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [gameId]);

  const activeSlot = slots[gameId] ?? emptySlot();

  const setSession = useCallback(
    (s: DatasetSessionState | null, targetGame?: GameId) => {
      const gid = targetGame ?? activeGameRef.current;
      setSlots((prev) => ({
        ...prev,
        [gid]: {
          ...(prev[gid] ?? emptySlot()),
          session: s,
          analytics: s ? prev[gid]?.analytics ?? null : null,
        },
      }));
    },
    []
  );

  const setAnalytics = useCallback(
    (a: AnalyticsOverviewResponse | null, targetGame?: GameId) => {
      const gid = targetGame ?? activeGameRef.current;
      if (a && a.game_id !== gid) return;
      setSlots((prev) => ({
        ...prev,
        [gid]: {
          ...(prev[gid] ?? emptySlot()),
          analytics: a,
        },
      }));
    },
    []
  );

  const setFilters = useCallback((f: Record<string, string[]>) => {
    const gid = activeGameRef.current;
    setSlots((prev) => ({
      ...prev,
      [gid]: { ...(prev[gid] ?? emptySlot()), filters: f },
    }));
  }, []);

  const setDateFrom = useCallback((d: string) => {
    const gid = activeGameRef.current;
    setSlots((prev) => ({
      ...prev,
      [gid]: { ...(prev[gid] ?? emptySlot()), dateFrom: d },
    }));
  }, []);

  const setDateTo = useCallback((d: string) => {
    const gid = activeGameRef.current;
    setSlots((prev) => ({
      ...prev,
      [gid]: { ...(prev[gid] ?? emptySlot()), dateTo: d },
    }));
  }, []);

  const resetAll = useCallback((targetGame?: GameId) => {
    const gid = targetGame ?? activeGameRef.current;
    setSlots((prev) => ({
      ...prev,
      [gid]: emptySlot(),
    }));
  }, []);

  const createRequestSignal = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    seqRef.current += 1;
    return {
      signal: ctrl.signal,
      gameAtStart: activeGameRef.current,
      seq: seqRef.current,
    };
  }, []);

  const isCurrentRequest = useCallback(
    (gameAtStart: GameId, seq: number) =>
      activeGameRef.current === gameAtStart && seqRef.current === seq,
    []
  );

  return (
    <DatasetContext.Provider
      value={{
        activeGameId: gameId,
        session: activeSlot.session,
        analytics: activeSlot.analytics,
        filters: activeSlot.filters,
        dateFrom: activeSlot.dateFrom,
        dateTo: activeSlot.dateTo,
        activeBusy,
        setActiveBusy,
        setSession,
        setAnalytics,
        setFilters,
        setDateFrom,
        setDateTo,
        resetAll,
        createRequestSignal,
        isCurrentRequest,
      }}
    >
      {children}
    </DatasetContext.Provider>
  );
}

export function useDataset(): DatasetContextValue {
  const ctx = useContext(DatasetContext);
  if (!ctx) throw new Error("useDataset must be used within DatasetProvider");
  return ctx;
}
