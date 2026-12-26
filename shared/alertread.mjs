// "Mark as read" for the alerts of the moment (official alerts and home sensors). An alert is the same while its kind,
// level and wording are: figures may change ("Freezer is at -9 °C"), but a watch that becomes a warning is another one.
// The server uses the same key to tell connected phones that something changed.

/** The key of an alert in the shape calc.alerts() returns. */
export const alertKey = (a) => `${a.type}:${a.level}:${String(a.text).replace(/[-−\d.,:]+/g, '#')}`;

/** The dashboard's line for an official alert. */
export const officialText = (a) => `${a.event}${a.area ? ` · ${a.area}` : ''}`;

/** The key of an official alert as /api/official-alerts lists it: the same as on the dashboard. */
export const officialKey = (a) => alertKey({ type: 'official', level: a.level, text: officialText(a) });

/** What is still worth remembering as read. One that ended is forgotten, so that it is news when it comes back.
 *  `official`: whether to look at official alerts or at the others; the rest is kept as it is. */
export function stillRead(read, keysOn, official) {
  const on = new Set(keysOn);
  return read.filter((k) => k.startsWith('official:') !== official || on.has(k));
}
