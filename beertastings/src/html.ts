// Tiny HTML templating. Every interpolated value is escaped unless it is already Safe.

export class Safe {
  constructor(public readonly s: string) {}
  toString() {
    return this.s;
  }
}

const MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => MAP[c]);

function render(v: unknown): string {
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  if (v === null || v === undefined || v === false || v === true) return '';
  return esc(v);
}

export function html(strings: TemplateStringsArray, ...vals: unknown[]): Safe {
  let out = strings[0];
  vals.forEach((v, i) => {
    out += render(v) + strings[i + 1];
  });
  return new Safe(out);
}

export const raw = (s: string) => new Safe(s);

/** Only https links from stored data are ever rendered as links. */
export const safeUrl = (u?: string | null) => (u && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : '');

/** Plain text to paragraphs, escaped. */
export function paragraphs(text?: string | null): Safe {
  if (!text) return raw('');
  return raw(
    text
      .trim()
      .split(/\n\s*\n/)
      .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
      .join(''),
  );
}
