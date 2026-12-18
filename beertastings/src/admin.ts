import type { Ctx } from './app';
import { page, redirect, notFound } from './app';
import { html, raw, paragraphs, esc } from './html';
import {
  getTasting,
  getDates,
  getBottles,
  deleteTasting,
  feedToken,
  setSetting,
  getSetting,
  getUserByEmail,
  type Tasting,
  type TastingDate,
  type TastingStatus,
  type Registration,
  type User,
} from './db';
import { BASE, randomToken, str, strs, isEmail, slugify, parseEuros, intOrNull, httpsOrEmpty, isLocalDateTime, fmtDateTime, fmtChip, fmtStamp, euros } from './util';
import { stateTags, bottleTag, calendar, imageUrl, PLACEHOLDER, avatar, fmtMonths, priceText, isEstimate, INCLUDES, includesOf, icon, placeOf, DEFAULT_PLACE, DEFAULT_SEATS } from './views';
import { effectiveStatus, hostDates, spotsLeft, regState, defaultTime, isDay, isMonth, todayLocal, addDays, STAGE, WEEKDAY_TIME, WEEKEND_TIME } from './state';
import { sendMail, emailShell, button, type Mail } from './email';
import { confirmationMail } from './confirm';
import { buildIcs } from './ics';

type RegRow = Registration & Pick<User, 'name' | 'email' | 'phone' | 'allergies' | 'dietary' | 'beer_prefs' | 'untappd' | 'avatar_id' | 'avatar_url'>;

const REG_SELECT = 'SELECT r.*, u.name, u.email, u.phone, u.allergies, u.dietary, u.beer_prefs, u.untappd, u.avatar_id, u.avatar_url FROM registrations r JOIN users u ON u.id = r.user_id';

async function regsFor(db: D1Database, tastingId: number) {
  const [regs, av, fd] = await Promise.all([
    db.prepare(`${REG_SELECT} WHERE r.tasting_id = ? ORDER BY r.created_at`).bind(tastingId).all<RegRow>(),
    db.prepare('SELECT a.registration_id, a.date_id FROM availability a JOIN registrations r ON r.id = a.registration_id WHERE r.tasting_id = ?').bind(tastingId).all<{ registration_id: number; date_id: number }>(),
    db.prepare('SELECT f.registration_id, f.day FROM free_days f JOIN registrations r ON r.id = f.registration_id WHERE r.tasting_id = ?').bind(tastingId).all<{ registration_id: number; day: string }>(),
  ]);
  const has = (regId: number, dateId: number) => av.results.some((a) => a.registration_id === regId && a.date_id === dateId);
  const hasDay = (regId: number, day: string) => fd.results.some((a) => a.registration_id === regId && a.day === day);
  return { regs: regs.results, has, hasDay, freeDays: fd.results };
}

const regWithUser = (db: D1Database, id: number) => db.prepare(`${REG_SELECT} WHERE r.id = ?`).bind(id).first<RegRow>();
const intParam = (c: Ctx) => parseInt(c.params[0], 10);
const confOf = (t: Tasting, dates: TastingDate[]) => dates.find((d) => d.id === t.confirmed_date_id) ?? null;
const payLink = (db: D1Database) => getSetting(db, 'pay_link');
const photo = (c: Ctx, t: Tasting) => c.url.origin + imageUrl(t);

/* ---------- index ---------- */

export async function index(c: Ctx) {
  const db = c.env.DB;
  const rows = (
    await db
      .prepare(
        `SELECT t.*, (SELECT COUNT(*) FROM registrations r WHERE r.tasting_id = t.id) AS n,
         (SELECT COUNT(*) FROM registrations r WHERE r.tasting_id = t.id AND r.status = 'attending') AS att,
         (SELECT COUNT(*) FROM registrations r WHERE r.tasting_id = t.id AND r.bring_bottle = 1 AND r.bottle_status = 'pending') AS pending,
         d.starts_at AS conf
         FROM tastings t LEFT JOIN tasting_dates d ON d.id = t.confirmed_date_id ORDER BY t.id DESC`,
      )
      .all<Tasting & { n: number; att: number; pending: number; conf: string | null }>()
  ).results;
  const withState = rows.map((t) => ({ ...t, state: effectiveStatus(t, t.conf ? ({ starts_at: t.conf } as TastingDate) : null) }));
  const feed = `${c.url.origin}${BASE}/calendar/${await feedToken(db)}.ics`;
  const pay = await payLink(db);
  const guests = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE name IS NOT NULL').first<{ n: number }>();

  const group = (state: TastingStatus, intro: string) => {
    const list = withState.filter((t) => t.state === state);
    if (state === 'live') list.sort((a, b) => (a.conf ?? '').localeCompare(b.conf ?? ''));
    return html`<p class="label">.${STAGE[state]}</p>
    <p class="muted small" style="margin:-8px 0 16px">${intro}</p>
    ${list.length
      ? html`<div class="scroll"><table>
        <thead><tr><th>tasting</th><th>when</th><th class="c">registered</th><th class="c">on the list</th><th class="c">bottles to check</th></tr></thead>
        <tbody>${list.map(
          (t) => html`<tr><td><a href="${BASE}/admin/t/${t.id}">${t.title}</a></td>
          <td class="muted">${t.conf ? fmtDateTime(t.conf) : fmtMonths(t.month_from, t.month_to) || t.date_hint || '·'}${t.reg_closed && t.state !== 'archived' ? html` <span class="tag reg-closed">closed</span>` : ''}</td><td class="c">${t.n}</td>
          <td class="c">${t.state === 'live' || t.state === 'archived' ? `${t.att}${t.capacity ? ` / ${t.capacity}` : ''}` : '·'}</td>
          <td class="c ${t.pending ? 'yes' : 'muted'}">${t.pending || '·'}</td></tr>`,
        )}</tbody></table></div>`
      : html`<p class="muted small">None.</p>`}`;
  };

  return page(
    c,
    'admin',
    html`
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap">
      <h1 class="h1">admin</h1>
      <a class="btn primary" href="${BASE}/admin/new">new tasting <span class="arr">+</span></a>
    </div>
    ${!c.env.RESEND_API_KEY ? html`<div class="notice warn" style="margin-top:32px">Email is off. Add the RESEND_API_KEY secret in Cloudflare to send login links and confirmations.</div>` : ''}
    ${group('live', 'The date is set. Registration stays open until every seat is taken, unless you close it.')}
    ${group('planning', 'Guests register and pick dates.')}
    ${group('concept', 'Guests register interest. No dates yet.')}
    ${group('archived', 'Past, or archived by you. Only you can see these.')}
    <p class="muted small" style="margin-top:24px">${guests?.n ?? 0} guests with a profile.</p>

    <p class="label">.payment</p>
    <form class="form box" method="post" action="${BASE}/admin/settings" style="max-width:none">
      <label class="field"><span>your payment link</span><input type="text" inputmode="url" name="pay_link" maxlength="300" value="${pay ?? ''}" placeholder="https://bunq.me/…"><small>Goes in every confirmation email with the amount to pay, unless a tasting has its own link. Guests fill in the amount themselves.</small></label>
      <div><button class="btn small primary" type="submit">save</button></div>
    </form>

    <p class="label">.your calendar</p>
    <div class="box">
      <p>Subscribe to this link in Google Calendar to see every planned tasting, with the guest list.</p>
      <p style="margin-top:12px"><code>${feed}</code></p>
      <p class="muted small" style="margin-top:12px">Google Calendar: other calendars, plus, from URL. Google refreshes subscribed calendars on its own schedule, so changes can take a few hours to show. Keep the link private.</p>
      <form method="post" action="${BASE}/admin/feed/reset" style="margin-top:16px" onsubmit="return confirm('The old link stops working. Continue?')"><button class="btn quiet small" type="submit">make a new link</button></form>
    </div>`,
  );
}

