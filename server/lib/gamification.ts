import type { SupabaseClient } from '@supabase/supabase-js';

export const LEVEL_NAMES: Record<number, string> = {
  1: 'Aprendiz del Orden',
  2: 'Guerrero del Calendario',
  3: 'Mago de la Productividad',
  4: 'Estratega Familiar',
  5: 'Maestro del Caos Domado',
  6: 'Leyenda de la Agenda',
};

export function calculateLevelFromPoints(points: number): number {
  const safe = Math.max(0, Math.floor(points));
  return Math.floor(safe / 100) + 1;
}

export function getLevelName(level: number): string {
  const keys = Object.keys(LEVEL_NAMES).map(Number);
  const maxKey = Math.max(...keys);
  if (level >= maxKey) return LEVEL_NAMES[maxKey];
  return LEVEL_NAMES[level] ?? 'Aprendiz del Orden';
}

export async function awardXp(
  db: SupabaseClient,
  userId: string,
  familyId: string | null | undefined,
  xpAmount = 10
): Promise<{ points: number; level: number; level_name: string } | null> {
  // Intentar primero vía RPC atómico definido en supabase/schema.sql
  const { data: rpcData, error: rpcError } = await db.rpc('award_xp', {
    target_user_id: userId,
    target_family_id: familyId ?? null,
    xp_amount: xpAmount,
  });

  if (!rpcError && rpcData) {
    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (row && typeof row.new_points === 'number' && typeof row.new_level === 'number') {
      return {
        points: row.new_points,
        level: row.new_level,
        level_name: getLevelName(row.new_level),
      };
    }
  }

  // Fallback seguro si el RPC aún no existe (ej. entornos mock o test)
  const { data: profile } = await db
    .from('profiles')
    .select('points')
    .eq('id', userId)
    .maybeSingle();

  if (!profile) return null;

  const newPoints = Math.max(0, (profile.points ?? 0) + xpAmount);
  const newLevel = calculateLevelFromPoints(newPoints);

  await db
    .from('profiles')
    .update({ points: newPoints, level: newLevel })
    .eq('id', userId);

  if (familyId) {
    const { data: family } = await db
      .from('families')
      .select('total_points')
      .eq('id', familyId)
      .maybeSingle();
    if (family) {
      await db
        .from('families')
        .update({ total_points: Math.max(0, (family.total_points ?? 0) + xpAmount) })
        .eq('id', familyId);
    }
  }

  return {
    points: newPoints,
    level: newLevel,
    level_name: getLevelName(newLevel),
  };
}
