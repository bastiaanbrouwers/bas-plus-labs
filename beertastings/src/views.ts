import { html, raw, safeUrl, paragraphs, Safe } from './html';
import type { User, Tasting, TastingDate, Bottle, Registration, TastingStatus } from './db';
import { STAGE, type RegState } from './state';
import { BASE, fmtDateTime, fmtChip, euros } from './util';

export interface PageCtx {
  user: User | null;
  isAdmin: boolean;
  path: string;
}

const FLASH: Record<string, [string, string?]> = {
  sent: ['Check your inbox. The link works once, for 20 minutes.'],
  loggedout: ['You are logged out.'],
  saved: ['Saved.'],
  registered: ['You are on the list. I pick a date once everyone has replied and let you know.'],
  interested: ['Noted. I email you as soon as you can pick dates.'],
  joined: ["You're in. The confirmation with the payment link and calendar file is in your inbox."],
  soldout: ['Sorry, the last seat just went.', 'warn'],
  planning: ['Guests can now pick dates.'],
  updated: ['Your registration is updated.'],
  withdrawn: ['You are off the list for this one.'],
  deleted: ['Your profile and registrations are deleted.'],
  expired: ['That link has expired or was already used. Ask for a new one.', 'warn'],
  googlefail: ['Signing in with Google didn\'t work. Try again, or use your email.', 'warn'],
  locked: ['This tasting is confirmed, so you can no longer cancel. Reply to the confirmation email if something comes up.', 'warn'],
  closed: ['Registration for this tasting is closed.', 'warn'],
  status: ['Status changed.'],
  confirmed: ['Date confirmed. Confirmation emails are out.'],
  emailed: ['Email sent.'],
  reopened: ['Back to picking a date. Guests keep their registrations.'],
  regclosed: ['Registration closed. Guests already registered keep their place.'],
  regopened: ['Registration open again.'],
  mailfail: ['Saved, but the email did not go out. Check the email setup.', 'err'],
  feedreset: ['New calendar link made. Update the subscription in Google Calendar.'],
};

export function layout(c: PageCtx, title: string, body: Safe, flash?: string | null) {
  const f = flash ? FLASH[flash] : null;
  const on = (p: string) => (c.path === p || (p !== '/' && c.path.startsWith(p)) ? 'on' : '');
  return html`<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} · beer tastings · bas brouwers</title>
<link rel="icon" href="${BASE}/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${BASE}/style.css">
</head>
<body>
<header class="top"><div class="wrap">
  <a class="name" href="${BASE}">bas brouwers</a>
  <nav aria-label="Beer tastings">
    <a href="${BASE}" class="${c.path === '/' ? 'on' : ''}">tastings</a>
    ${c.user ? html`<a href="${BASE}/profile" class="navme ${on('/profile')}">${avatar(c.user, 24)}<span>profile</span></a>` : html`<a href="${BASE}/login" class="green">log in</a>`}
    ${c.isAdmin ? html`<a href="${BASE}/admin" class="${on('/admin')}">admin</a>` : ''}
  </nav>
</div></header>
<main><div class="wrap">
${f ? html`<div class="notice ${f[1] ?? ''}" role="status">${f[0]}</div>` : ''}
${body}
</div></main>
</body>
</html>`;
}

export function stageTag(status: TastingStatus) {
  return html`<span class="tag stage-${status}">${STAGE[status]}</span>`;
}

export function regStateTag(rs: RegState | null) {
  if (!rs) return '';
  return html`<span class="tag reg-${rs}">${rs === 'open' ? raw('<i class="pulse"></i>') : ''}${rs}</span>`;
}

/** Stage and registration side by side, like "planned" "open". */
export const stateTags = (status: TastingStatus, rs: RegState | null) => html`${stageTag(status)}${regStateTag(rs)}`;

export function regTag(r: Registration | null, status: TastingStatus) {
  if (!r) return '';
  if (r.status === 'attending') return html`<span class="tag you-in">you're in</span>`;
  if (status === 'live' || status === 'archived') return html`<span class="tag">not on the list</span>`;
  return html`<span class="tag you-reg">registered</span>`;
}

export function bottleTag(r: Registration) {
  if (!r.bring_bottle) return '';
  if (r.bottle_status === 'approved') return html`<span class="tag green">bottle approved</span>`;
  if (r.bottle_status === 'denied') return html`<span class="tag red">bottle declined</span>`;
  return html`<span class="tag amber">bottle pending</span>`;
}

