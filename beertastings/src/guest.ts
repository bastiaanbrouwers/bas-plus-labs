import type { Ctx } from './app';
import { page, redirect, notFound, SESSION_COOKIE, isAdminEmail } from './app';
import { html, raw, paragraphs, safeUrl, esc } from './html';
import {
  getTastingBySlug,
  getDates,
  getBottles,
  getRegistration,
  getAvailability,
  getFreeDays,
  getSetting,
  getUserByEmail,
  deleteUser,
  type Tasting,
  type TastingDate,
  type Bottle,
  type Registration,
  type User,
} from './db';
import { BASE, randomToken, sha256, isEmail, str, strs, fmtDateTime, euros } from './util';
import { effectiveStatus, hostDates, spotsLeft, regState, sortKey, todayLocal, addDays, isDay, WEEKDAY_TIME, WEEKEND_TIME, type RegState } from './state';
import { confirmationMail, tastingIcs } from './confirm';
import { stateTags, stageTag, regStateTag, regTag, bottleTag, facts, infoTiles, fmtMonths, dateCalendar, calendar, priceText, priceFor, isEstimate, imageUrl, avatar, placeOf } from './views';
import { sendMail, emailShell, button } from './email';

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
  const tastings = (await db.prepare("SELECT * FROM tastings WHERE status IN ('concept','planning','live')").all<Tasting>()).results;
  const ids = tastings.map((t) => t.id);
  const inList = ids.length ? ids.join(',') : '0';
  const [dates, regs, counts] = await Promise.all([
    db.prepare(`SELECT * FROM tasting_dates WHERE tasting_id IN (${inList}) ORDER BY starts_at`).all<TastingDate>(),
    c.user ? db.prepare('SELECT * FROM registrations WHERE user_id = ?').bind(c.user.id).all<Registration>() : Promise.resolve({ results: [] as Registration[] }),
    db.prepare(`SELECT tasting_id, COUNT(*) AS n FROM registrations WHERE status = 'attending' AND tasting_id IN (${inList}) GROUP BY tasting_id`).all<{ tasting_id: number; n: number }>(),
  ]);
  const datesOf = (id: number) => dates.results.filter((d) => d.tasting_id === id);
  const confOf = (t: Tasting) => datesOf(t.id).find((d) => d.id === t.confirmed_date_id) ?? null;
  const attendingOf = (t: Tasting) => counts.results.find((x) => x.tasting_id === t.id)?.n ?? 0;
  const visible = tastings
    .map((t) => ({ t, status: effectiveStatus(t, confOf(t)) }))
    .filter((x) => x.status !== 'archived')
    .sort((a, b) => sortKey(a.t, a.status, confOf(a.t)).localeCompare(sortKey(b.t, b.status, confOf(b.t))));

  const item = ({ t, status }: { t: Tasting; status: Tasting['status'] }, i: number) => {
    const r = regs.results.find((x) => x.tasting_id === t.id) ?? null;
    const left = spotsLeft(t, attendingOf(t));
    const rs = regState(t, status, attendingOf(t));
    const cta = ctaFor(status, rs, r);
    return html`<a class="item" href="${BASE}/t/${t.slug}" style="--i:${i}">
      <span class="item-img"><img src="${imageUrl(t)}" alt="" loading="lazy"></span>
      <span class="item-body">
        <span class="tags">${stateTags(status, rs)}${regTag(r, status)}</span>
        <span class="item-title">${t.title}</span>
        ${t.brewery_name ? html`<span class="item-sub">${t.brewery_name}${t.brewery_location ? ` · ${t.brewery_location}` : ''}</span>` : ''}
        ${facts(t, datesOf(t.id), status, left, { seats: status === 'live' })}
      </span>
      <span class="item-cta"><span class="btn ${cta.primary ? 'primary' : 'quiet'}">${cta.label} <span class="arr">↗</span></span></span>
    </a>`;
  };

  return page(
    c,
    'tastings',
    html`
    <h1 class="h1">beer tastings</h1>
    <p class="lede">Small tastings at home with bottles from my cellar. Register for the ones you like, pick the dates that work, and I set the date most people can make.</p>
    <div class="legend">
      <div><span class="legend-t">where it stands</span><span class="tags">${stageTag('concept')}${stageTag('planning')}${stageTag('live')}</span></div>
      <div><span class="legend-t">can you still join</span><span class="tags">${regStateTag('open')}${regStateTag('full')}${regStateTag('closed')}</span></div>
    </div>
    <p class="label">.upcoming</p>
    ${visible.length ? html`<div class="items">${visible.map(item)}</div>` : html`<p class="muted">Nothing planned right now. Check back soon.</p>`}
  `,
  );
}

