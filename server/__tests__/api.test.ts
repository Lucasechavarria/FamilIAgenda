// @vitest-environment node
import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MockLanguageModelV1, simulateReadableStream } from 'ai/test';
import { createApp, isAllowedOrigin } from '../app';
import { generateRecurringDates, getNextOccurrence } from '../lib/recurrence';
import { buildPostgrestOrPattern } from '../routes/search';
import {
  resetAIModelHealthCache,
  resolveAIProviders,
  type AuthUser,
} from '../lib/context';

/**
 * Fake Supabase client en memoria para probar seguridad, contratos y regresiones
 * de todos los routers Hono sin depender de red ni credenciales.
 */
function createMockDb(seed?: Partial<Record<string, Array<Record<string, unknown>>>>) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    profiles: [
      {
        id: 'user-a',
        email: 'ana@fam.com',
        full_name: 'Ana',
        color: '#06b6d4',
        theme: 'space',
        color_mode: 'dark',
        kanban_layout: 'sidebar',
        points: 20,
        level: 1,
      },
      {
        id: 'user-b',
        email: 'luis@fam.com',
        full_name: 'Luis',
        color: '#d946ef',
        theme: 'ocean',
        color_mode: 'dark',
        kanban_layout: 'sidebar',
        points: 10,
        level: 1,
      },
      {
        id: 'user-outsider',
        email: 'otro@ext.com',
        full_name: 'Intruso',
        color: '#ef4444',
        theme: 'space',
        color_mode: 'dark',
        kanban_layout: 'sidebar',
        points: 0,
        level: 1,
      },
    ],
    families: [
      { id: 'fam-1', name: 'Familia Demo', invitation_code: 'ABCD2345', total_points: 30 },
    ],
    family_members: [
      { family_id: 'fam-1', user_id: 'user-a', role: 'admin', joined_at: '2026-01-01T00:00:00Z' },
      { family_id: 'fam-1', user_id: 'user-b', role: 'member', joined_at: '2026-01-02T00:00:00Z' },
    ],
    events: [
      {
        id: 'ev-public',
        title: 'Cena familiar',
        description: 'Pizza',
        start_time: '2026-12-20T20:00:00Z',
        end_time: '2026-12-20T22:00:00Z',
        category: 'family',
        priority: 'normal',
        visibility: 'family',
        visibility_type: 'busy',
        is_recurring: false,
        owner_id: 'user-a',
        family_id: 'fam-1',
        status: 'pending',
        has_conflict: false,
      },
      {
        id: 'ev-busy',
        title: 'Sorpresa cumpleaños',
        description: 'Secreto',
        start_time: '2026-12-21T15:00:00Z',
        end_time: '2026-12-21T16:00:00Z',
        category: 'personal',
        priority: 'normal',
        visibility: 'private',
        visibility_type: 'busy',
        is_recurring: false,
        owner_id: 'user-a',
        family_id: 'fam-1',
        status: 'pending',
        has_conflict: false,
      },
      {
        id: 'ev-invisible',
        title: 'Nota muy privada',
        description: 'No mostrar',
        start_time: '2026-12-22T10:00:00Z',
        end_time: '2026-12-22T11:00:00Z',
        category: 'personal',
        priority: 'normal',
        visibility: 'private',
        visibility_type: 'invisible',
        is_recurring: false,
        owner_id: 'user-a',
        family_id: 'fam-1',
        status: 'pending',
        has_conflict: false,
      },
    ],
    event_shares: [],
    tasks: [
      {
        id: 'task-1',
        title: 'Lavar platos',
        description: null,
        due_date: '2026-12-20T18:00:00Z',
        priority: 'normal',
        category: 'tasks',
        status: 'pending',
        assigned_to_id: 'user-a',
        family_id: 'fam-1',
        created_by_id: 'user-a',
        is_recurring: false,
      },
    ],
    chat_messages: [
      {
        id: 'msg-1',
        family_id: 'fam-1',
        user_id: 'user-a',
        content: 'Hola familia!',
        created_at: '2026-12-19T12:00:00Z',
      },
    ],
    notification_subscriptions: [],
    ...seed,
  };

  let idCounter = 100;

  function makeBuilder(table: string) {
    let rows = [...(tables[table] ?? [])];
    const filters: Array<(r: Record<string, unknown>) => boolean> = [];
    let pendingOp: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: unknown = null;
    let isSingle = false;
    let isMaybeSingle = false;
    let limitN: number | null = null;
    let orderSpec: { col: string; ascending: boolean } | null = null;

    const applyFilters = () =>
      rows.filter((r) => filters.every((fn) => fn(r)));

    const execute = async () => {
      if (pendingOp === 'select') {
        let out = applyFilters().map((r) => ({ ...r }));
        if (orderSpec) {
          const { col, ascending } = orderSpec;
          out.sort((a, b) => {
            const av = String(a[col] ?? '');
            const bv = String(b[col] ?? '');
            return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        if (limitN !== null) out = out.slice(0, limitN);
        if (isSingle) {
          return out[0] ? { data: out[0], error: null } : { data: null, error: { message: 'Not found' } };
        }
        if (isMaybeSingle) return { data: out[0] ?? null, error: null };
        return { data: out, error: null };
      }

      if (pendingOp === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map((item) => {
          const obj = { id: `gen-${++idCounter}`, ...(item as Record<string, unknown>) };
          tables[table] = tables[table] ?? [];
          tables[table].push(obj);
          return { ...obj };
        });
        if (isSingle || isMaybeSingle) return { data: inserted[0], error: null };
        return { data: inserted, error: null };
      }

      if (pendingOp === 'update') {
        const matches = applyFilters();
        const patch = payload as Record<string, unknown>;
        const updated = matches.map((m) => {
          Object.assign(m, patch);
          return { ...m };
        });
        if (isSingle || isMaybeSingle) return { data: updated[0] ?? null, error: null };
        return { data: updated, error: null };
      }

      if (pendingOp === 'delete') {
        const matches = new Set(applyFilters());
        tables[table] = (tables[table] ?? []).filter((r) => !matches.has(r));
        return { data: null, error: null };
      }

      return { data: null, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (p: unknown) => {
        pendingOp = 'insert';
        payload = p;
        return builder;
      },
      upsert: (p: unknown) => {
        pendingOp = 'insert';
        payload = p;
        return builder;
      },
      update: (p: unknown) => {
        pendingOp = 'update';
        payload = p;
        return builder;
      },
      delete: () => {
        pendingOp = 'delete';
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq: (col: string, val: unknown) => {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      lt: (col: string, val: string) => {
        filters.push((r) => new Date(String(r[col])).getTime() < new Date(val).getTime());
        return builder;
      },
      gt: (col: string, val: string) => {
        filters.push((r) => new Date(String(r[col])).getTime() > new Date(val).getTime());
        return builder;
      },
      gte: (col: string, val: string) => {
        filters.push((r) => new Date(String(r[col])).getTime() >= new Date(val).getTime());
        return builder;
      },
      lte: (col: string, val: string) => {
        filters.push((r) => new Date(String(r[col])).getTime() <= new Date(val).getTime());
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      ilike: (col: string, pat: string) => {
        const needle = pat.replace(/%/g, '').toLowerCase();
        filters.push((r) => String(r[col] ?? '').toLowerCase().includes(needle));
        return builder;
      },
      or: (expr: string) => {
        const parts: string[] = [];
        let cur = '';
        let inQuotes = false;
        let parenDepth = 0;
        for (let i = 0; i < expr.length; i++) {
          const ch = expr[i];
          if (ch === '"' && expr[i - 1] !== '\\') {
            inQuotes = !inQuotes;
            cur += ch;
          } else if (!inQuotes && ch === '(') {
            parenDepth++;
            cur += ch;
          } else if (!inQuotes && ch === ')') {
            parenDepth = Math.max(0, parenDepth - 1);
            cur += ch;
          } else if (!inQuotes && parenDepth === 0 && ch === ',') {
            parts.push(cur);
            cur = '';
          } else {
            cur += ch;
          }
        }
        if (cur) parts.push(cur);

        filters.push((r) =>
          parts.some((p) => {
            const firstDot = p.indexOf('.');
            const secondDot = p.indexOf('.', firstDot + 1);
            const col = p.slice(0, firstDot);
            const op = p.slice(firstDot + 1, secondDot);
            let val = p.slice(secondDot + 1);
            if (val.startsWith('"') && val.endsWith('"')) {
              val = val.slice(1, -1).replace(/\\"/g, '"');
            }
            if (op === 'eq') return String(r[col]) === val;
            if (op === 'ilike') {
              const needle = val.replace(/^%|%$/g, '').toLowerCase();
              return String(r[col] ?? '').toLowerCase().includes(needle);
            }
            if (op === 'in') {
              const list = val.replace(/^\(|\)$/g, '').split(',');
              return list.includes(String(r[col]));
            }
            return false;
          })
        );
        return builder;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderSpec = { col, ascending: opts?.ascending !== false };
        return builder;
      },
      limit: (n: number) => {
        limitN = n;
        return builder;
      },
      single: () => {
        isSingle = true;
        return execute();
      },
      maybeSingle: () => {
        isMaybeSingle = true;
        return execute();
      },
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        execute().then(resolve, reject),
    };

    return builder;
  }

  return {
    db: {
      from: (table: string) => makeBuilder(table),
      rpc: async () => ({ data: null, error: { message: 'use fallback' } }),
    } as unknown as SupabaseClient,
    tables,
  };
}

const USERS: Record<string, AuthUser> = {
  'tok-a': { id: 'user-a', email: 'ana@fam.com', full_name: 'Ana' },
  'tok-b': { id: 'user-b', email: 'luis@fam.com', full_name: 'Luis' },
  'tok-out': { id: 'user-outsider', email: 'otro@ext.com', full_name: 'Intruso' },
};

describe('FamilIAgenda Hono API (Security & Regression Suite)', () => {
  const setup = () => {
    const mock = createMockDb();
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });
    return { app, ...mock };
  };

  it('GET /api/health responde 200 sin auth', async () => {
    const { app } = setup();
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; runtime: string };
    expect(body.status).toBe('ok');
    expect(body.runtime).toBe('hono-typescript');
  });

  it('bloquea rutas protegidas sin Bearer token (401)', async () => {
    const { app } = setup();
    expect((await app.request('/api/events')).status).toBe(401);
    expect((await app.request('/api/chat/history/fam-1')).status).toBe(401);
  });

  it('[P0 regresión] GET /api/chat/history/:familyId rechaza a no-miembros con 403', async () => {
    const { app } = setup();
    const denied = await app.request('/api/chat/history/fam-1', {
      headers: { Authorization: 'Bearer tok-out' },
    });
    expect(denied.status).toBe(403);

    const allowed = await app.request('/api/chat/history/fam-1', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(allowed.status).toBe(200);
    const msgs = (await allowed.json()) as Array<{ content: string }>;
    expect(msgs[0].content).toBe('Hola familia!');
  });

  it('[P0 regresión] POST /api/families/join exige código exacto de 8 chars', async () => {
    const { app } = setup();
    const badLen = await app.request('/api/families/join', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-out', 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitation_code: 'Familia Demo' }),
    });
    expect(badLen.status).toBe(422);

    const wrongCode = await app.request('/api/families/join', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-out', 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitation_code: 'ZZZZ9999' }),
    });
    expect(wrongCode.status).toBe(404);

    const valid = await app.request('/api/families/join', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-out', 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitation_code: 'abcd2345' }),
    });
    expect(valid.status).toBe(200);
  });

  it('[Privacidad] GET /api/events y /api/events/:id protegen eventos busy e invisible', async () => {
    const { app } = setup();
    const listRes = await app.request('/api/events', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as Array<{ id: string; title: string }>;

    expect(list.find((e) => e.id === 'ev-public')?.title).toBe('Cena familiar');
    expect(list.find((e) => e.id === 'ev-busy')?.title).toBe('Ocupado');
    expect(list.find((e) => e.id === 'ev-invisible')).toBeUndefined();

    const invRes = await app.request('/api/events/ev-invisible', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(invRes.status).toBe(403);
  });

  it('[Bug != NULL] POST /api/events detecta conflictos al crear', async () => {
    const { app } = setup();
    const res = await app.request('/api/events', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Llamada solapada',
        start_time: '2026-12-20T21:00:00Z',
        end_time: '2026-12-20T23:00:00Z',
        category: 'work',
      }),
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { has_conflict: boolean; conflict_details: string };
    expect(created.has_conflict).toBe(true);
    expect(created.conflict_details).toContain('Cena familiar');
  });

  it('[Bug NameError] PATCH /api/tasks/:id completa tarea y otorga +10 XP', async () => {
    const { app, tables } = setup();
    const res = await app.request('/api/tasks/task-1', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as { status: string; completed_by_id: string };
    expect(updated.status).toBe('completed');
    expect(updated.completed_by_id).toBe('user-a');

    const ana = tables.profiles.find((p) => p.id === 'user-a');
    expect(ana?.points).toBe(30);
  });

  it('[Privacidad] GET /api/search oculta eventos privados de otros miembros', async () => {
    const { app } = setup();
    const res = await app.request('/api/search?q=Sorpresa', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: unknown[] };
    expect(body.events).toHaveLength(0);
  });

  it('[P0 regresión] rrule genera ocurrencias futuras y próxima ocurrencia', () => {
    const dates = generateRecurringDates('FREQ=DAILY', '2026-12-19T10:00:00Z', {
      maxOccurrences: 3,
    });
    expect(dates).toHaveLength(3);
    expect(dates[0].toISOString()).toBe('2026-12-20T10:00:00.000Z');

    const next = getNextOccurrence('WEEKLY', '2026-12-19T10:00:00Z');
    expect(next?.toISOString()).toBe('2026-12-26T10:00:00.000Z');
  });

  it('[P0 regresión] GET /api/search sanitiza comas y paréntesis en PostgREST .or()', async () => {
    const { plainPattern, quotedOrPattern } = buildPostgrestOrPattern('cena, "fam" (hoy)');
    expect(plainPattern).toBe('%cena, "fam" (hoy)%');
    expect(quotedOrPattern).toBe('"%cena, \\"fam\\" (hoy)%"');

    const mock = createMockDb({
      events: [
        {
          id: 'ev-special',
          title: 'Cena, (familiar) en casa',
          description: 'Pasta',
          start_time: '2026-12-20T20:00:00Z',
          end_time: '2026-12-20T22:00:00Z',
          category: 'family',
          priority: 'normal',
          visibility: 'family',
          visibility_type: 'busy',
          is_recurring: false,
          owner_id: 'user-a',
          family_id: 'fam-1',
          status: 'pending',
          has_conflict: false,
        },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });
    const res = await app.request('/api/search?q=' + encodeURIComponent('cena, (familiar)'), {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { events: Array<{ id: string }> };
    expect(body.events.map((e) => e.id)).toContain('ev-special');
  });

  it('[P0 regresión] isAllowedOrigin permite previews/producción de Vercel y rechaza externos', () => {
    const prev = process.env.VERCEL_URL;
    process.env.VERCEL_URL = 'mi-preview-abc123.vercel.app';
    try {
      expect(isAllowedOrigin('https://mi-preview-abc123.vercel.app')).toBe(true);
      expect(isAllowedOrigin('https://famil-ia-genda-git-main-user.vercel.app')).toBe(true);
      expect(isAllowedOrigin('https://familiagenda-staging.vercel.app')).toBe(true);
      expect(isAllowedOrigin('https://evil.example.com')).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.VERCEL_URL;
      else process.env.VERCEL_URL = prev;
    }
  });

  it('[P1 regresión] conflictos respetan privacidad (invisible ignorado, busy anonimizado)', async () => {
    const { app } = setup();

    // Luis agenda encima de ev-invisible de Ana -> NO debe marcar conflicto ni filtrar título
    const invOverlap = await app.request('/api/events', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-b', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Reunión Luis',
        start_time: '2026-12-22T10:15:00Z',
        end_time: '2026-12-22T10:45:00Z',
        category: 'work',
      }),
    });
    expect(invOverlap.status).toBe(201);
    const invBody = (await invOverlap.json()) as {
      has_conflict: boolean;
      conflict_details: string | null;
    };
    expect(invBody.has_conflict).toBe(false);
    expect(invBody.conflict_details).toBeNull();

    // Luis agenda encima de ev-busy de Ana -> debe decir "Ocupado", nunca "Sorpresa cumpleaños"
    const busyOverlap = await app.request('/api/events', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-b', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Turno Luis',
        start_time: '2026-12-21T15:15:00Z',
        end_time: '2026-12-21T15:45:00Z',
        category: 'health',
      }),
    });
    expect(busyOverlap.status).toBe(201);
    const busyBody = (await busyOverlap.json()) as {
      has_conflict: boolean;
      conflict_details: string | null;
    };
    expect(busyBody.has_conflict).toBe(true);
    expect(busyBody.conflict_details).toBe('Choque con: Ocupado');
    expect(busyBody.conflict_details).not.toContain('Sorpresa');
  });

  it('[P1 regresión] eliminar evento que generaba conflicto limpia has_conflict en el vecino', async () => {
    const { app, tables } = setup();

    const createRes = await app.request('/api/events', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Evento solapado temporal',
        start_time: '2026-12-20T20:30:00Z',
        end_time: '2026-12-20T21:30:00Z',
        category: 'work',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; has_conflict: boolean };
    expect(created.has_conflict).toBe(true);

    const neighborAfterCreate = tables.events.find((e) => e.id === 'ev-public');
    expect(neighborAfterCreate?.has_conflict).toBe(true);

    const delRes = await app.request(`/api/events/${created.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-a' },
    });
    expect(delRes.status).toBe(204);

    const neighborAfterDelete = tables.events.find((e) => e.id === 'ev-public');
    expect(neighborAfterDelete?.has_conflict).toBe(false);
    expect(neighborAfterDelete?.conflict_details).toBeNull();
  });

  it('[P1 regresión] evento private + busy asigna family_id y otros miembros ven "Ocupado"', async () => {
    const { app } = setup();

    const createRes = await app.request('/api/events', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Cita médica secreta',
        start_time: '2026-12-24T09:00:00Z',
        end_time: '2026-12-24T10:00:00Z',
        category: 'health',
        visibility: 'private',
        visibility_type: 'busy',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; family_id: string | null };
    expect(created.family_id).toBe('fam-1');

    const listRes = await app.request('/api/events', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    const list = (await listRes.json()) as Array<{ id: string; title: string }>;
    const seenByB = list.find((e) => e.id === created.id);
    expect(seenByB?.title).toBe('Ocupado');
  });

  it('[P1 regresión] otro familiar NO puede completar un evento private ajeno (403)', async () => {
    const { app } = setup();
    const res = await app.request('/api/events/ev-busy/complete', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(res.status).toBe(403);
  });

  it('[P1 regresión] GET /api/metrics?range=week excluye privados ajenos, futuros lejanos y tareas fuera de rango', async () => {
    const now = new Date();
    const inTwoHours = now.toISOString();
    const nextYear = new Date(now.getTime() + 365 * 24 * 60 * 60_000).toISOString();
    const oldTaskDate = new Date(now.getTime() - 90 * 24 * 60 * 60_000).toISOString();

    const mock = createMockDb({
      events: [
        {
          id: 'ev-now-fam',
          title: 'Hoy familia',
          start_time: inTwoHours,
          end_time: new Date(now.getTime() + 3 * 60 * 60_000).toISOString(),
          category: 'family',
          priority: 'normal',
          visibility: 'family',
          visibility_type: 'busy',
          is_recurring: false,
          owner_id: 'user-a',
          family_id: 'fam-1',
          status: 'pending',
        },
        {
          id: 'ev-now-private-other',
          title: 'Privado Ana',
          start_time: inTwoHours,
          end_time: new Date(now.getTime() + 3 * 60 * 60_000).toISOString(),
          category: 'health',
          priority: 'normal',
          visibility: 'private',
          visibility_type: 'busy',
          is_recurring: false,
          owner_id: 'user-a',
          family_id: 'fam-1',
          status: 'pending',
        },
        {
          id: 'ev-2027',
          title: 'Futuro lejano',
          start_time: nextYear,
          end_time: new Date(now.getTime() + 365 * 24 * 60 * 60_000 + 3600_000).toISOString(),
          category: 'work',
          priority: 'normal',
          visibility: 'family',
          visibility_type: 'busy',
          is_recurring: false,
          owner_id: 'user-a',
          family_id: 'fam-1',
          status: 'pending',
        },
      ],
      tasks: [
        {
          id: 't-now',
          title: 'Tarea semana',
          due_date: inTwoHours,
          priority: 'normal',
          category: 'tasks',
          status: 'completed',
          assigned_to_id: 'user-b',
          family_id: 'fam-1',
          created_by_id: 'user-b',
          is_recurring: false,
        },
        {
          id: 't-old',
          title: 'Tarea vieja',
          due_date: oldTaskDate,
          priority: 'normal',
          category: 'tasks',
          status: 'pending',
          assigned_to_id: 'user-b',
          family_id: 'fam-1',
          created_by_id: 'user-b',
          is_recurring: false,
        },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    const res = await app.request('/api/metrics?range=week', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      totalEvents: number;
      eventsThisWeek: number;
      totalTasks: number;
      categoryBreakdown: Record<string, number>;
    };
    expect(body.totalEvents).toBe(1);
    expect(body.eventsThisWeek).toBe(1);
    expect(body.totalTasks).toBe(1);
    expect(body.categoryBreakdown).toEqual({ family: 1 });
  });

  it('[P3] POST /api/families/regenerate-code solo permite admin y genera nuevo código de 8 chars', async () => {
    const { app, tables } = setup();

    const denied = await app.request('/api/families/regenerate-code', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(denied.status).toBe(403);

    const oldCode = tables.families[0].invitation_code;
    const res = await app.request('/api/families/regenerate-code', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a' },
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as { invitation_code: string };
    expect(updated.invitation_code).toMatch(/^[A-Z0-9]{8}$/);
    expect(updated.invitation_code).not.toBe(oldCode);
  });

  it('[P3] DELETE /api/families/members/:userId valida permisos y no permite auto-expulsarse', async () => {
    const { app, tables } = setup();

    const denied = await app.request('/api/families/members/user-a', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(denied.status).toBe(403);

    const selfAttempt = await app.request('/api/families/members/user-a', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-a' },
    });
    expect(selfAttempt.status).toBe(400);

    const removed = await app.request('/api/families/members/user-b', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-a' },
    });
    expect(removed.status).toBe(204);
    expect(tables.family_members.find((m) => m.user_id === 'user-b')).toBeUndefined();
  });

  it('[P3] POST /api/families/leave promueve al miembro más antiguo y borra familia si queda vacía', async () => {
    const mock = createMockDb({
      family_members: [
        { family_id: 'fam-1', user_id: 'user-a', role: 'admin', joined_at: '2026-01-01T00:00:00Z' },
        { family_id: 'fam-1', user_id: 'user-b', role: 'member', joined_at: '2026-01-03T00:00:00Z' },
        { family_id: 'fam-1', user_id: 'user-outsider', role: 'member', joined_at: '2026-01-02T00:00:00Z' },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    // Sale el único admin -> debe promover a user-outsider (2026-01-02, más antiguo)
    const leaveA = await app.request('/api/families/leave', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a' },
    });
    expect(leaveA.status).toBe(200);
    expect(mock.tables.family_members.find((m) => m.user_id === 'user-a')).toBeUndefined();
    expect(mock.tables.family_members.find((m) => m.user_id === 'user-outsider')?.role).toBe('admin');
    expect(mock.tables.family_members.find((m) => m.user_id === 'user-b')?.role).toBe('member');

    // Salen los dos restantes -> la familia se elimina al irse el último
    await app.request('/api/families/leave', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-out' },
    });
    expect(mock.tables.families).toHaveLength(1);

    await app.request('/api/families/leave', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(mock.tables.families).toHaveLength(0);
  });

  it('[P3] GET /api/events?start=&end= filtra estrictamente por ventana de fechas', async () => {
    const { app } = setup();
    const res = await app.request(
      '/api/events?start=2026-12-20T00:00:00Z&end=2026-12-21T23:59:59Z',
      { headers: { Authorization: 'Bearer tok-a' } }
    );
    expect(res.status).toBe(200);
    const list = (await res.json()) as Array<{ id: string }>;
    const ids = list.map((e) => e.id).sort();
    expect(ids).toEqual(['ev-busy', 'ev-public']);
  });

  it('[P3] compartir evento por email hidrata perfil, permite leer private+invisible y revocar', async () => {
    const { app } = setup();

    // Antes de compartir, Luis no puede ver ev-invisible
    const before = await app.request('/api/events/ev-invisible', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(before.status).toBe(403);

    // Ana comparte ev-invisible por correo con Luis
    const shareRes = await app.request('/api/events/ev-invisible/share', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: '  LUIS@FAM.COM ', can_edit: false }),
    });
    expect(shareRes.status).toBe(201);
    const createdShare = (await shareRes.json()) as {
      id: string;
      shared_with_user_id: string;
      shared_with_user: { id: string; full_name: string; email: string; color: string };
    };
    expect(createdShare.shared_with_user_id).toBe('user-b');
    expect(createdShare.shared_with_user.full_name).toBe('Luis');
    expect(createdShare.shared_with_user.email).toBe('luis@fam.com');

    // GET shares devuelve lista hidratada
    const listSharesRes = await app.request('/api/events/ev-invisible/shares', {
      headers: { Authorization: 'Bearer tok-a' },
    });
    expect(listSharesRes.status).toBe(200);
    const listShares = (await listSharesRes.json()) as Array<{
      id: string;
      shared_with_user: { full_name: string };
    }>;
    expect(listShares).toHaveLength(1);
    expect(listShares[0].shared_with_user.full_name).toBe('Luis');

    // Ahora Luis sí puede leer ev-invisible con su título real
    const during = await app.request('/api/events/ev-invisible', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(during.status).toBe(200);
    const ev = (await during.json()) as { title: string };
    expect(ev.title).toBe('Nota muy privada');

    // Ana revoca el acceso
    const delRes = await app.request(`/api/events/ev-invisible/shares/${createdShare.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-a' },
    });
    expect(delRes.status).toBe(204);

    // Tras revocar, Luis vuelve a recibir 403
    const after = await app.request('/api/events/ev-invisible', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(after.status).toBe(403);
  });

  it('[Seguridad] admin NO puede editar, borrar, reasignar ni proponer edición IA sobre evento private ajeno', async () => {
    const mock = createMockDb({
      family_members: [
        { family_id: 'fam-1', user_id: 'user-a', role: 'member', joined_at: '2026-01-01T00:00:00Z' },
        { family_id: 'fam-1', user_id: 'user-b', role: 'admin', joined_at: '2026-01-02T00:00:00Z' },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
      getAIModel: () => ({ provider: 'mock', model: {} as never }),
    });

    const patchRes = await app.request('/api/events/ev-invisible', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-b', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Alterado por admin' }),
    });
    expect(patchRes.status).toBe(403);

    const deleteRes = await app.request('/api/events/ev-invisible', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(deleteRes.status).toBe(403);

    const assignRes = await app.request('/api/events/ev-busy/assign', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-b', 'Content-Type': 'application/json' },
      body: JSON.stringify({ assigned_to_id: 'user-b' }),
    });
    expect(assignRes.status).toBe(403);

    const aiRes = await app.request('/api/ai/propose-edit?event_id=ev-invisible', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-b', 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: 'Muévelo a las 12:00' }),
    });
    expect(aiRes.status).toBe(403);
  });

  it('[Privacidad] evento family solapado con private del mismo dueño no filtra el título secreto', async () => {
    const { app } = setup();

    // Ana crea evento family encima de su propio ev-invisible -> no debe filtrar título ni marcar conflicto
    const overInvisible = await app.request('/api/events', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Almuerzo familiar',
        start_time: '2026-12-22T10:15:00Z',
        end_time: '2026-12-22T10:45:00Z',
        visibility: 'family',
        category: 'family',
      }),
    });
    expect(overInvisible.status).toBe(201);
    const invBody = (await overInvisible.json()) as {
      has_conflict: boolean;
      conflict_details: string | null;
    };
    expect(invBody.has_conflict).toBe(false);
    expect(invBody.conflict_details).toBeNull();

    // Ana crea evento family encima de su propio ev-busy -> debe anonimizar como "Ocupado"
    const overBusy = await app.request('/api/events', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Reunión casa',
        start_time: '2026-12-21T15:15:00Z',
        end_time: '2026-12-21T15:45:00Z',
        visibility: 'family',
        category: 'home',
      }),
    });
    expect(overBusy.status).toBe(201);
    const busyBody = (await overBusy.json()) as {
      has_conflict: boolean;
      conflict_details: string | null;
    };
    expect(busyBody.has_conflict).toBe(true);
    expect(busyBody.conflict_details).toBe('Choque con: Ocupado');
    expect(busyBody.conflict_details).not.toContain('Sorpresa');
  });

  it('[XP] PATCH evento completed otorga +10 XP una sola vez; reabrir/recompletar tarea no duplica XP', async () => {
    const { app, tables } = setup();

    // Completar evento vía PATCH -> +10 XP (20 -> 30)
    const evDone = await app.request('/api/events/ev-public', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    expect(evDone.status).toBe(200);
    const evBody = (await evDone.json()) as { completed_at: string | null; completed_by_id: string };
    expect(evBody.completed_at).toBeTruthy();
    expect(evBody.completed_by_id).toBe('user-a');
    expect(tables.profiles.find((p) => p.id === 'user-a')?.points).toBe(30);

    // Reabrir evento y volver a completar vía POST /:id/complete -> NO suma XP extra
    await app.request('/api/events/ev-public', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'pending' }),
    });
    await app.request('/api/events/ev-public/complete', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a' },
    });
    expect(tables.profiles.find((p) => p.id === 'user-a')?.points).toBe(30);

    // Completar tarea -> +10 XP (30 -> 40), reabrir y recompletar -> se mantiene en 40
    await app.request('/api/tasks/task-1', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    expect(tables.profiles.find((p) => p.id === 'user-a')?.points).toBe(40);

    await app.request('/api/tasks/task-1', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'pending' }),
    });
    await app.request('/api/tasks/task-1', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    expect(tables.profiles.find((p) => p.id === 'user-a')?.points).toBe(40);
  });

  it('[Familias] POST /api/families y /join devuelven 409 si ya pertenece a otra familia', async () => {
    const mock = createMockDb({
      families: [
        { id: 'fam-1', name: 'Familia Demo', invitation_code: 'ABCD2345', total_points: 30 },
        { id: 'fam-2', name: 'Otra Familia', invitation_code: 'WXYZ6789', total_points: 0 },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    const createRes = await app.request('/api/families', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Segunda Familia' }),
    });
    expect(createRes.status).toBe(409);

    const joinOtherRes = await app.request('/api/families/join', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitation_code: 'WXYZ6789' }),
    });
    expect(joinOtherRes.status).toBe(409);
  });

  it('[Recurrencia] PATCH evento recurrente con start_time pasado no duplica instancias pasadas', async () => {
    const now = Date.now();
    const pastStart = new Date(now - 3 * 24 * 60 * 60_000).toISOString();
    const pastEnd = new Date(now - 3 * 24 * 60 * 60_000 + 3600_000).toISOString();
    const pastChildStart = new Date(now - 2 * 24 * 60 * 60_000).toISOString();
    const pastChildEnd = new Date(now - 2 * 24 * 60 * 60_000 + 3600_000).toISOString();

    const mock = createMockDb({
      events: [
        {
          id: 'ev-rec-parent',
          title: 'Hábito diario',
          start_time: pastStart,
          end_time: pastEnd,
          category: 'personal',
          priority: 'normal',
          visibility: 'family',
          visibility_type: 'busy',
          is_recurring: true,
          recurrence_pattern: 'FREQ=DAILY',
          parent_id: null,
          owner_id: 'user-a',
          family_id: 'fam-1',
          status: 'pending',
        },
        {
          id: 'ev-rec-past-child',
          title: 'Hábito diario',
          start_time: pastChildStart,
          end_time: pastChildEnd,
          category: 'personal',
          priority: 'normal',
          visibility: 'family',
          visibility_type: 'busy',
          is_recurring: true,
          recurrence_pattern: 'FREQ=DAILY',
          parent_id: 'ev-rec-parent',
          owner_id: 'user-a',
          family_id: 'fam-1',
          status: 'pending',
        },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    const res = await app.request('/api/events/ev-rec-parent', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ recurrence_pattern: 'FREQ=DAILY;INTERVAL=1' }),
    });
    expect(res.status).toBe(200);

    const children = mock.tables.events.filter((e) => e.parent_id === 'ev-rec-parent');
    const pastChildren = children.filter(
      (e) => new Date(String(e.start_time)).getTime() <= now
    );
    const futureChildren = children.filter(
      (e) => new Date(String(e.start_time)).getTime() > now
    );
    expect(pastChildren).toHaveLength(1);
    expect(pastChildren[0].id).toBe('ev-rec-past-child');
    expect(futureChildren.length).toBeGreaterThan(0);
  });

  it('[Recurrencia] PATCH tarea recurrente regenera hijos futuros al cambiar recurrence_pattern', async () => {
    const now = Date.now();
    const tomorrow = new Date(now + 24 * 60 * 60_000).toISOString();
    const oldChildDate = new Date(now + 5 * 24 * 60 * 60_000).toISOString();

    const mock = createMockDb({
      tasks: [
        {
          id: 't-rec-parent',
          title: 'Regar plantas',
          due_date: tomorrow,
          priority: 'normal',
          category: 'tasks',
          status: 'pending',
          assigned_to_id: 'user-a',
          family_id: 'fam-1',
          created_by_id: 'user-a',
          is_recurring: true,
          recurrence_pattern: 'FREQ=WEEKLY',
          parent_id: null,
        },
        {
          id: 't-old-child',
          title: 'Regar plantas',
          due_date: oldChildDate,
          priority: 'normal',
          category: 'tasks',
          status: 'pending',
          assigned_to_id: 'user-a',
          family_id: 'fam-1',
          created_by_id: 'user-a',
          is_recurring: true,
          recurrence_pattern: 'FREQ=WEEKLY',
          parent_id: 't-rec-parent',
        },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    const res = await app.request('/api/tasks/t-rec-parent', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ recurrence_pattern: 'FREQ=DAILY' }),
    });
    expect(res.status).toBe(200);

    const children = mock.tables.tasks.filter((t) => t.parent_id === 't-rec-parent');
    expect(children.find((t) => t.id === 't-old-child')).toBeUndefined();
    expect(children.length).toBeGreaterThan(0);
    expect(children.every((t) => t.recurrence_pattern === 'FREQ=DAILY')).toBe(true);
  });

  it('[Search] encuentra eventos propios sin familia y eventos private compartidos vía event_shares', async () => {
    const mock = createMockDb({
      events: [
        {
          id: 'ev-solo',
          title: 'Cita personal solitaria',
          description: 'Solo mía',
          start_time: '2026-12-23T10:00:00Z',
          end_time: '2026-12-23T11:00:00Z',
          category: 'personal',
          priority: 'normal',
          visibility: 'private',
          visibility_type: 'invisible',
          is_recurring: false,
          owner_id: 'user-outsider',
          family_id: null,
          status: 'pending',
        },
        {
          id: 'ev-shared-priv',
          title: 'Reserva secreta compartida',
          description: 'Restaurante',
          start_time: '2026-12-24T20:00:00Z',
          end_time: '2026-12-24T22:00:00Z',
          category: 'leisure',
          priority: 'normal',
          visibility: 'private',
          visibility_type: 'invisible',
          is_recurring: false,
          owner_id: 'user-a',
          family_id: 'fam-1',
          status: 'pending',
        },
      ],
      event_shares: [
        {
          id: 'sh-1',
          event_id: 'ev-shared-priv',
          shared_with_user_id: 'user-outsider',
          can_edit: false,
        },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    const soloRes = await app.request('/api/search?q=solitaria', {
      headers: { Authorization: 'Bearer tok-out' },
    });
    expect(soloRes.status).toBe(200);
    const soloBody = (await soloRes.json()) as { events: Array<{ id: string }> };
    expect(soloBody.events.map((e) => e.id)).toEqual(['ev-solo']);

    const sharedRes = await app.request('/api/search?q=secreta', {
      headers: { Authorization: 'Bearer tok-out' },
    });
    expect(sharedRes.status).toBe(200);
    const sharedBody = (await sharedRes.json()) as { events: Array<{ id: string; title: string }> };
    expect(sharedBody.events).toHaveLength(1);
    expect(sharedBody.events[0].title).toBe('Reserva secreta compartida');
  });

  it('[Metrics] calcula eventsThisWeek en tzOffset local y cuenta tareas sin asignar completadas', async () => {
    const now = new Date();
    // 2026-12-19 es sábado; usamos tzOffset=180 (UTC-3) y creamos una tarea sin asignar completada por user-b
    const mock = createMockDb({
      events: [
        {
          id: 'ev-local-now',
          title: 'Evento local',
          start_time: now.toISOString(),
          end_time: new Date(now.getTime() + 3600_000).toISOString(),
          category: 'family',
          priority: 'normal',
          visibility: 'family',
          visibility_type: 'busy',
          is_recurring: false,
          owner_id: 'user-a',
          family_id: 'fam-1',
          status: 'pending',
        },
      ],
      tasks: [
        {
          id: 't-unassigned-done',
          title: 'Sacar basura',
          due_date: now.toISOString(),
          priority: 'normal',
          category: 'tasks',
          status: 'completed',
          assigned_to_id: null,
          completed_by_id: 'user-b',
          family_id: 'fam-1',
          created_by_id: 'user-a',
          is_recurring: false,
        },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    const res = await app.request('/api/metrics?range=week&tzOffset=180', {
      headers: { Authorization: 'Bearer tok-b' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      eventsThisWeek: number;
      memberStats: Array<{
        user_id: string;
        assigned_count: number;
        completed_count: number;
        completion_rate: number;
      }>;
    };
    expect(body.eventsThisWeek).toBe(1);
    const luisStats = body.memberStats.find((m) => m.user_id === 'user-b');
    expect(luisStats?.assigned_count).toBe(1);
    expect(luisStats?.completed_count).toBe(1);
    expect(luisStats?.completion_rate).toBe(100);
  });

  it('[Permisos] GET /api/events y /:id incluyen can_edit y can_complete alineados con shares y roles', async () => {
    const mock = createMockDb({
      event_shares: [
        {
          id: 'sh-ro',
          event_id: 'ev-invisible',
          shared_with_user_id: 'user-b',
          can_edit: false,
        },
        {
          id: 'sh-rw',
          event_id: 'ev-busy',
          shared_with_user_id: 'user-b',
          can_edit: true,
        },
      ],
    });
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    const listB = (await (
      await app.request('/api/events', { headers: { Authorization: 'Bearer tok-b' } })
    ).json()) as Array<{ id: string; can_edit: boolean; can_complete: boolean }>;

    const evPublicB = listB.find((e) => e.id === 'ev-public');
    expect(evPublicB?.can_edit).toBe(false);
    expect(evPublicB?.can_complete).toBe(true);

    const evInvisibleB = listB.find((e) => e.id === 'ev-invisible');
    expect(evInvisibleB?.can_edit).toBe(false);
    expect(evInvisibleB?.can_complete).toBe(false);

    const evBusyB = listB.find((e) => e.id === 'ev-busy');
    expect(evBusyB?.can_edit).toBe(true);
    expect(evBusyB?.can_complete).toBe(true);

    const detailA = (await (
      await app.request('/api/events/ev-invisible', { headers: { Authorization: 'Bearer tok-a' } })
    ).json()) as { can_edit: boolean; can_complete: boolean };
    expect(detailA.can_edit).toBe(true);
    expect(detailA.can_complete).toBe(true);

    const detailB = (await (
      await app.request('/api/events/ev-invisible', { headers: { Authorization: 'Bearer tok-b' } })
    ).json()) as { can_edit: boolean; can_complete: boolean };
    expect(detailB.can_edit).toBe(false);
    expect(detailB.can_complete).toBe(false);
  });

  it('[Cron] GET /api/cron/reminders exige CRON_SECRET, envía push y limpia suscripciones 410', async () => {
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'super-cron-secret';
    try {
      const in14Min = new Date(Date.now() + 14 * 60_000).toISOString();
      const in75Min = new Date(Date.now() + 75 * 60_000).toISOString();
      const in118Min = new Date(Date.now() + 118 * 60_000).toISOString();
      const in178Min = new Date(Date.now() + 178 * 60_000).toISOString();
      const endedFiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
      const startedOneHourAgo = new Date(Date.now() - 65 * 60_000).toISOString();
      const mock = createMockDb({
        events: [
          {
            id: 'ev-due-soon',
            title: 'Dentista pronto',
            start_time: in14Min,
            end_time: in75Min,
            category: 'health',
            priority: 'normal',
            visibility: 'family',
            visibility_type: 'busy',
            is_recurring: false,
            owner_id: 'user-a',
            assigned_to_id: null,
            family_id: 'fam-1',
            status: 'pending',
            notification_config: { pre: [15], post: false },
          },
          {
            id: 'ev-due-2h',
            title: 'Vuelo en 2h',
            start_time: in118Min,
            end_time: in178Min,
            category: 'personal',
            priority: 'high',
            visibility: 'family',
            visibility_type: 'busy',
            is_recurring: false,
            owner_id: 'user-a',
            assigned_to_id: null,
            family_id: 'fam-1',
            status: 'pending',
            notification_config: { pre: [120], post: false },
          },
          {
            id: 'ev-post-check',
            title: 'Tomar medicación',
            start_time: startedOneHourAgo,
            end_time: endedFiveMinAgo,
            category: 'health',
            priority: 'high',
            visibility: 'family',
            visibility_type: 'busy',
            is_recurring: false,
            owner_id: 'user-a',
            assigned_to_id: null,
            family_id: 'fam-1',
            status: 'pending',
            notification_config: { pre: [], post: true },
          },
        ],
        notification_subscriptions: [
          {
            id: 'sub-ok',
            user_id: 'user-a',
            endpoint: 'https://push.example/ok',
            subscription: { endpoint: 'https://push.example/ok' },
          },
          {
            id: 'sub-gone',
            user_id: 'user-a',
            endpoint: 'https://push.example/gone',
            subscription: { endpoint: 'https://push.example/gone' },
          },
        ],
      });

      const sentPayloads: Array<{ endpoint: string; payload: string }> = [];
      const app = createApp({
        getDb: () => mock.db,
        verifyToken: async (token) => USERS[token] ?? null,
        sendPush: async (sub, payload) => {
          const ep = String(sub.endpoint);
          if (ep.includes('/gone')) {
            const err = new Error('Gone') as Error & { statusCode?: number };
            err.statusCode = 410;
            throw err;
          }
          sentPayloads.push({ endpoint: ep, payload });
        },
      });

      const unauth = await app.request('/api/cron/reminders');
      expect(unauth.status).toBe(401);

      const badSecret = await app.request('/api/cron/reminders', {
        headers: { Authorization: 'Bearer wrong' },
      });
      expect(badSecret.status).toBe(401);

      const res = await app.request('/api/cron/reminders?windowMinutes=15', {
        headers: { Authorization: 'Bearer super-cron-secret' },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        matched: number;
        sent: number;
        removedSubscriptions: number;
      };
      expect(body.matched).toBe(3);
      expect(body.sent).toBe(3);
      expect(body.removedSubscriptions).toBe(1);
      const joinedPayloads = sentPayloads.map((p) => p.payload).join('\n');
      expect(joinedPayloads).toContain('Dentista pronto');
      expect(joinedPayloads).toContain('Vuelo en 2h');
      expect(joinedPayloads).toContain('¿Lo hiciste?');
      expect(joinedPayloads).toContain('Tomar medicación');
      expect(mock.tables.notification_subscriptions.map((s) => s.endpoint)).toEqual([
        'https://push.example/ok',
      ]);
    } finally {
      if (prevSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevSecret;
    }
  });

  it('[Conflictos] cancelar evento limpia has_conflict propio y vecino; POST devuelve can_edit/can_complete', async () => {
    const { app, tables } = setup();

    const createRes = await app.request('/api/events', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Solapado a cancelar',
        start_time: '2026-12-20T20:30:00Z',
        end_time: '2026-12-20T21:30:00Z',
        category: 'work',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: string;
      has_conflict: boolean;
      can_edit: boolean;
      can_complete: boolean;
    };
    expect(created.has_conflict).toBe(true);
    expect(created.can_edit).toBe(true);
    expect(created.can_complete).toBe(true);

    const cancelRes = await app.request(`/api/events/${created.id}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    expect(cancelRes.status).toBe(200);
    const cancelled = (await cancelRes.json()) as {
      has_conflict: boolean;
      conflict_details: string | null;
      can_edit: boolean;
      can_complete: boolean;
    };
    expect(cancelled.has_conflict).toBe(false);
    expect(cancelled.conflict_details).toBeNull();
    expect(cancelled.can_edit).toBe(true);
    expect(cancelled.can_complete).toBe(true);

    const neighbor = tables.events.find((e) => e.id === 'ev-public');
    expect(neighbor?.has_conflict).toBe(false);
    expect(neighbor?.conflict_details).toBeNull();
  });

  it('[Rollback] POST /api/families elimina la familia huérfana si falla insertar al admin', async () => {
    const mock = createMockDb({ families: [], family_members: [] });
    const origFrom = mock.db.from.bind(mock.db);
    const wrappedDb = {
      ...mock.db,
      from: (table: string) => {
        const builder = origFrom(table);
        if (table === 'family_members') {
          const origInsert = builder.insert.bind(builder);
          builder.insert = (payload: unknown) => {
            void payload;
            return Promise.resolve({
              data: null,
              error: { message: 'insert failed' },
            }) as unknown as ReturnType<typeof origInsert>;
          };
        }
        return builder;
      },
    } as unknown as SupabaseClient;

    const app = createApp({
      getDb: () => wrappedDb,
      verifyToken: async (token) => USERS[token] ?? null,
    });

    const res = await app.request('/api/families', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-out', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Familia Fallida' }),
    });
    expect(res.status).toBe(500);
    expect(mock.tables.families).toHaveLength(0);
  });

  it('[Push] POST /api/notifications/subscribe exige HTTPS y consistencia de endpoint', async () => {
    const { app } = setup();

    const httpRes = await app.request('/api/notifications/subscribe', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: 'http://insecure.example/push',
        subscription: { endpoint: 'http://insecure.example/push' },
      }),
    });
    expect(httpRes.status).toBe(422);

    const mismatchRes = await app.request('/api/notifications/subscribe', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: 'https://push.example/one',
        subscription: { endpoint: 'https://push.example/two' },
      }),
    });
    expect(mismatchRes.status).toBe(422);

    const okRes = await app.request('/api/notifications/subscribe', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: 'https://push.example/ok',
        subscription: { endpoint: 'https://push.example/ok', keys: {} },
      }),
    });
    expect(okRes.status).toBe(201);
  });

  it('[IA] resolveAIProviders respeta GEMINI_MODEL y fallback hacia alias oficiales', () => {
    const prevGroq = process.env.GROQ_API_KEY;
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevGoogle = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const prevModel = process.env.GEMINI_MODEL;

    try {
      delete process.env.GROQ_API_KEY;
      delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
      process.env.GEMINI_API_KEY = 'test-gemini-key';
      delete process.env.GEMINI_MODEL;

      const defaultChain = resolveAIProviders();
      expect(defaultChain.map((c) => c.modelId)).toEqual([
        'gemini-3.5-flash-lite',
        'gemini-3.8-flash',
        'gemini-flash-lite-latest',
        'gemini-flash-latest',
      ]);

      process.env.GEMINI_MODEL = 'gemini-custom-preview';
      const customChain = resolveAIProviders();
      expect(customChain.map((c) => c.modelId)).toEqual([
        'gemini-custom-preview',
        'gemini-3.5-flash-lite',
        'gemini-3.8-flash',
        'gemini-flash-lite-latest',
        'gemini-flash-latest',
      ]);
    } finally {
      if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevGroq;
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemini;
      if (prevGoogle === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
      else process.env.GOOGLE_GENERATIVE_AI_API_KEY = prevGoogle;
      if (prevModel === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = prevModel;
    }
  });

  it('[IA] POST /api/ai/interpret hace fallback automático al 2.º modelo si el 1.º fue dado de baja', async () => {
    resetAIModelHealthCache();
    let firstCalls = 0;
    let secondCalls = 0;

    const failingModel = new MockLanguageModelV1({
      defaultObjectGenerationMode: 'json',
      doGenerate: async () => {
        firstCalls += 1;
        throw new Error('This model is no longer available');
      },
    });

    const healthyModel = new MockLanguageModelV1({
      defaultObjectGenerationMode: 'json',
      doGenerate: async () => {
        secondCalls += 1;
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 10, completionTokens: 10 },
          text: JSON.stringify({
            action: 'QUERY',
            answer: 'Respuesta desde modelo de respaldo',
          }),
        };
      },
    });

    const mock = createMockDb();
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
      getAIModels: () => [
        { provider: 'gemini', modelId: 'deprecated-model', model: failingModel },
        { provider: 'gemini', modelId: 'backup-model', model: healthyModel },
      ],
    });

    const res = await app.request('/api/ai/interpret', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: '¿Cómo está mi agenda hoy?' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { action: string; answer?: string };
    expect(body.action).toBe('QUERY');
    expect(body.answer).toBe('Respuesta desde modelo de respaldo');
    expect(firstCalls).toBe(1);
    expect(secondCalls).toBe(1);

    // En la 2.ª llamada el modelo retirado se omite por la caché negativa
    const res2 = await app.request('/api/ai/interpret', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: 'Otra consulta' }),
    });
    expect(res2.status).toBe(200);
    expect(firstCalls).toBe(1);
    expect(secondCalls).toBe(2);
    resetAIModelHealthCache();
  });

  it('[IA] POST /api/ai/interpret-stream hace fallback antes del primer chunk y emite done', async () => {
    resetAIModelHealthCache();
    const failingStreamModel = new MockLanguageModelV1({
      defaultObjectGenerationMode: 'json',
      doStream: async () => {
        throw new Error('This model is no longer available');
      },
    });

    const healthyStreamModel = new MockLanguageModelV1({
      defaultObjectGenerationMode: 'json',
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            {
              type: 'text-delta',
              textDelta: JSON.stringify({
                action: 'QUERY',
                answer: 'Streaming OK desde respaldo',
              }),
            },
            {
              type: 'finish',
              finishReason: 'stop',
              usage: { promptTokens: 5, completionTokens: 8 },
            },
          ],
        }),
        rawCall: { rawPrompt: null, rawSettings: {} },
      }),
    });

    const mock = createMockDb();
    const app = createApp({
      getDb: () => mock.db,
      verifyToken: async (token) => USERS[token] ?? null,
      getAIModels: () => [
        { provider: 'gemini', modelId: 'deprecated-stream-model', model: failingStreamModel },
        { provider: 'gemini', modelId: 'backup-stream-model', model: healthyStreamModel },
      ],
    });

    const res = await app.request('/api/ai/interpret-stream', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: 'Resumen del día' }),
    });
    expect(res.status).toBe(200);
    const sseText = await res.text();
    expect(sseText).toContain('"type":"done"');
    expect(sseText).toContain('Streaming OK desde respaldo');
    resetAIModelHealthCache();
  });
});
