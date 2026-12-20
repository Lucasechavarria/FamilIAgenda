import { Hono } from 'hono';
import { MetricsRangeSchema } from '../../src/shared/schemas';
import type { AppEnv } from '../lib/context';
import { getUserFamilyMembership } from '../lib/context';
import { getLevelName } from '../lib/gamification';

export function createMetricsRouter() {
  const router = new Hono<AppEnv>();

  router.get('/', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const rangeParam = c.req.query('range') ?? 'month';
    const parsedRange = MetricsRangeSchema.safeParse(rangeParam);
    const range = parsedRange.success ? parsedRange.data : 'month';

    const tzOffsetRaw = Number.parseInt(c.req.query('tzOffset') ?? '0', 10);
    const safeOffset = Number.isFinite(tzOffsetRaw)
      ? Math.max(-840, Math.min(840, tzOffsetRaw))
      : 0;

    const membership = await getUserFamilyMembership(db, user.id);
    if (!membership) {
      return c.json({
        totalEvents: 0,
        completedEvents: 0,
        pendingEvents: 0,
        eventsThisWeek: 0,
        eventsThisMonth: 0,
        totalTasks: 0,
        completedTasks: 0,
        pendingTasks: 0,
        categoryBreakdown: {},
        memberStats: [],
      });
    }

    const familyId = membership.family_id;
    const now = new Date();
    const nowMs = now.getTime();
    const dayMs = 24 * 60 * 60_000;

    // Ventana semana calendario actual en horario local (lunes 00:00 local -> próximo lunes 00:00 local)
    const localNow = new Date(nowMs - safeOffset * 60_000);
    const localDay = localNow.getUTCDay(); // 0=Dom..6=Sáb
    const diffToMonday = localDay === 0 ? 6 : localDay - 1;
    const startOfWeekMs =
      Date.UTC(
        localNow.getUTCFullYear(),
        localNow.getUTCMonth(),
        localNow.getUTCDate() - diffToMonday
      ) +
      safeOffset * 60_000;
    const endOfWeekMs = startOfWeekMs + 7 * dayMs;

    // Ventana mes calendario actual en horario local
    const startOfMonthMs =
      Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), 1) +
      safeOffset * 60_000;
    const endOfMonthMs =
      Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth() + 1, 1) +
      safeOffset * 60_000;

    // Ventana del filtro `range` (aplicada a eventos y tareas por igual)
    let rangeMinMs: number | null = null;
    let rangeMaxMs: number | null = null;
    if (range === 'week') {
      rangeMinMs = nowMs - 7 * dayMs;
      rangeMaxMs = nowMs + 7 * dayMs;
    } else if (range === 'month') {
      rangeMinMs = nowMs - 30 * dayMs;
      rangeMaxMs = nowMs + 30 * dayMs;
    }

    const [{ data: eventsRaw }, { data: tasksRaw }, { data: membersRaw }] = await Promise.all([
      db.from('events').select('*').eq('family_id', familyId).limit(1000),
      db.from('tasks').select('*').eq('family_id', familyId).limit(1000),
      db.from('family_members').select('user_id').eq('family_id', familyId),
    ]);

    // Excluir eventos cancelados y privados de otros usuarios
    const allVisibleEvents = (eventsRaw ?? []).filter((e) => {
      if (e.status === 'cancelled') return false;
      if (
        e.visibility === 'private' &&
        e.owner_id !== user.id &&
        e.assigned_to_id !== user.id
      ) {
        return false;
      }
      return true;
    });

    const events =
      rangeMinMs !== null && rangeMaxMs !== null
        ? allVisibleEvents.filter((e) => {
            const t = new Date(e.start_time as string).getTime();
            return t >= rangeMinMs! && t <= rangeMaxMs!;
          })
        : allVisibleEvents;

    const allTasks = (tasksRaw ?? []).filter((t) => t.status !== 'cancelled');
    const tasks =
      rangeMinMs !== null && rangeMaxMs !== null
        ? allTasks.filter((t) => {
            const ref = (t.due_date as string | null) ?? (t.created_at as string | null);
            if (!ref) return true;
            const ms = new Date(ref).getTime();
            return ms >= rangeMinMs! && ms <= rangeMaxMs!;
          })
        : allTasks;

    const totalEvents = events.length;
    const completedEvents = events.filter((e) => e.status === 'completed').length;
    const pendingEvents = totalEvents - completedEvents;

    const eventsThisWeek = allVisibleEvents.filter((e) => {
      const t = new Date(e.start_time as string).getTime();
      return t >= startOfWeekMs && t < endOfWeekMs;
    }).length;
    const eventsThisMonth = allVisibleEvents.filter((e) => {
      const t = new Date(e.start_time as string).getTime();
      return t >= startOfMonthMs && t < endOfMonthMs;
    }).length;

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === 'completed').length;
    const pendingTasks = totalTasks - completedTasks;

    const categoryBreakdown: Record<string, number> = {};
    for (const ev of events) {
      const cat = (ev.category as string) || 'general';
      categoryBreakdown[cat] = (categoryBreakdown[cat] ?? 0) + 1;
    }

    const userIds = (membersRaw ?? []).map((m) => m.user_id as string);
    const { data: profiles } =
      userIds.length > 0
        ? await db
            .from('profiles')
            .select('id, full_name, color, points, level')
            .in('id', userIds)
        : { data: [] };

    const memberStats = (profiles ?? []).map((p) => {
      const assignedEvents = events.filter(
        (e) =>
          e.assigned_to_id === p.id ||
          (!e.assigned_to_id && e.completed_by_id === p.id)
      );
      const assignedTasks = tasks.filter(
        (t) =>
          t.assigned_to_id === p.id ||
          (!t.assigned_to_id && t.completed_by_id === p.id)
      );
      const assignedCount = assignedEvents.length + assignedTasks.length;
      const completedCount =
        assignedEvents.filter((e) => e.status === 'completed').length +
        assignedTasks.filter((t) => t.status === 'completed').length;
      const completionRate =
        assignedCount > 0 ? Math.round((completedCount / assignedCount) * 1000) / 10 : 0;
      const level = p.level ?? 1;

      return {
        user_id: p.id,
        user_name: p.full_name,
        color: p.color ?? '#06b6d4',
        assigned_count: assignedCount,
        completed_count: completedCount,
        completion_rate: completionRate,
        points: p.points ?? 0,
        level,
        level_name: getLevelName(level),
      };
    });

    memberStats.sort((a, b) => b.points - a.points);

    return c.json({
      totalEvents,
      completedEvents,
      pendingEvents,
      eventsThisWeek,
      eventsThisMonth,
      totalTasks,
      completedTasks,
      pendingTasks,
      categoryBreakdown,
      memberStats,
    });
  });

  return router;
}
