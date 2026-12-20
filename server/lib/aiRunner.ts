import { generateObject, streamObject } from 'ai';
import type { z } from 'zod';
import {
  isAIModelTemporarilySkipped,
  markAIModelUnhealthy,
  type AIProviderCandidate,
} from './context';

function getActiveCandidates(candidates: AIProviderCandidate[]): AIProviderCandidate[] {
  const healthy = candidates.filter((c) => !isAIModelTemporarilySkipped(c.modelId));
  return healthy.length > 0 ? healthy : candidates;
}

export async function generateObjectWithFallback<SCHEMA extends z.ZodTypeAny>(
  candidates: AIProviderCandidate[],
  params: {
    schema: SCHEMA;
    prompt: string;
    temperature?: number;
    timeoutMs?: number;
  }
): Promise<{ object: z.infer<SCHEMA>; provider: string; modelId: string }> {
  if (candidates.length === 0) {
    throw new Error('No hay ningún modelo de IA configurado.');
  }

  const active = getActiveCandidates(candidates);
  const perAttemptTimeout = params.timeoutMs ?? (active.length > 1 ? 8500 : 20000);
  let lastError: unknown;

  for (const candidate of active) {
    try {
      const { object } = await generateObject({
        model: candidate.model,
        schema: params.schema,
        prompt: params.prompt,
        temperature: params.temperature,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(perAttemptTimeout),
      });
      return {
        object: object as z.infer<SCHEMA>,
        provider: candidate.provider,
        modelId: candidate.modelId,
      };
    } catch (err) {
      lastError = err;
      markAIModelUnhealthy(candidate.modelId, err);
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[AI Fallback] ${candidate.provider}/${candidate.modelId} falló: ${msg}`
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Todos los modelos de IA fallaron al responder.');
}

export async function streamObjectWithFallback<SCHEMA extends z.ZodTypeAny>(
  candidates: AIProviderCandidate[],
  params: {
    schema: SCHEMA;
    prompt: string;
    temperature?: number;
    timeoutMs?: number;
  },
  onPartial: (partial: z.infer<SCHEMA> extends Record<string, unknown> ? Partial<z.infer<SCHEMA>> : unknown) => Promise<void> | void
): Promise<{ object: z.infer<SCHEMA>; provider: string; modelId: string }> {
  if (candidates.length === 0) {
    throw new Error('No hay ningún modelo de IA configurado.');
  }

  const active = getActiveCandidates(candidates);
  const perAttemptTimeout = params.timeoutMs ?? (active.length > 1 ? 8500 : 20000);
  let lastError: unknown;

  for (const candidate of active) {
    let emittedAnyChunk = false;
    let streamError: unknown = undefined;
    try {
      const result = streamObject({
        model: candidate.model,
        schema: params.schema,
        prompt: params.prompt,
        temperature: params.temperature,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(perAttemptTimeout),
        onError: ({ error }) => {
          streamError = error;
        },
      });

      for await (const partial of result.partialObjectStream) {
        emittedAnyChunk = true;
        await onPartial(
          partial as z.infer<SCHEMA> extends Record<string, unknown>
            ? Partial<z.infer<SCHEMA>>
            : unknown
        );
      }

      if (streamError !== undefined) {
        throw streamError;
      }

      if (!emittedAnyChunk) {
        throw new Error('El modelo de IA no devolvió contenido en el stream.');
      }

      const finalObj = await result.object;
      return {
        object: finalObj as z.infer<SCHEMA>,
        provider: candidate.provider,
        modelId: candidate.modelId,
      };
    } catch (err) {
      lastError = err;
      if (emittedAnyChunk) {
        throw err;
      }
      markAIModelUnhealthy(candidate.modelId, err);
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[AI Stream Fallback] ${candidate.provider}/${candidate.modelId} falló antes del primer chunk: ${msg}`
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Todos los modelos de IA fallaron al hacer streaming.');
}
