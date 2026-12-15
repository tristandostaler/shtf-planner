// Export the contacts collection as vCard, CSV (all fields, or Google Contacts' import columns), plain text,
// Markdown or JSON. Pure functions over contact rows, so they are easy to test.

const ROLE_LABEL = (r) => String(r || 'other').replace(/-/g, ' ');
const yes = (v) => v === true || v === 1 || v === '1';

/** Split a full name into given and family parts: the last word is the family name. */
export function splitName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { given: parts[0] || '', family: '' };
  return { given: parts.slice(0, -1).join(' '), family: parts[parts.length - 1] };
}

// ---------------- vCard 3.0 ----------------
// 3.0 is what iOS, macOS, Android, Google Contacts, Outlook and Thunderbird all import without complaint.
const vEsc = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');

/** Folds a content line at 75 octets (RFC 6350 3.2), never inside a multi-byte character. */
function fold(line) {
  if (Buffer.byteLength(line) <= 75) return line;
  const out = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function toVcard(contacts) {
  const lines = [];
  for (const c of contacts) {
    const { given, family } = splitName(c.name);
    const note = [c.relation && `Relation: ${c.relation}`, c.radio && `Radio: ${c.radio}`, yes(c.is_ice) && 'Emergency (ICE) contact', c.notes].filter(Boolean).join('\n');
    const cats = [ROLE_LABEL(c.role), yes(c.is_ice) && 'ICE'].filter(Boolean).map(vEsc).join(',');
    const add = (l) => lines.push(fold(l));
    add('BEGIN:VCARD');
    add('VERSION:3.0');
    add(`PRODID:-//Ready//Contacts//EN`);
    add(`FN:${vEsc(c.name)}`);
    add(`N:${vEsc(family)};${vEsc(given)};;;`);
    if (c.relation) add(`TITLE:${vEsc(c.relation)}`);
    if (c.phone) add(`TEL;TYPE=VOICE,PREF:${vEsc(c.phone)}`);
    if (c.alt_phone) add(`TEL;TYPE=VOICE:${vEsc(c.alt_phone)}`);
    if (c.email) add(`EMAIL;TYPE=INTERNET:${vEsc(c.email)}`);
    if (c.address) add(`ADR;TYPE=HOME:;;${vEsc(c.address)};;;;`);
    if (c.radio) add(`X-RADIO:${vEsc(c.radio)}`);
    if (cats) add(`CATEGORIES:${cats}`);
    if (note) add(`NOTE:${vEsc(note)}`);
    add('END:VCARD');
  }
  return lines.length ? lines.join('\r\n') + '\r\n' : '';
}

// ---------------- CSV ----------------
function csvLine(values) {
  return values.map((v) => {
    const s = v == null ? '' : String(v);
    // Spreadsheets run text starting with = + - @ as a formula: neutralise it for names and notes typed by anyone.
    const safe = /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().+-]+$/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  }).join(',');
}
const BOM = '﻿'; // so Excel opens UTF-8 correctly

export const CSV_FIELDS = ['name', 'role', 'relation', 'phone', 'alt_phone', 'email', 'address', 'radio', 'is_ice', 'notes'];

export function toCsv(contacts) {
  const rows = contacts.map((c) => csvLine(CSV_FIELDS.map((f) => (f === 'is_ice' ? (yes(c.is_ice) ? 'yes' : 'no') : c[f]))));
  return BOM + [csvLine(CSV_FIELDS), ...rows].join('\r\n') + '\r\n';
}

