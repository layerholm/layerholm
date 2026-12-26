// Moving the library to another folder moves the model files and nothing else; a multi-color unit with spools in it cannot be deleted,
// an empty one comes back from the trash; "start update" is for admins with their own account only.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, tempDir } from './helpers.mjs';

const app = await startServer();
const call = client(app.H);
const PW = 'Test-Passwort-1';
/** Query on the app database. @param {string} sql */
const rows = (sql) => { const d = new DatabaseSync(path.join(app.data, 'layerholm.db')); try { return d.prepare(sql).all(); } finally { d.close(); } };
/** Change the app database. @param {string} sql */
const run = (sql) => { const d = new DatabaseSync(path.join(app.data, 'layerholm.db')); try { d.exec(sql); } finally { d.close(); } };
/** Upload a model, answers the id. @param {string} name */
const upload = async (name) => Number((await call(
  'POST', `library/upload?name=${name}.stl`, Buffer.from(`solid ${name}\nendsolid ${name}\n`), 'a', 'application/octet-stream')).body.id);
/** Wait for the running library job. */
const jobDone = async () => {
  for (let i = 0; i < 100; i++) {
    const job = (await call('GET', 'library/job')).body.job;
    if (!job || job.done_at || job.finished || job.state === 'done' || job.running === false) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
};
/** All files below a folder, relative. @param {string} dir @returns {string[]} */
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile())
  .map((d) => path.relative(dir, path.join(d.parentPath, d.name)).replace(/\\/g, '/')).sort() : []);

/** Move the library. */
async function move() {
  const ids = [await upload('one'), await upload('two')];
  const old = path.join(app.data, 'library');
  fs.writeFileSync(path.join(old, 'own-note.txt'), 'mine');
  const before = files(old).filter((f) => /^\d+\//.test(f));
  const target = tempDir('lh-moved-');
  ok((await call('POST', 'library/relocate', { path: target }, 'w')).status === 403, 'move: workshop refused');
  ok((await call('POST', 'library/relocate', { path: path.join(old, 'inside') })).status === 400, 'move: into itself refused');
  const full = tempDir('lh-full-');
  fs.mkdirSync(path.join(full, '7'));
  ok((await call('POST', 'library/relocate', { path: full })).status === 400 && files(old).length === before.length + 1,
    'move: target with model folders refused, nothing moved');
  const started = await call('POST', 'library/relocate', { path: target });
  await jobDone();
  for (let i = 0; i < 100 && files(old).length > 1; i++) await new Promise((r) => setTimeout(r, 50));
  ok(started.status === 200 && JSON.stringify(files(target)) === JSON.stringify(before), `move: all model files arrived (${files(target).length} of ${before.length})`);
  ok(JSON.stringify(files(old)) === '["own-note.txt"]', `move: only the own file stays behind (${files(old)})`);
  ok((await call('GET', `library/${ids[0]}/file`)).status === 200, 'move: the model can still be fetched');
}

/** Delete guard of a multi-color unit. */
async function unit() {
  await setFeatures(call, { library: true, ams: true });
  const full = (await call('POST', 'ams_units', { name: 'Einheit A', type: 'AMS', slots: 4 })).body.id;
  const free = (await call('POST', 'ams_units', { name: 'Einheit B', type: 'AMS', slots: 4 })).body.id;
  await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', color: 'Rot', weight_g: 1000 });
  run(`UPDATE spools SET ams_unit_id = ${full}, ams_slot = 1`);
  ok((await call('DELETE', `ams_units/${full}`)).status === 400 && rows(`SELECT 1 FROM ams_units WHERE id = ${full}`).length === 1, 'unit with a spool: refused');
  ok(rows(`SELECT 1 FROM spools WHERE ams_unit_id = ${full}`).length === 1, 'unit with a spool: the spool stays in it');
  const gone = await call('DELETE', `ams_units/${free}`);
  ok(gone.status === 200 && rows('SELECT 1 FROM ams_units').length === 1, 'empty unit: deleted, the other stays');
  ok((await call('GET', 'trash')).status === 200 && (await call('POST', `trash/${gone.body.trash_id}/restore`)).status === 200 && rows('SELECT 1 FROM ams_units').length === 2,
    'empty unit: back from the trash');
}

/** Who may start an update. */
async function update() {
  const body = { tag: 'v9.9.9' };
  ok((await call('POST', 'update/install', body, 'w')).status === 403, 'update: workshop refused');
  const chef = await call('POST', 'update/install', body);
  ok(chef.status === 409, `update: admin without a set-up helper is told so (${chef.status})`);
  ok((await fetch(`${app.H}/health/update-ready`, { headers: { 'x-layerholm-nonce': 'guess' } })).status === 404, 'update: a guessed nonce gets nothing');
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'bench', password: PW, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'bench', password: PW }, 'w');
  ok((await call('POST', 'update/install', { tag: 'v9.9.9' }, 'x')).status === 401, 'update: not signed in, no start');
  await setFeatures(call, { library: true });
  await move();
  await unit();
  await update();
} finally {
  await app.stop();
}
