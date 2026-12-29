// The server's side of moving the data to an SD card and back (Home Assistant only). The work is done by its parent process
// (ready/ha-start.mjs, server/ha-storage.mjs); questions and answers go over the IPC channel between them.
const managed = process.env.READY_STORAGE === '1' && typeof process.send === 'function';
const waiting = new Map();
let next = 0;

if (managed) {
  process.on('message', (m) => {
    const w = waiting.get(m?.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(Object.assign(new Error(m.error), { status: 409, code: m.code }));
    else w.resolve(m.result);
  });
  process.on('disconnect', () => process.exit(0));
}

export function ask(op, arg) {
  if (!managed) {
    if (op === 'status') return { supported: false };
    throw Object.assign(new Error('Only available in the Home Assistant app'), { status: 404 });
  }
  return new Promise((resolve, reject) => {
    const id = ++next;
    waiting.set(id, { resolve, reject });
    process.send({ id, op, arg });
  });
}
/** Tells the parent that the server answers requests, so that data left at the old place can be deleted. */
export const started = () => { if (managed) process.send({ op: 'started' }); };
