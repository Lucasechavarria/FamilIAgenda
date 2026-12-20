import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModelV1 } from 'ai';
import { createGroq } from '@ai-sdk/groq';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { AppBindings } from './types';

export interface AuthUser {
  id: string;
  email: string;
  full_name?: string;
}

export interface FamilyMembership {
  family_id: string;
  role: 'admin' | 'moderator' | 'member';
}

export async function getUserFamilyMembership(
  db: SupabaseClient,
  userId: string
): Promise<FamilyMembership | null> {
  const { data, error } = await db
    .from('family_members')
    .select('family_id, role')
    .eq('user_id', userId)
    .order('joined_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return {
    family_id: data.family_id as string,
    role: data.role as 'admin' | 'moderator' | 'member',
  };
}

export async function isUserInFamily(
  db: SupabaseClient,
  userId: string,
  familyId: string
): Promise<FamilyMembership | null> {
  const { data, error } = await db
    .from('family_members')
    .select('family_id, role')
    .eq('user_id', userId)
    .eq('family_id', familyId)
    .maybeSingle();

  if (error || !data) return null;
  return {
    family_id: data.family_id as string,
    role: data.role as 'admin' | 'moderator' | 'member',
  };
}

export function resolveAIProvider(): { provider: string; model: LanguageModelV1 } | null {
  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    const groq = createGroq({ apiKey: groqKey });
    return {
      provider: 'groq',
      model: groq('llama-3.3-70b-versatile'),
    };
  }

  const googleKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;
  if (googleKey) {
    const google = createGoogleGenerativeAI({ apiKey: googleKey });
    return {
      provider: 'gemini',
      model: google('gemini-2.0-flash'),
    };
  }

  return null;
}

export type AppEnv = {
  Variables: {
    db: SupabaseClient;
    user: AuthUser;
  };
};

export type PushSender = (
  subscription: Record<string, unknown>,
  payload: string
) => Promise<void>;

export type AppDeps = {
  getDb?: () => SupabaseClient;
  verifyToken?: (token: string, db: SupabaseClient) => Promise<AuthUser | null>;
  getAIModel?: () => { provider: string; model: LanguageModelV1 } | null;
  sendPush?: PushSender;
} & Partial<AppBindings>;
