import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { DailyKanban } from '../components/DailyKanban';
import { taskService } from '../services/api';
import type { Task } from '../types';

vi.mock('../services/api', () => ({
  taskService: {
    getTasks: vi.fn(),
    updateTask: vi.fn(),
    createTask: vi.fn(),
    deleteTask: vi.fn(),
  },
  familyService: {
    getMembers: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', full_name: 'Ana', family_id: 'fam-1' },
    refreshUser: vi.fn().mockResolvedValue(null),
  }),
}));

const renderKanban = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <DailyKanban date={new Date('2026-12-19T12:00:00Z')} />
    </QueryClientProvider>
  );
};

describe('DailyKanban (@dnd-kit)', () => {
  const mockTasks: Task[] = [
    {
      id: 't-1',
      title: 'Comprar leche',
      status: 'pending',
      priority: 'normal',
      category: 'tasks',
      due_date: '2026-12-19T15:00:00Z',
      family_id: 'fam-1',
      created_by_id: 'u-1',
      is_recurring: false,
    },
    {
      id: 't-2',
      title: 'Sacar basura',
      status: 'completed',
      priority: 'high',
      category: 'tasks',
      due_date: '2026-12-19T20:00:00Z',
      family_id: 'fam-1',
      created_by_id: 'u-1',
      is_recurring: false,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renderiza columnas y tareas correctamente', async () => {
    vi.mocked(taskService.getTasks).mockResolvedValue(mockTasks);
    renderKanban();

    await waitFor(() => {
      expect(screen.getByText('Pendiente')).toBeInTheDocument();
      expect(screen.getByText('En Proceso')).toBeInTheDocument();
      expect(screen.getByText('Hecho')).toBeInTheDocument();
      expect(screen.getByText('Comprar leche')).toBeInTheDocument();
      expect(screen.getByText('Sacar basura')).toBeInTheDocument();
    });
  });

  it('muestra "Lista limpia" en columnas vacías', async () => {
    vi.mocked(taskService.getTasks).mockResolvedValue([]);
    renderKanban();

    await waitFor(() => {
      expect(screen.getAllByText('Lista limpia')).toHaveLength(3);
    });
  });
});
