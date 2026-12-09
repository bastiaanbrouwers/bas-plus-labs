import type { Ctx } from './app';
import { page, redirect, notFound, SESSION_COOKIE, isAdminEmail } from './app';
import { html, raw, paragraphs, safeUrl, esc } from './html';
import {
  getTastingBySlug,
  getDates,
  getBottles,
  getRegistration,
  getAvailability,
  getUserByEmail,
  deleteUser,
  type Tasting,
  type TastingDate,
  type Bottle,
  type Registration,
} from './db';
import { BASE, randomToken, sha256, isEmail, str, strs, nowLocal, fmtDateTime, euros, base64Utf8 } from './util';
import { statusTag, regTag, bottleTag, bottleList, breweryBlock, whenLine, chips, priceLine, priceFor } from './views';
import { sendMail, emailShell, button } from './email';
import { buildIcs } from './ics';

const DAY = 86400000;
const SESSION_DAYS = 60;

const validNext = (n: string | null) => (n && (n === BASE || n.startsWith(BASE + '/')) && !n.includes('//') && !n.includes('\\') ? n : null);
const stripBase = (n: string) => n.slice(BASE.length) || '/';

function needUser(c: Ctx): Response | null {
  return c.user ? null : redirect(`/login?next=${encodeURIComponent(BASE + c.path)}`);
}

/* ---------- list ---------- */

export async function list(c: Ctx) {
  const db = c.env.DB;
  const tastings = (await db.prepare("SELECT * FROM tastings WHERE status IN ('open','confirmed','done') ORDER BY id DESC").all<Tasting>()).results;
  const ids = tastings.map((t) => t.id);
  const inList = ids.length ? ids.join(',') : '0';
  const [dates, bottles, regs] = await Promise.all([
    db.prepare(`SELECT * FROM tasting_dates WHERE tasting_id IN (${inList}) ORDER BY starts_at`).all<TastingDate>(),
    db.prepare(`SELECT * FROM bottles WHERE tasting_id IN (${inList}) ORDER BY sort, id`).all<Bottle>(),
    c.user ? db.prepare('SELECT * FROM registrations WHERE user_id = ?').bind(c.user.id).all<Registration>() : Promise.resolve({ results: [] as Registration[] }),
  ]);
  const now = nowLocal();
  const datesOf = (id: number) => dates.results.filter((d) => d.tasting_id === id);
  const startOf = (t: Tasting) => datesOf(t.id).find((d) => d.id === t.confirmed_date_id)?.starts_at;
  const isPast = (t: Tasting) => t.status === 'done' || (t.status === 'confirmed' && (startOf(t) ?? '9999') < now);

  const upcoming = tastings.filter((t) => !isPast(t)).sort((a, b) => (startOf(a) ?? datesOf(a.id)[0]?.starts_at ?? '9999').localeCompare(startOf(b) ?? datesOf(b.id)[0]?.starts_at ?? '9999'));
  const past = tastings.filter(isPast).slice(0, 8);

  const card = (t: Tasting, past: boolean) => {
    const r = regs.results.find((x) => x.tasting_id === t.id) ?? null;
    const b = bottles.results.filter((x) => x.tasting_id === t.id);
    return html`<article class="card">
      <div class="row">
        <div>
          <h2 class="h3"><a href="${BASE}/t/${t.slug}" style="text-decoration:none">${t.title}</a></h2>
          ${t.brewery_name ? html`<p class="muted">${t.brewery_name}${t.brewery_location ? ` · ${t.brewery_location}` : ''}</p>` : ''}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${statusTag(t, past)}${regTag(r, t)}</div>
      </div>
      <div class="meta">
        <span>${whenLine(t, datesOf(t.id))}</span>
        ${t.price_cents !== null ? html`<span>${priceLine(t)}</span>` : ''}
        ${t.capacity ? html`<span>max ${t.capacity} people</span>` : ''}
        <span>${bottleCount(b)}</span>
      </div>
      ${t.description ? html`<div class="prose" style="margin-top:16px">${paragraphs(t.description)}</div>` : ''}
      ${breweryBlock(t)}
      <details><summary>the bottles</summary><div>${bottleList(b)}</div></details>
      ${!past
        ? html`<div class="actions"><a class="btn ${t.status === 'open' && !r ? 'primary' : ''}" href="${BASE}/t/${t.slug}">${t.status === 'open' && !r ? 'register interest' : 'view'} <span class="arr">↗</span></a></div>`
        : ''}
    </article>`;
  };

  return page(
    c,
    'tastings',
    html`
    <h1 class="h1">beer tastings</h1>
    <p class="lede">Small tastings at home with bottles from my cellar. Register for the ones you like, tick the dates that work, and I pick the date most people can make.</p>
    <p class="label">.upcoming</p>
    ${upcoming.length ? html`<div class="cards">${upcoming.map((t) => card(t, false))}</div>` : html`<p class="muted">Nothing planned right now. Check back soon.</p>`}
    ${past.length ? html`<p class="label">.past</p><div class="cards">${past.map((t) => card(t, true))}</div>` : ''}
  `,
  );
}

