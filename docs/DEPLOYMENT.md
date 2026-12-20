# Guía de Despliegue — FamilIAgenda v2

FamilIAgenda se despliega únicamente con **Supabase** y **Vercel** (sin servidores adicionales).

## 1. Configurar Supabase

1. Crea un proyecto en [Supabase](https://supabase.com).
2. Ve a **SQL Editor** y ejecuta completo el contenido de [`supabase/schema.sql`](../supabase/schema.sql).
   - El script es idempotente y configura tablas, índices, triggers (`handle_new_user`, `handle_user_email_updated`, protección de columnas sensibles), RPC `award_xp`, políticas RLS y publicación Realtime.
3. En **Authentication → URL Configuration**:
   - Configura **Site URL** con tu dominio de producción (p. ej. `https://tu-proyecto.vercel.app`).
   - Agrega en **Redirect URLs**:
     - `http://localhost:5173/reset-password`
     - `https://tu-proyecto.vercel.app/reset-password`
     - (Opcional) patrón de previews de Vercel si pruebas recuperación de contraseña en ramas.
4. Copia tus claves desde **Settings → API**:
   - `Project URL`
   - `anon public` key
   - `service_role` secret key

## 2. Configurar Variables de Entorno en Vercel

Importa el repositorio en Vercel (detecta automáticamente Vite + `api/index.ts`). En **Project Settings → Environment Variables**, agrega:

### Obligatorias
| Variable | Ámbito | Descripción |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Frontend | URL pública del proyecto Supabase |
| `VITE_SUPABASE_ANON_KEY` | Frontend | Clave `anon public` de Supabase |
| `SUPABASE_URL` | Servidor | URL del proyecto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Servidor (**secreta**) | Clave `service_role` — **nunca** usar prefijo `VITE_` |

### Asistente IA (*Aura*) — al menos una
| Variable | Descripción |
| --- | --- |
| `GROQ_API_KEY` | Proveedor primario (`llama-3.3-70b-versatile`, opcional `GROQ_MODEL`) |
| `GEMINI_API_KEY` (o `GOOGLE_GENERATIVE_AI_API_KEY`) | Proveedor Gemini con fallback automático (`gemini-3.5-flash-lite` → `gemini-3.8-flash` → `gemini-flash-lite-latest` → `gemini-flash-latest`; configurable vía `GEMINI_MODEL`) |

### Opcionales: Web Push y Cron de Recordatorios
| Variable | Descripción |
| --- | --- |
| `VITE_VAPID_PUBLIC_KEY` | Clave pública VAPID expuesta al navegador |
| `VAPID_PUBLIC_KEY` | Clave pública VAPID en servidor |
| `VAPID_PRIVATE_KEY` | Clave privada VAPID (**secreta**) |
| `VAPID_SUBJECT` | Contacto VAPID (ej. `mailto:admin@familiagenda.app`) |
| `CRON_SECRET` | Secreto aleatorio para autenticar `/api/cron/reminders` |
| `ALLOWED_ORIGINS` | Dominios adicionales permitidos por CORS (separados por coma) |

> **Nota sobre `vercel.json` y Cron:** la configuración actual usa `"schedule": "0 9 * * *"` para ser compatible con el plan **Vercel Hobby**. En **Vercel Pro** (o con un cron externo autenticado con `Authorization: Bearer <CRON_SECRET>`), puedes programar `/api/cron/reminders?windowMinutes=15` cada 15 minutos (`*/15 * * * *`) para recordatorios exactos antes de cada evento/tarea.

## 3. Verificación Post-Despliegue

1. Abre `https://tu-proyecto.vercel.app/api/health` y confirma:
   - `status: "ok"`
   - `runtime: "hono-typescript"`
   - `supabaseConfigured: true`
   - `aiConfigured: true` (si configuraste Groq o Gemini)
2. Registra una cuenta de prueba, crea una familia y verifica:
   - Carga correcta de estilos Tailwind y tema elegido.
   - Creación de evento/tarea y actualización en vivo vía Realtime.
   - Flujo de búsqueda global (`Ctrl+K`) y cierre con backdrop/Escape.
   - Solicitud de recuperación de contraseña en `/login`.
3. Comprueba en DevTools → **Network** que las respuestas incluyen los headers de seguridad (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`).
4. (Opcional) Si configuraste `CRON_SECRET`, prueba:
   ```bash
   curl -H "Authorization: Bearer $CRON_SECRET" https://tu-proyecto.vercel.app/api/cron/reminders
   ```

## 4. Desarrollo Local

```bash
npm install
cp .env.example .env   # Completa tus variables
npm run dev:all        # Vite (:5173) + API Hono (:3001) en paralelo
```

Antes de subir cambios:

```bash
npm run typecheck
npm test
npm run build
```
