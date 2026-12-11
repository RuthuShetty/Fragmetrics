import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  fetchAuthStatus,
  forgotPassword,
  loginWithEmail,
  logoutAuthSession,
  registerAccount,
  resendVerificationCode,
  resetPassword,
  startGuestSession,
  verifyEmailCode,
  verifyTwoFactorLogin,
  type AuthSessionInfo,
  type AuthStatusResponse,
  type VerificationChallengeResponse,
} from "../services/api";

const SESSION_KEY = "fragmetrics_auth_token";

interface AuthContextValue {
  session: AuthSessionInfo | null;
  token: string | null;
  statusMeta: AuthStatusResponse | null;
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  });
  const [statusMeta, setStatusMeta] = useState<AuthStatusResponse | null>(null);
  const [session, setSession] = useState<AuthSessionInfo | null>(GUEST_FALLBACK);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState<boolean>(() => Boolean(token));

  const persistToken = (tok: string | null) => {
    setToken(tok);
    try {
      if (tok) localStorage.setItem(SESSION_KEY, tok);
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore storage errors
    }
  };

  const refreshStatus = useCallback(async () => {
    try {
      const st = await fetchAuthStatus(token);
      setStatusMeta(st);
      if (st.session) {
        setSession(st.session);
      } else if (token) {
        // Expired or revoked server-side session token
        persistToken(null);
        setSession(GUEST_FALLBACK);
      }
    } catch {
      // keep guest browse fallback cleanly if backend unreachable
    } finally {
      setInitializing(false);
    }
  }, [token]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const continueAsGuest = useCallback(async () => {
    setLoading(true);
    try {
      const res = await startGuestSession();
      persistToken(res.session_token);
      setSession(res.session);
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
      persistToken(res.session_token);
      setSession(res.session);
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
      if ("session_token" in res) {
        persistToken(res.session_token);
        setSession(res.session);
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
      persistToken(res.session_token);
      setSession(res.session);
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
      await logoutAuthSession(token);
    } catch {
      // ignore network failure on logout
    } finally {
      persistToken(null);
      setSession(GUEST_FALLBACK);
      setLoading(false);
    }
  }, [token]);

  return (
    <AuthContext.Provider
      value={{
        session,
        token,
        statusMeta,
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