function bottleCount(b: Bottle[]) {
  const tbc = b.filter((x) => /to be announced|more from|six more/i.test(x.name)).length;
  const n = b.length - tbc;
  if (!b.length) return 'bottle list to follow';
  return `${n} ${n === 1 ? 'bottle' : 'bottles'}${tbc ? ' and more to follow' : ''}`;
}

/* ---------- tasting page ---------- */

export async function tastingPage(c: Ctx) {
  const db = c.env.DB;
  const t = await getTastingBySlug(db, c.params[0]);
  if (!t || (t.status === 'draft' && !c.isAdmin)) return notFound(c);
  const [dates, bottles] = await Promise.all([getDates(db, t.id), getBottles(db, t.id)]);
  const r = c.user ? await getRegistration(db, t.id, c.user.id) : null;
  const avail = new Set(r ? await getAvailability(db, r.id) : []);
  const conf = dates.find((d) => d.id === t.confirmed_date_id);
  const past = t.status === 'done' || (!!conf && conf.starts_at < nowLocal());

  let panel;
  if (t.status === 'draft') {
    panel = html`<div class="notice warn">Draft. Only you can see this. Open it for registration in admin.</div>`;
  } else if (t.status === 'cancelled') {
    panel = html`<div class="box"><p>This tasting is cancelled.</p></div>`;
  } else if (past) {
    panel = html`<div class="box"><p class="muted">This one is done${conf ? html` (${fmtDateTime(conf.starts_at)})` : ''}.</p></div>`;
  } else if (t.status === 'confirmed') {
    if (r?.status === 'attending' && conf) panel = attendingPanel(t, conf, r);
    else if (r) panel = html`<div class="box"><p>The date is set for <b>${fmtDateTime(conf!.starts_at)}</b>. You are not on the list for this one.</p><p class="muted small" style="margin-top:8px">Spots open up sometimes. Reply to any tasting email if you want me to ask you.</p></div>`;
    else panel = html`<div class="box"><p>The date is set for <b>${fmtDateTime(conf!.starts_at)}</b> and registration is closed.</p></div>`;
  } else if (!c.user) {
    panel = html`<div class="box"><p>Log in to register. No password. You get a link by email.</p>
      <div class="actions" style="margin-top:16px"><a class="btn primary" href="${BASE}/login?next=${encodeURIComponent(`${BASE}/t/${t.slug}`)}">log in or sign up <span class="arr">↗</span></a></div></div>`;
  } else {
    panel = registerForm(t, dates, r, avail);
  }

  return page(
    c,
    t.title,
    html`
    <p class="mono small muted"><a href="${BASE}" style="text-decoration:none">← all tastings</a></p>
    <div class="row" style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:24px">
      <h1 class="h1">${t.title}</h1>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start;padding-top:12px">${statusTag(t, past)}${regTag(r, t)}${r ? bottleTag(r) : ''}</div>
    </div>
    ${t.brewery_name ? html`<p class="lede" style="margin-top:8px">${t.brewery_name}${t.brewery_location ? ` · ${t.brewery_location}` : ''}</p>` : ''}
    <dl class="kv" style="margin-top:40px">
      <dt>when</dt><dd>${whenLine(t, dates)}</dd>
      ${t.price_cents !== null ? html`<dt>price</dt><dd>${priceLine(t)}</dd>` : ''}
      ${t.capacity ? html`<dt>seats</dt><dd>max ${t.capacity} people</dd>` : ''}
      <dt>where</dt><dd>${r?.status === 'attending' && t.location ? t.location : html`<span class="muted">shared with confirmed guests</span>`}</dd>
    </dl>
    ${t.description ? html`<div class="prose" style="margin-top:32px;max-width:720px">${paragraphs(t.description)}</div>` : ''}
    <p class="label">.${t.status === 'open' ? 'register' : 'your spot'}</p>
    ${panel}
    ${t.brewery_name || t.brewery_info ? html`<p class="label">.the brewery</p><div class="prose" style="max-width:720px">${paragraphs(t.brewery_info)}</div>
      <p class="small" style="margin-top:16px">
        ${safeUrl(t.brewery_url) ? html`<a href="${safeUrl(t.brewery_url)}" target="_blank" rel="noopener">website ↗</a>&nbsp;&nbsp;&nbsp;` : ''}
        ${safeUrl(t.brewery_untappd) ? html`<a href="${safeUrl(t.brewery_untappd)}" target="_blank" rel="noopener">untappd ↗</a>` : ''}
      </p>` : ''}
    <p class="label">.the bottles</p>
    <div style="max-width:720px">${bottleList(bottles)}</div>
  `,
  );
}

