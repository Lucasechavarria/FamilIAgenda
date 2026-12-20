import { Hono, type Context } from 'hono';
import * as webpushModule from 'web-push';
import type { PushSubscription as WebPushSubscription } from 'web-push';
import type { AppDeps, AppEnv } from '../lib/context';
import { getSupabaseAdmin } from '../lib/supabase';

type WebPushLib = typeof webpushModule;
const webpush: WebPushLib =
  (webpushModule as unknown as { default?: WebPushLib }).default ?? webpushModule;

function normalizeVapidSubject(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'mailto:admin@familiagenda.app';
  if (
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }
  if (trimmed.includes('@')) {
    return `mailto:${trimmed}`;
  }
  return trimmed;
}

interface ReminderItem {
  id: string;
  kind: 'event' | 'task';
  phase: 'pre' | 'post';
  title: string;
  whenIso: string;
  preMinutes: number;
  userIds: string[];
}

function parsePreMinutes(config: unknown): number[] {
  if (config && typeof config === 'object' && 'pre' in config) {
    const rawPre = (config as { pre?: unknown }).pre;
    if (Array.isArray(rawPre)) {
      return rawPre
        .map((n) => (typeof n === 'number' ? Math.floor(n) : Number.NaN))
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 1440);
    }
  }
  return [15];
}

function wantsPostReminder(config: unknown): boolean {
  return Boolean(
    config &&
      typeof config === 'object' &&
      'post' in config &&
      (config as { post?: unknown }).post === true
  );
}

function getPushStatusCode(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'statusCode' in err) {
    const code = (err as { statusCode?: unknown }).statusCode;
    return typeof code === 'number' ? code : undefined;
  }
  return undefined;
}