const CTA: Record<string, string> = { concept: 'register interest', planning: 'pick your dates', live: 'sign up' };

/** The button on a card: what this guest can do next. */
function ctaFor(status: Tasting['status'], rs: RegState | null, r: Registration | null): { label: string; primary: boolean } {
  if (r?.status === 'attending') return { label: 'your spot', primary: false };
  if (rs !== 'open') return { label: 'view', primary: false };
  if (r && status !== 'live') return { label: 'view your registration', primary: false };
  return { label: CTA[status], primary: true };
}

/* ---------- tasting page ---------- */

export async function tastingPage(c: Ctx) {
  const db = c.env.DB;
  const t = await getTastingBySlug(db, c.params[0]);
  if (!t) return notFound(c);
  const [dates, bottles, att] = await Promise.all([
    getDates(db, t.id),
    getBottles(db, t.id),
    db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE tasting_id = ? AND status = 'attending'").bind(t.id).first<{ n: number }>(),
  ]);
  const conf = dates.find((d) => d.id === t.confirmed_date_id) ?? null;
  const status = effectiveStatus(t, conf);
  if (status === 'archived' && !c.isAdmin) return notFound(c);
  const r = c.user ? await getRegistration(db, t.id, c.user.id) : null;
  const defaultPay = await getSetting(db, 'pay_link');
  const left = spotsLeft(t, att?.n ?? 0);
  const rs = regState(t, status, att?.n ?? 0);
  const loginCta = (label: string) =>
    html`<div class="box"><p>Log in to ${label}. No password. You get a link by email.</p>
      <div class="actions" style="margin-top:16px"><a class="btn primary" href="${BASE}/login?next=${encodeURIComponent(`${BASE}/t/${t.slug}`)}">log in or sign up <span class="arr">↗</span></a></div></div>`;

  let label = '';
  let panel;
  if (status === 'archived') {
    label = 'past';
    panel = html`<div class="notice">This tasting is in the past. Only you can see this page.${conf ? html` It took place on ${fmtDateTime(conf.starts_at)}.` : ''}</div>`;
  } else if (r?.status === 'attending' && status === 'live') {
    label = 'your spot';
    panel = attendingPanel(t, conf!, r, defaultPay);
  } else if (rs === 'full') {
    label = 'full';
    panel = html`<div class="box"><p>The date is set for <b>${fmtDateTime(conf!.starts_at)}</b> and every seat is taken.</p></div>`;
  } else if (rs === 'closed' && !r) {
    label = 'closed';
    panel = html`<div class="box"><p>Registration for this tasting is closed.</p></div>`;
  } else if (status === 'live') {
    label = 'sign up';
    panel = c.user
      ? html`<p style="margin-bottom:24px">The date is set for <b>${fmtDateTime(conf!.starts_at)}</b>.${t.capacity ? ` ${left} of ${t.capacity} seats left.` : ''} Sign up and you get the payment details and calendar file right away.</p>${registerForm(t, 'live', dates, r, new Set(), new Set())}`
      : loginCta('sign up');
  } else if (status === 'planning') {
    label = r ? 'your registration' : 'pick your dates';
    if (!c.user) panel = loginCta('pick your dates');
    else {
      const avail = new Set(r ? await getAvailability(db, r.id) : []);
      const days = new Set(r ? await getFreeDays(db, r.id) : []);
      panel = registerForm(t, 'planning', dates, r, avail, days);
    }
  } else {
    label = r ? 'your registration' : 'register interest';
    const avail = new Set(r ? await getAvailability(db, r.id) : []);
    panel = c.user ? registerForm(t, 'concept', dates, r, avail, new Set()) : loginCta('register your interest');
  }

  return page(
    c,
    t.title,
    html`
    <p class="back"><a href="${c.isAdmin && status === 'archived' ? `${BASE}/admin` : BASE}">← ${c.isAdmin && status === 'archived' ? 'admin' : 'all tastings'}</a></p>
    <div class="tags" style="margin-top:24px">${stateTags(status, rs)}${regTag(r, status)}${r ? bottleTag(r) : ''}</div>
    <h1 class="h1" style="margin-top:16px">${t.title}</h1>
    ${t.brewery_name ? html`<p class="lede" style="margin-top:8px">${t.brewery_name}${t.brewery_location ? ` · ${t.brewery_location}` : ''}</p>` : ''}
    <figure class="hero"><img src="${imageUrl(t)}" alt="${t.title}"></figure>
    <div class="facts-box">${facts(t, dates, status, left, { seats: true, where: true })}
      ${!isEstimate(t) && t.bottle_discount_cents && t.price_cents ? html`<p class="facts-note">${euros(Math.min(t.bottle_discount_cents, t.price_cents))} off if you bring a rare bottle I approve.</p>` : ''}
      ${isEstimate(t) ? html`<p class="facts-note">An estimate. The final price depends on how many people join, and comes with the confirmation.</p>` : ''}
    </div>
    ${infoTiles(t, bottles)}
    ${t.description ? html`<div class="prose" style="margin-top:40px;max-width:720px">${paragraphs(t.description)}</div>` : ''}
    <p class="label">.${label}</p>
    ${panel}
  `,
  );
}