function attendingPanel(t: Tasting, conf: TastingDate, r: Registration) {
  const pay = priceFor(t, r);
  return html`<div class="box">
    <dl class="kv">
      <dt>date</dt><dd><b>${fmtDateTime(conf.starts_at)}</b></dd>
      ${t.location ? html`<dt>address</dt><dd>${t.location}</dd>` : ''}
      ${pay.cents ? html`<dt>pay</dt><dd>${euros(pay.cents)}${pay.discounted ? html` <span class="muted">(bottle discount)</span>` : ''}${safeUrl(pay.tikkie) ? html` · <a href="${safeUrl(pay.tikkie)}" target="_blank" rel="noopener" style="color:var(--green)">pay with Tikkie ↗</a>` : html` <span class="muted">(payment link follows)</span>`}</dd>` : ''}
      ${r.bring_bottle ? html`<dt>your bottle</dt><dd>${r.bottle_text || 'to be decided'} ${bottleTag(r)}</dd>` : ''}
    </dl>
    <div class="actions" style="margin-top:24px"><a class="btn primary" href="${BASE}/t/${t.slug}/event.ics">add to calendar <span class="arr">↓</span></a></div>
    <p class="muted small" style="margin-top:16px">The date is confirmed, so you can no longer cancel online. If something comes up, reply to the confirmation email.</p>
  </div>`;
}

