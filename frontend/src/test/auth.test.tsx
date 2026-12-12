import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { PasswordInput } from "../components/PasswordInput";
import { AuthProvider, useAuth } from "../state/AuthContext";

function AuthProbe() {
  const { session, initializing, sessionExpired, logout } = useAuth();
  return (
    <div>
      <span data-testid="init">{String(initializing)}</span>
      <span data-testid="mode">{session?.mode ?? "loading"}</span>
      <span data-testid="email">{session?.email ?? "none"}</span>
      <span data-testid="expired">{String(sessionExpired)}</span>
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

  it("starts in initializing state without classifying user as guest, restores authenticated session from cookies, and clears only on explicit logout", async () => {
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
        new Response(JSON.stringify({ status: "logged_out" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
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

    // Verify credentials: "include" was used
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");

    fireEvent.click(screen.getByText("logout-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("guest");
    });
  });
});
