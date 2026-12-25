import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  KeyRound,
  LogIn,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { FragmetricsLogo, GameLogo } from "../components/GameEmblem";
import { PasswordInput } from "../components/PasswordInput";
import { useAuth } from "../state/AuthContext";
import { ApiError, type VerificationChallengeResponse } from "../services/api";

type AuthView = "signin" | "signup" | "verify" | "forgot" | "reset";

export default function LoginPage() {
  const {
    session,
    statusMeta,
    sessionExpired,
    loading,
    initializing,
    continueAsGuest,
    register,
    verifyEmail,
    resendCode,
    login,
    completeTwoFactorLogin,
    requestPasswordReset,
    confirmPasswordReset,
    logout,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const rawNext =
    searchParams.get("next") ??
    ((location.state as { from?: string } | null)?.from ?? null);
  const redirectTarget =
    rawNext && rawNext.startsWith("/app") ? rawNext : "/app/personal-analytics";

  const [view, setView] = useState<AuthView>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [twoFaChallengeToken, setTwoFaChallengeToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [challenge, setChallenge] = useState<VerificationChallengeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const resetMessages = () => {
    setError(null);
    setNotice(null);
  };

  const handleGuest = async () => {
    resetMessages();
    await continueAsGuest();
    navigate(redirectTarget, { replace: true });
  };

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (twoFaChallengeToken) {
      if (!totpCode.trim()) {
        setError("Enter your 6-digit authenticator code or a backup recovery code.");
        return;
      }
      try {
        await completeTwoFactorLogin(twoFaChallengeToken, totpCode.trim());
        setTwoFaChallengeToken(null);
        setTotpCode("");
        setNotice("Signed in successfully.");
        navigate(redirectTarget, { replace: true });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Two-factor verification failed.");
      }
      return;
    }

    if (!email.trim() || !password) {
      setError("Enter both your email address and password.");
      return;
    }
    try {
      const result = await login(email.trim(), password);
      if (result.twoFactorRequired && result.challengeToken) {
        setTwoFaChallengeToken(result.challengeToken);
        setTotpCode("");
        setNotice(result.message ?? "Enter your 6-digit authenticator code.");
        return;
      }
      setTwoFaChallengeToken(null);
      setTotpCode("");
      setNotice("Signed in successfully.");
      navigate(redirectTarget, { replace: true });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 403) {
        setError(err.message);
        setView("verify");
        return;
      }
      setError(err instanceof Error ? err.message : "Sign in failed.");
    }
  };

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim() || !password || !confirmPassword) {
      setError("Complete email, password, and confirm password.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    try {
      const res = await register(email.trim(), password, confirmPassword);
      setChallenge(res);
      setEmail(res.email);
      setCode("");
      setView("verify");
      setNotice(res.delivery_notice);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Account creation failed.");
    }
  };

  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim() || code.trim().length !== 6) {
      setError("Enter your email and the 6-digit verification code.");
      return;
    }
    try {
      await verifyEmail(email.trim(), code.trim());
      setChallenge(null);
      setNotice("Email verified and signed in.");
      navigate(redirectTarget, { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    }
  };

  const handleResend = async () => {
    resetMessages();
    if (!email.trim()) {
      setError("Enter your registered email address first.");
      return;
    }
    try {
      const res = await resendCode(email.trim());
      setChallenge(res);
      setNotice(res.delivery_notice);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to resend verification code.");
    }
  };

  const handleForgotRequest = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim()) {
      setError("Enter your account email address.");
      return;
    }
    try {
      const res = await requestPasswordReset(email.trim());
      setChallenge(res);
      setEmail(res.email);
      setCode("");
      setNotice(res.delivery_notice);
      setView("reset");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Password reset request failed.");
    }
  };

  const handleResetConfirm = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim() || code.trim().length !== 6 || !newPassword || !confirmPassword) {
      setError("Enter email, 6-digit reset code, new password, and confirm password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    try {
      const res = await confirmPasswordReset(email.trim(), code.trim(), newPassword, confirmPassword);
      setChallenge(null);
      setPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setCode("");
      setView("signin");
      setNotice(res.message);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Password reset failed.");
    }
  };

  return (
    <div className="fm-page" style={{ maxWidth: "940px", margin: "0 auto", padding: "24px 16px" }}>
      <header className="fm-page-banner">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
            marginBottom: "12px",
            paddingBottom: "10px",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <Link
            to="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "10px",
              color: "var(--text-primary)",
              fontWeight: 700,
              letterSpacing: "0.06em",
            }}
          >
            <FragmetricsLogo size={36} />
            <span className="display-font" style={{ fontSize: "16px" }}>
              FRAGMETRICS
            </span>
          </Link>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>
            EVERY FRAG COUNTS. EVERY STAT MATTERS.
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId="valorant" size={36} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              ACCOUNT ACCESS &amp; GUEST MODE // VALORANT
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 0", fontSize: "23px" }}>
              {session?.mode === "authenticated"
                ? "Authenticated FRAGMETRICS Session"
                : "Sign In, Create Account or Continue as Guest"}
            </h1>
          </div>
        </div>
      </header>

      {initializing ? (
        <section className="fm-panel" style={{ padding: "24px", textAlign: "center", fontSize: "13px", color: "var(--text-secondary)" }}>
          Restoring saved authentication session...
        </section>
      ) : session?.mode === "authenticated" ? (
        <section className="fm-panel" style={{ padding: "26px 24px", display: "grid", gap: "18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <ShieldCheck size={24} color="var(--status-good)" />
                <div>
                  <div className="mono" style={{ fontSize: "11px", color: "var(--status-good)", fontWeight: 600 }}>
                    SIGNED IN &amp; VERIFIED
                    {session.two_factor_enabled ? " // 2FA ACTIVE" : ""}
                  </div>
                  <div className="display-font" style={{ fontSize: "20px", fontWeight: 700, marginTop: "2px" }}>
                    {session.email ?? session.display_name}
                  </div>
                </div>
              </div>
              <span className="fm-tag">PERSISTENT SESSION</span>
            </div>

            <div style={{ fontSize: "13.5px", color: "var(--text-secondary)", lineHeight: 1.55 }}>
              Your account session is already active on this browser. Continue directly into the platform without re-entering credentials, or sign out to switch accounts.
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="fm-btn fm-btn-primary"
                style={{ padding: "11px 22px" }}
                onClick={() => navigate(redirectTarget)}
              >
                Navigate to Website
              </button>
              <button
                type="button"
                className="fm-btn"
                onClick={() => void logout()}
                disabled={loading}
              >
                Log Out
              </button>
            </div>
          </section>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 310px), 1fr))", gap: "14px" }}>
          {/* Primary Auth Panel: SIGN IN / CREATE ACCOUNT / VERIFY / RESET */}
          <section className="fm-panel" style={{ padding: "20px", display: "grid", gap: "14px", alignContent: "start" }}>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`fm-btn ${view === "signin" ? "is-selected" : ""}`}
                onClick={() => {
                  resetMessages();
                  setTwoFaChallengeToken(null);
                  setTotpCode("");
                  setView("signin");
                }}
              >
                <LogIn size={13} /> SIGN IN
              </button>
              <button
                type="button"
                className={`fm-btn ${view === "signup" || view === "verify" ? "is-selected" : ""}`}
                onClick={() => {
                  resetMessages();
                  setTwoFaChallengeToken(null);
                  setTotpCode("");
                  setView("signup");
                }}
              >
                <UserPlus size={13} /> CREATE ACCOUNT
              </button>
            </div>

            {statusMeta && !statusMeta.smtp_configured && (
              <div
                className="fm-panel-elevated"
                style={{
                  padding: "10px 12px",
                  borderLeft: "2px solid var(--status-warn)",
                  fontSize: "12px",
                  color: "var(--text-secondary)",
                  display: "flex",
                  gap: "8px",
                  alignItems: "flex-start",
                }}
              >
                <ShieldAlert size={15} color="var(--status-warn)" style={{ flexShrink: 0, marginTop: "2px" }} />
                <span>{statusMeta.email_delivery_notice}</span>
              </div>
            )}

            {sessionExpired && (
              <div
                role="alert"
                className="fm-panel-elevated"
                style={{
                  padding: "10px 12px",
                  borderLeft: "2px solid var(--status-warn)",
                  fontSize: "12px",
                  color: "var(--status-warn)",
                }}
              >
                Your previous session expired or was revoked. Please sign in again.
              </div>
            )}

            {statusMeta?.auth_storage && !statusMeta.auth_storage.persistent && (
              <div
                role="alert"
                className="fm-panel-elevated"
                style={{
                  padding: "10px 12px",
                  borderLeft: "2px solid var(--status-warn)",
                  fontSize: "12px",
                  color: "var(--text-secondary)",
                }}
              >
                {statusMeta.auth_storage.notice}
              </div>
            )}

            {view === "signin" && (
              <form onSubmit={handleSignIn} style={{ display: "grid", gap: "10px" }}>
                {!twoFaChallengeToken ? (
                  <>
                    <div>
                      <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                        EMAIL ADDRESS
                      </label>
                      <input
                        type="email"
                        className="fm-input"
                        required
                        placeholder="player@domain.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                        PASSWORD
                      </label>
                      <PasswordInput
                        required
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  </>
                ) : (
                  <div className="fm-panel-elevated" style={{ padding: "12px", display: "grid", gap: "10px", borderColor: "var(--game-primary)" }}>
                    <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)", fontWeight: 600 }}>
                      2FA VERIFICATION // {email}
                    </div>
                    <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                      Enter the 6-digit code from your authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password) or an unused single-use backup recovery code.
                    </div>
                    <input
                      type="text"
                      maxLength={12}
                      className="fm-input mono"
                      placeholder="123456 or XXXX-XXXX"
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      autoFocus
                      required
                    />
                    <button
                      type="button"
                      className="fm-btn"
                      style={{ justifySelf: "start", fontSize: "11px", padding: "4px 10px" }}
                      onClick={() => {
                        resetMessages();
                        setTwoFaChallengeToken(null);
                        setTotpCode("");
                      }}
                    >
                      Cancel &amp; Use Another Account
                    </button>
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="mono"
                    onClick={() => {
                      resetMessages();
                      setView("forgot");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      fontSize: "11px",
                      color: "var(--game-hover)",
                      cursor: "pointer",
                    }}
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    className="mono"
                    onClick={() => {
                      resetMessages();
                      setView("verify");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      fontSize: "11px",
                      color: "var(--text-muted)",
                      cursor: "pointer",
                    }}
                  >
                    Enter verification code
                  </button>
                </div>

                <button type="submit" className="fm-btn fm-btn-primary" disabled={loading}>
                  <LogIn size={14} />{" "}
                  {loading
                    ? "Verifying..."
                    : twoFaChallengeToken
                      ? "VERIFY 2FA & SIGN IN"
                      : "SIGN IN"}
                </button>
              </form>
            )}

            {view === "signup" && (
              <form onSubmit={handleCreateAccount} style={{ display: "grid", gap: "10px" }}>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    EMAIL ADDRESS
                  </label>
                  <input
                    type="email"
                    className="fm-input"
                    required
                    placeholder="player@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    PASSWORD (MIN 8 CHARS, LETTERS + NUMBERS)
                  </label>
                  <PasswordInput
                    required
                    minLength={8}
                    placeholder="Create a strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    CONFIRM PASSWORD
                  </label>
                  <PasswordInput
                    required
                    minLength={8}
                    placeholder="Confirm password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>

                <button type="submit" className="fm-btn fm-btn-primary" disabled={loading}>
                  <UserPlus size={14} /> {loading ? "Creating Account..." : "CREATE ACCOUNT"}
                </button>
              </form>
            )}

            {view === "verify" && (
              <form onSubmit={handleVerifyEmail} style={{ display: "grid", gap: "10px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
                  EMAIL VERIFICATION CODE (REQUIRED ONCE ON SIGN-UP)
                </div>

                {challenge?.dev_only_verification_code && (
                  <div
                    className="fm-panel-elevated"
                    style={{
                      padding: "10px 12px",
                      border: "1px solid var(--status-warn)",
                      fontSize: "12px",
                    }}
                  >
                    <div className="mono" style={{ fontSize: "10px", color: "var(--status-warn)" }}>
                      DEVELOPMENT-ONLY VERIFICATION CODE (SMTP NOT CONFIGURED — DISABLED IN PRODUCTION)
                    </div>
                    <div
                      className="mono"
                      data-testid="dev-verification-code"
                      style={{ fontSize: "18px", fontWeight: 700, marginTop: "4px", letterSpacing: "0.14em" }}
                    >
                      {challenge.dev_only_verification_code}
                    </div>
                  </div>
                )}

                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    REGISTERED EMAIL
                  </label>
                  <input
                    type="email"
                    className="fm-input"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    6-DIGIT VERIFICATION CODE
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    className="mono fm-input"
                    required
                    placeholder="123456"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button type="submit" className="fm-btn fm-btn-primary" disabled={loading}>
                    <MailCheck size={14} /> {loading ? "Verifying..." : "Verify Email"}
                  </button>
                  <button type="button" className="fm-btn" disabled={loading} onClick={handleResend}>
                    <RefreshCw size={13} /> Resend Code
                  </button>
                </div>
              </form>
            )}

            {view === "forgot" && (
              <form onSubmit={handleForgotRequest} style={{ display: "grid", gap: "10px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
                  RESET PASSWORD VIA EMAIL CODE
                </div>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    ACCOUNT EMAIL ADDRESS
                  </label>
                  <input
                    type="email"
                    className="fm-input"
                    required
                    placeholder="player@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button type="submit" className="fm-btn fm-btn-primary" disabled={loading}>
                    <KeyRound size={14} /> Request Reset Code
                  </button>
                  <button type="button" className="fm-btn" onClick={() => setView("signin")}>
                    Back to Sign In
                  </button>
                </div>
              </form>
            )}

            {view === "reset" && (
              <form onSubmit={handleResetConfirm} style={{ display: "grid", gap: "10px" }}>
                <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
                  ENTER RESET CODE &amp; NEW PASSWORD
                </div>

                {challenge?.dev_only_verification_code && (
                  <div
                    className="fm-panel-elevated"
                    style={{
                      padding: "10px 12px",
                      border: "1px solid var(--status-warn)",
                      fontSize: "12px",
                    }}
                  >
                    <div className="mono" style={{ fontSize: "10px", color: "var(--status-warn)" }}>
                      DEVELOPMENT-ONLY RESET CODE (SMTP NOT CONFIGURED — DISABLED IN PRODUCTION)
                    </div>
                    <div className="mono" style={{ fontSize: "18px", fontWeight: 700, marginTop: "4px", letterSpacing: "0.14em" }}>
                      {challenge.dev_only_verification_code}
                    </div>
                  </div>
                )}

                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    EMAIL ADDRESS
                  </label>
                  <input
                    type="email"
                    className="fm-input"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    6-DIGIT RESET CODE
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    className="mono fm-input"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    NEW PASSWORD
                  </label>
                  <PasswordInput
                    required
                    minLength={8}
                    placeholder="Enter new password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    CONFIRM NEW PASSWORD
                  </label>
                  <PasswordInput
                    required
                    minLength={8}
                    placeholder="Confirm new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
                <button type="submit" className="fm-btn fm-btn-primary" disabled={loading}>
                  <CheckCircle2 size={14} /> Update Password
                </button>
              </form>
            )}
          </section>

          {/* Guest Mode Card */}
          <section className="fm-panel" style={{ padding: "20px", display: "grid", gap: "12px", alignContent: "space-between" }}>
            <div style={{ display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="fm-tag">
                  <UserCheck size={12} color="var(--status-good)" /> INSTANT ACCESS
                </span>
              </div>
              <h2 className="display-font" style={{ margin: 0, fontSize: "18px" }}>
                Guest Mode
              </h2>
              <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.55 }}>
                Explore FRAGMETRICS immediately without creating an account: upload and inspect
                temporary VALORANT match datasets in Personal Analytics, trace the 9-stage Data
                Engineering Pipeline, inspect Performance Intelligence, and browse VCT Regions &amp;
                Championship History.
              </p>
            </div>

            <button
              type="button"
              className="fm-btn"
              disabled={loading}
              onClick={handleGuest}
              style={{ width: "100%", padding: "11px 16px" }}
            >
              CONTINUE AS GUEST
            </button>
          </section>
        </div>
      )}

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

      {session?.mode !== "authenticated" && (
        <section className="fm-panel" style={{ padding: "16px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <ShieldCheck size={16} color={session?.mode === "guest" ? "var(--status-good)" : "var(--text-muted)"} />
            <div>
              <div className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
                ACTIVE SESSION: {session ? session.mode.toUpperCase() : "NONE"}
              </div>
              <div style={{ fontSize: "13.5px", fontWeight: 600 }}>
                {session ? (session.email ?? session.display_name) : "Authentication required (Sign in or Continue as Guest)"}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
