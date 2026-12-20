import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import {
  AIOptimizationSchema,
  AIProactiveInsightsSchema,
  AIPromptSchema,
  AIProposeEditSchema,
  AIRoutineAnalysisSchema,
  AuraActionSchema,
} from '../../src/shared/schemas';
import {
  generateObjectWithFallback,
  streamObjectWithFallback,
} from '../lib/aiRunner';
import type { AIProviderCandidate, AppDeps, AppEnv } from '../lib/context';
import { getUserFamilyMembership, isUserInFamily, resolveAIProviders } from '../lib/context';

export function createAIRouter(deps?: AppDeps) {
  const router = new Hono<AppEnv>();

  const getModels = (): AIProviderCandidate[] => {
    if (deps?.getAIModels) return deps.getAIModels();
    if (deps?.getAIModel) {
      const m = deps.getAIModel();
      return m ? [{ provider: m.provider, modelId: m.modelId ?? m.provider, model: m.model }] : [];
    }
    return resolveAIProviders();
  };

  async function loadUserEvents(
    db: AppEnv['Variables']['db'],
    userId: string,
    fromIso: string,
    toIso?: string
  ) {
    // FIX seguridad IDOR: nunca confundir user_id con family_id
    const [membership, { data: shareRows }] = await Promise.all([
      getUserFamilyMembership(db, userId),
      db.from('event_shares').select('event_id').eq('shared_with_user_id', userId),
    ]);

    const sharedIds = (shareRows ?? []).map((s) => s.event_id as string);
    const sharedSet = new Set(sharedIds);

    let query = db
      .from('events')
      .select('id, title, description, start_time, end_time, category, status, has_conflict, conflict_details, visibility, owner_id, assigned_to_id')
      .gte('start_time', fromIso)
      .order('start_time', { ascending: true });

    if (toIso) {
      query = query.lte('start_time', toIso);
    }

    if (membership) {
      query = query.eq('family_id', membership.family_id);
    } else {
      query = query.eq('owner_id', userId);
    }

    const { data: primaryData } = await query;
    const combined: Array<Record<string, unknown>> = [];
    const seen = new Set<string>();

    for (const ev of (primaryData ?? []) as Array<Record<string, unknown>>) {
      const id = ev.id as string;
      if (!seen.has(id)) {
        seen.add(id);
        combined.push(ev);
      }
    }

    if (sharedIds.length > 0) {
      let sharedQuery = db
        .from('events')
        .select('id, title, description, start_time, end_time, category, status, has_conflict, conflict_details, visibility, owner_id, assigned_to_id')
        .in('id', sharedIds)
        .gte('start_time', fromIso)
        .order('start_time', { ascending: true });
      if (toIso) {
        sharedQuery = sharedQuery.lte('start_time', toIso);
      }
      const { data: sharedData } = await sharedQuery;
      for (const ev of (sharedData ?? []) as Array<Record<string, unknown>>) {
        const id = ev.id as string;
        if (!seen.has(id)) {
          seen.add(id);
          combined.push(ev);
        }
      }
    }

    combined.sort((a, b) =>
      String(a.start_time ?? '').localeCompare(String(b.start_time ?? ''))
    );

    return combined.filter(
      (e) =>
        e.visibility !== 'private' ||
        e.owner_id === userId ||
        e.assigned_to_id === userId ||
        sharedSet.has(e.id as string)
    );
  }

  function formatUtcOffset(tzOffsetMinutes = 0): string {
    // getTimezoneOffset devuelve minutos (UTC - local): ej. UTC-3 -> +180
    const sign = tzOffsetMinutes <= 0 ? '+' : '-';
    const abs = Math.abs(tzOffsetMinutes);
    const hh = String(Math.floor(abs / 60)).padStart(2, '0');
    const mm = String(abs % 60).padStart(2, '0');
    return `${sign}${hh}:${mm}`;
  }

  function getLocalDayWindowUtc(tzOffsetMinutes = 0): { fromIso: string; toIso: string } {
    const nowUtcMs = Date.now();
    const localMs = nowUtcMs - tzOffsetMinutes * 60_000;
    const localNow = new Date(localMs);
    const localMidnightUtcMs =
      Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate()) +
      tzOffsetMinutes * 60_000;
    return {
      fromIso: new Date(localMidnightUtcMs).toISOString(),
      toIso: new Date(localMidnightUtcMs + 2 * 24 * 60 * 60_000).toISOString(),
    };
  }

  function formatLocalNow(timezone?: string, tzOffsetMinutes = 0): string {
    const now = new Date();
    const offsetStr = formatUtcOffset(tzOffsetMinutes);
    if (timezone) {
      try {
        const formatted = new Intl.DateTimeFormat('es-ES', {
          timeZone: timezone,
          dateStyle: 'full',
          timeStyle: 'short',
        }).format(now);
        return `${formatted} (zona horaria: ${timezone}, offset ${offsetStr})`;
      } catch {
        // Fallback abajo
      }
    }
    const localShifted = new Date(now.getTime() - tzOffsetMinutes * 60_000);
    return `${localShifted.toISOString().slice(0, 16)} (offset ${offsetStr})`;
  }

  function buildAuraPrompt(
    userText: string,
    eventsToday: Array<Record<string, unknown>>,
    timezone?: string,
    tzOffsetMinutes = 0
  ) {
    const localNowDesc = formatLocalNow(timezone, tzOffsetMinutes);
    const offsetStr = formatUtcOffset(tzOffsetMinutes);
    const ctx =
      eventsToday.length > 0
        ? eventsToday
            .map(
              (e) =>
                `- ID:${e.id} | ${e.title} (${e.start_time} - ${e.end_time}) [${e.category}]${
                  e.has_conflict ? ` [CONFLICTO: ${e.conflict_details}]` : ''
                }`
            )
            .join('\n')
        : 'No hay eventos próximos hoy.';

    return [
      `Eres 'Aura', la asistente IA familiar de FamilIAgenda. Responde en español.`,
      `Fecha y hora LOCAL actual del usuario: ${localNowDesc}.`,
      `IMPORTANTE SOBRE ZONA HORARIA: cuando el usuario mencione horas ("a las 21:00", "mañana 9am"), interprétalas en su hora local (${offsetStr}) y devuelve start_time y end_time en ISO 8601 CON el offset ${offsetStr} (ej: 2026-12-20T21:00:00${offsetStr}) o convertido correctamente a UTC.`,
      `EVENTOS DE HOY Y MAÑANA:\n${ctx}`,
      `Categorías válidas: general, home, family, personal, work, school, health, leisure, other.`,
      `Instrucciones:`,
      `- Si el usuario pide agendar algo: action='CREATE' con title, start_time, end_time (posterior a start_time), category.`,
      `- Si pide modificar un evento existente: action='UPDATE' con id exacto del evento y changes.`,
      `- Si pide borrar/cancelar un evento existente: action='DELETE' con id exacto y title.`,
      `- Si hace una pregunta o pide consejos/resolver conflictos: action='QUERY' con answer útil y conciso.`,
      `Mensaje del usuario: "${userText}"`,
    ].join('\n\n');
  }

  router.post('/interpret-stream', async (c) => {
    const models = getModels();
    if (models.length === 0) {
      return c.json(
        { detail: 'No hay ninguna API de IA configurada (GROQ_API_KEY o GEMINI_API_KEY).' },
        503
      );
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = AIPromptSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ detail: parsed.error.issues[0]?.message ?? 'Prompt inválido' }, 422);
    }

    const db = c.get('db');
    const user = c.get('user');
    const { fromIso, toIso } = getLocalDayWindowUtc(parsed.data.tzOffset ?? 0);

    const eventsToday = await loadUserEvents(db, user.id, fromIso, toIso);
    const prompt = buildAuraPrompt(
      parsed.data.texto,
      eventsToday,
      parsed.data.timezone,
      parsed.data.tzOffset ?? 0
    );

    return streamSSE(c, async (stream) => {
      try {
        const res = await streamObjectWithFallback(
          models,
          {
            schema: AuraActionSchema,
            prompt,
            temperature: 0.2,
          },
          async (partial) => {
            const p = partial as { title?: string; answer?: string };
            await stream.writeSSE({
              data: JSON.stringify({
                type: 'token',
                value: p.title || p.answer || '',
                partial,
              }),
            });
          }
        );

        await stream.writeSSE({
          data: JSON.stringify({ type: 'done', result: res.object }),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error procesando con IA';
        await stream.writeSSE({
          data: JSON.stringify({ type: 'error', message: msg }),
        });
      }
    });
  });

  router.post('/interpret', async (c) => {
    const models = getModels();
    if (models.length === 0) {
      return c.json(
        { detail: 'No hay ninguna API de IA configurada (GROQ_API_KEY o GEMINI_API_KEY).' },
        503
      );
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = AIPromptSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ detail: parsed.error.issues[0]?.message ?? 'Prompt inválido' }, 422);
    }

    const db = c.get('db');
    const user = c.get('user');
    const { fromIso, toIso } = getLocalDayWindowUtc(parsed.data.tzOffset ?? 0);
    const eventsToday = await loadUserEvents(db, user.id, fromIso, toIso);

    try {
      const { object } = await generateObjectWithFallback(models, {
        schema: AuraActionSchema,
        prompt: buildAuraPrompt(
          parsed.data.texto,
          eventsToday,
          parsed.data.timezone,
          parsed.data.tzOffset ?? 0
        ),
        temperature: 0.2,
      });
      return c.json(object);
    } catch (err) {
      return c.json(
        { detail: err instanceof Error ? err.message : 'Error al procesar con IA' },
        500
      );
    }
  });

  router.post('/propose-edit', async (c) => {
    const models = getModels();
    if (models.length === 0) {
      return c.json({ detail: 'No hay ninguna API de IA configurada.' }, 503);
    }

    const eventId = c.req.query('event_id');
    if (!eventId) {
      return c.json({ detail: 'Se requiere event_id.' }, 400);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = AIPromptSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ detail: parsed.error.issues[0]?.message ?? 'Prompt inválido' }, 422);
    }

    const db = c.get('db');
    const user = c.get('user');

    const { data: event } = await db
      .from('events')
      .select('*')
      .eq('id', eventId)
      .maybeSingle();

    if (!event) {
      return c.json({ detail: 'Evento no encontrado.' }, 404);
    }

    // FIX seguridad IDOR: validar permisos sobre event_id antes de enviarlo a la IA
    let hasPermission = event.owner_id === user.id || event.assigned_to_id === user.id;
    if (!hasPermission) {
      const { data: share } = await db
        .from('event_shares')
        .select('can_edit')
        .eq('event_id', eventId)
        .eq('shared_with_user_id', user.id)
        .maybeSingle();
      if (share?.can_edit) hasPermission = true;
    }
    if (!hasPermission && event.family_id && event.visibility === 'family') {
      const mem = await isUserInFamily(db, user.id, event.family_id);
      if (mem && (mem.role === 'admin' || mem.role === 'moderator')) {
        hasPermission = true;
      }
    }

    if (!hasPermission) {
      return c.json({ detail: 'No tienes permiso para editar este evento.' }, 403);
    }

    const localNowDesc = formatLocalNow(parsed.data.timezone, parsed.data.tzOffset ?? 0);
    const offsetStr = formatUtcOffset(parsed.data.tzOffset ?? 0);
    const prompt = [
      `Eres Aura, asistente de calendario. Fecha y hora LOCAL actual del usuario: ${localNowDesc}.`,
      `EVENTO ACTUAL:\n- Título: ${event.title}\n- Inicio: ${event.start_time}\n- Fin: ${event.end_time}\n- Categoría: ${event.category}\n- Descripción: ${event.description ?? 'Sin descripción'}`,
      `Categorías válidas: general, home, family, personal, work, school, health, leisure, other.`,
      `Cambio solicitado por el usuario: "${parsed.data.texto}".`,
      `Interpreta las horas mencionadas en hora local (${offsetStr}) y devuelve start_time/end_time en ISO 8601 con offset ${offsetStr}.`,
      `Devuelve solo los campos resultantes actualizados manteniendo los demás coherentes.`,
    ].join('\n\n');

    try {
      const { object } = await generateObjectWithFallback(models, {
        schema: AIProposeEditSchema,
        prompt,
        temperature: 0.2,
      });
      return c.json(object);
    } catch (err) {
      return c.json(
        { detail: err instanceof Error ? err.message : 'Error proponiendo edición' },
        500
      );
    }
  });

  router.post('/analyze-routine', async (c) => {
    const models = getModels();
    if (models.length === 0) {
      return c.json({ detail: 'No hay ninguna API de IA configurada.' }, 503);
    }

    const db = c.get('db');
    const user = c.get('user');
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60_000).toISOString();
    const events = await loadUserEvents(db, user.id, monthAgo);

    if (events.length === 0) {
      return c.json({
        score: 75,
        alerts: [],
        suggestions: ['Empieza agregando tus eventos y tareas de la semana para recibir recomendaciones personalizadas.'],
        patterns: ['Aún no hay suficientes eventos en el último mes.'],
        top_categories: [],
      });
    }

    const byCategory: Record<string, number> = {};
    for (const e of events) {
      const cat = (e.category as string) || 'general';
      byCategory[cat] = (byCategory[cat] ?? 0) + 1;
    }

    try {
      const { object } = await generateObjectWithFallback(models, {
        schema: AIRoutineAnalysisSchema,
        prompt: [
          `Analiza la rutina familiar del último mes en español.`,
          `Total de eventos: ${events.length}.`,
          `Distribución por categoría: ${JSON.stringify(byCategory)}.`,
          `Cantidad con conflicto de horario: ${events.filter((e) => e.has_conflict).length}.`,
          `Entrega un puntaje de salud de la rutina (score 0-100), alertas concretas (alerts), sugerencias accionables (suggestions), patrones detectados (patterns) y top_categories.`,
        ].join('\n'),
        temperature: 0.3,
      });
      return c.json(object);
    } catch (err) {
      return c.json(
        { detail: err instanceof Error ? err.message : 'Error analizando rutina' },
        500
      );
    }
  });

  router.post('/optimize-schedule', async (c) => {
    const models = getModels();
    if (models.length === 0) {
      return c.json({ detail: 'No hay ninguna API de IA configurada.' }, 503);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = AIPromptSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ detail: parsed.error.issues[0]?.message ?? 'Prompt inválido' }, 422);
    }

    const db = c.get('db');
    const user = c.get('user');
    const now = new Date();
    const weekLater = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
    const events = await loadUserEvents(db, user.id, now.toISOString(), weekLater.toISOString());

    if (events.length === 0) {
      return c.json({
        optimizacion: {
          analisis: 'Tu agenda de los próximos 7 días está libre. Es un buen momento para planificar actividades en familia.',
          sugerencias: [],
          tiempo_libre_ganado: '0 horas',
        },
        eventos_analizados: 0,
        provider: models[0].provider,
      });
    }

    try {
      const localNowDesc = formatLocalNow(parsed.data.timezone, parsed.data.tzOffset ?? 0);
      const offsetStr = formatUtcOffset(parsed.data.tzOffset ?? 0);
      const res = await generateObjectWithFallback(models, {
        schema: AIOptimizationSchema,
        prompt: [
          `Eres un experto en productividad familiar. Fecha y hora LOCAL actual del usuario: ${localNowDesc}.`,
          `Devuelve nuevo_horario en ISO 8601 CON offset ${offsetStr}.`,
          `Eventos próximos 7 días: ${JSON.stringify(events.map((e) => ({ id: e.id, title: e.title, start_time: e.start_time, end_time: e.end_time, category: e.category, has_conflict: e.has_conflict })))}`,
          `Solicitud del usuario: "${parsed.data.texto}"`,
          `Sugiere hasta 3 optimizaciones usando SOLO event_id reales de la lista.`,
        ].join('\n\n'),
        temperature: 0.3,
      });

      return c.json({
        optimizacion: res.object,
        eventos_analizados: events.length,
        provider: res.provider,
      });
    } catch (err) {
      return c.json(
        { detail: err instanceof Error ? err.message : 'Error optimizando calendario' },
        500
      );
    }
  });

  router.get('/proactive-insights', async (c) => {
    const models = getModels();
    if (models.length === 0) {
      return c.json({ insights: [] });
    }

    const db = c.get('db');
    const user = c.get('user');
    const now = new Date();
    const weekLater = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
    const events = await loadUserEvents(db, user.id, now.toISOString(), weekLater.toISOString());

    if (events.length === 0) {
      return c.json({
        insights: [
          {
            id: 'week-free',
            title: 'Tip de Aura',
            content: 'Tu calendario está libre esta semana. ¡Buen momento para planear algo en familia!',
            action: 'nada',
          },
        ],
      });
    }

    try {
      const { object } = await generateObjectWithFallback(models, {
        schema: AIProactiveInsightsSchema,
        prompt: [
          `Eres Aura, compañera IA familiar cálida y proactiva.`,
          `Analiza estos eventos de los próximos 7 días: ${JSON.stringify(events.map((e) => ({ id: e.id, title: e.title, start_time: e.start_time, category: e.category, has_conflict: e.has_conflict })))}`,
          `Genera 1 o 2 insights breves y accionables en español.`,
        ].join('\n'),
        temperature: 0.4,
      });
      return c.json(object);
    } catch {
      return c.json({ insights: [] });
    }
  });

  return router;
}
