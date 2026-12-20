import axios from 'axios';
import { supabase } from '../lib/supabase';
import { getTimezoneOffsetMinutes } from '../lib/dateUtils';
import type {
  AIOptimizationResponse,
  AIProactiveInsightsResponse,
  AIProposeEditResponse,
  AIRoutineAnalysis,
  AuraAction,
  CalendarEvent,
  ChatMessage,
  EventCreateInput,
  EventShare,
  EventShareCreateInput,
  EventUpdateInput,
  Family,
  FamilyMember,
  MetricsData,
  MetricsRange,
  NotificationSubscribeInput,
  ProfileUpdateInput,
  SearchResults,
  Task,
  TaskCreateInput,
  TaskUpdateInput,
  UserProfile,
} from '../types';

const getBaseUrl = (): string => {
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  if (configured && configured.trim().length > 0) {
    const trimmed = configured.trim().replace(/\/$/, '');
    return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
  }
  return '/api';
};

export const apiClient = axios.create({
  baseURL: getBaseUrl(),
  timeout: 25_000,
  headers: {
    'Content-Type': 'application/json',
  },
});

let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

// Interceptor de request: inyecta el token vigente de Supabase Auth
apiClient.interceptors.request.use(async (config) => {
  const token = await getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Interceptor de response: cierra sesión limpiamente ante 401
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      unauthorizedHandler?.();
    }
    return Promise.reject(error);
  }
);

export function extractApiError(error: unknown, fallback = 'Ocurrió un error inesperado'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { detail?: string; message?: string } | undefined;
    if (typeof data?.detail === 'string') return data.detail;
    if (typeof data?.message === 'string') return data.message;
    if (error.message) return error.message;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}

// =============================================================================
// Perfil / Auth API
// =============================================================================

export const profileService = {
  getMe: async (): Promise<UserProfile> => {
    const { data } = await apiClient.get<UserProfile>('/auth/me');
    return data;
  },

  updateMe: async (payload: ProfileUpdateInput): Promise<UserProfile> => {
    const { data } = await apiClient.patch<UserProfile>('/auth/me', payload);
    return data;
  },
};

// =============================================================================
// Familia
// =============================================================================

export const familyService = {
  createFamily: async (name: string): Promise<Family> => {
    const { data } = await apiClient.post<Family>('/families', { name });
    return data;
  },

  joinFamily: async (invitation_code: string): Promise<Family> => {
    const { data } = await apiClient.post<Family>('/families/join', { invitation_code });
    return data;
  },

  getCurrentFamily: async (): Promise<Family> => {
    const { data } = await apiClient.get<Family>('/families/current');
    return data;
  },

  getMembers: async (): Promise<FamilyMember[]> => {
    const { data } = await apiClient.get<FamilyMember[]>('/families/members');
    return Array.isArray(data) ? data : [];
  },

  regenerateCode: async (): Promise<Family> => {
    const { data } = await apiClient.post<Family>('/families/regenerate-code');
    return data;
  },

  leaveFamily: async (): Promise<{ message: string }> => {
    const { data } = await apiClient.post<{ message: string }>('/families/leave');
    return data;
  },

  removeMember: async (userId: string): Promise<void> => {
    await apiClient.delete(`/families/members/${encodeURIComponent(userId)}`);
  },
};

// =============================================================================
// Calendario / Eventos
// =============================================================================