/* ---------- create / edit ---------- */

export async function editForm(c: Ctx, error?: string) {
  const db = c.env.DB;
  const id = c.params[0] ? intParam(c) : null;
  const t = id ? await getTasting(db, id) : null;
  if (id && !t) return notFound(c);
  const dates = t ? (await getDates(db, t.id)).filter((d) => d.kind === 'host') : [];
  const bottles = t ? await getBottles(db, t.id) : [];
  const v = (k: keyof Tasting) => (t ? (t[k] ?? '') : '');

  const dateRow = (d?: TastingDate) =>
    html`<div class="rowline date"><input type="hidden" name="date_id" value="${d?.id ?? ''}"><input type="datetime-local" name="date_at" value="${d?.starts_at ?? ''}" step="900"><button type="button" class="btn quiet small" data-remove>remove</button></div>`;
  const bottleRow = (b?: (typeof bottles)[number]) =>
    html`<div class="rowline"><input type="text" name="b_name" placeholder="Beer" value="${b?.name ?? ''}" maxlength="150"><input type="text" name="b_brewery" placeholder="Brewery" value="${b?.brewery ?? ''}" maxlength="150"><input type="text" name="b_style" placeholder="Style" value="${b?.style ?? ''}" maxlength="80"><input type="text" name="b_abv" placeholder="ABV" value="${b?.abv ?? ''}" maxlength="10"><span class="urlcell"><input type="text" inputmode="url" name="b_url" placeholder="https://untappd.com/b/…" value="${b?.untappd_url ?? ''}" maxlength="300"><button type="button" class="btn quiet small" data-find title="Search this beer on Untappd, then paste its link here">find ↗</button></span><button type="button" class="btn quiet small" data-remove>remove</button></div>`;

  const statuses: TastingStatus[] = t?.status === 'live' ? ['live'] : ['concept', 'planning', 'archived'];
  const picked = new Set(dates.map((d) => d.starts_at.slice(0, 10)));

  return page(
    c,
    t ? `edit ${t.title}` : 'new tasting',
    html`
    <p class="mono small muted"><a href="${BASE}/admin${t ? `/t/${t.id}` : ''}" style="text-decoration:none">← back</a></p>
    <h1 class="h2" style="margin-top:24px">${t ? 'edit tasting' : 'new tasting'}</h1>
    ${error ? html`<div class="notice err" style="margin-top:24px">${error}</div>` : ''}
    <form class="form" method="post" enctype="multipart/form-data" action="${BASE}/admin/${t ? `t/${t.id}/edit` : 'new'}" style="max-width:none;margin-top:32px">
      <div class="split">
        <label class="field"><span>title <span class="req">*</span></span><input type="text" name="title" required maxlength="120" value="${v('title')}"></label>
        <label class="field"><span>stage</span><select name="status">${statuses.map((s) => html`<option value="${s}" ${(t?.status ?? 'concept') === s ? raw('selected') : ''}>${STAGE[s]}</option>`)}</select>
          <small>Idea: register interest. Picking a date: register and pick dates. Planned: set by confirming a date on the tasting page.</small></label>
      </div>
      <label class="field"><span>description</span><textarea name="description" maxlength="3000">${v('description')}</textarea></label>
      <div class="split" style="align-items:start">
        <figure class="hero" style="margin:0"><img id="img-preview" src="${t ? imageUrl(t) : PLACEHOLDER}" alt=""></figure>
        <div class="stack">
          <label class="field"><span>photo</span><input type="file" name="image" id="img-input" accept="image/jpeg,image/png,image/webp"><small>Wide photos work best. Shrunk to 1600 pixels before upload. Without a photo, the placeholder shows.</small></label>
          ${t?.image_id || t?.image_path ? html`<label class="check"><input type="checkbox" name="remove_image" value="1"> <span class="small">Remove the photo and show the placeholder</span></label>` : ''}
        </div>
      </div>
      <div class="split">
        <div class="field"><span>price per person (€)</span>
          <div class="pair"><input type="text" name="price" inputmode="decimal" aria-label="price, or lowest estimate" value="${t?.price_cents != null ? (t.price_cents / 100).toString().replace('.', ',') : ''}" placeholder="30"><i>to</i><input type="text" name="price_to" inputmode="decimal" aria-label="highest estimate" value="${t?.price_to_cents != null ? (t.price_to_cents / 100).toString().replace('.', ',') : ''}" placeholder="40"></div>
          <small>Fill in both for an estimate, like €30 to €40. Fill in only the first for a fixed price. Guests only get a payment button once the price is fixed.</small></div>
        <div class="field"><span>included</span>
          <div class="pair">${INCLUDES.map((k) => html`<label class="check incl"><input type="checkbox" name="includes" value="${k}" ${t && includesOf(t).includes(k) ? raw('checked') : ''}> <span>${icon(k)} ${k}</span></label>`)}</div></div>
        <label class="field"><span>max people</span><input type="number" name="capacity" min="1" max="200" value="${t ? v('capacity') : DEFAULT_SEATS}"><small>Once the date is set, the tasting is full when this many are on the list. Empty for no limit.</small></label>
        <label class="field"><span>where</span><input type="text" name="place" maxlength="120" value="${t ? placeOf(t) : DEFAULT_PLACE}"><small>Shown to everyone. Empty means ${DEFAULT_PLACE}.</small></label>
        <label class="field"><span>street address</span><input type="text" name="location" maxlength="200" value="${v('location')}" placeholder="Optional"><small>Only for guests on the list: on their page, in the confirmation and the calendar file.</small></label>
        <label class="field"><span>length in minutes</span><input type="number" name="duration_min" min="30" max="720" step="15" value="${t?.duration_min ?? 180}"></label>
        <label class="field"><span>payment link for this tasting</span><input type="text" inputmode="url" name="tikkie_url" maxlength="300" value="${v('tikkie_url')}" placeholder="Empty uses your default link"><small>Only if this tasting needs a different link, like a Tikkie for the exact amount.</small></label>
        <label class="field"><span>discount for an approved bottle (€)</span><input type="text" name="bottle_discount" inputmode="decimal" value="${t?.bottle_discount_cents != null ? (t.bottle_discount_cents / 100).toString().replace('.', ',') : ''}" placeholder="Empty for no discount"></label>
        <label class="field"><span>payment link with discount</span><input type="text" inputmode="url" name="tikkie_url_discount" maxlength="300" value="${v('tikkie_url_discount')}" placeholder="Empty uses the normal link"><small>Sent to guests whose bottle you approved. The email always states the right amount.</small></label>
        <div class="field"><span>when, roughly</span>
          <div class="pair"><input type="month" name="month_from" aria-label="from month" value="${v('month_from')}"><i>to</i><input type="month" name="month_to" aria-label="to month" value="${v('month_to')}"></div>
          <small>Shown until there is a date. Also sets the order on the overview, soonest first.</small></div>
        <label class="field"><span>when, in words</span><input type="text" name="date_hint" maxlength="80" value="${v('date_hint')}" placeholder="date to follow"><small>Only used when there are no months above.</small></label>
      </div>

      <p class="label">.the brewery</p>
      <div class="split">
        <label class="field"><span>brewery name</span><input type="text" name="brewery_name" maxlength="120" value="${v('brewery_name')}"></label>
        <label class="field"><span>where</span><input type="text" name="brewery_location" maxlength="120" value="${v('brewery_location')}" placeholder="Copenhagen, Denmark"></label>
        <label class="field"><span>website</span><input type="text" inputmode="url" name="brewery_url" maxlength="300" value="${v('brewery_url')}"></label>
        <label class="field"><span>untappd page</span><input type="text" inputmode="url" name="brewery_untappd" maxlength="300" value="${v('brewery_untappd')}"></label>
      </div>
      <label class="field"><span>about the brewery</span><textarea name="brewery_info" maxlength="5000">${v('brewery_info')}</textarea></label>

      <p class="label">.dates that work for you</p>
      <p class="muted small">Tap the days that work for you. While picking a date, guests can only pick from these. Leave it empty and guests pick any day they like. Weekdays default to ${WEEKDAY_TIME}, weekends to ${WEEKEND_TIME}. Change any time on the right.</p>
      <div class="split" style="align-items:start">
        <div id="host-cal">${calendar('host_pick', picked, todayLocal(), 9)}</div>
        <div class="rows" id="dates">${dates.map(dateRow)}</div>
      </div>
      <template id="tpl-dates">${dateRow()}</template>

      <p class="label">.the bottles</p>
      <p class="muted small">For each beer, tap find to search Untappd, open the right beer and copy its address. It looks like untappd.com/b/name/1234567. Without a link, guests get an Untappd search instead.</p>
      <div class="rows" id="bottles">${bottles.length ? bottles.map(bottleRow) : bottleRow()}</div>
      <div><button type="button" class="btn quiet small" data-add="bottles">add a bottle</button></div>
      <template id="tpl-bottles">${bottleRow()}</template>

      <div style="margin-top:24px"><button class="btn primary" type="submit">save <span class="arr">↗</span></button></div>
    </form>
    <script>
      const rows = document.getElementById('dates');
      const tpl = document.getElementById('tpl-dates');
      const timeFor = (day) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay()) ? '${raw(WEEKEND_TIME)}' : '${raw(WEEKDAY_TIME)}';
      const sortRows = () => [...rows.children].sort((a, b) => a.querySelector('[name=date_at]').value.localeCompare(b.querySelector('[name=date_at]').value)).forEach((r) => rows.append(r));
      // Shrink the photo in the browser so uploads stay small.
      document.getElementById('img-input').addEventListener('change', async (e) => {
        const input = e.target;
        const file = input.files && input.files[0];
        if (!file) return;
        const bmp = await createImageBitmap(file);
        const scale = Math.min(1, 1600 / bmp.width);
        const cv = document.createElement('canvas');
        cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
        cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
        const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.82));
        const dt = new DataTransfer();
        dt.items.add(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
        input.files = dt.files;
        document.getElementById('img-preview').src = URL.createObjectURL(blob);
      });
      document.getElementById('host-cal').addEventListener('change', (e) => {
        const box = e.target.closest('input[name=host_pick]');
        if (!box) return;
        const day = box.value;
        if (box.checked) {
          const row = tpl.content.cloneNode(true);
          row.querySelector('[name=date_at]').value = day + 'T' + timeFor(day);
          rows.append(row);
          sortRows();
        } else {
          [...rows.children].filter((r) => r.querySelector('[name=date_at]').value.startsWith(day)).forEach((r) => r.remove());
        }
      });
      document.addEventListener('click', (e) => {
        const add = e.target.closest('[data-add]');
        if (add) { const id = add.dataset.add; document.getElementById(id).append(document.getElementById('tpl-' + id).content.cloneNode(true)); }
        const find = e.target.closest('[data-find]');
        if (find) {
          const row = find.closest('.rowline');
          const q = [row.querySelector('[name=b_brewery]').value, row.querySelector('[name=b_name]').value].filter(Boolean).join(' ').replace(/,.*$/, '');
          window.open('https://untappd.com/search?q=' + encodeURIComponent(q), '_blank', 'noopener');
        }
        const rm = e.target.closest('[data-remove]');
        if (rm) {
          const row = rm.closest('.rowline');
          const at = row.querySelector('[name=date_at]');
          if (at) { const box = document.querySelector('input[name=host_pick][value="' + at.value.slice(0, 10) + '"]'); if (box) box.checked = false; }
          row.remove();
        }
      });
    </script>`,
  );
}

