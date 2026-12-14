import { randomToken } from './util';

export interface User {
  id: number;
  email: string;
  name: string | null;
  phone: string | null;
  allergies: string | null;
  dietary: string | null;
  beer_prefs: string | null;
  untappd: string | null;
  consent_at: string | null;
  avatar_id: number | null; // uploaded picture
  avatar_url: string | null; // picture from Google
  created_at: string;
}

export type TastingStatus = 'concept' | 'planning' | 'live' | 'archived';

export interface Tasting {
  id: number;
  slug: string;
  title: string;
  status: TastingStatus;
  description: string | null;
  price_cents: number | null;
  capacity: number | null;
  duration_min: number;
  brewery_name: string | null;
  brewery_location: string | null;
  brewery_info: string | null;
  brewery_url: string | null;
  brewery_untappd: string | null;
  tikkie_url: string | null;
  tikkie_url_discount: string | null;
  bottle_discount_cents: number | null;
  date_hint: string | null;
  price_to_cents: number | null; // set: the price is an estimate from price_cents to this
  includes: string | null; // comma list: drinks, snacks, dinner
  month_from: string | null; // rough timing before there is a date, YYYY-MM
  month_to: string | null;
  reg_closed: number; // 1: Bas closed registration by hand
  place: string | null; // where, shown to everyone. Empty means Bas's house
  location: string | null; // street address, only for guests on the list
  image_id: number | null; // uploaded in admin, stored in D1
  image_path: string | null; // static file under /beertastings/images
  confirmed_date_id: number | null;
}

export interface TastingDate {
  id: number;
  tasting_id: number;
  starts_at: string;
  kind: 'host' | 'set'; // host: proposed by Bas, set: chosen when confirming
}

export interface Bottle {
  id: number;
  tasting_id: number;
  sort: number;
  name: string;
  brewery: string | null;
  style: string | null;
  abv: string | null;
  untappd_url: string | null;
}

export type RegStatus = 'interested' | 'attending' | 'not_selected';
export type BottleStatus = 'pending' | 'approved' | 'denied';

