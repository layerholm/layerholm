// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Way back to the REAL version before the English file names (git commit PREVIOUS = b660c91f): what this version wrote into the data folder
// under new names must be found and deleted by the previous one again. Producer and reader are the two real apps:
// the new app stores the photo of a finished print, the previous app shows and deletes it; also a left-over temporary copy of a backup goes.
// Counter-check: on a copy without the way back the previous app does not find the photo and leaves the file behind.
// Then the second update: the new app reads the photo under its old name and deletes it.
// Run: node tests/rollback-files-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ok, skip, startServer, tempDir, client, setFeatures, APP } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';

const PREVIOUS = 'b660c91f';
const PASSWORD = 'passwort-fuer-den-test';
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const URL_PHOTO = `data:image/jpeg;base64,${JPEG.toString('base64')}`;

const prev = extractCommit(PREVIOUS, ['layerholm', 'server.js']);
if (!prev) { skip(`git oder Commit ${PREVIOUS} fehlt: Rückweg-Test gegen die echte alte Fassung übersprungen`); process.exit(0); }
const oldApp = path.join(prev, 'layerholm');
const data = tempDir('lh-files-back-');
/** @param {string} dir @returns {string[]} the photos in the data folder */
function photos(dir) {
  return fs.readdirSync(path.join(dir, 'wish-photos')).sort();
}

/** Start an app on a data folder and sign in. @param {string} dir data folder @param {string} [app] program folder */
async function start(dir, app = APP) {
  const s = await startServer({ dir: app, data: dir, keepData: true });
  const call = client(s.H);
  const state = (await call('GET', 'auth/state')).body;
  await call('POST', state.setup ? 'auth/setup' : 'auth/login', { name: 'anna', password: PASSWORD });
  return { s, call };
}
/** Run the way back of the new version as install.sh does. @param {string} dir data folder @param {string[]} more */
function wayBack(dir, more) {
  const tool = path.join(APP, 'lib', 'db', 'names-rollback.js');
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', tool, '--data', dir, '--previous', oldApp, ...more], { timeout: 300000, encoding: 'utf8' });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}
/** The wish on which the photo is stored. @param {(s: DatabaseSync) => void} work */
function database(work) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try { return work(db); } finally { db.close(); }
}

// 1. the previous version creates two wishes that came through the gateway
let { s, call } = await start(data, oldApp);
await setFeatures(call, { wishes: true, guest_gateway: true, guest_gateway_pickup: true });
const ids = [];
for (const title of ['Vase', 'Haken']) ids.push((await call('POST', 'wishes', { title })).body.id);
await s.stop();
// The columns of the gateway appear with the first connection to a gateway; here they are added with the previous version's own list.
const { PICKUP_COLUMNS } = await import(pathToFileURL(path.join(oldApp, 'lib', 'gateway', 'gateway-pickup.js')).href);
database((db) => {
  for (const [name, type] of [['gateway_ref', 'TEXT'], ...PICKUP_COLUMNS]) db.exec(`ALTER TABLE wishes ADD COLUMN ${name} ${type}`);
  db.prepare("UPDATE wishes SET gateway_ref = 'g' || id, status = 'printed'").run();
});

// 2. the new version stores the photos of the finished prints
({ s, call } = await start(data));
for (const id of ids) ok((await call('PUT', `gateway/wish/${id}/photo`, { photo: URL_PHOTO })).status === 200, `photo of wish ${id} stored`);
const stored = (await call('GET', `gateway/wish/${ids[0]}/photo`)).buf;
await s.stop();
ok(photos(data).join() === ids.map((id) => `${id}-done.jpg`).join(), `the new version writes <n>-done.jpg: ${photos(data)}`);
// source guard: contract between the writer of the temporary copy (network target, needs a share) and the way back that removes it by this name
ok(fs.readFileSync(path.join(APP, 'lib', 'backup', 'network-target.js'), 'utf8').includes('`.net-${'), 'the temporary copy of a backup is called .net-….tmp');
fs.writeFileSync(path.join(data, '.net-0a1b2c3d.tmp'), 'copy of a backup');
fs.writeFileSync(path.join(data, 'keep.net-x.tmp'), 'not ours');

// counter-check: without the way back the previous version neither shows nor deletes the photo
const without = tempDir('lh-files-none-');
fs.cpSync(data, without, { recursive: true });
let other = await start(without, oldApp);
ok((await other.call('GET', `gateway/wish/${ids[0]}/photo`)).status === 404, 'counter-check: the previous version does not know -done');
await other.call('DELETE', `gateway/wish/${ids[0]}/photo`);
await other.s.stop();
ok(fs.existsSync(path.join(without, 'wish-photos', `${ids[0]}-done.jpg`)), 'counter-check: deleting there leaves the file behind');

// 3. the way back, as install.sh --rollback calls it
let r = wayBack(data, ['--check']);
ok(r.code === 3 && photos(data)[0].includes('-done.') && fs.existsSync(path.join(data, '.net-0a1b2c3d.tmp')), `--check changes nothing (${r.code})`);
r = wayBack(data, ['--values-back']);
ok(r.code === 0, `way back ran: ${r.text}`);
ok(photos(data).join() === ids.map((id) => `${id}-fertig.jpg`).join(), `the photos have their old names: ${photos(data)}`);
ok(database((db) => db.prepare('SELECT finished_photo AS f FROM wishes ORDER BY id').all().map((x) => x.f)).join() === photos(data).join(), 'and the column names them');
ok(!fs.existsSync(path.join(data, '.net-0a1b2c3d.tmp')) && fs.existsSync(path.join(data, 'keep.net-x.tmp')), 'the left-over temporary copy is gone, a foreign file stays');

// 4. the previous version shows and deletes them
({ s, call } = await start(data, oldApp));
const shown = await call('GET', `gateway/wish/${ids[0]}/photo`);
ok(shown.status === 200 && shown.buf.equals(stored), 'the previous version shows the photo');
ok((await call('DELETE', `gateway/wish/${ids[0]}/photo`)).status === 200 && photos(data).join() === `${ids[1]}-fertig.jpg`, 'and deletes the file');
await s.stop();

// 5. second update: the new version reads and deletes the old name
({ s, call } = await start(data));
ok((await call('GET', `gateway/wish/${ids[1]}/photo`)).buf.equals(stored), 'after the second update the photo is shown');
await call('DELETE', `gateway/wish/${ids[1]}/photo`);
ok(photos(data).length === 0, 'and deleted');
await s.stop();
