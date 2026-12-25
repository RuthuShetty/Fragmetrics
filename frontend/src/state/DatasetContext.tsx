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

interface PartitionedGameState {
  activeMode: "personal" | "demo";
  personal: GameDatasetSlot;
  demo: GameDatasetSlot;
}

const emptySlot = (): GameDatasetSlot => ({
  session: null,
  analytics: null,
  filters: {},
  dateFrom: "",
  dateTo: "",
});

const emptyPartition = (): PartitionedGameState => ({
  activeMode: "personal",
  personal: emptySlot(),
  demo: emptySlot(),
});

interface DatasetContextValue {
  activeGameId: GameId;
  session: DatasetSessionState | null;
  analytics: AnalyticsOverviewResponse | null;
  filters: Record<string, string[]>;
  dateFrom: string;
  dateTo: string;
  isDemoMode: boolean;
  hasPersonalDataset: boolean;
  activeBusy: boolean;
  setActiveBusy: (busy: boolean) => void;
  setSession: (s: DatasetSessionState | null, targetGame?: GameId) => void;
  setAnalytics: (a: AnalyticsOverviewResponse | null, targetGame?: GameId) => void;
  enterDemoMode: (
    s: DatasetSessionState,
    a?: AnalyticsOverviewResponse | null,
    targetGame?: GameId
  ) => void;
  exitDemoMode: (targetGame?: GameId) => void;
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

  const [slots, setSlots] = useState<Record<GameId, PartitionedGameState>>({
    valorant: emptyPartition(),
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

  const partition = slots[gameId] ?? emptyPartition();
  const isDemoMode =
    partition.activeMode === "demo" &&
    Boolean(
      partition.demo.session &&
        (partition.demo.session.is_demo || partition.demo.session.source === "demo_data")
    );
  const activeSlot = isDemoMode ? partition.demo : partition.personal;
  const hasPersonalDataset = Boolean(partition.personal.session);

  const setSession = useCallback((s: DatasetSessionState | null, targetGame?: GameId) => {
    const gid = targetGame ?? activeGameRef.current;
    setSlots((prev) => {
      const cur = prev[gid] ?? emptyPartition();
      if (s && (s.is_demo || s.source === "demo_data")) {
        return {
          ...prev,
          [gid]: {
            ...cur,
            activeMode: "demo",
            demo: {
              ...cur.demo,
              session: s,
              analytics:
                cur.demo.session?.dataset_id === s.dataset_id ? cur.demo.analytics : null,
            },
          },
        };
      }
      if (cur.activeMode === "demo" && s === null) {
        return {
          ...prev,
          [gid]: {
            ...cur,
            activeMode: "personal",
            demo: emptySlot(),
          },
        };
      }
      return {
        ...prev,
        [gid]: {
          activeMode: "personal",
          demo: emptySlot(),
          personal: {
            ...cur.personal,
            session: s,
            analytics: s
              ? cur.personal.session?.dataset_id === s.dataset_id
                ? cur.personal.analytics
                : null
              : null,
          },
        },
      };
    });
  }, []);

  const enterDemoMode = useCallback(
    (
      s: DatasetSessionState,
      a: AnalyticsOverviewResponse | null = null,
      targetGame?: GameId
    ) => {
      const gid = targetGame ?? activeGameRef.current;
      setSlots((prev) => {
        const cur = prev[gid] ?? emptyPartition();
        return {
          ...prev,
          [gid]: {
            ...cur,
            activeMode: "demo",
            demo: {
              session: s,
              analytics: a,
              filters: {},
              dateFrom: "",
              dateTo: "",
            },
          },
        };
      });
    },
    []
  );

  const exitDemoMode = useCallback((targetGame?: GameId) => {
    const gid = targetGame ?? activeGameRef.current;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    seqRef.current += 1;
    setSlots((prev) => {
      const cur = prev[gid] ?? emptyPartition();
      return {
        ...prev,
        [gid]: {
          ...cur,
          activeMode: "personal",
          demo: emptySlot(),
        },
      };
    });
  }, []);

  const setAnalytics = useCallback((a: AnalyticsOverviewResponse | null, targetGame?: GameId) => {
    const gid = targetGame ?? activeGameRef.current;
    if (a && a.game_id !== gid) return;
    setSlots((prev) => {
      const cur = prev[gid] ?? emptyPartition();
      if (!a) {
        const targetKey = cur.activeMode;
        return {
          ...prev,
          [gid]: {
            ...cur,
            [targetKey]: {
              ...cur[targetKey],
              analytics: null,
            },
          },
        };
      }
      if (cur.demo.session?.dataset_id === a.dataset_id) {
        return {
          ...prev,
          [gid]: {
            ...cur,
            demo: { ...cur.demo, analytics: a },
          },
        };
      }
      if (cur.personal.session?.dataset_id === a.dataset_id) {
        return {
          ...prev,
          [gid]: {
            ...cur,
            personal: { ...cur.personal, analytics: a },
          },
        };
      }
      // Stale response after exitDemoMode / dataset switch — ignore safely
      return prev;
    });
  }, []);

  const setFilters = useCallback((f: Record<string, string[]>) => {
    const gid = activeGameRef.current;
    setSlots((prev) => {
      const cur = prev[gid] ?? emptyPartition();
      const key = cur.activeMode;
      return {
        ...prev,
        [gid]: { ...cur, [key]: { ...cur[key], filters: f } },
      };
    });
  }, []);

  const setDateFrom = useCallback((d: string) => {
    const gid = activeGameRef.current;
    setSlots((prev) => {
      const cur = prev[gid] ?? emptyPartition();
      const key = cur.activeMode;
      return {
        ...prev,
        [gid]: { ...cur, [key]: { ...cur[key], dateFrom: d } },
      };
    });
  }, []);

  const setDateTo = useCallback((d: string) => {
    const gid = activeGameRef.current;
    setSlots((prev) => {
      const cur = prev[gid] ?? emptyPartition();
      const key = cur.activeMode;
      return {
        ...prev,
        [gid]: { ...cur, [key]: { ...cur[key], dateTo: d } },
      };
    });
  }, []);

  const resetAll = useCallback((targetGame?: GameId) => {
    const gid = targetGame ?? activeGameRef.current;
    setSlots((prev) => ({
      ...prev,
      [gid]: emptyPartition(),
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
        isDemoMode,
        hasPersonalDataset,
        activeBusy,
        setActiveBusy,
        setSession,
        setAnalytics,
        enterDemoMode,
        exitDemoMode,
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
