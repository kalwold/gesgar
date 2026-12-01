import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { registerAuthCallbacks, setAccessToken } from '../api/client';
import { authApi } from '../api/services';
import type { AuthResponse, AuthUser, LoginRequest, RegisterPartnerRequest } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  login: (credentials: LoginRequest) => Promise<AuthUser>;
  register: (payload: RegisterPartnerRequest) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const navigate = useNavigate();

  const handleAuthSuccess = useCallback((auth: AuthResponse) => {
    setAccessToken(auth.accessToken);
    setUser(auth.user);
  }, []);

  const handleAuthExpired = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    navigate('/login', { replace: true });
  }, [navigate]);

  useEffect(() => {
    registerAuthCallbacks({
      onAuthExpired: handleAuthExpired,
      onTokenRefreshed: handleAuthSuccess,
    });
  }, [handleAuthExpired, handleAuthSuccess]);

  useEffect(() => {
    let active = true;
    authApi
      .refresh()
      .then((auth) => {
        if (active) {
          handleAuthSuccess(auth);
        }
      })
      .catch(() => {
        if (active) {
          setAccessToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setIsInitializing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [handleAuthSuccess]);

  const login = useCallback(
    async (credentials: LoginRequest): Promise<AuthUser> => {
      const auth = await authApi.login(credentials);
      handleAuthSuccess(auth);
      return auth.user;
    },
    [handleAuthSuccess],
  );

  const register = useCallback(
    async (payload: RegisterPartnerRequest): Promise<AuthUser> => {
      const auth = await authApi.register(payload);
      handleAuthSuccess(auth);
      return auth.user;
    },
    [handleAuthSuccess],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Ignore network errors on logout
    } finally {
      setAccessToken(null);
      setUser(null);
      navigate('/login', { replace: true });
    }
  }, [navigate]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isInitializing,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
