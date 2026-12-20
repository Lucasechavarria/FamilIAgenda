import { Hono } from 'hono';
import type { SearchResultItem } from '../../src/shared/schemas';
import type { AppEnv } from '../lib/context';
import { getUserFamilyMembership } from '../lib/context';
import { sanitizeEventForViewer, type EventRow } from '../lib/privacy';

export function buildPostgrestOrPattern(input: string): {
  plainPattern: string;
  quotedOrPattern: string;
} {
  const ilikeSafe = input
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/[%_\\]/g, '\\$&');
  const plainPattern = `%${ilikeSafe}%`;
  const quotedOrPattern = `"${plainPattern.replace(/"/g, '\\"')}"`;
  return { plainPattern, quotedOrPattern };
}

export function createSearchRouter() {
  const router = new Hono<AppEnv>();

  router.get('/', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const q = (c.req.query('q') ?? '').trim();

    if (q.length < 2) {
      return c.json({ detail: 'El término de búsqueda debe tener al menos 2 caracteres.' }, 422);
    }

    const typesParam = c.req.query('types');
    const validTypes = new Set(['events', 'tasks', 'chat']);
    const searchTypes = typesParam
      ? new Set(
          typesParam
            .split(',')
            .map((t) => t.trim().toLowerCase())
            .filter((t) => validTypes.has(t))
        )
      : validTypes;

    const limitRaw = Number.parseInt(c.req.query('limit') ?? '8', 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 50) : 8;

    const [membership, { data: shareRows }] = await Promise.all([
      getUserFamilyMembership(db, user.id),
      db.from('event_shares').select('event_id').eq('shared_with_user_id', user.id),
    ]);

    const sharedIds = (shareRows ?? []).map((s) => s.event_id as string);
    const sharedSet = new Set(sharedIds);
    const familyId = membership?.family_id ?? null;
    const { plainPattern, quotedOrPattern } = buildPostgrestOrPattern(q);

    const events: SearchResultItem[] = [];
    const tasks: SearchResultItem[] = [];
    const chat: SearchResultItem[] = [];

    if (searchTypes.has('events')) {
      const orClause = `title.ilike.${quotedOrPattern},description.ilike.${quotedOrPattern}`;
      const primaryQuery = familyId
        ? db
            .from('events')
            .select('*')
            .eq('family_id', familyId)
            .or(orClause)
            .order('start_time', { ascending: false })
            .limit(limit * 2)
        : db
            .from('events')
            .select('*')
            .eq('owner_id', user.id)
            .or(orClause)
            .order('start_time', { ascending: false })
            .limit(limit * 2);

      const { data: primaryRows } = await primaryQuery;
      const combined: EventRow[] = [];
      const seen = new Set<string>();

      for (const r of (primaryRows ?? []) as EventRow[]) {
        if (!seen.has(r.id)) {
          seen.add(r.id);
          combined.push(r);
        }
      }

      if (sharedIds.length > 0) {
        const { data: sharedRows } = await db
          .from('events')
          .select('*')
          .in('id', sharedIds)
          .or(orClause)
          .order('start_time', { ascending: false })
          .limit(limit * 2);

        for (const r of (sharedRows ?? []) as EventRow[]) {
          if (!seen.has(r.id)) {
            seen.add(r.id);
            combined.push(r);
          }
        }
      }

      combined.sort((a, b) =>
        String(b.start_time ?? '').localeCompare(String(a.start_time ?? ''))
      );

      for (const raw of combined) {
        const isShared = sharedSet.has(raw.id);
        // FIX privacidad: nunca devolver eventos privados ajenos (ni siquiera título real) salvo compartidos explícitos
        if (
          raw.visibility === 'private' &&
          raw.owner_id !== user.id &&
          raw.assigned_to_id !== user.id &&
          !isShared
        ) {
          continue;
        }
        const safe = sanitizeEventForViewer(raw, user.id, isShared);
        if (!safe) continue;
        events.push({
          id: safe.id,
          type: 'event',
          title: safe.title,
          subtitle: safe.description ?? null,
          category: safe.category,
          status: safe.status,
          date: safe.start_time,
          family_id: safe.family_id ?? null,
        });
        if (events.length >= limit) break;
      }
    }

    if (familyId && searchTypes.has('tasks')) {
      const { data: rows } = await db
        .from('tasks')
        .select('*')
        .eq('family_id', familyId)
        .or(`title.ilike.${quotedOrPattern},description.ilike.${quotedOrPattern}`)
        .order('due_date', { ascending: false, nullsFirst: false })
        .limit(limit);

      for (const t of rows ?? []) {
        tasks.push({
          id: t.id as string,
          type: 'task',
          title: t.title as string,
          subtitle: (t.description as string | null) ?? null,
          category: t.priority as string,
          status: t.status as string,
          date: (t.due_date as string | null) ?? null,
          family_id: t.family_id as string,
        });
      }
    }

    if (familyId && searchTypes.has('chat')) {
      const { data: rows } = await db
        .from('chat_messages')
        .select('id, content, created_at, family_id, user_id')
        .eq('family_id', familyId)
        .ilike('content', plainPattern)
        .order('created_at', { ascending: false })
        .limit(limit);

      const senderIds = Array.from(
        new Set((rows ?? []).map((r) => r.user_id as string))
      );
      const { data: profiles } =
        senderIds.length > 0
          ? await db.from('profiles').select('id, full_name').in('id', senderIds)
          : { data: [] };
      const nameById = new Map<string, string>();
      for (const p of profiles ?? []) {
        nameById.set(p.id as string, p.full_name as string);
      }

      for (const m of rows ?? []) {
        const text = m.content as string;
        const sender = nameById.get(m.user_id as string) ?? 'Miembro';
        chat.push({
          id: m.id as string,
          type: 'chat',
          title: text.length > 120 ? `${text.slice(0, 120)}…` : text,
          subtitle: `Enviado por ${sender}`,
          category: null,
          status: null,
          date: m.created_at as string,
          family_id: m.family_id as string,
        });
      }
    }

    return c.json({
      query: q,
      total: events.length + tasks.length + chat.length,
      events,
      tasks,
      chat,
    });
  });

  return router;
}
