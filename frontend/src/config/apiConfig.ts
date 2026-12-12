/**
 * Centralised FRAGMETRICS Backend API Configuration.
 *
 * - Production builds default to https://fragmetrics-api.vercel.app (or VITE_API_BASE_URL when set).
 * - On Vercel browser hosts (*.vercel.app), requests use same-origin `/api/*` rewritten to fragmetrics-api
 *   so HttpOnly authentication cookies remain first-party across all browsers.
 * - Local Vite browser dev uses same-origin `/api/*` via Vite proxy to http://127.0.0.1:8000.
 * - Normalises trailing slashes and strips accidental trailing `/api` to prevent `/api/api/...` duplication.
 */

export const PRODUCTION_API_URL = "https://fragmetrics-api.vercel.app";
export const LOCAL_DEV_API_URL = "http://localhost:8000";
export const DEFAULT_REQUEST_TIMEOUT_MS = 25_000;

export function normaliseApiBaseUrl(rawUrl: string): string {
  let cleaned = rawUrl.trim();
  while (cleaned.endsWith("/")) {
    cleaned = cleaned.slice(0, -1);
  }
  if (cleaned.toLowerCase().endsWith("/api")) {
    cleaned = cleaned.slice(0, -4);
  }
  return cleaned;
}

export function resolveApiBaseUrl(): string {
  const configured = normaliseApiBaseUrl(String(import.meta.env.VITE_API_BASE_URL ?? ""));

  const isRealBrowser =
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    !navigator.userAgent?.includes("jsdom");

  if (import.meta.env.DEV) {
    if (isRealBrowser) {
      return "";
    }
    return configured || LOCAL_DEV_API_URL;
  }

  // On Vercel deployments, always prefer same-origin `/api/*` rewrite even if VITE_API_BASE_URL points to PRODUCTION_API_URL,
  // ensuring HttpOnly auth cookies remain first-party across strict browser cookie policies.
  if (isRealBrowser && window.location.hostname.endsWith(".vercel.app")) {
    if (!configured || configured === PRODUCTION_API_URL) {
      return "";
    }
  }

  if (configured) {
    return configured;
  }

  return PRODUCTION_API_URL;
}

export const API_BASE_URL = resolveApiBaseUrl();

export function buildApiUrl(path: string): string {
  const trimmed = path.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  let cleanPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  while (cleanPath.startsWith("/api/api/")) {
    cleanPath = cleanPath.slice(4);
  }
  if (cleanPath === "/api/api") {
    cleanPath = "/api";
  }
  return `${API_BASE_URL}${cleanPath}`;
}
