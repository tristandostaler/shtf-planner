// When a generator is due for a test run. Used by the alerts (server/calc.mjs) and the Power page.
// Ported to the Android app as GeneratorRuns.kt: change both, and keep both test files the same.

export const DEFAULT_RUN_DAYS = 30;

const GENERATOR = /generator|g[ée]n[ée]ratrice|generador/i;
const TEST_RUN = /(^|[^\p{L}])(test|run|exercis|start|essai|essay|d[ée]marr|tourner|prob|prueb|arranc)/iu;

const addDays = (date, n) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const latest = (...dates) => dates.filter(Boolean).sort().pop() || null;

/** The recurring task that is this generator's test run ("Run generator under load"), or null. One that names it wins. */
export function runTask(g, tasks) {
  const name = String(g.name || '').trim().toLowerCase();
  const named = (t) => name.length > 2 && t.title.toLowerCase().includes(name);
  return (tasks || [])
    .filter((t) => !t.done && t.interval_days > 0 && t.title && TEST_RUN.test(t.title) && (GENERATOR.test(t.title) || named(t)))
    .sort((a, b) => named(b) - named(a) || a.interval_days - b.interval_days || a.id - b.id)[0] || null;
}

/**
 * How often to test-run a generator, and when next: its own run_every_days (0 = no reminders), else the interval of the
 * household's recurring task for it, else 30 days. Dates are YYYY-MM-DD.
 * { every, task (the one followed, or null), last, due (null = no reminder), isDue, late }
 */
export function generatorRuns(g, tasks, today) {
  const found = runTask(g, tasks);
  const task = g.run_every_days == null ? found : null;
  const every = g.run_every_days ?? task?.interval_days ?? DEFAULT_RUN_DAYS;
  // Ticking off the task is a run too.
  const last = latest(g.last_run, found?.last_done);
  let due = null;
  if (every > 0) {
    due = latest(last && addDays(last, every), task?.due_date);
    // Never run: new generators get two weeks before the first reminder.
    const created = String(g.created_at || '').slice(0, 10);
    if (!due && created && created < addDays(today, -14)) due = created;
  }
  const isDue = !!due && due <= today;
  return { every, task, last, due, isDue, late: isDue && !!last && due <= addDays(today, -Math.min(every, 30)) };
}
