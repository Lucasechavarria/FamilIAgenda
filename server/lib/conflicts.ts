import type { SupabaseClient } from '@supabase/supabase-js';

export interface ConflictCheckParams {
  eventId?: string;
  familyId?: string | null;
  ownerId: string;
  targetVisibility?: 'private' | 'family';
  startTime: string;
  endTime: string;
}

interface ConflictCandidate {
  id: string;
  title: string;
  visibility?: string | null;
  visibility_type?: string | null;
  owner_id: string;
  assigned_to_id?: string | null;
}

/**
 * Busca eventos solapados (A.start < B.end AND A.end > B.start) respetando privacidad:
 * - Si el evento destino es visible para la familia (targetVisibility !== 'private'):
 *   nunca filtrar títulos de eventos privados (ni siquiera del mismo dueño).
 *   - private + busy -> "Ocupado".
 *   - private + invisible -> se ignora por completo.
 * - Si el evento destino es privado (solo visible para dueño/compartidos):
 *   - Propios, asignados o familiares -> título real.
 *   - Privados + busy de otro miembro -> "Ocupado".
 *   - Privados + invisible de otro miembro -> se ignora.
 */
export async function checkEventConflicts(
  db: SupabaseClient,
  params: ConflictCheckParams
): Promise<string | null> {
  let query = db
    .from('events')
    .select('id, title, visibility, visibility_type, owner_id, assigned_to_id')
    .neq('status', 'cancelled')
    .lt('start_time', params.endTime)
    .gt('end_time', params.startTime);

  if (params.eventId) {
    query = query.neq('id', params.eventId);
  }

  if (params.familyId) {
    query = query.eq('family_id', params.familyId);
  } else {
    query = query.eq('owner_id', params.ownerId);
  }

  const { data, error } = await query;
  if (error || !data || data.length === 0) return null;

  const targetIsPrivate = params.targetVisibility === 'private';
  const visibleTitles: string[] = [];

  for (const raw of data as ConflictCandidate[]) {
    if (!targetIsPrivate) {
      if (raw.visibility === 'family') {
        visibleTitles.push(raw.title);
      } else if (raw.visibility === 'private' && raw.visibility_type === 'busy') {
        visibleTitles.push('Ocupado');
      }
      // private + invisible se ignora para evitar fuga en conflict_details de un evento familiar
    } else {
      const isOwnOrAssigned =
        raw.owner_id === params.ownerId || raw.assigned_to_id === params.ownerId;
      if (isOwnOrAssigned || raw.visibility === 'family') {
        visibleTitles.push(raw.title);
      } else if (raw.visibility === 'private' && raw.visibility_type === 'busy') {
        visibleTitles.push('Ocupado');
      }
      // private + invisible de otro miembro se ignora para evitar fuga de información
    }
  }

  if (visibleTitles.length === 0) return null;
  return `Choque con: ${visibleTitles.join(', ')}`;
}

/**
 * Recalcula has_conflict / conflict_details en los eventos vecinos que se solapen
 * con cualquiera de las ventanas indicadas (evita conflictos "zombi" al mover o borrar).
 */
export async function recomputeOverlappingConflicts(
  db: SupabaseClient,
  params: {
    familyId?: string | null;
    ownerId: string;
    windows: Array<{ startTime: string; endTime: string }>;
    excludeEventId?: string;
  }
): Promise<void> {
  const seen = new Set<string>();
  const neighbors: Array<{
    id: string;
    owner_id: string;
    family_id?: string | null;
    visibility?: 'private' | 'family' | null;
    start_time: string;
    end_time: string;
    has_conflict?: boolean;
    conflict_details?: string | null;
  }> = [];

  for (const win of params.windows) {
    let query = db
      .from('events')
      .select('id, owner_id, family_id, visibility, start_time, end_time, has_conflict, conflict_details')
      .neq('status', 'cancelled')
      .lt('start_time', win.endTime)
      .gt('end_time', win.startTime);

    if (params.excludeEventId) {
      query = query.neq('id', params.excludeEventId);
    }
    if (params.familyId) {
      query = query.eq('family_id', params.familyId);
    } else {
      query = query.eq('owner_id', params.ownerId);
    }

    const { data } = await query;
    for (const row of data ?? []) {
      const id = row.id as string;
      if (!seen.has(id)) {
        seen.add(id);
        neighbors.push(row as (typeof neighbors)[number]);
      }
    }
  }

  for (const ev of neighbors) {
    const details = await checkEventConflicts(db, {
      eventId: ev.id,
      familyId: ev.family_id ?? null,
      ownerId: ev.owner_id,
      targetVisibility: (ev.visibility as 'private' | 'family') ?? 'family',
      startTime: ev.start_time,
      endTime: ev.end_time,
    });
    const hasConflict = Boolean(details);
    if (ev.has_conflict !== hasConflict || (ev.conflict_details ?? null) !== (details ?? null)) {
      await db
        .from('events')
        .update({ has_conflict: hasConflict, conflict_details: details })
        .eq('id', ev.id);
    }
  }
}
