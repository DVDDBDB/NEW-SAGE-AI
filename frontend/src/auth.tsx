// Auth state for Sage. Persists the JWT in SecureStore and bootstraps the
// session on launch by calling /auth/me.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";

import { api, clearToken, getToken, setToken } from "@/src/api";

export type SageUser = {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: "USER" | "ADMIN" | "SUPER_ADMIN";
  plan_key: string;
  is_active: boolean;
  settings: Record<string, any>;
  google_connected: Record<string, boolean>;
  feature_overrides: Record<string, boolean>;
  created_at: string;
};

type AuthState = {
  user: SageUser | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: SageUser) => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUserState] = useState<SageUser | null>(null);
  const [ready, setReady] = useState(false);

  const bootstrap = useCallback(async () => {
    const token = await getToken();
    if (token) {
      try {
        const me = await api.get<SageUser>("/auth/me");
        setUserState(me);
      } catch {
        await clearToken();
        setUserState(null);
      }
    }
    setReady(true);
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<{ access_token: string; user: SageUser }>("/auth/login", {
      email,
      password,
    });
    await setToken(res.access_token);
    setUserState(res.user);
  }, []);

  const signup = useCallback(async (email: string, password: string, name: string) => {
    const res = await api.post<{ access_token: string; user: SageUser }>("/auth/signup", {
      email,
      password,
      name,
    });
    await setToken(res.access_token);
    setUserState(res.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // ignore
    }
    await clearToken();
    setUserState(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const me = await api.get<SageUser>("/auth/me");
      setUserState(me);
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, ready, login, signup, logout, refresh, setUser: setUserState }),
    [user, ready, login, signup, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
