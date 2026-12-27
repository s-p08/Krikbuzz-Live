import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { loginRequest, signupRequest } from '../services/api.js';

const STORAGE_KEY = 'krikbuzz_auth_v1';

const loadStoredAuth = () => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { token: null, user: null };
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.token === 'string' &&
      parsed.token.length > 0 &&
      parsed?.user?.id
    ) {
      return { token: parsed.token, user: parsed.user };
    }
    return { token: null, user: null };
  } catch {
    return { token: null, user: null };
  }
};

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => loadStoredAuth());

  const persistAuth = useCallback((nextAuth) => {
    setAuth(nextAuth);
    try {
      if (nextAuth.token && nextAuth.user) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAuth));
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Storage may be disabled in strict privacy modes; keep in-memory state.
    }
  }, []);

  const login = useCallback(
    async ({ email, password }) => {
      const data = await loginRequest({ email, password });
      persistAuth({ token: data.token, user: data.user });
      return data.user;
    },
    [persistAuth]
  );

  const signup = useCallback(
    async ({ name, email, password }) => {
      const data = await signupRequest({ name, email, password });
      persistAuth({ token: data.token, user: data.user });
      return data.user;
    },
    [persistAuth]
  );

  const logout = useCallback(() => {
    persistAuth({ token: null, user: null });
  }, [persistAuth]);

  const value = useMemo(
    () => ({
      token: auth.token,
      user: auth.user,
      isAuthenticated: Boolean(auth.token && auth.user),
      isAdmin: auth.user?.role === 'admin',
      login,
      signup,
      logout,
    }),
    [auth, login, signup, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
};
