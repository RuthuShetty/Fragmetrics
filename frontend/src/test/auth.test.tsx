import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { PasswordInput } from "../components/PasswordInput";
import { AuthProvider, useAuth } from "../state/AuthContext";
import { apiRequest, uploadDatasetFileWithProgress } from "../services/api";

function AuthProbe() {
  const { session, initializing, sessionExpired, continueAsGuest, logout, refreshStatus } = useAuth();
  return (
    <div>
      <span data-testid="init">{String(initializing)}</span>
      <span data-testid="mode">{session?.mode ?? (initializing ? "loading" : "unauthenticated")}</span>
      <span data-testid="email">{session?.email ?? "none"}</span>
      <span data-testid="expired">{String(sessionExpired)}</span>
      <button onClick={() => void continueAsGuest()}>guest-btn</button>
      <button onClick={() => void refreshStatus()}>refresh-btn</button>
      <button onClick={() => void logout()}>logout-btn</button>
    </div>
  );
}

describe("PasswordInput & AuthContext session persistence", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("toggles password visibility without altering entered text", () => {
    render(<PasswordInput placeholder="Secret input" defaultValue="Valorant123!" />);
    const input = screen.getByPlaceholderText("Secret input") as HTMLInputElement;
    expect(input.type).toBe("password");
    expect(input.value).toBe("Valorant123!");

    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input.type).toBe("text");
    expect(input.value).toBe("Valorant123!");

    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input.type).toBe("password");
    expect(input.value).toBe("Valorant123!");
  });

  it("starts in initializing state without classifying user as guest, restores authenticated session from cookies, preserves auth during transient 503 failure, and clears only on explicit logout", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            smtp_configured: true,
            app_env: "production",
            dev_verification_available: false,
            session_expired: false,
            email_delivery_notice: "SMTP email delivery is configured.",
            session: {
              mode: "authenticated",
              email: "agent@valorant.gg",
              display_name: "agent",
              email_verified: true,
              two_factor_enabled: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Temporary DB unavailable" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "logged_out" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            session: {
              session_id: "g123",
              mode: "guest",
              email: null,
              display_name: "Guest Analyst",
              email_verified: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    // Before status resolves, must be initializing=true and NOT prematurely "guest"
    expect(screen.getByTestId("init")).toHaveTextContent("true");
    expect(screen.getByTestId("mode")).toHaveTextContent("loading");

    await waitFor(() => {
      expect(screen.getByTestId("init")).toHaveTextContent("false");
    });
    expect(screen.getByTestId("mode")).toHaveTextContent("authenticated");
    expect(screen.getByTestId("email")).toHaveTextContent("agent@valorant.gg");
    if (typeof globalThis.localStorage?.getItem === "function") {
      expect(globalThis.localStorage.getItem("fragmetrics_auth_token")).toBeNull();
    }
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");

    // Transient 503 on background refresh must NOT log out the authenticated user
    fireEvent.click(screen.getByText("refresh-btn"));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByTestId("mode")).toHaveTextContent("authenticated");
    expect(screen.getByTestId("email")).toHaveTextContent("agent@valorant.gg");

    fireEvent.click(screen.getByText("logout-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("unauthenticated");
    });

    fireEvent.click(screen.getByText("guest-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("guest");
    });
  });

  it("blocks protected requests until auth bootstrap finishes and deduplicates simultaneous 401 refresh calls", async () => {
    let resolveBootstrap!: (value: Response) => void;
    const bootstrapDeferred = new Promise<Response>((res) => {
      resolveBootstrap = res;
    });

    const calledUrls: string[] = [];
    let attemptCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(url);
      if (url.endsWith("/api/auth/status")) {
        return bootstrapDeferred;
      }
      if (url.endsWith("/api/auth/refresh")) {
        return Promise.resolve(
          new Response(JSON.stringify({ session: { mode: "authenticated" } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      attemptCount += 1;
      if (attemptCount <= 3) {
        return Promise.resolve(
          new Response(JSON.stringify({ detail: "Authenticated account session required." }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, url }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    // Fire 3 simultaneous protected requests BEFORE bootstrap resolves
    const p1 = apiRequest<{ ok: boolean }>("/api/auth/sessions");
    const p2 = apiRequest<{ ok: boolean }>("/api/settings/preferences");
    const p3 = apiRequest<{ ok: boolean }>("/api/datasets/my");

    // Protected endpoints must NOT fire until /api/auth/status completes
    await new Promise((r) => setTimeout(r, 20));
    expect(calledUrls.filter((u) => !u.endsWith("/api/auth/status"))).toHaveLength(0);

    resolveBootstrap(
      new Response(
        JSON.stringify({
          smtp_configured: true,
          app_env: "production",
          dev_verification_available: false,
          session: {
            mode: "authenticated",
            email: "agent@valorant.gg",
            display_name: "agent",
            email_verified: true,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const results = await Promise.all([p1, p2, p3]);
    expect(results.every((r) => r.ok)).toBe(true);
    // All 3 simultaneous 401s shared exactly ONE /api/auth/refresh rotation
    expect(calledUrls.filter((u) => u.endsWith("/api/auth/refresh"))).toHaveLength(1);
  });

  it("refreshes session and retries XHR upload on 401 Session expired", async () => {
    let uploadAttempts = 0;
    let refreshCalled = 0;
    let capturedWithCredentials = false;

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/auth/refresh")) {
        refreshCalled += 1;
        return Promise.resolve(
          new Response(JSON.stringify({ session: { mode: "authenticated" } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    });

    class FakeXHR {
      withCredentials = false;
      timeout = 0;
      status = 0;
      responseText = "";
      upload: { onprogress?: (ev: ProgressEvent) => void } = {};
      onload: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      onerror: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      send() {
        capturedWithCredentials = this.withCredentials;
        uploadAttempts += 1;
        if (uploadAttempts === 1) {
          this.status = 401;
          this.responseText = JSON.stringify({ detail: "Session expired. Please refresh or sign in again." });
        } else {
          this.status = 200;
          this.responseText = JSON.stringify({ dataset_id: "ds-retried", filename: "test.csv" });
        }
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal("XMLHttpRequest", FakeXHR);
    try {
      const file = new File(["match_id,kills,deaths\nM1,10,5\n"], "test.csv", { type: "text/csv" });
      const res = await uploadDatasetFileWithProgress(file);
      expect(res.dataset_id).toBe("ds-retried");
      expect(capturedWithCredentials).toBe(true);
      expect(uploadAttempts).toBe(2);
      expect(refreshCalled).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
