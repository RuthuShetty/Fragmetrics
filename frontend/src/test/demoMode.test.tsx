import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "../theme/ThemeProvider";
import { AuthProvider } from "../state/AuthContext";
import { DatasetProvider, useDataset } from "../state/DatasetContext";
import PersonalAnalyticsPage from "../pages/PersonalAnalyticsPage";
import * as api from "../services/api";
import type { AnalyticsOverviewResponse, DatasetSessionState } from "../types/dataset";

vi.mock("echarts", () => ({
  init: () => ({
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
  }),
}));

const MOCK_DEMO_SESSION: DatasetSessionState = {
  dataset_id: "demo-ds-01",
  game_id: "valorant",
  source: "demo_data",
  is_demo: true,
  session_id: "sess-demo",
  is_guest: true,
  schema_version: "2.0",
  processing_status: "standardised",
  filename: "fragmetrics_demo_valorant.csv",
  file_size_bytes: 8200,
  sheet_names: [],
  selected_sheet: null,
  row_count: 72,
  column_count: 24,
  duplicate_row_count: 0,
  detected_game: "valorant",
  game_confidence: 0.99,
  confirmed_game: "valorant",
  detected_grain: "player_match",
  grain_confidence: 0.99,
  grain_warnings: [],
  confirmed_grain: "player_match",
  preview_rows: [],
  columns: [],
  mapping_suggestions: [],
  confirmed_mappings: { match_id: "match_id", kills: "kills", deaths: "deaths", agent: "agent", map: "map_name" },
  validation_errors: [],
  validation_warnings: [],
  cleaning_applied: true,
  standardised: true,
  postgres_persisted: false,
  postgres_message: "Demo Mode isolated",
};

const MOCK_DEMO_ANALYTICS: AnalyticsOverviewResponse = {
  dataset_id: "demo-ds-01",
  game_id: "valorant",
  grain: "player_match",
  row_count: 72,
  filtered_row_count: 72,
  available_filters: { map: ["Ascent", "Bind"], agent: ["Clove", "Jett"] },
  date_range: { min: "2026-10-24", max: "2026-12-22" },
  metrics: [],
  sections_available: { matches: true, players: true, weapons: false, maps: true, teams: false, rounds_events: false },
  charts: {
    matches: [
      { match_id: "FM-DEMO-001", match_date: "2026-10-24", map_name: "Ascent", agent: "Clove", match_result: "Win", kills: 21, deaths: 12, assists: 8, kd_ratio: 1.75, acs: 262 },
    ],
    total_match_rows: 72,
  },
  insights: [],
  statistical_tests: [],
  character_analytics: {
    available: true,
    entity_label: "Agent",
    total_selections: 72,
    playtime_supported: true,
    playtime_reason: "Calculated from match_duration",
    top_character: { name: "Clove", raw_name: "Clove", character_id: "clove", role: "Controller", image_url: null, recognised: true, matches: 16, selections: 16, selection_pct: 22.2, hours_played: 9.4, win_rate: 62.5, kd: 1.38, avg_damage: 2810 },
    characters: [],
    unrecognised_characters: [],
  },
  performance_intelligence: {
    available: true,
    personal_summary: {
      total_matches: 72,
      wins: 40,
      losses: 32,
      win_rate: 55.6,
      total_kills: 1310,
      total_deaths: 960,
      total_assists: 510,
      kd_ratio: 1.36,
      kda_ratio: 1.9,
      avg_kills: 18.2,
      avg_damage: 2740,
      avg_acs: 238.4,
      headshot_pct: 26.1,
    },
    trends: {
      labels: ["M1 (10-24)"],
      dates: ["2026-10-24"],
      win_rate_rolling: [100],
      kd: [1.75],
      rolling_3_kd: [1.75],
      rolling_5_kd: [1.75],
      kda: [2.42],
      kills: [21],
      deaths: [12],
      damage: [2850],
      headshot_pct: [27.5],
    },
    agent_intelligence: {
      available: true,
      most_played: "Clove",
      best_performing: "Clove",
      agents: [{ agent: "Clove", role: "Controller", matches: 16, usage_pct: 22.2, wins: 10, win_rate: 62.5, avg_kd: 1.38, avg_kda: 2.0, avg_acs: 245.2, avg_damage: 2810, kd_std: 0.31 }],
    },
    map_intelligence: {
      available: true,
      most_played: "Ascent",
      best_performing: "Ascent",
      maps: [{ map: "Ascent", matches: 12, wins: 8, win_rate: 66.7, avg_kd: 1.44, avg_acs: 249.0, avg_damage: 2860 }],
    },
    consistency: { available: true, sample_size: 72, kd_mean: 1.36, kd_std_dev: 0.32, kd_variance: 0.102 },
    intelligence_insights: [],
  },
  data_quality: { completeness_pct: 100, duplicate_rows: 0, columns: [], mappings: {}, cleaning_summary: null, warnings: [] },
};