function attendingPanel(t: Tasting, conf: TastingDate, r: Registration, defaultPay: string | null) {
  const pay = priceFor(t, r, defaultPay);
  return html`<div class="box">
    <dl class="kv">
      <dt>date</dt><dd><b>${fmtDateTime(conf.starts_at)}</b></dd>
      <dt>where</dt><dd>${placeOf(t)}${t.location ? html`<br>${t.location}` : ''}</dd>
      <dt>pay</dt><dd>${pay.estimate ? html`about ${priceText(t)} <span class="muted">(final amount and payment link follow)</span>` : pay.cents ? html`${euros(pay.cents)}${pay.discounted ? html` <span class="muted">(bottle discount)</span>` : ''}${safeUrl(pay.tikkie) ? html` · <a href="${safeUrl(pay.tikkie)}" target="_blank" rel="noopener" style="color:var(--green)">pay now ↗</a>` : html` <span class="muted">(payment link follows)</span>`}` : html`<span class="muted">price and payment link follow</span>`}</dd>
      ${r.bring_bottle ? html`<dt>your bottle</dt><dd>${r.bottle_text || 'to be decided'} ${bottleTag(r)}</dd>` : ''}
    </dl>
    <div class="actions" style="margin-top:24px"><a class="btn primary" href="${BASE}/t/${t.slug}/event.ics">add to calendar <span class="arr">↓</span></a></div>
    <p class="muted small" style="margin-top:16px">The date is confirmed, so you can no longer cancel online. If something comes up, reply to the confirmation email.</p>
  </div>`;
}

type Phase = 'concept' | 'planning' | 'live';

