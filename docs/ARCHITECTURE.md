# Arquitectura — FamilIAgenda v2

FamilIAgenda v2 es una aplicación web y PWA **100% TypeScript** diseñada para desplegarse en **Vercel** usando **Supabase** como plataforma de autenticación, base de datos PostgreSQL y sincronización en tiempo real.

## Visión General

```text
Navegador / PWA (React 19 + Vite 7 + Tailwind CSS v4)
  ├── TanStack Query (estado servidor, caché por rango y revalidación)
  ├── FullCalendar v6 + @dnd-kit/core (calendario y kanban diario)
  ├── Recharts + jsPDF / jspdf-autotable (métricas y exportación PDF)
  ├── Supabase JS Client (Auth JWT + Realtime postgres_changes & broadcast)
  └── Service Worker (Workbox + public/push-sw.js para Web Push)
          │
          ▼  Authorization: Bearer <Supabase JWT>
API Serverless Hono (/api/index.ts en Vercel Functions, maxDuration: 30s)
  ├── Validación estricta con Zod (src/shared/schemas.ts)
  ├── Supabase Admin Client (service_role, solo servidor)
  ├── Vercel AI SDK (Aura: Groq llama-3.3-70b-versatile o Gemini 2.0 Flash)
  └── Cron Web Push (/api/cron/reminders protegido por CRON_SECRET)
          │
          ▼
Supabase (Auth + PostgreSQL + RLS + Triggers + Realtime)
```

## Estructura del Repositorio

- `api/index.ts`: adaptador Vercel (`@hono/node-server/vercel`) que exporta la app Hono.
- `server/app.ts`: configuración central de Hono (CORS dinámico para Vercel/localhost, manejo seguro de errores, montaje de routers).
- `server/dev.ts`: servidor local HTTP de desarrollo (`npm run dev:api`, puerto `3001`).
- `server/middleware/auth.ts`: verificación del JWT de Supabase con `db.auth.getUser(token)`.
- `server/lib/`:
  - `context.ts`: helpers de membresía (`getUserFamilyMembership`, `isUserInFamily`), selector de proveedor IA y tipos `AppEnv`/`AppDeps`.
  - `conflicts.ts`: detección y recálculo de conflictos horarios respetando privacidad.
  - `privacy.ts`: sanitización de eventos según propietario, asignado, familia y `event_shares`.
  - `gamification.ts`: niveles, nombres y otorgamiento atómico de XP vía RPC `award_xp`.
  - `recurrence.ts`: generación de recurrencias con `rrule` (compatible con Vite, `tsx` y Node ESM).
  - `supabase.ts`: cliente administrador `service_role` con caché en memoria.
- `server/routes/`: `auth.ts`, `families.ts`, `events.ts`, `tasks.ts`, `metrics.ts`, `search.ts`, `chat.ts`, `ai.ts`, `notifications.ts` y `cron.ts`.
- `src/shared/schemas.ts`: única fuente de verdad de contratos Zod y tipos TypeScript compartidos entre frontend y backend.
- `src/context/`: `AuthContext.tsx` (sesión Supabase, deduplicación de `/api/auth/me`, logout limpio ante 401) y `ThemeContext.tsx` (modos `dark`/`light` y temas `space`/`ocean`/`sunset`).
- `src/hooks/useFamilyData.ts`: hooks de TanStack Query y suscripción `useRealtimeSync`.
- `src/pages/`: `DashboardPage`, `LoginPage`, `RegisterPage`, `ResetPasswordPage`, `SettingsPage`, `UserSettingsPage`, `CreateFamilyPage`, `JoinFamilyPage`.
- `src/components/`: `CalendarView`, `DailyKanban`, `TasksView`, `MetricsDashboard`, `EventModal`, `TaskModal`, `ChatWidget`, `GlobalSearch`, `AIInput`, `AuraActionCard`, `AICompanionPanel`, `NotificationManager`, `FamilyMemberSelector`, `ColorPicker`, `RecurrenceSelector`, `ErrorBoundary`, `ProtectedRoute`, `SpectacularBackground`.
- `supabase/schema.sql`: esquema idempotente completo con tablas, índices, triggers, RPC, RLS y publicación Realtime.
- `public/push-sw.js`: extensión de Service Worker para eventos `push` y `notificationclick` (con validación de origen).

## Modelo de Privacidad y Permisos

### Eventos
| Visibilidad | Tipo | Otro miembro de la familia | Usuario con `event_shares` |
| --- | --- | --- | --- |
| `family` | cualquiera | Ve detalle y puede completar | Ve detalle (edita si `can_edit`) |
| `private` | `busy` | Solo ve `"Ocupado"` (no completa ni edita) | Ve detalle (edita/completa si `can_edit`) |
| `private` | `invisible` | No aparece (`403` por ID) | Ve detalle (edita/completa si `can_edit`) |

- Los roles `admin` y `moderator` **solo** tienen permisos elevados sobre eventos `visibility = 'family'`. Nunca pueden leer, editar, borrar, reasignar ni enviar a IA eventos `private` ajenos.
- Los eventos familiares **nunca** filtran títulos de eventos `private` dentro de `conflict_details` (ni siquiera del mismo dueño).
- `GET /api/events` y `GET /api/events/:id` calculan `can_edit` y `can_complete` para que la UI refleje fielmente los permisos del servidor.

### Familias
- Cada usuario pertenece como máximo a **una familia activa** (`POST /api/families` y `POST /api/families/join` responden `409` si ya tiene membresía en otra).
- Al salir el único `admin` (`POST /api/families/leave`), se promueve automáticamente al miembro restante más antiguo (`joined_at ASC`). Si sale el último miembro, la familia se elimina.

### Base de datos y RLS
- `profiles.{points, level, email}` y `families.{total_points, created_by}` están protegidos por triggers `BEFORE UPDATE` para que clientes `authenticated` no puedan alterarlos directamente.
- La función `public.award_xp` solo tiene permiso `EXECUTE` para `service_role`.
- `on_auth_user_created` crea `public.profiles` automáticamente y `on_auth_user_email_updated` mantiene sincronizado el email.

## Gamificación

- Completar un evento o tarea otorga **+10 XP** una sola vez (se verifica `!existing.completed_at` para evitar *XP farming* al reabrir y recompletar).
- El nivel se calcula como `floor(points / 100) + 1`.
- Las métricas (`/api/metrics`) respetan `tzOffset` para semana/mes calendario local e incluyen ítems sin asignar completados por cada usuario (`completed_by_id`).

## Pruebas

- `npm run typecheck`: verificación estricta (`tsc --noEmit`) sobre `src`, `server` y `api`.
- `npm test`: Vitest sobre backend (`server/__tests__/api.test.ts` con mock DB en memoria) y frontend (`src/__tests__/`).
- `npm run build`: typecheck + bundle Vite con code-splitting por chunks y PWA Workbox (`navigateFallbackDenylist: [/^\/api\//]`).
