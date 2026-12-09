import type { Ctx } from './app';
import { page, redirect, notFound } from './app';
import { html, raw, paragraphs, safeUrl, esc } from './html';
import { getTasting, getDates, getBottles, deleteTasting, feedToken, setSetting, getSetting, getUserByEmail, type Tasting, type TastingDate, type Registration, type User } from './db';
import { BASE, randomToken, str, strs, isEmail, slugify, parseEuros, intOrNull, httpsOrEmpty, isLocalDateTime, fmtDateTime, fmtChip, euros, nowLocal } from './util';
import { statusTag, bottleTag, priceFor } from './views';
import { sendMail, emailShell, button, type Mail } from './email';
import { buildIcs } from './ics';
import { icsAttachment } from './guest';

type RegRow = Registration & Pick<User, 'name' | 'email' | 'phone' | 'allergies' | 'dietary' | 'beer_prefs' | 'untappd'>;

async function regsFor(db: D1Database, tastingId: number) {
  const regs = (
    await db
      .prepare(
        'SELECT r.*, u.name, u.email, u.phone, u.allergies, u.dietary, u.beer_prefs, u.untappd FROM registrations r JOIN users u ON u.id = r.user_id WHERE r.tasting_id = ? ORDER BY r.created_at',
      )
      .bind(tastingId)
      .all<RegRow>()
  ).results;
  const av = (
    await db.prepare('SELECT a.registration_id, a.date_id FROM availability a JOIN registrations r ON r.id = a.registration_id WHERE r.tasting_id = ?').bind(tastingId).all<{ registration_id: number; date_id: number }>()
  ).results;
  const has = (regId: number, dateId: number) => av.some((a) => a.registration_id === regId && a.date_id === dateId);
  return { regs, has };
}

const intParam = (c: Ctx) => parseInt(c.params[0], 10);

/* ---------- index ---------- */

