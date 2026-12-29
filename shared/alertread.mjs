// "Mark as read" for the alerts of the moment (official alerts and home sensors). An alert is the same while its kind,
// level and wording are: figures may change ("Freezer is at -9 °C"), but a watch that becomes a warning is another one.
// The Android app makes the same keys (alertReadKey in HubAlerts.kt): change both, and keep the cases of both tests the same.

/** A text as it is in a key: without its figures. */
export const keyText = (text) => String(text).trim().replace(/[-−\d.,:]+/g, '#').toLowerCase();

/** The key of an alert in the shape calc.alerts() returns. */
export const alertKey = (a) => `${a.type}:${a.level}:`.toLowerCase() + keyText(a.text);

/** The dashboard's line for an official alert. */
export const officialText = (a) => `${a.event}${a.area ? ` · ${a.area}` : ''}`;

/** The key of an official alert as /api/official-alerts lists it: the same as on the dashboard. */
export const officialKey = (a) => alertKey({ type: 'official', level: a.level, text: officialText(a) });