/** The columns Google Contacts (and most address books) read when importing a CSV. */
export function toGoogleCsv(contacts) {
  const cols = ['Name', 'Given Name', 'Family Name', 'Title', 'Notes', 'Labels', 'E-mail 1 - Type', 'E-mail 1 - Value', 'Phone 1 - Type', 'Phone 1 - Value',
    'Phone 2 - Type', 'Phone 2 - Value', 'Address 1 - Type', 'Address 1 - Formatted'];
  const rows = contacts.map((c) => {
    const { given, family } = splitName(c.name);
    const notes = [c.radio && `Radio: ${c.radio}`, yes(c.is_ice) && 'Emergency (ICE) contact', c.notes].filter(Boolean).join('\n');
    const labels = ['Ready', ROLE_LABEL(c.role), yes(c.is_ice) && 'ICE'].filter(Boolean).join(' ::: ');
    return csvLine([c.name, given, family, c.relation, notes, labels, c.email ? 'Home' : '', c.email, c.phone ? 'Mobile' : '', c.phone,
      c.alt_phone ? 'Other' : '', c.alt_phone, c.address ? 'Home' : '', c.address]);
  });
  return BOM + [csvLine(cols), ...rows].join('\r\n') + '\r\n';
}

// ---------------- text, Markdown, JSON ----------------
function details(c) {
  return [
    ['Phone', c.phone], ['Alt. phone', c.alt_phone], ['Email', c.email], ['Radio', c.radio], ['Address', c.address], ['Notes', c.notes],
  ].filter(([, v]) => v);
}

/** A plain-text list that prints well and pastes anywhere. ICE contacts come first. */
export function toText(contacts, title = 'Emergency contacts') {
  const sorted = [...contacts].sort((a, b) => Number(yes(b.is_ice)) - Number(yes(a.is_ice)));
  const out = [title, '='.repeat(title.length), ''];
  for (const c of sorted) {
    out.push(`${c.name}${yes(c.is_ice) ? '  [ICE]' : ''}`);
    out.push(`  ${ROLE_LABEL(c.role)}${c.relation ? ` - ${c.relation}` : ''}`);
    for (const [k, v] of details(c)) out.push(`  ${k}: ${String(v).replace(/\r?\n/g, '\n    ')}`);
    out.push('');
  }
  if (!sorted.length) out.push('(no contacts)', '');
  return out.join('\n');
}

const mdCell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');

export function toMarkdown(contacts, title = 'Emergency contacts') {
  const sorted = [...contacts].sort((a, b) => Number(yes(b.is_ice)) - Number(yes(a.is_ice)));
  const out = [`# ${title}`, '', '| Name | Role | Phone | Alt. phone | Email | Radio | Address | Notes |', '|---|---|---|---|---|---|---|---|'];
  for (const c of sorted) {
    out.push(`| ${mdCell(c.name)}${yes(c.is_ice) ? ' ★' : ''} | ${mdCell(ROLE_LABEL(c.role) + (c.relation ? ` (${c.relation})` : ''))} | ${mdCell(c.phone)} | ${mdCell(c.alt_phone)} | ${mdCell(c.email)} | ${mdCell(c.radio)} | ${mdCell(c.address)} | ${mdCell(c.notes)} |`);
  }
  if (sorted.some((c) => yes(c.is_ice))) out.push('', '★ = in-case-of-emergency (ICE) contact');
  return out.join('\n') + '\n';
}

export function toJson(contacts) {
  return JSON.stringify(contacts.map((c) => Object.fromEntries(CSV_FIELDS.map((f) => [f, f === 'is_ice' ? yes(c.is_ice) : (c[f] ?? null)]))), null, 2) + '\n';
}

/** Format key -> how to build it, its file extension and MIME type. */
export const FORMATS = {
  vcf: { label: 'vCard (.vcf)', ext: 'vcf', type: 'text/vcard; charset=utf-8', build: toVcard },
  csv: { label: 'CSV, all fields (.csv)', ext: 'csv', type: 'text/csv; charset=utf-8', build: toCsv },
  google: { label: 'Google / Outlook CSV', ext: 'csv', type: 'text/csv; charset=utf-8', build: toGoogleCsv, suffix: '-google' },
  txt: { label: 'Plain text (.txt)', ext: 'txt', type: 'text/plain; charset=utf-8', build: toText },
  md: { label: 'Markdown (.md)', ext: 'md', type: 'text/markdown; charset=utf-8', build: toMarkdown },
  json: { label: 'JSON (.json)', ext: 'json', type: 'application/json; charset=utf-8', build: toJson },
};
