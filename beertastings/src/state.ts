// Tasting states and date rules.
//
// concept   register interest, no dates yet
// planning  register and pick dates: Bas's dates if he set any, otherwise any day
// live      date confirmed, sign-ups stay open until the tasting is full
// archived  past or closed, only visible in admin
import type { Tasting, TastingDate, TastingStatus } from './db';
import { addMinutesLocal, nowLocal } from './util';

export const STATUSES: TastingStatus[] = ['concept', 'planning', 'live', 'archived'];

// Rule of thumb for start times. Bas can change each date.
export const WEEKDAY_TIME = '19:30';
export const WEEKEND_TIME = '14:00';

export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z').getTime());
export const isWeekend = (day: string) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay());
export const defaultTime = (day: string) => (isWeekend(day) ? WEEKEND_TIME : WEEKDAY_TIME);
export const todayLocal = () => nowLocal().slice(0, 10);

export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A live tasting moves to the archive once it has ended. */
export function effectiveStatus(t: Tasting, conf?: TastingDate | null): TastingStatus {
  if (t.status === 'live' && conf && addMinutesLocal(conf.starts_at, t.duration_min || 180) < nowLocal()) return 'archived';
  return t.status;
}

export const hostDates = (dates: TastingDate[]) => dates.filter((d) => d.kind === 'host' && d.starts_at >= nowLocal());

export function spotsLeft(t: Tasting, attending: number): number {
  return t.capacity ? Math.max(0, t.capacity - attending) : Infinity;
}