export const calendarService = {
  getEvents: async (range?: { start?: string; end?: string }): Promise<CalendarEvent[]> => {
    const params = new URLSearchParams();
    if (range?.start) params.set('start', range.start);
    if (range?.end) params.set('end', range.end);
    const qs = params.toString();
    const { data } = await apiClient.get<CalendarEvent[]>(qs ? `/events?${qs}` : '/events');
    return Array.isArray(data) ? data : [];
  },

  getEvent: async (id: string): Promise<CalendarEvent> => {
    const { data } = await apiClient.get<CalendarEvent>(`/events/${id}`);
    return data;
  },

  createEvent: async (event: EventCreateInput): Promise<CalendarEvent> => {
    const { data } = await apiClient.post<CalendarEvent>('/events', event);
    return data;
  },

  updateEvent: async (id: string, event: EventUpdateInput): Promise<CalendarEvent> => {
    const { data } = await apiClient.patch<CalendarEvent>(`/events/${id}`, event);
    return data;
  },

  deleteEvent: async (id: string): Promise<void> => {
    await apiClient.delete(`/events/${id}`);
  },

  completeEvent: async (id: string): Promise<CalendarEvent> => {
    const { data } = await apiClient.post<CalendarEvent>(`/events/${id}/complete`);
    return data;
  },

  assignEvent: async (id: string, assigned_to_id: string): Promise<CalendarEvent> => {
    const { data } = await apiClient.post<CalendarEvent>(`/events/${id}/assign`, {
      assigned_to_id,
    });
    return data;
  },

  getEventShares: async (eventId: string): Promise<EventShare[]> => {
    const { data } = await apiClient.get<EventShare[]>(`/events/${encodeURIComponent(eventId)}/shares`);
    return Array.isArray(data) ? data : [];
  },

  shareEvent: async (eventId: string, payload: EventShareCreateInput): Promise<EventShare> => {
    const { data } = await apiClient.post<EventShare>(
      `/events/${encodeURIComponent(eventId)}/share`,
      payload
    );
    return data;
  },

  unshareEvent: async (eventId: string, shareId: string): Promise<void> => {
    await apiClient.delete(
      `/events/${encodeURIComponent(eventId)}/shares/${encodeURIComponent(shareId)}`
    );
  },
};

// =============================================================================
// Tareas
// =============================================================================

export const taskService = {
  getTasks: async (filters?: { status?: string; date?: string }): Promise<Task[]> => {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.date) {
      params.append('date', filters.date);
      params.append('tzOffset', String(getTimezoneOffsetMinutes()));
    }
    const qs = params.toString();
    const { data } = await apiClient.get<Task[]>(qs ? `/tasks?${qs}` : '/tasks');
    return Array.isArray(data) ? data : [];
  },

  createTask: async (task: TaskCreateInput): Promise<Task> => {
    const { data } = await apiClient.post<Task>('/tasks', task);
    return data;
  },

  updateTask: async (id: string, task: TaskUpdateInput): Promise<Task> => {
    const { data } = await apiClient.patch<Task>(`/tasks/${id}`, task);
    return data;
  },

  completeTask: async (id: string): Promise<Task> => {
    const { data } = await apiClient.post<Task>(`/tasks/${id}/complete`);
    return data;
  },

  deleteTask: async (id: string): Promise<void> => {
    await apiClient.delete(`/tasks/${id}`);
  },
};

// =============================================================================
// Métricas
// =============================================================================

export const metricsService = {
  getMetrics: async (range: MetricsRange = 'month'): Promise<MetricsData> => {
    const { data } = await apiClient.get<MetricsData>(
      `/metrics?range=${range}&tzOffset=${getTimezoneOffsetMinutes()}`
    );
    return data;
  },
};

// =============================================================================
// Búsqueda Global
// =============================================================================

export const searchService = {
  search: async (
    query: string,
    types?: Array<'events' | 'tasks' | 'chat'>,
    limit = 8
  ): Promise<SearchResults> => {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    if (types && types.length > 0) params.set('types', types.join(','));
    const { data } = await apiClient.get<SearchResults>(`/search?${params.toString()}`);
    return data;
  },
};

// =============================================================================
// Chat
// =============================================================================