export interface Registration {
  id: number;
  tasting_id: number;
  user_id: number;
  status: RegStatus;
  bring_bottle: number;
  bottle_text: string | null;
  bottle_status: BottleStatus | null;
  note: string | null;
  created_at: string; // UTC, when they first registered (interest, dates or sign-up)
  dates_at: string | null; // UTC, when they first picked dates
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT, phone TEXT, allergies TEXT, dietary TEXT, beer_prefs TEXT, untappd TEXT,
    consent_at TEXT, avatar_id INTEGER, avatar_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS login_tokens (
    hash TEXT PRIMARY KEY, email TEXT NOT NULL, next TEXT, ip TEXT,
    expires_at INTEGER NOT NULL, used_at INTEGER, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS login_tokens_email ON login_tokens(email, created_at)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tastings (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'concept',
    description TEXT, price_cents INTEGER, capacity INTEGER, location TEXT,
    duration_min INTEGER NOT NULL DEFAULT 180,
    brewery_name TEXT, brewery_location TEXT, brewery_info TEXT, brewery_url TEXT, brewery_untappd TEXT,
    tikkie_url TEXT, tikkie_url_discount TEXT, bottle_discount_cents INTEGER, date_hint TEXT,
    price_to_cents INTEGER, includes TEXT, month_from TEXT, month_to TEXT, reg_closed INTEGER NOT NULL DEFAULT 0, place TEXT,
    image_id INTEGER, image_path TEXT,
    confirmed_date_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS tasting_dates (
    id INTEGER PRIMARY KEY, tasting_id INTEGER NOT NULL, starts_at TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'host')`,
  `CREATE TABLE IF NOT EXISTS bottles (
    id INTEGER PRIMARY KEY, tasting_id INTEGER NOT NULL, sort INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL, brewery TEXT, style TEXT, abv TEXT, untappd_url TEXT)`,
  `CREATE TABLE IF NOT EXISTS registrations (
    id INTEGER PRIMARY KEY, tasting_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'interested',
    bring_bottle INTEGER NOT NULL DEFAULT 0, bottle_text TEXT, bottle_status TEXT, note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), dates_at TEXT,
    UNIQUE(tasting_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS availability (
    registration_id INTEGER NOT NULL, date_id INTEGER NOT NULL,
    PRIMARY KEY (registration_id, date_id))`,
  `CREATE TABLE IF NOT EXISTS free_days (
    registration_id INTEGER NOT NULL, day TEXT NOT NULL,
    PRIMARY KEY (registration_id, day))`,
  `CREATE TABLE IF NOT EXISTS images (
    id INTEGER PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS dev_outbox (
    id INTEGER PRIMARY KEY, to_addr TEXT, subject TEXT, html TEXT, attachments TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
];

let ready: Promise<unknown> | null = null;

/** Creates tables on first request of each isolate. Cheap: every statement is IF NOT EXISTS. */
export function ensureSchema(db: D1Database) {
  if (!ready) {
    ready = db
      .batch(SCHEMA.map((s) => db.prepare(s)))
      .then(() => migrate(db))
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

/** Brings a database from an earlier version up to date. Safe to run every time. */
async function migrate(db: D1Database) {
  const cols = (await db.prepare('PRAGMA table_info(tasting_dates)').all<{ name: string }>()).results.map((c) => c.name);
  if (!cols.includes('kind')) await db.prepare("ALTER TABLE tasting_dates ADD COLUMN kind TEXT NOT NULL DEFAULT 'host'").run();
  const tcols = (await db.prepare('PRAGMA table_info(tastings)').all<{ name: string }>()).results.map((c) => c.name);
  if (!tcols.includes('image_id')) await db.prepare('ALTER TABLE tastings ADD COLUMN image_id INTEGER').run();
  const rcols = (await db.prepare('PRAGMA table_info(registrations)').all<{ name: string }>()).results.map((c) => c.name);
  if (!rcols.includes('dates_at')) await db.prepare('ALTER TABLE registrations ADD COLUMN dates_at TEXT').run();
  if (!tcols.includes('image_path')) await db.prepare('ALTER TABLE tastings ADD COLUMN image_path TEXT').run();
  for (const [col, type] of [['price_to_cents', 'INTEGER'], ['includes', 'TEXT'], ['month_from', 'TEXT'], ['month_to', 'TEXT'], ['reg_closed', 'INTEGER NOT NULL DEFAULT 0'], ['place', 'TEXT']]) {
    if (!tcols.includes(col)) await db.prepare(`ALTER TABLE tastings ADD COLUMN ${col} ${type}`).run();
  }
  const ucols = (await db.prepare('PRAGMA table_info(users)').all<{ name: string }>()).results.map((c) => c.name);
  if (!ucols.includes('avatar_id')) await db.prepare('ALTER TABLE users ADD COLUMN avatar_id INTEGER').run();
  if (!ucols.includes('avatar_url')) await db.prepare('ALTER TABLE users ADD COLUMN avatar_url TEXT').run();
  // Old states: draft, open, confirmed, done, cancelled.
  await db.batch([
    db.prepare("UPDATE tastings SET status = 'planning' WHERE status = 'open' AND EXISTS (SELECT 1 FROM tasting_dates d WHERE d.tasting_id = tastings.id)"),
    db.prepare("UPDATE tastings SET status = 'concept' WHERE status IN ('open','draft')"),
    db.prepare("UPDATE tastings SET status = 'live' WHERE status = 'confirmed'"),
    db.prepare("UPDATE tastings SET status = 'archived' WHERE status IN ('done','cancelled')"),
  ]);
}

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const r = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return r?.value ?? null;
}

export async function setSetting(db: D1Database, key: string, value: string) {
  await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value).run();
}

export async function feedToken(db: D1Database): Promise<string> {
  let t = await getSetting(db, 'feed_token');
  if (!t) {
    t = randomToken(24);
    await setSetting(db, 'feed_token', t);
  }
  return t;
}

export const getUserById = (db: D1Database, id: number) => db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User>();
export const getUserByEmail = (db: D1Database, email: string) => db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<User>();

export const getTastingBySlug = (db: D1Database, slug: string) => db.prepare('SELECT * FROM tastings WHERE slug = ?').bind(slug).first<Tasting>();
export const getTasting = (db: D1Database, id: number) => db.prepare('SELECT * FROM tastings WHERE id = ?').bind(id).first<Tasting>();

export async function getDates(db: D1Database, tastingId: number): Promise<TastingDate[]> {
  return (await db.prepare('SELECT * FROM tasting_dates WHERE tasting_id = ? ORDER BY starts_at').bind(tastingId).all<TastingDate>()).results;
}

export async function getBottles(db: D1Database, tastingId: number): Promise<Bottle[]> {
  return (await db.prepare('SELECT * FROM bottles WHERE tasting_id = ? ORDER BY sort, id').bind(tastingId).all<Bottle>()).results;
}

export const getRegistration = (db: D1Database, tastingId: number, userId: number) =>
  db.prepare('SELECT * FROM registrations WHERE tasting_id = ? AND user_id = ?').bind(tastingId, userId).first<Registration>();

export async function getAvailability(db: D1Database, registrationId: number): Promise<number[]> {
  return (await db.prepare('SELECT date_id FROM availability WHERE registration_id = ?').bind(registrationId).all<{ date_id: number }>()).results.map((r) => r.date_id);
}

export async function getFreeDays(db: D1Database, registrationId: number): Promise<string[]> {
  return (await db.prepare('SELECT day FROM free_days WHERE registration_id = ? ORDER BY day').bind(registrationId).all<{ day: string }>()).results.map((r) => r.day);
}

export async function deleteTasting(db: D1Database, id: number) {
  await db.batch([
    db.prepare('DELETE FROM free_days WHERE registration_id IN (SELECT id FROM registrations WHERE tasting_id = ?)').bind(id),
    db.prepare('DELETE FROM availability WHERE registration_id IN (SELECT id FROM registrations WHERE tasting_id = ?)').bind(id),
    db.prepare('DELETE FROM registrations WHERE tasting_id = ?').bind(id),
    db.prepare('DELETE FROM bottles WHERE tasting_id = ?').bind(id),
    db.prepare('DELETE FROM tasting_dates WHERE tasting_id = ?').bind(id),
    db.prepare('DELETE FROM tastings WHERE id = ?').bind(id),
  ]);
}

export async function deleteUser(db: D1Database, id: number) {
  await db.batch([
    db.prepare('DELETE FROM free_days WHERE registration_id IN (SELECT id FROM registrations WHERE user_id = ?)').bind(id),
    db.prepare('DELETE FROM availability WHERE registration_id IN (SELECT id FROM registrations WHERE user_id = ?)').bind(id),
    db.prepare('DELETE FROM registrations WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM login_tokens WHERE email = (SELECT email FROM users WHERE id = ?)').bind(id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(id),
  ]);
}
