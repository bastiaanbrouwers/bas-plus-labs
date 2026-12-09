import { html, raw, safeUrl, paragraphs, Safe } from './html';
import type { User, Tasting, TastingDate, Bottle, Registration } from './db';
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
  updated: ['Your registration is updated.'],
  withdrawn: ['You are off the list for this one.'],
  deleted: ['Your profile and registrations are deleted.'],
  expired: ['That link has expired or was already used. Ask for a new one.', 'warn'],
  locked: ['This tasting is confirmed, so you can no longer cancel. Reply to the confirmation email if something comes up.', 'warn'],
  closed: ['Registration for this tasting is closed.', 'warn'],
  confirmed: ['Date confirmed. Confirmation emails are out.'],
  emailed: ['Email sent.'],
  reopened: ['Tasting reopened for registration.'],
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
    ${c.user ? html`<a href="${BASE}/profile" class="${on('/profile')}">profile</a>` : html`<a href="${BASE}/login" class="green">log in</a>`}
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

export function statusTag(t: Tasting, past: boolean) {
  if (t.status === 'confirmed' && !past) return html`<span class="tag green">confirmed</span>`;
  if (t.status === 'open') return html`<span class="tag">picking a date</span>`;
  if (t.status === 'draft') return html`<span class="tag amber">draft</span>`;
  if (t.status === 'cancelled') return html`<span class="tag red">cancelled</span>`;
  return html`<span class="tag">done</span>`;
}

export function regTag(r: Registration | null, t: Tasting) {
  if (!r) return '';
  if (r.status === 'attending') return html`<span class="tag green">you're in</span>`;
  if (r.status === 'not_selected') return html`<span class="tag">not on the list</span>`;
  return t.status === 'open' ? html`<span class="tag">registered</span>` : '';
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

/** What this guest pays: the discount applies once their bottle is approved. */
export function priceFor(t: Tasting, r: Registration | null) {
  const p = t.price_cents ?? 0;
  const d = r?.bring_bottle && r.bottle_status === 'approved' && t.bottle_discount_cents ? Math.min(t.bottle_discount_cents, p) : 0;
  return { cents: p - d, discounted: d > 0, tikkie: d > 0 && t.tikkie_url_discount ? t.tikkie_url_discount : t.tikkie_url };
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
  if (!dates.length) return t.date_hint || 'dates to follow';
  return `${dates.length} possible ${dates.length === 1 ? 'date' : 'dates'}`;
}

export function chips(dates: TastingDate[], checked: Set<number>) {
  return html`<div class="chips">${dates.map((d) => {
    const c = fmtChip(d.starts_at);
    return html`<label class="chip"><input type="checkbox" name="dates" value="${d.id}" ${checked.has(d.id) ? raw('checked') : ''}><span><b>${c.day}</b><i>${c.time}</i></span></label>`;
  })}</div>`;
}

export { euros, fmtDateTime };