function registerForm(t: Tasting, dates: TastingDate[], r: Registration | null, avail: Set<number>) {
  const now = nowLocal();
  const future = dates.filter((d) => d.starts_at >= now);
  const named = !!r?.bottle_text;
  return html`<form class="form" method="post" action="${BASE}/t/${t.slug}/register">
    ${future.length
      ? html`<fieldset>
      <legend>which dates work for you <span class="req">*</span></legend>
      ${chips(future, avail)}
      <small class="muted small">Tick every date you can make. More dates means a better chance you're in.</small>
    </fieldset>`
      : html`<div class="notice" style="margin:0">No dates yet${t.date_hint ? html`, planned for ${t.date_hint}` : ''}. Register your interest now and I email you to pick dates once they are set.</div>`}
    <fieldset>
      <label class="check"><input type="checkbox" id="bring" name="bring" value="1" ${r?.bring_bottle ? raw('checked') : ''}> <span>I'd like to bring a bottle to share</span></label>
      <div class="bring-fields">
        <label class="check"><input type="radio" name="bottle_mode" value="tbd" ${!named ? raw('checked') : ''}> <span>Not sure which yet</span></label>
        <label class="check"><input type="radio" id="mode-named" name="bottle_mode" value="named" ${named ? raw('checked') : ''}> <span>This one</span></label>
        <div class="bring-named"><input type="text" name="bottle_text" maxlength="200" value="${r?.bottle_text ?? ''}" placeholder="Brewery, beer, vintage"></div>
        <small class="muted small">I confirm each bottle so the line-up stays balanced.</small>
      </div>
    </fieldset>
    <label class="field"><span>anything I should know</span><textarea name="note" maxlength="1000" placeholder="Optional">${r?.note ?? ''}</textarea></label>
    <p class="muted small">Allergies, diet and beer preferences come from <a href="${BASE}/profile">your profile</a>.</p>
    <div class="actions" style="display:flex;gap:12px;flex-wrap:wrap"><button class="btn primary" type="submit">${r ? 'update my registration' : 'register interest'} <span class="arr">↗</span></button></div>
  </form>
  ${r ? html`<form method="post" action="${BASE}/t/${t.slug}/withdraw" style="margin-top:24px"><button class="linkbtn" type="submit">Withdraw from this tasting</button></form>` : ''}`;
}

