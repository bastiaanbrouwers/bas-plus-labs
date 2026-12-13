// Everything a guest gets once they are on the list: the calendar file and the confirmation email.
import type { Tasting, TastingDate, Registration } from './db';
import { esc, paragraphs, safeUrl } from './html';
import { BASE, fmtDateTime, euros, base64Utf8 } from './util';
import { priceFor, priceText, imageUrl, placeOf } from './views';
import { buildIcs } from './ics';
import { emailShell, button, type Mail } from './email';

type Guest = Pick<Registration, 'bring_bottle' | 'bottle_text' | 'bottle_status'> & { email: string; name: string | null };

export function tastingIcs(t: Tasting, conf: TastingDate, origin: string, r?: Guest | null, defaultPay?: string | null) {
  const lines = ['Beer tasting hosted by Bas Brouwers.'];
  if (t.brewery_name) lines.push(`Brewery: ${t.brewery_name}`);
  const pay = priceFor(t, r ?? null, defaultPay);
  if (pay.estimate) lines.push(`Price: about ${priceText(t)}. The final amount follows.`);
  else if (pay.cents) lines.push(`Price: ${euros(pay.cents)}${safeUrl(pay.tikkie) ? `. Pay here: ${pay.tikkie}` : ''}`);
  if (r?.bring_bottle) lines.push(`Your bottle: ${r.bottle_text || 'to be decided'}`);
  lines.push(`${origin}${BASE}/t/${t.slug}`);
  return buildIcs([
    {
      uid: `tasting-${t.id}@bas.plus`,
      start: conf.starts_at,
      durationMin: t.duration_min || 180,
      summary: `Beer tasting: ${t.title}`,
      location: t.location ? `${placeOf(t)}, ${t.location}` : placeOf(t),
      description: lines.join('\n'),
      url: `${origin}${BASE}/t/${t.slug}`,
    },
  ]);
}

export const icsAttachment = (t: Tasting, conf: TastingDate, origin: string, r?: Guest | null, defaultPay?: string | null) => ({
  filename: `${t.slug}.ics`,
  content: base64Utf8(tastingIcs(t, conf, origin, r, defaultPay)),
  content_type: 'text/calendar',
});

export function confirmationMail(t: Tasting, d: TastingDate, r: Guest, origin: string, extra?: string, defaultPay?: string | null): Mail {
  const first = (r.name || '').split(' ')[0];
  const url = `${origin}${BASE}/t/${t.slug}`;
  const pay = priceFor(t, r, defaultPay);
  const tikkie = safeUrl(pay.tikkie);
  const bottle = r.bring_bottle
    ? `<p>Your bottle: <b>${esc(r.bottle_text || 'to be decided')}</b>. ${r.bottle_status === 'approved' ? 'Approved, bring it.' : r.bottle_status === 'denied' ? "This time I'll skip it. Thanks for offering." : "I'll confirm it soon."}</p>`
    : '';
  const row = (k: string, v: string) => `<tr><td style="color:#888;padding:4px 16px 4px 0">${k}</td><td>${v}</td></tr>`;
  return {
    to: r.email,
    subject: `You're in: ${t.title}, ${fmtDateTime(d.starts_at)}`,
    html: emailShell(
      `<p>Hi ${esc(first)},</p>
       <p>The date is set. See you at <b>${esc(t.title)}</b>.</p>
       <table style="margin:20px 0;border-collapse:collapse;font-size:15px">
        ${row('when', `<b>${esc(fmtDateTime(d.starts_at))}</b>`)}
        ${row('where', esc(placeOf(t)) + (t.location ? `<br>${esc(t.location)}` : ''))}
        ${pay.estimate ? row('price', `about ${esc(priceText(t) ?? '')}. I send the final amount and payment link before the tasting.`) : pay.cents ? row('price', esc(euros(pay.cents)) + (pay.discounted ? ' (with your bottle discount)' : '')) : t.price_cents === null ? row('price', 'follows soon') : ''}
       </table>
       ${tikkie && pay.cents ? `<p>Please pay <b>${esc(euros(pay.cents))}</b> before the tasting, with "${esc(t.title.split(':')[0])}" as the description.</p>${button(tikkie, `Pay ${euros(pay.cents)}`)}` : ''}
       ${bottle}
       ${extra ? paragraphs(extra).s : ''}
       <p>The calendar file is attached. You can also download it from <a href="${esc(url)}">the tasting page</a>.</p>
       <p style="font-size:14px;color:#666">The date is confirmed, so you can no longer cancel online. If something comes up, reply to this email.</p>`,
    ),
    text: `Hi ${first},\n\nThe date is set for ${t.title}: ${fmtDateTime(d.starts_at)}.\nWhere: ${placeOf(t)}${t.location ? `, ${t.location}` : ''}${pay.estimate ? `\nPrice: about ${priceText(t)}, final amount follows` : pay.cents ? `\nPrice: ${euros(pay.cents)}` : ''}${tikkie && pay.cents ? `\nPay here: ${tikkie}` : ''}${extra ? `\n\n${extra}` : ''}\n\n${url}\n\nReply to this email if something comes up.`,
    attachments: [icsAttachment(t, d, origin, r, defaultPay)],
    image: origin + imageUrl(t),
  };
}
