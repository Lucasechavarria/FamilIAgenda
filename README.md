# FamilIAgenda v2

**Organización familiar inteligente potenciada por IA — 100% TypeScript en Vercel + Supabase.**

## Stack Tecnológico

- **Frontend:** React 19 + TypeScript (strict) + Vite 7 + Tailwind CSS v4 + Framer Motion + PWA
- **Estado y Sincronización:** TanStack Query + Supabase Realtime
- **Calendario y Kanban:** FullCalendar v6 + `@dnd-kit/core` (drag & drop táctil, mouse y teclado)
- **Métricas y Reportes:** Recharts + jsPDF / jspdf-autotable
- **Backend Serverless:** Hono + Zod (contratos compartidos en `src/shared/schemas.ts`) desplegado en Vercel Functions (`/api/index.ts`)
- **Base de Datos y Auth:** Supabase (Auth + PostgreSQL + RLS estricto + Realtime)
- **IA (*Aura*):** Vercel AI SDK con Structured Outputs y fallback automático (Groq `llama-3.3-70b-versatile` o Google Gemini `gemini-3.5-flash-lite` → `gemini-3.8-flash` → `gemini-flash-lite-latest` → `gemini-flash-latest`)
- **Testing:** Vitest + Testing Library

## Configuración Inicial

### 1. Supabase
1. Crea un proyecto en [Supabase](https://supabase.com).
2. Abre el **SQL Editor** y ejecuta el contenido completo de [`supabase/schema.sql`](supabase/schema.sql).
3. Copia tus claves desde **Settings → API** (`Project URL`, `anon public`, `service_role`).

### 2. Variables de Entorno
Copia `.env.example` a `.env` y completa:
- `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (cliente)
- `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (solo servidor — **nunca** con prefijo `VITE_`)
- `GROQ_API_KEY` o `GEMINI_API_KEY` (para habilitar *Aura*)
- Opcional: `VITE_VAPID_PUBLIC_KEY` (Web Push)

### 3. Desarrollo Local
```bash
npm install
npm run dev:all   # Levanta Vite (:5173) y API Hono (:3001) en paralelo
```

### 4. Despliegue en Vercel
1. Importa el repositorio en Vercel (detecta Vite + `api/index.ts` automáticamente).
2. Configura las variables de entorno en Vercel (incluyendo `SUPABASE_SERVICE_ROLE_KEY`).
3. Despliega. No se requiere Render ni ningún servidor adicional.

## Documentación

- [Arquitectura v2](docs/ARCHITECTURE.md)
- [Guía de Despliegue (Supabase + Vercel)](docs/DEPLOYMENT.md)

## Scripts Útiles

```bash
npm run typecheck   # Verificación estricta TypeScript (src + server + api)
npm test            # Tests frontend y API Hono con Vitest
npm run build       # Typecheck + build de producción en dist/
```

## Licencia

MIT
