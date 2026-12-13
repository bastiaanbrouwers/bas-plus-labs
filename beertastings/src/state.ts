// Tasting states and date rules.
//
// Two things are tracked apart:
//
// stage         where the tasting is. Stored as status:
//   concept     idea: register interest, no dates yet
//   planning    picking a date: Bas's dates if he set any, otherwise any day
//   live        planned: the date is set
//   archived    past: only visible in admin
//
// registration  whether you can still sign up: open, full or closed.
//               Full means a planned tasting has no seats left. Closed means Bas closed it by hand.
import type { Tasting, TastingDate, TastingStatus } from './db';
import { addMinutesLocal, nowLocal } from './util';

export const STATUSES: TastingStatus[] = ['concept', 'planning', 'live', 'archived'];

export const STAGE: Record<TastingStatus, string> = { concept: 'idea', planning: 'picking a date', live: 'planned', archived: 'past' };

export type RegState = 'open' | 'full' | 'closed';

// Rule of thumb for start times. Bas can change each date.
export const WEEKDAY_TIME = '19:30';
export const WEEKEND_TIME = '14:00';

export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z').getTime());
export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const isWeekend = (day: string) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay());
export const defaultTime = (day: string) => (isWeekend(day) ? WEEKEND_TIME : WEEKDAY_TIME);
export const todayLocal = () => nowLocal().slice(0, 10);

export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A planned tasting becomes past once it has ended. */
export function effectiveStatus(t: Tasting, conf?: TastingDate | null): TastingStatus {
  if (t.status === 'live' && conf && addMinutesLocal(conf.starts_at, t.duration_min || 180) < nowLocal()) return 'archived';
  return t.status;
}

/** Open, full or closed. Null once the tasting is past. */
export function regState(t: Tasting, status: TastingStatus, attending: number): RegState | null {
  if (status === 'archived') return null;
  if (t.reg_closed) return 'closed';
  if (status === 'live' && spotsLeft(t, attending) === 0) return 'full';
  return 'open';
}

export const hostDates = (dates: TastingDate[]) => dates.filter((d) => d.kind === 'host' && d.starts_at >= nowLocal());

export function spotsLeft(t: Tasting, attending: number): number {
  return t.capacity ? Math.max(0, t.capacity - attending) : Infinity;
}

/** Sort key for the overview: planned first, then picking a date, then ideas. Within a stage, soonest first. */
export function sortKey(t: Tasting, status: TastingStatus, conf: TastingDate | null): string {
  const rank = { live: 0, planning: 1, concept: 2, archived: 3 }[status];
  return `${rank}|${conf?.starts_at ?? t.month_from ?? '9999'}|${String(t.id).padStart(6, '0')}`;
}
