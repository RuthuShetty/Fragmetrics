import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  LogIn,
  Menu,
  PanelRightClose,
  PanelRightOpen,
  Settings,
  SunMoon,
  X,
} from "lucide-react";
import { useTheme } from "../theme/ThemeProvider";
import { useDataset } from "../state/DatasetContext";
import { useAuth } from "../state/AuthContext";
import { FragmetricsLogo, GameLogo } from "../components/GameEmblem";
import "./AppShell.css";

const PRIMARY_NAV = [
  { to: "/app/personal-analytics", label: "Personal Analytics" },
  { to: "/app/pipeline", label: "Data Engineering Pipeline" },
  { to: "/app/intelligence", label: "Performance Intelligence" },
  { to: "/app/regions", label: "VCT Regions" },
  { to: "/app/championships", label: "Championship History" },
  { to: "/app/settings", label: "Settings" },
];

export function AppShell() {
  const { gameId, gameMeta, themeMode, setThemeMode } = useTheme();
  const { analytics } = useDataset();
  const { session: authSession, initializing: authInitializing } = useAuth();
  const location = useLocation();

  const [railOpen, setRailOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [railQuery, setRailQuery] = useState("");
  const [railAnswer, setRailAnswer] = useState<string | null>(null);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  const hideRailRoutes =
    location.pathname.startsWith("/app/settings") ||
    location.pathname.startsWith("/app/regions") ||
    location.pathname.startsWith("/app/championships") ||
    location.pathname.startsWith("/app/pipeline");

  const contextHeaderLabel = useMemo(() => {
    const p = location.pathname;
    if (p === "/") return "VALORANT // HOME";
    if (p.startsWith("/app/personal-analytics")) return "VALORANT // PERSONAL ANALYTICS";
    if (p.startsWith("/app/pipeline")) return "VALORANT // DATA PIPELINE";
    if (p.startsWith("/app/intelligence")) return "VALORANT // PERFORMANCE INTELLIGENCE";
    if (p.startsWith("/app/regions")) return "VALORANT // VCT REGIONS";
    if (p.startsWith("/app/championships")) return "VALORANT // CHAMPIONSHIP HISTORY";
    if (p.startsWith("/app/settings")) return "VALORANT // SETTINGS";
    if (p.startsWith("/app/mapping")) return "VALORANT // SCHEMA MAPPING";
    if (p.startsWith("/login")) return "VALORANT // ACCOUNT";
    return "VALORANT // ANALYTICS";
  }, [location.pathname]);

  const showRail = railOpen && !hideRailRoutes;

  const cycleTheme = () => {
    const next = themeMode === "dark" ? "light" : themeMode === "light" ? "system" : "dark";
    setThemeMode(next);
  };

  const handleRailAsk = (e: FormEvent) => {
    e.preventDefault();
    const q = railQuery.trim().toLowerCase();
    if (!q) return;

    if (!analytics) {
      setRailAnswer(
        "Upload a VALORANT CSV or XLSX dataset in Personal Analytics or run the Data Engineering Pipeline to unlock live queryable insights."
      );
      return;
    }

    const matchingMetrics = analytics.metrics.filter(
      (m) =>
        m.state === "available" &&
        (m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q))
    );
    const matchingInsight = analytics.insights.find(
      (ins) =>
        ins.title.toLowerCase().includes(q) || ins.observation.toLowerCase().includes(q)
    );

    if (matchingInsight) {
      setRailAnswer(
        `${matchingInsight.title}: ${matchingInsight.observation} (n=${matchingInsight.sample_size}). Caveat: ${matchingInsight.caveat}`
      );
    } else if (matchingMetrics.length > 0) {
      const summary = matchingMetrics
        .slice(0, 3)
        .map((m) => `${m.name}: ${m.formatted}`)
        .join(" | ");
      setRailAnswer(`Calculated VALORANT summary (${analytics.filtered_row_count} rows): ${summary}`);
    } else {
      const avail = analytics.metrics
        .filter((m) => m.state === "available")
        .map((m) => m.name)
        .join(", ");
      setRailAnswer(
        `No exact match for "${railQuery.trim()}" in active records. Available metrics: ${avail || "none"}.`
      );
    }
  };

  return (
    <div className="shell-root">
      <header className="shell-topbar">
        {/* Dynamic VALORANT page-context header label */}
        <div
          className="shell-game-picker"
          aria-label={contextHeaderLabel}
          title={contextHeaderLabel}
          style={{
            padding: "4px 7px",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-sm)",
            gap: "5px",
            minWidth: 0,
            maxWidth: "225px",
          }}
        >
          <GameLogo gameId={gameId} size={16} />
          <span
            className="mono"
            data-testid="header-context-label"
            style={{
              fontSize: "9.5px",
              fontWeight: 700,
              letterSpacing: "0.015em",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {contextHeaderLabel}
          </span>
        </div>

        <nav className="shell-nav-tabs" aria-label="Primary application navigation">
          {PRIMARY_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `shell-nav-tab ${isActive ? "is-active" : ""}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="shell-topbar-right">
          <Link
            to="/login"
            className="fm-btn"
            style={{ padding: "4px 7px", fontSize: "10px", maxWidth: "120px" }}
            title="Account & Guest Mode"
          >
            <LogIn size={12} />
            <span
              className="mono"
              style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {authInitializing
                ? "RESTORING..."
                : authSession?.mode === "authenticated"
                  ? authSession.display_name
                  : "GUEST / LOG IN"}
            </span>
          </Link>

          <button
            type="button"
            className="fm-btn"
            style={{ padding: "5px 7px", fontSize: "11px" }}
            onClick={cycleTheme}
            title={`Theme mode: ${themeMode} (click to cycle)`}
            aria-label={`Switch theme mode, current ${themeMode}`}
          >
            <SunMoon size={13} />
          </button>

          <button
            type="button"
            className="fm-btn shell-mobile-menu-btn"
            style={{ padding: "5px 8px", fontSize: "11px" }}
            onClick={() => setMobileNavOpen((o) => !o)}
            aria-expanded={mobileNavOpen}
            aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
          >
            {mobileNavOpen ? <X size={14} /> : <Menu size={14} />}
          </button>

          {!hideRailRoutes && (
            <button
              type="button"
              className="fm-btn"
              style={{ padding: "5px 8px" }}
              onClick={() => setRailOpen((v) => !v)}
              title="Toggle contextual insights panel"
              aria-label="Toggle contextual insights panel"
            >
              {railOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            </button>
          )}

          <Link
            to="/"
            className="shell-brand-link"
            title="Ruthu's cat Kuro!!"
            data-tooltip="Ruthu's cat Kuro!!"
            aria-label="FRAGMETRICS — Ruthu's cat Kuro!!"
          >
            <FragmetricsLogo size={30} />
            <span>FRAGMETRICS</span>
          </Link>
        </div>
      </header>

      {mobileNavOpen && (
        <nav className="shell-mobile-drawer" aria-label="Mobile navigation">
          {PRIMARY_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) => `shell-nav-tab ${isActive ? "is-active" : ""}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      )}

      <div className={`shell-workspace ${showRail ? "" : "no-rail"}`}>
        <main className="shell-main">
          <Outlet />
        </main>

        {showRail && (
          <aside className="shell-rail" aria-label="Contextual Insights Panel">
            <div className="shell-rail-header">
              <div>
                <div className="display-font" style={{ fontSize: "14px", fontWeight: 600 }}>
                  Contextual Insights
                </div>
                <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>
                  {gameMeta.name} // ANALYTICS CONTEXT
                </div>
              </div>
              <Link to="/app/settings" title="Theme & Environment Settings" aria-label="Theme & Environment Settings">
                <Settings size={14} color="var(--text-muted)" />
              </Link>
            </div>

            <div className="shell-rail-body">
              {railAnswer && (
                <div
                  className="fm-panel-elevated"
                  style={{
                    padding: "10px 12px",
                    borderColor: "var(--game-accent)",
                    fontSize: "12.5px",
                    lineHeight: 1.5,
                  }}
                >
                  <div className="mono" style={{ fontSize: "10px", color: "var(--game-accent)", marginBottom: "4px" }}>
                    QUERY RESULT
                  </div>
                  {railAnswer}
                </div>
              )}

              {analytics ? (
                <div className="fm-panel-elevated" style={{ padding: "12px" }}>
                  <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)", marginBottom: "6px" }}>
                    ACTIVE DATASET SUMMARY
                  </div>
                  <div style={{ fontSize: "12.5px", display: "grid", gap: "4px" }}>
                    <div>
                      <span style={{ color: "var(--text-muted)" }}>Filtered Rows:</span>{" "}
                      <span className="mono">{analytics.filtered_row_count}</span> /{" "}
                      <span className="mono">{analytics.row_count}</span>
                    </div>
                    <div>
                      <span style={{ color: "var(--text-muted)" }}>Completeness:</span>{" "}
                      <span className="mono">{analytics.data_quality.completeness_pct}%</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="fm-panel-elevated" style={{ padding: "14px" }}>
                  <div className="mono" style={{ fontSize: "10px", color: "var(--game-primary)", marginBottom: "6px" }}>
                    ACTIVE PROFILE // VALORANT
                  </div>
                  <p style={{ margin: 0, fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.55 }}>
                    {gameMeta.tagline}
                  </p>
                  <p style={{ margin: "10px 0 0", fontSize: "12px", color: "var(--text-muted)", lineHeight: 1.5 }}>
                    Upload personal CSV or XLSX datasets in Personal Analytics, run the 9-stage ETL
                    Pipeline, and inspect statistical insights in Performance Intelligence.
                  </p>
                </div>
              )}
            </div>

            <form className="shell-rail-footer" onSubmit={handleRailAsk}>
              <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "6px" }}>
                QUERY DATASET METRICS
              </label>
              <div style={{ display: "flex", gap: "6px" }}>
                <input
                  type="text"
                  className="fm-input"
                  placeholder="Query win rate, K/D, map..."
                  value={railQuery}
                  onChange={(e) => setRailQuery(e.target.value)}
                />
                <button type="submit" className="fm-btn fm-btn-primary" style={{ padding: "6px 10px" }}>
                  Go
                </button>
              </div>
            </form>
          </aside>
        )}
      </div>
    </div>
  );
}
