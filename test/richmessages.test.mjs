import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../shared/richmessages.mjs';

// The same cases as in RichMessagesTest.kt of the Android app. The hashes come from MeshCore Open's own algorithm (Dart).
test('a reaction names its message as MeshCore Open does', () => {
  assert.equal(R.REACTIONS.length, 184);
  assert.deepEqual([R.dartHash(''), R.dartHash('a'), R.dartHash('1745699301AliceHi ru')], [1, 170824770, 561341400]);
  for (const [time, from, text, hash] of [
    [1745699301, 'Alice', 'Hello world', '65e4'], [1745699301, 'Alice', 'Hi', 'ba19'], [1745699301, null, 'Hello world', 'd134'], [1745699301, null, '', '1f76'],
    [1699999999, 'Bob 📻', '📻 radio check', '9af6'], [1699999999, 'Zoé', 'café ☕ time', '8e00'], [1756300000, null, '💀💀💀', 'dbe6'], [1756300000, '日本語', 'こんにちは世界', '98c7'],
  ]) assert.equal(R.reactionHash(time, from, text), hash);
  assert.equal(R.reactionHash(1745699301, 'Alice', '@[Bob] >earlier\nHello world'), '65e4', 'a reply counts without what it answers');
  const m = { from: 'Alice', time: 1745699301, text: 'Hello world' };
  assert.equal(R.reactionText(m, '👍', false), 'r:65e4:00');
  assert.equal(R.reactionText(m, '😀', true), 'r:d134:06');
  assert.equal(R.reactionText(m, null, false), 'r:65e4:ff');
  assert.throws(() => R.reactionText(m, '🦄', false));
  assert.equal(R.reactionEmoji('r:65e4:b7'), '🚀');
  assert.equal(R.reactionEmoji('r:65e4:b8'), undefined);
  assert.ok(!R.isReaction({ text: 'r:65e4:0' }) && !R.isReaction({ text: 'hey r:65e4:00' }));
});

const say = (from, time, text) => ({ from, time, text });
const seen = ({ messages, reactions }) => messages.map((m) => [m.text, [...(reactions.get(m)?.values() || [])].map((r) => `${r.from} ${r.emoji}`).join(', ')]);

test('everyone has one reaction to a message, the last one', () => {
  const a = say('Alex', 1000, 'Hello all'), b = say('Sam', 1001, 'Hi'), file = { ...say('Sam', 1002, ''), file: { name: 'x' } };
  const all = [a, b, file, say('Sam', 1003, R.reactionText(a, '👍')), say('Kim', 1004, R.reactionText(a, '👍')), say('sam', 1005, R.reactionText(a, '🔥')),
    say('Kim', 1006, R.reactionText(b, '😂')), say('Kim', 1007, R.reactionText(b, null)), say('Alex', 1008, R.reactionText(file, '🎉')), say('Kim', 1009, 'r:0000:00')];
  assert.deepEqual(seen(R.withReactions(all, false)), [['Hello all', 'Kim 👍, sam 🔥'], ['Hi', ''], ['', 'Alex 🎉']]);
  // Another app knows a person by the name of their radio.
  const other = say('Kim', 1010, R.reactionText({ ...a, from: 'Alex radio' }, '👏'));
  assert.deepEqual(seen(R.withReactions([a, other], false, (n) => (n === 'Alex' ? ['Alex radio'] : []))), [['Hello all', 'Kim 👏']]);
});

test('between two people, a reaction is to what the other one wrote', () => {
  const a = say('Alex', 1000, 'Hello'), b = say('Sam', 1000, 'Hello');
  assert.deepEqual(seen(R.withReactions([a, b, say('Sam', 1001, R.reactionText(a, '👍', true))], true)), [['Hello', 'Sam 👍'], ['Hello', '']]);
});

test('a place goes alone or with a text', () => {
  const place = { lat: 45.5017, lon: -73.5673, label: 'ABCD' };
  assert.equal(R.placeText({ ...place, label: ' AB|CD \n' }), 'm:45.501700,-73.567300|AB CD|poi');
  assert.deepEqual(R.splitPlace(R.placeText(place)), { text: '', place });
  assert.deepEqual(R.splitPlace(`Hey all,\njoin me here\n${R.placeText(place)}`), { text: 'Hey all,\njoin me here', place });
  assert.deepEqual(R.splitPlace('m:45.5,-73.5'), { text: '', place: { lat: 45.5, lon: -73.5, label: '' } });
  for (const t of ['m:95.5,-73.5|x|', 'see m:45.5,-73.5|x|', 'Hello']) assert.deepEqual(R.splitPlace(t), { text: t, place: null });
  assert.equal(R.oneLine({ text: `Join me\n${R.placeText(place)}` }), 'Join me 📍 ABCD');
});

test('positions typed in a text are found', () => {
  const at = (t) => R.findPositions(t).filter((p) => p.lat != null).map((p) => `${p.text} = ${p.lat.toFixed(3)} ${p.lon.toFixed(3)}`);
  assert.deepEqual(R.findPositions('Join me at 45.5017, -73.5673. Bring water'), [{ text: 'Join me at ' }, { text: '45.5017, -73.5673', lat: 45.5017, lon: -73.5673 }, { text: '. Bring water' }]);
  assert.deepEqual(at('at 45.5017 N, 73.5673 W or 48.8584 2.2946'), ['45.5017 N, 73.5673 W = 45.502 -73.567', '48.8584 2.2946 = 48.858 2.295']);
  assert.deepEqual(at('grid 18T XR 11928 39683 now'), ['18T XR 11928 39683 = 45.502 -73.567']);
  for (const t of ['It costs 12.50, 13.75', 'v1.234.567 8.901', 'On 2026-12-30 at 10.30', '99.1234, 200.1234', '10 ELM 55', 'Call 514 555 1234', '']) assert.deepEqual(at(t), [], t);
});

test('a few emojis are shown large', () => {
  assert.ok(R.onlyEmojis('👍') && R.onlyEmojis('❤️ 🖐🏽 👨‍👩‍👧'));
  assert.ok(!R.onlyEmojis('ok 👍') && !R.onlyEmojis('12') && !R.onlyEmojis(''));
});
