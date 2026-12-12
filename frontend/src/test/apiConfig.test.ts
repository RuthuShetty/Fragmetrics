import { describe, expect, it } from "vitest";
import {
  buildApiUrl,
  LOCAL_DEV_API_URL,
  normaliseApiBaseUrl,
  PRODUCTION_API_URL,
} from "../config/apiConfig";

describe("Centralised API configuration", () => {
  it("defines expected production and local dev origins and normalises suffixes", () => {
    expect(PRODUCTION_API_URL).toBe("https://fragmetrics-api.vercel.app");
    expect(LOCAL_DEV_API_URL).toBe("http://localhost:8000");
    expect(normaliseApiBaseUrl("https://fragmetrics-api.vercel.app/")).toBe(
      "https://fragmetrics-api.vercel.app"
    );
    expect(normaliseApiBaseUrl("https://fragmetrics-api.vercel.app/api/")).toBe(
      "https://fragmetrics-api.vercel.app"
    );
  });

  it("prevents duplicated /api/api/ paths and builds consistent URLs", () => {
    const built = buildApiUrl("/api/api/vct/regions");
    expect(built).toMatch(/\/api\/vct\/regions$/);
    expect(built).not.toContain("/api/api/");

    const single = buildApiUrl("api/vct/championships");
    expect(single).toMatch(/\/api\/vct\/championships$/);
    expect(single).not.toContain("/api/api/");

    expect(buildApiUrl("https://fragmetrics-api.vercel.app/api/health")).toBe(
      "https://fragmetrics-api.vercel.app/api/health"
    );
  });
});
