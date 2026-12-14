export const BASE = '/beertastings';
export const TZ = 'Europe/Amsterdam';

export function randomToken(bytes = 32): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  let s = '';
  for (const b of a) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function base64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// Dates are stored as Amsterdam wall-clock strings: "2027-01-16T19:30".
// To format them we read them as UTC, which keeps the wall-clock value as is.
const asDate = (local: string) => new Date(local.length === 16 ? local + ':00Z' : local + 'Z');

function parts(local: string, opts: Intl.DateTimeFormatOptions) {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).formatToParts(asDate(local))) p[x.type] = x.value;
  return p;
}

/** "Fri 16 Jan 2027 · 19:30" */
export function fmtDateTime(local: string): string {
  const p = parts(local, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${p.weekday} ${p.day} ${p.month} ${p.year} · ${p.hour}:${p.minute}`;
}

/** "Fri 16 Jan" and "19:30" for chips */
export function fmtChip(local: string): { day: string; time: string } {
  const p = parts(local, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return { day: `${p.weekday} ${p.day} ${p.month}`, time: `${p.hour}:${p.minute}` };
}

/** A UTC timestamp from SQLite ("2026-12-14 15:42:07") as Amsterdam time, like "14 Dec, 16:42". */
export function fmtStamp(utc: string | null): string {
  if (!utc) return '';
  const d = new Date(utc.replace(' ', 'T') + 'Z');
  if (isNaN(d.getTime())) return '';
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d)) p[x.type] = x.value;
  return `${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}

/** Current Amsterdam wall-clock time as "YYYY-MM-DDTHH:MM". */
export function nowLocal(): string {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date()))
    p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function addMinutesLocal(local: string, minutes: number): string {
  const d = new Date(asDate(local).getTime() + minutes * 60000);
  return d.toISOString().slice(0, 16);
}

export function isLocalDateTime(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && !isNaN(asDate(s).getTime());
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'tasting'
  );
}

export function euros(cents?: number | null): string {
  if (cents === null || cents === undefined) return '';
  if (cents === 0) return 'free';
  return cents % 100 === 0 ? `€${cents / 100}` : `€${(cents / 100).toFixed(2).replace('.', ',')}`;
}

export function parseEuros(s: string): number | null {
  const t = s.replace(/[€\s]/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

export const isEmail = (s: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s) && s.length <= 200;

export function str(f: FormData, k: string, max = 2000): string {
  const v = f.get(k);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function strs(f: FormData, k: string, max = 500): string[] {
  return f.getAll(k).map((v) => (typeof v === 'string' ? v.trim().slice(0, max) : ''));
}

export function intOrNull(s: string): number | null {
  if (!s) return null;
  const n = parseInt(s, 10);
  return isFinite(n) && n >= 0 ? n : null;
}

export function httpsOrEmpty(s: string): string {
  if (!s) return '';
  const t = /^https?:\/\//i.test(s) ? s.replace(/^http:\/\//i, 'https://') : `https://${s}`;
  return /^https:\/\/[^\s"'<>]+$/i.test(t) ? t : '';
}
