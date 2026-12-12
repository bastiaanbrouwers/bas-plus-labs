import type { Env } from './app';
import { esc } from './html';

export interface Attachment {
  filename: string;
  content: string; // base64
  content_type?: string;
}

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: Attachment[];
  image?: string; // absolute URL of the tasting photo, shown as the email header
}

const DEFAULT_FROM = 'Bas Brouwers <tastings@bas.plus>';

/**
 * Sends through Resend. Without RESEND_API_KEY nothing goes out: mails are logged,
 * and with DEV=1 they land in the dev outbox at /beertastings/dev/outbox.
 */
export async function sendMail(env: Env, mails: Mail[]): Promise<{ ok: boolean; error?: string }> {
  if (!mails.length) return { ok: true };
  const from = env.MAIL_FROM || DEFAULT_FROM;
  const replyTo = env.REPLY_TO || env.ADMIN_EMAIL || undefined;

  if (!env.RESEND_API_KEY) {
    for (const m of mails) {
      console.log(`[mail not sent, no RESEND_API_KEY] to=${m.to} subject=${m.subject}`);
      if (env.DEV === '1') {
        await env.DB.prepare('INSERT INTO dev_outbox (to_addr, subject, html, attachments) VALUES (?, ?, ?, ?)')
          .bind(m.to, m.subject, m.image ? withHeader(m.html, m.image) : m.html, JSON.stringify(m.attachments ?? []))
          .run();
      }
    }
    return env.DEV === '1' ? { ok: true } : { ok: false, error: 'Email is not set up yet (RESEND_API_KEY missing).' };
  }

  const payload = (m: Mail) => ({
    from,
    to: [m.to],
    subject: m.subject,
    html: m.image ? withHeader(m.html, m.image) : m.html,
    text: m.text,
    ...(replyTo ? { reply_to: replyTo } : {}),
    ...(m.attachments?.length ? { attachments: m.attachments } : {}),
  });

  const post = async (path: string, body: unknown) => {
    const r = await fetch(`https://api.resend.com${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
  };

  try {
    // Batch sends can't carry attachments, so those go one by one.
    const withFiles = mails.filter((m) => m.attachments?.length);
    const plain = mails.filter((m) => !m.attachments?.length);
    for (const m of withFiles) await post('/emails', payload(m));
    if (plain.length === 1) await post('/emails', payload(plain[0]));
    else for (let i = 0; i < plain.length; i += 100) await post('/emails/batch', plain.slice(i, i + 100).map(payload));
    return { ok: true };
  } catch (e) {
    console.error(e);
    return { ok: false, error: String((e as Error).message) };
  }
}

const HEADER_MARK = '<!--header-->';

function withHeader(html: string, src: string) {
  return html.replace(HEADER_MARK, `<img src="${esc(src)}" alt="" width="520" style="display:block;width:100%;height:auto;border-radius:8px 8px 0 0">`);
}

/** Shared light email shell. Body is trusted HTML built with escaped values. */
export function emailShell(bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f4f2;padding:32px 16px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111;line-height:1.55;font-size:16px">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden">
${HEADER_MARK}
<div style="padding:32px">
<p style="margin:0 0 24px;font-family:ui-monospace,Menlo,monospace;font-size:13px;color:#666">.beer tastings</p>
${bodyHtml}
<p style="margin:32px 0 0;font-size:13px;color:#888">Bas Brouwers · bas.plus/beertastings</p>
</div>
</div></body></html>`;
}

export function button(href: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${esc(href)}" style="display:inline-block;background:#000;color:#fff;text-decoration:none;padding:12px 20px;border-radius:4px;font-weight:600">${esc(label)}</a></p>`;
}