export function createCronRouter(deps?: AppDeps) {
  const router = new Hono<AppEnv>();

  const handleReminders = async (c: Context<AppEnv>) => {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (!cronSecret) {
      return c.json({ detail: 'CRON_SECRET no está configurado en el servidor.' }, 503);
    }

    const authHeader = c.req.header('Authorization') || c.req.header('authorization') || '';
    if (authHeader !== `Bearer ${cronSecret}`) {
      return c.json({ detail: 'No autorizado.' }, 401);
    }

    const customSender = deps?.sendPush;
    const vapidPublicKey = (
      process.env.VAPID_PUBLIC_KEY ||
      process.env.VITE_VAPID_PUBLIC_KEY ||
      ''
    ).trim();
    const vapidPrivateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
    const vapidSubject = normalizeVapidSubject(process.env.VAPID_SUBJECT);

    if (!customSender && (!vapidPublicKey || !vapidPrivateKey)) {
      return c.json({
        skipped: true,
        reason: 'VAPID no configurado',
        sent: 0,
        removedSubscriptions: 0,
      });
    }

    if (!customSender) {
      webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
    }

    const sendFn =
      customSender ??
      (async (subscription: Record<string, unknown>, payload: string) => {
        await webpush.sendNotification(
          subscription as unknown as WebPushSubscription,
          payload
        );
      });

    let db;
    try {
      db = deps?.getDb ? deps.getDb() : getSupabaseAdmin();
    } catch (err) {
      return c.json(
        { detail: err instanceof Error ? err.message : 'Error de configuración de base de datos' },
        500
      );
    }

    const windowRaw = Number.parseInt(c.req.query('windowMinutes') ?? '15', 10);
    const windowMinutes = Number.isFinite(windowRaw)
      ? Math.min(Math.max(windowRaw, 1), 1440)
      : 15;

    const nowMs = Date.now();
    const windowMs = windowMinutes * 60_000;
    const windowStartMs = nowMs - windowMs;
    const maxLookaheadMs = (windowMinutes + 1440) * 60_000; // soporta pre hasta 24h
    const windowStartIso = new Date(windowStartMs).toISOString();
    const nowIso = new Date(nowMs).toISOString();
    const toIso = new Date(nowMs + maxLookaheadMs).toISOString();

    const [{ data: events }, { data: postEvents }, { data: tasks }] = await Promise.all([
      db
        .from('events')
        .select('id, title, start_time, end_time, status, owner_id, assigned_to_id, notification_config')
        .eq('status', 'pending')
        .gte('start_time', nowIso)
        .lte('start_time', toIso)
        .limit(200),
      db
        .from('events')
        .select('id, title, start_time, end_time, status, owner_id, assigned_to_id, notification_config')
        .eq('status', 'pending')
        .gt('end_time', windowStartIso)
        .lte('end_time', nowIso)
        .limit(200),
      db
        .from('tasks')
        .select('id, title, due_date, status, created_by_id, assigned_to_id, notification_config')
        .eq('status', 'pending')
        .gt('due_date', windowStartIso)
        .lte('due_date', toIso)
        .limit(200),
    ]);

    const reminders: ReminderItem[] = [];

    for (const ev of events ?? []) {
      const startMs = new Date(String(ev.start_time)).getTime();
      if (Number.isNaN(startMs)) continue;
      const preList = parsePreMinutes(ev.notification_config);
      const userIds = Array.from(
        new Set(
          [ev.owner_id, ev.assigned_to_id].filter(
            (id): id is string => typeof id === 'string' && id.length > 0
          )
        )
      );
      if (userIds.length === 0) continue;

      for (const preMinutes of preList) {
        const triggerMs = startMs - preMinutes * 60_000;
        if (triggerMs > windowStartMs && triggerMs <= nowMs) {
          reminders.push({
            id: String(ev.id),
            kind: 'event',
            phase: 'pre',
            title: String(ev.title),
            whenIso: String(ev.start_time),
            preMinutes,
            userIds,
          });
          break;
        }
      }
    }

    for (const ev of postEvents ?? []) {
      if (!wantsPostReminder(ev.notification_config)) continue;
      const endMs = new Date(String(ev.end_time)).getTime();
      if (Number.isNaN(endMs) || endMs <= windowStartMs || endMs > nowMs) continue;
      const userIds = Array.from(
        new Set(
          [ev.owner_id, ev.assigned_to_id].filter(
            (id): id is string => typeof id === 'string' && id.length > 0
          )
        )
      );
      if (userIds.length === 0) continue;
      reminders.push({
        id: String(ev.id),
        kind: 'event',
        phase: 'post',
        title: String(ev.title),
        whenIso: String(ev.end_time),
        preMinutes: 0,
        userIds,
      });
    }

    for (const task of tasks ?? []) {
      if (!task.due_date) continue;
      const dueMs = new Date(String(task.due_date)).getTime();
      if (Number.isNaN(dueMs)) continue;
      const userIds = Array.from(
        new Set(
          [task.assigned_to_id, task.created_by_id].filter(
            (id): id is string => typeof id === 'string' && id.length > 0
          )
        )
      );
      if (userIds.length === 0) continue;

      let matchedPre = false;
      const preList = parsePreMinutes(task.notification_config);
      for (const preMinutes of preList) {
        const triggerMs = dueMs - preMinutes * 60_000;
        if (triggerMs > windowStartMs && triggerMs <= nowMs) {
          reminders.push({
            id: String(task.id),
            kind: 'task',
            phase: 'pre',
            title: String(task.title),
            whenIso: String(task.due_date),
            preMinutes,
            userIds,
          });
          matchedPre = true;
          break;
        }
      }

      if (!matchedPre && wantsPostReminder(task.notification_config) && dueMs > windowStartMs && dueMs <= nowMs) {
        reminders.push({
          id: String(task.id),
          kind: 'task',
          phase: 'post',
          title: String(task.title),
          whenIso: String(task.due_date),
          preMinutes: 0,
          userIds,
        });
      }
    }

    if (reminders.length === 0) {
      return c.json({ skipped: false, matched: 0, sent: 0, removedSubscriptions: 0 });
    }

    const targetUserIds = Array.from(new Set(reminders.flatMap((r) => r.userIds)));
    const { data: subs } = await db
      .from('notification_subscriptions')
      .select('id, user_id, endpoint, subscription')
      .in('user_id', targetUserIds);

    const subsByUser = new Map<
      string,
      Array<{ id: string; endpoint: string; subscription: Record<string, unknown> }>
    >();
    for (const s of subs ?? []) {
      const uid = String(s.user_id);
      const list = subsByUser.get(uid) ?? [];
      list.push({
        id: String(s.id),
        endpoint: String(s.endpoint),
        subscription: (s.subscription as Record<string, unknown>) ?? {},
      });
      subsByUser.set(uid, list);
    }

    let sent = 0;
    const staleEndpoints = new Set<string>();

    for (const rem of reminders) {
      const payload = JSON.stringify(
        rem.phase === 'post'
          ? {
              title: '¿Lo hiciste?',
              body: `¿Pudiste completar "${rem.title}"?`,
              url: '/',
            }
          : {
              title: rem.kind === 'event' ? 'Recordatorio de evento' : 'Recordatorio de tarea',
              body:
                rem.preMinutes === 0
                  ? `${rem.title} comienza ahora.`
                  : `${rem.title} en ${rem.preMinutes} min.`,
              url: '/',
            }
      );

      for (const uid of rem.userIds) {
        const userSubs = subsByUser.get(uid) ?? [];
        for (const sub of userSubs) {
          if (staleEndpoints.has(sub.endpoint)) continue;
          try {
            await sendFn(sub.subscription, payload);
            sent += 1;
          } catch (err) {
            const statusCode = getPushStatusCode(err);
            if (statusCode === 404 || statusCode === 410) {
              staleEndpoints.add(sub.endpoint);
            }
          }
        }
      }
    }

    let removedSubscriptions = 0;
    if (staleEndpoints.size > 0) {
      const endpoints = Array.from(staleEndpoints);
      const { error: delErr } = await db
        .from('notification_subscriptions')
        .delete()
        .in('endpoint', endpoints);
      if (delErr) {
        console.error('[cron/reminders] Error eliminando suscripciones expiradas:', delErr.message);
      } else {
        removedSubscriptions = endpoints.length;
      }
    }

    return c.json({
      skipped: false,
      matched: reminders.length,
      sent,
      removedSubscriptions,
    });
  };

  router.get('/reminders', handleReminders);
  router.post('/reminders', handleReminders);

  return router;
}
