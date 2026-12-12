import { ensureSchema, getUserById, type User } from './db';
import { BASE, sha256 } from './util';
import { html } from './html';
import { layout, type PageCtx } from './views';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ADMIN_EMAIL?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  REPLY_TO?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_TOKEN_URL?: string; // only honoured with DEV=1, for local tests
  DEV?: string;
}

export interface Ctx extends PageCtx {
  req: Request;
  env: Env;
  exec: ExecutionContext;
  url: URL;
  params: string[];
}

export const SESSION_COOKIE = 'bt_session';

export function redirect(path: string, flash?: string, headers: Record<string, string> = {}) {
  const sep = path.includes('?') ? '&' : '?';
  return new Response(null, { status: 303, headers: { Location: BASE + path + (flash ? `${sep}m=${flash}` : ''), ...headers } });
}

export function page(c: Ctx, title: string, body: ReturnType<typeof html>, status = 200) {
  return new Response(layout(c, title, body, c.url.searchParams.get('m')).s, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' },
  });
}

export function notFound(c: Ctx) {
  return page(c, 'not found', html`<h1 class="h2">Nothing here.</h1><p class="lede"><a href="${BASE}">Back to the tastings</a></p>`, 404);
}

export function forbidden(c: Ctx) {
  return page(c, 'no access', html`<h1 class="h2">No access.</h1><p class="lede">This page is for Bas.</p>`, 403);
}

function cookie(req: Request, name: string): string | null {
  const m = (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}

/** POSTs must come from this site. Blocks cross-site form posts on top of SameSite=Lax. */
export function sameOrigin(req: Request, url: URL): boolean {
  const origin = req.headers.get('Origin');
  if (origin) return origin === url.origin;
  const site = req.headers.get('Sec-Fetch-Site');
  return site === 'same-origin' || site === 'none';
}

export async function loadUser(req: Request, env: Env): Promise<User | null> {
  const tok = cookie(req, SESSION_COOKIE);
  if (!tok) return null;
  const s = await env.DB.prepare('SELECT user_id, expires_at FROM sessions WHERE hash = ?').bind(await sha256(tok)).first<{ user_id: number; expires_at: number }>();
  if (!s || s.expires_at < Date.now()) return null;
  return getUserById(env.DB, s.user_id);
}

export const isAdminEmail = (env: Env, email?: string | null) =>
  !!email && !!env.ADMIN_EMAIL && env.ADMIN_EMAIL.split(',').some((a) => a.trim().toLowerCase() === email.toLowerCase());

