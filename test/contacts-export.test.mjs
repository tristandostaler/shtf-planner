import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toVcard, toCsv, toGoogleCsv, toText, toMarkdown, toJson, splitName, FORMATS } from '../server/contacts-export.mjs';

const rows = [
  { id: 1, name: 'Ana Maria García', role: 'family', relation: 'Sister', phone: '+1 555-0100', alt_phone: '555-0101', email: 'ana@example.com',
    address: '1 Main St\nSpringfield, IL', radio: 'GMRS 15', is_ice: 1, notes: 'Allergic; to "nuts", cats' },
  { id: 2, name: 'Cher', role: 'medical', phone: '', is_ice: 0, notes: '=HYPERLINK("http://x")' },
];

test('splitName: last word is the family name', () => {
  assert.deepEqual(splitName('Ana Maria García'), { given: 'Ana Maria', family: 'García' });
  assert.deepEqual(splitName('Cher'), { given: 'Cher', family: '' });
});

test('vCard escapes, folds and uses CRLF', () => {
  const v = toVcard(rows);
  assert.equal(v.match(/BEGIN:VCARD/g).length, 2);
  assert.ok(v.includes('FN:Ana Maria García\r\n'));
  assert.ok(v.includes('N:García;Ana Maria;;;\r\n'));
  assert.ok(v.includes('TEL;TYPE=VOICE,PREF:+1 555-0100'));
  assert.ok(v.includes('ADR;TYPE=HOME:;;1 Main St\\nSpringfield\\, IL;;;;'));
  assert.ok(v.includes('CATEGORIES:family,ICE'));
  for (const line of v.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.ok(!v.includes('TEL;TYPE=VOICE,PREF:\r\n'), 'empty phone is skipped');
  assert.equal(toVcard([]), '');
});

test('CSV quotes fields and defuses formulas', () => {
  const c = toCsv(rows);
  assert.ok(c.startsWith('﻿name,role,relation'));
  assert.ok(c.includes('"1 Main St\nSpringfield, IL"'));
  assert.ok(c.includes('"Allergic; to ""nuts"", cats"'));
  assert.ok(c.includes(`'=HYPERLINK`));
  assert.ok(c.includes('+1 555-0100'), 'phone numbers are left alone');
  assert.ok(toGoogleCsv(rows).includes('Given Name'));
});

test('text, markdown and JSON list ICE first', () => {
  const t = toText([rows[1], rows[0]]);
  assert.ok(t.indexOf('Ana Maria') < t.indexOf('Cher'));
  assert.ok(t.includes('[ICE]'));
  assert.ok(toMarkdown(rows).includes('| Ana Maria García ★ |'));
  const j = JSON.parse(toJson(rows));
  assert.equal(j[0].is_ice, true);
  assert.equal(j[1].email, null);
});

test('every format builds on an empty list', () => {
  for (const f of Object.values(FORMATS)) assert.equal(typeof f.build([]), 'string');
});
