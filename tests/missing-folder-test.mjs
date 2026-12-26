// A folder below the data folder or the share can be removed or renamed while the server runs (the share is a network folder that
// users can reach). No page may answer "500 Interner Fehler" then, and uploads and backups bring the folder back. Same fault class:
// two uploads of the same name at the same moment must not share a temporary file.
//   1. every fixed GET route the browser scripts call, with all features on, after all folders are gone
//   2. every way that writes a file, each right after all folders are gone
//   3. many uploads of one name at once: all succeed, every file keeps its own content
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, setFeatures, APP, APP_URL } from './helpers.mjs';
import { jpeg, dataUrl } from './jpeg-fixture.mjs';

const { FEATURES } = await import(`${APP_URL}/lib/core/features.js`);
const S = await startServer();
const call = client(S.H);
const RETRIES = 20, RETRY_MS = 250;
const PARALLEL = 12;
/** Remove every folder below the data folder (the open database stays, like on a real machine). @returns {void} */
function foldersRemove() {
  for (const e of fs.readdirSync(S.data, { withFileTypes: true })) {
    if (e.isDirectory()) fs.rmSync(path.join(S.data, e.name), { recursive: true, force: true, maxRetries: RETRIES, retryDelay: RETRY_MS });
  }
}
/** Every GET route without a parameter value from the browser scripts. @returns {string[]} */
function browserRoutes() {
  const dir = path.join(APP, 'public');
  return [...new Set(fs.readdirSync(dir).filter((f) => f.endsWith('.js'))
    .flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/api\('GET', '([a-z][^'$]*)'\)/g)].map((m) => m[1])))].sort();
}
/** Upload G-code as raw body. @param {string} route @param {string} text @returns {Promise<any>} */
const gcodeUpload = (route, text) => call('POST', route, Buffer.from(text), 'a', 'application/octet-stream');
/** A slim G-code file with one plate. @param {string} note @returns {string} */
const gcode = (note) => `; ${note}\n; estimated printing time (normal mode) = 1h\n; filament used [g] = 10\n`;

try {
  await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomBytes(9).toString('hex') });
  const on = await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  ok(on.status === 200, `all features switched on (${on.status})`);
  const spool = (await call('POST', 'spools', { manufacturer: 'eSun', material: 'PLA', color: 'Red', weight_g: 1000, status: 'new' })).body;
  const project = (await call('POST', 'projects', { name: 'Halter' })).body;

  const routes = browserRoutes();
  // source guard: false hit. The addresses read here are then all asked of the running server; this only reports that too few were found
  ok(routes.length > 100, `${routes.length} GET routes read from the browser scripts`);
  foldersRemove();
  const broken = [];
  for (const route of routes) {
    const answer = await call('GET', route);
    if (answer.status >= 500) broken.push(`${route} ${answer.status}`);
  }
  ok(!broken.length, `without folders no GET route fails: ${broken.join(', ')}`);

  /** @type {Array<[string, () => Promise<any>]>} */
  const writes = [
    ['print file upload', () => gcodeUpload('printfiles/upload?name=a.gcode', gcode('a'))],
    ['queue upload', () => gcodeUpload('planned/upload?name=a.gcode', gcode('a'))],
    ['library upload', () => gcodeUpload('library/upload?name=a.stl', 'solid a\nendsolid a\n')],
    ['spool photo', () => call('PUT', `spoolphoto/save?id=${spool.id}`, { image: dataUrl(jpeg()) })],
    ['quote photo', () => call('POST', `quotephoto/save?project=${project.id}`, { image: dataUrl(jpeg()) })],
    ['backup', () => call('POST', 'backups', {})],
    ['backup plan', () => call('GET', 'backup-plan')],
  ];
  for (const [what, write] of writes) {
    foldersRemove();
    const answer = await write();
    ok(answer.status < 300, `${what} without folders works (${answer.status} ${answer.status < 300 ? '' : answer.text})`);
  }
  const backups = await call('GET', 'backups');
  ok(backups.status === 200 && backups.body.length === 0, 'the backup list is empty after the folder was removed');

  const share = path.join(S.data, 'printfiles', 'Drucke');
  const sent = await Promise.all(Array.from({ length: PARALLEL }, (_, i) => gcodeUpload('printfiles/upload?name=same.gcode', gcode(`number ${i}`))));
  ok(sent.every((a) => a.status === 201), `${PARALLEL} uploads of one name at once: all succeed (${sent.map((a) => a.status).join(' ')})`);
  const contents = sent.map((a) => (a.status === 201 ? fs.readFileSync(path.join(share, a.body.name), 'utf8') : ''));
  ok(new Set(sent.map((a) => a.body.name)).size === PARALLEL && contents.every((text, i) => text === gcode(`number ${i}`)),
    'each upload has its own file with its own content');
  ok(!fs.readdirSync(share).some((f) => f.endsWith('.part')), 'no half file stays');

  const queued = await Promise.all(Array.from({ length: PARALLEL }, (_, i) => gcodeUpload('planned/upload?name=same.gcode', gcode(`queue ${i}`))));
  ok(queued.every((a) => a.status === 201), `${PARALLEL} queue uploads at once: all succeed (${queued.map((a) => a.status).join(' ')})`);
  const stored = fs.readdirSync(path.join(S.data, 'queue')).map((f) => fs.readFileSync(path.join(S.data, 'queue', f), 'utf8'));
  ok(Array.from({ length: PARALLEL }, (_, i) => gcode(`queue ${i}`)).every((text) => stored.includes(text)), 'each queue upload keeps its own file');
  const listed = await call('GET', 'printfiles');
  ok(listed.status === 200 && listed.body.length >= PARALLEL, `the list shows the files (${listed.status})`);
} catch (err) {
  ok(false, `error: ${/** @type {Error} */ (err).stack}`);
} finally {
  if (process.exitCode) for (const line of S.log().split('\n').filter((l) => /error|ENOENT/i.test(l)).slice(-20)) console.log(`server log: ${line}`);
  await S.stop();
}
