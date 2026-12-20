import type { RecurrenceFrequency, RecurrencePattern } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Convierte una Date o ISO string a `YYYY-MM-DDTHH:mm` en hora LOCAL
 * para usar en `<input type="datetime-local">`.
 */
export function toLocalDateTimeInput(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return toLocalDateTimeInput(new Date());
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

/**
 * Convierte una Date o ISO string a `YYYY-MM-DD` en hora LOCAL
 * para usar en `<input type="date">` o filtros por día.
 */
export function toLocalDateString(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return toLocalDateString(new Date());
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Convierte una Date o ISO string a `HH:mm` en hora LOCAL.
 */
export function toLocalTimeInput(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '09:00';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Devuelve el offset de zona horaria del navegador en minutos (UTC - local).
 * Ej. en Argentina (UTC-3) devuelve 180.
 */
export function getTimezoneOffsetMinutes(): number {
  return new Date().getTimezoneOffset();
}

function parseValidDate(input: Date | string | null | undefined): Date | null {
  if (!input) return null;
  const d = typeof input === 'string' ? new Date(input) : input;
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatLocalDateTime(
  input: Date | string | null | undefined,
  options: Intl.DateTimeFormatOptions,
  fallback = ''
): string {
  const d = parseValidDate(input);
  return d ? d.toLocaleString('es-ES', options) : fallback;
}

export function formatLocalDate(
  input: Date | string | null | undefined,
  options: Intl.DateTimeFormatOptions,
  fallback = ''
): string {
  const d = parseValidDate(input);
  return d ? d.toLocaleDateString('es-ES', options) : fallback;
}

export function formatLocalTime(
  input: Date | string | null | undefined,
  options: Intl.DateTimeFormatOptions,
  fallback = ''
): string {
  const d = parseValidDate(input);
  return d ? d.toLocaleTimeString('es-ES', options) : fallback;
}

const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

/**
 * Convierte un RecurrencePattern de la UI a una cadena RFC 5545 RRULE.
 */
export function patternToRRULE(p: RecurrencePattern): string {
  const parts = [`FREQ=${p.frequency.toUpperCase()}`, `INTERVAL=${Math.max(1, p.interval || 1)}`];

  if (p.frequency === 'weekly' && p.daysOfWeek?.length) {
    const byDay = p.daysOfWeek
      .filter((d) => d >= 0 && d <= 6)
      .map((d) => RRULE_DAYS[d])
      .join(',');
    if (byDay) parts.push(`BYDAY=${byDay}`);
  }

  if (p.endDate) {
    const end = new Date(`${p.endDate}T23:59:59`);
    if (!Number.isNaN(end.getTime())) {
      const compact = end.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
      parts.push(`UNTIL=${compact}`);
    }
  } else if (p.occurrences && p.occurrences > 0) {
    parts.push(`COUNT=${p.occurrences}`);
  }

  return parts.join(';');
}

/**
 * Parsea una cadena RFC 5545 RRULE (o JSON legacy) a RecurrencePattern de UI.
 */
export function parseRRULEToPattern(raw?: string | null): RecurrencePattern {
  const fallback: RecurrencePattern = {
    frequency: 'weekly',
    interval: 1,
    daysOfWeek: [],
  };
  if (!raw) return fallback;

  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<RecurrencePattern>;
      return {
        frequency: parsed.frequency ?? 'weekly',
        interval: parsed.interval ?? 1,
        daysOfWeek: Array.isArray(parsed.daysOfWeek) ? parsed.daysOfWeek : [],
        endDate: parsed.endDate,
        occurrences: parsed.occurrences,
      };
    } catch {
      return fallback;
    }
  }

  const kv = new Map<string, string>();
  for (const part of trimmed.replace(/^RRULE:/i, '').split(';')) {
    const [k, v] = part.split('=');
    if (k && v) kv.set(k.toUpperCase(), v.toUpperCase());
  }

  const freqRaw = kv.get('FREQ');
  const freqMap: Record<string, RecurrenceFrequency> = {
    DAILY: 'daily',
    WEEKLY: 'weekly',
    MONTHLY: 'monthly',
    YEARLY: 'yearly',
  };
  const frequency = (freqRaw && freqMap[freqRaw]) || 'weekly';

  const intervalRaw = Number.parseInt(kv.get('INTERVAL') ?? '1', 10);
  const interval = Number.isFinite(intervalRaw) && intervalRaw > 0 ? intervalRaw : 1;

  const byDayRaw = kv.get('BYDAY');
  const daysOfWeek = byDayRaw
    ? byDayRaw
        .split(',')
        .map((code) => RRULE_DAYS.indexOf(code as (typeof RRULE_DAYS)[number]))
        .filter((idx) => idx >= 0)
    : [];

  let endDate: string | undefined;
  const untilRaw = kv.get('UNTIL');
  if (untilRaw) {
    const utcMatch = untilRaw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    if (utcMatch) {
      const [, y, m, d, hh, mm, ss] = utcMatch;
      const utcDate = new Date(
        Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))
      );
      if (!Number.isNaN(utcDate.getTime())) {
        endDate = toLocalDateString(utcDate);
      }
    } else if (/^\d{8}/.test(untilRaw)) {
      endDate = `${untilRaw.slice(0, 4)}-${untilRaw.slice(4, 6)}-${untilRaw.slice(6, 8)}`;
    }
  }

  let occurrences: number | undefined;
  const countRaw = kv.get('COUNT');
  if (countRaw) {
    const n = Number.parseInt(countRaw, 10);
    if (Number.isFinite(n) && n > 0) occurrences = n;
  }

  return { frequency, interval, daysOfWeek, endDate, occurrences };
}