function registerForm(t: Tasting, phase: Phase, dates: TastingDate[], r: Registration | null, avail: Set<number>, days: Set<string>) {
  const host = hostDates(dates);
  const named = !!r?.bottle_text;
  let dateBlock;
  if (phase === 'concept' && host.length) {
    // Optional while it's still an idea: whatever they tick now is kept for when date picking starts.
    dateBlock = html`<fieldset>
      <legend>which dates might work for you <span class="muted small">optional</span></legend>
      ${dateCalendar(host, avail)}
      <p class="cal-note">No need to pick yet. When it's time to pick a date I email you, and you can change your dates then. Afternoons are weekends, with food. Evenings are weekdays.</p>
    </fieldset>`;
  } else if (phase === 'concept') {
    const rough = fmtMonths(t.month_from, t.month_to) || t.date_hint;
    dateBlock = html`<div class="notice" style="margin:0">Dates aren't set yet${rough ? html`. Planned for ${rough}` : ''}. Register your interest and I email you when you can pick dates.</div>`;
  } else if (phase === 'planning' && host.length) {
    dateBlock = html`<fieldset>
      <legend>which of these dates work for you <span class="req">*</span></legend>
      ${dateCalendar(host, avail)}
      <p class="cal-note">Afternoons are weekends, with food. Evenings are weekdays. Tick every date you can make. More dates means a better chance you're in. Places go to whoever registered first.</p>
    </fieldset>`;
  } else if (phase === 'planning') {
    dateBlock = html`<fieldset>
      <legend>which days work for you <span class="req">*</span></legend>
      ${calendar('days', days, addDays(todayLocal(), 1))}
      <p class="cal-note">Weekdays start around ${WEEKDAY_TIME}. Weekends start around ${WEEKEND_TIME}, with food. Tick every day you can make.</p>
    </fieldset>`;
  } else dateBlock = '';
  const submit = r ? (phase === 'live' ? 'sign up' : 'update my registration') : phase === 'planning' ? 'register' : CTA[phase];
  return html`<form class="form" method="post" action="${BASE}/t/${t.slug}/register">
    ${dateBlock}
    <fieldset>
      <label class="check"><input type="checkbox" id="bring" name="bring" value="1" ${r?.bring_bottle ? raw('checked') : ''}> <span>I'd like to bring a bottle to share</span></label>
      <div class="bring-fields">
        <label class="check"><input type="radio" name="bottle_mode" value="tbd" ${!named ? raw('checked') : ''}> <span>Not sure which yet</span></label>
        <label class="check"><input type="radio" id="mode-named" name="bottle_mode" value="named" ${named ? raw('checked') : ''}> <span>This one</span></label>
        <div class="bring-named"><input type="text" name="bottle_text" maxlength="200" value="${r?.bottle_text ?? ''}" placeholder="Brewery, beer, vintage"></div>
        <small class="muted small">I confirm each bottle so the line-up stays balanced.${t.bottle_discount_cents ? ` An approved bottle takes ${euros(t.bottle_discount_cents)} off your price.` : ''}</small>
      </div>
    </fieldset>
    <label class="field"><span>anything I should know</span><textarea name="note" maxlength="1000" placeholder="Optional">${r?.note ?? ''}</textarea></label>
    <p class="muted small">Allergies, diet and beer preferences come from <a href="${BASE}/profile">your profile</a>.</p>
    <div class="actions" style="display:flex;gap:12px;flex-wrap:wrap"><button class="btn primary" type="submit">${submit} <span class="arr">↗</span></button></div>
  </form>
  ${r && phase !== 'live' ? html`<form method="post" action="${BASE}/t/${t.slug}/withdraw" style="margin-top:24px"><button class="linkbtn" type="submit">Withdraw from this tasting</button></form>` : ''}`;
}

