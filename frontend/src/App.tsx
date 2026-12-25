import { useEffect, useRef, type ReactNode } from "react";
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

  useEffect(() => {
    document.title = "FRAGMETRICS";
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
  );
}

export default App;
