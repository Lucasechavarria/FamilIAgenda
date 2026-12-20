// =============================================================================
// FamilIAgenda — Tipos de Dominio (Re-exportados desde src/shared/schemas.ts)
// =============================================================================

export * from '../shared/schemas';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type RecurrencePatternKey = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface RecurrencePattern {
  frequency: RecurrenceFrequency;
  interval: number;
  /** Días de la semana (0=Dom … 6=Sáb) para frecuencia 'weekly' */
  daysOfWeek: number[];
  endDate?: string;
  occurrences?: number;
}

export interface ApiErrorDetail {
  detail?: string;
  error?: string;
  message?: string;
}

export interface ApiError {
  response?: {
    data?: ApiErrorDetail;
    status?: number;
  };
  message: string;
}

export function isApiError(error: unknown): error is ApiError {
  return typeof error === 'object' && error !== null && 'message' in error;
}
