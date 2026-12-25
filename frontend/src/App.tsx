import { Component, useEffect, useLayoutEffect, useRef, type ErrorInfo, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./state/AuthContext";
import { DatasetProvider } from "./state/DatasetContext";
import { AppShell } from "./app/AppShell";
import { FragmetricsLogo } from "./components/GameEmblem";
import LandingPage from "./pages/LandingPage";
import LoginPage from "./pages/LoginPage";
import PersonalAnalyticsPage from "./pages/PersonalAnalyticsPage";
import DataEngineeringPipelinePage from "./pages/DataEngineeringPipelinePage";
import PerformanceIntelligencePage from "./pages/PerformanceIntelligencePage";
import VctRegionExplorerPage from "./pages/VctRegionExplorerPage";
import MappingPage from "./pages/MappingPage";
import ChampionshipHistoryPage from "./pages/ChampionshipHistoryPage";
import SettingsPage from "./pages/SettingsPage";

const ROUTE_TITLES: Array<{ prefix: string; title: string }> = [
  { prefix: "/login", title: "Sign In · FRAGMETRICS" },
  { prefix: "/app/personal-analytics", title: "Personal Analytics · FRAGMETRICS" },
  { prefix: "/app/pipeline", title: "Data Engineering Pipeline · FRAGMETRICS" },
  { prefix: "/app/intelligence", title: "Performance Intelligence · FRAGMETRICS" },
  { prefix: "/app/regions", title: "VCT Regions · FRAGMETRICS" },
  { prefix: "/app/championships", title: "Championship History · FRAGMETRICS" },
  { prefix: "/app/settings", title: "Settings · FRAGMETRICS" },
  { prefix: "/app/mapping", title: "Column Mapping · FRAGMETRICS" },
];

export function resolveRouteTitle(pathname: string): string {
  const matched = ROUTE_TITLES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  if (matched) return matched.title;
  if (pathname === "/") return "Home · FRAGMETRICS";
  return "FRAGMETRICS";
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "An unexpected interface error occurred.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("FRAGMETRICS UI error boundary caught error:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="app-error-boundary"
          style={{
            minHeight: "100vh",
            display: "grid",
            placeItems: "center",
            padding: "24px",
            background: "var(--bg-canvas, #0a0b0e)",
            color: "var(--text-primary, #f3f6fa)",
          }}
        >
          <div
            className="fm-panel"
            style={{
              maxWidth: "480px",
              width: "100%",
              padding: "24px",
              display: "grid",
              gap: "12px",
              borderColor: "var(--status-bad, #e54856)",
            }}
          >
            <div className="mono" style={{ fontSize: "11px", color: "var(--status-bad, #e54856)" }}>
              INTERFACE RECOVERY // FRAGMETRICS
            </div>
            <h1 className="display-font" style={{ margin: 0, fontSize: "20px" }}>
              Something went wrong displaying this view.
            </h1>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary, #a0a8b3)", lineHeight: 1.5 }}>
              {this.state.message}
            </p>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "4px" }}>
              <button
                type="button"
                className="fm-btn fm-btn-primary"
                onClick={() => window.location.reload()}
              >
                Reload Page
              </button>
              <a
                href="/"
                className="fm-btn"
                onClick={() => this.setState({ hasError: false, message: "" })}
              >
                Return Home
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if (typeof window !== "undefined") {
  if ("scrollRestoration" in window.history) {
    window.history.scrollRestoration = "manual";
  }
  if (!window.location.hash && !navigator.userAgent?.includes("jsdom")) {
    window.scrollTo(0, 0);
  }
}

function ScrollToTopManager() {
  const location = useLocation();
  const prevPathRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    document.title = resolveRouteTitle(location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }

    const scrollTopNow = () => {
      if (!navigator.userAgent?.includes("jsdom")) {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      }
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };

    if (prevPathRef.current === null) {
      prevPathRef.current = location.pathname;
      if (!location.hash) {
        scrollTopNow();
        const raf = window.requestAnimationFrame(scrollTopNow);
        const timer = window.setTimeout(scrollTopNow, 50);
        return () => {
          window.cancelAnimationFrame(raf);
          window.clearTimeout(timer);
        };
      }
      return;
    }

    if (prevPathRef.current !== location.pathname) {
      prevPathRef.current = location.pathname;
      if (!location.hash) {
        scrollTopNow();
      }
    }
  }, [location.pathname, location.hash]);

  return null;
}

function ProtectedAppRoute({ children }: { children: ReactNode }) {
  const { session, initializing } = useAuth();
  const location = useLocation();

  if (initializing) {
    return (
      <div
        data-testid="auth-restoring-screen"
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "var(--bg-canvas)",
          color: "var(--text-secondary)",
          fontFamily: "var(--font-mono)",
          fontSize: "12px",
        }}
      >
        <div style={{ display: "grid", justifyItems: "center", gap: "10px" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: "10px", color: "var(--text-primary)" }}>
            <FragmetricsLogo size={42} />
            <span className="display-font" style={{ fontSize: "16px", fontWeight: 700, letterSpacing: "0.08em" }}>
              FRAGMETRICS
            </span>
          </div>
          <span>RESTORING SESSION...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    const intended = `${location.pathname}${location.search}`;
    const nextParam =
      intended && intended.startsWith("/app")
        ? `?next=${encodeURIComponent(intended)}`
        : "";
    return (
      <Navigate
        to={`/login${nextParam}`}
        state={{ from: intended }}
        replace
      />
    );
  }

  return <>{children}</>;
}

export function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <DatasetProvider>
          <BrowserRouter>
            <ScrollToTopManager />
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/app"
                element={
                  <ProtectedAppRoute>
                    <AppShell />
                  </ProtectedAppRoute>
                }
              >
                <Route index element={<Navigate to="/app/personal-analytics" replace />} />
                <Route path="personal-analytics" element={<PersonalAnalyticsPage />} />
                <Route path="pipeline" element={<DataEngineeringPipelinePage />} />
                <Route path="intelligence" element={<PerformanceIntelligencePage />} />
                <Route path="regions" element={<VctRegionExplorerPage />} />
                <Route path="championships" element={<ChampionshipHistoryPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="mapping" element={<MappingPage />} />
                <Route path="overview" element={<Navigate to="/app/personal-analytics" replace />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </DatasetProvider>
      </AuthProvider>
    </AppErrorBoundary>
  );
}

export default App;
