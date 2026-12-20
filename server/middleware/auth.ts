import { createMiddleware } from 'hono/factory';
import type { AppDeps, AppEnv, AuthUser } from '../lib/context';
import { getSupabaseAdmin } from '../lib/supabase';

export function createAuthMiddleware(deps?: AppDeps) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const authHeader = c.req.header('Authorization') || c.req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ detail: 'No autenticado. Se requiere Bearer token.' }, 401);
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return c.json({ detail: 'Token vacío.' }, 401);
    }

    let db;
    try {
      db = deps?.getDb ? deps.getDb() : getSupabaseAdmin();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error de configuración de base de datos';
      return c.json({ detail: msg }, 500);
    }

    let user: AuthUser | null = null;
    if (deps?.verifyToken) {
      user = await deps.verifyToken(token, db);
    } else {
      const { data, error } = await db.auth.getUser(token);
      if (!error && data?.user) {
        user = {
          id: data.user.id,
          email: data.user.email ?? '',
          full_name:
            typeof data.user.user_metadata?.full_name === 'string'
              ? data.user.user_metadata.full_name
              : undefined,
        };
      }
    }

    if (!user) {
      return c.json({ detail: 'Token inválido o expirado.' }, 401);
    }

    c.set('db', db);
    c.set('user', user);
    await next();
  });
}
