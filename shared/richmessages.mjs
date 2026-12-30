// What a message can hold besides text: a reaction to another message, and a place. Both are ordinary messages, in the forms that MeshCore Open uses,
// so they go wherever messages go (the server, a MeshCore radio, nearby phones) and other apps understand them.
// Ported to the Android app as RichMessages.kt: change both, and keep the cases in test/richmessages.test.mjs and RichMessagesTest.kt the same.
import { personKey } from './messages.mjs';
import { parsePosition } from './calculators.mjs';

// ---------------- reactions: r:<hash of the message>:<emoji> ----------------

/** The order is part of the form: a reaction says the place of its emoji in this list. Some are in it twice. */
export const EMOJI_GROUPS = [
  { name: 'Quick', emojis: '👍 ❤️ 😂 🎉 👏 🔥'.split(' ') },
  { name: 'Smileys', emojis: '😀 😃 😄 😁 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥸 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🤭 🤫 🤥 😶'.split(' ') },
  { name: 'Hands', emojis: '👍 👎 👊 ✊ 🤛 🤜 🤞 ✌️ 🤟 🤘 👌 🤌 🤏 👈 👉 👆 👇 ☝️ 👋 🤚 🖐️ ✋ 🖖 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪'.split(' ') },
  { name: 'Hearts', emojis: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 ❤️‍🩹 💕 💞 💓 💗 💖 💘 💝 💟 💌 💢 💥 💫 💦 💨 🕳️ 💬 👁️‍🗨️ 🗨️ 🗯️ 💭'.split(' ') },
  { name: 'Things', emojis: '🎉 🎊 🎈 🎁 🎀 🪅 🪆 🏆 🥇 🥈 🥉 ⚽ ⚾ 🥎 🏀 🏐 🏈 🏉 🎾 🥏 🎳 🏏 🏑 🏒 🥍 🏓 🏸 🥊 🥋 🥅 ⛳ 🔥 ⭐ 🌟 ✨ ⚡ 💡 🔦 🏮 🪔 📱 💻 ⌚ 📷 📺 📻 🎵 🎶 🚀'.split(' ') },
];
export const REACTIONS = EMOJI_GROUPS.flatMap((g) => g.emojis);
export const QUICK_REACTIONS = EMOJI_GROUPS[0].emojis;
/** No emoji: takes the reaction back. Only Ready knows this one. */
const NONE = 'ff';
const REACTION = /^r:([0-9a-f]{4}):([0-9a-f]{2})$/;

/** Dart's String.hashCode, as MeshCore Open is written in Dart. */
export function dartHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h + s.charCodeAt(i)) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  h = (h + (h << 15)) >>> 0;
  return (h & 0x3fffffff) || 1;
}

/** MeshCore Open hashes a reply in a group without whom and what it answers. */
function bare(text) {
  const m = /^@\[[^\]]+\]\s+([^]+)$/.exec(text);
  if (!m) return text;
  const end = m[1].indexOf('\n');
  return m[1].startsWith('>') && end > 1 ? m[1].slice(end + 1) : m[1];
}

/** Which message a reaction is about. `from`: null between two people. A file counts as "file:". */
export const reactionHash = (time, from, text) => (dartHash(`${time}${from ?? ''}${(from == null ? text : bare(text)).slice(0, 5)}`) & 0xffff).toString(16).padStart(4, '0');
const hashOf = (m, from) => reactionHash(m.time, from, m.file ? 'file:' : m.text);

/** The message that reacts to `m`. `emoji`: null to take the reaction back. */
export function reactionText(m, emoji, direct) {
  const i = emoji == null ? NONE : REACTIONS.indexOf(emoji).toString(16).padStart(2, '0');
  if (!/^[0-9a-f]{2}$/.test(i)) throw new Error('This emoji cannot be used to react');
  return `r:${hashOf(m, direct ? null : m.from)}:${i}`;
}
export const isReaction = (m) => !m.file && REACTION.test(m.text);
/** Its emoji; null when it takes one back, undefined when it is not known here. */
export const reactionEmoji = (text) => { const m = REACTION.exec(text); return !m ? undefined : m[2] === NONE ? null : REACTIONS[parseInt(m[2], 16)]; };

