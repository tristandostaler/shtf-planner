export const L_PER_GAL = 3.78541;

export function fmtNum(n: number | null | undefined, d = 1) {
  if (n == null || Number.isNaN(n)) return '—';
  const v = Math.round(n * 10 ** d) / 10 ** d;
  return v.toLocaleString(undefined, { maximumFractionDigits: d });
}

export function fmtVolume(liters: number, units: string, d = 1) {
  return units === 'imperial' ? `${fmtNum(liters / L_PER_GAL, d)} gal` : `${fmtNum(liters, d)} L`;
}

export function fmtMoney(n: number, currency = 'USD') {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n || 0); }
  catch { return `${fmtNum(n, 0)} ${currency}`; }
}

export function fmtKcal(n: number) {
  if (n >= 1e6) return `${fmtNum(n / 1e6, 2)}M kcal`;
  if (n >= 1e4) return `${fmtNum(n / 1000, 0)}k kcal`;
  return `${fmtNum(n, 0)} kcal`;
}

/** Age text from a birth date ("5 mo", "3 yrs"), falling back to the legacy whole-years age. */
export function ageLabel(m: { birth_date?: string | null; age?: number | null }) {
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(m.birth_date || '');
  let months: number | null = null;
  if (b) {
    const n = new Date();
    months = (n.getFullYear() - +b[1]) * 12 + (n.getMonth() + 1 - +b[2]) - (n.getDate() < +b[3] ? 1 : 0);
    if (months < 0) months = null;
  }
  if (months == null) return m.age ? `${m.age} yrs` : '';
  if (months < 24) return `${months} mo`;
  const y = Math.floor(months / 12);
  return `${y} yrs`;
}

/** The day of a moment where this browser is, as YYYY-MM-DD. Not toISOString(), which gives the day in UTC. */
export const dateStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayStr = () => dateStr(new Date());

/**
 * A number as people type it, with a comma or a dot for decimals: null when empty, NaN when it cannot be read.
 * `money`: three digits after the only separator are thousands ("1,200"), as amounts have two decimals at most.
 */
export function parseNum(text: unknown, { money = false } = {}): number | null {
  let t = String(text ?? '').trim().replace(/[\s\u00a0\u202f'’]/g, '').replace('−', '-');
  if (!t) return null;
  const last = t[Math.max(t.lastIndexOf(','), t.lastIndexOf('.'))];
  if (last) {
    const other = last === ',' ? '.' : ',';
    const thousands = t.split(last).length > 2 || (money && !t.includes(other) && /[.,]\d{3}$/.test(t));
    t = t.split(other).join('');
    t = thousands ? t.split(last).join('') : t.replace(last, '.');
  }
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}

export function daysUntil(date?: string | null) {
  if (!date) return null;
  const a = new Date(`${todayStr()}T12:00:00Z`).getTime();
  const b = new Date(`${date}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

export function relDate(date?: string | null) {
  const d = daysUntil(date);
  if (d == null) return '';
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  if (d < 0) return `${-d} days ago`;
  if (d < 45) return `in ${d} days`;
  if (d < 365) return `in ${Math.round(d / 30)} months`;
  return `in ${fmtNum(d / 365, 1)} years`;
}

export function expiryBadge(date?: string | null): { cls: string; text: string } | null {
  const d = daysUntil(date);
  if (d == null) return null;
  if (d < 0) return { cls: 'red', text: `Expired ${relDate(date)}` };
  if (d <= 30) return { cls: 'yellow', text: `Expires ${relDate(date)}` };
  if (d <= 180) return { cls: '', text: `Exp. ${date}` };
  return null;
}

export const pct = (x: number | null | undefined) => (x == null ? '—' : `${Math.round(x * 100)}%`);
export const scoreColor = (x: number | null | undefined) => (x == null ? 'var(--muted)' : x >= 0.8 ? 'var(--green)' : x >= 0.45 ? 'var(--accent)' : 'var(--red)');
export const scoreBar = (x: number | null | undefined) => (x == null ? '' : x >= 0.8 ? 'green' : x >= 0.45 ? '' : 'red');

export const KIND_EMOJI: Record<string, string> = { adult: '🧑', senior: '🧓', teen: '🧑‍🎓', child: '🧒', infant: '👶', dog: '🐕', cat: '🐈', other_pet: '🐾' };
export const PRIORITY_ORDER: Record<string, number> = { critical: 0, high: 1, normal: 2, low: 3 };

export function groupBy<T>(rows: T[], key: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) { const k = key(r) || 'Other'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); }
  return m;
}

/** The contacts printed on a person's wallet card: the household's defaults (card_contacts_all), then the person's own picks, up to 5; with neither, ICE contacts first, then A to Z. */
export const CARD_CONTACTS_MAX = 5;
export const contactIds = (v: any, contacts: any[]): number[] =>
  [...new Set<number>((Array.isArray(v) ? v : []).map(Number))].filter((id) => contacts.some((c) => c.id === id));
export function cardContacts(m: any, contacts: any[], s: any): any[] {
  const ids = [...new Set([...contactIds(s?.card_contacts_all, contacts), ...contactIds(m?.card_contacts, contacts)])];
  if (ids.length) return ids.slice(0, CARD_CONTACTS_MAX).map((id) => contacts.find((c) => c.id === id));
  return contacts.filter((c) => c.is_ice).concat(contacts.filter((c) => !c.is_ice)).slice(0, CARD_CONTACTS_MAX);
}

/** What is left of a medication today: qty counted on counted_on, less per_day for every day since (never below 0). Same rule as the server. */
export function medicationOnHand(x: { qty?: number | null; per_day?: number | null; counted_on?: string | null }) {
  const qty = x.qty || 0;
  const perDay = x.per_day || 0;
  const since = x.counted_on ? -(daysUntil(x.counted_on) ?? 0) : 0;
  if (!(perDay > 0) || since <= 0) return qty;
  return Math.max(0, Math.round((qty - perDay * since) * 100) / 100);
}
