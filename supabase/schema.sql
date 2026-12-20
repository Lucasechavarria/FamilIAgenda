-- =============================================================================
-- FamilIAgenda v2 — Esquema Limpio para Supabase (Auth + Postgres + RLS + Realtime)
-- Ejecutar completo en el SQL Editor de tu proyecto Supabase.
-- Script idempotente (seguro para re-ejecutar).
-- =============================================================================

-- 0. Extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;

-- =============================================================================
-- 1. TABLAS
-- =============================================================================

-- Perfiles de usuario (1:1 con auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text UNIQUE NOT NULL,
  full_name text NOT NULL,
  avatar_url text,
  color text NOT NULL DEFAULT '#06b6d4' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  theme text NOT NULL DEFAULT 'space' CHECK (theme IN ('space', 'ocean', 'sunset')),
  color_mode text NOT NULL DEFAULT 'dark' CHECK (color_mode IN ('dark', 'light')),
  kanban_layout text NOT NULL DEFAULT 'sidebar' CHECK (kanban_layout IN ('sidebar', 'top')),
  points integer NOT NULL DEFAULT 0 CHECK (points >= 0),
  level integer NOT NULL DEFAULT 1 CHECK (level >= 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Familias
CREATE TABLE IF NOT EXISTS public.families (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  invitation_code text UNIQUE NOT NULL CHECK (char_length(invitation_code) = 8),
  total_points integer NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Membresías N:M entre usuarios y familias
CREATE TABLE IF NOT EXISTS public.family_members (
  family_id uuid NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'moderator', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, user_id)
);

-- Eventos del calendario
CREATE TABLE IF NOT EXISTS public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description text,
  start_time timestamptz NOT NULL,
  end_time timestamptz NOT NULL,
  category text NOT NULL DEFAULT 'family' CHECK (
    category IN ('general', 'home', 'family', 'personal', 'work', 'school', 'health', 'leisure', 'other')
  ),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'critical')),
  visibility text NOT NULL DEFAULT 'family' CHECK (visibility IN ('private', 'family')),
  visibility_type text NOT NULL DEFAULT 'busy' CHECK (visibility_type IN ('invisible', 'busy')),
  is_recurring boolean NOT NULL DEFAULT false,
  recurrence_pattern text,
  parent_id uuid REFERENCES public.events(id) ON DELETE CASCADE,
  has_conflict boolean NOT NULL DEFAULT false,
  conflict_details text,
  notification_config jsonb NOT NULL DEFAULT '{"pre":[15],"post":false}'::jsonb,
  assigned_to_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
  completed_at timestamptz,
  completed_by_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  family_id uuid REFERENCES public.families(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_end_after_start CHECK (end_time > start_time)
);

-- Compartición puntual de eventos
CREATE TABLE IF NOT EXISTS public.event_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  shared_with_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  can_edit boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, shared_with_user_id)
);

