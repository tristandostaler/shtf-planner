// Radio check-in schedule: turns whatever shape was written (by the assistant, an import, an old version) into
// [{ every: 'hour'|'day', minute, hour?, duration_min, channel, notes }], the shape the Comms page reads.

const int = (v, lo, hi) => {
  if (v == null || v === '') return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
const text = (v) => (Array.isArray(v) ? v.filter(Boolean).join(' → ') : v == null ? '' : String(v)).trim();

/** "08:00", "8h30", "20:15", ":15", "7 pm" -> { hour?, minute } or null. */
export function parseTime(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim().toLowerCase();
  let m = s.match(/^:(\d{1,2})$/);
  if (m) { const minute = int(m[1], 0, 59); return minute == null ? null : { minute }; }
  // Needs a separator ("08:00", "8h30", "8h") or am/pm: a bare "15" could be an hour or a minute.
  m = s.match(/^(\d{1,2})\s*(?:([:h.])\s*(\d{2})?)?\s*(am|pm|a\.m\.|p\.m\.)?$/);
  if (!m || (!m[2] && !m[4])) return null;
  m = [m[0], m[1], m[3], m[4]];
  let hour = int(m[1], 0, 23);
  const minute = m[2] ? int(m[2], 0, 59) : 0;
  if (hour == null || minute == null) return null;
  if (m[3]) {
    if (hour < 1 || hour > 12) return null;
    const pm = m[3].startsWith('p');
    hour = (hour % 12) + (pm ? 12 : 0);
  }
  return { hour, minute };
}

function normalizeOne(raw) {
  if (raw == null) return null;
  if (typeof raw === 'string') raw = { time: raw };
  if (typeof raw !== 'object') return null;

  const everyRaw = String(raw.every ?? raw.frequency ?? raw.repeat ?? raw.interval ?? '').toLowerCase();
  let every = /^(h|hour|hourly|heure|horaire)/.test(everyRaw) ? 'hour' : /^(d|day|daily|jour|quotidien)/.test(everyRaw) ? 'day' : null;

  let hour = int(raw.hour, 0, 23);
  let minute = int(raw.minute ?? raw.minutes_past ?? raw.min, 0, 59);
  const t = parseTime(raw.time ?? raw.at ?? raw.start ?? raw.start_time ?? raw.when);
  if (t) {
    if (hour == null && t.hour != null) hour = t.hour;
    if (minute == null) minute = t.minute;
  }
  if (!every) every = hour != null ? 'day' : 'hour';
  if (every === 'day' && hour == null) hour = 12;

  const duration_min = int(raw.duration_min ?? raw.duration ?? raw.window_min ?? raw.length_min ?? raw.minutes, 1, 240) ?? 5;

  const method = text(raw.method ?? raw.via ?? raw.medium);
  let channel = text(raw.channel ?? raw.channels ?? raw.frequency_name ?? raw.radio);
  if (!channel && method) channel = method;

  const notes = [
    text(raw.label ?? raw.name ?? raw.title),
    method && method !== channel ? method : '',
    text(raw.notes ?? raw.note ?? raw.description ?? raw.message),
  ].filter(Boolean).join(' — ');

  const out = { every, minute: minute ?? 0 };
  if (every === 'day') out.hour = hour;
  out.duration_min = duration_min;
  out.channel = channel;
  out.notes = notes;
  return out;
}

/** Accepts an array (or one entry, or a JSON string of either) and returns clean check-ins. */
export function normalizeCheckins(v) {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = [v]; } }
  if (v && !Array.isArray(v) && typeof v === 'object') v = Array.isArray(v.checkins) ? v.checkins : [v];
  if (!Array.isArray(v)) return [];
  return v.map(normalizeOne).filter(Boolean);
}
