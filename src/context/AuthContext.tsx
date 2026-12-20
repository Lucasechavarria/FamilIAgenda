import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { authService, type LoginData, type RegisterData } from '../services/auth';
import { profileService, setUnauthorizedHandler } from '../services/api';
import { useTheme } from './ThemeContext';
import type { UserProfile } from '../types';

interface AuthContextType {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (data: LoginData) => Promise<UserProfile | null>;
  register: (data: RegisterData) => Promise<{ needsEmailConfirmation: boolean; user: UserProfile | null }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<UserProfile | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const { setAccentTheme, setColorMode } = useTheme();
  const queryClient = useQueryClient();

  const inFlightProfileRef = useRef<Promise<UserProfile | null> | null>(null);
  const loggingOutRef = useRef(false);

  const applyProfilePreferences = useCallback(
    (profile: UserProfile) => {
      if (profile.theme) setAccentTheme(profile.theme);
      if (profile.color_mode) setColorMode(profile.color_mode);
    },
    [setAccentTheme, setColorMode]
  );

  const loadProfile = useCallback(
    async (force = false, throwOnError = false): Promise<UserProfile | null> => {
      // Deduplicar llamadas concurrentes a /api/auth/me (bootstrap + onAuthStateChange + login)
      if (!force && inFlightProfileRef.current) {
        return inFlightProfileRef.current;
      }

      const req = (async () => {
        try {
          const profile = await profileService.getMe();
          setUser(profile);
          applyProfilePreferences(profile);
          return profile;
        } catch (err) {
          setUser(null);
          if (throwOnError) {
            throw err instanceof Error
              ? err
              : new Error('No se pudo cargar tu perfil desde el servidor. Intenta de nuevo.');
          }
          return null;
        } finally {
          inFlightProfileRef.current = null;
        }
      })();

      inFlightProfileRef.current = req;
      return req;
    },
    [applyProfilePreferences]
  );

  const logout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try {
      await authService.logout();
      setUser(null);
      queryClient.clear();
    } finally {
      loggingOutRef.current = false;
    }
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (loggingOutRef.current) return;
      loggingOutRef.current = true;
      setUser(null);
      queryClient.clear();
      void authService.logout().finally(() => {
        loggingOutRef.current = false;
      });
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const session = await authService.getSession();
        if (session?.access_token && active) {
          await loadProfile();
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    bootstrap();

    if (!supabase) return;
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT' || !session) {
        setUser(null);
        queryClient.clear();
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        void loadProfile();
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile, queryClient]);

  const login = useCallback(
    async (data: LoginData) => {
      await authService.login(data);
      return await loadProfile(true, true);
    },
    [loadProfile]
  );

  const register = useCallback(
    async (data: RegisterData) => {
      const res = await authService.register(data);
      if (!res.session) {
        return { needsEmailConfirmation: true, user: null };
      }
      const profile = await loadProfile(true, true);
      return { needsEmailConfirmation: false, user: profile };
    },
    [loadProfile]
  );

  const refreshUser = useCallback(async () => {
    return await loadProfile(true);
  }, [loadProfile]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
