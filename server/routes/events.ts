import { Hono } from 'hono';
import {
  AssignEventSchema,
  EventCreateSchema,
  EventShareCreateSchema,
  EventUpdateSchema,
} from '../../src/shared/schemas';
import type { AppEnv } from '../lib/context';
import { getUserFamilyMembership, isUserInFamily } from '../lib/context';
import { checkEventConflicts, recomputeOverlappingConflicts } from '../lib/conflicts';
import { awardXp } from '../lib/gamification';
import { sanitizeEventForViewer, type EventRow } from '../lib/privacy';
import { generateRecurringDates, getNextOccurrence } from '../lib/recurrence';

export function createEventsRouter() {
  const router = new Hono<AppEnv>();

  router.get('/', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const startParam = c.req.query('start');
    const endParam = c.req.query('end');

    const { data: memberships } = await db
      .from('family_members')
      .select('family_id, role')
      .eq('user_id', user.id);
    const familyIds = (memberships ?? []).map((m) => m.family_id as string);
    const familyRoleMap = new Map<string, string>();
    for (const m of memberships ?? []) {
      familyRoleMap.set(m.family_id as string, m.role as string);
    }

    const { data: shares } = await db
      .from('event_shares')
      .select('event_id, can_edit')
      .eq('shared_with_user_id', user.id);
    const sharedIds = (shares ?? []).map((s) => s.event_id as string);
    const sharedSet = new Set(sharedIds);
    const shareCanEditMap = new Map<string, boolean>();
    for (const s of shares ?? []) {
      shareCanEditMap.set(s.event_id as string, Boolean(s.can_edit));
    }

    const orFilters = [`owner_id.eq.${user.id}`, `assigned_to_id.eq.${user.id}`];
    if (familyIds.length > 0) {
      orFilters.push(`family_id.in.(${familyIds.join(',')})`);
    }
    if (sharedIds.length > 0) {
      orFilters.push(`id.in.(${sharedIds.join(',')})`);
    }

    let query = db.from('events').select('*').or(orFilters.join(','));

    if (startParam) {
      const startDate = new Date(startParam);
      if (!Number.isNaN(startDate.getTime())) {
        query = query.gte('end_time', startDate.toISOString());
      }
    }
    if (endParam) {
      const endDate = new Date(endParam);
      if (!Number.isNaN(endDate.getTime())) {
        query = query.lte('start_time', endDate.toISOString());
      }
    }

    const { data: events, error } = await query
      .order('start_time', { ascending: true })
      .limit(500);

    if (error) {
      return c.json({ detail: 'Error al cargar eventos.' }, 500);
    }

    const visible: Array<EventRow & { can_edit: boolean; can_complete: boolean }> = [];
    for (const raw of (events ?? []) as EventRow[]) {
      const isShared = sharedSet.has(raw.id);
      const sanitized = sanitizeEventForViewer(raw, user.id, isShared);
      if (!sanitized) continue;
      const isOwner = raw.owner_id === user.id;
      const isAssigned = raw.assigned_to_id === user.id;
      const shareEditable = shareCanEditMap.get(raw.id) === true;
      const role = raw.family_id ? familyRoleMap.get(raw.family_id) : undefined;
      const can_edit =
        isOwner ||
        shareEditable ||
        (raw.visibility === 'family' && (role === 'admin' || role === 'moderator'));
      const can_complete =
        isOwner ||
        isAssigned ||
        shareEditable ||
        (raw.visibility === 'family' && Boolean(role));
      visible.push({ ...sanitized, can_edit, can_complete });
    }

    return c.json(visible);
  });

  router.get('/:id', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const eventId = c.req.param('id');

    const { data: event, error } = await db
      .from('events')
      .select('*')
      .eq('id', eventId)
      .maybeSingle();

    if (error || !event) {
      return c.json({ detail: 'Evento no encontrado.' }, 404);
    }

    const ev = event as EventRow;

    const { data: share } = await db
      .from('event_shares')
      .select('id, can_edit')
      .eq('event_id', eventId)
      .eq('shared_with_user_id', user.id)
      .maybeSingle();

    const isOwner = ev.owner_id === user.id;
    const isAssigned = ev.assigned_to_id === user.id;
    const isOwnerOrAssigned = isOwner || isAssigned;
    const isShared = Boolean(share);
    const shareEditable = Boolean(share?.can_edit);
    const familyMem = ev.family_id ? await isUserInFamily(db, user.id, ev.family_id) : null;
    const inFamily = Boolean(familyMem);

    if (!isOwnerOrAssigned && !isShared && !inFamily) {
      return c.json({ detail: 'No tienes permiso para ver este evento.' }, 403);
    }

    const sanitized = sanitizeEventForViewer(ev, user.id, isShared);
    if (!sanitized) {
      return c.json({ detail: 'No tienes permiso para ver este evento privado.' }, 403);
    }

    const can_edit =
      isOwner ||
      shareEditable ||
      (ev.visibility === 'family' &&
        (familyMem?.role === 'admin' || familyMem?.role === 'moderator'));
    const can_complete =
      isOwner ||
      isAssigned ||
      shareEditable ||
      (ev.visibility === 'family' && inFamily);

    return c.json({ ...sanitized, can_edit, can_complete });
  });

  router.post('/', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const raw = await c.req.json().catch(() => null);
    const parsed = EventCreateSchema.safeParse(raw);

    if (!parsed.success) {
      return c.json(
        {
          detail: parsed.error.issues[0]?.message ?? 'Datos de evento inválidos',
          issues: parsed.error.flatten().fieldErrors,
        },
        422
      );
    }

    const input = parsed.data;
    let familyId = input.family_id ?? null;

    if (familyId) {
      const mem = await isUserInFamily(db, user.id, familyId);
      if (!mem) {
        return c.json({ detail: 'No eres miembro de esta familia.' }, 403);
      }
    } else {
      // Asignar siempre family_id si el usuario pertenece a una familia para que
      // los eventos private + busy se muestren como "Ocupado" (invisible sigue oculto).
      const mem = await getUserFamilyMembership(db, user.id);
      if (mem) familyId = mem.family_id;
    }

    const visibility = familyId ? input.visibility : 'private';

    if (input.assigned_to_id && familyId) {
      const assigneeMem = await isUserInFamily(db, input.assigned_to_id, familyId);
      if (!assigneeMem) {
        return c.json({ detail: 'El usuario asignado no pertenece a esta familia.' }, 400);
      }
    }

    const conflictDetails = await checkEventConflicts(db, {
      familyId,
      ownerId: user.id,
      targetVisibility: visibility,
      startTime: input.start_time,
      endTime: input.end_time,
    });

    const { data: created, error } = await db
      .from('events')
      .insert({
        title: input.title,
        description: input.description ?? null,
        start_time: input.start_time,
        end_time: input.end_time,
        category: input.category,
        priority: input.priority,
        visibility,
        visibility_type: input.visibility_type,
        is_recurring: input.is_recurring,
        recurrence_pattern: input.recurrence_pattern ?? null,
        parent_id: input.parent_id ?? null,
        assigned_to_id: input.assigned_to_id ?? null,
        notification_config: input.notification_config ?? { pre: [15], post: false },
        owner_id: user.id,
        family_id: familyId,
        status: 'pending',
        has_conflict: Boolean(conflictDetails),
        conflict_details: conflictDetails,
      })
      .select('*')
      .single();

    if (error || !created) {
      return c.json({ detail: 'Error al crear el evento.' }, 500);
    }

    // Pre-generar instancias si es recurrente
    if (created.is_recurring && created.recurrence_pattern) {
      const durationMs =
        new Date(created.end_time).getTime() - new Date(created.start_time).getTime();
      const occs = generateRecurringDates(created.recurrence_pattern, created.start_time, {
        maxWeeksAhead: 12,
        maxOccurrences: 30,
      });

      if (occs.length > 0) {
        const children = occs.map((occ) => ({
          title: created.title,
          description: created.description,
          start_time: occ.toISOString(),
          end_time: new Date(occ.getTime() + durationMs).toISOString(),
          category: created.category,
          priority: created.priority,
          visibility: created.visibility,
          visibility_type: created.visibility_type,
          is_recurring: true,
          recurrence_pattern: created.recurrence_pattern,
          parent_id: created.id,
          assigned_to_id: created.assigned_to_id,
          notification_config: created.notification_config,
          owner_id: user.id,
          family_id: familyId,
          status: 'pending',
          has_conflict: false,
          conflict_details: null,
        }));
        const { error: childErr } = await db.from('events').insert(children);
        if (childErr) {
          console.error('[events] Error insertando recurrencias:', childErr.message);
        }
      }
    }

    await recomputeOverlappingConflicts(db, {
      familyId,
      ownerId: user.id,
      windows: [{ startTime: created.start_time, endTime: created.end_time }],
      excludeEventId: created.id,
    });

    return c.json({ ...created, can_edit: true, can_complete: true }, 201);
  });

  router.patch('/:id', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const eventId = c.req.param('id');

    const { data: existing } = await db
      .from('events')
      .select('*')
      .eq('id', eventId)
      .maybeSingle();

    if (!existing) {
      return c.json({ detail: 'Evento no encontrado.' }, 404);
    }

    let canEdit = existing.owner_id === user.id;
    if (!canEdit) {
      const { data: share } = await db
        .from('event_shares')
        .select('can_edit')
        .eq('event_id', eventId)
        .eq('shared_with_user_id', user.id)
        .maybeSingle();
      if (share?.can_edit) canEdit = true;
    }
    if (!canEdit && existing.family_id && existing.visibility === 'family') {
      const mem = await isUserInFamily(db, user.id, existing.family_id);
      if (mem && (mem.role === 'admin' || mem.role === 'moderator')) {
        canEdit = true;
      }
    }

    if (!canEdit) {
      return c.json({ detail: 'No tienes permiso para editar este evento.' }, 403);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = EventUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        {
          detail: parsed.error.issues[0]?.message ?? 'Datos de actualización inválidos',
          issues: parsed.error.flatten().fieldErrors,
        },
        422
      );
    }

    const updateData = parsed.data;
    const mergedStart = updateData.start_time ?? existing.start_time;
    const mergedEnd = updateData.end_time ?? existing.end_time;

    if (new Date(mergedEnd).getTime() <= new Date(mergedStart).getTime()) {
      return c.json({ detail: 'La fecha de fin debe ser posterior a la de inicio.' }, 400);
    }

    if (updateData.assigned_to_id && existing.family_id) {
      const targetMem = await isUserInFamily(db, updateData.assigned_to_id, existing.family_id);
      if (!targetMem) {
        return c.json({ detail: 'El usuario destino no pertenece a esta familia.' }, 400);
      }
    }

    const nextStatus = updateData.status ?? existing.status;
    const targetVisibility = (updateData.visibility ?? existing.visibility) as 'private' | 'family';
    const conflictDetails =
      nextStatus === 'cancelled'
        ? null
        : await checkEventConflicts(db, {
            eventId,
            familyId: existing.family_id,
            ownerId: existing.owner_id,
            targetVisibility,
            startTime: mergedStart,
            endTime: mergedEnd,
          });

    const becomingCompleted =
      updateData.status === 'completed' && existing.status !== 'completed';
    const firstTimeCompleted = becomingCompleted && !existing.completed_at;
    const patchPayload: Record<string, unknown> = {
      ...updateData,
      has_conflict: Boolean(conflictDetails),
      conflict_details: conflictDetails,
    };
    if (becomingCompleted) {
      patchPayload.completed_at = existing.completed_at ?? new Date().toISOString();
      patchPayload.completed_by_id = user.id;
    }

    const { data: updated, error } = await db
      .from('events')
      .update(patchPayload)
      .eq('id', eventId)
      .select('*')
      .single();

    if (error || !updated) {
      return c.json({ detail: 'Error al actualizar el evento.' }, 500);
    }

    if (firstTimeCompleted) {
      await awardXp(db, user.id, existing.family_id, 10);
    }

    // Recalcular conflictos en vecinos de la ventana anterior y la nueva
    await recomputeOverlappingConflicts(db, {
      familyId: existing.family_id,
      ownerId: existing.owner_id,
      windows: [
        { startTime: existing.start_time, endTime: existing.end_time },
        { startTime: mergedStart, endTime: mergedEnd },
      ],
      excludeEventId: eventId,
    });

    // Si es evento padre y cambió recurrencia u horario, regenerar instancias futuras pendientes
    const recurrenceOrTimeChanged =
      updateData.is_recurring !== undefined ||
      updateData.recurrence_pattern !== undefined ||
      updateData.start_time !== undefined ||
      updateData.end_time !== undefined;

    if (!existing.parent_id && recurrenceOrTimeChanged) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      await db
        .from('events')
        .delete()
        .eq('parent_id', eventId)
        .eq('status', 'pending')
        .gt('start_time', nowIso);

      if (updated.is_recurring && updated.recurrence_pattern) {
        const durationMs =
          new Date(updated.end_time).getTime() - new Date(updated.start_time).getTime();
        const occs = generateRecurringDates(updated.recurrence_pattern, updated.start_time, {
          maxWeeksAhead: 12,
          maxOccurrences: 30,
        }).filter((occ) => occ.getTime() > nowMs);
        if (occs.length > 0) {
          const children = occs.map((occ) => ({
            title: updated.title,
            description: updated.description,
            start_time: occ.toISOString(),
            end_time: new Date(occ.getTime() + durationMs).toISOString(),
            category: updated.category,
            priority: updated.priority,
            visibility: updated.visibility,
            visibility_type: updated.visibility_type,
            is_recurring: true,
            recurrence_pattern: updated.recurrence_pattern,
            parent_id: updated.id,
            assigned_to_id: updated.assigned_to_id,
            notification_config: updated.notification_config,
            owner_id: updated.owner_id,
            family_id: updated.family_id,
            status: 'pending',
            has_conflict: false,
            conflict_details: null,
          }));
          const { error: childErr } = await db.from('events').insert(children);
          if (childErr) {
            console.error('[events] Error insertando recurrencias:', childErr.message);
          }
        }
      }
    }

    return c.json({ ...updated, can_edit: true, can_complete: true });
  });

  router.delete('/:id', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const eventId = c.req.param('id');

    const { data: existing } = await db
      .from('events')
      .select('id, owner_id, family_id, visibility, start_time, end_time')
      .eq('id', eventId)
      .maybeSingle();

    if (!existing) {
      return c.json({ detail: 'Evento no encontrado.' }, 404);
    }

    let canDelete = existing.owner_id === user.id;
    if (!canDelete && existing.family_id && existing.visibility === 'family') {
      const mem = await isUserInFamily(db, user.id, existing.family_id);
      if (mem && mem.role === 'admin') canDelete = true;
    }

    if (!canDelete) {
      return c.json({ detail: 'No tienes permiso para eliminar este evento.' }, 403);
    }

    const { error } = await db.from('events').delete().eq('id', eventId);
    if (error) {
      return c.json({ detail: 'Error al eliminar el evento.' }, 500);
    }

    // Limpiar conflictos "zombi" en eventos vecinos tras eliminar
    if (existing.start_time && existing.end_time) {
      await recomputeOverlappingConflicts(db, {
        familyId: existing.family_id,
        ownerId: existing.owner_id,
        windows: [{ startTime: existing.start_time, endTime: existing.end_time }],
        excludeEventId: eventId,
      });
    }

    return c.body(null, 204);
  });

  router.post('/:id/complete', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const eventId = c.req.param('id');

    const { data: existing } = await db
      .from('events')
      .select('*')
      .eq('id', eventId)
      .maybeSingle();

    if (!existing) {
      return c.json({ detail: 'Evento no encontrado.' }, 404);
    }

    const isOwnerOrAssigned =
      existing.owner_id === user.id || existing.assigned_to_id === user.id;
    let canComplete = isOwnerOrAssigned;

    if (!canComplete && existing.visibility === 'family' && existing.family_id) {
      canComplete = Boolean(await isUserInFamily(db, user.id, existing.family_id));
    }

    if (!canComplete) {
      const { data: share } = await db
        .from('event_shares')
        .select('can_edit')
        .eq('event_id', eventId)
        .eq('shared_with_user_id', user.id)
        .maybeSingle();
      if (share?.can_edit) canComplete = true;
    }

    if (!canComplete) {
      return c.json({ detail: 'No tienes permiso para completar este evento.' }, 403);
    }

    if (existing.status === 'completed') {
      return c.json(existing);
    }

    const { data: updated, error } = await db
      .from('events')
      .update({
        status: 'completed',
        completed_at: existing.completed_at ?? new Date().toISOString(),
        completed_by_id: user.id,
      })
      .eq('id', eventId)
      .select('*')
      .single();

    if (error || !updated) {
      return c.json({ detail: 'No se pudo completar el evento.' }, 500);
    }

    if (!existing.completed_at) {
      await awardXp(db, user.id, existing.family_id, 10);
    }

    // Si es recurrente y no tiene instancias futuras ya creadas, generar la siguiente
    if (existing.is_recurring && existing.recurrence_pattern && !existing.parent_id) {
      const nextDate = getNextOccurrence(existing.recurrence_pattern, existing.start_time);
      if (nextDate) {
        const { data: futureChild } = await db
          .from('events')
          .select('id')
          .eq('parent_id', existing.id)
          .gt('start_time', existing.start_time)
          .limit(1)
          .maybeSingle();

        if (!futureChild) {
          const durationMs =
            new Date(existing.end_time).getTime() - new Date(existing.start_time).getTime();
          const { error: childErr } = await db.from('events').insert({
            title: existing.title,
            description: existing.description,
            start_time: nextDate.toISOString(),
            end_time: new Date(nextDate.getTime() + durationMs).toISOString(),
            category: existing.category,
            priority: existing.priority,
            visibility: existing.visibility,
            visibility_type: existing.visibility_type,
            is_recurring: true,
            recurrence_pattern: existing.recurrence_pattern,
            parent_id: existing.id,
            assigned_to_id: existing.assigned_to_id,
            notification_config: existing.notification_config,
            owner_id: existing.owner_id,
            family_id: existing.family_id,
            status: 'pending',
          });
          if (childErr) {
            console.error('[events] Error insertando recurrencias:', childErr.message);
          }
        }
      }
    }

    return c.json(updated);
  });

  router.post('/:id/assign', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const eventId = c.req.param('id');
    const raw = await c.req.json().catch(() => null);
    const parsed = AssignEventSchema.safeParse(raw);

    if (!parsed.success) {
      return c.json({ detail: 'Datos de asignación inválidos.' }, 422);
    }

    const { data: existing } = await db
      .from('events')
      .select('*')
      .eq('id', eventId)
      .maybeSingle();

    if (!existing) {
      return c.json({ detail: 'Evento no encontrado.' }, 404);
    }

    let canAssign = existing.owner_id === user.id;
    if (!canAssign && existing.family_id && existing.visibility === 'family') {
      const mem = await isUserInFamily(db, user.id, existing.family_id);
      if (mem && (mem.role === 'admin' || mem.role === 'moderator')) canAssign = true;
    }

    if (!canAssign) {
      return c.json({ detail: 'No tienes permiso para asignar este evento.' }, 403);
    }

    if (existing.family_id) {
      const targetMem = await isUserInFamily(db, parsed.data.assigned_to_id, existing.family_id);
      if (!targetMem) {
        return c.json({ detail: 'El usuario destino no pertenece a esta familia.' }, 400);
      }
    }

    const { data: updated, error } = await db
      .from('events')
      .update({ assigned_to_id: parsed.data.assigned_to_id })
      .eq('id', eventId)
      .select('*')
      .single();

    if (error || !updated) {
      return c.json({ detail: 'No se pudo asignar el evento.' }, 500);
    }

    return c.json({ ...updated, can_edit: true, can_complete: true });
  });

  // --- Compartir eventos ---
  router.post('/:id/share', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const eventId = c.req.param('id');
    const raw = await c.req.json().catch(() => null);
    const parsed = EventShareCreateSchema.safeParse(raw);

    if (!parsed.success) {
      return c.json(
        {
          detail: parsed.error.issues[0]?.message ?? 'Datos inválidos para compartir.',
          issues: parsed.error.flatten().fieldErrors,
        },
        422
      );
    }

    const { data: event } = await db
      .from('events')
      .select('id, owner_id')
      .eq('id', eventId)
      .maybeSingle();

    if (!event) return c.json({ detail: 'Evento no encontrado.' }, 404);
    if (event.owner_id !== user.id) {
      return c.json({ detail: 'Solo el creador puede compartir este evento.' }, 403);
    }

    let targetUserId = parsed.data.shared_with_user_id;
    let targetProfile: { id: string; full_name: string; email: string; color?: string | null } | null =
      null;

    if (!targetUserId && parsed.data.email) {
      const normalizedEmail = parsed.data.email.trim().toLowerCase();
      const { data: foundByEmail } = await db
        .from('profiles')
        .select('id, full_name, email, color')
        .eq('email', normalizedEmail)
        .maybeSingle();

      if (!foundByEmail) {
        return c.json(
          { detail: 'No se encontró ningún usuario con ese correo electrónico.' },
          404
        );
      }
      targetUserId = foundByEmail.id as string;
      targetProfile = foundByEmail as {
        id: string;
        full_name: string;
        email: string;
        color?: string | null;
      };
    } else if (targetUserId) {
      const { data: foundById } = await db
        .from('profiles')
        .select('id, full_name, email, color')
        .eq('id', targetUserId)
        .maybeSingle();
      if (!foundById) {
        return c.json({ detail: 'Usuario no encontrado.' }, 404);
      }
      targetProfile = foundById as {
        id: string;
        full_name: string;
        email: string;
        color?: string | null;
      };
    }

    if (!targetUserId) {
      return c.json({ detail: 'Debes indicar un usuario o correo electrónico.' }, 422);
    }
    if (targetUserId === user.id) {
      return c.json({ detail: 'No puedes compartir un evento contigo mismo.' }, 400);
    }

    const { data: share, error } = await db
      .from('event_shares')
      .insert({
        event_id: eventId,
        shared_with_user_id: targetUserId,
        can_edit: parsed.data.can_edit,
      })
      .select('*')
      .single();

    if (error || !share) {
      return c.json({ detail: 'El evento ya está compartido o el usuario no es válido.' }, 400);
    }

    return c.json(
      {
        ...share,
        shared_with_user: targetProfile
          ? {
              id: targetProfile.id,
              full_name: targetProfile.full_name,
              email: targetProfile.email,
              color: targetProfile.color ?? '#06b6d4',
            }
          : null,
      },
      201
    );
  });

  router.get('/:id/shares', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const eventId = c.req.param('id');

    const { data: event } = await db
      .from('events')
      .select('id, owner_id')
      .eq('id', eventId)
      .maybeSingle();

    if (!event) return c.json({ detail: 'Evento no encontrado.' }, 404);
    if (event.owner_id !== user.id) {
      return c.json({ detail: 'Solo el creador puede ver los compartidos.' }, 403);
    }

    const { data: shares } = await db
      .from('event_shares')
      .select('*')
      .eq('event_id', eventId);

    const shareRows = shares ?? [];
    if (shareRows.length === 0) {
      return c.json([]);
    }

    const userIds = Array.from(
      new Set(shareRows.map((s) => s.shared_with_user_id as string).filter(Boolean))
    );
    const { data: profiles } = await db
      .from('profiles')
      .select('id, full_name, email, color')
      .in('id', userIds);

    const profileMap = new Map<
      string,
      { id: string; full_name: string; email: string; color: string }
    >();
    for (const p of profiles ?? []) {
      profileMap.set(p.id as string, {
        id: p.id as string,
        full_name: p.full_name as string,
        email: p.email as string,
        color: (p.color as string | null) ?? '#06b6d4',
      });
    }

    const hydrated = shareRows.map((s) => ({
      ...s,
      shared_with_user: profileMap.get(s.shared_with_user_id as string) ?? null,
    }));

    return c.json(hydrated);
  });

  router.delete('/:id/shares/:shareId', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const eventId = c.req.param('id');
    const shareId = c.req.param('shareId');

    const { data: event } = await db
      .from('events')
      .select('id, owner_id')
      .eq('id', eventId)
      .maybeSingle();

    if (!event) return c.json({ detail: 'Evento no encontrado.' }, 404);
    if (event.owner_id !== user.id) {
      return c.json({ detail: 'Solo el creador puede dejar de compartir.' }, 403);
    }

    const { error: delShareErr } = await db
      .from('event_shares')
      .delete()
      .eq('id', shareId)
      .eq('event_id', eventId);
    if (delShareErr) {
      return c.json({ detail: 'No se pudo revocar el acceso.' }, 500);
    }
    return c.body(null, 204);
  });

  return router;
}