export async function index(c: Ctx) {
  const db = c.env.DB;
  const rows = (
    await db
      .prepare(
        `SELECT t.*, (SELECT COUNT(*) FROM registrations r WHERE r.tasting_id = t.id) AS n,
         (SELECT COUNT(*) FROM registrations r WHERE r.tasting_id = t.id AND r.bring_bottle = 1 AND r.bottle_status = 'pending') AS pending,
         (SELECT starts_at FROM tasting_dates d WHERE d.id = t.confirmed_date_id) AS conf
         FROM tastings t ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'confirmed' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, t.id DESC`,
      )
      .all<Tasting & { n: number; pending: number; conf: string | null }>()
  ).results;
  const feed = `${c.url.origin}${BASE}/calendar/${await feedToken(db)}.ics`;
  const guests = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE name IS NOT NULL').first<{ n: number }>();

  return page(
    c,
    'admin',
    html`
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap">
      <h1 class="h1">admin</h1>
      <a class="btn primary" href="${BASE}/admin/new">new tasting <span class="arr">+</span></a>
    </div>
    ${!c.env.RESEND_API_KEY ? html`<div class="notice warn" style="margin-top:32px">Email is off. Add the RESEND_API_KEY secret in Cloudflare to send login links and confirmations.</div>` : ''}
    <p class="label">.tastings</p>
    ${rows.length
      ? html`<div class="scroll"><table>
        <thead><tr><th>tasting</th><th>status</th><th>date</th><th class="c">registered</th><th class="c">bottles to check</th></tr></thead>
        <tbody>${rows.map(
          (t) => html`<tr><td><a href="${BASE}/admin/t/${t.id}">${t.title}</a></td><td>${statusTag(t, !!t.conf && t.conf < nowLocal())}</td>
          <td class="muted">${t.conf ? fmtDateTime(t.conf) : '·'}</td><td class="c">${t.n}</td><td class="c ${t.pending ? 'yes' : 'muted'}">${t.pending || '·'}</td></tr>`,
        )}</tbody></table></div>`
      : html`<p class="muted">No tastings yet.</p>`}
    <p class="muted small" style="margin-top:12px">${guests?.n ?? 0} guests with a profile.</p>

    <p class="label">.your calendar</p>
    <div class="box">
      <p>Subscribe to this link in Google Calendar to see every confirmed tasting, with the guest list.</p>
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
  const dates = t ? await getDates(db, t.id) : [];
  const bottles = t ? await getBottles(db, t.id) : [];
  const v = (k: keyof Tasting) => (t ? (t[k] ?? '') : '');

  const dateRow = (d?: TastingDate) =>
    html`<div class="rowline date"><input type="hidden" name="date_id" value="${d?.id ?? ''}"><input type="datetime-local" name="date_at" value="${d?.starts_at ?? ''}" step="900"><button type="button" class="btn quiet small" data-remove>remove</button></div>`;
  const bottleRow = (b?: (typeof bottles)[number]) =>
    html`<div class="rowline"><input type="text" name="b_name" placeholder="Beer" value="${b?.name ?? ''}" maxlength="150"><input type="text" name="b_brewery" placeholder="Brewery" value="${b?.brewery ?? ''}" maxlength="150"><input type="text" name="b_style" placeholder="Style" value="${b?.style ?? ''}" maxlength="80"><input type="text" name="b_abv" placeholder="ABV" value="${b?.abv ?? ''}" maxlength="10"><input type="text" inputmode="url" name="b_url" placeholder="Untappd link" value="${b?.untappd_url ?? ''}" maxlength="300"><button type="button" class="btn quiet small" data-remove>remove</button></div>`;

  const statuses = t?.status === 'confirmed' ? ['confirmed'] : ['draft', 'open', 'done', 'cancelled'];

  return page(
    c,
    t ? `edit ${t.title}` : 'new tasting',
    html`
    <p class="mono small muted"><a href="${BASE}/admin${t ? `/t/${t.id}` : ''}" style="text-decoration:none">← back</a></p>
    <h1 class="h2" style="margin-top:24px">${t ? 'edit tasting' : 'new tasting'}</h1>
    ${error ? html`<div class="notice err" style="margin-top:24px">${error}</div>` : ''}
    <form class="form" method="post" action="${BASE}/admin/${t ? `t/${t.id}/edit` : 'new'}" style="max-width:none;margin-top:32px">
      <div class="split">
        <label class="field"><span>title <span class="req">*</span></span><input type="text" name="title" required maxlength="120" value="${v('title')}"></label>
        <label class="field"><span>status</span><select name="status">${statuses.map((s) => html`<option ${(t?.status ?? 'draft') === s ? raw('selected') : ''}>${s}</option>`)}</select>
          <small>Draft is only visible to you. Open lets guests register. Confirm a date from the tasting page.</small></label>
      </div>
      <label class="field"><span>description</span><textarea name="description" maxlength="3000">${v('description')}</textarea></label>
      <div class="split">
        <label class="field"><span>price per person (€)</span><input type="text" name="price" inputmode="decimal" value="${t?.price_cents != null ? (t.price_cents / 100).toString().replace('.', ',') : ''}" placeholder="25"></label>
        <label class="field"><span>max people</span><input type="number" name="capacity" min="1" max="200" value="${v('capacity')}"></label>
        <label class="field"><span>address</span><input type="text" name="location" maxlength="200" value="${v('location')}"><small>Only shown to confirmed guests.</small></label>
        <label class="field"><span>length in minutes</span><input type="number" name="duration_min" min="30" max="720" step="15" value="${t?.duration_min ?? 180}"></label>
        <label class="field"><span>tikkie link</span><input type="text" inputmode="url" name="tikkie_url" maxlength="300" value="${v('tikkie_url')}" placeholder="https://tikkie.me/pay/…"><small>Goes in the confirmation email. You can also add it when you confirm.</small></label>
        <label class="field"><span>discount for an approved bottle (€)</span><input type="text" name="bottle_discount" inputmode="decimal" value="${t?.bottle_discount_cents != null ? (t.bottle_discount_cents / 100).toString().replace('.', ',') : ''}" placeholder="25"><small>Leave empty for no discount.</small></label>
        <label class="field"><span>tikkie link with discount</span><input type="text" inputmode="url" name="tikkie_url_discount" maxlength="300" value="${v('tikkie_url_discount')}" placeholder="https://tikkie.me/pay/…"><small>Sent to guests whose bottle you approved.</small></label>
        <label class="field"><span>when, roughly</span><input type="text" name="date_hint" maxlength="80" value="${v('date_hint')}" placeholder="March to April 2027"><small>Shown until you add real dates.</small></label>
      </div>

      <p class="label">.the brewery</p>
      <div class="split">
        <label class="field"><span>brewery name</span><input type="text" name="brewery_name" maxlength="120" value="${v('brewery_name')}"></label>
        <label class="field"><span>where</span><input type="text" name="brewery_location" maxlength="120" value="${v('brewery_location')}" placeholder="Copenhagen, Denmark"></label>
        <label class="field"><span>website</span><input type="text" inputmode="url" name="brewery_url" maxlength="300" value="${v('brewery_url')}"></label>
        <label class="field"><span>untappd page</span><input type="text" inputmode="url" name="brewery_untappd" maxlength="300" value="${v('brewery_untappd')}"></label>
      </div>
      <label class="field"><span>about the brewery</span><textarea name="brewery_info" maxlength="5000">${v('brewery_info')}</textarea></label>

      <p class="label">.possible dates</p>
      <p class="muted small">Guests tick the dates that work. You pick one afterwards.${t?.status === 'confirmed' ? ' The confirmed date cannot be removed.' : ''}</p>
      <div class="rows" id="dates">${dates.length ? dates.map(dateRow) : dateRow()}</div>
      <div><button type="button" class="btn quiet small" data-add="dates">add a date</button></div>
      <template id="tpl-dates">${dateRow()}</template>

      <p class="label">.the bottles</p>
      <div class="rows" id="bottles">${bottles.length ? bottles.map(bottleRow) : bottleRow()}</div>
      <div><button type="button" class="btn quiet small" data-add="bottles">add a bottle</button></div>
      <template id="tpl-bottles">${bottleRow()}</template>

      <div style="margin-top:24px"><button class="btn primary" type="submit">save <span class="arr">↗</span></button></div>
    </form>
    <script>
      document.addEventListener('click', (e) => {
        const add = e.target.closest('[data-add]');
        if (add) { const id = add.dataset.add; document.getElementById(id).append(document.getElementById('tpl-' + id).content.cloneNode(true)); }
        const rm = e.target.closest('[data-remove]');
        if (rm) rm.closest('.rowline').remove();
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
  let status = str(f, 'status');
  if (t?.status === 'confirmed') status = 'confirmed';
  else if (!['draft', 'open', 'done', 'cancelled'].includes(status)) status = 'draft';

  // Dates: keep ids so existing availability survives edits.
  const dateIds = strs(f, 'date_id');
  const dateAts = strs(f, 'date_at');
  const dateRows: { id: number | null; at: string }[] = [];
  for (let i = 0; i < dateAts.length; i++) {
    if (!dateAts[i]) continue;
    if (!isLocalDateTime(dateAts[i])) return editForm(c, 'One of the dates is not a valid date and time.');
    dateRows.push({ id: intOrNull(dateIds[i] ?? ''), at: dateAts[i] });
  }
  if (t?.confirmed_date_id && !dateRows.some((d) => d.id === t.confirmed_date_id)) return editForm(c, 'The confirmed date cannot be removed. Reopen the tasting first.');

  const bottles = strs(f, 'b_name').map((name, i) => ({
    name: name.slice(0, 150),
    brewery: strs(f, 'b_brewery')[i]?.slice(0, 150) || null,
    style: strs(f, 'b_style')[i]?.slice(0, 80) || null,
    abv: strs(f, 'b_abv')[i]?.replace(',', '.').slice(0, 10) || null,
    url: httpsOrEmpty(strs(f, 'b_url')[i] ?? '') || null,
  })).filter((b) => b.name);

  const vals = {
    title,
    status,
    description: str(f, 'description', 3000) || null,
    price_cents: parseEuros(str(f, 'price')),
    capacity: intOrNull(str(f, 'capacity')),
    location: str(f, 'location', 200) || null,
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

  const existing = await getDates(db, tid);
  const keep = new Set(dateRows.filter((d) => d.id).map((d) => d.id!));
  const removed = existing.filter((d) => !keep.has(d.id)).map((d) => d.id);
  const stmts: D1PreparedStatement[] = [];
  for (const rid of removed) {
    stmts.push(db.prepare('DELETE FROM availability WHERE date_id = ?').bind(rid), db.prepare('DELETE FROM tasting_dates WHERE id = ?').bind(rid));
  }
  for (const d of dateRows) {
    if (d.id && existing.some((e) => e.id === d.id)) stmts.push(db.prepare('UPDATE tasting_dates SET starts_at = ? WHERE id = ?').bind(d.at, d.id));
    else stmts.push(db.prepare('INSERT INTO tasting_dates (tasting_id, starts_at) VALUES (?, ?)').bind(tid, d.at));
  }
  stmts.push(db.prepare('DELETE FROM bottles WHERE tasting_id = ?').bind(tid));
  bottles.forEach((b, i) =>
    stmts.push(db.prepare('INSERT INTO bottles (tasting_id, sort, name, brewery, style, abv, untappd_url) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(tid, i, b.name, b.brewery, b.style, b.abv, b.url)),
  );
  await db.batch(stmts);
  return redirect(`/admin/t/${tid}`, 'saved');
}

export async function remove(c: Ctx) {
  await deleteTasting(c.env.DB, intParam(c));
  return redirect('/admin', 'saved');
}

export async function setStatus(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const s = str(await c.req.formData(), 'status');
  if (!['draft', 'open', 'done', 'cancelled'].includes(s)) return redirect(`/admin/t/${t.id}`);
  await db.prepare("UPDATE tastings SET status = ?, updated_at = datetime('now') WHERE id = ?").bind(s, t.id).run();
  return redirect(`/admin/t/${t.id}`, 'saved');
}

/* ---------- tasting overview ---------- */

export async function tasting(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const dates = await getDates(db, t.id);
  const { regs, has } = await regsFor(db, t.id);
  const counts = dates.map((d) => regs.filter((r) => has(r.id, d.id)).length);
  const max = Math.max(0, ...counts);
  const conf = dates.find((d) => d.id === t.confirmed_date_id);
  const isOpen = t.status === 'open';
  const isConf = t.status === 'confirmed';
  const attending = regs.filter((r) => r.status === 'attending');
  const bottleReqs = regs.filter((r) => r.bring_bottle);

  return page(
    c,
    t.title,
    html`
    <p class="mono small muted"><a href="${BASE}/admin" style="text-decoration:none">← admin</a></p>
    <div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:24px">
      <h1 class="h2">${t.title}</h1>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start;padding-top:8px">${statusTag(t, false)}</div>
    </div>
    <p class="muted" style="margin-top:8px">${conf ? `${fmtDateTime(conf.starts_at)} · ${attending.length} on the list` : `${regs.length} registered · ${dates.length ? `${dates.length} possible dates` : t.date_hint || 'no dates yet'}`}${t.price_cents != null ? ` · ${euros(t.price_cents)} pp` : ''}${t.bottle_discount_cents ? ` · ${euros(t.bottle_discount_cents)} off with a bottle` : ''}${t.capacity ? ` · max ${t.capacity}` : ''}</p>
    <div class="actions" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:24px">
      <a class="btn small" href="${BASE}/admin/t/${t.id}/edit">edit</a>
      <a class="btn small quiet" href="${BASE}/t/${t.slug}">view as guest ↗</a>
      ${t.status === 'draft' ? statusBtn(t, 'open', 'open for registration', 'primary') : ''}
      ${isConf ? html`<form class="inline" method="post" action="${BASE}/admin/t/${t.id}/reopen" onsubmit="return confirm('Back to picking a date? Guests keep their registrations.')"><button class="btn small quiet" type="submit">change the date</button></form>` : ''}
      ${isConf ? statusBtn(t, 'done', 'mark as done', 'quiet') : ''}
    </div>

    <p class="label">.dates</p>
    ${dates.length && regs.length
      ? html`<div class="scroll"><table>
        <thead><tr><th>guest</th>${dates.map((d) => {
          const ch = fmtChip(d.starts_at);
          return html`<th class="c ${d.id === t.confirmed_date_id ? 'best' : ''}">${ch.day}<br>${ch.time}</th>`;
        })}${isConf ? html`<th>on the list</th>` : ''}</tr></thead>
        <tbody>${regs.map(
          (r) => html`<tr><td>${r.name}</td>${dates.map((d) => html`<td class="c ${has(r.id, d.id) ? 'yes' : 'muted'}">${has(r.id, d.id) ? '●' : '·'}</td>`)}
          ${isConf ? html`<td><span class="${r.status === 'attending' ? 'yes' : 'muted'}">${r.status === 'attending' ? 'yes' : 'no'}</span>
            <form class="inline" method="post" action="${BASE}/admin/r/${r.id}/attend"><input type="hidden" name="action" value="${r.status === 'attending' ? 'remove' : 'add'}">
            <button class="linkbtn small" type="submit" style="margin-left:8px">${r.status === 'attending' ? 'remove' : 'add and email'}</button></form></td>` : ''}</tr>`,
        )}</tbody>
        <tfoot><tr><td>total</td>${counts.map((n, i) => html`<td class="c ${n === max && n > 0 ? 'yes' : ''}">${n}</td>`)}${isConf ? html`<td>${attending.length}</td>` : ''}</tr>
        ${isOpen ? html`<tr><td></td>${dates.map((d) => html`<td class="c"><a class="btn small ${counts[dates.indexOf(d)] === max && max > 0 ? 'primary' : 'quiet'}" href="${BASE}/admin/t/${t.id}/confirm?date=${d.id}">pick</a></td>`)}</tr>` : ''}</tfoot>
      </table></div>`
      : html`<p class="muted">${dates.length ? 'No registrations yet.' : 'No dates yet. Add some in edit.'}</p>`}

    ${bottleReqs.length ? html`<p class="label">.bottles guests want to bring</p>
    <div class="scroll"><table><tbody>${bottleReqs.map(
      (r) => html`<tr><td>${r.name}</td><td>${r.bottle_text || html`<span class="muted">not sure yet</span>`}</td><td>${bottleTag(r)}</td>
      <td style="white-space:nowrap;text-align:right">
        <form class="inline" method="post" action="${BASE}/admin/r/${r.id}/bottle"><input type="hidden" name="s" value="approved"><button class="btn small ${r.bottle_status === 'approved' ? 'primary' : 'quiet'}" type="submit">approve</button></form>
        <form class="inline" method="post" action="${BASE}/admin/r/${r.id}/bottle"><input type="hidden" name="s" value="denied"><button class="btn small ${r.bottle_status === 'denied' ? 'danger' : 'quiet'}" type="submit">decline</button></form>
      </td></tr>`,
    )}</tbody></table></div>
    <p class="muted small" style="margin-top:8px">The guest gets a short email when you approve or decline.</p>` : ''}

    ${regs.length ? html`<p class="label">.guests</p>
    <div class="scroll"><table>
      <thead><tr><th>name</th><th>contact</th><th>allergies</th><th>diet</th><th>likes</th><th>note</th></tr></thead>
      <tbody>${regs.map(
        (r) => html`<tr${r.status === 'not_selected' ? raw(' class="muted"') : ''}><td>${r.name}${r.untappd ? html`<br><a class="small" href="https://untappd.com/user/${encodeURIComponent(r.untappd)}" target="_blank" rel="noopener" style="color:var(--green)">untappd ↗</a>` : ''}</td>
        <td class="small"><a href="mailto:${r.email}">${r.email}</a><br><a href="tel:${(r.phone ?? '').replace(/\s/g, '')}">${r.phone}</a></td>
        <td class="${r.allergies ? '' : 'muted'}">${r.allergies || '·'}</td><td class="${r.dietary ? '' : 'muted'}">${r.dietary || '·'}</td>
        <td class="small">${r.beer_prefs || html`<span class="muted">·</span>`}</td><td class="small">${r.note || html`<span class="muted">·</span>`}</td></tr>`,
      )}</tbody></table></div>` : ''}

    ${t.status === 'open' || t.status === 'confirmed' ? html`<p class="label">.add a guest</p>
    <form class="form" method="post" action="${BASE}/admin/t/${t.id}/guest">
      <div class="split">
        <label class="field"><span>name</span><input type="text" name="name" required maxlength="100"></label>
        <label class="field"><span>email</span><input type="email" name="email" required maxlength="200"></label>
      </div>
      <small class="muted small">${isConf ? 'They go straight on the list and get the confirmation email.' : 'They get an email with a link to tick the dates that work.'} They fill in phone, allergies and diet the first time they log in.</small>
      <div><button class="btn small primary" type="submit">add ${isConf ? 'and confirm' : 'and invite'}</button></div>
    </form>` : ''}

    ${regs.length ? html`<p class="label">.email guests</p>
    <form class="form" method="post" action="${BASE}/admin/t/${t.id}/email">
      <label class="field"><span>to</span><select name="to">
        ${isConf ? html`<option value="attending">everyone on the list (${attending.length})</option>` : ''}
        <option value="all">everyone registered (${regs.length})</option>
      </select></label>
      <label class="field"><span>subject</span><input type="text" name="subject" required maxlength="150" value="${t.title}"></label>
      <label class="field"><span>message</span><textarea name="body" required maxlength="5000" style="min-height:180px"></textarea><small>Each guest gets their own email. Replies go to you.</small></label>
      <div><button class="btn primary" type="submit">send <span class="arr">↗</span></button></div>
    </form>` : ''}

    <hr>
    <div class="actions" style="display:flex;gap:12px;flex-wrap:wrap">
      ${t.status !== 'cancelled' && t.status !== 'done' ? statusBtn(t, 'cancelled', 'cancel tasting', 'quiet') : ''}
      ${t.status === 'cancelled' || t.status === 'done' ? statusBtn(t, 'draft', 'back to draft', 'quiet') : ''}
      <form class="inline" method="post" action="${BASE}/admin/t/${t.id}/delete" onsubmit="return confirm('Delete this tasting and every registration for it?')"><button class="btn small danger" type="submit">delete</button></form>
    </div>`,
  );
}

function statusBtn(t: Tasting, s: string, label: string, kind: string) {
  return html`<form class="inline" method="post" action="${BASE}/admin/t/${t.id}/status"><input type="hidden" name="status" value="${s}"><button class="btn small ${kind}" type="submit">${label}</button></form>`;
}

/* ---------- confirm a date ---------- */

export async function confirmForm(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const dates = await getDates(db, t.id);
  const d = dates.find((x) => x.id === Number(c.url.searchParams.get('date')));
  if (!d) return redirect(`/admin/t/${t.id}`);
  const { regs, has } = await regsFor(db, t.id);
  const avail = regs.filter((r) => has(r.id, d.id));
  const over = t.capacity && avail.length > t.capacity;

  return page(
    c,
    'confirm date',
    html`<div class="narrow">
    <p class="mono small muted"><a href="${BASE}/admin/t/${t.id}" style="text-decoration:none">← ${t.title}</a></p>
    <h1 class="h2" style="margin-top:24px">${fmtDateTime(d.starts_at)}</h1>
    <p class="lede">${avail.length} of ${regs.length} can make it.${t.capacity ? ` Max ${t.capacity}.` : ''}</p>
    ${over ? html`<div class="notice warn" style="margin-top:24px">More people than seats. Untick the ones you can't fit.</div>` : ''}
    <form class="form" method="post" action="${BASE}/admin/t/${t.id}/confirm" style="margin-top:32px">
      <input type="hidden" name="date" value="${d.id}">
      <fieldset><legend>who's in</legend>
      ${regs.map(
        (r) => html`<label class="check"><input type="checkbox" name="reg" value="${r.id}" ${has(r.id, d.id) ? raw('checked') : ''}> <span>${r.name} ${has(r.id, d.id) ? '' : html`<span class="muted small">(didn't tick this date)</span>`} ${r.bring_bottle ? bottleTag(r) : ''}</span></label>`,
      )}
      </fieldset>
      <label class="field"><span>tikkie link</span><input type="text" inputmode="url" name="tikkie_url" maxlength="300" value="${t.tikkie_url ?? ''}" placeholder="https://tikkie.me/pay/…"></label>
      ${t.bottle_discount_cents ? html`<label class="field"><span>tikkie link with bottle discount</span><input type="text" inputmode="url" name="tikkie_url_discount" maxlength="300" value="${t.tikkie_url_discount ?? ''}" placeholder="https://tikkie.me/pay/…"><small>For guests whose bottle you approved.</small></label>` : ''}
      <label class="field"><span>address</span><input type="text" name="location" maxlength="200" value="${t.location ?? ''}"></label>
      <label class="field"><span>extra note in the email</span><textarea name="extra" maxlength="2000" placeholder="Optional"></textarea></label>
      <p class="muted small">Everyone ticked gets a confirmation email with the date, address, Tikkie link and a calendar file. After this they can no longer cancel online.</p>
      <div><button class="btn primary" type="submit">confirm and send <span class="arr">↗</span></button></div>
    </form></div>`,
  );
}

function confirmationMail(t: Tasting, d: TastingDate, r: RegRow, origin: string, extra?: string): Mail {
  const first = (r.name || '').split(' ')[0];
  const url = `${origin}${BASE}/t/${t.slug}`;
  const pay = priceFor(t, r);
  const tikkie = safeUrl(pay.tikkie);
  const bottle = r.bring_bottle
    ? `<p>Your bottle: <b>${esc(r.bottle_text || 'to be decided')}</b>. ${r.bottle_status === 'approved' ? 'Approved, bring it.' : r.bottle_status === 'denied' ? "This time I'll skip it. Thanks for offering." : "I'll confirm it soon."}</p>`
    : '';
  const extraHtml = extra ? paragraphs(extra).s : '';
  return {
    to: r.email,
    subject: `You're in: ${t.title}, ${fmtDateTime(d.starts_at)}`,
    html: emailShell(
      `<p>Hi ${esc(first)},</p>
       <p>The date is set. See you at <b>${esc(t.title)}</b>.</p>
       <table style="margin:20px 0;border-collapse:collapse;font-size:15px">
        <tr><td style="color:#888;padding:4px 16px 4px 0">when</td><td><b>${esc(fmtDateTime(d.starts_at))}</b></td></tr>
        ${t.location ? `<tr><td style="color:#888;padding:4px 16px 4px 0">where</td><td>${esc(t.location)}</td></tr>` : ''}
        ${pay.cents ? `<tr><td style="color:#888;padding:4px 16px 4px 0">price</td><td>${esc(euros(pay.cents))}${pay.discounted ? ' (with your bottle discount)' : ''}</td></tr>` : ''}
       </table>
       ${tikkie && pay.cents ? `<p>Please pay before the tasting.</p>${button(tikkie, `Pay ${euros(pay.cents)} with Tikkie`)}` : ''}
       ${bottle}
       ${extraHtml}
       <p>The calendar file is attached. You can also download it from <a href="${esc(url)}">the tasting page</a>.</p>
       <p style="font-size:14px;color:#666">The date is confirmed, so you can no longer cancel online. If something comes up, reply to this email.</p>`,
    ),
    text: `Hi ${first},\n\nThe date is set for ${t.title}: ${fmtDateTime(d.starts_at)}.${t.location ? `\nWhere: ${t.location}` : ''}${pay.cents ? `\nPrice: ${euros(pay.cents)}` : ''}${tikkie ? `\nPay here: ${tikkie}` : ''}${extra ? `\n\n${extra}` : ''}\n\n${url}\n\nReply to this email if something comes up.`,
    attachments: [icsAttachment(t, d, origin, r)],
  };
}

export async function confirm(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  const f = await c.req.formData();
  const d = (await getDates(db, t.id)).find((x) => x.id === Number(str(f, 'date')));
  if (!d) return redirect(`/admin/t/${t.id}`);
  const picked = new Set(strs(f, 'reg').map(Number));
  const tikkie = httpsOrEmpty(str(f, 'tikkie_url', 300)) || null;
  const tikkieDiscount = httpsOrEmpty(str(f, 'tikkie_url_discount', 300)) || t.tikkie_url_discount;
  const location = str(f, 'location', 200) || null;
  const { regs } = await regsFor(db, t.id);

  await db.batch([
    db.prepare("UPDATE tastings SET status = 'confirmed', confirmed_date_id = ?, tikkie_url = ?, tikkie_url_discount = ?, location = ?, updated_at = datetime('now') WHERE id = ?").bind(d.id, tikkie, tikkieDiscount, location, t.id),
    ...regs.map((r) => db.prepare('UPDATE registrations SET status = ? WHERE id = ?').bind(picked.has(r.id) ? 'attending' : 'not_selected', r.id)),
  ]);
  const t2 = { ...t, status: 'confirmed' as const, confirmed_date_id: d.id, tikkie_url: tikkie, tikkie_url_discount: tikkieDiscount, location };
  const res = await sendMail(
    c.env,
    regs.filter((r) => picked.has(r.id)).map((r) => confirmationMail(t2, d, r, c.url.origin, str(f, 'extra', 2000) || undefined)),
  );
  if (str(f, 'extra')) await setSetting(db, `extra_${t.id}`, str(f, 'extra', 2000));
  return redirect(`/admin/t/${t.id}`, res.ok ? 'confirmed' : 'mailfail');
}

export async function reopen(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t) return notFound(c);
  await db.batch([
    db.prepare("UPDATE tastings SET status = 'open', confirmed_date_id = NULL, updated_at = datetime('now') WHERE id = ?").bind(t.id),
    db.prepare("UPDATE registrations SET status = 'interested' WHERE tasting_id = ?").bind(t.id),
  ]);
  return redirect(`/admin/t/${t.id}`, 'reopened');
}

/* ---------- guest actions ---------- */

async function regWithUser(db: D1Database, id: number) {
  return db
    .prepare('SELECT r.*, u.name, u.email, u.phone, u.allergies, u.dietary, u.beer_prefs, u.untappd FROM registrations r JOIN users u ON u.id = r.user_id WHERE r.id = ?')
    .bind(id)
    .first<RegRow>();
}

export async function bottle(c: Ctx) {
  const db = c.env.DB;
  const r = await regWithUser(db, intParam(c));
  if (!r || !r.bring_bottle) return redirect('/admin');
  const s = str(await c.req.formData(), 's');
  if (!['approved', 'denied'].includes(s)) return redirect(`/admin/t/${r.tasting_id}`);
  if (r.bottle_status === s) return redirect(`/admin/t/${r.tasting_id}`);
  await db.prepare('UPDATE registrations SET bottle_status = ? WHERE id = ?').bind(s, r.id).run();
  const t = (await getTasting(db, r.tasting_id))!;
  const what = r.bottle_text ? `your ${esc(r.bottle_text)}` : 'a bottle';
  const res = await sendMail(c.env, [
    {
      to: r.email,
      subject: s === 'approved' ? `Bring it: your bottle for ${t.title}` : `About your bottle for ${t.title}`,
      html: emailShell(
        s === 'approved'
          ? `<p>Hi ${esc((r.name || '').split(' ')[0])},</p><p>Yes, bring ${what} to <b>${esc(t.title)}</b>. Looking forward to it.</p>${r.bottle_text ? '' : '<p>Let me know which one when you have decided. Reply to this email.</p>'}`
          : `<p>Hi ${esc((r.name || '').split(' ')[0])},</p><p>Thanks for offering ${what} for <b>${esc(t.title)}</b>. The line-up is full this time, so leave it in your cellar. Your spot is not affected.</p>`,
      ),
      text: s === 'approved' ? `Yes, bring ${r.bottle_text || 'a bottle'} to ${t.title}.` : `Thanks for offering ${r.bottle_text || 'a bottle'} for ${t.title}. The line-up is full this time.`,
    },
  ]);
  return redirect(`/admin/t/${r.tasting_id}`, res.ok ? 'saved' : 'mailfail');
}

export async function attend(c: Ctx) {
  const db = c.env.DB;
  const r = await regWithUser(db, intParam(c));
  if (!r) return redirect('/admin');
  const t = await getTasting(db, r.tasting_id);
  if (!t || t.status !== 'confirmed') return redirect(`/admin/t/${r.tasting_id}`);
  const action = str(await c.req.formData(), 'action');
  if (action === 'remove') {
    await db.prepare("UPDATE registrations SET status = 'not_selected' WHERE id = ?").bind(r.id).run();
    return redirect(`/admin/t/${t.id}`, 'saved');
  }
  await db.prepare("UPDATE registrations SET status = 'attending' WHERE id = ?").bind(r.id).run();
  const d = (await getDates(db, t.id)).find((x) => x.id === t.confirmed_date_id)!;
  const res = await sendMail(c.env, [confirmationMail(t, d, { ...r, status: 'attending' }, c.url.origin, (await getSetting(db, `extra_${t.id}`)) || undefined)]);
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
      .prepare("SELECT t.*, d.starts_at FROM tastings t JOIN tasting_dates d ON d.id = t.confirmed_date_id WHERE t.status IN ('confirmed','done')")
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
        location: t.location,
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

/* ---------- add a guest by hand ---------- */

export async function addGuest(c: Ctx) {
  const db = c.env.DB;
  const t = await getTasting(db, intParam(c));
  if (!t || !['open', 'confirmed'].includes(t.status)) return redirect('/admin');
  const f = await c.req.formData();
  const name = str(f, 'name', 100);
  const email = str(f, 'email', 200).toLowerCase();
  if (!name || !isEmail(email)) return redirect(`/admin/t/${t.id}`);
  await db.prepare('INSERT INTO users (email, name) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET name = COALESCE(users.name, excluded.name)').bind(email, name).run();
  const u = (await getUserByEmail(db, email))!;
  const status = t.status === 'confirmed' ? 'attending' : 'interested';
  await db
    .prepare('INSERT INTO registrations (tasting_id, user_id, status) VALUES (?, ?, ?) ON CONFLICT(tasting_id, user_id) DO UPDATE SET status = excluded.status')
    .bind(t.id, u.id, status)
    .run();
  const reg = await db.prepare('SELECT id FROM registrations WHERE tasting_id = ? AND user_id = ?').bind(t.id, u.id).first<{ id: number }>();
  const r = (await regWithUser(db, reg!.id))!;
  const url = `${c.url.origin}${BASE}/t/${t.slug}`;
  let mail: Mail;
  if (status === 'attending') {
    const d = (await getDates(db, t.id)).find((x) => x.id === t.confirmed_date_id)!;
    mail = confirmationMail(t, d, r, c.url.origin, (await getSetting(db, `extra_${t.id}`)) || undefined);
  } else {
    mail = {
      to: email,
      subject: `You're invited: ${t.title}`,
      html: emailShell(
        `<p>Hi ${esc(name.split(' ')[0])},</p><p>I added you to <b>${esc(t.title)}</b>. Log in with this email address to tick the dates that work and fill in allergies and diet.</p>${button(url, 'Open the tasting')}`,
      ),
      text: `I added you to ${t.title}. Log in with this email address to tick the dates that work: ${url}`,
    };
  }
  const res = await sendMail(c.env, [mail]);
  return redirect(`/admin/t/${t.id}`, res.ok ? 'emailed' : 'mailfail');
}