export async function register(c: Ctx) {
  const no = needUser(c);
  if (no) return no;
  const db = c.env.DB;
  const t = await getTastingBySlug(db, c.params[0]);
  if (!t) return notFound(c);
  if (t.status !== 'open') return redirect(`/t/${t.slug}`, 'closed');
  const f = await c.req.formData();
  const dateIds = new Set((await getDates(db, t.id)).filter((d) => d.starts_at >= nowLocal()).map((d) => d.id));
  const chosen = [...new Set(strs(f, 'dates').map(Number))].filter((id) => dateIds.has(id));
  if (!chosen.length && dateIds.size) return errorBack(c, t, 'Tick at least one date.');

  const bring = str(f, 'bring') === '1';
  const mode = str(f, 'bottle_mode');
  const bottleText = bring && mode === 'named' ? str(f, 'bottle_text', 200) || null : null;
  if (bring && mode === 'named' && !bottleText) return errorBack(c, t, 'Name the bottle you want to bring, or pick "not sure which yet".');
  const note = str(f, 'note', 1000) || null;

  const existing = await getRegistration(db, t.id, c.user!.id);
  let bottleStatus: string | null = null;
  if (bring) {
    const same = existing && existing.bring_bottle && (existing.bottle_text ?? null) === bottleText;
    bottleStatus = same ? existing!.bottle_status : 'pending';
  }

  let regId: number;
  if (existing) {
    regId = existing.id;
    await db.prepare('UPDATE registrations SET bring_bottle = ?, bottle_text = ?, bottle_status = ?, note = ? WHERE id = ?').bind(bring ? 1 : 0, bottleText, bottleStatus, note, regId).run();
  } else {
    const res = await db
      .prepare('INSERT INTO registrations (tasting_id, user_id, bring_bottle, bottle_text, bottle_status, note) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(t.id, c.user!.id, bring ? 1 : 0, bottleText, bottleStatus, note)
      .first<{ id: number }>();
    regId = res!.id;
  }
  await db.batch([
    db.prepare('DELETE FROM availability WHERE registration_id = ?').bind(regId),
    ...chosen.map((d) => db.prepare('INSERT INTO availability (registration_id, date_id) VALUES (?, ?)').bind(regId, d)),
  ]);

  if (!existing && c.env.ADMIN_EMAIL && !isAdminEmail(c.env, c.user!.email)) {
    const u = c.user!;
    const adminUrl = `${c.url.origin}${BASE}/admin/t/${t.id}`;
    c.exec.waitUntil(
      sendMail(c.env, [
        {
          to: c.env.ADMIN_EMAIL.split(',')[0].trim(),
          subject: `New registration: ${u.name} for ${t.title}`,
          html: emailShell(
            `<p><b>${esc(u.name)}</b> registered for <b>${esc(t.title)}</b>.</p><p>${chosen.length} ${chosen.length === 1 ? 'date' : 'dates'} ticked.${bring ? ` Wants to bring a bottle: ${esc(bottleText || 'not sure yet')}.` : ''}</p>${button(adminUrl, 'Open in admin')}`,
          ),
          text: `${u.name} registered for ${t.title}. ${adminUrl}`,
        },
      ]),
    );
  }
  return redirect(`/t/${t.slug}`, existing ? 'updated' : 'registered');
}

async function errorBack(c: Ctx, t: Tasting, msg: string) {
  return page(
    c,
    t.title,
    html`<div class="notice err">${msg}</div><p><a class="btn" href="${BASE}/t/${t.slug}">back to the form</a></p>`,
    400,
  );
}

export async function withdraw(c: Ctx) {
  const no = needUser(c);
  if (no) return no;
  const db = c.env.DB;
  const t = await getTastingBySlug(db, c.params[0]);
  if (!t) return notFound(c);
  const r = await getRegistration(db, t.id, c.user!.id);
  if (!r) return redirect(`/t/${t.slug}`);
  if (t.status !== 'open') return redirect(`/t/${t.slug}`, 'locked');
  await db.batch([db.prepare('DELETE FROM availability WHERE registration_id = ?').bind(r.id), db.prepare('DELETE FROM registrations WHERE id = ?').bind(r.id)]);
  return redirect(`/t/${t.slug}`, 'withdrawn');
}

export function tastingIcs(t: Tasting, conf: TastingDate, origin: string, r?: Registration | null) {
  const lines = [`Beer tasting hosted by Bas Brouwers.`];
  if (t.brewery_name) lines.push(`Brewery: ${t.brewery_name}`);
  const pay = priceFor(t, r ?? null);
  if (pay.cents) lines.push(`Price: ${euros(pay.cents)}${safeUrl(pay.tikkie) ? `. Pay here: ${pay.tikkie}` : ''}`);
  if (r?.bring_bottle) lines.push(`Your bottle: ${r.bottle_text || 'to be decided'}`);
  lines.push(`${origin}${BASE}/t/${t.slug}`);
  return buildIcs([
    {
      uid: `tasting-${t.id}@bas.plus`,
      start: conf.starts_at,
      durationMin: t.duration_min || 180,
      summary: `Beer tasting: ${t.title}`,
      location: t.location,
      description: lines.join('\n'),
      url: `${origin}${BASE}/t/${t.slug}`,
    },
  ]);
}

export async function eventIcs(c: Ctx) {
  const no = needUser(c);
  if (no) return no;
  const db = c.env.DB;
  const t = await getTastingBySlug(db, c.params[0]);
  if (!t || t.status !== 'confirmed' || !t.confirmed_date_id) return notFound(c);
  const r = await getRegistration(db, t.id, c.user!.id);
  if (r?.status !== 'attending' && !c.isAdmin) return notFound(c);
  const conf = (await getDates(db, t.id)).find((d) => d.id === t.confirmed_date_id)!;
  return new Response(tastingIcs(t, conf, c.url.origin, r), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${t.slug}.ics"`, 'Cache-Control': 'no-store' },
  });
}