export function bottleList(bottles: Bottle[]) {
  if (!bottles.length) return html`<p class="muted">The bottle list follows.</p>`;
  return html`<ul class="bottles">${bottles.map(
    (b, i) => html`<li style="--i:${i}"><div><div class="b-name">${bottleName(b)}</div><div class="b-meta">${[b.brewery, b.style, b.abv ? `${b.abv.replace(/%$/, '')}%` : ''].filter(Boolean).join(' · ')}</div></div></li>`,
  )}</ul>`;
}

/** The beer name, linked to its Untappd page when there is one. A small label shows on hover. */
function bottleName(b: Bottle) {
  const url = safeUrl(b.untappd_url);
  if (!url) return b.name;
  return html`<a class="b-link" href="${url}" target="_blank" rel="noopener" title="${b.name} on Untappd">${b.name}<span class="b-ut" aria-hidden="true"><i>untappd</i>↗</span></a>`;
}

/** True when the price is a range: an estimate until Bas sets one amount. */
export const isEstimate = (t: Pick<Tasting, 'price_cents' | 'price_to_cents'>) =>
  t.price_cents != null && t.price_to_cents != null && t.price_to_cents > t.price_cents;

/** "€30 to €40" or "€85". Null when there is no price yet. */
export function priceText(t: Pick<Tasting, 'price_cents' | 'price_to_cents'>): string | null {
  if (t.price_cents == null) return null;
  return isEstimate(t) ? `${euros(t.price_cents)} to ${euros(t.price_to_cents)}` : euros(t.price_cents);
}

/** One line for admin and emails. */
export function priceLine(t: Tasting) {
  const p = priceText(t);
  if (!p) return '';
  const d = !isEstimate(t) && t.bottle_discount_cents && t.price_cents ? Math.min(t.bottle_discount_cents, t.price_cents) : 0;
  if (isEstimate(t)) return `${p} per person, estimate`;
  return d ? `${p} per person, ${euros(t.price_cents! - d)} if you bring an approved rare bottle` : `${p} per person`;
}

/**
 * What this guest pays: the discount applies once their bottle is approved.
 * The payment link is the tasting's own, or else Bas's default link from admin.
 * While the price is an estimate there is nothing to pay yet: cents is 0.
 */
export function priceFor(t: Tasting, r: Pick<Registration, 'bring_bottle' | 'bottle_status'> | null, defaultPay?: string | null) {
  const estimate = isEstimate(t);
  const p = estimate ? 0 : (t.price_cents ?? 0);
  const d = r?.bring_bottle && r.bottle_status === 'approved' && t.bottle_discount_cents ? Math.min(t.bottle_discount_cents, p) : 0;
  return { cents: p - d, discounted: d > 0, estimate, tikkie: (d > 0 && t.tikkie_url_discount) || t.tikkie_url || defaultPay || null };
}

/* ---------- what's included ---------- */

export const INCLUDES = ['drinks', 'snacks', 'dinner'] as const;
export type Include = (typeof INCLUDES)[number];

const ICON: Record<Include, string> = {
  drinks: '<path d="M7.5 3h9c0 5.5-1.6 8.6-4.5 9.4C9.1 11.6 7.5 8.5 7.5 3z"/><path d="M12 12.4V20M8.5 20.5h7"/>',
  snacks: '<path d="M3 17.5v-4L16 6.5l5 4.5v6.5z"/><circle cx="9" cy="14.5" r="1.1"/><circle cx="15" cy="13" r="1.4"/>',
  dinner: '<path d="M6.5 3v5.5a2 2 0 0 0 4 0V3M8.5 3v18"/><path d="M17.5 21V3c-2.2 1.6-3 4.6-3 8.5h3"/>',
};

export const icon = (k: Include) =>
  raw(`<svg class="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`);

export function includesOf(t: Pick<Tasting, 'includes'>): Include[] {
  const set = new Set((t.includes ?? '').split(',').map((x) => x.trim()));
  return INCLUDES.filter((k) => set.has(k));
}

export function includesList(t: Pick<Tasting, 'includes'>) {
  const inc = includesOf(t);
  if (!inc.length) return '';
  return html`<span class="inc">${inc.map((k) => html`<span class="inc-i" title="${k}">${icon(k)}<span class="w">${k}</span></span>`)}</span>`;
}

/* ---------- key facts ---------- */

/**
 * When, price, what's included and seats, each with its own label so they stand apart
 * from the body copy. Used on the overview cards and on the tasting page.
 */
