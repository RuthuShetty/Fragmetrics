/**
 * Centralised FRAGMETRICS Backend API Configuration.
 *
 * - Production builds default to https://fragmetrics-api.vercel.app (or VITE_API_BASE_URL when set).
 * - Local development defaults to http://localhost:8000 (or http://127.0.0.1:8000 when served on 127.0.0.1).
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
  if (configured) {
    return configured;
  }

  if (import.meta.env.DEV) {
    if (typeof window !== "undefined" && window.location.hostname === "127.0.0.1") {
      return "http://127.0.0.1:8000";
    }
    return LOCAL_DEV_API_URL;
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