export async function register(c: Ctx) {
  const no = needUser(c);
  if (no) return no;
  const db = c.env.DB;
  const t = await getTastingBySlug(db, c.params[0]);
  if (!t) return notFound(c);
  const dates = await getDates(db, t.id);
  const conf = dates.find((d) => d.id === t.confirmed_date_id) ?? null;
  const status = effectiveStatus(t, conf);
  if (status === 'archived') return redirect(`/t/${t.slug}`, 'closed');
  const f = await c.req.formData();
  const existing = await getRegistration(db, t.id, c.user!.id);
  // Closed: people already registered can still update, nobody new gets in.
  if (t.reg_closed && (!existing || (status === 'live' && existing.status !== 'attending'))) return redirect(`/t/${t.slug}`, 'closed');

  // Dates: required while picking a date, optional while it's an idea (only Bas's dates then).
  const host = hostDates(dates);
  let chosen: number[] = [];
  let days: string[] = [];
  const earlyDates = status === 'concept' && host.length > 0;
  if (earlyDates) {
    const ok = new Set(host.map((d) => d.id));
    chosen = [...new Set(strs(f, 'dates').map(Number))].filter((id) => ok.has(id));
  }
  if (status === 'planning') {
    if (host.length) {
      const ok = new Set(host.map((d) => d.id));
      chosen = [...new Set(strs(f, 'dates').map(Number))].filter((id) => ok.has(id));
      if (!chosen.length) return errorBack(c, t, 'Tick at least one date.');
    } else {
      const min = addDays(todayLocal(), 1);
      const max = addDays(todayLocal(), 400);
      days = [...new Set(strs(f, 'days', 10))].filter((d) => isDay(d) && d >= min && d <= max).slice(0, 120);
      if (!days.length) return errorBack(c, t, 'Tick at least one day.');
    }
  }

  const bring = str(f, 'bring') === '1';
  const mode = str(f, 'bottle_mode');
  const bottleText = bring && mode === 'named' ? str(f, 'bottle_text', 200) || null : null;
  if (bring && mode === 'named' && !bottleText) return errorBack(c, t, 'Name the bottle you want to bring, or pick "not sure which yet".');
  const note = str(f, 'note', 1000) || null;
  let bottleStatus: string | null = null;
  if (bring) {
    const same = existing && existing.bring_bottle && (existing.bottle_text ?? null) === bottleText;
    bottleStatus = same ? existing!.bottle_status : 'pending';
  }

  // Live: joining takes a spot straight away, if there is one.
  let joining = false;
  if (status === 'live' && existing?.status !== 'attending') {
    const att = await db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE tasting_id = ? AND status = 'attending'").bind(t.id).first<{ n: number }>();
    if (spotsLeft(t, att?.n ?? 0) === 0) return redirect(`/t/${t.slug}`, 'soldout');
    joining = true;
  }
  const newStatus = joining ? 'attending' : (existing?.status ?? 'interested');

  let regId: number;
  if (existing) {
    regId = existing.id;
    await db
      .prepare('UPDATE registrations SET status = ?, bring_bottle = ?, bottle_text = ?, bottle_status = ?, note = ? WHERE id = ?')
      .bind(newStatus, bring ? 1 : 0, bottleText, bottleStatus, note, regId)
      .run();
  } else {
    const res = await db
      .prepare('INSERT INTO registrations (tasting_id, user_id, status, bring_bottle, bottle_text, bottle_status, note) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(t.id, c.user!.id, newStatus, bring ? 1 : 0, bottleText, bottleStatus, note)
      .first<{ id: number }>();
    regId = res!.id;
  }
  if (earlyDates) {
    await db.batch([
      ...(chosen.length ? [db.prepare("UPDATE registrations SET dates_at = COALESCE(dates_at, datetime('now')) WHERE id = ?").bind(regId)] : []),
      db.prepare('DELETE FROM availability WHERE registration_id = ?').bind(regId),
      ...chosen.map((d) => db.prepare('INSERT INTO availability (registration_id, date_id) VALUES (?, ?)').bind(regId, d)),
    ]);
  }
  if (status === 'planning') {
    await db.batch([
      // The first time someone picks dates is logged, so Bas can see who was first.
      db.prepare("UPDATE registrations SET dates_at = COALESCE(dates_at, datetime('now')) WHERE id = ?").bind(regId),
      db.prepare('DELETE FROM availability WHERE registration_id = ?').bind(regId),
      db.prepare('DELETE FROM free_days WHERE registration_id = ?').bind(regId),
      ...chosen.map((d) => db.prepare('INSERT INTO availability (registration_id, date_id) VALUES (?, ?)').bind(regId, d)),
      ...days.map((d) => db.prepare('INSERT INTO free_days (registration_id, day) VALUES (?, ?)').bind(regId, d)),
    ]);
  }

  const u = c.user!;
  if (joining && conf) {
    c.exec.waitUntil(
      sendMail(c.env, [
        confirmationMail(t, conf, { email: u.email, name: u.name, bring_bottle: bring ? 1 : 0, bottle_text: bottleText, bottle_status: bottleStatus as Registration['bottle_status'] }, c.url.origin, undefined, await getSetting(db, 'pay_link')),
      ]),
    );
  }
  if ((!existing || joining) && c.env.ADMIN_EMAIL && !isAdminEmail(c.env, u.email)) {
    const adminUrl = `${c.url.origin}${BASE}/admin/t/${t.id}`;
    const what = joining ? 'signed up for' : status === 'concept' ? 'is interested in' : 'registered for';
    const dateInfo = status === 'planning' ? ` ${chosen.length || days.length} ${(chosen.length || days.length) === 1 ? 'date' : 'dates'} ticked.` : '';
    c.exec.waitUntil(
      sendMail(c.env, [
        {
          to: c.env.ADMIN_EMAIL.split(',')[0].trim(),
          subject: `${u.name} ${what} ${t.title}`,
          html: emailShell(
            `<p><b>${esc(u.name)}</b> ${what} <b>${esc(t.title)}</b>.</p><p>${dateInfo}${bring ? ` Wants to bring a bottle: ${esc(bottleText || 'not sure yet')}.` : ''}</p>${button(adminUrl, 'Open in admin')}`,
          ),
          text: `${u.name} ${what} ${t.title}. ${adminUrl}`,
        },
      ]),
    );
  }
  const flash = joining ? 'joined' : existing ? 'updated' : status === 'concept' ? 'interested' : 'registered';
  return redirect(`/t/${t.slug}`, flash);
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
  if (r.status === 'attending' || t.status === 'live' || t.status === 'archived') return redirect(`/t/${t.slug}`, 'locked');
  await db.batch([
    db.prepare('DELETE FROM availability WHERE registration_id = ?').bind(r.id),
    db.prepare('DELETE FROM free_days WHERE registration_id = ?').bind(r.id),
    db.prepare('DELETE FROM registrations WHERE id = ?').bind(r.id),
  ]);
  return redirect(`/t/${t.slug}`, 'withdrawn');
}

export async function eventIcs(c: Ctx) {
  const no = needUser(c);
  if (no) return no;
  const db = c.env.DB;
  const t = await getTastingBySlug(db, c.params[0]);
  if (!t || !t.confirmed_date_id || !['live', 'archived'].includes(t.status)) return notFound(c);
  const r = await getRegistration(db, t.id, c.user!.id);
  if (r?.status !== 'attending' && !c.isAdmin) return notFound(c);
  const conf = (await getDates(db, t.id)).find((d) => d.id === t.confirmed_date_id)!;
  return new Response(tastingIcs(t, conf, c.url.origin, r ? { ...r, email: c.user!.email, name: c.user!.name } : null, await getSetting(db, 'pay_link')), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${t.slug}.ics"`, 'Cache-Control': 'no-store' },
  });
}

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
    <p class="lede">No password. ${googleOn(c) ? 'Continue with Google, or enter your email and I send you a link.' : 'Enter your email and I send you a link.'}</p>
    ${!sent && googleOn(c) ? html`<div style="margin-top:40px"><a class="btn google" href="${BASE}/auth/google${next ? `?next=${encodeURIComponent(next)}` : ''}">${GOOGLE_G} continue with Google</a></div><div class="or">or</div>` : ''}
    ${!sent ? html`<form class="form" method="post" action="${BASE}/login" style="margin-top:${googleOn(c) ? '0' : '40px'}">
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

  await db.prepare('INSERT INTO users (email) VALUES (?) ON CONFLICT(email) DO NOTHING').bind(row.email).run();
  return startSession(c, (await getUserByEmail(db, row.email))!, validNext(row.next));
}

/** Logs the user in and sends them on: to their profile first if it's not complete. */
async function startSession(c: Ctx, user: User, next: string | null, extraCookies: string[] = []) {
  const db = c.env.DB;
  const session = randomToken();
  await db.prepare('INSERT INTO sessions (hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(session), user.id, Date.now() + SESSION_DAYS * DAY).run();
  c.exec.waitUntil(db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()).run());
  const headers = new Headers();
  headers.append('Set-Cookie', `${SESSION_COOKIE}=${session}; Path=${BASE}; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
  for (const ck of extraCookies) headers.append('Set-Cookie', ck);
  const incomplete = !user.name || !user.phone || !user.consent_at;
  headers.set('Location', BASE + (incomplete ? `/profile${next ? `?next=${encodeURIComponent(next)}` : ''}` : stripBase(next ?? BASE)));
  return new Response(null, { status: 303, headers });
}

