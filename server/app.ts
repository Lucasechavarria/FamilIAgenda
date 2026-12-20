import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppDeps, AppEnv } from './lib/context';
import { getSupabaseEnv } from './lib/supabase';
import { createAuthMiddleware } from './middleware/auth';
import { createAuthRouter } from './routes/auth';
import { createFamiliesRouter } from './routes/families';
import { createEventsRouter } from './routes/events';
import { createTasksRouter } from './routes/tasks';
import { createMetricsRouter } from './routes/metrics';
import { createSearchRouter } from './routes/search';
import { createChatRouter } from './routes/chat';
import { createAIRouter } from './routes/ai';
import { createNotificationsRouter } from './routes/notifications';
import { createCronRouter } from './routes/cron';

function normalizeVercelOrigin(value?: string): string | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  return trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`;
}

export function isAllowedOrigin(origin: string): boolean {
  if (!origin) return true;

  const fixedOrigins = new Set<string>([
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:4173',
    'https://famil-ia-genda.vercel.app',
  ]);

  for (const envOrigin of [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    const normalized = normalizeVercelOrigin(envOrigin);
    if (normalized) fixedOrigins.add(normalized);
  }

  if (fixedOrigins.has(origin)) return true;

  if (/^https:\/\/famil-?ia-?genda.*\.vercel\.app$/i.test(origin)) {
    return true;
  }

  const extra = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return extra.includes(origin);
}

export function createApp(deps?: AppDeps) {
  const app = new Hono<AppEnv>().basePath('/api');

  app.use(
    '*',
    cors({
      origin: (origin) => (isAllowedOrigin(origin) ? origin : ''),
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      credentials: true,
    })
  );

  // Manejo global seguro de errores (nunca exponer contraseñas, tokens ni body crudo)
  app.onError((err, c) => {
    console.error(`[API Error] ${c.req.method} ${c.req.path}: ${err.name}: ${err.message}`);
    return c.json(
      {
        detail: 'Error interno del servidor.',
      },
      500
    );
  });

  app.notFound((c) => c.json({ detail: 'Endpoint no encontrado.' }, 404));

  // Healthcheck público
  app.get('/health', (c) => {
    const supabaseConfigured = Boolean(getSupabaseEnv());
    const aiConfigured = Boolean(
      process.env.GROQ_API_KEY ||
        process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
        process.env.GEMINI_API_KEY
    );
    return c.json({
      status: 'ok',
      runtime: 'hono-typescript',
      supabaseConfigured,
      aiConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  // Cron protegido por CRON_SECRET (no usa JWT de Supabase)
  app.route('/cron', createCronRouter(deps));

  // Proteger todas las demás rutas /api/* con Supabase JWT
  const authMiddleware = createAuthMiddleware(deps);
  app.use('/auth/*', authMiddleware);
  app.use('/families/*', authMiddleware);
  app.use('/families', authMiddleware);
  app.use('/events/*', authMiddleware);
  app.use('/events', authMiddleware);
  app.use('/tasks/*', authMiddleware);
  app.use('/tasks', authMiddleware);
  app.use('/metrics/*', authMiddleware);
  app.use('/metrics', authMiddleware);
  app.use('/search/*', authMiddleware);
  app.use('/search', authMiddleware);
  app.use('/chat/*', authMiddleware);
  app.use('/ai/*', authMiddleware);
  app.use('/notifications/*', authMiddleware);

  // Routers
  app.route('/auth', createAuthRouter());
  app.route('/families', createFamiliesRouter());
  app.route('/events', createEventsRouter());
  app.route('/tasks', createTasksRouter());
  app.route('/metrics', createMetricsRouter());
  app.route('/search', createSearchRouter());
  app.route('/chat', createChatRouter());
  app.route('/ai', createAIRouter(deps));
  app.route('/notifications', createNotificationsRouter());

  return app;
}

export const app = createApp();