export function facts(t: Tasting, dates: TastingDate[], status: TastingStatus, left: number, opts: { seats?: boolean; where?: boolean } = {}) {
  const p = priceText(t);
  const inc = includesOf(t);
  return html`<dl class="facts">
    <div class="f"><dt>when</dt><dd>${whenLine(t, dates)}</dd></div>
    <div class="f f-price"><dt>per person</dt><dd>${p ? html`<b>${p}</b>${isEstimate(t) ? html`<small>estimate</small>` : ''}` : html`<span class="soft">to follow</span>`}</dd></div>
    ${inc.length ? html`<div class="f"><dt>included</dt><dd>${includesList(t)}</dd></div>` : ''}
    ${opts.where ? html`<div class="f"><dt>where</dt><dd>${placeOf(t)}</dd></div>` : ''}
    ${opts.seats && t.capacity ? html`<div class="f"><dt>seats</dt><dd>${status === 'live' ? `${left} of ${t.capacity} left` : `max ${t.capacity}`}</dd></div>` : ''}
  </dl>`;
}

export const DEFAULT_PLACE = "Bas' House, Utrecht";
export const DEFAULT_SEATS = 10;
export const placeOf = (t: Pick<Tasting, 'place'>) => t.place || DEFAULT_PLACE;

export const PLACEHOLDER = `${BASE}/images/placeholder.jpg`;

export function avatarSrc(u: Pick<User, 'avatar_id' | 'avatar_url'>): string | null {
  if (u.avatar_id) return `${BASE}/img/${u.avatar_id}`;
  return safeUrl(u.avatar_url) || null;
}

