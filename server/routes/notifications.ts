import { Hono } from 'hono';
import { NotificationSubscribeSchema } from '../../src/shared/schemas';
import type { AppEnv } from '../lib/context';

export function createNotificationsRouter() {
  const router = new Hono<AppEnv>();

  router.post('/subscribe', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const raw = await c.req.json().catch(() => null);
    const parsed = NotificationSubscribeSchema.safeParse(raw);

    if (!parsed.success) {
      return c.json(
        { detail: parsed.error.issues[0]?.message ?? 'Suscripción inválida.' },
        422
      );
    }

    const { error } = await db.from('notification_subscriptions').upsert(
      {
        user_id: user.id,
        endpoint: parsed.data.endpoint,
        subscription: parsed.data.subscription,
        device_type: parsed.data.device_type,
        device_info: parsed.data.device_info ?? null,
      },
      { onConflict: 'endpoint' }
    );

    if (error) {
      return c.json({ detail: 'No se pudo guardar la suscripción.' }, 500);
    }

    return c.json({ message: 'Suscripción registrada exitosamente.' }, 201);
  });

  router.delete('/subscribe', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const raw = (await c.req.json().catch(() => null)) as { endpoint?: string } | null;

    if (!raw?.endpoint) {
      return c.json({ detail: 'Se requiere el endpoint.' }, 400);
    }

    await db
      .from('notification_subscriptions')
      .delete()
      .eq('user_id', user.id)
      .eq('endpoint', raw.endpoint);

    return c.body(null, 204);
  });

  return router;
}