export const icsAttachment = (t: Tasting, conf: TastingDate, origin: string, r?: Registration | null) => ({
  filename: `${t.slug}.ics`,
  content: base64Utf8(tastingIcs(t, conf, origin, r)),
  content_type: 'text/calendar',
});

/* ---------- login ---------- */

export function loginForm(c: Ctx) {
  if (c.user) return redirect(stripBase(validNext(c.url.searchParams.get('next')) ?? BASE));
  const next = validNext(c.url.searchParams.get('next')) ?? '';
  const sent = c.url.searchParams.get('m') === 'sent';
  return page(
    c,
    'log in',
    html`<div class="narrow">
    <h1 class="h2">log in or sign up</h1>
    <p class="lede">No password. Enter your email and I send you a link.</p>
    ${!sent ? html`<form class="form" method="post" action="${BASE}/login" style="margin-top:40px">
      <input type="hidden" name="next" value="${next}">
      <label class="field"><span>email</span><input type="email" name="email" required autocomplete="email" autofocus></label>
      <div><button class="btn primary" type="submit">send me a link <span class="arr">↗</span></button></div>
    </form>` : html`<p style="margin-top:32px"><a class="linkbtn" href="${BASE}/login">Use a different email</a></p>`}
    </div>`,
  );
}

export async function loginSend(c: Ctx) {
  const db = c.env.DB;
  const f = await c.req.formData();
  const email = str(f, 'email', 200).toLowerCase();
  const next = validNext(str(f, 'next'));
  if (!isEmail(email)) {
    return page(c, 'log in', html`<div class="narrow"><div class="notice err">That email address doesn't look right.</div><p><a class="btn" href="${BASE}/login">try again</a></p></div>`, 400);
  }
  const ip = c.req.headers.get('CF-Connecting-IP') || '';
  const hourAgo = Date.now() - 3600000;
  const [byEmail, byIp] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS n FROM login_tokens WHERE email = ? AND created_at > ?').bind(email, hourAgo).first<{ n: number }>(),
    db.prepare('SELECT COUNT(*) AS n FROM login_tokens WHERE ip = ? AND created_at > ?').bind(ip, hourAgo).first<{ n: number }>(),
  ]);
  // Same answer either way, so the page never reveals whether an address is known.
  if ((byEmail?.n ?? 0) < 5 && (byIp?.n ?? 0) < 20) {
    const tok = randomToken();
    await db
      .prepare('INSERT INTO login_tokens (hash, email, next, ip, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(await sha256(tok), email, next, ip, Date.now() + 20 * 60000, Date.now())
      .run();
    const link = `${c.url.origin}${BASE}/auth?t=${tok}`;
    const known = await getUserByEmail(db, email);
    const res = await sendMail(c.env, [
      {
        to: email,
        subject: 'Your login link for the beer tastings',
        html: emailShell(
          `<p>${known?.name ? `Hi ${esc(known.name.split(' ')[0])},` : 'Hi,'}</p><p>Here is your link to log in. It works once, for 20 minutes.</p>${button(link, 'Log in')}<p style="font-size:13px;color:#888">Didn't ask for this? Ignore it. Nothing happens without a click.</p>`,
        ),
        text: `Log in to the beer tastings: ${link}\n\nThe link works once, for 20 minutes.`,
      },
    ]);
    if (!res.ok) return page(c, 'log in', html`<div class="narrow"><div class="notice err">The email could not be sent. Try again later.</div></div>`, 502);
    c.exec.waitUntil(db.prepare('DELETE FROM login_tokens WHERE created_at < ?').bind(Date.now() - 7 * DAY).run());
  }
  return redirect(`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`, 'sent');
}