/** Round profile picture, or initials when there is none. */
export function avatar(u: Pick<User, 'avatar_id' | 'avatar_url' | 'name' | 'email'>, size = 32) {
  const src = avatarSrc(u);
  const initials = (u.name || u.email || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return src
    ? html`<img class="avatar" src="${src}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px" referrerpolicy="no-referrer">`
    : html`<span class="avatar" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px">${initials}</span>`;
}

/** Uploaded photo, else the static one, else the placeholder. Site-relative. */
export function imageUrl(t: Pick<Tasting, 'image_id' | 'image_path'>) {
  if (t.image_id) return `${BASE}/img/${t.image_id}`;
  if (t.image_path && t.image_path.startsWith(`${BASE}/`)) return t.image_path;
  return PLACEHOLDER;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "February to March 2027", "December 2026 to January 2027" or "March 2027". */
export function fmtMonths(from: string | null, to: string | null): string | null {
  if (!from) return null;
  const [fy, fm] = from.split('-').map(Number);
  const name = (m: number) => MONTHS[m - 1];
  if (!to || to <= from) return `${name(fm)} ${fy}`;
  const [ty, tm] = to.split('-').map(Number);
  return fy === ty ? `${name(fm)} to ${name(tm)} ${fy}` : `${name(fm)} ${fy} to ${name(tm)} ${ty}`;
}

export function whenLine(t: Tasting, dates: TastingDate[]) {
  const conf = t.confirmed_date_id ? dates.find((d) => d.id === t.confirmed_date_id) : null;
  if (conf) return fmtDateTime(conf.starts_at);
  const rough = fmtMonths(t.month_from, t.month_to) || t.date_hint;
  const host = dates.filter((d) => d.kind === 'host');
  if (t.status === 'planning' && host.length) {
    // The span of Bas's actual dates, not the rough months, since the dates can run wider.
    const span = fmtMonths(host[0].starts_at.slice(0, 7), host[host.length - 1].starts_at.slice(0, 7));
    return `${host.length} possible ${host.length === 1 ? 'date' : 'dates'}, ${span}`;
  }
  if (t.status === 'planning') return rough ? `${rough}, pick your days` : 'pick your days';
  return rough || 'dates to follow';
}

const ARROW = raw('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>');

/**
 * Two tiles that open overlays: one about the brewery, one with the bottles.
 * Slide up from the bottom on phones, in from the right on wider screens.
 */
export function infoTiles(t: Tasting, bottles: Bottle[]) {
  const hasBrewery = !!(t.brewery_name || t.brewery_info);
  const linked = bottles.filter((b) => safeUrl(b.untappd_url)).length;
  const tbc = bottles.filter((b) => /to be announced|more from|six more/i.test(b.name)).length;
  const n = bottles.length - tbc;
  return html`<div class="tiles${hasBrewery ? '' : ' one'}">
    ${hasBrewery ? html`<button type="button" class="tile tile-dark" data-sheet="sheet-about">
      <span class="tile-label">.about</span>
      <span class="tile-title">${t.brewery_name || 'the brewery'}</span>
      <span class="tile-sub">${t.brewery_location || 'the story behind the bottles'}</span>
      <span class="tile-arr">${ARROW}</span>
    </button>` : ''}
    <button type="button" class="tile tile-green" data-sheet="sheet-bottles">
      <span class="tile-label">.the bottles</span>
      <span class="tile-title">${bottles.length ? `${n} ${n === 1 ? 'bottle' : 'bottles'}${tbc ? ' and more' : ''}` : 'list to follow'}</span>
      <span class="tile-sub">${linked ? `${linked} with an Untappd link` : 'what we open on the night'}</span>
      <span class="tile-arr">${ARROW}</span>
    </button>
  </div>
  ${hasBrewery ? sheet('sheet-about', '.about', html`
    <h2 class="h2">${t.brewery_name || 'the brewery'}</h2>
    ${t.brewery_location ? html`<p class="sheet-where">${t.brewery_location}</p>` : ''}
    <div class="prose">${paragraphs(t.brewery_info)}</div>
    <div class="sheet-links">
      ${safeUrl(t.brewery_url) ? html`<a class="btn" href="${safeUrl(t.brewery_url)}" target="_blank" rel="noopener">website <span class="arr">↗</span></a>` : ''}
      ${safeUrl(t.brewery_untappd) ? html`<a class="btn quiet" href="${safeUrl(t.brewery_untappd)}" target="_blank" rel="noopener">untappd <span class="arr">↗</span></a>` : ''}
    </div>`) : ''}
  ${sheet('sheet-bottles', '.the bottles', html`<h2 class="h2">${t.brewery_name ? `${n} from ${t.brewery_name}` : `${n} named${tbc ? ', more on the night' : ''}`}</h2>${bottleList(bottles)}`)}
  ${SHEET_SCRIPT}`;
}

function sheet(id: string, label: string, body: Safe) {
  return html`<dialog class="sheet" id="${id}" aria-labelledby="${id}-l">
    <div class="sheet-in">
      <div class="sheet-head"><span class="sheet-label" id="${id}-l">${label}</span><button type="button" class="sheet-x" data-close aria-label="close">×</button></div>
      <div class="sheet-body">${body}</div>
    </div>
  </dialog>`;
}

const SHEET_SCRIPT = raw(`<script>
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const open = (d) => { d.showModal(); requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add('in'))); };
  const shut = (d) => { d.classList.remove('in'); setTimeout(() => d.close(), still ? 0 : 320); };
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-sheet]');
    if (o) return open(document.getElementById(o.dataset.sheet));
    const x = e.target.closest('[data-close]');
    if (x) return shut(x.closest('dialog'));
    if (e.target.matches && e.target.matches('dialog.sheet')) shut(e.target);
  });
  document.querySelectorAll('dialog.sheet').forEach((d) => d.addEventListener('cancel', (e) => { e.preventDefault(); shut(d); }));
})();
</script>`);

/**
 * Month calendar of day checkboxes. Guests tick the days they can make.
 * In admin it drives the list of host dates (see the script in the edit form).
 * Without JavaScript every month shows. With it, one month at a time.
 */
export function calendar(name: string, selected: Set<string>, from: string, months = 6) {
  const first = new Date(from.slice(0, 7) + '-01T00:00:00Z');
  const blocks = [];
  for (let m = 0; m < months; m++) {
    const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + m, 1));
    const label = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d).toLowerCase();
    const lead = (d.getUTCDay() + 6) % 7; // Monday first
    const days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(html`<span></span>`);
    for (let day = 1; day <= days; day++) {
      const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const wk = [0, 6].includes(new Date(iso + 'T00:00:00Z').getUTCDay());
      cells.push(
        iso < from
          ? html`<span class="cal-day off">${day}</span>`
          : html`<label class="cal-day${wk ? ' wk' : ''}"><input type="checkbox" name="${name}" value="${iso}" ${selected.has(iso) ? raw('checked') : ''}><span>${day}</span></label>`,
      );
    }
    blocks.push(html`<div class="cal-month" data-m="${m}"><div class="cal-head"><button type="button" class="cal-prev" aria-label="previous month">←</button><b>${label}</b><button type="button" class="cal-next" aria-label="next month">→</button></div>
      <div class="cal-grid"><i>mo</i><i>tu</i><i>we</i><i>th</i><i>fr</i><i>sa</i><i>su</i>${cells}</div></div>`);
  }
  return html`<div class="cal" data-cal>${blocks}</div>
  <script>
  (() => {
    const cal = document.currentScript.previousElementSibling;
    const ms = [...cal.querySelectorAll('.cal-month')];
    let i = Math.max(0, ms.findIndex((m) => m.querySelector('input:checked')));
    const show = () => ms.forEach((m, k) => { m.hidden = k !== i; m.querySelector('.cal-prev').disabled = k === 0; m.querySelector('.cal-next').disabled = k === ms.length - 1; });
    cal.addEventListener('click', (e) => {
      if (e.target.closest('.cal-prev')) { i = Math.max(0, i - 1); show(); }
      if (e.target.closest('.cal-next')) { i = Math.min(ms.length - 1, i + 1); show(); }
    });
    cal.classList.add('js'); show();
  })();
  </script>`;
}

