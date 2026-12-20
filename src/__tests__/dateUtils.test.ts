import { describe, it, expect } from 'vitest';
import {
  toLocalDateString,
  toLocalDateTimeInput,
  parseRRULEToPattern,
  patternToRRULE,
  formatLocalDateTime,
  formatLocalDate,
  formatLocalTime,
} from '../lib/dateUtils';
import {
  EventCreateSchema,
  JoinFamilySchema,
  TaskUpdateSchema,
} from '../shared/schemas';

describe('dateUtils & shared Zod schemas', () => {
  it('formatea fechas locales en YYYY-MM-DD y YYYY-MM-DDTHH:mm', () => {
    const local = new Date(2026, 11, 19, 8, 5); // 19 dic 2026 08:05 local
    expect(toLocalDateString(local)).toBe('2026-12-19');
    expect(toLocalDateTimeInput(local)).toBe('2026-12-19T08:05');
  });

  it('convierte RecurrencePattern a RRULE y viceversa', () => {
    const rrule = patternToRRULE({
      frequency: 'weekly',
      interval: 2,
      daysOfWeek: [1, 3, 5],
      occurrences: 8,
    });
    expect(rrule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=8');

    const parsed = parseRRULEToPattern(rrule);
    expect(parsed.frequency).toBe('weekly');
    expect(parsed.interval).toBe(2);
    expect(parsed.daysOfWeek).toEqual([1, 3, 5]);
    expect(parsed.occurrences).toBe(8);
  });

  it('parsea JSON legacy de recurrencia sin lanzar error', () => {
    const parsed = parseRRULEToPattern('{"frequency":"daily","interval":1,"daysOfWeek":[]}');
    expect(parsed.frequency).toBe('daily');
  });

  it('mantiene endDate local al convertir ida y vuelta con UNTIL en UTC', () => {
    const rrule = patternToRRULE({
      frequency: 'weekly',
      interval: 1,
      daysOfWeek: [1],
      endDate: '2026-12-31',
    });
    expect(rrule).toContain('UNTIL=');
    const parsed = parseRRULEToPattern(rrule);
    expect(parsed.endDate).toBe('2026-12-31');
  });

  it('EventCreateSchema acepta categorías unificadas y rechaza end_time <= start_time', () => {
    const ok = EventCreateSchema.safeParse({
      title: 'Cena',
      start_time: '2026-12-19T20:00:00Z',
      end_time: '2026-12-19T22:00:00Z',
      category: 'leisure',
    });
    expect(ok.success).toBe(true);

    const bad = EventCreateSchema.safeParse({
      title: 'Invalido',
      start_time: '2026-12-19T22:00:00Z',
      end_time: '2026-12-19T20:00:00Z',
      category: 'family',
    });
    expect(bad.success).toBe(false);
  });

  it('JoinFamilySchema normaliza a mayúsculas y exige 8 caracteres', () => {
    const ok = JoinFamilySchema.safeParse({ invitation_code: '  abcd2345 ' });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.invitation_code).toBe('ABCD2345');

    expect(JoinFamilySchema.safeParse({ invitation_code: 'ABC123' }).success).toBe(false);
  });

  it('TaskUpdateSchema acepta estados y prioridades válidas', () => {
    expect(
      TaskUpdateSchema.safeParse({ status: 'completed', priority: 'high' }).success
    ).toBe(true);
  });

  it('helpers formatLocal* devuelven fallback ante fechas inválidas y formatean ISO válida', () => {
    expect(formatLocalDateTime('invalid-date', { day: '2-digit' }, 'Sin fecha')).toBe('Sin fecha');
    expect(formatLocalDate('invalid-date', { day: '2-digit' }, 'N/A')).toBe('N/A');
    expect(formatLocalTime(null, { hour: '2-digit', minute: '2-digit' }, '--:--')).toBe('--:--');

    const iso = new Date(2026, 11, 20, 14, 30).toISOString();
    expect(formatLocalTime(iso, { hour: '2-digit', minute: '2-digit' })).toMatch(/14:30/);
    expect(formatLocalDate(iso, { day: '2-digit', month: '2-digit' })).toContain('20');
  });
});
