// Messages between people (server/messages.mjs). The same message can reach the server, a phone or both by different ways (the server, a
// MeshCore radio), so its id is made from what it says. Ported to the Android app as MessageIds in Messenger.kt: change both, and keep the
// cases in both test files the same.

/** How a person is recognised by name: messages go to people, whatever device they use. */
export const personKey = (name) => String(name ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** What the id of a message is made from. `to`: null for the family. `content`: its text, or `file:` and the tag of its file. */
export const uidSource = ({ from, to, time, content }) => `${to ? 'direct' : 'family'}\n${personKey(from)}\n${time}\n${content}`;

/**
 * Up to where a person has read each conversation is kept by the server (`reads`: conversation -> rev), the same for all their devices. The
 * conversation is FAMILY_CHAT, or this for the one with a person (Chats.person in the Android app: change both).
 */
export const FAMILY_CHAT = 'family';
export const directChat = (name) => `p:${personKey(name)}`;

/** A place, as MeshCore apps write it: m:lat,lon|label|flags */
export const placeOf = (text) => { const m = /^m:(-?[\d.]+),(-?[\d.]+)\|([^|]*)\|/.exec(text); return m ? { lat: Number(m[1]), lon: Number(m[2]), label: m[3] } : null; };
/** What a message says, in one line. */
export const summary = (m) => (!m ? '' : m.file ? (m.file.mime.startsWith('image/') ? 'Picture' : m.file.name) : placeOf(m.text) ? 'A place' : m.text);

/** The family's key as a QR code, which the Android app scans (FamilyKeyCode.kt there: change both). It is as secret as the key. */
export const familyKeyCode = (key) => `ready-family:${key}`;
