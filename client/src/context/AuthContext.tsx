import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  apiClient,
  refreshAccessToken,
  setAccessToken,
  setSessionExpiredHandler,
  unwrapApiResponse,
} from '../api/client';
import type { LoginBody, RegisterBody, User } from '../api/types';

interface AuthContextValue {
  user: User | null;
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  login: (input: LoginBody) => Promise<User>;
  register: (input: RegisterBody) => Promise<User>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Refresh 2 minutes before the 15-minute access token TTL expires. */
const PROACTIVE_REFRESH_MS = 13 * 60 * 1000;

export function AuthProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);

  const clearLocalSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setSessionExpiredHandler(clearLocalSession);
    return () => setSessionExpiredHandler(null);
  }, [clearLocalSession]);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      setUser(refreshed.user);
      return true;
    }
    setUser(null);
    return false;
  }, []);

  // Silent refresh on initial page load using the httpOnly refresh cookie
  useEffect(() => {
    let active = true;
    void (async () => {
      const refreshed = await refreshAccessToken();
      if (!active) return;
      setUser(refreshed?.user ?? null);
      setIsBootstrapping(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Proactive background rotation while authenticated
  useEffect(() => {
    if (!user) return;
    const timerId = window.setInterval(() => {
      void refreshSession();
    }, PROACTIVE_REFRESH_MS);
    return () => window.clearInterval(timerId);
  }, [user, refreshSession]);

  const login = useCallback(async (input: LoginBody): Promise<User> => {
    const res = await apiClient.POST('/auth/login', { body: input });
    const payload = unwrapApiResponse(res);
    setAccessToken(payload.data.accessToken);
    setUser(payload.data.user);
    return payload.data.user;
  }, []);

  const register = useCallback(async (input: RegisterBody): Promise<User> => {
    const res = await apiClient.POST('/auth/register', { body: input });
    const payload = unwrapApiResponse(res);
    setAccessToken(payload.data.accessToken);
    setUser(payload.data.user);
    return payload.data.user;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiClient.POST('/auth/logout');
    } finally {
      clearLocalSession();
    }
  }, [clearLocalSession]);

  const logoutAll = useCallback(async (): Promise<void> => {
    try {
      await apiClient.POST('/auth/logout-all');
    } finally {
      clearLocalSession();
    }
  }, [clearLocalSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isBootstrapping,
        isAuthenticated: user !== null,
        login,
        register,
        logout,
        logoutAll,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
