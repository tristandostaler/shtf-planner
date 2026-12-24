// The same cases as GeneratorRunsTest.kt in the Android app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatorRuns, runTask } from '../shared/generatorruns.mjs';

const today = '2026-12-24';
const g = (o = {}) => ({ id: 1, name: 'Firman', last_run: '2026-10-01', created_at: '2026-01-01 10:00:00', ...o });
const t = (o = {}) => ({ id: 1, title: 'Run generator under load for 20 min', interval_days: 365, done: false, ...o });

test('without a setting or a task: every 30 days', () => {
  assert.deepEqual(generatorRuns(g(), [], today), { every: 30, task: null, last: '2026-10-01', due: '2026-10-31', isDue: true, late: true });
  assert.equal(generatorRuns(g({ last_run: '2026-11-14' }), [], today).late, false);
  assert.equal(generatorRuns(g({ last_run: today }), [], today).isDue, false);
});

test('follows the recurring task, and its date', () => {
  const r = generatorRuns(g(), [t()], today);
  assert.equal(r.every, 365);
  assert.equal(r.due, '2027-10-01');
  assert.equal(r.isDue, false);
  assert.equal(generatorRuns(g(), [t({ interval_days: 60 })], today).due, '2026-11-30');
  assert.equal(generatorRuns(g({ last_run: null }), [t({ due_date: '2027-05-01' })], today).due, '2027-05-01');
  assert.equal(generatorRuns(g({ last_run: '2025-01-01' }), [t({ last_done: '2026-12-01' })], today).due, '2027-12-01', 'ticking off the task is a run');
});

test("the generator's own setting wins, and 0 turns reminders off", () => {
  const own = generatorRuns(g({ run_every_days: 90 }), [t()], today);
  assert.equal(own.every, 90);
  assert.equal(own.task, null);
  assert.equal(own.due, '2026-12-30');
  assert.equal(generatorRuns(g({ run_every_days: 0 }), [], today).due, null);
});

test('which task counts', () => {
  assert.equal(runTask(g(), [t({ title: 'Change generator oil' })]), null);
  assert.equal(runTask(g(), [t({ interval_days: null })]), null);
  assert.equal(runTask(g(), [t({ done: true })]), null);
  assert.equal(runTask(g(), [t({ title: 'Démarrer la génératrice' })])?.id, 1);
  assert.equal(runTask(g(), [t(), t({ id: 2, title: 'Test Firman', interval_days: 400 })])?.id, 2, 'the one that names it');
});

test('never run: two weeks for a new one', () => {
  assert.equal(generatorRuns(g({ last_run: null }), [], today).isDue, true);
  assert.equal(generatorRuns(g({ last_run: null, created_at: '2026-12-20 10:00:00' }), [], today).due, null);
});