-- Tareas familiares
CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description text,
  due_date timestamptz,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'critical')),
  category text NOT NULL DEFAULT 'tasks',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
  assigned_to_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  family_id uuid NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  created_by_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  completed_at timestamptz,
  completed_by_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_recurring boolean NOT NULL DEFAULT false,
  recurrence_pattern text,
  parent_id uuid REFERENCES public.tasks(id) ON DELETE CASCADE,
  notification_config jsonb NOT NULL DEFAULT '{"pre":[15],"post":false}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Mensajes del chat familiar (en tiempo real con Supabase Realtime)
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Suscripciones Web Push (VAPID)
CREATE TABLE IF NOT EXISTS public.notification_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text UNIQUE NOT NULL,
  subscription jsonb NOT NULL,
  device_type text NOT NULL DEFAULT 'web' CHECK (device_type IN ('web', 'android', 'ios')),
  device_info text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- 2. ÍNDICES
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_family_members_user_id ON public.family_members(user_id);
CREATE INDEX IF NOT EXISTS idx_events_family_start ON public.events(family_id, start_time);
CREATE INDEX IF NOT EXISTS idx_events_owner_start ON public.events(owner_id, start_time);
CREATE INDEX IF NOT EXISTS idx_events_parent_id ON public.events(parent_id);
CREATE INDEX IF NOT EXISTS idx_event_shares_user_id ON public.event_shares(shared_with_user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_family_status ON public.tasks(family_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_family_due ON public.tasks(family_id, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_parent_id ON public.tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_family_created ON public.chat_messages(family_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_subs_user ON public.notification_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_families_created_by ON public.families(created_by);
CREATE INDEX IF NOT EXISTS idx_events_assigned_to ON public.events(assigned_to_id);
CREATE INDEX IF NOT EXISTS idx_events_completed_by ON public.events(completed_by_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_to ON public.tasks(assigned_to_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_by ON public.tasks(created_by_id);
CREATE INDEX IF NOT EXISTS idx_tasks_completed_by ON public.tasks(completed_by_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_user_id ON public.chat_messages(user_id);

-- =============================================================================
-- 3. FUNCIONES Y TRIGGERS (SECURITY DEFINER)
-- =============================================================================

-- Crea automáticamente la fila en public.profiles cuando se registra un usuario en Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    lower(NEW.email),
    COALESCE(
      NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
      split_part(NEW.email, '@', 1)
    )
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Helper SECURITY DEFINER para chequear membresía sin recursión infinita en RLS
CREATE OR REPLACE FUNCTION public.is_family_member(target_family_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.family_members fm
    WHERE fm.family_id = target_family_id
      AND fm.user_id = auth.uid()
  );
$$;

-- Helper SECURITY DEFINER para chequear si el usuario es admin/moderator de una familia
CREATE OR REPLACE FUNCTION public.is_family_admin(target_family_id uuid, allow_moderator boolean DEFAULT false)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.family_members fm
    WHERE fm.family_id = target_family_id
      AND fm.user_id = auth.uid()
      AND (
        fm.role = 'admin'
        OR (allow_moderator AND fm.role = 'moderator')
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_family_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_family_member(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_family_admin(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_family_admin(uuid, boolean) TO authenticated, service_role;

-- Otorga XP atómicamente al usuario y opcionalmente a la familia
CREATE OR REPLACE FUNCTION public.award_xp(
  target_user_id uuid,
  target_family_id uuid DEFAULT NULL,
  xp_amount integer DEFAULT 10
)
RETURNS TABLE (new_points integer, new_level integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_points integer;
  v_level integer;
BEGIN
  UPDATE public.profiles
  SET points = GREATEST(0, points + xp_amount),
      level = GREATEST(1, (GREATEST(0, points + xp_amount) / 100) + 1)
  WHERE id = target_user_id
  RETURNING points, level INTO v_points, v_level;

  IF target_family_id IS NOT NULL THEN
    UPDATE public.families
    SET total_points = GREATEST(0, total_points + xp_amount)
    WHERE id = target_family_id;
  END IF;

  RETURN QUERY SELECT v_points, v_level;
END;
$$;

-- Solo service_role (API serverless) puede ejecutar award_xp; cerrar ejecución pública/cliente
REVOKE ALL ON FUNCTION public.award_xp(uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.award_xp(uuid, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.award_xp(uuid, uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.award_xp(uuid, uuid, integer) TO service_role;

-- Proteger columnas sensibles en public.profiles (points, level, email) contra edición directa del cliente
CREATE OR REPLACE FUNCTION public.protect_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.points IS DISTINCT FROM OLD.points
      OR NEW.level IS DISTINCT FROM OLD.level
      OR NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'No tienes permiso para modificar points, level o email directamente.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_sensitive_columns();

-- Proteger columnas sensibles en public.families (total_points, created_by) contra edición directa del cliente
CREATE OR REPLACE FUNCTION public.protect_family_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.total_points IS DISTINCT FROM OLD.total_points
      OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'No tienes permiso para modificar total_points o created_by directamente.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_family_sensitive_columns ON public.families;
CREATE TRIGGER trg_protect_family_sensitive_columns
  BEFORE UPDATE ON public.families
  FOR EACH ROW EXECUTE FUNCTION public.protect_family_sensitive_columns();

-- Sincronizar email en public.profiles cuando el usuario lo actualiza en auth.users
CREATE OR REPLACE FUNCTION public.handle_user_email_updated()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET email = lower(NEW.email)
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_updated ON auth.users;
CREATE TRIGGER on_auth_user_email_updated
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION public.handle_user_email_updated();

-- =============================================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- =============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.profiles,
  public.families,
  public.family_members,
  public.events,
  public.event_shares,
  public.tasks,
  public.chat_messages,
  public.notification_subscriptions
FROM anon;

-- PROFILES
DROP POLICY IF EXISTS profiles_select_self_or_family ON public.profiles;
CREATE POLICY profiles_select_self_or_family ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = (select auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.family_members fm_me
      JOIN public.family_members fm_other ON fm_me.family_id = fm_other.family_id
      WHERE fm_me.user_id = (select auth.uid()) AND fm_other.user_id = profiles.id
    )
  );

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

-- FAMILIES
DROP POLICY IF EXISTS families_select_member ON public.families;
CREATE POLICY families_select_member ON public.families
  FOR SELECT TO authenticated
  USING (public.is_family_member(id));

DROP POLICY IF EXISTS families_insert_auth ON public.families;
CREATE POLICY families_insert_auth ON public.families
  FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid()));

DROP POLICY IF EXISTS families_update_admin ON public.families;
CREATE POLICY families_update_admin ON public.families
  FOR UPDATE TO authenticated
  USING (public.is_family_admin(id, false))
  WITH CHECK (public.is_family_admin(id, false));

-- FAMILY_MEMBERS
DROP POLICY IF EXISTS family_members_select_member ON public.family_members;
CREATE POLICY family_members_select_member ON public.family_members
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR public.is_family_member(family_id));

DROP POLICY IF EXISTS family_members_delete_self_or_admin ON public.family_members;
CREATE POLICY family_members_delete_self_or_admin ON public.family_members
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) OR public.is_family_admin(family_id, false));

-- EVENTS (protege eventos private/invisible incluso vía API directa)
DROP POLICY IF EXISTS events_select ON public.events;
CREATE POLICY events_select ON public.events
  FOR SELECT TO authenticated
  USING (
    owner_id = (select auth.uid())
    OR assigned_to_id = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.event_shares es
      WHERE es.event_id = events.id AND es.shared_with_user_id = (select auth.uid())
    )
    OR (
      family_id IS NOT NULL
      AND public.is_family_member(family_id)
      AND visibility = 'family'
    )
  );

DROP POLICY IF EXISTS events_insert_own ON public.events;
CREATE POLICY events_insert_own ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = (select auth.uid())
    AND (family_id IS NULL OR public.is_family_member(family_id))
  );

DROP POLICY IF EXISTS events_update_allowed ON public.events;
CREATE POLICY events_update_allowed ON public.events
  FOR UPDATE TO authenticated
  USING (
    owner_id = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.event_shares es
      WHERE es.event_id = events.id
        AND es.shared_with_user_id = (select auth.uid())
        AND es.can_edit = true
    )
    OR (
      family_id IS NOT NULL
      AND visibility = 'family'
      AND public.is_family_admin(family_id, true)
    )
  )
  WITH CHECK (
    owner_id = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.event_shares es
      WHERE es.event_id = events.id
        AND es.shared_with_user_id = (select auth.uid())
        AND es.can_edit = true
    )
    OR (
      family_id IS NOT NULL
      AND visibility = 'family'
      AND public.is_family_admin(family_id, true)
    )
  );

DROP POLICY IF EXISTS events_delete_allowed ON public.events;
CREATE POLICY events_delete_allowed ON public.events
  FOR DELETE TO authenticated
  USING (
    owner_id = (select auth.uid())
    OR (
      family_id IS NOT NULL
      AND visibility = 'family'
      AND public.is_family_admin(family_id, false)
    )
  );

-- EVENT_SHARES
DROP POLICY IF EXISTS event_shares_select ON public.event_shares;
CREATE POLICY event_shares_select ON public.event_shares
  FOR SELECT TO authenticated
  USING (
    shared_with_user_id = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_shares.event_id AND e.owner_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS event_shares_insert_owner ON public.event_shares;
CREATE POLICY event_shares_insert_owner ON public.event_shares
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_shares.event_id AND e.owner_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS event_shares_delete_owner ON public.event_shares;
CREATE POLICY event_shares_delete_owner ON public.event_shares
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_shares.event_id AND e.owner_id = (select auth.uid())
    )
  );

-- TASKS
DROP POLICY IF EXISTS tasks_select_family ON public.tasks;
CREATE POLICY tasks_select_family ON public.tasks
  FOR SELECT TO authenticated
  USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS tasks_insert_family ON public.tasks;
CREATE POLICY tasks_insert_family ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (created_by_id = (select auth.uid()) AND public.is_family_member(family_id));

DROP POLICY IF EXISTS tasks_update_family ON public.tasks;
CREATE POLICY tasks_update_family ON public.tasks
  FOR UPDATE TO authenticated
  USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));

DROP POLICY IF EXISTS tasks_delete_family ON public.tasks;
CREATE POLICY tasks_delete_family ON public.tasks
  FOR DELETE TO authenticated
  USING (public.is_family_member(family_id));

-- CHAT_MESSAGES (cerrado estrictamente a miembros de la familia)
DROP POLICY IF EXISTS chat_messages_select_family ON public.chat_messages;
CREATE POLICY chat_messages_select_family ON public.chat_messages
  FOR SELECT TO authenticated
  USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS chat_messages_insert_own ON public.chat_messages;
CREATE POLICY chat_messages_insert_own ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND public.is_family_member(family_id));

-- NOTIFICATION_SUBSCRIPTIONS
DROP POLICY IF EXISTS notif_subs_all_own ON public.notification_subscriptions;
CREATE POLICY notif_subs_all_own ON public.notification_subscriptions
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- =============================================================================
-- 5. SUPABASE REALTIME
-- =============================================================================

-- Emitir filas completas en DELETE para que el filtro family_id=eq.<id> en Realtime funcione
ALTER TABLE public.events REPLICA IDENTITY FULL;
ALTER TABLE public.tasks REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.events;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'tasks'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;
  END IF;
END$$;