/* ---------- Google sign-in (on when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set) ---------- */

const OAUTH_COOKIE = 'bt_oauth';
const googleOn = (c: Ctx) => !!(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET);
const googleRedirect = (c: Ctx) => `${c.url.origin}${BASE}/auth/google/callback`;

export function googleStart(c: Ctx) {
  if (!googleOn(c)) return redirect('/login');
  const state = randomToken(18);
  const next = validNext(c.url.searchParams.get('next')) ?? '';
  const q = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirect(c),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://accounts.google.com/o/oauth2/v2/auth?${q}`,
      'Set-Cookie': `${OAUTH_COOKIE}=${state}.${encodeURIComponent(next)}; Path=${BASE}/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    },
  });
}

export async function googleCallback(c: Ctx) {
  if (!googleOn(c)) return redirect('/login');
  const clear = `${OAUTH_COOKIE}=; Path=${BASE}/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
  const m = (c.req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${OAUTH_COOKIE}=([^;]+)`));
  const [state, nextEnc] = (m?.[1] ?? '').split('.');
  const code = c.url.searchParams.get('code');
  if (!state || state !== c.url.searchParams.get('state') || !code) return redirect('/login', 'googlefail', { 'Set-Cookie': clear });

  // The token comes straight from Google over HTTPS with our secret, so its contents can be trusted as is.
  const tokenUrl = c.env.DEV === '1' && c.env.GOOGLE_TOKEN_URL ? c.env.GOOGLE_TOKEN_URL : 'https://oauth2.googleapis.com/token';
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: c.env.GOOGLE_CLIENT_ID!, client_secret: c.env.GOOGLE_CLIENT_SECRET!, redirect_uri: googleRedirect(c), grant_type: 'authorization_code' }),
  });
  if (!res.ok) {
    console.error('google token', res.status, await res.text());
    return redirect('/login', 'googlefail', { 'Set-Cookie': clear });
  }
  const { id_token } = (await res.json()) as { id_token?: string };
  let claims: { email?: string; email_verified?: boolean; name?: string; picture?: string; aud?: string; iss?: string; exp?: number } = {};
  try {
    const part = (id_token ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (ch) => ch.charCodeAt(0))));
  } catch {
    return redirect('/login', 'googlefail', { 'Set-Cookie': clear });
  }
  const okIss = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (!claims.email || !claims.email_verified || claims.aud !== c.env.GOOGLE_CLIENT_ID || !okIss || (claims.exp ?? 0) * 1000 < Date.now())
    return redirect('/login', 'googlefail', { 'Set-Cookie': clear });

  const db = c.env.DB;
  const email = claims.email.toLowerCase();
  const picture = safeUrl(claims.picture) || null;
  await db.prepare('INSERT INTO users (email) VALUES (?) ON CONFLICT(email) DO NOTHING').bind(email).run();
  // Fill in what's empty. Anything the guest set themselves stays.
  await db
    .prepare('UPDATE users SET name = COALESCE(name, ?), avatar_url = CASE WHEN avatar_id IS NULL THEN COALESCE(?, avatar_url) ELSE avatar_url END WHERE email = ?')
    .bind(claims.name?.slice(0, 100) || null, picture, email)
    .run();
  return startSession(c, (await getUserByEmail(db, email))!, validNext(decodeURIComponent(nextEnc ?? '')), [clear]);
}

const GOOGLE_G = raw('<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>');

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
    <form class="form" method="post" enctype="multipart/form-data" action="${BASE}/profile" style="margin-top:40px">
      <input type="hidden" name="next" value="${next}">
      <div class="who">
        <span id="av-wrap">${avatar(u, 72)}</span>
        <label class="field" style="flex:1"><span>profile picture</span><input type="file" name="avatar" id="av-input" accept="image/jpeg,image/png,image/webp"></label>
      </div>
      ${u.avatar_id || u.avatar_url ? html`<label class="check"><input type="checkbox" name="remove_avatar" value="1"> <span class="small">Remove my picture</span></label>` : ''}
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
    <script>
      // Crop to a square and shrink to 400 pixels before upload.
      document.getElementById('av-input').addEventListener('change', async (e) => {
        const input = e.target, file = input.files && input.files[0];
        if (!file) return;
        const bmp = await createImageBitmap(file);
        const side = Math.min(bmp.width, bmp.height), out = Math.min(400, side);
        const cv = document.createElement('canvas'); cv.width = cv.height = out;
        cv.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
        const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));
        const dt = new DataTransfer(); dt.items.add(new File([blob], 'avatar.jpg', { type: 'image/jpeg' })); input.files = dt.files;
        document.getElementById('av-wrap').innerHTML = '<img class="avatar" alt="" style="width:72px;height:72px" src="' + URL.createObjectURL(blob) + '">';
      });
    </script>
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
  const file = f.get('avatar');
  if (file instanceof File && file.size > 0) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 1_000_000) return profileForm(c, 'That picture is too large or not a JPEG, PNG or WebP.');
    const img = await c.env.DB.prepare('INSERT INTO images (mime, data) VALUES (?, ?) RETURNING id').bind(file.type, await file.arrayBuffer()).first<{ id: number }>();
    await c.env.DB.prepare('UPDATE users SET avatar_id = ? WHERE id = ?').bind(img!.id, c.user!.id).run();
  } else if (str(f, 'remove_avatar') === '1') {
    await c.env.DB.prepare('UPDATE users SET avatar_id = NULL, avatar_url = NULL WHERE id = ?').bind(c.user!.id).run();
  }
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

/* ---------- uploaded photos ---------- */

export async function image(c: Ctx) {
  const row = await c.env.DB.prepare('SELECT mime, data FROM images WHERE id = ?').bind(Number(c.params[0])).first<{ mime: string; data: ArrayBuffer | number[] }>();
  if (!row) return new Response('Not found', { status: 404 });
  const body = row.data instanceof ArrayBuffer ? row.data : new Uint8Array(row.data);
  // A new upload gets a new id, so a photo never changes under its URL.
  return new Response(body, { headers: { 'Content-Type': row.mime, 'Cache-Control': 'public, max-age=31536000, immutable' } });
}