export function authForm(c: Ctx) {
  const t = c.url.searchParams.get('t') || '';
  // A button, not an instant login: mail scanners open links, and that would burn the token.
  return page(
    c,
    'log in',
    html`<div class="narrow"><h1 class="h2">almost there</h1>
    <form class="form" method="post" action="${BASE}/auth" style="margin-top:32px">
      <input type="hidden" name="t" value="${t}">
      <div><button class="btn primary" type="submit">log in <span class="arr">↗</span></button></div>
    </form></div>`,
  );
}

export async function authVerify(c: Ctx) {
  const db = c.env.DB;
  const f = await c.req.formData();
  const tok = str(f, 't', 200);
  if (!tok) return redirect('/login', 'expired');
  const hash = await sha256(tok);
  const row = await db
    .prepare('UPDATE login_tokens SET used_at = ? WHERE hash = ? AND used_at IS NULL AND expires_at > ? RETURNING email, next')
    .bind(Date.now(), hash, Date.now())
    .first<{ email: string; next: string | null }>();
  if (!row) return redirect('/login', 'expired');

  let user = await getUserByEmail(db, row.email);
  if (!user) {
    await db.prepare('INSERT INTO users (email) VALUES (?) ON CONFLICT(email) DO NOTHING').bind(row.email).run();
    user = await getUserByEmail(db, row.email);
  }
  const session = randomToken();
  await db.prepare('INSERT INTO sessions (hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(session), user!.id, Date.now() + SESSION_DAYS * DAY).run();
  c.exec.waitUntil(db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()).run());

  const cookie = `${SESSION_COOKIE}=${session}; Path=${BASE}; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
  const next = validNext(row.next);
  if (!user!.name) return redirect(`/profile${next ? `?next=${encodeURIComponent(next)}` : ''}`, undefined, { 'Set-Cookie': cookie });
  return redirect(stripBase(next ?? BASE), undefined, { 'Set-Cookie': cookie });
}

export async function logout(c: Ctx) {
  const m = (c.req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  if (m) await c.env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha256(m[1])).run();
  return redirect('/', 'loggedout', { 'Set-Cookie': `${SESSION_COOKIE}=; Path=${BASE}; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
}

/* ---------- profile ---------- */

export function profileForm(c: Ctx, error?: string) {
  const no = needUser(c);
  if (no) return no;
  const u = c.user!;
  const welcome = !u.name || !u.phone || !u.consent_at;
  const next = validNext(c.url.searchParams.get('next')) ?? '';
  return page(
    c,
    'profile',
    html`<div class="narrow">
    <h1 class="h2">${welcome ? 'welcome' : 'your profile'}</h1>
    <p class="lede">${welcome ? 'Tell me who you are. You only do this once.' : 'Update your details any time.'}</p>
    ${error ? html`<div class="notice err" style="margin-top:32px">${error}</div>` : ''}
    <form class="form" method="post" action="${BASE}/profile" style="margin-top:40px">
      <input type="hidden" name="next" value="${next}">
      <label class="field"><span>name <span class="req">*</span></span><input type="text" name="name" required maxlength="100" autocomplete="name" value="${u.name ?? ''}"></label>
      <label class="field"><span>email</span><input type="email" value="${u.email}" disabled><small>This is how you log in.</small></label>
      <label class="field"><span>phone <span class="req">*</span></span><input type="tel" name="phone" required maxlength="30" autocomplete="tel" value="${u.phone ?? ''}"></label>
      <p class="label">.for the table</p>
      <label class="field"><span>allergies</span><input type="text" name="allergies" maxlength="300" value="${u.allergies ?? ''}" placeholder="Nuts, gluten, …"></label>
      <label class="field"><span>dietary wishes</span><input type="text" name="dietary" maxlength="300" value="${u.dietary ?? ''}" placeholder="Vegetarian, no pork, …"></label>
      <label class="field"><span>beer preferences</span><textarea name="beer_prefs" maxlength="1000" placeholder="Sours, barrel-aged stouts, not a fan of hazy IPAs …">${u.beer_prefs ?? ''}</textarea></label>
      <label class="field"><span>untappd username</span><input type="text" name="untappd" maxlength="60" value="${u.untappd ?? ''}" placeholder="untappd.com/user/…"></label>
      <label class="check"><input type="checkbox" name="consent" value="1" required ${u.consent_at ? raw('checked') : ''}> <span class="small">I'm fine with Bas storing these details, including allergies and diet, to organise tastings. I can delete them any time below. <span class="req">*</span></span></label>
      <div><button class="btn primary" type="submit">save <span class="arr">↗</span></button></div>
    </form>
    ${!welcome
      ? html`<hr>
      <div class="stack">
        <form method="post" action="${BASE}/logout"><button class="btn quiet" type="submit">log out</button></form>
        <p class="label">.delete</p>
        <p class="muted small">Removes your profile and every registration. You can't undo this.</p>
        <form method="post" action="${BASE}/profile/delete" onsubmit="return confirm('Delete your profile and all registrations?')"><button class="btn danger small" type="submit">delete my profile</button></form>
      </div>`
      : ''}
    </div>`,
  );
}