/**
 * One conversation, oldest first, without its reactions, and the reactions to each message (a Map by message). Each person has one reaction to a message, the last
 * one. One whose message is not here is left out. `names`: what else somebody may be called, such as the name of their radio.
 */
export function withReactions(all, direct, names = (_name) => []) {
  const messages = all.filter((m) => !isReaction(m));
  const byHash = new Map();
  // The newest is last, and is meant when two have the same hash.
  for (const m of messages) for (const from of direct ? [null] : [m.from, ...names(m.from)]) {
    const h = hashOf(m, from);
    if (!byHash.has(h)) byHash.set(h, []);
    byHash.get(h).push(m);
  }
  const reactions = new Map();
  for (const r of all) {
    if (!isReaction(r)) continue;
    const emoji = reactionEmoji(r.text);
    // Between two people, a reaction is always to what the other one wrote.
    const to = byHash.get(REACTION.exec(r.text)[1])?.filter((m) => !direct || personKey(m.from) !== personKey(r.from)).at(-1);
    if (!to || emoji === undefined) continue;
    if (!reactions.has(to)) reactions.set(to, new Map());
    const of = reactions.get(to);
    of.delete(personKey(r.from));
    if (emoji !== null) of.set(personKey(r.from), { emoji, from: r.from, message: r });
  }
  return { messages, reactions };
}

// ---------------- places: m:<lat>,<lon>|<label>|<flags>, alone or as the last line of a text ----------------

const PLACE = /^m:(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:\|([^|]*))?(?:\|(.*))?$/;

export const placeText = ({ lat, lon, label }) => `m:${lat.toFixed(6)},${lon.toFixed(6)}|${String(label ?? '').replace(/[|\s]+/g, ' ').trim().slice(0, 80)}|poi`;

/** A text and the place sent with it. */
export function splitPlace(message) {
  const text = message.trim(), at = text.lastIndexOf('\n');
  const m = PLACE.exec(text.slice(at + 1).trim());
  const lat = Number(m?.[1]), lon = Number(m?.[2]);
  if (!m || Math.abs(lat) > 90 || Math.abs(lon) > 180) return { text, place: null };
  return { text: at < 0 ? '' : text.slice(0, at).trim(), place: { lat, lon, label: (m[3] ?? '').trim() } };
}

// Decimal degrees with at least three decimals, or MGRS in capitals: anything looser would also find prices and dates.
const TYPED = /-?\d{1,2}\.\d{3,}(?:\s?°?\s?[NS])?(?:\s*,\s*|\s+)-?\d{1,3}\.\d{3,}(?:\s?°?\s?[EW](?![A-Za-z]))?(?!\d|\.\d)|\d{1,2}[C-HJ-NP-X]\s?[A-HJ-NP-Z][A-HJ-NP-V]\s?(?:\d{4,5}\s\d{4,5}|\d{6}|\d{8}|\d{10})(?!\d)/g;

/** Cuts a text at the positions somebody typed in it: [{ text }, { text, lat, lon }, …]. */
export function findPositions(text) {
  const out = [];
  let done = 0;
  for (const m of text.matchAll(TYPED)) {
    const p = /[\w.-]/.test(text[m.index - 1] ?? '') ? null : parsePosition(m[0]);
    if (!p) continue;
    if (m.index > done) out.push({ text: text.slice(done, m.index) });
    out.push({ text: m[0], lat: p.lat, lon: p.lon });
    done = m.index + m[0].length;
  }
  if (done < text.length) out.push({ text: text.slice(done) });
  return out;
}

/** A few emojis and nothing else: shown large. */
export const onlyEmojis = (text) => text.length <= 24 && /\p{Extended_Pictographic}/u.test(text) && /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\s]+$/u.test(text);

/** A message in one line, as in the list of conversations. */
export function oneLine(m) {
  if (m.file) return m.file.mime.startsWith('image/') ? 'Picture' : m.file.name;
  const { text, place } = splitPlace(m.text);
  return [text, place && `📍 ${place.label || 'A place'}`].filter(Boolean).join(' ');
}
