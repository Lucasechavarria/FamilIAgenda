import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { authService } from '../services/auth';
import { profileService } from '../services/api';

vi.mock('../services/auth', () => ({
  authService: {
    getSession: vi.fn(),
    login: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    register: vi.fn(),
  },
}));

vi.mock('../services/api', () => ({
  profileService: {
    getMe: vi.fn(),
    updateMe: vi.fn(),
  },
  setUnauthorizedHandler: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: null,
}));

const renderWithProviders = (ui: React.ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>{ui}</AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
};

const TestComponent = () => {
  const { user, isAuthenticated, logout } = useAuth();
  return (
    <div>
      <div data-testid="auth-status">
        {isAuthenticated ? 'Authenticated' : 'Not Authenticated'}
      </div>
      <div data-testid="user-name">{user?.full_name ?? ''}</div>
      <button type="button" onClick={() => void logout()}>
        Logout
      </button>
    </div>
  );
};

describe('AuthContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('carga el perfil desde /api/auth/me y aplica el tema del usuario', async () => {
    vi.mocked(authService.getSession).mockResolvedValue({ access_token: 'abc' } as never);
    vi.mocked(profileService.getMe).mockResolvedValue({
      id: 'u-1',
      email: 'test@example.com',
      full_name: 'Test User',
      color: '#06b6d4',
      theme: 'sunset',
      color_mode: 'dark',
      kanban_layout: 'sidebar',
      points: 40,
      level: 1,
      level_name: 'Aprendiz del Orden',
    });

    renderWithProviders(<TestComponent />);

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('Authenticated');
      expect(screen.getByTestId('user-name')).toHaveTextContent('Test User');
      expect(document.documentElement.getAttribute('data-theme')).toBe('sunset');
    });
  });

  it('aplica el tema "space" por defecto si no hay sesión', async () => {
    vi.mocked(authService.getSession).mockResolvedValue(null);

    renderWithProviders(<TestComponent />);

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('Not Authenticated');
      expect(document.documentElement.getAttribute('data-theme')).toBe('space');
    });
  });

  it('limpia el estado al hacer logout', async () => {
    const user = userEvent.setup();
    vi.mocked(authService.getSession).mockResolvedValue({ access_token: 'abc' } as never);
    vi.mocked(profileService.getMe).mockResolvedValue({
      id: 'u-1',
      email: 'test@example.com',
      full_name: 'Usuario Demo',
      color: '#06b6d4',
      theme: 'space',
      color_mode: 'dark',
      kanban_layout: 'sidebar',
      points: 0,
      level: 1,
      level_name: 'Aprendiz del Orden',
    });

    renderWithProviders(<TestComponent />);

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('Authenticated');
    });

    await user.click(screen.getByRole('button', { name: 'Logout' }));

    await waitFor(() => {
      expect(authService.logout).toHaveBeenCalled();
      expect(screen.getByTestId('auth-status')).toHaveTextContent('Not Authenticated');
    });
  });
});
