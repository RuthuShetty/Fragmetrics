import type {
  AnalyticsOverviewResponse,
  CleaningPreviewResponse,
  DatasetSessionState,
} from "../types/dataset";
import type { GameId } from "../config/games";
import {
  API_BASE_URL,
  buildApiUrl,
  DEFAULT_REQUEST_TIMEOUT_MS,
} from "../config/apiConfig";

export { API_BASE_URL, buildApiUrl };

export function getAuthSessionHeader(): Record<string, string> {
  // Authentication uses HttpOnly cookies (credentials: "include"); never read sensitive tokens from localStorage.
  return API_BASE_URL === "" ? { "X-FM-Same-Origin": "1" } : {};
}

const BOOTSTRAP_BYPASS_PREFIXES = [
  "/api/auth/status",
  "/api/auth/refresh",
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/verify-email",
  "/api/auth/resend-code",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/auth/2fa/login-verify",
  "/api/auth/guest",
  "/api/auth/logout",
  "/api/health",
];

let bootstrapWaiterFn: (() => Promise<void>) | null = null;

export function registerAuthBootstrapWaiter(waiter: (() => Promise<void>) | null): void {
  bootstrapWaiterFn = waiter;
}

async function waitForAuthBootstrap(path: string): Promise<void> {
  if (!bootstrapWaiterFn) return;
  if (BOOTSTRAP_BYPASS_PREFIXES.some((prefix) => path.startsWith(prefix))) return;
  await bootstrapWaiterFn();
}

type RefreshOutcome = "ok" | "unauthenticated" | "transient_error";

let pendingRefreshPromise: Promise<RefreshOutcome> | null = null;

async function attemptCookieRefresh(): Promise<RefreshOutcome> {
  if (pendingRefreshPromise) {
    return pendingRefreshPromise;
  }
  pendingRefreshPromise = (async (): Promise<RefreshOutcome> => {
    try {
      const res = await fetch(buildApiUrl("/api/auth/refresh"), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...getAuthSessionHeader(),
        },
      });
      if (res.ok) return "ok";
      if (res.status === 401 || res.status === 403) return "unauthenticated";
      return "transient_error";
    } catch {
      return "transient_error";
    } finally {
      pendingRefreshPromise = null;
    }
  })();
  return pendingRefreshPromise;
}

export interface ApiErrorPayload {
  detail?: string;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  init?: RequestInit,
  _retried = false
): Promise<T> {
  await waitForAuthBootstrap(path);

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DEFAULT_REQUEST_TIMEOUT_MS);

  const callerSignal = init?.signal;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      globalThis.clearTimeout(timeoutId);
      throw new DOMException("Aborted", "AbortError");
    }
    callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      ...init,
      credentials: "include",
      signal: controller.signal,
      headers: {
        ...getAuthSessionHeader(),
        ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(init?.headers ?? {}),
      },
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      if (timedOut) {
        throw new ApiError(408, "Request timed out while contacting the FRAGMETRICS backend API.");
      }
      throw err;
    }
    const targetLabel = API_BASE_URL || (typeof window !== "undefined" ? window.location.origin : "backend API");
    throw new ApiError(
      0,
      `Unable to reach the FRAGMETRICS backend API (${targetLabel}). Verify network connectivity or backend status.`
    );
  } finally {
    globalThis.clearTimeout(timeoutId);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }

  const rawBody = await response.text();
  let parsed: unknown = null;
  if (rawBody) {
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const detail =
      parsed && typeof parsed === "object" && "detail" in parsed
        ? String((parsed as ApiErrorPayload).detail ?? "")
        : "";
    if (
      response.status === 401 &&
      !_retried &&
      path !== "/api/auth/refresh" &&
      path !== "/api/auth/login" &&
      path !== "/api/auth/2fa/login-verify" &&
      (detail.toLowerCase().includes("session") || !detail)
    ) {
      const refreshOutcome = await attemptCookieRefresh();
      if (refreshOutcome === "ok") {
        return apiRequest<T>(path, init, true);
      }
      if (refreshOutcome === "transient_error") {
        throw new ApiError(
          503,
          "Temporary connection error while refreshing authentication session. Please retry."
        );
      }
    }
    throw new ApiError(
      response.status,
      detail || `Request failed (${response.status})`
    );
  }

  if (parsed === null) {
    throw new ApiError(
      response.status,
      `Invalid response format returned by server (HTTP ${response.status}).`
    );
  }

  return parsed as T;
}

