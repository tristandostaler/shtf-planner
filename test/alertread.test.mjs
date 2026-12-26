import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertKey, officialKey, stillRead } from '../shared/alertread.mjs';

const freezer = { type: 'ha-high', level: 'danger', text: 'Freezer is at -9.5 °C (above -15)' };
const watch = { event: 'wind watch', area: 'Lévis', level: 'warn' };

test('a read alert stays read while its figures change, not when it gets worse', () => {
  assert.equal(alertKey(freezer), alertKey({ ...freezer, text: 'Freezer is at -7 °C (above -15)' }));
  assert.notEqual(alertKey(freezer), alertKey({ ...freezer, text: 'Fridge is at -9.5 °C (above -15)' }));
  assert.notEqual(officialKey(watch), officialKey({ ...watch, level: 'danger' }));
  assert.notEqual(officialKey(watch), officialKey({ ...watch, area: 'Québec' }));
  assert.equal(officialKey(watch), alertKey({ type: 'official', level: 'warn', text: 'wind watch · Lévis' }));
});

test('one that ended is forgotten, each kind on its own', () => {
  const read = [alertKey(freezer), officialKey(watch)];
  assert.deepEqual(stillRead(read, [], false), [officialKey(watch)]);
  assert.deepEqual(stillRead(read, [], true), [alertKey(freezer)]);
  assert.deepEqual(stillRead(read, read, true), read);
});
