import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "../theme/ThemeProvider";
import { AuthProvider } from "../state/AuthContext";
import { DatasetProvider } from "../state/DatasetContext";
import SettingsPage from "../pages/SettingsPage";
import * as api from "../services/api";

function installMemoryStorage(): void {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
  Object.defineProperty(window, "localStorage", { value: mockStorage, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: mockStorage, configurable: true });
}

describe("SettingsPage account vs guest local preference isolation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    installMemoryStorage();
  });

  it("never writes account preferences into guest storage when authenticated", async () => {
    localStorage.setItem(
      "fragmetrics_guest_preferences_v1",
      JSON.stringify({ default_dashboard: "/app/regions" })
    );

    vi.spyOn(api, "fetchAuthStatus").mockResolvedValue({
      smtp_configured: true,
      app_env: "production",
      dev_verification_available: false,
      email_delivery_notice: "SMTP ok",
      session: {
        session_id: "s-1",
        mode: "authenticated",
        email: "pro@fragmetrics.gg",
        display_name: "pro",
        email_verified: true,
        two_factor_enabled: false,
      },
    });
    vi.spyOn(api, "fetchHealth").mockResolvedValue({
      status: "ok",
      service: "FRAGMETRICS",
      version: "2.1.0",
      providers_configured: { email_smtp: true },
    });
    vi.spyOn(api, "fetchUserPreferences").mockResolvedValue({
      scope: "account",
      persisted: true,
      storage: "postgresql",
      preferences: {
        default_dashboard: "/app/personal-analytics",
        default_date_range: "all",
        visible_metric_cards: {
          average_kd: true,
          best_agent: true,
          best_map: true,
          matches_win_rate: true,
          overall_kda: true,
          avg_kills_damage_hs: true,
        },
        default_export_format: "csv",
        notifications: {
          email_notifications: false,
          dataset_processing_alerts: false,
          weekly_performance_summaries: false,
          account_security_alerts: true,
        },
      },
    });
    vi.spyOn(api, "fetchMyDatasets").mockResolvedValue({
      owner_email: "pro@fragmetrics.gg",
      is_guest: false,
      datasets: [],
      postgres_datasets: [],
      postgres: { configured: false, connected: false, schema_applied: false, message: "No DB" },
    });
    vi.spyOn(api, "fetchActiveSessions").mockResolvedValue({ sessions: [] });
    vi.spyOn(api, "saveUserPreferences").mockImplementation(async (prefs) => ({
      scope: "account",
      persisted: true,
      storage: "postgresql",
      preferences: prefs,
    }));

    render(
      <ThemeProvider>
        <AuthProvider>
          <DatasetProvider>
            <MemoryRouter initialEntries={["/app/settings"]}>
              <SettingsPage />
            </MemoryRouter>
          </DatasetProvider>
        </AuthProvider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/pro@fragmetrics\.gg/i)).toBeInTheDocument();
    });

    const dashSelect = document.getElementById("default-dash-select") as HTMLSelectElement;
    fireEvent.change(dashSelect, { target: { value: "/app/intelligence" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Dashboard Preferences/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/Synced to your account/i);
    });

    // Guest preference key MUST remain untouched with its original "/app/regions" value!
    const guestRaw = localStorage.getItem("fragmetrics_guest_preferences_v1");
    expect(guestRaw).toBeTruthy();
    expect(JSON.parse(guestRaw!).default_dashboard).toBe("/app/regions");

    // Account preference key stores the authenticated user's preference separately
    const acctRaw = localStorage.getItem("fragmetrics_account_preferences_v1:pro@fragmetrics.gg");
    expect(acctRaw).toBeTruthy();
    expect(JSON.parse(acctRaw!).default_dashboard).toBe("/app/intelligence");
  });
});
