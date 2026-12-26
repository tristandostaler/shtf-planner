// Plain text from the non-PDF documents a household keeps with its equipment: saved emails (.eml), web pages / HTML
// emails and text files. Used to index receipts and warranty confirmations so the assistant can read them.
// Nothing here runs or renders the content: it only decodes and strips it.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', pound: '£', copy: '©', reg: '®', trade: '™', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»' };

const decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
  }
  return ENTITIES[e.toLowerCase()] ?? m;
});

const tidy = (s) => s.replace(/\r\n?/g, '\n').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Readable text of an HTML document: block elements become line breaks, links keep their address. */
export function htmlToText(html) {
  let s = String(html || '');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|head|title|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<a\b[^>]*href\s*=\s*["']?(https?:[^"'\s>]+)[^>]*>([\s\S]*?)<\/a\s*>/gi, (m, href, inner) => {
      const text = inner.replace(/<[^>]*>/g, '').trim();
      return text && !href.includes(text) ? `${inner} (${href})` : inner || href;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|header|footer|blockquote)\s*>/gi, '\n')
    .replace(/<(td|th)\b[^>]*>/gi, ' ')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<[^>]*>/g, '');
  return tidy(decodeEntities(s));
}

/** Text of a page for indexing: like htmlToText without the link addresses, and on one line per block. */
export const quickText = (html) => htmlToText(String(html || '').replace(/<a\b[^>]*>/gi, '').replace(/<\/a\s*>/gi, ''));

function decodeBytes(buf, charset) {
  try { return new TextDecoder(String(charset || 'utf-8').trim().toLowerCase()).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

function quotedPrintable(s) {
  const soft = s.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < soft.length; i++) {
    const c = soft[i];
    if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(soft.slice(i + 1, i + 3))) { bytes.push(parseInt(soft.slice(i + 1, i + 3), 16)); i += 2; }
    else { const b = Buffer.from(c, 'latin1'); bytes.push(b[0]); }
  }
  return Buffer.from(bytes);
}

/** RFC 2047 words in headers: =?UTF-8?B?...?= and =?ISO-8859-1?Q?...?=. */
function decodeWords(s) {
  return String(s || '').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=(\s+(?==\?))?/g, (m, cs, enc, text) => {
    const buf = enc.toUpperCase() === 'B' ? Buffer.from(text, 'base64') : quotedPrintable(text.replace(/_/g, ' '));
    return decodeBytes(buf, cs);
  });
}

function splitMessage(raw) {
  const m = /\r?\n\r?\n/.exec(raw);
  const head = m ? raw.slice(0, m.index) : raw;
  const body = m ? raw.slice(m.index + m[0].length) : '';
  const headers = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) { const k = line.slice(0, i).trim().toLowerCase(); if (!(k in headers)) headers[k] = line.slice(i + 1).trim(); }
  }
  return { headers, body };
}

const param = (header, name) => new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(header || '')?.slice(1).find((x) => x != null) || '';

/** The best text of one MIME part: { text, html } (only the first of each kind is kept). */
function partText(raw, depth = 0, out = { text: '', html: '' }) {
  if (depth > 8) return out;
  const { headers, body } = splitMessage(raw);
  const type = (headers['content-type'] || 'text/plain').toLowerCase();
  if (type.startsWith('multipart/')) {
    const boundary = param(headers['content-type'], 'boundary');
    if (!boundary) return out;
    const parts = body.split(new RegExp(`\\r?\\n?--${boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*\\r?\\n?`));
    for (const p of parts) if (p.trim()) partText(p, depth + 1, out);
    return out;
  }
  if (type.startsWith('message/rfc822')) return partText(body, depth + 1, out);
  if (/attachment/i.test(headers['content-disposition'] || '')) return out;
  const isHtml = type.startsWith('text/html');
  if (!isHtml && !type.startsWith('text/plain')) return out;
  if ((isHtml && out.html) || (!isHtml && out.text)) return out;
  const enc = (headers['content-transfer-encoding'] || '').toLowerCase();
  const bytes = enc === 'base64' ? Buffer.from(body.replace(/\s+/g, ''), 'base64') : enc === 'quoted-printable' ? quotedPrintable(body) : Buffer.from(body, 'latin1');
  const text = decodeBytes(bytes, param(headers['content-type'], 'charset') || 'utf-8');
  if (isHtml) out.html = text; else out.text = text;
  return out;
}

/** A saved email (.eml) as text: its main headers, then the plain-text body (or the HTML body made readable). */
export function emailToText(input) {
  const raw = Buffer.isBuffer(input) ? input.toString('latin1') : String(input || '');
  const { headers } = splitMessage(raw);
  const { text, html } = partText(raw);
  const body = text.trim() ? tidy(text) : htmlToText(html);
  const head = ['subject', 'from', 'to', 'date'].filter((k) => headers[k]).map((k) => `${k[0].toUpperCase()}${k.slice(1)}: ${decodeWords(headers[k])}`);
  return { subject: decodeWords(headers.subject || '').trim(), text: `${head.join('\n')}${head.length ? '\n\n' : ''}${body}`.trim() };
}

/** Text of a stored document by type. */
export function documentText(buf, mime) {
  if (mime === 'message/rfc822') return emailToText(buf);
  const s = decodeBytes(buf, 'utf-8');
  if (mime === 'text/html') {
    const title = /<title\b[^>]*>([\s\S]*?)<\/title/i.exec(s)?.[1];
    return { subject: title ? htmlToText(title) : '', text: htmlToText(s) };
  }
  return { subject: '', text: tidy(s) };
}
