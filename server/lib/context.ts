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

export interface AIProviderCandidate {
  provider: string;
  modelId: string;
  model: LanguageModelV1;
}

export const DEFAULT_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
] as const;

const MODEL_SKIP_TTL_MS = 30 * 60_000;
const unhealthyModels = new Map<string, number>();

export function isPermanentModelError(err: unknown): boolean {
  const message =
    err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? '');
  return /no longer available|not found|deprecated|does not exist|\b404\b/i.test(
    message
  );
}

export function markAIModelUnhealthy(modelId: string, err: unknown): void {
  if (!modelId || !isPermanentModelError(err)) return;
  unhealthyModels.set(modelId, Date.now() + MODEL_SKIP_TTL_MS);
}

export function isAIModelTemporarilySkipped(modelId: string): boolean {
  const expiresAt = unhealthyModels.get(modelId);
  if (!expiresAt) return false;
  if (Date.now() >= expiresAt) {
    unhealthyModels.delete(modelId);
    return false;
  }
  return true;
}

export function resetAIModelHealthCache(): void {
  unhealthyModels.clear();
}

export function resolveAIProviders(): AIProviderCandidate[] {
  const candidates: AIProviderCandidate[] = [];

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const groq = createGroq({ apiKey: groqKey });
    const modelId = process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile';
    candidates.push({
      provider: 'groq',
      modelId,
      model: groq(modelId),
    });
  }

  const googleKey = (
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    ''
  ).trim();
  if (googleKey) {
    const google = createGoogleGenerativeAI({ apiKey: googleKey });
    const preferred = process.env.GEMINI_MODEL?.trim();
    const modelIds = Array.from(
      new Set(
        [preferred, ...DEFAULT_GEMINI_MODELS].filter(
          (id): id is string => Boolean(id)
        )
      )
    );
    for (const modelId of modelIds) {
      candidates.push({
        provider: 'gemini',
        modelId,
        model: google(modelId),
      });
    }
  }

  return candidates;
}

export function resolveAIProvider(): AIProviderCandidate | null {
  return resolveAIProviders()[0] ?? null;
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
  getAIModel?: () => { provider: string; model: LanguageModelV1; modelId?: string } | null;
  getAIModels?: () => AIProviderCandidate[];
  sendPush?: PushSender;
} & Partial<AppBindings>;
