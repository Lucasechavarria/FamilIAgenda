import { Hono } from 'hono';
import { ChatMessageCreateSchema } from '../../src/shared/schemas';
import type { AppEnv } from '../lib/context';
import { isUserInFamily } from '../lib/context';

export function createChatRouter() {
  const router = new Hono<AppEnv>();

  // FIX seguridad P0: requiere autenticación y valida membresía en familyId
  router.get('/history/:familyId', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const familyId = c.req.param('familyId');

    const membership = await isUserInFamily(db, user.id, familyId);
    if (!membership) {
      return c.json({ detail: 'No tienes permiso para ver el chat de esta familia.' }, 403);
    }

    const { data: rows, error } = await db
      .from('chat_messages')
      .select('id, family_id, user_id, content, created_at')
      .eq('family_id', familyId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return c.json({ detail: 'Error cargando el historial de chat.' }, 500);
    }

    const userIds = Array.from(new Set((rows ?? []).map((r) => r.user_id as string)));
    const { data: profiles } =
      userIds.length > 0
        ? await db.from('profiles').select('id, full_name, color').in('id', userIds)
        : { data: [] };

    const profileMap = new Map<string, { full_name: string; color: string }>();
    for (const p of profiles ?? []) {
      profileMap.set(p.id as string, {
        full_name: p.full_name as string,
        color: (p.color as string) ?? '#06b6d4',
      });
    }

    const chronological = (rows ?? [])
      .slice()
      .reverse()
      .map((msg) => {
        const sender = profileMap.get(msg.user_id as string);
        return {
          id: msg.id,
          family_id: msg.family_id,
          user_id: msg.user_id,
          user_name: sender?.full_name ?? 'Usuario',
          user_color: sender?.color ?? '#06b6d4',
          content: msg.content,
          created_at: msg.created_at,
        };
      });

    return c.json(chronological);
  });

  router.post('/messages', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const raw = await c.req.json().catch(() => null);
    const parsed = ChatMessageCreateSchema.safeParse(raw);

    if (!parsed.success) {
      return c.json(
        { detail: parsed.error.issues[0]?.message ?? 'Mensaje inválido.' },
        422
      );
    }

    const membership = await isUserInFamily(db, user.id, parsed.data.family_id);
    if (!membership) {
      return c.json({ detail: 'No perteneces a esta familia.' }, 403);
    }

    const { data: created, error } = await db
      .from('chat_messages')
      .insert({
        family_id: parsed.data.family_id,
        user_id: user.id,
        content: parsed.data.content,
      })
      .select('id, family_id, user_id, content, created_at')
      .single();

    if (error || !created) {
      return c.json({ detail: 'No se pudo enviar el mensaje.' }, 500);
    }

    const { data: profile } = await db
      .from('profiles')
      .select('full_name, color')
      .eq('id', user.id)
      .maybeSingle();

    return c.json(
      {
        ...created,
        user_name: profile?.full_name ?? user.full_name ?? 'Usuario',
        user_color: profile?.color ?? '#06b6d4',
      },
      201
    );
  });

  return router;
}
