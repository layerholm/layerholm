// A change of state from an old window, a second device or a script (f13c-2): the server checks the state as it is now.
// A withdrawn wish stays withdrawn on every route, "Annehmen" twice adds nothing twice.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, guestCreate, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);

/** Read or change the database of the running app. @template T @param {(db: DatabaseSync) => T} fn @returns {T} */
function withDb(fn) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { db.exec('PRAGMA busy_timeout = 5000'); return fn(db); } finally { db.close(); }
}
/** Stored state of a wish. @param {number} id */
const state = (id) => withDb((db) => db.prepare('SELECT status, project_id FROM wishes WHERE id = ?').get(id));
/** Entries of the queue for a wish. @param {number} id */
const queued = (id) => withDb((db) => db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ?').get(id).n);

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { wishes: true, projects: true });
  const ids = guestCreate(s.data, 'anna', ['a', 'b', 'c'].map((t) => ({ title: t }))).wishIds;
  const [a, b, c] = ids;

  // ---- the guest withdraws while the workshop's window still shows "new" ----
  withDb((db) => db.prepare("UPDATE wishes SET status = 'withdrawn' WHERE id = ?").run(a));
  const attempts = [['POST', `wishes/${a}/plan`, { from: 'new' }], ['POST', `wishes/${a}/plan`, undefined], ['PUT', `wishes/${a}`, { status: 'rejected', from: 'new' }],
    ['PUT', `wishes/${a}`, { status: 'accepted' }], ['PUT', `wishes/${a}`, { status: 'printed' }], ['POST', `wishes/${a}/project`, { from: 'new' }],
    ['POST', `wishes/${a}/parts`, { parts: [{ qty: 1 }] }], ['POST', `wishes/${a}/material`, {}], ['POST', `wishes/${a}/printfile`, { planned_ids: [1] }]];
  for (const [method, route, body] of attempts) {
    const res = await call(method, route, body);
    ok(res.status === 409 && /zurückgezogen/.test(res.body?.error) && state(a).status === 'withdrawn' && !state(a).project_id && !queued(a),
      `zurückgezogen, ${method} ${route.replace(String(a), ':id')} ${body?.status || ''}: abgelehnt (${res.status} ${res.body?.error})`);
  }

  // ---- "Annehmen" twice (two devices, double click) ----
  const first = await call('POST', `wishes/${b}/plan`, { from: 'new' });
  const second = await call('POST', `wishes/${b}/plan`, { from: 'new' });
  ok(first.status === 200 && second.status === 409 && /neuen|anderen Stand/.test(second.body?.error) && queued(b) === 1,
    `zweites Annehmen aus altem Fenster: abgelehnt, ein Eintrag (${second.status}, ${queued(b)})`);
  const script = await call('POST', `wishes/${b}/plan`);
  ok(script.status === 200 && queued(b) === 1, `Annehmen ohne „from“: bleibt bei einem Eintrag (${queued(b)})`);

  // ---- an old window rejects what was accepted meanwhile ----
  const reject = await call('PUT', `wishes/${b}`, { status: 'rejected', from: 'new' });
  ok(reject.status === 409 && state(b).status === 'accepted', `Ablehnen aus altem Fenster: abgelehnt (${reject.status}, ${state(b).status})`);
  const answer = await call('PUT', `wishes/${a}`, { answer: 'Schade' });
  ok(answer.status === 200 && state(a).status === 'withdrawn', `eine Antwort ohne neuen Stand geht weiterhin (${answer.status})`);
  const fine = await call('PUT', `wishes/${c}`, { status: 'rejected', from: 'new' });
  ok(fine.status === 200 && state(c).status === 'rejected', `aktueller Stand: Ablehnen geht (${fine.status})`);

  // ---- many finished wishes do not push an old open one out of the list ----
  withDb((db) => {
    db.exec('BEGIN');
    const add = db.prepare("INSERT INTO wishes (user_name, title, status, created_at, updated_at) VALUES ('Eva', ?, 'collected', ?, ?)");
    for (let i = 0, t = new Date().toISOString(); i < 510; i++) add.run(`Vase ${i}`, t, t);
    db.exec('COMMIT');
  });
  const list = (await call('GET', 'wishes')).body.items;
  ok(list.some((w) => w.id === b) && list.length === 501, `510 erledigte danach: der offene Wunsch steht noch in der Liste (${list.length} Einträge)`);
} finally { await s.stop(); }
