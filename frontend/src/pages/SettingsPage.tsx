import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  HelpCircle,
  LogIn,
  LogOut,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useTheme } from "../theme/ThemeProvider";
import { useAuth } from "../state/AuthContext";
import { useDataset } from "../state/DatasetContext";
import { PasswordInput } from "../components/PasswordInput";
import { PRODUCTION_API_URL } from "../config/apiConfig";
import type { ThemeMode } from "../theme/tokens";
import {
  API_BASE_URL,
  ApiError,
  deleteDatasetSession,
  disableTwoFactor,
  enableTwoFactor,
  fetchActiveSessions,
  fetchHealth,
  fetchMyDatasets,
  fetchUserPreferences,
  regenerateRecoveryCodes,
  regenerateTwoFactorSetup,
  revokeOtherSessions,
  revokeSessionById,
  saveUserPreferences,
  setupTwoFactor,
  submitSupportReport,
  type ActiveSessionRecord,
  type HealthStatus,
  type OwnedDatasetSummary,
  type TwoFactorSetupResponse,
  type UserPreferencesPayload,
} from "../services/api";
import { GameLogo } from "../components/GameEmblem";
import { ScrollSection } from "../components/ScrollReveal";

const GUEST_PREFS_STORAGE_KEY = "fragmetrics_guest_preferences_v1";
const ACCOUNT_PREFS_STORAGE_PREFIX = "fragmetrics_account_preferences_v1:";

function getPrefsStorageKey(isAuth: boolean, email?: string | null): string | null {
  if (!isAuth) return GUEST_PREFS_STORAGE_KEY;
  const cleaned = email?.trim().toLowerCase();
  return cleaned ? `${ACCOUNT_PREFS_STORAGE_PREFIX}${cleaned}` : null;
}

function mergePreferences(raw: Partial<UserPreferencesPayload>): UserPreferencesPayload {
  return {
    ...DEFAULT_PREFS,
    ...raw,
    visible_metric_cards: {
      ...DEFAULT_PREFS.visible_metric_cards,
      ...(raw.visible_metric_cards ?? {}),
    },
    notifications: {
      ...DEFAULT_PREFS.notifications,
      ...(raw.notifications ?? {}),
    },
  };
}

function readLocalPreferences(isAuth: boolean, email?: string | null): UserPreferencesPayload | null {
  try {
    const key = getPrefsStorageKey(isAuth, email);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return mergePreferences(JSON.parse(raw) as Partial<UserPreferencesPayload>);
  } catch {
    return null;
  }
}

function writeLocalPreferences(
  nextPrefs: UserPreferencesPayload,
  isAuth: boolean,
  email?: string | null
): void {
  try {
    const key = getPrefsStorageKey(isAuth, email);
    if (!key) return;
    localStorage.setItem(key, JSON.stringify(nextPrefs));
  } catch {
    // ignore storage errors
  }
}

const DEFAULT_PREFS: UserPreferencesPayload = {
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
};

const DASHBOARD_OPTIONS = [
  { value: "/app/personal-analytics", label: "Personal Analytics" },
  { value: "/app/pipeline", label: "Data Engineering Pipeline" },
  { value: "/app/intelligence", label: "Performance Intelligence" },
  { value: "/app/regions", label: "VCT Regions" },
  { value: "/app/championships", label: "Championship History" },
];

const DATE_RANGE_OPTIONS: Array<{ value: UserPreferencesPayload["default_date_range"]; label: string }> = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "all", label: "All Time" },
];

const METRIC_CARD_LABELS: Array<{ key: keyof UserPreferencesPayload["visible_metric_cards"]; label: string }> = [
  { key: "average_kd", label: "Average K/D (Kills / Deaths)" },
  { key: "best_agent", label: "Best Agent Summary Card" },
  { key: "best_map", label: "Best Map Summary Card" },
  { key: "matches_win_rate", label: "Matches & Win Rate Card" },
  { key: "overall_kda", label: "Overall KDA Ratio Card" },
  { key: "avg_kills_damage_hs", label: "Avg Kills / Damage / HS% Card" },
];

