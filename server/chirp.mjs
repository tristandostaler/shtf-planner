// CHIRP CSV import/export for the radio_channels collection. CHIRP (chirpmyradio.com) programs most handheld
// radios; its CSV columns are read by header name, so files from older and newer CHIRP versions both work.
import * as crud from './crud.mjs';
import { tx } from './db.mjs';

export const CHIRP_COLUMNS = ['Location', 'Name', 'Frequency', 'Duplex', 'Offset', 'Tone', 'rToneFreq', 'cToneFreq', 'DtcsCode', 'DtcsPolarity',
  'RxDtcsCode', 'CrossMode', 'Mode', 'TStep', 'Skip', 'Power', 'Comment', 'URCALL', 'RPT1CALL', 'RPT2CALL', 'DVCODE'];

const MODES = ['FM', 'NFM', 'AM', 'USB', 'LSB', 'CW', 'DIG'];
const DUPLEX = ['', '+', '-', 'split', 'off'];
const TONES = ['', 'Tone', 'TSQL', 'DTCS'];

/** Which service a frequency (MHz) most likely belongs to (US allocations). */
export function serviceFor(mhz) {
  const f = Number(mhz);
  if (f >= 462.55 && f <= 467.725) return 'GMRS';
  if ([151.82, 151.88, 151.94, 154.57, 154.6].some((x) => Math.abs(x - f) < 0.0005)) return 'MURS';
  if (f >= 162.4 && f <= 162.55) return 'NOAA';
  if (f >= 26.965 && f <= 27.405) return 'CB';
  if (f >= 156 && f <= 162.025) return 'Marine';
  if ((f >= 1.8 && f <= 29.7) || (f >= 50 && f <= 54) || (f >= 144 && f <= 148) || (f >= 222 && f <= 225) || (f >= 420 && f <= 450) || (f >= 902 && f <= 928) || (f >= 1240 && f <= 1300)) return 'Amateur';
  return 'Other';
}

function csvLine(values) {
  return values.map((v) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',');
}

/** Splits CSV text into rows of fields (handles quotes, commas and newlines inside quotes). */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const step = (mhz) => {
  const hz = Math.round(Number(mhz) * 1e6);
  return hz % 5000 === 0 ? '5.00' : hz % 6250 === 0 ? '6.25' : '2.50';
};
const dcs = (n) => String(Math.max(0, Number(n) || 23)).padStart(3, '0');

/** The channel plan as a CHIRP CSV file. Channels are numbered from 1: many radios have no channel 0. */
export function exportChirp(channels = crud.list('radio_channels', { limit: 5000 })) {
  const lines = [CHIRP_COLUMNS.join(',')];
  channels.forEach((c, i) => {
    const tone = c.tone || 88.5;
    const values = {
      Location: i + 1, Name: String(c.name || '').slice(0, 16), Frequency: Number(c.mhz).toFixed(6),
      Duplex: c.duplex || '', Offset: Number(c.offset_mhz || 0).toFixed(6),
      Tone: c.tone_mode || '', rToneFreq: Number(tone).toFixed(1), cToneFreq: Number(tone).toFixed(1),
      DtcsCode: dcs(c.dtcs), DtcsPolarity: 'NN', RxDtcsCode: dcs(c.dtcs), CrossMode: 'Tone->Tone',
      Mode: c.mode || 'FM', TStep: step(c.mhz), Skip: '', Power: '', Comment: [c.purpose, c.notes].filter(Boolean).join(' · ').replace(/[\r\n]+/g, ' ').slice(0, 200),
      URCALL: '', RPT1CALL: '', RPT2CALL: '', DVCODE: '',
    };
    lines.push(csvLine(CHIRP_COLUMNS.map((k) => values[k])));
  });
  return `${lines.join('\r\n')}\r\n`;
}

/** Reads a CHIRP CSV into radio_channels records (not saved). Unknown columns are ignored. */
export function parseChirp(text) {
  const rows = parseCsv(text);
  if (rows.length < 1) throw Object.assign(new Error('The file is empty'), { status: 400 });
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const at = (r, name) => { const i = head.indexOf(name.toLowerCase()); return i >= 0 ? String(r[i] ?? '').trim() : ''; };
  if (!head.includes('frequency')) throw Object.assign(new Error('Not a CHIRP CSV file: it has no "Frequency" column'), { status: 400 });
  const out = [];
  for (const r of rows.slice(1)) {
    const mhz = Number(at(r, 'Frequency'));
    if (!Number.isFinite(mhz) || mhz <= 0) continue;
    const toneMode = TONES.find((t) => t.toLowerCase() === at(r, 'Tone').toLowerCase()) ?? '';
    const toneHz = Number(toneMode === 'TSQL' ? at(r, 'cToneFreq') : at(r, 'rToneFreq'));
    const mode = MODES.find((m) => m === at(r, 'Mode').toUpperCase()) || (at(r, 'Mode').toUpperCase() === 'WFM' ? 'FM' : 'FM');
    const duplex = DUPLEX.find((d) => d === at(r, 'Duplex').toLowerCase()) ?? '';
    out.push({
      name: at(r, 'Name') || mhz.toFixed(4),
      mhz: Math.round(mhz * 1e6) / 1e6,
      duplex,
      offset_mhz: Number(at(r, 'Offset')) || 0,
      tone_mode: toneMode,
      tone: toneMode === 'Tone' || toneMode === 'TSQL' ? (Number.isFinite(toneHz) && toneHz > 0 ? toneHz : null) : null,
      dtcs: toneMode === 'DTCS' ? Number(at(r, 'DtcsCode')) || null : null,
      mode,
      service: serviceFor(mhz),
      notes: at(r, 'Comment') || null,
    });
  }
  return out;
}

/** Imports a CHIRP CSV: adds the channels, or replaces the whole plan when replace is true. One undo step. */
export function importChirp(text, { replace = false } = {}, ctx) {
  const records = parseChirp(text);
  if (!records.length) throw Object.assign(new Error('No channels found in that file'), { status: 400 });
  return tx(() => {
    let removed = 0;
    if (replace) for (const c of crud.list('radio_channels', { limit: 5000 })) { crud.remove('radio_channels', c.id, { ...ctx, silent: true }); removed++; }
    const created = records.map((r) => crud.create('radio_channels', r, { ...ctx, silent: true }));
    crud.bus.emit('change', { collections: ['radio_channels'], source: ctx.source, batch: ctx.batch });
    return { added: created.length, removed, batch: ctx.batch };
  });
}