/**
 * Bas's dates as month grids. Only his dates can be ticked, each shows its start time.
 * Every month is visible at once, with shortcuts for all weekends, all evenings or none.
 */
export function dateCalendar(dates: TastingDate[], checked: Set<number>) {
  if (!dates.length) return '';
  const byDay = new Map<string, TastingDate>();
  for (const d of dates) if (!byDay.has(d.starts_at.slice(0, 10))) byDay.set(d.starts_at.slice(0, 10), d);
  const first = dates[0].starts_at.slice(0, 7);
  const last = dates[dates.length - 1].starts_at.slice(0, 7);
  const months: Safe[] = [];
  let [y, m] = first.split('-').map(Number);
  for (let guard = 0; guard < 24; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > last) break;
    const start = new Date(Date.UTC(y, m - 1, 1));
    const label = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(start).toLowerCase();
    const lead = (start.getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: Safe[] = [];
    for (let i = 0; i < lead; i++) cells.push(html`<span></span>`);
    for (let day = 1; day <= days; day++) {
      const iso = `${key}-${String(day).padStart(2, '0')}`;
      const d = byDay.get(iso);
      if (!d) { cells.push(html`<span class="dc-day off">${day}</span>`); continue; }
      const time = d.starts_at.slice(11, 16);
      const kind = Number(time.slice(0, 2)) >= 17 ? 'eve' : 'day';
      cells.push(html`<label class="dc-day ${kind}"><input type="checkbox" name="dates" value="${d.id}" ${checked.has(d.id) ? raw('checked') : ''}><span><b>${day}</b><i>${time}</i></span></label>`);
    }
    months.push(html`<div class="dc-month"><b class="dc-label">${label}</b><div class="cal-grid"><i>mo</i><i>tu</i><i>we</i><i>th</i><i>fr</i><i>sa</i><i>su</i>${cells}</div></div>`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return html`<div class="dc" data-dc>
    <div class="dc-bar"><span class="dc-count" aria-live="polite"></span>
      <span class="dc-quick"><button type="button" class="btn small quiet" data-pick="day">all afternoons</button><button type="button" class="btn small quiet" data-pick="eve">all evenings</button><button type="button" class="btn small quiet" data-pick="none">clear</button></span></div>
    <div class="dc-months">${months}</div>
  </div>
  <script>
  (() => {
    const dc = document.currentScript.previousElementSibling;
    const boxes = [...dc.querySelectorAll('input[name=dates]')];
    const count = dc.querySelector('.dc-count');
    const upd = () => { const n = boxes.filter((b) => b.checked).length; count.textContent = n ? n + ' of ' + boxes.length + ' picked' : boxes.length + ' dates to choose from'; };
    dc.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]'); if (!b) return;
      const k = b.dataset.pick;
      boxes.forEach((x) => { if (k === 'none') x.checked = false; else if (x.closest('.dc-day').classList.contains(k)) x.checked = true; });
      upd();
    });
    dc.addEventListener('change', upd); upd();
  })();
  </script>`;
}

export function chips(dates: TastingDate[], checked: Set<number>) {
  return html`<div class="chips">${dates.map((d) => {
    const c = fmtChip(d.starts_at);
    return html`<label class="chip"><input type="checkbox" name="dates" value="${d.id}" ${checked.has(d.id) ? raw('checked') : ''}><span><b>${c.day}</b><i>${c.time}</i></span></label>`;
  })}</div>`;
}

export { euros, fmtDateTime };
