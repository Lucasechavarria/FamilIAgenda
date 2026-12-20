import { Hono } from 'hono';
import { TaskCreateSchema, TaskUpdateSchema } from '../../src/shared/schemas';
import type { AppEnv } from '../lib/context';
import { getUserFamilyMembership, isUserInFamily } from '../lib/context';
import { awardXp } from '../lib/gamification';
import { generateRecurringDates, getNextOccurrence } from '../lib/recurrence';

export function createTasksRouter() {
  const router = new Hono<AppEnv>();

  async function ensureNextRecurringTask(
    db: AppEnv['Variables']['db'],
    task: Record<string, unknown>,
    familyId: string,
    userId: string
  ) {
    if (!task.is_recurring || !task.recurrence_pattern || !task.due_date || task.parent_id) {
      return;
    }
    const nextDate = getNextOccurrence(
      String(task.recurrence_pattern),
      String(task.due_date)
    );
    if (!nextDate) return;

    const { data: futureChild } = await db
      .from('tasks')
      .select('id')
      .eq('parent_id', task.id as string)
      .eq('status', 'pending')
      .gt('due_date', String(task.due_date))
      .limit(1)
      .maybeSingle();

    if (futureChild) return;

    const { error: childErr } = await db.from('tasks').insert({
      title: task.title,
      description: task.description ?? null,
      due_date: nextDate.toISOString(),
      priority: task.priority,
      category: task.category,
      status: 'pending',
      assigned_to_id: task.assigned_to_id ?? null,
      family_id: familyId,
      created_by_id: userId,
      is_recurring: true,
      recurrence_pattern: task.recurrence_pattern,
      parent_id: task.id,
      notification_config: task.notification_config ?? { pre: [15], post: false },
    });
    if (childErr) {
      console.error('[tasks] Error insertando recurrencias:', childErr.message);
    }
  }

  async function hydrateAssignees(
    db: AppEnv['Variables']['db'],
    tasks: Array<Record<string, unknown>>
  ) {
    const assigneeIds = Array.from(
      new Set(
        tasks
          .map((t) => t.assigned_to_id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      )
    );

    if (assigneeIds.length === 0) {
      return tasks.map((t) => ({ ...t, assigned_to: null }));
    }

    const { data: profiles } = await db
      .from('profiles')
      .select('id, full_name, avatar_url, color')
      .in('id', assigneeIds);

    const byId = new Map<string, Record<string, unknown>>();
    for (const p of profiles ?? []) {
      byId.set(p.id as string, p);
    }

    return tasks.map((t) => ({
      ...t,
      assigned_to:
        typeof t.assigned_to_id === 'string' ? byId.get(t.assigned_to_id) ?? null : null,
    }));
  }

  router.get('/', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json([]);
    }

    const status = c.req.query('status');
    const dateParam = c.req.query('date'); // YYYY-MM-DD local
    const tzOffsetParam = c.req.query('tzOffset'); // minutos (ej. 180 para UTC-3)

    let query = db
      .from('tasks')
      .select('*')
      .eq('family_id', membership.family_id);

    if (status) {
      query = query.eq('status', status);
    }

    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const tzOffsetMin = tzOffsetParam ? Number.parseInt(tzOffsetParam, 10) : 0;
      const safeOffset = Number.isFinite(tzOffsetMin) ? tzOffsetMin : 0;
      const [y, m, d] = dateParam.split('-').map(Number);
      // Medianoche local convertida a UTC: Date.UTC(...) + tzOffsetMin * 60000
      const startUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) + safeOffset * 60_000);
      const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60_000);
      query = query
        .gte('due_date', startUtc.toISOString())
        .lt('due_date', endUtc.toISOString());
    }

    const { data, error } = await query
      .order('due_date', { ascending: true, nullsFirst: false })
      .limit(200);

    if (error) {
      return c.json({ detail: 'Error al cargar las tareas.' }, 500);
    }

    const hydrated = await hydrateAssignees(db, (data ?? []) as Array<Record<string, unknown>>);
    return c.json(hydrated);
  });

  router.get('/:id', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const taskId = c.req.param('id');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json({ detail: 'Debes pertenecer a una familia.' }, 400);
    }

    const { data: task } = await db
      .from('tasks')
      .select('*')
      .eq('id', taskId)
      .eq('family_id', membership.family_id)
      .maybeSingle();

    if (!task) {
      return c.json({ detail: 'Tarea no encontrada.' }, 404);
    }

    const [hydrated] = await hydrateAssignees(db, [task as Record<string, unknown>]);
    return c.json(hydrated);
  });

  router.post('/', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json(
        { detail: 'El usuario no pertenece a ninguna familia. Crea o únete a una para continuar.' },
        400
      );
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = TaskCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        {
          detail: parsed.error.issues[0]?.message ?? 'Datos de tarea inválidos',
          issues: parsed.error.flatten().fieldErrors,
        },
        422
      );
    }

    const input = parsed.data;
    if (input.assigned_to_id) {
      const targetMem = await isUserInFamily(db, input.assigned_to_id, membership.family_id);
      if (!targetMem) {
        return c.json({ detail: 'El usuario asignado no pertenece a tu familia.' }, 400);
      }
    }

    const { data: created, error } = await db
      .from('tasks')
      .insert({
        title: input.title,
        description: input.description ?? null,
        due_date: input.due_date ?? null,
        priority: input.priority,
        category: input.category,
        status: 'pending',
        assigned_to_id: input.assigned_to_id ?? null,
        family_id: membership.family_id,
        created_by_id: user.id,
        is_recurring: input.is_recurring,
        recurrence_pattern: input.recurrence_pattern ?? null,
        parent_id: input.parent_id ?? null,
        notification_config: input.notification_config ?? { pre: [15], post: false },
      })
      .select('*')
      .single();

    if (error || !created) {
      return c.json({ detail: 'Error al crear la tarea.' }, 500);
    }

    if (created.is_recurring && created.recurrence_pattern && created.due_date) {
      const occs = generateRecurringDates(created.recurrence_pattern, created.due_date, {
        maxWeeksAhead: 12,
        maxOccurrences: 20,
      });
      if (occs.length > 0) {
        const children = occs.map((occ) => ({
          title: created.title,
          description: created.description,
          due_date: occ.toISOString(),
          priority: created.priority,
          category: created.category,
          status: 'pending',
          assigned_to_id: created.assigned_to_id,
          family_id: membership.family_id,
          created_by_id: user.id,
          is_recurring: true,
          recurrence_pattern: created.recurrence_pattern,
          parent_id: created.id,
          notification_config: created.notification_config,
        }));
        const { error: childErr } = await db.from('tasks').insert(children);
        if (childErr) {
          console.error('[tasks] Error insertando recurrencias:', childErr.message);
        }
      }
    }

    const [hydrated] = await hydrateAssignees(db, [created as Record<string, unknown>]);
    return c.json(hydrated, 201);
  });

  router.patch('/:id', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const taskId = c.req.param('id');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json({ detail: 'Debes pertenecer a una familia.' }, 400);
    }

    const { data: existing } = await db
      .from('tasks')
      .select('*')
      .eq('id', taskId)
      .eq('family_id', membership.family_id)
      .maybeSingle();

    if (!existing) {
      return c.json({ detail: 'Tarea no encontrada.' }, 404);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = TaskUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        {
          detail: parsed.error.issues[0]?.message ?? 'Datos de actualización inválidos',
          issues: parsed.error.flatten().fieldErrors,
        },
        422
      );
    }

    // FIX bug Python `NameError: task_data`: usar parsed.data de forma estricta
    const taskData: Record<string, unknown> = { ...parsed.data };

    if (typeof taskData.assigned_to_id === 'string' && taskData.assigned_to_id) {
      const targetMem = await isUserInFamily(
        db,
        taskData.assigned_to_id,
        membership.family_id
      );
      if (!targetMem) {
        return c.json({ detail: 'El usuario asignado no pertenece a tu familia.' }, 400);
      }
    }

    const becomingCompleted =
      taskData.status === 'completed' && existing.status !== 'completed';
    const firstTimeCompleted = becomingCompleted && !existing.completed_at;
    if (becomingCompleted) {
      taskData.completed_at = existing.completed_at ?? new Date().toISOString();
      taskData.completed_by_id = user.id;
    }

    const { data: updated, error } = await db
      .from('tasks')
      .update(taskData)
      .eq('id', taskId)
      .select('*')
      .single();

    if (error || !updated) {
      return c.json({ detail: 'Error al actualizar la tarea.' }, 500);
    }

    if (firstTimeCompleted) {
      await awardXp(db, user.id, membership.family_id, 10);
    }
    if (becomingCompleted) {
      await ensureNextRecurringTask(db, existing as Record<string, unknown>, membership.family_id, user.id);
    }

    // Si es tarea padre y cambió recurrencia o fecha, regenerar instancias futuras pendientes
    const recurrenceOrDueChanged =
      parsed.data.is_recurring !== undefined ||
      parsed.data.recurrence_pattern !== undefined ||
      parsed.data.due_date !== undefined;

    if (!existing.parent_id && recurrenceOrDueChanged) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      await db
        .from('tasks')
        .delete()
        .eq('parent_id', taskId)
        .eq('status', 'pending')
        .gt('due_date', nowIso);

      if (updated.is_recurring && updated.recurrence_pattern && updated.due_date) {
        const occs = generateRecurringDates(updated.recurrence_pattern, updated.due_date, {
          maxWeeksAhead: 12,
          maxOccurrences: 20,
        }).filter((occ) => occ.getTime() > nowMs);
        if (occs.length > 0) {
          const children = occs.map((occ) => ({
            title: updated.title,
            description: updated.description,
            due_date: occ.toISOString(),
            priority: updated.priority,
            category: updated.category,
            status: 'pending',
            assigned_to_id: updated.assigned_to_id,
            family_id: membership.family_id,
            created_by_id: updated.created_by_id ?? user.id,
            is_recurring: true,
            recurrence_pattern: updated.recurrence_pattern,
            parent_id: updated.id,
            notification_config: updated.notification_config,
          }));
          const { error: childErr } = await db.from('tasks').insert(children);
          if (childErr) {
            console.error('[tasks] Error insertando recurrencias:', childErr.message);
          }
        }
      }
    }

    const [hydrated] = await hydrateAssignees(db, [updated as Record<string, unknown>]);
    return c.json(hydrated);
  });

  router.post('/:id/complete', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const taskId = c.req.param('id');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json({ detail: 'Debes pertenecer a una familia.' }, 400);
    }

    const { data: existing } = await db
      .from('tasks')
      .select('*')
      .eq('id', taskId)
      .eq('family_id', membership.family_id)
      .maybeSingle();

    if (!existing) {
      return c.json({ detail: 'Tarea no encontrada.' }, 404);
    }

    if (existing.status === 'completed') {
      const [hydrated] = await hydrateAssignees(db, [existing as Record<string, unknown>]);
      return c.json(hydrated);
    }

    const { data: updated, error } = await db
      .from('tasks')
      .update({
        status: 'completed',
        completed_at: existing.completed_at ?? new Date().toISOString(),
        completed_by_id: user.id,
      })
      .eq('id', taskId)
      .select('*')
      .single();

    if (error || !updated) {
      return c.json({ detail: 'Error al completar la tarea.' }, 500);
    }

    if (!existing.completed_at) {
      await awardXp(db, user.id, membership.family_id, 10);
    }
    await ensureNextRecurringTask(db, existing as Record<string, unknown>, membership.family_id, user.id);

    const [hydrated] = await hydrateAssignees(db, [updated as Record<string, unknown>]);
    return c.json(hydrated);
  });

  router.delete('/:id', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const taskId = c.req.param('id');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json({ detail: 'Debes pertenecer a una familia.' }, 400);
    }

    const { data: existing } = await db
      .from('tasks')
      .select('id')
      .eq('id', taskId)
      .eq('family_id', membership.family_id)
      .maybeSingle();

    if (!existing) {
      return c.json({ detail: 'Tarea no encontrada.' }, 404);
    }

    const { error } = await db.from('tasks').delete().eq('id', taskId);
    if (error) {
      return c.json({ detail: 'Error al eliminar la tarea.' }, 500);
    }

    return c.body(null, 204);
  });

  return router;
}