export async function save(c: Ctx) {
  const db = c.env.DB;
  const id = c.params[0] ? intParam(c) : null;
  const t = id ? await getTasting(db, id) : null;
  if (id && !t) return notFound(c);
  const f = await c.req.formData();

  const title = str(f, 'title', 120);
  if (!title) return editForm(c, 'A title is needed.');
  let status = str(f, 'status') as TastingStatus;
  if (t?.status === 'live') status = 'live';
  else if (!['concept', 'planning', 'archived'].includes(status)) status = 'concept';

  // Host dates. Ids are kept so guests' ticks survive edits.
  const dateIds = strs(f, 'date_id');
  const dateAts = strs(f, 'date_at');
  const dateRows: { id: number | null; at: string }[] = [];
  for (let i = 0; i < dateAts.length; i++) {
    if (!dateAts[i]) continue;
    if (!isLocalDateTime(dateAts[i])) return editForm(c, 'One of the dates is not a valid date and time.');
    dateRows.push({ id: intOrNull(dateIds[i] ?? ''), at: dateAts[i] });
  }
  const existing = t ? (await getDates(db, t.id)).filter((d) => d.kind === 'host') : [];
  if (t?.confirmed_date_id && existing.some((d) => d.id === t.confirmed_date_id) && !dateRows.some((d) => d.id === t.confirmed_date_id))
    return editForm(c, 'The confirmed date cannot be removed. Change the date from the tasting page first.');

  const bottles = strs(f, 'b_name')
    .map((name, i) => ({
      name: name.slice(0, 150),
      brewery: strs(f, 'b_brewery')[i]?.slice(0, 150) || null,
      style: strs(f, 'b_style')[i]?.slice(0, 80) || null,
      abv: strs(f, 'b_abv')[i]?.replace(',', '.').slice(0, 10) || null,
      url: httpsOrEmpty(strs(f, 'b_url')[i] ?? '') || null,
    }))
    .filter((b) => b.name);

  const vals = {
    title,
    status,
    description: str(f, 'description', 3000) || null,
    price_cents: parseEuros(str(f, 'price')),
    price_to_cents: parseEuros(str(f, 'price_to')),
    includes: strs(f, 'includes').filter((k) => (INCLUDES as readonly string[]).includes(k)).join(',') || null,
    month_from: isMonth(str(f, 'month_from')) ? str(f, 'month_from') : null,
    month_to: isMonth(str(f, 'month_to')) ? str(f, 'month_to') : null,
    capacity: intOrNull(str(f, 'capacity')),
    location: str(f, 'location', 200) || null,
    place: str(f, 'place', 120) || null,
    duration_min: intOrNull(str(f, 'duration_min')) || 180,
    brewery_name: str(f, 'brewery_name', 120) || null,
    brewery_location: str(f, 'brewery_location', 120) || null,
    brewery_info: str(f, 'brewery_info', 5000) || null,
    brewery_url: httpsOrEmpty(str(f, 'brewery_url', 300)) || null,
    brewery_untappd: httpsOrEmpty(str(f, 'brewery_untappd', 300)) || null,
    tikkie_url: httpsOrEmpty(str(f, 'tikkie_url', 300)) || null,
    tikkie_url_discount: httpsOrEmpty(str(f, 'tikkie_url_discount', 300)) || null,
    bottle_discount_cents: parseEuros(str(f, 'bottle_discount')),
    date_hint: str(f, 'date_hint', 80) || null,
  };
  const cols = Object.keys(vals);

  let tid: number;
  if (t) {
    tid = t.id;
    await db
      .prepare(`UPDATE tastings SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .bind(...Object.values(vals), tid)
      .run();
  } else {
    let slug = slugify(title);
    for (let n = 2; await db.prepare('SELECT 1 FROM tastings WHERE slug = ?').bind(slug).first(); n++) slug = `${slugify(title)}-${n}`;
    const r = await db
      .prepare(`INSERT INTO tastings (slug, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')}) RETURNING id`)
      .bind(slug, ...Object.values(vals))
      .first<{ id: number }>();
    tid = r!.id;
  }

  const keep = new Set(dateRows.filter((d) => d.id).map((d) => d.id!));
  const stmts: D1PreparedStatement[] = [];
  for (const d of existing.filter((d) => !keep.has(d.id))) {
    stmts.push(db.prepare('DELETE FROM availability WHERE date_id = ?').bind(d.id), db.prepare('DELETE FROM tasting_dates WHERE id = ?').bind(d.id));
  }
  for (const d of dateRows) {
    if (d.id && existing.some((e) => e.id === d.id)) stmts.push(db.prepare('UPDATE tasting_dates SET starts_at = ? WHERE id = ?').bind(d.at, d.id));
    else stmts.push(db.prepare("INSERT INTO tasting_dates (tasting_id, starts_at, kind) VALUES (?, ?, 'host')").bind(tid, d.at));
  }
  stmts.push(db.prepare('DELETE FROM bottles WHERE tasting_id = ?').bind(tid));
  bottles.forEach((b, i) =>
    stmts.push(db.prepare('INSERT INTO bottles (tasting_id, sort, name, brewery, style, abv, untappd_url) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(tid, i, b.name, b.brewery, b.style, b.abv, b.url)),
  );
  await db.batch(stmts);

  // Photo: a new upload replaces the old one. Removing falls back to the placeholder.
  // Old photos stay stored, so emails that already went out keep showing them.
  const file = f.get('image');
  if (file instanceof File && file.size > 0) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return editForm(c, 'The photo has to be a JPEG, PNG or WebP.');
    if (file.size > 1_900_000) return editForm(c, 'The photo is too large. Try a smaller one, under 1.9 MB.');
    const img = await db.prepare('INSERT INTO images (mime, data) VALUES (?, ?) RETURNING id').bind(file.type, await file.arrayBuffer()).first<{ id: number }>();
    await db.prepare('UPDATE tastings SET image_id = ? WHERE id = ?').bind(img!.id, tid).run();
  } else if (str(f, 'remove_image') === '1') {
    await db.prepare('UPDATE tastings SET image_id = NULL, image_path = NULL WHERE id = ?').bind(tid).run();
  }
  return redirect(`/admin/t/${tid}`, 'saved');
}

export async function remove(c: Ctx) {
  const t = await getTasting(c.env.DB, intParam(c));
  if (t?.image_id) await c.env.DB.prepare('DELETE FROM images WHERE id = ?').bind(t.image_id).run();
  await deleteTasting(c.env.DB, intParam(c));
  return redirect('/admin', 'saved');
}

/* ---------- states ---------- */

/** Leaves live: drops the confirmed date and puts everyone back to registered. */
function unconfirm(db: D1Database, id: number) {
  return [
    db.prepare('UPDATE tastings SET confirmed_date_id = NULL WHERE id = ?').bind(id),
    db.prepare("DELETE FROM tasting_dates WHERE tasting_id = ? AND kind = 'set'").bind(id),
    db.prepare("UPDATE registrations SET status = 'interested' WHERE tasting_id = ?").bind(id),
  ];
}

export async function setStatus(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const f = await c.req.formData();
  const s = str(f, 'status') as TastingStatus;
  if (!['concept', 'planning', 'archived'].includes(s)) return redirect(`/admin/t/${t.id}`);
  const stmts = [db.prepare("UPDATE tastings SET status = ?, updated_at = datetime('now') WHERE id = ?").bind(s, t.id)];
  if (s !== 'archived' && t.confirmed_date_id) stmts.push(...unconfirm(db, t.id));
  await db.batch(stmts);

  if (s === 'planning' && str(f, 'notify') === '1') {
    const { regs } = await regsFor(db, t.id);
    const url = `${c.url.origin}${BASE}/t/${t.slug}`;
    const res = await sendMail(
      c.env,
      regs.map((r) => ({
        to: r.email,
        subject: `Pick your dates: ${t.title}`,
        html: emailShell(
          `<p>Hi ${esc((r.name || '').split(' ')[0])},</p><p>You registered interest in <b>${esc(t.title)}</b>. It's time to pick a date. Tick the dates that work for you, or check the ones you already ticked, and I pick the one most people can make.</p>${button(url, 'Pick your dates')}`,
        ),
        text: `Planning has started for ${t.title}. Tick the dates that work for you: ${url}`,
        image: photo(c, t),
      })),
    );
    return redirect(`/admin/t/${t.id}`, res.ok ? 'planning' : 'mailfail');
  }
  return redirect(`/admin/t/${t.id}`, 'status');
}

/** Change the number of seats from the tasting page. Empty means no limit. */
export async function setSeats(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const f = await c.req.formData();
  const n = intOrNull(str(f, 'capacity'));
  const capacity = n && n > 0 ? Math.min(n, 200) : null;
  await db.prepare("UPDATE tastings SET capacity = ?, updated_at = datetime('now') WHERE id = ?").bind(capacity, t.id).run();
  return redirect(`/admin/t/${t.id}`, 'saved');
}

/** Close or reopen registration by hand. Guests already registered keep their place. */
export async function setRegistration(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const f = await c.req.formData();
  const closed = str(f, 'closed') === '1' ? 1 : 0;
  await db.prepare("UPDATE tastings SET reg_closed = ?, updated_at = datetime('now') WHERE id = ?").bind(closed, t.id).run();
  return redirect(`/admin/t/${t.id}`, closed ? 'regclosed' : 'regopened');
}

export async function reopen(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  await db.batch([db.prepare("UPDATE tastings SET status = 'planning', updated_at = datetime('now') WHERE id = ?").bind(t.id), ...unconfirm(db, t.id)]);
  return redirect(`/admin/t/${t.id}`, 'reopened');
}

/* ---------- tasting overview ---------- */

export async function tasting(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const dates = await getDates(db, t.id);
  const conf = confOf(t, dates);
  const state = effectiveStatus(t, conf);
  const { regs, has, hasDay, freeDays } = await regsFor(db, t.id);
  const host = hostDates(dates);
  const attending = regs.filter((r) => r.status === 'attending');
  const left = spotsLeft(t, attending.length);
  const bottleReqs = regs.filter((r) => r.bring_bottle);
  const onList = state === 'live' || state === 'archived';

  // Availability: Bas's dates as columns, or the days guests picked freely.
  let availability = html``;
  // Who registered first: position in the list, by the time they first registered.
  const pos = new Map(regs.map((r, i) => [r.id, i + 1]));
  // Also while it's an idea: guests can tick dates early, and Bas sees them here.
  if ((state === 'planning' || state === 'concept') && host.length && regs.length) {
    // Bas's dates ranked by how many can make them. With many dates a grid gets too wide, so this is a list.
    const ranked = host
      .map((d) => ({ d, who: regs.filter((r) => has(r.id, d.id)) }))
      .filter((x) => x.who.length)
      .sort((a, b) => b.who.length - a.who.length || a.d.starts_at.localeCompare(b.d.starts_at));
    const max = ranked[0]?.who.length ?? 0;
    const row = ({ d, who }: (typeof ranked)[number]) => {
      const ch = fmtChip(d.starts_at);
      return html`<tr><td style="white-space:nowrap"><b>${ch.day}</b> <span class="muted">${ch.time}</span></td>
        <td class="rank-n"><span class="rank-bar" style="--w:${Math.round((who.length / regs.length) * 100)}%"></span><b>${who.length}</b><span class="muted"> of ${regs.length}</span></td>
        <td class="small">${who.map((r, i) => html`${i ? ', ' : ''}<span class="nowrap"><span class="muted">#${pos.get(r.id)}</span> ${(r.name || r.email).split(' ')[0]}</span>`)}</td>
        <td style="text-align:right"><a class="btn small ${who.length === max ? 'primary' : 'quiet'}" href="${BASE}/admin/t/${t.id}/confirm?date=${d.id}">pick</a></td></tr>`;
    };
    const top = ranked.slice(0, 8);
    const rest = ranked.slice(8);
    availability = ranked.length
      ? html`<div class="scroll"><table class="rank"><thead><tr><th>date</th><th>can make it</th><th>who, #1 registered first</th><th></th></tr></thead><tbody>${top.map(row)}</tbody></table></div>
        ${rest.length ? html`<details class="more"><summary>${rest.length} more dates</summary><div class="scroll"><table class="rank"><tbody>${rest.map(row)}</tbody></table></div></details>` : ''}
        <p class="muted small" style="margin-top:8px">${host.length - ranked.length} of your ${host.length} dates have nobody yet.</p>`
      : html`<p class="muted">Nobody picked a date yet.</p>`;
  } else if (state === 'planning' && freeDays.length) {
    const tally = [...new Set(freeDays.map((f) => f.day))]
      .filter((d) => d >= todayLocal())
      .map((day) => ({ day, who: regs.filter((r) => hasDay(r.id, day)) }))
      .sort((a, b) => b.who.length - a.who.length || a.day.localeCompare(b.day));
    const max = tally[0]?.who.length ?? 0;
    availability = html`<p class="muted small" style="margin-bottom:12px">You set no dates, so guests picked their own days. Best first.</p>
    <div class="scroll"><table>
      <thead><tr><th>day</th><th class="c">guests</th><th>who</th><th></th></tr></thead>
      <tbody>${tally.map(
        (x) => html`<tr><td>${fmtChip(x.day + 'T' + defaultTime(x.day)).day}</td><td class="c ${x.who.length === max ? 'yes' : ''}">${x.who.length}</td>
        <td class="small">${x.who.map((r) => r.name).join(', ')}</td>
        <td style="text-align:right"><a class="btn small ${x.who.length === max ? 'primary' : 'quiet'}" href="${BASE}/admin/t/${t.id}/confirm?day=${x.day}">pick</a></td></tr>`,
      )}</tbody></table></div>`;
  } else if (state === 'planning') {
    availability = html`<p class="muted">${regs.length ? 'Nobody has picked dates yet.' : 'No registrations yet.'}${host.length ? '' : ' You set no dates, so guests pick any day.'}</p>`;
  }

  const actions = {
    concept: html`${statusForm(t, 'planning', 'start picking a date and email guests', 'primary', true)}<a class="btn small quiet" href="${BASE}/admin/t/${t.id}/confirm">set the date now</a>`,
    planning: html`<a class="btn small quiet" href="${BASE}/admin/t/${t.id}/confirm">set another date</a>${statusForm(t, 'concept', 'back to idea', 'quiet')}`,
    live: html`<form class="inline" method="post" action="${BASE}/admin/t/${t.id}/reopen" onsubmit="return confirm('Back to picking a date? The date is dropped and guests keep their registrations.')"><button class="btn small quiet" type="submit">change the date</button></form>${statusForm(t, 'archived', 'archive', 'quiet')}`,
    archived: html`${statusForm(t, 'planning', 'back to picking a date', 'quiet')}${statusForm(t, 'concept', 'back to idea', 'quiet')}`,
  }[state];

  return page(
    c,
    t.title,
    html`
    <p class="mono small muted"><a href="${BASE}/admin" style="text-decoration:none">← admin</a></p>
    <div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:24px">
      <h1 class="h2">${t.title}</h1>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start;padding-top:8px">${stateTags(state, regState(t, state, attending.length))}</div>
    </div>
    <p class="muted" style="margin-top:8px">${conf ? `${fmtDateTime(conf.starts_at)} · ${attending.length}${t.capacity ? ` of ${t.capacity}` : ''} on the list` : `${regs.length} registered · ${host.length ? `${host.length} dates from you` : fmtMonths(t.month_from, t.month_to) || t.date_hint || 'no dates yet'}`}${t.price_cents != null ? ` · ${priceText(t)} pp${isEstimate(t) ? ', estimate' : ''}` : ' · price to follow'}${t.bottle_discount_cents ? ` · ${euros(t.bottle_discount_cents)} off with a bottle` : ''}</p>
    <div class="actions" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:24px">
      <a class="btn small" href="${BASE}/admin/t/${t.id}/edit">edit</a>
      <a class="btn small quiet" href="${BASE}/t/${t.slug}">view as guest ↗</a>
      <form class="inline" method="post" action="${BASE}/admin/t/${t.id}/test-email"><button class="btn small quiet" type="submit">email me a test confirmation</button></form>
      ${actions}
      ${state !== 'archived' ? html`<form class="inline seats-form" method="post" action="${BASE}/admin/t/${t.id}/seats"><label>seats <input type="number" name="capacity" min="1" max="200" value="${t.capacity ?? ''}" placeholder="no limit"></label><button class="btn small quiet" type="submit">save</button></form>` : ''}
      ${state !== 'archived' ? html`<form class="inline" method="post" action="${BASE}/admin/t/${t.id}/registration"><input type="hidden" name="closed" value="${t.reg_closed ? '0' : '1'}"><button class="btn small quiet" type="submit">${t.reg_closed ? 'open registration' : 'close registration'}</button></form>` : ''}
    </div>

    ${state === 'planning' ? html`<p class="label">.dates</p>${availability}` : ''}
    ${state === 'concept' && host.length && regs.length ? html`<p class="label">.dates so far</p><p class="muted small" style="margin:-8px 0 16px">Optional while it's an idea. Guests can tick dates when they register interest.</p>${availability}` : ''}

    ${bottleReqs.length ? html`<p class="label">.bottles guests want to bring</p>
    <div class="scroll"><table><tbody>${bottleReqs.map(
      (r) => html`<tr><td>${r.name}</td><td>${r.bottle_text || html`<span class="muted">not sure yet</span>`}</td><td>${bottleTag(r)}</td>
      <td style="white-space:nowrap;text-align:right">
        <form class="inline" method="post" action="${BASE}/admin/r/${r.id}/bottle"><input type="hidden" name="s" value="approved"><button class="btn small ${r.bottle_status === 'approved' ? 'primary' : 'quiet'}" type="submit">approve</button></form>
        <form class="inline" method="post" action="${BASE}/admin/r/${r.id}/bottle"><input type="hidden" name="s" value="denied"><button class="btn small ${r.bottle_status === 'denied' ? 'danger' : 'quiet'}" type="submit">decline</button></form>
      </td></tr>`,
    )}</tbody></table></div>
    <p class="muted small" style="margin-top:8px">The guest gets a short email when you approve or decline.${t.bottle_discount_cents ? ` Approved bottles take ${euros(t.bottle_discount_cents)} off their price.` : ''}</p>` : ''}

    <p class="label">.guests</p>
    ${regs.length ? html`<div class="scroll"><table>
      <thead><tr><th>#</th><th>name</th><th>registered</th><th>contact</th><th>allergies</th><th>diet</th><th>likes</th><th>note</th>${onList ? html`<th>on the list</th>` : ''}</tr></thead>
      <tbody>${regs.map(
        (r) => html`<tr${onList && r.status !== 'attending' ? raw(' class="muted"') : ''}><td class="mono small">${pos.get(r.id)}</td><td><span class="who">${avatar(r, 28)}<span>${r.name}</span></span>${r.untappd ? html`<br><a class="small" href="https://untappd.com/user/${encodeURIComponent(r.untappd)}" target="_blank" rel="noopener" style="color:var(--green)">untappd ↗</a>` : ''}</td>
        <td class="small nowrap">${fmtStamp(r.created_at)}${r.dates_at ? html`<br><span class="muted">dates ${fmtStamp(r.dates_at)}</span>` : ''}</td>
        <td class="small"><a href="mailto:${r.email}">${r.email}</a>${r.phone ? html`<br><a href="tel:${r.phone.replace(/\s/g, '')}">${r.phone}</a>` : html`<br><span class="muted">not logged in yet</span>`}</td>
        <td class="${r.allergies ? '' : 'muted'}">${r.allergies || '·'}</td><td class="${r.dietary ? '' : 'muted'}">${r.dietary || '·'}</td>
        <td class="small">${r.beer_prefs || html`<span class="muted">·</span>`}</td><td class="small">${r.note || html`<span class="muted">·</span>`}</td>
        ${onList ? html`<td style="white-space:nowrap"><span class="${r.status === 'attending' ? 'yes' : 'muted'}">${r.status === 'attending' ? 'yes' : 'no'}</span>
          ${state === 'live' ? html`<form class="inline" method="post" action="${BASE}/admin/r/${r.id}/attend"><input type="hidden" name="action" value="${r.status === 'attending' ? 'remove' : 'add'}">
          <button class="linkbtn small" type="submit" style="margin-left:8px">${r.status === 'attending' ? 'remove' : 'add and email'}</button></form>` : ''}</td>` : ''}</tr>`,
      )}</tbody></table></div>` : html`<p class="muted">No registrations yet.</p>`}

    ${state !== 'archived' ? html`<p class="label">.add a guest</p>
    <form class="form" method="post" action="${BASE}/admin/t/${t.id}/guest">
      <div class="split">
        <label class="field"><span>name</span><input type="text" name="name" required maxlength="100"></label>
        <label class="field"><span>email</span><input type="email" name="email" required maxlength="200"></label>
      </div>
      <small class="muted small">${state === 'live' ? 'They go straight on the list and get the confirmation email.' : state === 'planning' ? 'They get an email with a link to pick dates.' : 'They get an email saying they are on the interest list.'} They add phone, allergies and diet the first time they log in.</small>
      <div><button class="btn small primary" type="submit">${state === 'live' ? 'add and confirm' : 'add and invite'}</button></div>
    </form>` : ''}

    ${regs.length ? html`<p class="label">.email guests</p>
    <form class="form" method="post" action="${BASE}/admin/t/${t.id}/email">
      <label class="field"><span>to</span><select name="to">
        ${onList ? html`<option value="attending">everyone on the list (${attending.length})</option>` : ''}
        <option value="all">everyone registered (${regs.length})</option>
      </select></label>
      <label class="field"><span>subject</span><input type="text" name="subject" required maxlength="150" value="${t.title}"></label>
      <label class="field"><span>message</span><textarea name="body" required maxlength="5000" style="min-height:180px"></textarea><small>Each guest gets their own email. Replies go to you.</small></label>
      <div><button class="btn primary" type="submit">send <span class="arr">↗</span></button></div>
    </form>` : ''}

    <hr>
    <form class="inline" method="post" action="${BASE}/admin/t/${t.id}/delete" onsubmit="return confirm('Delete this tasting and every registration for it?')"><button class="btn small danger" type="submit">delete</button></form>`,
  );
}

function statusForm(t: Tasting, s: TastingStatus, label: string, kind: string, notify = false) {
  return html`<form class="inline" method="post" action="${BASE}/admin/t/${t.id}/status"${s === 'archived' ? raw(` onsubmit="return confirm('Archive this tasting? Guests no longer see it.')"`) : ''}>
    <input type="hidden" name="status" value="${s}">${notify ? html`<input type="hidden" name="notify" value="1">` : ''}
    <button class="btn small ${kind}" type="submit">${label}</button></form>`;
}

/* ---------- confirm a date ---------- */

export async function confirmForm(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const dates = await getDates(db, t.id);
  const { regs, has, hasDay } = await regsFor(db, t.id);
  const hostDate = dates.find((x) => x.kind === 'host' && x.id === Number(c.url.searchParams.get('date')));
  const day = c.url.searchParams.get('day') || '';
  let startsAt = '';
  let isIn: (r: RegRow) => boolean = () => true;
  if (hostDate) {
    startsAt = hostDate.starts_at;
    isIn = (r) => has(r.id, hostDate.id);
  } else if (isDay(day)) {
    startsAt = `${day}T${defaultTime(day)}`;
    isIn = (r) => hasDay(r.id, day);
  }
  const avail = regs.filter(isIn);
  const over = t.capacity && avail.length > t.capacity;
  // First come, first in: the earliest registrations who can make it get ticked, up to the number of seats.
  const ticked = new Set((t.capacity ? avail.slice(0, t.capacity) : avail).map((r) => r.id));
  const pay = await payLink(db);

  return page(
    c,
    'confirm date',
    html`<div class="narrow">
    <p class="mono small muted"><a href="${BASE}/admin/t/${t.id}" style="text-decoration:none">← ${t.title}</a></p>
    <h1 class="h2" style="margin-top:24px">${startsAt ? fmtDateTime(startsAt) : 'set the date'}</h1>
    <p class="lede">${regs.length ? `${avail.length} of ${regs.length} can make it.` : 'Nobody registered yet. You can add guests after confirming.'}${t.capacity ? ` Max ${t.capacity}.` : ''}</p>
    ${over ? html`<div class="notice warn" style="margin-top:24px">${avail.length} can make it and there are ${t.capacity} seats. The first ${t.capacity} who registered are ticked.</div>` : ''}
    <form class="form" method="post" action="${BASE}/admin/t/${t.id}/confirm" style="margin-top:32px">
      <label class="field"><span>date and time</span><input type="datetime-local" name="date_at" required step="900" value="${startsAt}"><small>Weekdays usually ${WEEKDAY_TIME}, weekends ${WEEKEND_TIME} with food.</small></label>
      ${regs.length ? html`<fieldset data-seats="${t.capacity ?? ''}"><legend>who's in <span class="seat-count muted small"></span></legend>
      <p class="muted small" style="margin:0 0 8px">In order of registration. The first ${t.capacity ? `${t.capacity} who can make it are` : 'who can make it are'} ticked. Change it if you want to make an exception.</p>
      ${regs.map(
        (r, i) => html`<label class="check who-row"><input type="checkbox" name="reg" value="${r.id}" ${ticked.has(r.id) ? raw('checked') : ''}> <span><span class="mono small muted">#${i + 1}</span> ${r.name} <span class="muted small">${fmtStamp(r.created_at)}</span>
          ${startsAt && !isIn(r) ? html`<span class="tag">didn't pick this date</span>` : isIn(r) && !ticked.has(r.id) ? html`<span class="tag amber">over the seats</span>` : ''} ${r.bring_bottle ? bottleTag(r) : ''}</span></label>`,
      )}
      </fieldset>
      <script>
      (() => {
        const fs = document.querySelector('fieldset[data-seats]');
        const cap = Number(fs.dataset.seats) || 0;
        const out = fs.querySelector('.seat-count');
        const upd = () => { const n = fs.querySelectorAll('input[name=reg]:checked').length; out.textContent = cap ? '(' + n + ' of ' + cap + ' seats)' : '(' + n + ')'; out.style.color = cap && n > cap ? 'var(--red)' : ''; };
        fs.addEventListener('change', upd); upd();
      })();
      </script>` : ''}
      <label class="field"><span>payment link for this tasting</span><input type="text" inputmode="url" name="tikkie_url" maxlength="300" value="${t.tikkie_url ?? ''}" placeholder="${pay ? `Empty uses ${pay}` : 'Set your default link in admin first'}"><small>${t.price_cents == null ? 'No price set yet. Add one in edit first, or the email says the price follows.' : isEstimate(t) ? `The price is still an estimate, ${priceText(t)}. The email says so and leaves out the payment button. Set one amount in edit first to include it.` : `${euros(t.price_cents)} per person.`}</small></label>
      ${t.bottle_discount_cents ? html`<label class="field"><span>payment link with bottle discount</span><input type="text" inputmode="url" name="tikkie_url_discount" maxlength="300" value="${t.tikkie_url_discount ?? ''}" placeholder="Empty uses the normal link"><small>For guests whose bottle you approved.</small></label>` : ''}
      <label class="field"><span>street address</span><input type="text" name="location" maxlength="200" value="${t.location ?? ''}" placeholder="Optional"><small>Goes in the email under ${placeOf(t)}.</small></label>
      <label class="field"><span>extra note in the email</span><textarea name="extra" maxlength="2000" placeholder="Optional"></textarea></label>
      <p class="muted small">Everyone ticked gets a confirmation email with the date, address, payment link and a calendar file. The tasting becomes planned. Others can still sign up until every seat is taken.</p>
      <div><button class="btn primary" type="submit">confirm and send <span class="arr">↗</span></button></div>
    </form></div>`,
  );
}

export async function confirm(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const f = await c.req.formData();
  const at = str(f, 'date_at', 16);
  if (!isLocalDateTime(at)) return redirect(`/admin/t/${t.id}/confirm`);
  const picked = new Set(strs(f, 'reg').map(Number));
  const tikkie = httpsOrEmpty(str(f, 'tikkie_url', 300)) || null;
  const tikkieDiscount = httpsOrEmpty(str(f, 'tikkie_url_discount', 300)) || t.tikkie_url_discount;
  const location = str(f, 'location', 200) || null;
  const extra = str(f, 'extra', 2000);

  // Use Bas's own date if it matches, otherwise store the chosen one.
  await db.batch([
    db.prepare('UPDATE tastings SET confirmed_date_id = NULL WHERE id = ?').bind(t.id),
    db.prepare("DELETE FROM tasting_dates WHERE tasting_id = ? AND kind = 'set'").bind(t.id),
  ]);
  let d = (await getDates(db, t.id)).find((x) => x.starts_at === at);
  if (!d) d = (await db.prepare("INSERT INTO tasting_dates (tasting_id, starts_at, kind) VALUES (?, ?, 'set') RETURNING *").bind(t.id, at).first<TastingDate>())!;

  const { regs } = await regsFor(db, t.id);
  await db.batch([
    db
      .prepare("UPDATE tastings SET status = 'live', confirmed_date_id = ?, tikkie_url = ?, tikkie_url_discount = ?, location = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(d.id, tikkie, tikkieDiscount, location, t.id),
    ...regs.map((r) => db.prepare('UPDATE registrations SET status = ? WHERE id = ?').bind(picked.has(r.id) ? 'attending' : 'not_selected', r.id)),
  ]);
  if (extra) await setSetting(db, `extra_${t.id}`, extra);
  const t2: Tasting = { ...t, status: 'live', confirmed_date_id: d.id, tikkie_url: tikkie, tikkie_url_discount: tikkieDiscount, location };
  const pay = await payLink(db);
  const res = await sendMail(c.env, regs.filter((r) => picked.has(r.id)).map((r) => confirmationMail(t2, d!, r, c.url.origin, extra || undefined, pay)));
  return redirect(`/admin/t/${t.id}`, res.ok ? 'confirmed' : 'mailfail');
}

/* ---------- guest actions ---------- */

export async function bottle(c: Ctx) {
  const db = c.env.DB;
  const r = await regWithUser(db, intParam(c));
  if (!r || !r.bring_bottle) return redirect('/admin');
  const s = str(await c.req.formData(), 's');
  if (!['approved', 'denied'].includes(s) || r.bottle_status === s) return redirect(`/admin/t/${r.tasting_id}`);
  await db.prepare('UPDATE registrations SET bottle_status = ? WHERE id = ?').bind(s, r.id).run();
  const t = (await getTasting(db, r.tasting_id))!;
  const what = r.bottle_text ? `your ${esc(r.bottle_text)}` : 'a bottle';
  const first = esc((r.name || '').split(' ')[0]);
  const discount = s === 'approved' && t.bottle_discount_cents ? ` That takes ${euros(t.bottle_discount_cents)} off your price.` : '';
  const res = await sendMail(c.env, [
    {
      to: r.email,
      subject: s === 'approved' ? `Bring it: your bottle for ${t.title}` : `About your bottle for ${t.title}`,
      html: emailShell(
        s === 'approved'
          ? `<p>Hi ${first},</p><p>Yes, bring ${what} to <b>${esc(t.title)}</b>.${discount} Looking forward to it.</p>${r.bottle_text ? '' : '<p>Let me know which one when you have decided. Reply to this email.</p>'}`
          : `<p>Hi ${first},</p><p>Thanks for offering ${what} for <b>${esc(t.title)}</b>. The line-up is full this time, so leave it in your cellar. Your spot is not affected.</p>`,
      ),
      text: s === 'approved' ? `Yes, bring ${r.bottle_text || 'a bottle'} to ${t.title}.${discount}` : `Thanks for offering ${r.bottle_text || 'a bottle'} for ${t.title}. The line-up is full this time.`,
      image: photo(c, t),
    },
  ]);
  return redirect(`/admin/t/${r.tasting_id}`, res.ok ? 'saved' : 'mailfail');
}

export async function attend(c: Ctx) {
  const db = c.env.DB;
  const r = await regWithUser(db, intParam(c));
  if (!r) return redirect('/admin');
  const t = await getTasting(db, r.tasting_id);
  if (!t || t.status !== 'live') return redirect(`/admin/t/${r.tasting_id}`);
  if (str(await c.req.formData(), 'action') === 'remove') {
    await db.prepare("UPDATE registrations SET status = 'not_selected' WHERE id = ?").bind(r.id).run();
    return redirect(`/admin/t/${t.id}`, 'saved');
  }
  await db.prepare("UPDATE registrations SET status = 'attending' WHERE id = ?").bind(r.id).run();
  const d = (await getDates(db, t.id)).find((x) => x.id === t.confirmed_date_id)!;
  const res = await sendMail(c.env, [confirmationMail(t, d, r, c.url.origin, (await getSetting(db, `extra_${t.id}`)) || undefined, await payLink(db))]);
  return redirect(`/admin/t/${t.id}`, res.ok ? 'emailed' : 'mailfail');
}

export async function addGuest(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t || t.status === 'archived') return redirect('/admin');
  const f = await c.req.formData();
  const name = str(f, 'name', 100);
  const email = str(f, 'email', 200).toLowerCase();
  if (!name || !isEmail(email)) return redirect(`/admin/t/${t.id}`);
  await db.prepare('INSERT INTO users (email, name) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET name = COALESCE(users.name, excluded.name)').bind(email, name).run();
  const u = (await getUserByEmail(db, email))!;
  const status = t.status === 'live' ? 'attending' : 'interested';
  await db
    .prepare('INSERT INTO registrations (tasting_id, user_id, status) VALUES (?, ?, ?) ON CONFLICT(tasting_id, user_id) DO UPDATE SET status = excluded.status')
    .bind(t.id, u.id, status)
    .run();
  const reg = await db.prepare('SELECT id FROM registrations WHERE tasting_id = ? AND user_id = ?').bind(t.id, u.id).first<{ id: number }>();
  const r = (await regWithUser(db, reg!.id))!;
  const url = `${c.url.origin}${BASE}/t/${t.slug}`;
  const first = esc(name.split(' ')[0]);
  let mail: Mail;
  if (status === 'attending') {
    const d = (await getDates(db, t.id)).find((x) => x.id === t.confirmed_date_id)!;
    mail = confirmationMail(t, d, r, c.url.origin, (await getSetting(db, `extra_${t.id}`)) || undefined, await payLink(db));
  } else if (t.status === 'planning') {
    mail = {
      to: email,
      subject: `Pick your dates: ${t.title}`,
      html: emailShell(`<p>Hi ${first},</p><p>I added you to <b>${esc(t.title)}</b>. Log in with this email address to tick the dates that work and add allergies and diet.</p>${button(url, 'Pick your dates')}`),
      text: `I added you to ${t.title}. Log in with this email address to tick the dates that work: ${url}`,
      image: photo(c, t),
    };
  } else {
    mail = {
      to: email,
      subject: `You're on the list for ${t.title}`,
      html: emailShell(`<p>Hi ${first},</p><p>I added you to the interest list for <b>${esc(t.title)}</b>. I email you when you can pick dates.</p>${button(url, 'See the tasting')}`),
      text: `I added you to the interest list for ${t.title}. I email you when you can pick dates. ${url}`,
      image: photo(c, t),
    };
  }
  const res = await sendMail(c.env, [mail]);
  return redirect(`/admin/t/${t.id}`, res.ok ? 'emailed' : 'mailfail');
}

export async function email(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const f = await c.req.formData();
  const subject = str(f, 'subject', 150);
  const body = str(f, 'body', 5000);
  if (!subject || !body) return redirect(`/admin/t/${t.id}`);
  const { regs } = await regsFor(db, t.id);
  const to = str(f, 'to') === 'attending' ? regs.filter((r) => r.status === 'attending') : regs;
  const url = `${c.url.origin}${BASE}/t/${t.slug}`;
  const res = await sendMail(
    c.env,
    to.map((r) => ({
      to: r.email,
      subject,
      html: emailShell(`<p>Hi ${esc((r.name || '').split(' ')[0])},</p>${paragraphs(body).s}<p style="margin-top:24px"><a href="${esc(url)}">${esc(t.title)}</a></p>`),
      text: `Hi ${(r.name || '').split(' ')[0]},\n\n${body}\n\n${url}`,
      image: photo(c, t),
    })),
  );
  return redirect(`/admin/t/${t.id}`, res.ok ? 'emailed' : 'mailfail');
}

/* ---------- calendar feed for Bas ---------- */

export async function feed(c: Ctx) {
  const db = c.env.DB;
  const token = await getSetting(db, 'feed_token');
  if (!token || c.params[0] !== token) return new Response('Not found', { status: 404 });
  const rows = (
    await db
      .prepare("SELECT t.*, d.starts_at FROM tastings t JOIN tasting_dates d ON d.id = t.confirmed_date_id WHERE t.status IN ('live','archived')")
      .all<Tasting & { starts_at: string }>()
  ).results;
  const names = (
    await db.prepare("SELECT r.tasting_id, u.name FROM registrations r JOIN users u ON u.id = r.user_id WHERE r.status = 'attending'").all<{ tasting_id: number; name: string }>()
  ).results;
  const body = buildIcs(
    rows.map((t) => {
      const guests = names.filter((n) => n.tasting_id === t.id).map((n) => n.name);
      return {
        uid: `tasting-${t.id}@bas.plus`,
        start: t.starts_at,
        durationMin: t.duration_min || 180,
        summary: `Beer tasting: ${t.title}`,
        location: t.location ? `${placeOf(t)}, ${t.location}` : placeOf(t),
        description: `${guests.length} guests: ${guests.join(', ')}\n\nAllergies and diet: ${c.url.origin}${BASE}/admin/t/${t.id}`,
        url: `${c.url.origin}${BASE}/admin/t/${t.id}`,
      };
    }),
    'Beer tastings',
  );
  return new Response(body, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export async function feedReset(c: Ctx) {
  await setSetting(c.env.DB, 'feed_token', randomToken(24));
  return redirect('/admin', 'feedreset');
}

/* ---------- settings and test email ---------- */

export async function settings(c: Ctx) {
  const f = await c.req.formData();
  const link = httpsOrEmpty(str(f, 'pay_link', 300));
  if (link) await setSetting(c.env.DB, 'pay_link', link);
  else await c.env.DB.prepare("DELETE FROM settings WHERE key = 'pay_link'").run();
  return redirect('/admin', 'saved');
}

/** Sends Bas the confirmation email for this tasting, as a guest would get it. */
export async function testEmail(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t || !c.user) return redirect('/admin');
  const dates = await getDates(db, t.id);
  const day = addDays(todayLocal(), 14);
  const d = confOf(t, dates) ?? hostDates(dates)[0] ?? { id: 0, tasting_id: t.id, starts_at: `${day}T${defaultTime(day)}`, kind: 'set' as const };
  const mail = confirmationMail(
    t,
    d,
    { email: c.user.email, name: c.user.name, bring_bottle: 0, bottle_text: null, bottle_status: null },
    c.url.origin,
    (await getSetting(db, `extra_${t.id}`)) || undefined,
    await payLink(db),
  );
  const res = await sendMail(c.env, [{ ...mail, subject: `[test] ${mail.subject}` }]);
  return redirect(`/admin/t/${t.id}`, res.ok ? 'emailed' : 'mailfail');
}
