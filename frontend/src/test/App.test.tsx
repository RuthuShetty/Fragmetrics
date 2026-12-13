import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "../theme/ThemeProvider";
import { AuthProvider } from "../state/AuthContext";
import { DatasetProvider } from "../state/DatasetContext";
import { AppShell } from "../app/AppShell";
import App from "../App";

vi.mock("echarts", () => ({
  init: () => ({
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
  }),
}));

describe("FRAGMETRICS VALORANT Analytics Platform", () => {
  it("renders official headline, VALORANT // HOME label without platform info block, transparent Kuro, and zero removed copy", () => {
    render(
      <ThemeProvider>
        <App />
      </ThemeProvider>
    );

    expect(screen.getAllByText(/EVERY FRAG COUNTS\./i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/EVERY STAT MATTERS\./i).length).toBeGreaterThan(0);
    expect(screen.getByText("VALORANT // HOME")).toBeInTheDocument();
    expect(screen.getByText("EXPLORE ANALYTICS")).toBeInTheDocument();
    expect(screen.getByText("DISCOVER THE PLATFORM")).toBeInTheDocument();
    expect(screen.queryByText(/LAUNCH PERSONAL ANALYTICS/i)).not.toBeInTheDocument();

    // Header must keep section links and remove both Log In / Guest and Launch Personal Analytics buttons
    const header = document.querySelector("header.landing-nav") as HTMLElement;
    expect(header).toBeTruthy();
    expect(header.textContent).toContain("Analytics");
    expect(header.textContent).toContain("Platform");
    expect(header.textContent).toContain("ETL Pipeline");
    expect(header.textContent).toContain("VCT Esports");
    expect(header.textContent).not.toMatch(/Log In \/ Guest/i);
    expect(header.textContent).not.toMatch(/Launch Personal Analytics/i);

    // Hero CTA row must contain ONLY EXPLORE ANALYTICS (red link to /login) and DISCOVER THE PLATFORM (scroll button)
    const ctaRow = document.querySelector(".landing-cta-row") as HTMLElement;
    expect(ctaRow).toBeTruthy();
    const ctaControls = ctaRow.querySelectorAll("a, button");
    expect(ctaControls.length).toBe(2);
    const exploreLink = screen.getByRole("link", { name: /EXPLORE ANALYTICS/i });
    const discoverBtn = screen.getByRole("button", { name: /DISCOVER THE PLATFORM/i });
    expect(exploreLink.getAttribute("href")).toBe("/login?next=%2Fapp%2Fpersonal-analytics");
    expect(discoverBtn).toBeInTheDocument();

    expect(screen.getAllByAltText("FRAGMETRICS Kuro logo").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/DEDICATED PLATFORM/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/STRICT VALORANT ROLES/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/VCT INTERNATIONAL LEAGUES/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/League of Legends/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Overwatch/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Compare Players/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Explore Players/i)).not.toBeInTheDocument();
  });

  it("renders dynamic page-context header label and exact 6 nav links without search bar", () => {
    render(
      <ThemeProvider>
        <AuthProvider>
          <DatasetProvider>
            <MemoryRouter initialEntries={["/app/regions"]}>
              <Routes>
                <Route path="/app" element={<AppShell />}>
                  <Route path="regions" element={<div>Regions Loaded</div>} />
                </Route>
              </Routes>
            </MemoryRouter>
          </DatasetProvider>
        </AuthProvider>
      </ThemeProvider>
    );

    expect(screen.getByTestId("header-context-label")).toHaveTextContent("VALORANT // VCT REGIONS");
    const nav = screen.getByRole("navigation", { name: "Primary application navigation" });
    const links = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent?.trim());
    expect(links).toEqual([
      "Personal Analytics",
      "Data Engineering Pipeline",
      "Performance Intelligence",
      "VCT Regions",
      "Championship History",
      "Settings",
    ]);

    expect(screen.getByTitle("Ruthu's cat Kuro!!")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Search/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Compare Players/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Explore Players/i)).not.toBeInTheDocument();
  });

  it("blocks direct access to protected /app routes when unauthenticated and preserves intended destination", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          smtp_configured: true,
          app_env: "production",
          dev_verification_available: false,
          session_expired: false,
          email_delivery_notice: "SMTP configured.",
          session: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    window.history.pushState({}, "", "/app/pipeline");
    render(
      <ThemeProvider>
        <App />
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(window.location.pathname).toBe("/login");
      expect(window.location.search).toBe("?next=%2Fapp%2Fpipeline");
      expect(screen.getByText(/Sign In, Create Account or Continue as Guest/i)).toBeInTheDocument();
    });
    window.history.pushState({}, "", "/");
  });
});