function CollapsibleSettingsCard({
  id,
  tag,
  title,
  icon,
  defaultOpen = true,
  children,
}: {
  id: string;
  tag: string;
  title: string;
  icon: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <ScrollSection>
      <section className="fm-panel" style={{ overflow: "hidden" }} aria-labelledby={`${id}-heading`}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          style={{
            width: "100%",
            padding: "14px 18px",
            background: "transparent",
            border: "none",
            borderBottom: open ? "1px solid var(--border-subtle)" : "none",
            color: "var(--text-primary)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "var(--game-primary)", display: "inline-flex" }}>{icon}</span>
            <div>
              <div className="mono" style={{ fontSize: "10px", color: "var(--game-primary)" }}>
                {tag}
              </div>
              <h2 id={`${id}-heading`} className="display-font" style={{ margin: 0, fontSize: "16px" }}>
                {title}
              </h2>
            </div>
          </div>
          {open ? <ChevronDown size={16} color="var(--text-muted)" /> : <ChevronRight size={16} color="var(--text-muted)" />}
        </button>

        {open && <div style={{ padding: "18px", display: "grid", gap: "14px" }}>{children}</div>}
      </section>
    </ScrollSection>
  );
}

export default function SettingsPage() {
  const { themeMode, resolvedTheme, setThemeMode } = useTheme();
  const { session, statusMeta, initializing, refreshStatus, logout } = useAuth();
  const { session: activeDataset, resetAll } = useDataset();
  const navigate = useNavigate();

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthChecking, setHealthChecking] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAuth = session?.mode === "authenticated";
  const authStorage = health?.auth_storage ?? statusMeta?.auth_storage ?? null;

  // 5.1 Account & Security states
  const [twoFaSetup, setTwoFaSetup] = useState<TwoFactorSetupResponse | null>(null);
  const [twoFaCode, setTwoFaCode] = useState("");
  const [twoFaVerificationFailed, setTwoFaVerificationFailed] = useState(false);
  const [issuedRecoveryCodes, setIssuedRecoveryCodes] = useState<string[] | null>(null);
  const [showRegenSetup, setShowRegenSetup] = useState(false);
  const [regenSetupPwd, setRegenSetupPwd] = useState("");
  const [showRegenRecovery, setShowRegenRecovery] = useState(false);
  const [regenRecoveryPwd, setRegenRecoveryPwd] = useState("");
  const [disablePwd, setDisablePwd] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [confirmDisable2fa, setConfirmDisable2fa] = useState(false);
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  const [activeSessions, setActiveSessions] = useState<ActiveSessionRecord[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [confirmRevokeSessionId, setConfirmRevokeSessionId] = useState<string | null>(null);
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);
  const [sessionsBusy, setSessionsBusy] = useState(false);

  // 5.2, 5.3, 5.4 Preferences & Data states
  const [prefs, setPrefs] = useState<UserPreferencesPayload>(DEFAULT_PREFS);
  const [prefsScope, setPrefsScope] = useState<string>("loading");
  const [prefsBusy, setPrefsBusy] = useState(false);

  const [datasets, setDatasets] = useState<OwnedDatasetSummary[]>([]);
  const [confirmDeleteDsId, setConfirmDeleteDsId] = useState<string | null>(null);
  const [dataBusy, setDataBusy] = useState(false);

  // 5.5 About & Support states
  const [showDocs, setShowDocs] = useState(false);
  const [supportCat, setSupportCat] = useState<"bug" | "support">("support");
  const [supportSubject, setSupportSubject] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [supportBusy, setSupportBusy] = useState(false);

  const checkBackendHealth = async () => {
    setHealthChecking(true);
    setHealthError(null);
    try {
      const h = await fetchHealth();
      setHealth(h);
    } catch (err: unknown) {
      setHealth(null);
      setHealthError(
        err instanceof Error ? err.message : `Unable to reach backend API (${API_BASE_URL}).`
      );
    } finally {
      setHealthChecking(false);
    }
  };

  useEffect(() => {
    void checkBackendHealth();
  }, []);

  const loadPreferences = async () => {
    try {
      const res = await fetchUserPreferences();
      if (res.scope === "guest_temporary") {
        const local = readLocalPreferences(false, null);
        setPrefs(local ?? mergePreferences(res.preferences));
        setPrefsScope("Browser Local Storage (Guest session — survives refresh, local only)");
      } else {
        setPrefs(mergePreferences(res.preferences));
        setPrefsScope(
          res.storage === "postgresql" || res.storage === "postgres"
            ? "Account Database (POSTGRES — synced)"
            : "Account Storage (Server SQLite — session-bound unless PostgreSQL is configured)"
        );
      }
    } catch {
      const local = readLocalPreferences(isAuth, session?.email);
      setPrefs(local ?? DEFAULT_PREFS);
      setPrefsScope(
        local
          ? "Browser Local Fallback (Server unavailable — loaded saved local preferences)"
          : "Browser Local Fallback (Server unavailable — changes save locally in this browser only)"
      );
    }
  };

  const loadDatasets = async () => {
    try {
      const res = await fetchMyDatasets();
      const combined = [...res.datasets];
      for (const pg of res.postgres_datasets) {
        if (!combined.some((d) => d.dataset_id === pg.dataset_id)) combined.push(pg);
      }
      setDatasets(combined);
    } catch {
      setDatasets([]);
    }
  };

  const loadSessions = async () => {
    if (initializing || !isAuth) {
      setActiveSessions([]);
      setSessionsLoading(false);
      setSessionsError(null);
      return;
    }
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await fetchActiveSessions();
      setActiveSessions(res.sessions);
    } catch (err: unknown) {
      setActiveSessions([]);
      const msg =
        err instanceof Error ? err.message : "Unable to load active sessions from server.";
      setSessionsError(msg);
      if (err instanceof ApiError && err.status === 401) {
        await refreshStatus();
      }
    } finally {
      setSessionsLoading(false);
    }
  };

  useEffect(() => {
    if (initializing) return;
    void loadPreferences();
    void loadDatasets();
    void loadSessions();
  }, [initializing, session?.mode, session?.email]);

  const clearFeedback = () => {
    setError(null);
    setNotice(null);
  };

  // Handlers
  const handleStartTwoFaSetup = async () => {
    clearFeedback();
    setTwoFaVerificationFailed(false);
    setTwoFaBusy(true);
    try {
      const res = await setupTwoFactor();
      setTwoFaSetup(res);
      setTwoFaCode("");
      setNotice(res.message);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to initiate 2FA setup.";
      setError(msg);
      if (err instanceof ApiError && err.status === 401) {
        await refreshStatus();
      }
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleRegenerateUnverifiedSetup = async () => {
    clearFeedback();
    setTwoFaVerificationFailed(false);
    setTwoFaBusy(true);
    try {
      const res = await regenerateTwoFactorSetup();
      setTwoFaSetup(res);
      setTwoFaCode("");
      setNotice(res.message);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to regenerate 2FA QR setup.");
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleRegenerateActiveSetup = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setTwoFaVerificationFailed(false);
    setTwoFaBusy(true);
    try {
      const res = await regenerateTwoFactorSetup(regenSetupPwd);
      setTwoFaSetup(res);
      setTwoFaCode("");
      setRegenSetupPwd("");
      setShowRegenSetup(false);
      setNotice(res.message);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to verify password for 2FA setup rotation.");
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleEnableTwoFa = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setTwoFaVerificationFailed(false);
    setTwoFaBusy(true);
    try {
      const res = await enableTwoFactor(twoFaCode.trim());
      setTwoFaSetup(null);
      setTwoFaCode("");
      setTwoFaVerificationFailed(false);
      if (res.recovery_codes && res.recovery_codes.length > 0) {
        setIssuedRecoveryCodes(res.recovery_codes);
      }
      await refreshStatus();
      setNotice(res.message);
    } catch (err: unknown) {
      setTwoFaVerificationFailed(true);
      setError(err instanceof Error ? err.message : "Failed to verify 2FA code.");
      if (err instanceof ApiError && err.status === 401 && err.message.includes("session required")) {
        await refreshStatus();
      }
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleRegenerateRecoveryCodes = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setTwoFaBusy(true);
    try {
      const res = await regenerateRecoveryCodes(regenRecoveryPwd);
      setIssuedRecoveryCodes(res.recovery_codes);
      setRegenRecoveryPwd("");
      setShowRegenRecovery(false);
      await refreshStatus();
      setNotice(res.message);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to regenerate backup recovery codes.");
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleDisableTwoFa = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setTwoFaVerificationFailed(false);
    setTwoFaBusy(true);
    try {
      const res = await disableTwoFactor(disablePwd, disableCode.trim());
      setDisablePwd("");
      setDisableCode("");
      setConfirmDisable2fa(false);
      setTwoFaSetup(null);
      setTwoFaVerificationFailed(false);
      setIssuedRecoveryCodes(null);
      await refreshStatus();
      setNotice(res.message);
    } catch (err: unknown) {
      setTwoFaVerificationFailed(true);
      setError(err instanceof Error ? err.message : "Failed to disable 2FA.");
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleRevokeSession = async (sid: string) => {
    clearFeedback();
    setSessionsBusy(true);
    try {
      const res = await revokeSessionById(sid);
      setConfirmRevokeSessionId(null);
      if (res.logged_out_current) {
        await logout();
        setNotice("Current session revoked and signed out cleanly.");
      } else {
        await loadSessions();
        setNotice(`Session ${sid} revoked.`);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to revoke session.");
    } finally {
      setSessionsBusy(false);
    }
  };

  const handleRevokeOthers = async () => {
    clearFeedback();
    setSessionsBusy(true);
    try {
      const res = await revokeOtherSessions();
      setConfirmRevokeAll(false);
      await loadSessions();
      setNotice(res.message);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to log out other devices.");
    } finally {
      setSessionsBusy(false);
    }
  };

  const persistPreferences = async (nextPrefs: UserPreferencesPayload, actionLabel = "Preferences saved.") => {
    clearFeedback();
    setPrefsBusy(true);
    try {
      writeLocalPreferences(nextPrefs, isAuth, session?.email);
      if (!isAuth) {
        setPrefs(nextPrefs);
        setPrefsScope("Browser Local Storage (Guest session — survives refresh, local only)");
        setNotice(`${actionLabel} (Stored locally in this browser for your Guest session.)`);
        return;
      }
      try {
        const res = await saveUserPreferences(nextPrefs);
        setPrefs(mergePreferences(res.preferences));
        setPrefsScope(
          res.storage === "postgresql" || res.storage === "postgres"
            ? "Account Database (POSTGRES — synced)"
            : "Account Storage (Server SQLite)"
        );
        setNotice(`${actionLabel} Synced to your account.`);
      } catch (err: unknown) {
        setPrefs(nextPrefs);
        setPrefsScope("Browser Local Fallback (Server unavailable — stored locally only, not cloud-synced)");
        const reason = err instanceof Error ? err.message : "Backend unreachable";
        setNotice(
          `${actionLabel} Saved locally in your browser (server sync unavailable: ${reason}).`
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save preferences.");
    } finally {
      setPrefsBusy(false);
    }
  };

  const handleDeleteDataset = async (dsId: string) => {
    clearFeedback();
    setDataBusy(true);
    try {
      await deleteDatasetSession(dsId);
      setConfirmDeleteDsId(null);
      if (activeDataset?.dataset_id === dsId) {
        resetAll("valorant");
      }
      await loadDatasets();
      setNotice("Dataset permanently deleted.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to delete dataset.");
    } finally {
      setDataBusy(false);
    }
  };

  const handleClearCache = () => {
    clearFeedback();
    try {
      const preservedKeys = new Set([
        "fragmetrics_game_id",
        "fragmetrics_theme_mode",
        "fragmetrics_accent_id",
        GUEST_PREFS_STORAGE_KEY,
      ]);
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && !preservedKeys.has(k) && !k.startsWith(ACCOUNT_PREFS_STORAGE_PREFIX)) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => localStorage.removeItem(k));
      sessionStorage.clear();
      setNotice(
        `Cleared transient UI caches cleanly (${toRemove.length} local cache entry(s) & session cache). Saved datasets and account preferences remain untouched.`
      );
    } catch {
      setError("Unable to access browser cache storage.");
    }
  };

  const handleSupportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setSupportBusy(true);
    try {
      const res = await submitSupportReport({
        category: supportCat,
        subject: supportSubject,
        message: supportMessage,
      });
      setSupportSubject("");
      setSupportMessage("");
      setNotice(res.message);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send support submission.");
    } finally {
      setSupportBusy(false);
    }
  };

  return (
    <div className="fm-page">
      {/* Preserved Header & Existing Appearance + Session Controls */}
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId="valorant" size={34} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              SYSTEM &amp; VISUAL CONFIGURATION // VALORANT
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "22px" }}>
              Appearance &amp; Account Environment
            </h1>
          </div>
        </div>
        <span className="fm-tag fm-tag-game">
          <SlidersHorizontal size={12} /> THEME: {resolvedTheme.toUpperCase()}
        </span>
      </header>

      <ScrollSection>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))", gap: "14px", alignItems: "stretch" }}>
          <section className="fm-panel" style={{ padding: "18px", display: "grid", gap: "10px", alignContent: "start" }}>
            <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
              SURFACE THEME MODE (ACTIVE: {resolvedTheme.toUpperCase()})
            </div>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              {(["dark", "light", "system"] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setThemeMode(mode)}
                  className={`fm-btn ${themeMode === mode ? "fm-btn-primary is-selected" : ""}`}
                  style={{ minWidth: "115px", textTransform: "capitalize" }}
                >
                  {mode}
                </button>
              ))}
            </div>
          </section>

          <section className="fm-panel" style={{ padding: "18px", display: "grid", gap: "12px", alignContent: "space-between" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                  SESSION &amp; ACCOUNT STATUS
                </div>
                <div style={{ fontSize: "13.5px", fontWeight: 600, marginTop: "4px" }}>
                  {initializing
                    ? "Restoring saved session..."
                    : `${session?.email ?? session?.display_name ?? "Guest Analyst"} (${session?.mode ?? "guest"})`}
                </div>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <Link to="/login" className="fm-btn">
                  <LogIn size={13} /> Manage Sign In / Guest Session
                </Link>
                {isAuth && (
                  <button
                    type="button"
                    data-testid="settings-logout-btn"
                    className="fm-btn fm-btn-primary"
                    onClick={() => {
                      navigate("/", { replace: true });
                      void logout();
                    }}
                  >
                    <LogOut size={13} /> Log Out
                  </button>
                )}
              </div>
            </div>

            {healthChecking ? (
              <div className="mono" style={{ fontSize: "12px", color: "var(--text-muted)", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
                Checking connection to {API_BASE_URL || PRODUCTION_API_URL}...
              </div>
            ) : health ? (
              <div style={{ display: "grid", gap: "10px", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                  <span
                    className="fm-tag"
                    style={{
                      color: "var(--status-good)",
                      borderColor: "var(--status-good)",
                      boxShadow: "var(--glow-good)",
                      textShadow: "var(--glow-text-good)",
                    }}
                  >
                    BACKEND: CONNECTED
                  </span>
                  <span className="fm-tag">
                    Service: {health.service} v{health.version}
                  </span>
                  <span className="fm-tag">
                    EMAIL SMTP: {health.providers_configured.email_smtp ? "CONFIGURED" : "DEV MODE"}
                  </span>
                  {authStorage && (
                    <span
                      className="fm-tag"
                      style={{
                        color: authStorage.persistent ? "var(--status-good)" : "var(--status-warn)",
                        borderColor: authStorage.persistent ? "var(--border-subtle)" : "var(--status-warn)",
                      }}
                    >
                      AUTH STORAGE: {authStorage.backend.toUpperCase()}
                    </span>
                  )}
                  <span className="fm-tag">
                    API: {API_BASE_URL || (typeof window !== "undefined" ? `${window.location.origin}/api` : PRODUCTION_API_URL)}
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
                <div style={{ display: "grid", gap: "4px" }}>
                  <span className="mono" style={{ fontSize: "12px", color: "var(--status-bad)", fontWeight: 700 }}>
                    BACKEND: UNAVAILABLE
                  </span>
                  <span className="mono" style={{ fontSize: "11.5px", color: "var(--text-secondary)" }}>
                    {healthError ?? `Unable to reach backend API (${API_BASE_URL}).`}
                  </span>
                </div>
                <button
                  type="button"
                  className="fm-btn"
                  style={{ fontSize: "11px", padding: "5px 10px" }}
                  onClick={() => void checkBackendHealth()}
                >
                  Retry Health Check
                </button>
              </div>
            )}
          </section>
        </div>
      </ScrollSection>

      {error && (
        <div role="alert" className="fm-panel" style={{ padding: "12px 16px", borderColor: "var(--status-bad)", color: "var(--status-bad)", fontSize: "13px" }}>
          {error}
        </div>
      )}

      {notice && (
        <div role="status" className="fm-panel" style={{ padding: "12px 16px", borderColor: "var(--status-good)", color: "var(--status-good)", fontSize: "13px" }}>
          {notice}
        </div>
      )}

      {/* 5.1 ACCOUNT & SECURITY */}
      <CollapsibleSettingsCard
        id="settings-security"
        tag="5.1 // ACCOUNT & SECURITY"
        title="Two-Factor Authentication & Active Sessions"
        icon={<ShieldCheck size={17} />}
      >
        {initializing ? (
          <div className="fm-panel-elevated" style={{ padding: "14px 16px", fontSize: "13px", color: "var(--text-secondary)" }}>
            Restoring authentication session...
          </div>
        ) : !isAuth ? (
          <div className="fm-panel-elevated" style={{ padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
            <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
              Guest Mode does not have a multi-device session ledger or two-factor authentication. Sign in or create a verified email account to manage 2FA, backup recovery codes, and active sessions.
            </div>
            <Link to="/login" className="fm-btn fm-btn-primary">
              <LogIn size={13} /> Sign In / Create Account
            </Link>
          </div>
        ) : (
          <div style={{ display: "grid", gap: "16px" }}>
            {authStorage && !authStorage.persistent && (
              <div
                role="alert"
                data-testid="twofa-persistence-warning"
                className="fm-panel-elevated"
                style={{
                  padding: "12px 14px",
                  borderColor: "var(--status-warn)",
                  display: "grid",
                  gap: "6px",
                }}
              >
                <div className="mono" style={{ fontSize: "11px", color: "var(--status-warn)", fontWeight: 700 }}>
                  SETUP REQUIRED — EPHEMERAL SERVERLESS STORAGE DETECTED
                </div>
                <div style={{ fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.45 }}>
                  {authStorage.notice}
                  {authStorage.missing_config.length > 0 && (
                    <> Missing Vercel environment variables: <strong>{authStorage.missing_config.join(", ")}</strong>.</>
                  )}
                </div>
              </div>
            )}

            {/* Two-Factor Authentication (RFC 6238 TOTP) */}
            <div className="fm-panel-elevated" style={{ padding: "16px", display: "grid", gap: "12px" }}>
              {(() => {
                const twoFaState = twoFaVerificationFailed
                  ? "VERIFICATION FAILED"
                  : twoFaSetup
                    ? twoFaCode.trim().length > 0 || twoFaBusy
                      ? "PENDING VERIFICATION"
                      : "SETUP REQUIRED"
                    : session.two_factor_enabled
                      ? "ENABLED"
                      : authStorage && !authStorage.persistent
                        ? "SETUP REQUIRED"
                        : "DISABLED";
                const stateColor =
                  twoFaState === "ENABLED"
                    ? "var(--status-good)"
                    : twoFaState === "VERIFICATION FAILED"
                      ? "var(--status-bad)"
                      : twoFaState === "PENDING VERIFICATION" || twoFaState === "SETUP REQUIRED"
                        ? "var(--status-warn)"
                        : "var(--text-muted)";
                return (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <div className="mono" style={{ fontSize: "11px", fontWeight: 600 }}>
                    TWO-FACTOR AUTHENTICATION (AUTHENTICATOR TOTP)
                  </div>
                  <div style={{ fontSize: "12.5px", color: "var(--text-secondary)", marginTop: "3px" }}>
                    Status:{" "}
                    <strong
                      data-testid="twofa-status-label"
                      style={{
                        color: stateColor,
                        textShadow:
                          twoFaState === "ENABLED"
                            ? "var(--glow-text-good)"
                            : twoFaState === "VERIFICATION FAILED"
                              ? "var(--glow-text-red)"
                              : twoFaState === "PENDING VERIFICATION" || twoFaState === "SETUP REQUIRED"
                                ? "var(--glow-text-warn)"
                                : undefined,
                      }}
                    >
                      {twoFaState}
                    </strong>
                    {session.two_factor_enabled && (
                      <span className="mono" style={{ fontSize: "11px", color: "var(--text-muted)", marginLeft: "10px" }}>
                        Recovery codes remaining: {session.recovery_codes_remaining ?? 0}
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {!session.two_factor_enabled && !twoFaSetup && (
                    <button
                      type="button"
                      className="fm-btn fm-btn-primary"
                      disabled={twoFaBusy}
                      onClick={() => void handleStartTwoFaSetup()}
                    >
                      Enable 2FA
                    </button>
                  )}

                  {session.two_factor_enabled && !showRegenSetup && (
                    <button
                      type="button"
                      className="fm-btn"
                      onClick={() => {
                        setShowRegenSetup(true);
                        setShowRegenRecovery(false);
                        setConfirmDisable2fa(false);
                      }}
                    >
                      Regenerate Authenticator Setup
                    </button>
                  )}

                  {session.two_factor_enabled && !showRegenRecovery && (
                    <button
                      type="button"
                      className="fm-btn"
                      onClick={() => {
                        setShowRegenRecovery(true);
                        setShowRegenSetup(false);
                        setConfirmDisable2fa(false);
                      }}
                    >
                      Generate Backup Recovery Codes
                    </button>
                  )}

                  {session.two_factor_enabled && !confirmDisable2fa && (
                    <button
                      type="button"
                      className="fm-btn"
                      style={{ color: "var(--status-bad)" }}
                      onClick={() => {
                        setConfirmDisable2fa(true);
                        setShowRegenSetup(false);
                        setShowRegenRecovery(false);
                      }}
                    >
                      Disable 2FA
                    </button>
                  )}
                </div>
              </div>
                );
              })()}

              {showRegenSetup && session.two_factor_enabled && (
                <form onSubmit={handleRegenerateActiveSetup} style={{ display: "grid", gap: "8px", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
                  <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                    Enter your account password to generate a new authenticator QR code &amp; secret key. Existing 2FA stays active until the new 6-digit code is verified.
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <PasswordInput
                      placeholder="Account password"
                      wrapperStyle={{ maxWidth: "240px" }}
                      value={regenSetupPwd}
                      onChange={(e) => setRegenSetupPwd(e.target.value)}
                      required
                    />
                    <button type="submit" className="fm-btn fm-btn-primary" disabled={twoFaBusy}>
                      Generate New QR Setup
                    </button>
                    <button type="button" className="fm-btn" onClick={() => setShowRegenSetup(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {showRegenRecovery && session.two_factor_enabled && (
                <form onSubmit={handleRegenerateRecoveryCodes} style={{ display: "grid", gap: "8px", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
                  <div style={{ fontSize: "12.5px", color: "var(--status-warn)" }}>
                    Generating fresh backup recovery codes invalidates all previous unused codes. Confirm with your account password:
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <PasswordInput
                      placeholder="Account password"
                      wrapperStyle={{ maxWidth: "240px" }}
                      value={regenRecoveryPwd}
                      onChange={(e) => setRegenRecoveryPwd(e.target.value)}
                      required
                    />
                    <button type="submit" className="fm-btn fm-btn-primary" disabled={twoFaBusy}>
                      Generate 8 Recovery Codes
                    </button>
                    <button type="button" className="fm-btn" onClick={() => setShowRegenRecovery(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {twoFaSetup && (
                <form onSubmit={handleEnableTwoFa} style={{ display: "grid", gap: "14px", borderTop: "1px solid var(--border-subtle)", paddingTop: "14px" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "16px", alignItems: "start" }}>
                    <div
                      style={{
                        background: "#ffffff",
                        padding: "10px",
                        borderRadius: "4px",
                        border: "1px solid var(--border-subtle)",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <img
                        src={twoFaSetup.qr_code_data_url}
                        alt="FRAGMETRICS Two-Factor Authenticator QR Code"
                        data-testid="totp-qr-image"
                        style={{ width: "176px", height: "176px", display: "block", imageRendering: "pixelated" }}
                      />
                    </div>

                    <div style={{ display: "grid", gap: "10px" }}>
                      <div style={{ fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                        Scan this QR code with <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong>, <strong>Authy</strong>, or <strong>1Password</strong>. If you cannot scan the camera code, enter the manual setup key below into your app.
                      </div>

                      <div style={{ display: "grid", gap: "6px" }}>
                        <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
                          MANUAL SETUP KEY (BASE32)
                        </span>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                          <code
                            data-testid="totp-secret-key"
                            className="mono"
                            style={{
                              padding: "8px 10px",
                              background: "var(--bg-surface)",
                              border: "1px solid var(--border-subtle)",
                              fontSize: "12.5px",
                              letterSpacing: "0.08em",
                              wordBreak: "break-all",
                            }}
                          >
                            {twoFaSetup.secret}
                          </code>
                          <button
                            type="button"
                            className="fm-btn"
                            style={{ fontSize: "11px", padding: "6px 10px" }}
                            onClick={() => {
                              void navigator.clipboard?.writeText(twoFaSetup.secret);
                              setNotice("Manual authenticator setup key copied to clipboard.");
                            }}
                          >
                            Copy Key
                          </button>
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginTop: "2px" }}>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          className="fm-input mono"
                          placeholder="6-digit authenticator code"
                          style={{ maxWidth: "220px" }}
                          value={twoFaCode}
                          onChange={(e) => {
                            setTwoFaCode(e.target.value);
                            if (twoFaVerificationFailed) setTwoFaVerificationFailed(false);
                          }}
                          required
                        />
                        <button type="submit" className="fm-btn fm-btn-primary" disabled={twoFaBusy}>
                          {session.two_factor_enabled ? "Verify & Rotate 2FA" : "Verify & Enable 2FA"}
                        </button>
                        {!session.two_factor_enabled && (
                          <button
                            type="button"
                            className="fm-btn"
                            disabled={twoFaBusy}
                            onClick={() => void handleRegenerateUnverifiedSetup()}
                          >
                            Regenerate QR
                          </button>
                        )}
                        <button
                          type="button"
                          className="fm-btn"
                          onClick={() => {
                            setTwoFaSetup(null);
                            setTwoFaCode("");
                            setTwoFaVerificationFailed(false);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                </form>
              )}

              {issuedRecoveryCodes && issuedRecoveryCodes.length > 0 && (
                <div
                  data-testid="recovery-codes-panel"
                  style={{
                    padding: "14px",
                    background: "var(--bg-surface)",
                    border: "1px solid var(--game-primary)",
                    display: "grid",
                    gap: "10px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                    <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)", fontWeight: 700 }}>
                      ONE-TIME BACKUP RECOVERY CODES — SAVE NOW
                    </div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button
                        type="button"
                        className="fm-btn"
                        style={{ fontSize: "11px", padding: "4px 10px" }}
                        onClick={() => {
                          void navigator.clipboard?.writeText(issuedRecoveryCodes.join("\n"));
                          setNotice("Backup recovery codes copied to clipboard.");
                        }}
                      >
                        Copy All Codes
                      </button>
                      <button
                        type="button"
                        className="fm-btn"
                        style={{ fontSize: "11px", padding: "4px 10px" }}
                        onClick={() => setIssuedRecoveryCodes(null)}
                      >
                        Done Saving
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
                    Each recovery code can be used once to sign in if you lose access to your authenticator app. These codes are hidden permanently once dismissed.
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "8px" }}>
                    {issuedRecoveryCodes.map((rc) => (
                      <code
                        key={rc}
                        className="mono"
                        style={{
                          padding: "7px 10px",
                          background: "var(--bg-elevated)",
                          border: "1px solid var(--border-subtle)",
                          textAlign: "center",
                          fontSize: "12.5px",
                          fontWeight: 600,
                        }}
                      >
                        {rc}
                      </code>
                    ))}
                  </div>
                </div>
              )}

              {confirmDisable2fa && session.two_factor_enabled && (
                <form onSubmit={handleDisableTwoFa} style={{ display: "grid", gap: "10px", borderTop: "1px solid var(--border-subtle)", paddingTop: "10px" }}>
                  <div style={{ fontSize: "12px", color: "var(--status-warn)" }}>
                    Confirm disabling 2FA by entering your account password and your current 6-digit authenticator code (or an unused backup recovery code):
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <PasswordInput
                      placeholder="Account password"
                      wrapperStyle={{ maxWidth: "220px" }}
                      value={disablePwd}
                      onChange={(e) => setDisablePwd(e.target.value)}
                      required
                    />
                    <input
                      type="text"
                      maxLength={12}
                      className="fm-input mono"
                      placeholder="6-digit TOTP or recovery code"
                      style={{ maxWidth: "220px" }}
                      value={disableCode}
                      onChange={(e) => {
                        setDisableCode(e.target.value);
                        if (twoFaVerificationFailed) setTwoFaVerificationFailed(false);
                      }}
                      required
                    />
                    <button type="submit" className="fm-btn fm-btn-primary" disabled={twoFaBusy}>
                      Confirm Disable 2FA
                    </button>
                    <button
                      type="button"
                      className="fm-btn"
                      onClick={() => {
                        setConfirmDisable2fa(false);
                        setTwoFaVerificationFailed(false);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Active Sessions */}
            <div className="fm-panel-elevated" style={{ padding: "14px", display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div className="mono" style={{ fontSize: "11px", fontWeight: 600 }}>
                  ACTIVE SESSIONS (
                  {sessionsLoading
                    ? "LOADING..."
                    : sessionsError
                      ? "UNAVAILABLE"
                      : activeSessions.length}
                  )
                </div>

                {activeSessions.length > 1 && !confirmRevokeAll && (
                  <button
                    type="button"
                    className="fm-btn"
                    style={{ fontSize: "11.5px", color: "var(--status-bad)" }}
                    onClick={() => setConfirmRevokeAll(true)}
                  >
                    Log Out of All Other Devices
                  </button>
                )}

                {confirmRevokeAll && (
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <span className="mono" style={{ fontSize: "11px", color: "var(--status-warn)" }}>
                      Invalidate {activeSessions.length - 1} other session(s)?
                    </span>
                    <button
                      type="button"
                      className="fm-btn fm-btn-primary"
                      style={{ padding: "4px 10px", fontSize: "11px" }}
                      disabled={sessionsBusy}
                      onClick={() => void handleRevokeOthers()}
                    >
                      Confirm Revoke Others
                    </button>
                    <button
                      type="button"
                      className="fm-btn"
                      style={{ padding: "4px 8px", fontSize: "11px" }}
                      onClick={() => setConfirmRevokeAll(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {sessionsError && (
                <div
                  role="alert"
                  data-testid="active-sessions-error"
                  style={{
                    padding: "10px 12px",
                    background: "var(--bg-surface)",
                    border: "1px solid var(--status-bad)",
                    borderRadius: "4px",
                    fontSize: "12.5px",
                    color: "var(--status-bad)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <span>Unable to retrieve active sessions: {sessionsError}</span>
                  <button type="button" className="fm-btn" style={{ fontSize: "11px", padding: "4px 9px" }} onClick={() => void loadSessions()}>
                    Retry
                  </button>
                </div>
              )}

              <div style={{ display: "grid", gap: "6px" }}>
                {activeSessions.map((s) => (
                  <div
                    key={s.session_id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "8px",
                      padding: "8px 10px",
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: "4px",
                    }}
                  >
                    <div>
                      <div className="mono" style={{ fontSize: "11px", fontWeight: 600 }}>
                        Session {s.session_id}{" "}
                        {s.is_current && (
                          <span style={{ color: "var(--status-good)", marginLeft: "6px" }}>[CURRENT SESSION]</span>
                        )}
                      </div>
                      <div style={{ fontSize: "11.5px", color: "var(--text-muted)", marginTop: "2px" }}>
                        {s.user_agent} · Created: {new Date(s.created_at).toLocaleString()}
                        {s.last_seen_at ? ` · Last active: ${new Date(s.last_seen_at).toLocaleString()}` : ""}
                      </div>
                    </div>

                    {confirmRevokeSessionId === s.session_id ? (
                      <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                        <button
                          type="button"
                          className="fm-btn fm-btn-primary"
                          style={{ padding: "4px 9px", fontSize: "11px" }}
                          disabled={sessionsBusy}
                          onClick={() => void handleRevokeSession(s.session_id)}
                        >
                          Confirm Revoke
                        </button>
                        <button
                          type="button"
                          className="fm-btn"
                          style={{ padding: "4px 8px", fontSize: "11px" }}
                          onClick={() => setConfirmRevokeSessionId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="fm-btn"
                        style={{ padding: "4px 10px", fontSize: "11px" }}
                        onClick={() => setConfirmRevokeSessionId(s.session_id)}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </CollapsibleSettingsCard>

      {/* 5.2 ANALYTICS PREFERENCES */}
      <CollapsibleSettingsCard
        id="settings-analytics"
        tag="5.2 // ANALYTICS PREFERENCES"
        title="Default Dashboard, Date Range & Visible Metric Cards"
        icon={<SlidersHorizontal size={17} />}
      >
        <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
          STORAGE SCOPE: {prefsScope}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px" }}>
          <div>
            <label htmlFor="default-dash-select" className="mono" style={{ display: "block", fontSize: "10.5px", color: "var(--text-muted)", marginBottom: "5px" }}>
              DEFAULT DASHBOARD ROUTE
            </label>
            <select
              id="default-dash-select"
              className="fm-select"
              value={prefs.default_dashboard}
              onChange={(e) => setPrefs((p) => ({ ...p, default_dashboard: e.target.value }))}
            >
              {DASHBOARD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="default-range-select" className="mono" style={{ display: "block", fontSize: "10.5px", color: "var(--text-muted)", marginBottom: "5px" }}>
              DEFAULT DATE RANGE
            </label>
            <select
              id="default-range-select"
              className="fm-select"
              value={prefs.default_date_range}
              onChange={(e) =>
                setPrefs((p) => ({
                  ...p,
                  default_date_range: e.target.value as UserPreferencesPayload["default_date_range"],
                }))
              }
            >
              {DATE_RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)", marginBottom: "8px" }}>
            VISIBLE METRIC CARDS
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "8px" }}>
            {METRIC_CARD_LABELS.map((item) => (
              <label
                key={item.key}
                className="fm-panel-elevated"
                style={{ padding: "8px 10px", display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", cursor: "pointer" }}
              >
                <input
                  type="checkbox"
                  checked={prefs.visible_metric_cards[item.key]}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      visible_metric_cards: {
                        ...p.visible_metric_cards,
                        [item.key]: e.target.checked,
                      },
                    }))
                  }
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            disabled={prefsBusy}
            onClick={() => void persistPreferences(prefs, "Analytics preferences saved.")}
          >
            <CheckCircle2 size={14} /> {prefsBusy ? "Saving..." : "Save Dashboard Preferences"}
          </button>
        </div>
      </CollapsibleSettingsCard>

      {/* 5.3 DATA MANAGEMENT */}
      <CollapsibleSettingsCard
        id="settings-data"
        tag="5.3 // DATA MANAGEMENT"
        title="Uploaded Datasets, Default Export Format & Cache Control"
        icon={<Database size={17} />}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px", alignItems: "end" }}>
          <div>
            <label htmlFor="default-export-select" className="mono" style={{ display: "block", fontSize: "10.5px", color: "var(--text-muted)", marginBottom: "5px" }}>
              DEFAULT EXPORT FORMAT
            </label>
            <select
              id="default-export-select"
              className="fm-select"
              value={prefs.default_export_format}
              onChange={(e) =>
                setPrefs((p) => ({
                  ...p,
                  default_export_format: e.target.value as UserPreferencesPayload["default_export_format"],
                }))
              }
            >
              <option value="csv">CSV (.csv)</option>
              <option value="xlsx">XLSX (.xlsx)</option>
              <option value="pdf">PDF (.pdf)</option>
            </select>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="fm-btn fm-btn-primary"
              disabled={prefsBusy}
              onClick={() => void persistPreferences(prefs, "Export format preference saved.")}
            >
              Save Export Format
            </button>
            <button type="button" className="fm-btn" onClick={handleClearCache}>
              Clear Cached Data
            </button>
          </div>
        </div>

        <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "12px", display: "grid", gap: "8px" }}>
          <div className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
            YOUR UPLOADED DATASETS ({datasets.length})
          </div>

          {datasets.length === 0 ? (
            <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
              No uploaded datasets belong to your current session or account yet.
            </div>
          ) : (
            datasets.map((ds) => (
              <div
                key={ds.dataset_id}
                className="fm-panel-elevated"
                style={{
                  padding: "10px 12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: "13px" }}>{ds.filename}</div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                    {ds.row_count} rows · {ds.column_count} cols · {ds.confirmed_grain} ·{" "}
                    {ds.uploaded_at ? new Date(ds.uploaded_at).toLocaleString() : "Session upload"}
                  </div>
                </div>

                {confirmDeleteDsId === ds.dataset_id ? (
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <span className="mono" style={{ fontSize: "11px", color: "var(--status-bad)" }}>
                      Permanently delete?
                    </span>
                    <button
                      type="button"
                      className="fm-btn fm-btn-primary"
                      style={{ padding: "4px 9px", fontSize: "11px" }}
                      disabled={dataBusy}
                      onClick={() => void handleDeleteDataset(ds.dataset_id)}
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      className="fm-btn"
                      style={{ padding: "4px 8px", fontSize: "11px" }}
                      onClick={() => setConfirmDeleteDsId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="fm-btn"
                    style={{ padding: "5px 10px", fontSize: "11.5px", color: "var(--status-bad)" }}
                    onClick={() => setConfirmDeleteDsId(ds.dataset_id)}
                  >
                    <Trash2 size={12} /> Delete Dataset
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </CollapsibleSettingsCard>

      {/* 5.4 NOTIFICATIONS */}
      <CollapsibleSettingsCard
        id="settings-notifications"
        tag="5.4 // NOTIFICATIONS"
        title="Email Notifications & Security Alert Preferences"
        icon={<Bell size={17} />}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "8px" }}>
          {[
            { key: "email_notifications" as const, label: "Email notifications" },
            { key: "dataset_processing_alerts" as const, label: "Dataset processing alerts" },
            { key: "weekly_performance_summaries" as const, label: "Weekly performance summaries" },
            { key: "account_security_alerts" as const, label: "Account security alerts" },
          ].map((item) => (
            <label
              key={item.key}
              className="fm-panel-elevated"
              style={{ padding: "10px 12px", display: "flex", alignItems: "center", gap: "10px", fontSize: "13px", cursor: "pointer" }}
            >
              <input
                type="checkbox"
                checked={prefs.notifications[item.key]}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    notifications: {
                      ...p.notifications,
                      [item.key]: e.target.checked,
                    },
                  }))
                }
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>

        <div style={{ fontSize: "12px", color: "var(--text-secondary)", lineHeight: 1.5 }}>
          Security alerts actively send email notifications via SMTP on password changes, 2FA updates, and session revocations when both Email notifications and Account security alerts are enabled. Scheduled weekly email digests require an external background worker and are stored here as user preferences.
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            disabled={prefsBusy}
            onClick={() => void persistPreferences(prefs, "Notification preferences saved.")}
          >
            Save Notification Preferences
          </button>
        </div>
      </CollapsibleSettingsCard>

      {/* 5.5 ABOUT & SUPPORT */}
      <CollapsibleSettingsCard
        id="settings-support"
        tag="5.5 // ABOUT & SUPPORT"
        title="Application Version, Documentation & Support"
        icon={<HelpCircle size={17} />}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div className="mono" style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
            FRAGMETRICS Web v1.0.0 · API {health ? `${health.service} v${health.version}` : "Offline"}
          </div>
          <button type="button" className="fm-btn" onClick={() => setShowDocs((v) => !v)}>
            <BookOpen size={13} /> {showDocs ? "Hide Documentation" : "Open Documentation"}
          </button>
        </div>

        {showDocs && (
          <div className="fm-panel-elevated" style={{ padding: "14px", display: "grid", gap: "8px", fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.55 }}>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              FRAGMETRICS PLATFORM DOCUMENTATION
            </div>
            <div>
              <strong>Supported Upload Formats:</strong> CSV and multi-sheet XLSX files (up to 4 MB). Granularities include Match-level, Player-match-level, Round-level, and Event-level schemas.
            </div>
            <div>
              <strong>9-Stage ETL Pipeline:</strong> Upload → Extract → Profile → Validate → Clean → Transform → Standardise → Load → Analyse. Missing values remain NULL/NaN cleanly without zero-imputation.
            </div>
            <div>
              <strong>Metric Calculation Integrity:</strong> Overall K/D uses Total Kills / Total Deaths; Best Agent and Best Map enforce minimum sample-size qualifications where available.
            </div>
          </div>
        )}

        <form onSubmit={handleSupportSubmit} className="fm-panel-elevated" style={{ padding: "14px", display: "grid", gap: "10px" }}>
          <div className="mono" style={{ fontSize: "11px", fontWeight: 600 }}>
            REPORT A BUG OR CONTACT SUPPORT
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px" }}>
            <select
              className="fm-select"
              aria-label="Support category"
              value={supportCat}
              onChange={(e) => setSupportCat(e.target.value as "bug" | "support")}
            >
              <option value="support">Contact Support</option>
              <option value="bug">Report a Bug</option>
            </select>
            <input
              type="text"
              className="fm-input"
              placeholder="Subject summary..."
              required
              minLength={3}
              value={supportSubject}
              onChange={(e) => setSupportSubject(e.target.value)}
            />
          </div>
          <textarea
            className="fm-input"
            rows={3}
            placeholder="Describe your issue or feedback clearly..."
            required
            minLength={10}
            value={supportMessage}
            onChange={(e) => setSupportMessage(e.target.value)}
          />
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="submit" className="fm-btn fm-btn-primary" disabled={supportBusy}>
              {supportBusy ? "Submitting..." : "Send Submission"}
            </button>
          </div>
        </form>
      </CollapsibleSettingsCard>
    </div>
  );
}