export interface PostgresStatus {
  configured: boolean;
  connected: boolean;
  schema_applied: boolean;
  message: string;
}

export interface AuthStorageInfo {
  backend: "postgresql" | "local_sqlite" | "ephemeral_serverless_sqlite" | string;
  persistent: boolean;
  database_url_configured: boolean;
  auth_secret_configured: boolean;
  missing_config: string[];
  notice: string;
}

export interface HealthStatus {
  status: string;
  service: string;
  version: string;
  game_scope?: string;
  providers_configured: Record<string, boolean>;
  postgres?: PostgresStatus;
  auth_storage?: AuthStorageInfo;
}

export interface CanonicalFieldDef {
  name: string;
  domain: string;
  expected_type: string;
  description: string;
  non_negative: boolean;
}

export function fetchHealth(): Promise<HealthStatus> {
  return apiRequest<HealthStatus>("/api/health");
}

export function fetchCanonicalFields(): Promise<{ fields: CanonicalFieldDef[] }> {
  return apiRequest<{ fields: CanonicalFieldDef[] }>("/api/datasets/canonical-fields");
}

export function getBlankTemplateUrl(gameId: GameId): string {
  return buildApiUrl(`/api/datasets/template/${encodeURIComponent(gameId)}`);
}

export function fetchPostgresStatus(): Promise<PostgresStatus> {
  return apiRequest<PostgresStatus>("/api/datasets/postgres/status");
}

export function runPostgresMigrations(): Promise<{ applied: boolean; version?: string }> {
  return apiRequest("/api/datasets/postgres/migrate", { method: "POST" });
}

export interface OwnedDatasetSummary {
  dataset_id: string;
  filename: string;
  row_count: number;
  column_count: number;
  confirmed_grain: string;
  processing_status: string;
  uploaded_at?: string;
  is_guest?: boolean;
  postgres_persisted?: boolean;
  storage: string;
}

export function fetchMyDatasets(): Promise<{
  owner_email: string | null;
  is_guest: boolean;
  datasets: OwnedDatasetSummary[];
  postgres_datasets: OwnedDatasetSummary[];
  postgres: PostgresStatus;
}> {
  return apiRequest("/api/datasets/my");
}

export function fetchDatasetState(datasetId: string): Promise<DatasetSessionState> {
  return apiRequest<DatasetSessionState>(`/api/datasets/${datasetId}`);
}

export function loadDemoDataset(): Promise<DatasetSessionState> {
  return apiRequest<DatasetSessionState>("/api/datasets/demo", { method: "POST" });
}

export function deleteDatasetSession(datasetId: string): Promise<{ deleted: boolean; dataset_id: string }> {
  return apiRequest(`/api/datasets/${datasetId}`, { method: "DELETE" });
}

export async function uploadDatasetFileWithProgress(
  file: File,
  onProgress?: (pct: number) => void,
  sheetName?: string,
  gameId: GameId = "valorant",
  _retried = false
): Promise<DatasetSessionState> {
  await waitForAuthBootstrap("/api/datasets/upload");

  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    const qs = new URLSearchParams();
    if (sheetName) qs.set("sheet_name", sheetName);
    if (gameId) qs.set("game_id", gameId);
    const query = qs.toString() ? `?${qs.toString()}` : "";

    const xhr = new XMLHttpRequest();
    xhr.open("POST", buildApiUrl(`/api/datasets/upload${query}`));
    xhr.withCredentials = true;
    xhr.timeout = 60_000;
    const authHeaders = getAuthSessionHeader();
    Object.entries(authHeaders).forEach(([k, v]) => xhr.setRequestHeader(k, v));

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      let parsed: any = null;
      try {
        parsed = JSON.parse(xhr.responseText);
      } catch {
        parsed = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && parsed) {
        resolve(parsed as DatasetSessionState);
        return;
      }
      const detail = parsed?.detail ? String(parsed.detail) : "";
      if (
        xhr.status === 401 &&
        !_retried &&
        (detail.toLowerCase().includes("session") || !detail)
      ) {
        void attemptCookieRefresh().then((outcome) => {
          if (outcome === "ok") {
            uploadDatasetFileWithProgress(file, onProgress, sheetName, gameId, true)
              .then(resolve)
              .catch(reject);
          } else if (outcome === "transient_error") {
            reject(
              new ApiError(
                503,
                "Temporary connection error while refreshing authentication session. Please retry."
              )
            );
          } else {
            reject(new ApiError(xhr.status, detail || `Upload failed (${xhr.status})`));
          }
        });
        return;
      }
      reject(new ApiError(xhr.status, detail || `Upload failed (${xhr.status})`));
    };
    xhr.ontimeout = () =>
      reject(new ApiError(408, "Dataset upload timed out. Verify file size and network connection."));
    xhr.onerror = () =>
      reject(new Error(`Network error while uploading dataset to ${API_BASE_URL}.`));
    xhr.send(form);
  });
}

