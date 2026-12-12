import { html, raw, safeUrl, paragraphs, Safe } from './html';
import type { User, Tasting, TastingDate, Bottle, Registration, TastingStatus } from './db';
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
  soldout: ['Sorry, this tasting just filled up.', 'warn'],
  planning: ['Planning started. Guests can now pick dates.'],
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
  reopened: ['Back to planning. Guests keep their registrations.'],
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
  <a class="name" href="/">bas brouwers</a>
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

export function statusTag(status: TastingStatus, soldOut = false) {
  if (status === 'live') return soldOut ? html`<span class="tag red">sold out</span>` : html`<span class="tag green">live</span>`;
  if (status === 'planning') return html`<span class="tag amber">planning</span>`;
  if (status === 'concept') return html`<span class="tag">concept</span>`;
  return html`<span class="tag">archived</span>`;
}

export function regTag(r: Registration | null, status: TastingStatus) {
  if (!r) return '';
  if (r.status === 'attending') return html`<span class="tag green">you're in</span>`;
  if (status === 'live' || status === 'archived') return html`<span class="tag">not on the list</span>`;
  return html`<span class="tag">registered</span>`;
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
    (b) => html`<li><div><div class="b-name">${b.name}</div><div class="b-meta">${[b.brewery, b.style, b.abv ? `${b.abv.replace(/%$/, '')}%` : ''].filter(Boolean).join(' · ')}</div></div>
    ${untappdLink(b)}</li>`,
  )}</ul>`;
}

/** Exact Untappd link when set, otherwise an Untappd search for the beer. */
function untappdLink(b: Bottle) {
  const exact = safeUrl(b.untappd_url);
  if (exact) return html`<a href="${exact}" target="_blank" rel="noopener">untappd ↗</a>`;
  if (/to be announced|more from|six more/i.test(b.name)) return '';
  const q = encodeURIComponent([b.brewery, b.name].filter(Boolean).join(' ').replace(/,.*$/, ''));
  return html`<a href="https://untappd.com/search?q=${q}" target="_blank" rel="noopener">find on untappd ↗</a>`;
}

export function priceLine(t: Tasting) {
  if (t.price_cents === null || t.price_cents === undefined) return '';
  const d = t.bottle_discount_cents && t.price_cents ? Math.min(t.bottle_discount_cents, t.price_cents) : 0;
  return d ? `${euros(t.price_cents)} per person, ${euros(t.price_cents - d)} if you bring an approved rare bottle` : `${euros(t.price_cents)} per person`;
}

/**
 * What this guest pays: the discount applies once their bottle is approved.
 * The payment link is the tasting's own, or else Bas's default link from admin.
 */
export function priceFor(t: Tasting, r: Pick<Registration, 'bring_bottle' | 'bottle_status'> | null, defaultPay?: string | null) {
  const p = t.price_cents ?? 0;
  const d = r?.bring_bottle && r.bottle_status === 'approved' && t.bottle_discount_cents ? Math.min(t.bottle_discount_cents, p) : 0;
  return { cents: p - d, discounted: d > 0, tikkie: (d > 0 && t.tikkie_url_discount) || t.tikkie_url || defaultPay || null };
}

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

export function breweryBlock(t: Tasting) {
  if (!t.brewery_name && !t.brewery_info) return '';
  return html`<details><summary>about ${t.brewery_name || 'the brewery'}</summary><div class="stack">
    ${t.brewery_location ? html`<p class="mono small muted">${t.brewery_location}</p>` : ''}
    <div class="prose">${paragraphs(t.brewery_info)}</div>
    <p class="small">
      ${safeUrl(t.brewery_url) ? html`<a href="${safeUrl(t.brewery_url)}" target="_blank" rel="noopener">website ↗</a>&nbsp;&nbsp;&nbsp;` : ''}
      ${safeUrl(t.brewery_untappd) ? html`<a href="${safeUrl(t.brewery_untappd)}" target="_blank" rel="noopener">untappd ↗</a>` : ''}
    </p>
  </div></details>`;
}

export function whenLine(t: Tasting, dates: TastingDate[]) {
  const conf = t.confirmed_date_id ? dates.find((d) => d.id === t.confirmed_date_id) : null;
  if (conf) return fmtDateTime(conf.starts_at);
  const host = dates.filter((d) => d.kind === 'host');
  if (t.status === 'planning' && host.length) return `${host.length} possible ${host.length === 1 ? 'date' : 'dates'}${t.date_hint ? `, ${t.date_hint}` : ''}`;
  if (t.status === 'planning') return t.date_hint ? `${t.date_hint}, pick the days that work` : 'pick the days that work';
  return t.date_hint || 'dates to follow';
}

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

export function chips(dates: TastingDate[], checked: Set<number>) {
  return html`<div class="chips">${dates.map((d) => {
    const c = fmtChip(d.starts_at);
    return html`<label class="chip"><input type="checkbox" name="dates" value="${d.id}" ${checked.has(d.id) ? raw('checked') : ''}><span><b>${c.day}</b><i>${c.time}</i></span></label>`;
  })}</div>`;
}

export { euros, fmtDateTime };
