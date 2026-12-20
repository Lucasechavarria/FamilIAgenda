import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import {
  calendarService,
  familyService,
  metricsService,
  taskService,
} from '../services/api';
import type {
  EventCreateInput,
  EventUpdateInput,
  MetricsRange,
  TaskCreateInput,
  TaskUpdateInput,
} from '../types';

export const queryKeys = {
  events: ['events'] as const,
  eventsRange: (range?: { start?: string; end?: string }) => ['events', range ?? {}] as const,
  tasks: (filters?: { status?: string; date?: string }) => ['tasks', filters ?? {}] as const,
  metrics: (range: MetricsRange) => ['metrics', range] as const,
  family: ['family'] as const,
  members: ['family-members'] as const,
};

export function useEvents(enabled = true, range?: { start?: string; end?: string }) {
  return useQuery({
    queryKey: queryKeys.eventsRange(range),
    queryFn: () => calendarService.getEvents(range),
    enabled,
    staleTime: 30_000,
  });
}

export function useCreateEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: EventCreateInput) => calendarService.createEvent(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.events });
      void qc.invalidateQueries({ queryKey: ['metrics'] });
    },
  });
}

export function useUpdateEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: EventUpdateInput }) =>
      calendarService.updateEvent(id, data),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.events });
      void qc.invalidateQueries({ queryKey: ['metrics'] });
    },
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => calendarService.deleteEvent(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.events });
      void qc.invalidateQueries({ queryKey: ['metrics'] });
    },
  });
}

export function useCompleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => calendarService.completeEvent(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.events });
      void qc.invalidateQueries({ queryKey: ['metrics'] });
    },
  });
}

export function useTasks(filters?: { status?: string; date?: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.tasks(filters),
    queryFn: () => taskService.getTasks(filters),
    enabled,
    staleTime: 20_000,
  });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: TaskCreateInput) => taskService.createTask(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['metrics'] });
    },
  });
}

export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: TaskUpdateInput }) =>
      taskService.updateTask(id, data),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['metrics'] });
    },
  });
}

export function useCompleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => taskService.completeTask(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['metrics'] });
    },
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => taskService.deleteTask(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['metrics'] });
    },
  });
}

export function useMetrics(range: MetricsRange) {
  return useQuery({
    queryKey: queryKeys.metrics(range),
    queryFn: () => metricsService.getMetrics(range),
    staleTime: 30_000,
  });
}

export function useFamilyMembers(enabled = true) {
  return useQuery({
    queryKey: queryKeys.members,
    queryFn: () => familyService.getMembers(),
    enabled,
    staleTime: 60_000,
  });
}

export function useCurrentFamily(enabled = true) {
  return useQuery({
    queryKey: queryKeys.family,
    queryFn: () => familyService.getCurrentFamily(),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
}

/**
 * Sincroniza en vivo eventos y tareas de la familia mediante Supabase Realtime.
 */
export function useRealtimeSync(familyId: string | null | undefined) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!supabase || !familyId) return;

    const channel = supabase
      .channel(`family-sync-${familyId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'events', filter: `family_id=eq.${familyId}` },
        () => {
          void qc.invalidateQueries({ queryKey: queryKeys.events });
          void qc.invalidateQueries({ queryKey: ['metrics'] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: `family_id=eq.${familyId}` },
        () => {
          void qc.invalidateQueries({ queryKey: ['tasks'] });
          void qc.invalidateQueries({ queryKey: ['metrics'] });
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [familyId, qc]);
}
