import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ColorPicker } from '../components/ColorPicker';
import { RecurrenceSelector } from '../components/RecurrenceSelector';
import { GlobalSearch } from '../components/GlobalSearch';
import { TaskModal } from '../components/TaskModal';
import LoginPage from '../pages/LoginPage';
import RegisterPage from '../pages/RegisterPage';

const mockAuthState = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  isAuthenticated: false,
  isLoading: false,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn().mockResolvedValue(undefined),
  refreshUser: vi.fn().mockResolvedValue(null),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: null,
}));

vi.mock('../components/SpectacularBackground', () => ({
  default: () => null,
}));

vi.mock('../hooks/useFamilyData', () => ({
  useFamilyMembers: () => ({ data: [], isLoading: false }),
  useCreateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

function withProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{ui}</QueryClientProvider>;
}

describe('UI Components Regression Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.user = null;
    mockAuthState.isAuthenticated = false;
    mockAuthState.isLoading = false;
  });

  it('ColorPicker marca #06b6d4 (minúsculas) como Cyan', () => {
    render(<ColorPicker selectedColor="#06b6d4" onSelectColor={vi.fn()} />);
    const cyanBtn = screen.getByRole('radio', { name: 'Color Cyan' });
    expect(cyanBtn).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Cyan')).toBeInTheDocument();
  });

  it('RecurrenceSelector incluye el intervalo cuando interval > 1 y hay días seleccionados', () => {
    render(
      <RecurrenceSelector
        isRecurring
        onToggleRecurring={vi.fn()}
        pattern={{ frequency: 'weekly', interval: 2, daysOfWeek: [1] }}
        onPatternChange={vi.fn()}
      />
    );
    expect(
      screen.getByText(/Se repite cada 2 semanas los Lunes indefinidamente/i)
    ).toBeInTheDocument();
  });

  it('GlobalSearch cierra al hacer clic en el backdrop', () => {
    const onClose = vi.fn();
    render(
      <GlobalSearch isOpen onClose={onClose} onNavigate={vi.fn()} />
    );
    const dialog = screen.getByRole('dialog', { name: 'Búsqueda global' });
    const backdrop = dialog.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(backdrop).toBeTruthy();
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('LoginPage muestra error cuando login falla por carga de perfil y respeta location.state.from', async () => {
    mockAuthState.login.mockRejectedValueOnce(new Error('No se pudo cargar tu perfil'));
    const { unmount } = render(
      withProviders(
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: { pathname: '/settings' } } }]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/settings" element={<div>Página Configuración</div>} />
          </Routes>
        </MemoryRouter>
      )
    );

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@fam.com' } });
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: /Iniciar Sesión/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar tu perfil');
    unmount();

    mockAuthState.login.mockResolvedValueOnce({ id: 'user-a' });
    render(
      withProviders(
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: { pathname: '/settings' } } }]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/settings" element={<div>Página Configuración</div>} />
          </Routes>
        </MemoryRouter>
      )
    );

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@fam.com' } });
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: /Iniciar Sesión/i }));

    await waitFor(() => {
      expect(screen.getByText('Página Configuración')).toBeInTheDocument();
    });
  });

  it('RegisterPage expone labels accesibles y salida segura cuando la cuenta ya fue creada sin familia', () => {
    const { unmount } = render(
      withProviders(
        <MemoryRouter>
          <RegisterPage />
        </MemoryRouter>
      )
    );

    expect(screen.getByLabelText('Nombre Completo')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirmar')).toBeInTheDocument();
    unmount();

    mockAuthState.isAuthenticated = true;
    mockAuthState.user = { id: 'u1', full_name: 'Ana', family_id: null };

    render(
      withProviders(
        <MemoryRouter>
          <RegisterPage />
        </MemoryRouter>
      )
    );

    expect(screen.getByRole('button', { name: /Continuar sin familia por ahora/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cerrar sesión/i })).toBeInTheDocument();
  });

  it('TaskModal cierra con Escape y deshabilita selector de recurrencia si no está marcada', () => {
    const onClose = vi.fn();
    render(
      withProviders(<TaskModal isOpen onClose={onClose} />)
    );

    const recurrenceSelect = screen.getByDisplayValue('Semanalmente');
    expect(recurrenceSelect).toBeDisabled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
