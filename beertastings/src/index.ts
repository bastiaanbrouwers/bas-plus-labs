import { ensureSchema } from './db';
import { ensureSeed } from './seed';
import { BASE } from './util';
import { type Env, type Ctx, loadUser, isAdminEmail, sameOrigin, redirect, notFound, forbidden } from './app';
import * as guest from './guest';
import * as admin from './admin';

type Handler = (c: Ctx) => Promise<Response> | Response;
const routes: [string, RegExp, Handler][] = [
  ['GET', /^\/$/, guest.list],
  ['GET', /^\/login$/, guest.loginForm],
  ['POST', /^\/login$/, guest.loginSend],
  ['GET', /^\/auth$/, guest.authForm],
  ['POST', /^\/auth$/, guest.authVerify],
  ['GET', /^\/auth\/google$/, guest.googleStart],
  ['GET', /^\/auth\/google\/callback$/, guest.googleCallback],
  ['POST', /^\/logout$/, guest.logout],
  ['GET', /^\/profile$/, guest.profileForm],
  ['POST', /^\/profile$/, guest.profileSave],
  ['POST', /^\/profile\/delete$/, guest.profileDelete],
  ['GET', /^\/t\/([a-z0-9-]+)$/, guest.tastingPage],
  ['POST', /^\/t\/([a-z0-9-]+)\/register$/, guest.register],
  ['POST', /^\/t\/([a-z0-9-]+)\/withdraw$/, guest.withdraw],
  ['GET', /^\/t\/([a-z0-9-]+)\/event\.ics$/, guest.eventIcs],
  ['GET', /^\/calendar\/([A-Za-z0-9_-]+)\.ics$/, admin.feed],
  ['GET', /^\/dev\/outbox$/, guest.devOutbox],
  ['GET', /^\/img\/(\d+)$/, guest.image],
  ['POST', /^\/admin\/settings$/, admin.settings],
  ['POST', /^\/admin\/t\/(\d+)\/test-email$/, admin.testEmail],
  ['GET', /^\/admin$/, admin.index],
  ['GET', /^\/admin\/new$/, admin.editForm],
  ['POST', /^\/admin\/new$/, admin.save],
  ['GET', /^\/admin\/t\/(\d+)$/, admin.tasting],
  ['GET', /^\/admin\/t\/(\d+)\/edit$/, admin.editForm],
  ['POST', /^\/admin\/t\/(\d+)\/edit$/, admin.save],
  ['POST', /^\/admin\/t\/(\d+)\/delete$/, admin.remove],
  ['POST', /^\/admin\/t\/(\d+)\/status$/, admin.setStatus],
  ['GET', /^\/admin\/t\/(\d+)\/confirm$/, admin.confirmForm],
  ['POST', /^\/admin\/t\/(\d+)\/confirm$/, admin.confirm],
  ['POST', /^\/admin\/t\/(\d+)\/reopen$/, admin.reopen],
  ['POST', /^\/admin\/t\/(\d+)\/registration$/, admin.setRegistration],
  ['POST', /^\/admin\/t\/(\d+)\/seats$/, admin.setSeats],
  ['POST', /^\/admin\/t\/(\d+)\/email$/, admin.email],
  ['POST', /^\/admin\/r\/(\d+)\/bottle$/, admin.bottle],
  ['POST', /^\/admin\/r\/(\d+)\/attend$/, admin.attend],
  ['POST', /^\/admin\/feed\/reset$/, admin.feedReset],
  ['POST', /^\/admin\/t\/(\d+)\/guest$/, admin.addGuest],
];

async function handle(req: Request, env: Env, exec: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith(BASE)) return new Response('Not found', { status: 404 });
  let path = url.pathname.slice(BASE.length) || '/';
  if (path.length > 1 && path.endsWith('/')) return Response.redirect(url.origin + BASE + path.slice(0, -1) + url.search, 301);

  await ensureSchema(env.DB);
  await ensureSeed(env.DB);
  if (req.method === 'POST' && !sameOrigin(req, url)) return new Response('Forbidden', { status: 403 });

  const user = await loadUser(req, env);
  const c: Ctx = { req, env, exec, url, params: [], user, isAdmin: isAdminEmail(env, user?.email), path };

  // A profile needs a name, phone number and consent before anything else.
  if (user && (!user.name || !user.phone || !user.consent_at) && !['/profile', '/logout', '/profile/delete'].includes(path) && !path.startsWith('/img/')) return redirect('/profile');

  for (const [method, re, h] of routes) {
    const m = path.match(re);
    if (m && method === req.method) {
      c.params = m.slice(1);
      if (path.startsWith('/admin') && !c.isAdmin) return c.user ? forbidden(c) : redirect(`/login?next=${encodeURIComponent(BASE + path)}`);
      return h(c);
    }
  }
  return notFound(c);
}

export default {
  async fetch(req: Request, env: Env, exec: ExecutionContext) {
    try {
      return await handle(req, env, exec);
    } catch (e) {
      console.error(e);
      return new Response('Something went wrong. Try again in a minute.', { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  },
} satisfies ExportedHandler<Env>;
