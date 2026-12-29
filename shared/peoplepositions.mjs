// Sharing positions between the people who use the same Ready: which fix to keep, and when it is worth sending.
// Ported to the Android app as PeoplePositions.kt: change both, and keep both test files the same.

/** Older than this, a position is shown as where somebody was, not where they are. */
export const STALE_S = 120;
/** A position is forgotten after this long. */
export const FORGET_S = 24 * 3600;
const REPLACE_MS = 15_000; // a precise fix gives way to a rougher one after this long
const SEND_MS = 3000; // at most one position every 3 s
const STILL_MS = 30_000; // not moving: say so every 30 s, so that the position does not look old

/** Metres between two positions close to each other or far apart (haversine). */
export function metres(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Whether fix `b` replaces fix `a`. Devices mix precise GPS fixes with rough ones from Wi-Fi and cell towers: a rough
 * one must not move somebody 500 m away while a GPS fix is still recent. Fixes are { lat, lon, acc (m or null), at (ms) }.
 */
export function replaces(a, b) {
  if (!a) return true;
  if (b.at < a.at) return false;
  return b.at - a.at >= REPLACE_MS || (b.acc ?? Infinity) <= Math.max((a.acc ?? Infinity) * 1.5, 10);
}

/** Whether `fix` is worth sending at `now`, when `sent` was sent at `sentAt`. */
export function worthSending(sent, sentAt, fix, now) {
  if (!sent) return true;
  const waited = now - sentAt;
  if (waited < SEND_MS) return false;
  if (waited >= STILL_MS) return true;
  return metres(sent, fix) >= 2 || (fix.acc ?? Infinity) < (sent.acc ?? Infinity) * 0.8;
}
