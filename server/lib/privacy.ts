export interface EventRow {
  id: string;
  title: string;
  description?: string | null;
  start_time: string;
  end_time: string;
  category: string;
  priority: string;
  visibility: 'private' | 'family';
  visibility_type: 'invisible' | 'busy';
  is_recurring: boolean;
  recurrence_pattern?: string | null;
  parent_id?: string | null;
  has_conflict?: boolean;
  conflict_details?: string | null;
  notification_config?: Record<string, unknown> | null;
  assigned_to_id?: string | null;
  status: string;
  completed_at?: string | null;
  completed_by_id?: string | null;
  owner_id: string;
  family_id?: string | null;
  created_at?: string;
}

/**
 * Aplica privacidad granular a un evento según el usuario que lo consulta.
 * - Owner o asignado: ve todo.
 * - Compartido explícitamente: ve todo.
 * - Privado + busy: anonimiza título y descripción ("Ocupado").
 * - Privado + invisible: retorna null (no debe devolverse).
 */
export function sanitizeEventForViewer(
  event: EventRow,
  viewerId: string,
  isExplicitlyShared = false
): EventRow | null {
  if (event.owner_id === viewerId || event.assigned_to_id === viewerId || isExplicitlyShared) {
    return event;
  }

  if (event.visibility === 'private') {
    if (event.visibility_type === 'busy') {
      return {
        ...event,
        title: 'Ocupado',
        description: 'Evento privado',
      };
    }
    return null;
  }

  return event;
}
