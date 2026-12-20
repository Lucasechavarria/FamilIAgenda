import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import type { AccentTheme, ColorMode } from '../types';

interface ThemeContextType {
  colorMode: ColorMode;
  accentTheme: AccentTheme;
  toggleColorMode: () => void;
  setColorMode: (mode: ColorMode) => void;
  setAccentTheme: (theme: AccentTheme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const VALID_ACCENTS: AccentTheme[] = ['space', 'ocean', 'sunset'];

function readInitialMode(): ColorMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const stored = window.localStorage.getItem('color_mode');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Modo privado o almacenamiento bloqueado
  }
  return 'dark';
}

function readInitialAccent(): AccentTheme {
  if (typeof window === 'undefined') return 'space';
  try {
    const stored = window.localStorage.getItem('accent_theme');
    if (stored && VALID_ACCENTS.includes(stored as AccentTheme)) return stored as AccentTheme;
  } catch {
    // Modo privado o almacenamiento bloqueado
  }
  return 'space';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [colorMode, setColorModeState] = useState<ColorMode>(readInitialMode);
  const [accentTheme, setAccentThemeState] = useState<AccentTheme>(readInitialAccent);

  useEffect(() => {
    const root = document.documentElement;
    if (colorMode === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
    try {
      window.localStorage.setItem('color_mode', colorMode);
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, [colorMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', accentTheme);
    try {
      window.localStorage.setItem('accent_theme', accentTheme);
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, [accentTheme]);

  const setColorMode = useCallback((mode: ColorMode) => {
    setColorModeState(mode);
  }, []);

  const toggleColorMode = useCallback(() => {
    setColorModeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setAccentTheme = useCallback((theme: AccentTheme) => {
    setAccentThemeState(theme);
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        colorMode,
        accentTheme,
        toggleColorMode,
        setColorMode,
        setAccentTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
}
