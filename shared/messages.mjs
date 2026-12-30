// Messages between people (server/messages.mjs). The same message can reach the server, a phone or both by different ways (the server, a
// MeshCore radio), so its id is made from what it says. Ported to the Android app as MessageIds in Messenger.kt: change both, and keep the
// cases in both test files the same.

/** How a person is recognised by name: messages go to people, whatever device they use. */
export const personKey = (name) => String(name ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** What the id of a message is made from. `to`: null for the family. `content`: its text, or `file:` and the tag of its file. */
export const uidSource = ({ from, to, time, content }) => `${to ? 'direct' : 'family'}\n${personKey(from)}\n${time}\n${content}`;

/** The family's key as a QR code, which the Android app scans (FamilyKeyCode.kt there: change both). It is as secret as the key. */
export const familyKeyCode = (key) => `ready-family:${key}`;
