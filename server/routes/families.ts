import crypto from 'node:crypto';
import { Hono } from 'hono';
import { FamilyCreateSchema, JoinFamilySchema } from '../../src/shared/schemas';
import type { AppEnv } from '../lib/context';
import { getUserFamilyMembership } from '../lib/context';
import { getLevelName } from '../lib/gamification';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInvitationCode(length = 8): string {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

export function createFamiliesRouter() {
  const router = new Hono<AppEnv>();

  router.post('/', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const existingMembership = await getUserFamilyMembership(db, user.id);
    if (existingMembership) {
      return c.json(
        {
          detail:
            'Ya perteneces a una familia. Sal de tu familia actual antes de crear una nueva.',
        },
        409
      );
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = FamilyCreateSchema.safeParse(raw);

    if (!parsed.success) {
      return c.json(
        { detail: 'Nombre de familia inválido', issues: parsed.error.flatten().fieldErrors },
        422
      );
    }

    let createdFamily = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const invitation_code = generateInvitationCode(8);
      const { data, error } = await db
        .from('families')
        .insert({
          name: parsed.data.name,
          invitation_code,
          created_by: user.id,
        })
        .select('*')
        .single();

      if (!error && data) {
        createdFamily = data;
        break;
      }
      // Si no es colisión unique, abortar
      if (error && error.code !== '23505') {
        return c.json({ detail: 'Error al crear la familia.' }, 500);
      }
    }

    if (!createdFamily) {
      return c.json({ detail: 'No se pudo generar un código único de invitación.' }, 500);
    }

    const { error: memberError } = await db.from('family_members').insert({
      family_id: createdFamily.id,
      user_id: user.id,
      role: 'admin',
    });

    if (memberError) {
      await db.from('families').delete().eq('id', createdFamily.id);
      return c.json({ detail: 'Familia creada pero no se pudo asignar al administrador.' }, 500);
    }

    return c.json(createdFamily, 201);
  });

  router.post('/join', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const raw = await c.req.json().catch(() => null);
    const parsed = JoinFamilySchema.safeParse(raw);

    if (!parsed.success) {
      return c.json(
        {
          detail: 'El código de invitación debe tener 8 caracteres válidos.',
          issues: parsed.error.flatten().fieldErrors,
        },
        422
      );
    }

    const code = parsed.data.invitation_code;
    const { data: family, error: famErr } = await db
      .from('families')
      .select('*')
      .eq('invitation_code', code)
      .maybeSingle();

    if (famErr || !family) {
      return c.json({ detail: 'Código de invitación inválido o familia no encontrada.' }, 404);
    }

    const existingMembership = await getUserFamilyMembership(db, user.id);
    if (existingMembership) {
      if (existingMembership.family_id === family.id) {
        return c.json(family);
      }
      return c.json(
        {
          detail:
            'Ya perteneces a otra familia. Sal de tu familia actual antes de unirte a una nueva.',
        },
        409
      );
    }

    const { error: insertErr } = await db.from('family_members').insert({
      family_id: family.id,
      user_id: user.id,
      role: 'member',
    });
    if (insertErr) {
      return c.json({ detail: 'No se pudo completar la unión a la familia.' }, 500);
    }

    return c.json(family);
  });

  router.get('/current', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json({ detail: 'El usuario no pertenece a ninguna familia.' }, 404);
    }

    const { data: family, error } = await db
      .from('families')
      .select('*')
      .eq('id', membership.family_id)
      .maybeSingle();

    if (error || !family) {
      return c.json({ detail: 'Familia no encontrada.' }, 404);
    }

    return c.json(family);
  });

  router.get('/members', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json([]);
    }

    const { data: rows, error } = await db
      .from('family_members')
      .select('role, user_id')
      .eq('family_id', membership.family_id);

    if (error || !rows || rows.length === 0) {
      return c.json([]);
    }

    const roleByUserId = new Map<string, string>();
    const userIds: string[] = [];
    for (const r of rows) {
      roleByUserId.set(r.user_id, r.role);
      userIds.push(r.user_id);
    }

    const { data: profiles } = await db
      .from('profiles')
      .select('id, full_name, email, avatar_url, color, points, level')
      .in('id', userIds);

    const members = (profiles ?? []).map((p) => {
      const level = p.level ?? 1;
      return {
        id: p.id,
        full_name: p.full_name,
        email: p.email,
        avatar_url: p.avatar_url ?? null,
        color: p.color ?? '#06b6d4',
        points: p.points ?? 0,
        level,
        level_name: getLevelName(level),
        role: roleByUserId.get(p.id) ?? 'member',
      };
    });

    return c.json(members);
  });

  router.post('/regenerate-code', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json({ detail: 'El usuario no pertenece a ninguna familia.' }, 404);
    }
    if (membership.role !== 'admin') {
      return c.json({ detail: 'Solo el administrador puede regenerar el código.' }, 403);
    }

    const { data: currentFamily, error: fetchErr } = await db
      .from('families')
      .select('id, invitation_code')
      .eq('id', membership.family_id)
      .maybeSingle();

    if (fetchErr || !currentFamily) {
      return c.json({ detail: 'Familia no encontrada.' }, 404);
    }

    let updatedFamily = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const nextCode = generateInvitationCode(8);
      if (nextCode === currentFamily.invitation_code) continue;

      const { data, error } = await db
        .from('families')
        .update({ invitation_code: nextCode })
        .eq('id', membership.family_id)
        .select('*')
        .single();

      if (!error && data) {
        updatedFamily = data;
        break;
      }
      if (error && error.code !== '23505') {
        return c.json({ detail: 'Error al regenerar el código de invitación.' }, 500);
      }
    }

    if (!updatedFamily) {
      return c.json({ detail: 'No se pudo generar un nuevo código único.' }, 500);
    }

    return c.json(updatedFamily);
  });

  router.post('/leave', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json({ detail: 'El usuario no pertenece a ninguna familia.' }, 404);
    }

    const { data: members, error: membersErr } = await db
      .from('family_members')
      .select('user_id, role, joined_at')
      .eq('family_id', membership.family_id)
      .order('joined_at', { ascending: true });

    if (membersErr || !members || members.length === 0) {
      return c.json({ detail: 'No se pudo verificar la membresía familiar.' }, 500);
    }

    const others = members.filter((m) => m.user_id !== user.id);

    if (others.length === 0) {
      const { error: delMemErr } = await db
        .from('family_members')
        .delete()
        .eq('family_id', membership.family_id)
        .eq('user_id', user.id);

      if (delMemErr) {
        return c.json({ detail: 'No se pudo salir de la familia.' }, 500);
      }

      const { error: delFamErr } = await db
        .from('families')
        .delete()
        .eq('id', membership.family_id);
      if (delFamErr) {
        console.error('[families/leave] Error eliminando familia vacía:', delFamErr.message);
      }
      return c.json({ message: 'Has salido de la familia.' });
    }

    const hasOtherAdmin = others.some((m) => m.role === 'admin');
    if (membership.role === 'admin' && !hasOtherAdmin) {
      const nextAdmin = others[0];
      const { error: promoteErr } = await db
        .from('family_members')
        .update({ role: 'admin' })
        .eq('family_id', membership.family_id)
        .eq('user_id', nextAdmin.user_id);

      if (promoteErr) {
        return c.json({ detail: 'No se pudo transferir el rol de administrador.' }, 500);
      }
    }

    const { error: leaveErr } = await db
      .from('family_members')
      .delete()
      .eq('family_id', membership.family_id)
      .eq('user_id', user.id);

    if (leaveErr) {
      return c.json({ detail: 'No se pudo salir de la familia.' }, 500);
    }

    return c.json({ message: 'Has salido de la familia.' });
  });

  router.delete('/members/:userId', async (c) => {
    const db = c.get('db');
    const user = c.get('user');
    const targetUserId = c.req.param('userId');
    const membership = await getUserFamilyMembership(db, user.id);

    if (!membership) {
      return c.json({ detail: 'El usuario no pertenece a ninguna familia.' }, 404);
    }
    if (membership.role !== 'admin') {
      return c.json({ detail: 'Solo el administrador puede quitar miembros.' }, 403);
    }
    if (targetUserId === user.id) {
      return c.json(
        { detail: 'Para salir tú mismo, usa la opción de salir de la familia.' },
        400
      );
    }

    const { data: targetMem } = await db
      .from('family_members')
      .select('user_id')
      .eq('family_id', membership.family_id)
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (!targetMem) {
      return c.json({ detail: 'El usuario no pertenece a esta familia.' }, 404);
    }

    const { error: delErr } = await db
      .from('family_members')
      .delete()
      .eq('family_id', membership.family_id)
      .eq('user_id', targetUserId);

    if (delErr) {
      return c.json({ detail: 'No se pudo quitar al miembro de la familia.' }, 500);
    }

    return c.body(null, 204);
  });

  return router;
}