export const chatService = {
  getHistory: async (familyId: string): Promise<ChatMessage[]> => {
    const { data } = await apiClient.get<ChatMessage[]>(`/chat/history/${familyId}`);
    return Array.isArray(data) ? data : [];
  },

  sendMessage: async (family_id: string, content: string): Promise<ChatMessage> => {
    const { data } = await apiClient.post<ChatMessage>('/chat/messages', {
      family_id,
      content,
    });
    return data;
  },
};

// =============================================================================
// Inteligencia Artificial (Aura)
// =============================================================================

function getClientTimezonePayload() {
  let timezone = 'UTC';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    timezone = 'UTC';
  }
  return {
    timezone,
    tzOffset: getTimezoneOffsetMinutes(),
  };
}

export const aiService = {
  interpret: async (texto: string): Promise<AuraAction> => {
    const { data } = await apiClient.post<AuraAction>('/ai/interpret', {
      texto,
      ...getClientTimezonePayload(),
    });
    return data;
  },

  interpretStream: async (
    textInput: string,
    onToken: (token: string, partial?: Partial<AuraAction>) => void,
    onDone: (result: AuraAction) => void,
    onError: (error: string) => void
  ): Promise<void> => {
    const baseUrl = getBaseUrl();
    const token = await getAccessToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetch(`${baseUrl}/ai/interpret-stream`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ texto: textInput, ...getClientTimezonePayload() }),
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as { detail?: string } | null;
        throw new Error(errBody?.detail || 'No se pudo conectar con Aura.');
      }

      if (!response.body) {
        throw new Error('La respuesta no contiene un flujo de datos.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // Split SSE frames preserving incomplete trailing chunk
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split(/\r?\n/);
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const rawData = line.slice(5).trim();
            if (!rawData || rawData === '[DONE]') continue;
            try {
              const parsed = JSON.parse(rawData) as {
                type?: 'token' | 'done' | 'error';
                value?: string;
                partial?: Partial<AuraAction>;
                result?: AuraAction;
                message?: string;
              };
              if (parsed.type === 'token') {
                onToken(parsed.value ?? '', parsed.partial);
              } else if (parsed.type === 'done' && parsed.result) {
                onDone(parsed.result);
              } else if (parsed.type === 'error') {
                onError(parsed.message || 'Error en respuesta de Aura.');
              }
            } catch {
              // Ignorar líneas SSE no JSON
            }
          }
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        onError('La solicitud a Aura tardó demasiado. Intenta nuevamente.');
      } else {
        onError(error instanceof Error ? error.message : 'Error de conexión con Aura.');
      }
    } finally {
      clearTimeout(timer);
    }
  },

  proposeEdit: async (eventId: string, texto: string): Promise<AIProposeEditResponse> => {
    const { data } = await apiClient.post<AIProposeEditResponse>(
      `/ai/propose-edit?event_id=${encodeURIComponent(eventId)}`,
      { texto, ...getClientTimezonePayload() }
    );
    return data;
  },

  analyzeRoutine: async (): Promise<AIRoutineAnalysis> => {
    const { data } = await apiClient.post<AIRoutineAnalysis>('/ai/analyze-routine');
    return data;
  },

  optimizeSchedule: async (texto: string): Promise<AIOptimizationResponse> => {
    const { data } = await apiClient.post<{ optimizacion: AIOptimizationResponse }>(
      '/ai/optimize-schedule',
      { texto, ...getClientTimezonePayload() }
    );
    return data.optimizacion;
  },

  getProactiveInsights: async (): Promise<AIProactiveInsightsResponse> => {
    const { data } = await apiClient.get<AIProactiveInsightsResponse>('/ai/proactive-insights');
    return data;
  },
};

// =============================================================================
// Notificaciones Web Push
// =============================================================================

export const notificationService = {
  subscribe: async (payload: NotificationSubscribeInput): Promise<void> => {
    await apiClient.post('/notifications/subscribe', payload);
  },

  unsubscribe: async (endpoint: string): Promise<void> => {
    await apiClient.delete('/notifications/subscribe', { data: { endpoint } });
  },
};