export async function profileSave(c: Ctx) {
  const no = needUser(c);
  if (no) return no;
  const f = await c.req.formData();
  const name = str(f, 'name', 100);
  const phone = str(f, 'phone', 30);
  if (!name || !phone) return profileForm(c, 'Name and phone are required.');
  if (!/^[+0-9 ()-]{6,30}$/.test(phone)) return profileForm(c, "That phone number doesn't look right.");
  if (str(f, 'consent') !== '1') return profileForm(c, 'Tick the box so I can store your details.');
  let untappd = str(f, 'untappd', 120)
    .replace(/^https?:\/\/(www\.)?untappd\.com\/(user\/)?/i, '')
    .replace(/^@/, '')
    .replace(/\/.*$/, '');
  if (untappd && !/^[A-Za-z0-9_.-]{1,40}$/.test(untappd)) untappd = '';
  await c.env.DB.prepare(
    "UPDATE users SET name = ?, phone = ?, allergies = ?, dietary = ?, beer_prefs = ?, untappd = ?, consent_at = COALESCE(consent_at, datetime('now')) WHERE id = ?",
  )
    .bind(name, phone, str(f, 'allergies', 300) || null, str(f, 'dietary', 300) || null, str(f, 'beer_prefs', 1000) || null, untappd || null, c.user!.id)
    .run();
  const next = validNext(str(f, 'next'));
  return next ? redirect(stripBase(next)) : redirect('/profile', 'saved');
}

export async function profileDelete(c: Ctx) {
  const no = needUser(c);
  if (no) return no;
  await deleteUser(c.env.DB, c.user!.id);
  return redirect('/', 'deleted', { 'Set-Cookie': `${SESSION_COOKIE}=; Path=${BASE}; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
}

/* ---------- dev ---------- */

export async function devOutbox(c: Ctx) {
  if (c.env.DEV !== '1') return notFound(c);
  const rows = (await c.env.DB.prepare('SELECT * FROM dev_outbox ORDER BY id DESC LIMIT 30').all<{ id: number; to_addr: string; subject: string; html: string; attachments: string; created_at: string }>()).results;
  return page(
    c,
    'dev outbox',
    html`<h1 class="h2">dev outbox</h1><p class="lede">Mails that would have gone out. Only visible with DEV=1.</p>
    ${rows.map(
      (r) => html`<div class="box" style="margin-top:24px" data-mail="${r.id}"><p class="mono small muted">${r.created_at} · to ${r.to_addr} · ${JSON.parse(r.attachments).length} attachment(s)</p><p class="h3">${r.subject}</p>
      <iframe sandbox="allow-popups allow-top-navigation-by-user-activation" srcdoc="${r.html}" style="width:100%;height:420px;border:0;margin-top:12px;background:#f4f4f2"></iframe></div>`,
    )}`,
  );
}
