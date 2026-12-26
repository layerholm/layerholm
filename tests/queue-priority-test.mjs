// Queue: priority and reordering (lib/printing/queue-order.js, function queue_order).
// Order: priority (high first), then position, then number. Moving only within the same priority, stored in the database.
// Run: node tests/queue-priority-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
let db;
/** Names of the open entries in list order @returns {Promise<string[]>} */
const names = async () => (await call('GET', 'planned')).body.items.filter((i) => !i.done).map((i) => i.name);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  for (const [name, role, who] of [['shop', 'workshop', 'w'], ['viewer', 'view', 'v']]) {
    await call('POST', 'users', { name, password: PW, role });
    await call('POST', 'auth/login', { name, password: PW }, who);
  }
  await setFeatures(call, { queue: true, queue_order: true });
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const add = db.prepare("INSERT INTO planned_prints (name, qty, created_at) VALUES (?, 1, datetime('now'))");
  const id = {};
  for (const n of ['A', 'B', 'C', 'D']) id[n] = Number(add.run(n).lastInsertRowid);

  ok(JSON.stringify(await names()) === '["A","B","C","D"]', 'ohne Eingriff: Reihenfolge wie angelegt');
  const cols = db.prepare('PRAGMA table_info(planned_prints)').all().map((c) => c.name);
  ok(cols.includes('priority') && cols.includes('position'), 'Spalten priority und position sind da');

  // ---- moving ----
  const down = await call('POST', `planned/${id.A}/move`, { direction: 'down' });
  ok(down.status === 200 && down.body.moved === true && JSON.stringify(await names()) === '["B","A","C","D"]', 'A nach unten: B, A, C, D');
  ok(JSON.stringify(await names()) === '["B","A","C","D"]', 'Reihenfolge steht beim nächsten Laden noch (gespeichert)');
  const up = await call('POST', `planned/${id.D}/move`, { direction: 'up' });
  ok(up.body.moved === true && JSON.stringify(await names()) === '["B","A","D","C"]', 'D nach oben: B, A, D, C');
  const top = await call('POST', `planned/${id.B}/move`, { direction: 'up' });
  ok(top.status === 200 && top.body.moved === false && JSON.stringify(await names()) === '["B","A","D","C"]', 'ganz oben: nichts bewegt, kein Fehler');
  const bottom = await call('POST', `planned/${id.C}/move`, { direction: 'down' });
  ok(bottom.body.moved === false, 'ganz unten: nichts bewegt');

  // ---- Priority ----
  const prio = await call('PUT', `planned/${id.C}`, { priority: 2 });
  ok(prio.status === 200 && JSON.stringify(await names()) === '["C","B","A","D"]', 'C eilig: steht ganz oben');
  await call('PUT', `planned/${id.D}`, { priority: 1 });
  ok(JSON.stringify(await names()) === '["C","D","B","A"]', 'D hoch: hinter C, vor den normalen');
  const cross = await call('POST', `planned/${id.D}/move`, { direction: 'up' });
  ok(cross.body.moved === false && JSON.stringify(await names()) === '["C","D","B","A"]', 'Verschieben überschreitet die Priorität nicht');
  await call('PUT', `planned/${id.A}`, { priority: 1 });
  ok(JSON.stringify(await names()) === '["C","D","A","B"]', 'A hoch: ans Ende der Gruppe „hoch“');
  await call('POST', `planned/${id.A}/move`, { direction: 'up' });
  ok(JSON.stringify(await names()) === '["C","A","D","B"]', 'A in der Gruppe „hoch“ nach oben');
  const q = (await call('GET', 'queue/fit')).body;
  ok(q.map((r) => r.name).join('') === 'CADB' && q[0].priority === 2 && q[3].priority === 0, 'queue/fit: gleiche Reihenfolge, Priorität in der Antwort');

  // ---- inputs ----
  ok((await call('PUT', `planned/${id.B}`, { priority: 3 })).status === 400, 'Priorität 3 → 400');
  ok((await call('PUT', `planned/${id.B}`, { priority: 'eilig' })).status === 400, 'Priorität als Text → 400');
  ok((await call('POST', `planned/${id.B}/move`, { direction: 'left' })).status === 400, 'Richtung links → 400');
  ok((await call('POST', 'planned/99999/move', { direction: 'up' })).status === 404, 'unbekannter Eintrag → 404');
  await call('PUT', `planned/${id.B}`, { done: true });
  ok((await call('POST', `planned/${id.B}/move`, { direction: 'up' })).status === 400, 'erledigter Eintrag lässt sich nicht verschieben → 400');
  ok(JSON.stringify(await names()) === '["C","A","D"]', 'erledigter Eintrag steht nicht mehr in den offenen');
  await call('PUT', `planned/${id.B}`, { done: false });

  // ---- roles ----
  ok((await call('POST', `planned/${id.B}/move`, { direction: 'up' }, 'w')).status === 200, 'Werkstatt darf verschieben');
  ok((await call('POST', `planned/${id.B}/move`, { direction: 'up' }, 'v')).status === 403, '„Nur ansehen“ darf nicht verschieben');
  ok((await call('PUT', `planned/${id.B}`, { priority: 2 }, 'v')).status === 403, '„Nur ansehen“ darf keine Priorität setzen');

  // ---- a new entry goes to the end of its group ----
  const E = Number(add.run('E').lastInsertRowid);
  const after = await names();
  ok(after[after.length - 1] === 'E', 'neuer Eintrag steht hinten');
  await call('PUT', `planned/${E}`, { priority: 2 });
  ok((await names()).slice(0, 2).join('') === 'CE', 'neuer eiliger Eintrag steht in der Gruppe „eilig“ hinter C');

  // ---- feature off ----
  await setFeatures(call, { queue_order: false });
  const nowOff = await names();
  ok(nowOff.join('') === ['A', 'B', 'C', 'D', 'E'].join(''), `Funktion aus: Liste wieder in Anlegereihenfolge (${nowOff.join('')})`);
  ok((await call('POST', `planned/${id.A}/move`, { direction: 'down' })).status === 403, 'Funktion aus: Verschieben → 403');
  ok((await call('PUT', `planned/${id.A}`, { priority: 1 })).status === 403, 'Funktion aus: Priorität setzen → 403');
  await setFeatures(call, { queue_order: true });
  ok((await names())[0] === 'C', 'wieder an: gespeicherte Reihenfolge gilt weiter');
} finally {
  if (db) db.close();
  await S.stop();
}
