import * as rruleNs from 'rrule';

type RRuleModule = {
  rrulestr?: typeof rruleNs.rrulestr;
  default?: { rrulestr?: typeof rruleNs.rrulestr };
};

function getRRuleStr() {
  const mod = rruleNs as unknown as RRuleModule;
  const fn = mod.rrulestr ?? mod.default?.rrulestr;
  if (typeof fn !== 'function') {
    throw new Error('No se pudo cargar rrulestr desde rrule');
  }
  return fn;
}

export function normalizeRRuleString(pattern: string): string | null {
  const raw = pattern.trim();
  if (!raw) return null;

  const upper = raw.toUpperCase();
  if (upper.includes('FREQ=')) return raw;

  // Compatibilidad con claves cortas legacy
  if (upper === 'DAILY') return 'FREQ=DAILY;INTERVAL=1';
  if (upper === 'WEEKLY') return 'FREQ=WEEKLY;INTERVAL=1';
  if (upper === 'MONTHLY') return 'FREQ=MONTHLY;INTERVAL=1';
  if (upper === 'YEARLY') return 'FREQ=YEARLY;INTERVAL=1';

  return null;
}

export function generateRecurringDates(
  pattern: string,
  dtstartIso: string,
  options?: { maxWeeksAhead?: number; maxOccurrences?: number }
): Date[] {
  const ruleStr = normalizeRRuleString(pattern);
  if (!ruleStr) return [];

  const dtstart = new Date(dtstartIso);
  if (Number.isNaN(dtstart.getTime())) return [];

  const maxWeeksAhead = options?.maxWeeksAhead ?? 26;
  const maxOccurrences = options?.maxOccurrences ?? 60;
  const limit = new Date(dtstart.getTime() + maxWeeksAhead * 7 * 24 * 60 * 60 * 1000);

  try {
    const rrulestr = getRRuleStr();
    const rule = rrulestr(ruleStr, { dtstart });
    const dates = rule.between(dtstart, limit, false);
    return dates.slice(0, maxOccurrences);
  } catch {
    return [];
  }
}

export function getNextOccurrence(pattern: string, currentStartIso: string): Date | null {
  const ruleStr = normalizeRRuleString(pattern);
  if (!ruleStr) return null;

  const dtstart = new Date(currentStartIso);
  if (Number.isNaN(dtstart.getTime())) return null;

  try {
    const rrulestr = getRRuleStr();
    const rule = rrulestr(ruleStr, { dtstart });
    return rule.after(dtstart, false);
  } catch {
    return null;
  }
}
