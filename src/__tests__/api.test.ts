import { vi, describe, it, expect, beforeEach } from 'vitest';

const mockAxiosInstance = vi.hoisted(() => ({
  interceptors: {
    request: { use: vi.fn(), eject: vi.fn() },
    response: { use: vi.fn(), eject: vi.fn() },
  },
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
  defaults: { headers: { common: {} } },
}));

vi.mock('axios', () => ({
  default: {
    create: vi.fn(() => mockAxiosInstance),
    isAxiosError: vi.fn((e: unknown) => Boolean((e as { isAxiosError?: boolean })?.isAxiosError)),
  },
}));

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'tok-123' } } }),
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(),
    },
  },
}));

import { calendarService, metricsService, taskService } from '../services/api';

describe('API Services', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calendarService.getEvents llama a /events sin depender de cachedFamilyId', async () => {
    mockAxiosInstance.get.mockResolvedValueOnce({ data: [{ id: 'ev-1', title: 'Cena' }] });
    const events = await calendarService.getEvents();
    expect(mockAxiosInstance.get).toHaveBeenCalledWith('/events');
    expect(events).toHaveLength(1);
  });

  it('metricsService.getMetrics usa la ruta canónica /metrics?range=... con tzOffset', async () => {
    mockAxiosInstance.get.mockResolvedValueOnce({ data: { totalEvents: 5 } });
    const data = await metricsService.getMetrics('week');
    const calledUrl = mockAxiosInstance.get.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/metrics?range=week');
    expect(calledUrl).toContain('tzOffset=');
    expect(data.totalEvents).toBe(5);
  });

  it('taskService.getTasks envía tzOffset al filtrar por fecha local', async () => {
    mockAxiosInstance.get.mockResolvedValueOnce({ data: [] });
    await taskService.getTasks({ date: '2026-12-19' });
    const calledUrl = mockAxiosInstance.get.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/tasks?date=2026-12-19');
    expect(calledUrl).toContain('tzOffset=');
  });
});