export function selectExcelSheet(
  datasetId: string,
  sheetName: string
): Promise<DatasetSessionState> {
  return apiRequest<DatasetSessionState>(
    `/api/datasets/${datasetId}/select-sheet?sheet_name=${encodeURIComponent(sheetName)}`,
    { method: "POST" }
  );
}

export function updateDatasetMapping(
  datasetId: string,
  payload: {
    confirmed_game: string;
    confirmed_grain: string;
    confirmed_mappings: Record<string, string | null>;
    role_overrides?: Record<string, string | null>;
    headshot_denominator?: string | null;
    duration_unit?: string | null;
  }
): Promise<DatasetSessionState> {
  return apiRequest<DatasetSessionState>(`/api/datasets/${datasetId}/mapping`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function previewDatasetCleaning(
  datasetId: string,
  options: { drop_duplicates: boolean; coerce_negatives_to_nan: boolean }
): Promise<CleaningPreviewResponse> {
  return apiRequest<CleaningPreviewResponse>(`/api/datasets/${datasetId}/cleaning-preview`, {
    method: "POST",
    body: JSON.stringify(options),
  });
}

export function processDataset(
  datasetId: string,
  options: { drop_duplicates: boolean; coerce_negatives_to_nan: boolean; persist_to_postgres?: boolean }
): Promise<DatasetSessionState> {
  return apiRequest<DatasetSessionState>(`/api/datasets/${datasetId}/process`, {
    method: "POST",
    body: JSON.stringify(options),
  });
}

export function queryDatasetAnalytics(
  datasetId: string,
  payload: {
    game_id?: string | null;
    filters?: Record<string, string[]>;
    date_from?: string | null;
    date_to?: string | null;
  },
  signal?: AbortSignal
): Promise<AnalyticsOverviewResponse> {
  return apiRequest<AnalyticsOverviewResponse>(`/api/analytics/${datasetId}/query`, {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export async function downloadDatasetExport(
  datasetId: string,
  fmt: "csv" | "xlsx" | "pdf" | "quality_json" | "pipeline_json" | "mapping" | "summary",
  fallbackName: string,
  _retried = false
): Promise<void> {
  await waitForAuthBootstrap(`/api/datasets/${datasetId}/export/${fmt}`);
  let response: Response;
  try {
    response = await fetch(buildApiUrl(`/api/datasets/${datasetId}/export/${fmt}`), {
      credentials: "include",
      headers: getAuthSessionHeader(),
    });
  } catch {
    throw new ApiError(0, `Unable to reach export endpoint on ${API_BASE_URL}.`);
  }
  if (!response.ok) {
    let detail = "";
    try {
      const err = (await response.json()) as ApiErrorPayload;
      if (err?.detail) detail = err.detail;
    } catch {
      // ignore
    }
    if (
      response.status === 401 &&
      !_retried &&
      (detail.toLowerCase().includes("session") || !detail)
    ) {
      const refreshOutcome = await attemptCookieRefresh();
      if (refreshOutcome === "ok") {
        return downloadDatasetExport(datasetId, fmt, fallbackName, true);
      }
      if (refreshOutcome === "transient_error") {
        throw new ApiError(
          503,
          "Temporary connection error while refreshing authentication session. Please retry."
        );
      }
    }
    throw new ApiError(response.status, detail || `Export failed (${response.status})`);
  }
  const blob = await response.blob();
  const disp = response.headers.get("Content-Disposition") ?? "";
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ================= VCT REGION EXPLORER & CHAMPIONSHIP HISTORY API ================= */
export interface VctPartnerTeam {
  team_id: string;
  team_name: string;
  team_abbreviation: string;
  official_logo: string;
  official_team_url: string;
  source_url: string;
  last_verified: string;
}

export interface VctRegionGroup {
  region_id: "americas" | "cn" | "emea" | "pacific";
  region_name: string;
  region_short: string;
  accent_color: string;
  teams: VctPartnerTeam[];
}

export interface ChampionshipWinnerRecord {
  id: string;
  game_id: string;
  circuit: string;
  year: number;
  competition_name: string;
  winning_team_id: string;
  winning_team_name: string;
  team_logo_url: string | null;
  region: string;
  level: "Regional" | "International" | "World Championship";
  final_result: string;
  source_url: string;
  last_verified: string;
}

export function fetchVctRegions(
  signal?: AbortSignal
): Promise<{ directory_source_url: string; regions: VctRegionGroup[] }> {
  return apiRequest("/api/vct/regions", { signal });
}

export function fetchVctChampionships(
  params: { region?: string; year?: string; level?: string },
  signal?: AbortSignal
): Promise<{
  game_id: string;
  circuit: string;
  regions: string[];
  years: number[];
  champions: ChampionshipWinnerRecord[];
  champions_status: string;
}> {
  const qs = new URLSearchParams();
  if (params.region) qs.set("region", params.region);
  if (params.year) qs.set("year", params.year);
  if (params.level) qs.set("level", params.level);
  const qStr = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest(`/api/vct/championships${qStr}`, { signal });
}

/* ================= EMAIL AUTH & GUEST MODE API ================= */
export interface AuthSessionInfo {
  session_id?: string | null;
  mode: "guest" | "authenticated";
  email: string | null;
  display_name: string;
  email_verified: boolean;
  two_factor_enabled?: boolean;
  recovery_codes_remaining?: number;
  expires_at?: number;
  created_at?: string;
}

export interface AuthStatusResponse {
  smtp_configured: boolean;
  app_env: string;
  dev_verification_available: boolean;
  auth_storage?: AuthStorageInfo;
  session_expired?: boolean;
  email_delivery_notice: string;
  session: AuthSessionInfo | null;
}

export interface VerificationChallengeResponse {
  status: string;
  email: string;
  delivery_status: "email_sent" | "smtp_not_configured";
  delivery_notice: string;
  dev_only_verification_code?: string | null;
}

export function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiRequest("/api/auth/status");
}

export function registerAccount(payload: {
  email: string;
  password: string;
  confirm_password: string;
}): Promise<VerificationChallengeResponse> {
  return apiRequest("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function verifyEmailCode(payload: {
  email: string;
  code: string;
}): Promise<{ session_token: string; session: AuthSessionInfo }> {
  return apiRequest("/api/auth/verify-email", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function resendVerificationCode(email: string): Promise<VerificationChallengeResponse> {
  return apiRequest("/api/auth/resend-code", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export type LoginResponse =
  | { status?: "authenticated"; session_token: string; session: AuthSessionInfo }
  | { status: "two_factor_required"; challenge_token: string; email: string; message: string };

export function loginWithEmail(payload: {
  email: string;
  password: string;
  totp_code?: string;
}): Promise<LoginResponse> {
  return apiRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function verifyTwoFactorLogin(payload: {
  challenge_token: string;
  code: string;
}): Promise<{ session_token: string; session: AuthSessionInfo }> {
  return apiRequest("/api/auth/2fa/login-verify", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function forgotPassword(email: string): Promise<VerificationChallengeResponse> {
  return apiRequest("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function resetPassword(payload: {
  email: string;
  code: string;
  new_password: string;
  confirm_password: string;
}): Promise<{ status: string; message: string }> {
  return apiRequest("/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function startGuestSession(): Promise<{
  session_token: string;
  session: AuthSessionInfo;
}> {
  return apiRequest("/api/auth/guest", { method: "POST" });
}

export function logoutAuthSession(): Promise<{ status: string }> {
  return apiRequest("/api/auth/logout", {
    method: "POST",
  });
}

/* ================= ACCOUNT SECURITY & USER SETTINGS API ================= */
export interface ActiveSessionRecord {
  session_id: string;
  user_agent: string;
  created_at: string;
  last_seen_at: string;
  expires_at: number;
  is_current: boolean;
}

export interface UserPreferencesPayload {
  default_dashboard: string;
  default_date_range: "7d" | "30d" | "90d" | "all";
  visible_metric_cards: {
    average_kd: boolean;
    best_agent: boolean;
    best_map: boolean;
    matches_win_rate: boolean;
    overall_kda: boolean;
    avg_kills_damage_hs: boolean;
  };
  default_export_format: "csv" | "xlsx" | "pdf";
  notifications: {
    email_notifications: boolean;
    dataset_processing_alerts: boolean;
    weekly_performance_summaries: boolean;
    account_security_alerts: boolean;
  };
}

export interface PreferencesResponse {
  scope: "account" | "guest_temporary";
  persisted: boolean;
  storage: string;
  preferences: UserPreferencesPayload;
}

export interface TwoFactorSetupResponse {
  enabled: boolean;
  pending_verification: boolean;
  secret: string;
  otpauth_uri: string;
  qr_code_data_url: string;
  message: string;
}

export function setupTwoFactor(): Promise<TwoFactorSetupResponse> {
  return apiRequest("/api/auth/2fa/setup", {
    method: "POST",
    headers: getAuthSessionHeader(),
  });
}

export function regenerateTwoFactorSetup(password?: string): Promise<TwoFactorSetupResponse> {
  return apiRequest("/api/auth/2fa/regenerate-setup", {
    method: "POST",
    headers: getAuthSessionHeader(),
    body: JSON.stringify(password ? { password } : {}),
  });
}

export function enableTwoFactor(code: string): Promise<{
  enabled: boolean;
  recovery_codes?: string[] | null;
  recovery_codes_remaining?: number;
  message: string;
  security_alert?: { attempted: boolean; sent: boolean; detail: string };
}> {
  return apiRequest("/api/auth/2fa/enable", {
    method: "POST",
    headers: getAuthSessionHeader(),
    body: JSON.stringify({ code }),
  });
}

export function regenerateRecoveryCodes(password: string): Promise<{
  recovery_codes: string[];
  recovery_codes_remaining: number;
  message: string;
  security_alert?: { attempted: boolean; sent: boolean; detail: string };
}> {
  return apiRequest("/api/auth/2fa/recovery-codes/regenerate", {
    method: "POST",
    headers: getAuthSessionHeader(),
    body: JSON.stringify({ password }),
  });
}

export function disableTwoFactor(
  password: string,
  code: string
): Promise<{
  enabled: boolean;
  recovery_codes_remaining?: number;
  message: string;
  security_alert?: { attempted: boolean; sent: boolean; detail: string };
}> {
  return apiRequest("/api/auth/2fa/disable", {
    method: "POST",
    headers: getAuthSessionHeader(),
    body: JSON.stringify({ password, code }),
  });
}

export function fetchActiveSessions(): Promise<{ sessions: ActiveSessionRecord[] }> {
  return apiRequest("/api/auth/sessions", {
    headers: getAuthSessionHeader(),
  });
}

export function revokeSessionById(sessionId: string): Promise<{
  status: string;
  session_id: string;
  logged_out_current: boolean;
}> {
  return apiRequest(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    headers: getAuthSessionHeader(),
  });
}

export function revokeOtherSessions(): Promise<{
  status: string;
  revoked_count: number;
  message: string;
  security_alert?: { attempted: boolean; sent: boolean; detail: string };
}> {
  return apiRequest("/api/auth/sessions/revoke-others", {
    method: "POST",
    headers: getAuthSessionHeader(),
  });
}

export function fetchUserPreferences(): Promise<PreferencesResponse> {
  return apiRequest("/api/settings/preferences", {
    headers: getAuthSessionHeader(),
  });
}

export function saveUserPreferences(
  prefs: UserPreferencesPayload
): Promise<PreferencesResponse> {
  return apiRequest("/api/settings/preferences", {
    method: "PUT",
    headers: getAuthSessionHeader(),
    body: JSON.stringify(prefs),
  });
}

export function submitSupportReport(payload: {
  category: "bug" | "support";
  subject: string;
  message: string;
}): Promise<{ delivered: boolean; message: string }> {
  return apiRequest("/api/settings/support", {
    method: "POST",
    headers: getAuthSessionHeader(),
    body: JSON.stringify(payload),
  });
}
