import { Hono } from 'hono';
import { ProfileUpdateSchema } from '../../src/shared/schemas';
import type { AppEnv } from '../lib/context';
import { getUserFamilyMembership } from '../lib/context';
import { getLevelName } from '../lib/gamification';

export function createAuthRouter() {
  const router = new Hono<AppEnv>();

  async function buildUserProfileResponse(
    db: AppEnv['Variables']['db'],
    authUser: AppEnv['Variables']['user']
  ) {
    let { data: profile } = await db
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    // Auto-crear perfil si no existe aún (fallback por si el trigger SQL aún no corrió)
    if (!profile) {
      const fallbackName =
        authUser.full_name?.trim() || authUser.email.split('@')[0] || 'Usuario';
      const { data: created, error: createErr } = await db
        .from('profiles')
        .upsert(
          {
            id: authUser.id,
            email: authUser.email.toLowerCase(),
            full_name: fallbackName,
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();

      if (createErr || !created) {
        throw new Error('No se pudo cargar o inicializar el perfil de usuario.');
      }
      profile = created;
    }

    const membership = await getUserFamilyMembership(db, authUser.id);
    let familyInfo: { id: string; name: string; invitation_code: string } | null = null;

    if (membership) {
      const { data: fam } = await db
        .from('families')
        .select('id, name, invitation_code')
        .eq('id', membership.family_id)
        .maybeSingle();
      if (fam) {
        familyInfo = fam as { id: string; name: string; invitation_code: string };
      }
    }

    const level = profile.level ?? 1;
    return {
      id: profile.id,
      email: profile.email,
      full_name: profile.full_name,
      avatar_url: profile.avatar_url ?? null,
      color: profile.color ?? '#06b6d4',
      theme: profile.theme ?? 'space',
      color_mode: profile.color_mode ?? 'dark',
      kanban_layout: profile.kanban_layout ?? 'sidebar',
      points: profile.points ?? 0,
      level,
      level_name: getLevelName(level),
      family_id: familyInfo?.id ?? null,
      family_name: familyInfo?.name ?? null,
      family_invitation_code: familyInfo?.invitation_code ?? null,
      family_role: membership?.role ?? null,
    };
  }

  router.get('/me', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    try {
      const profile = await buildUserProfileResponse(db, user);
      return c.json(profile);
    } catch (err) {
      return c.json(
        { detail: err instanceof Error ? err.message : 'Error obteniendo perfil' },
        500
      );
    }
  });

  router.patch('/me', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const raw = await c.req.json().catch(() => null);
    const parsed = ProfileUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { detail: 'Datos de perfil inválidos', issues: parsed.error.flatten().fieldErrors },
        422
      );
    }

    const updatePayload = parsed.data;
    if (Object.keys(updatePayload).length > 0) {
      const { error } = await db
        .from('profiles')
        .update(updatePayload)
        .eq('id', user.id);

      if (error) {
        return c.json({ detail: 'No se pudo actualizar el perfil.' }, 500);
      }
    }

    const profile = await buildUserProfileResponse(db, user);
    return c.json(profile);
  });

  return router;
}