function DatasetContextProbe() {
  const { isDemoMode, session, hasPersonalDataset, setSession, enterDemoMode, exitDemoMode } = useDataset();
  return (
    <div>
      <span data-testid="probe-mode">{isDemoMode ? "demo" : "personal"}</span>
      <span data-testid="probe-id">{session?.dataset_id ?? "none"}</span>
      <span data-testid="probe-has-personal">{String(hasPersonalDataset)}</span>
      <button
        type="button"
        onClick={() =>
          setSession({ ...MOCK_DEMO_SESSION, dataset_id: "real-user-ds", source: "user_upload", is_demo: false })
        }
      >
        load-real
      </button>
      <button type="button" onClick={() => enterDemoMode(MOCK_DEMO_SESSION, MOCK_DEMO_ANALYTICS)}>
        enter-demo
      </button>
      <button type="button" onClick={() => exitDemoMode()}>
        exit-demo
      </button>
    </div>
  );
}

describe("Demo Mode Personal Analytics & Data Isolation", () => {
  it("isolates demo state from personal datasets when entering, exiting, and uploading", () => {
    render(
      <ThemeProvider>
        <DatasetProvider>
          <DatasetContextProbe />
        </DatasetProvider>
      </ThemeProvider>
    );

    expect(screen.getByTestId("probe-mode")).toHaveTextContent("personal");
    expect(screen.getByTestId("probe-id")).toHaveTextContent("none");

    // Load a personal dataset first
    fireEvent.click(screen.getByText("load-real"));
    expect(screen.getByTestId("probe-id")).toHaveTextContent("real-user-ds");
    expect(screen.getByTestId("probe-has-personal")).toHaveTextContent("true");

    // Enter Demo Mode -> switches view without losing personal dataset
    fireEvent.click(screen.getByText("enter-demo"));
    expect(screen.getByTestId("probe-mode")).toHaveTextContent("demo");
    expect(screen.getByTestId("probe-id")).toHaveTextContent("demo-ds-01");
    expect(screen.getByTestId("probe-has-personal")).toHaveTextContent("true");

    // Exit Demo Mode -> cleanly restores existing personal dataset
    fireEvent.click(screen.getByText("exit-demo"));
    expect(screen.getByTestId("probe-mode")).toHaveTextContent("personal");
    expect(screen.getByTestId("probe-id")).toHaveTextContent("real-user-ds");

    // Enter Demo Mode again, then upload a real file -> automatically clears Demo Mode cleanly
    fireEvent.click(screen.getByText("enter-demo"));
    expect(screen.getByTestId("probe-mode")).toHaveTextContent("demo");
    fireEvent.click(screen.getByText("load-real"));
    expect(screen.getByTestId("probe-mode")).toHaveTextContent("personal");
    expect(screen.getByTestId("probe-id")).toHaveTextContent("real-user-ds");
  });

  it("renders a single sparkle-free EXPLORE DEMO DATA button next to Browse CSV / XLSX without the bottom prompt, loads analytics, and exits cleanly", async () => {
    const guestSpy = vi.spyOn(api, "startGuestSession").mockResolvedValue({
      session_token: "guest-tok",
      session: { session_id: "sess-demo", mode: "guest", email: null, display_name: "Guest Analyst", email_verified: false },
    });
    vi.spyOn(api, "fetchCanonicalFields").mockResolvedValue({ fields: [] });
    vi.spyOn(api, "fetchMyDatasets").mockResolvedValue({
      owner_email: null,
      is_guest: true,
      datasets: [],
      postgres_datasets: [],
      postgres: { configured: false, connected: false, schema_applied: false, message: "No DB" },
    });
    vi.spyOn(api, "loadDemoDataset").mockResolvedValue(MOCK_DEMO_SESSION);
    vi.spyOn(api, "queryDatasetAnalytics").mockResolvedValue(MOCK_DEMO_ANALYTICS);
    vi.spyOn(api, "deleteDatasetSession").mockResolvedValue({ deleted: true, dataset_id: "demo-ds-01" });

    render(
      <ThemeProvider>
        <AuthProvider>
          <DatasetProvider>
            <MemoryRouter initialEntries={["/app/personal-analytics"]}>
              <PersonalAnalyticsPage />
            </MemoryRouter>
          </DatasetProvider>
        </AuthProvider>
      </ThemeProvider>
    );

    // Must NOT render removed bottom prompt sentence, and must keep ONLY ONE sparkle-free EXPLORE DEMO DATA button next to Browse CSV / XLSX
    expect(screen.queryByText(/Don't have a dataset\? Explore with Demo Data\./i)).not.toBeInTheDocument();
    const demoButtons = screen.getAllByRole("button", { name: /EXPLORE DEMO DATA/i });
    expect(demoButtons).toHaveLength(1);
    const demoBtn = screen.getByTestId("explore-demo-btn");
    expect(demoBtn.querySelector("svg")).toBeNull();
    expect(demoBtn.textContent).not.toMatch(/[✨✧]/);
    fireEvent.click(demoBtn);

    await waitFor(() => {
      expect(guestSpy).toHaveBeenCalled();
      const badge = screen.getByTestId("demo-mode-badge");
      expect(badge).toHaveTextContent("DEMO MODE — SYNTHETIC DATA");
      expect(badge.textContent).not.toMatch(/[✨✧]/);
      expect(badge.querySelector("span svg")).toBeNull();
      expect(screen.getByText("238.4")).toBeInTheDocument();
      expect(screen.getByText(/72 matches \(40W \/ 32L\)/i)).toBeInTheDocument();
      expect(screen.getByTestId("agent-performance-analysis")).toBeInTheDocument();
      expect(screen.getByText(/AGENT PERFORMANCE ANALYSIS/i)).toBeInTheDocument();
      expect(screen.queryByTestId("agent-telemetry-panel")).not.toBeInTheDocument();
      expect(screen.getByText(/AGENT ANALYTICS/i)).toBeInTheDocument();
      expect(screen.getByText(/MAP ANALYTICS/i)).toBeInTheDocument();
      expect(screen.getByText(/MATCH HISTORY/i)).toBeInTheDocument();
    });

    // Verify section DOM order: Filters -> Graphs -> Summary Cards -> Agent Performance Analysis -> Remaining Analytics -> Match History
    const dash = screen.getByTestId("personal-analytics-dashboard");
    const childrenIds = Array.from(dash.children).map((el) => el.getAttribute("data-testid"));
    expect(childrenIds).toEqual([
      "analytics-filters-bar",
      "personal-analytics-graphs",
      "analytics-summary-cards",
      "agent-performance-analysis",
      "remaining-analytics-section",
      "match-history-section",
    ]);

    fireEvent.click(screen.getByTestId("exit-demo-mode-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("demo-mode-badge")).not.toBeInTheDocument();
      expect(screen.queryByText(/Don't have a dataset\? Explore with Demo Data\./i)).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /EXPLORE DEMO DATA/i })).toHaveLength(1);
    });
  });

  it("displays an informative unavailable message inside Agent Performance Analysis when agent column is missing while keeping other metrics working", async () => {
    vi.spyOn(api, "startGuestSession").mockResolvedValue({
      session_token: "guest-tok",
      session: { session_id: "sess-demo", mode: "guest", email: null, display_name: "Guest Analyst", email_verified: false },
    });
    vi.spyOn(api, "fetchCanonicalFields").mockResolvedValue({ fields: [] });
    vi.spyOn(api, "fetchMyDatasets").mockResolvedValue({
      owner_email: null,
      is_guest: true,
      datasets: [],
      postgres_datasets: [],
      postgres: { configured: false, connected: false, schema_applied: false, message: "No DB" },
    });
    vi.spyOn(api, "loadDemoDataset").mockResolvedValue(MOCK_DEMO_SESSION);
    vi.spyOn(api, "queryDatasetAnalytics").mockResolvedValue({
      ...MOCK_DEMO_ANALYTICS,
      character_analytics: {
        available: false,
        entity_label: "Agent",
        playtime_supported: false,
        playtime_reason: "No agent column mapped in this dataset.",
        top_character: null,
        characters: [],
        unrecognised_characters: [],
      },
      performance_intelligence: {
        ...MOCK_DEMO_ANALYTICS.performance_intelligence!,
        agent_intelligence: {
          available: false,
          most_played: null,
          best_performing: null,
          best_agent_detail: null,
          agents: [],
          unrecognised_agents: [],
          excluded_agent_records: 0,
        },
      },
    });

    render(
      <ThemeProvider>
        <AuthProvider>
          <DatasetProvider>
            <MemoryRouter initialEntries={["/app/personal-analytics"]}>
              <PersonalAnalyticsPage />
            </MemoryRouter>
          </DatasetProvider>
        </AuthProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByTestId("explore-demo-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("agent-analysis-unavailable")).toHaveTextContent(
        /Agent-level analysis unavailable\. Map an agent column in your dataset to unlock agent performance insights\./i
      );
      expect(screen.getByText("238.4")).toBeInTheDocument();
      expect(screen.getByText(/72 matches \(40W \/ 32L\)/i)).toBeInTheDocument();
    });
  });
});
