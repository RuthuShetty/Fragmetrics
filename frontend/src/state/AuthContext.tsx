import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ApiError,
  fetchAuthStatus,
  forgotPassword,
  loginWithEmail,
  logoutAuthSession,
  registerAccount,
  registerAuthBootstrapWaiter,
  resendVerificationCode,
  resetPassword,
  startGuestSession,
  verifyEmailCode,
  verifyTwoFactorLogin,
  type AuthSessionInfo,
  type AuthStatusResponse,
  type VerificationChallengeResponse,
} from "../services/api";

const LEGACY_TOKEN_KEY = "fragmetrics_auth_token";

interface AuthContextValue {
  session: AuthSessionInfo | null;
  statusMeta: AuthStatusResponse | null;
  sessionExpired: boolean;
  loading: boolean;
  initializing: boolean;
  continueAsGuest: () => Promise<void>;
  register: (email: string, password: string, confirmPassword: string) => Promise<VerificationChallengeResponse>;
  verifyEmail: (email: string, code: string) => Promise<void>;
  resendCode: (email: string) => Promise<VerificationChallengeResponse>;
  login: (
    email: string,
    password: string,
    totpCode?: string
  ) => Promise<{ twoFactorRequired?: boolean; challengeToken?: string; message?: string }>;
  completeTwoFactorLogin: (challengeToken: string, code: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<VerificationChallengeResponse>;
  confirmPasswordReset: (
    email: string,
    code: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<{ status: string; message: string }>;
  logout: () => Promise<void>;
  refreshStatus: () => Promise<void>;
}

const GUEST_FALLBACK: AuthSessionInfo = {
  mode: "guest",
  email: null,
  display_name: "Guest Analyst",
  email_verified: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

function isTransientAuthFailure(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 0 || err.status >= 500;
  }
  return true;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [statusMeta, setStatusMeta] = useState<AuthStatusResponse | null>(null);
  const [session, setSession] = useState<AuthSessionInfo | null>(null);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState<boolean>(true);

  const inFlightStatusRef = useRef<Promise<void> | null>(null);
  const bootstrapPromiseRef = useRef<Promise<void> | null>(null);
  const bootstrapSettledRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    if (inFlightStatusRef.current) {
      return inFlightStatusRef.current;
    }

    const promise = (async () => {
      try {
        let st: AuthStatusResponse;
        try {
          st = await fetchAuthStatus();
        } catch (firstErr) {
          const isRealBrowser =
            typeof navigator !== "undefined" && !navigator.userAgent?.includes("jsdom");
          if (isRealBrowser && isTransientAuthFailure(firstErr)) {
            await new Promise((r) => window.setTimeout(r, 300));
            st = await fetchAuthStatus();
          } else {
            throw firstErr;
          }
        }
        setStatusMeta(st);
        if (st.session) {
          setSession(st.session);
          setSessionExpired(false);
        } else {
          setSession(GUEST_FALLBACK);
          setSessionExpired(Boolean(st.session_expired));
        }
      } catch {
        // On transient backend/network failure, preserve an already authenticated session rather than logging out.
        setSession((prev) => (prev?.mode === "authenticated" ? prev : GUEST_FALLBACK));
      } finally {
        bootstrapSettledRef.current = true;
        setInitializing(false);
        inFlightStatusRef.current = null;
      }
    })();

    inFlightStatusRef.current = promise;
    if (!bootstrapSettledRef.current) {
      bootstrapPromiseRef.current = promise;
    }
    return promise;
  }, []);

  useEffect(() => {
    registerAuthBootstrapWaiter(async () => {
      if (bootstrapSettledRef.current) return;
      if (bootstrapPromiseRef.current) {
        await bootstrapPromiseRef.current;
      }
    });
    void refreshStatus();
    return () => {
      registerAuthBootstrapWaiter(null);
    };
  }, [refreshStatus]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible" && bootstrapSettledRef.current) {
        void refreshStatus();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [refreshStatus]);

  const continueAsGuest = useCallback(async () => {
    setLoading(true);
    try {
      const res = await startGuestSession();
      setSession(res.session);
      setSessionExpired(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const register = useCallback(
    async (email: string, password: string, confirmPassword: string) => {
      setLoading(true);
      try {
        return await registerAccount({
          email,
          password,
          confirm_password: confirmPassword,
        });
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const verifyEmail = useCallback(async (email: string, code: string) => {
    setLoading(true);
    try {
      const res = await verifyEmailCode({ email, code });
      setSession(res.session);
      setSessionExpired(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const resendCode = useCallback(async (email: string) => {
    setLoading(true);
    try {
      return await resendVerificationCode(email);
    } finally {
      setLoading(false);
    }
  }, []);

  const login = useCallback(async (email: string, password: string, totpCode?: string) => {
    setLoading(true);
    try {
      const res = await loginWithEmail({ email, password, totp_code: totpCode });
      if ("status" in res && res.status === "two_factor_required") {
        return {
          twoFactorRequired: true,
          challengeToken: res.challenge_token,
          message: res.message,
        };
      }
      if ("session" in res) {
        setSession(res.session);
        setSessionExpired(false);
      }
      return { twoFactorRequired: false };
    } finally {
      setLoading(false);
    }
  }, []);

  const completeTwoFactorLogin = useCallback(async (challengeToken: string, code: string) => {
    setLoading(true);
    try {
      const res = await verifyTwoFactorLogin({ challenge_token: challengeToken, code });
      setSession(res.session);
      setSessionExpired(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    setLoading(true);
    try {
      return await forgotPassword(email);
    } finally {
      setLoading(false);
    }
  }, []);

  const confirmPasswordReset = useCallback(
    async (email: string, code: string, newPassword: string, confirmPassword: string) => {
      setLoading(true);
      try {
        return await resetPassword({
          email,
          code,
          new_password: newPassword,
          confirm_password: confirmPassword,
        });
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const logout = useCallback(async () => {
    setLoading(true);
    try {
      await logoutAuthSession();
    } catch {
      // ignore network failure on logout
    } finally {
      try {
        localStorage.removeItem(LEGACY_TOKEN_KEY);
      } catch {
        // ignore
      }
      setSession(GUEST_FALLBACK);
      setSessionExpired(false);
      setLoading(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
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
        refreshStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
