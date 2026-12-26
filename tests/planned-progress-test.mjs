// Parts list of a project: "✓ Gedruckt" takes a copy off the queue, but the total stays and the printed count rises; "Rückgängig" reverses it.
// A print booked later in the project counts the same copy, not a second one.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'tracematch-pass-1' });
  await setFeatures(call, { queue: true, parts_list: true });
  const project = (await call('POST', 'projects', { name: 'Boxes' })).body.id;
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  const entry = Number(db.prepare(`INSERT INTO planned_prints (project_id, name, duration_s, filaments, qty, created_at) VALUES (?, 'Box', 3600, '[]', 3, ?)`)
    .run(project, new Date().toISOString()).lastInsertRowid);
  /** "ready von total" and the remaining hours of the parts list. */
  const state = async () => {
    const r = (await call('GET', `planned?project_id=${project}`)).body;
    return `${r.progress.ready}/${r.progress.total} ${r.progress.left_hours}h ${r.items[0].ready}/${r.items[0].total}`;
  };
  ok((await state()) === '0/3 3h 0/3', `three planned: ${await state()}`);
  await call('PUT', `planned/${entry}`, { tick: 1 });
  ok((await state()) === '1/3 2h 1/3', `one ticked off, total stays: ${await state()}`);
  await call('PUT', `planned/${entry}`, { tick: -1 });
  ok((await state()) === '0/3 3h 0/3', `undone: ${await state()}`);
  ok((await call('PUT', `planned/${entry}`, { tick: -1 })).status === 409, 'nothing left to take back');
  ok((await call('PUT', `planned/${entry}`, { tick: 2 })).status === 400, 'only one copy at a time');
  await call('PUT', `planned/${entry}`, { tick: 1 });
  db.prepare("INSERT INTO prints (name, date, project_id, success) VALUES ('Box', '2026-12-24', ?, 1)").run(project);
  ok((await state()) === '1/3 2h 1/3', `the print booked afterwards is the ticked copy: ${await state()}`);
  await call('PUT', `planned/${entry}`, { tick: 1 });
  await call('PUT', `planned/${entry}`, { done: true });
  ok((await state()) === '3/3 0h 3/3', `all ticked: ${await state()}`);
  await call('PUT', `planned/${entry}`, { done: false });
  ok((await state()) === '2/3 1h 2/3', `last one taken back: ${await state()}`);
  db.close();
} finally {
  await s.stop();
}
