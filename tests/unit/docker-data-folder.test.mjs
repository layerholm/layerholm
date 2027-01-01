// Docker: the data folder, its hints and the system packages of the images

import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer, client } from '../helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { loadScripts, iconHtml } from './browser-source.mjs';
import { dataFolderState, hookPoints, emptyMountHint, EMPTY_MOUNT_TEXT } from '../../layerholm/lib/backup/docker-data.js';
import { DatabaseSync } from 'node:sqlite';
import { createAuth } from '../../layerholm/lib/auth/auth.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { startHintSet } from '../../layerholm/lib/core/start-hints.js';

// ---------- docker data ----------
// Docker data folder (round 11, H4): warning when /data is not mounted from the host. A tester mounted a wrong folder on Unraid
// while the app writes to "/data". Negative check: without lib/backup/docker-data.js (or with "warn: false") the warning tests go red.

const HEX = 'a'.repeat(64);
const rootLine = '1000 900 0:50 / / rw,relatime master:1 - overlay overlay rw,lowerdir=/x';
/**
 * Mountinfo line of a mount point.
 * @param {string} root Path on the host
 * @param {string} mountPoint Path in the container
 * @returns {string}
 */
function line(root, mountPoint) { return `1001 1000 8:1 ${root} ${mountPoint} rw,relatime - ext4 /dev/sda1 rw`; }
/**
 * State with a simulated environment (Docker on, mountinfo from the text).
 * @param {string} mountinfo Content of /proc/self/mountinfo
 * @param {object} [extra] Replacement of individual accessors
 * @returns {object}
 */
function state(mountinfo, extra = {}) {
  return dataFolderState({ dataDir: '/data', env: { GATEWAY_DOCKER: '1' }, exists: () => false, read: () => mountinfo, device: () => 1, ...extra });
}

test('Docker: /data not mounted (root only) warns, pointing to the container path /data and the Unraid folder', () => {
  const s = state(rootLine);
  assert.equal(s.warn, true);
  assert.equal(s.state, 'not-mounted');
  assert.match(s.text, /Neuanlegen/);
  assert.match(s.text, /nicht \/daten/);
  assert.match(s.text, /\/mnt\/user\/appdata\/layerholm/);
  assert.match(s.text, /DATA_FOLDER_WARNING=0/);
});

test('Docker: the tester mistake, a wrong folder mounted instead of /data, warns (/data stays part of the root)', () => {
  assert.equal(state(`${rootLine}\n${line('/mnt/user/appdata/layerholm', '/other')}`).warn, true);
});

test('Docker: folder from the host or named volume on /data: no warning', () => {
  assert.equal(state(`${rootLine}\n${line('/mnt/user/appdata/layerholm', '/data')}`).warn, false);
  assert.equal(state(`${rootLine}\n${line('/var/lib/docker/volumes/layerholm_data/_data', '/data')}`).warn, false);
  assert.equal(state(`${rootLine}\n${line('/var/lib/docker/volumes/layerholm_data/_data', '/data')}`).state, 'ok');
});

test('Docker: nameless volume (VOLUME /data in the Dockerfile without a mount) warns', () => {
  const s = state(`${rootLine}\n${line(`/var/lib/docker/volumes/${HEX}/_data`, '/data')}`);
  assert.equal(s.warn, true);
  assert.equal(s.state, 'nameless');
  assert.match(s.text, /namenlosen Docker-Volume/);
});

test('Docker: a mount point below /data (only printfiles) does not replace /data', () => {
  assert.equal(state(`${rootLine}\n${line('/volume1/3d', '/data/printfiles')}`).warn, true);
});

test('Docker: spaces and octal escapes in the mount point are read', () => {
  assert.deepEqual(hookPoints(line('/mnt/a\\040b', '/data')), [{ root: '/mnt/a b', mountPoint: '/data' }]);
});

test('Docker: without mountinfo the device number of /data versus / decides', () => {
  /** Mountinfo not readable. @returns {never} */
  const without = () => { throw new Error('no mountinfo'); };
  assert.equal(state('', { read: without, device: () => 7 }).warn, true);
  assert.equal(state('', { read: without, device: (p) => (p === '/' ? 7 : 9) }).warn, false);
  assert.equal(state('', { read: without, device: without }).state, 'unknown');
});

test('Docker: can be switched off with DATA_FOLDER_WARNING=0; never a warning without Docker and in the Home Assistant add-on', () => {
  assert.equal(state(rootLine, { env: { GATEWAY_DOCKER: '1', DATA_FOLDER_WARNING: '0' } }).warn, false);
  assert.equal(state(rootLine, { env: {} }).warn, false, 'neither GATEWAY_DOCKER nor /.dockerenv');
  assert.equal(state(rootLine, { env: { GATEWAY_DOCKER: '1', SUPERVISOR_TOKEN: 'x' } }).warn, false, 'Add-on');
  assert.equal(state(rootLine, { env: {}, exists: (p) => p === '/.dockerenv' }).warn, true, '/.dockerenv suffices');
  assert.equal(state(rootLine, { exists: (p) => p === '/data/options.json' || p === '/.dockerenv' }).warn, false, 'add-on without token');
});

/** Preload for the server: /proc/self/mountinfo names the data folder as a nameless volume. */
const MOUNTINFO = `import fs from 'node:fs';
const read = fs.readFileSync, point = process.env.DATA_DIR.replace(/ /g, '\\\\040');
const line = '1001 1000 8:1 /var/lib/docker/volumes/${HEX}/_data ' + point + ' rw - ext4 /dev/sda1 rw';
fs.readFileSync = (p, ...more) => (p === '/proc/self/mountinfo' ? line : read(p, ...more));
`;

test('Docker: the running app warns in the start log, in GET storage and on the storage page', async () => {
  const preload = path.join(tempDir('lh-mountinfo-'), 'mountinfo.mjs');
  fs.writeFileSync(preload, MOUNTINFO);
  const s = await startServer({ env: { GATEWAY_DOCKER: '1' }, args: [`--import=${pathToFileURL(preload).href}`] });
  try {
    const call = client(s.H);
    await call('POST', 'auth/setup', { name: 'chef', password: 'a long test password 1' }, 'chef');
    const status = (await call('GET', 'storage', undefined, 'chef')).body;
    assert.match(String(status.data_folder_warning), /namenlosen Docker-Volume/);
    assert.match(s.log(), /WARNUNG: Der Datenordner/);
    const globals = { iconHtml, ROUTES: {}, esc: String, fmtNum: String, fmtBytes: String, fmtSize: String,
      cssCol: () => '', icon: () => '', store: { get: () => null }, terms: String, legacyValue: (_, v) => v, storageBarHtml: () => '', isAdmin: () => true };
    const page = loadScripts(['storage.js'], globals);
    assert.match(page.storageUsageHtml({ ...status, parts: {} }), /Daten nicht sicher\.<\/b> Der Datenordner/);
  } finally { await s.stop(); }
});

// ---------- docker empty hint ----------
// Audit round 12, bt12-4 / l12-1: Docker update with the old host folder "daten" and a new compose file ("./data") starts empty. The "data folder
// empty" hint never came, because the entrypoint creates backups and printfiles beforehand, and it only appeared in the log. Now these folders count as empty, and the
// setup page gets the hint via GET /api/auth/state (data_hint).
// Negative check: old state of emptyMountHint (every entry except dot files and LIESMICH.txt counts as content) → test "entrypoint folders" red;
// without databaseHint in authState → test "setup page" red.

/** Path with forward slashes. @param {string} p Path @returns {string} */
function slash(p) { return p.replace(/\\/g, '/'); }

/**
 * Hint for a real folder that Docker would have mounted as /data with host folder "…/data".
 * @param {string} dir Folder
 * @param {Record<string,string>} [env] Environment
 * @returns {string}
 */
function hintFor(dir, env = {}) {
  const mountinfo = `36 25 0:30 /volume1/docker/layerholm/data ${slash(dir).replaceAll(' ', '\\040')} rw - ext4 /dev/sda rw`; // as the kernel writes a space
  return emptyMountHint({ dataDir: slash(dir), env, exists: (p) => p === '/.dockerenv', read: () => mountinfo });
}

/** Data folder as the entrypoint leaves it before the first start: owner marker, backups, printfiles with subfolders. @returns {string} */
function afterEntrypoint() {
  const d = tempDir('lh-hint-');
  fs.writeFileSync(path.join(d, '.layerholm-owner'), '1000:1000');
  fs.mkdirSync(path.join(d, 'backups'));
  for (const n of ['Drucke', 'Warteschlange', 'Bibliothek']) fs.mkdirSync(path.join(d, 'printfiles', n), { recursive: true });
  return d;
}

test('Entrypoint folders (backups, printfiles with subfolders, marker) count as empty: the hint appears', () => {
  const d = afterEntrypoint();
  assert.equal(hintFor(d), EMPTY_MOUNT_TEXT);
  fs.writeFileSync(path.join(d, 'LIESMICH.txt'), 'x');
  fs.mkdirSync(path.join(d, 'gateway')); fs.writeFileSync(path.join(d, 'gateway', 'sync-key.json'), '{}');
  fs.writeFileSync(path.join(d, 'gateway-key.json'), '{}');
  assert.equal(hintFor(d), EMPTY_MOUNT_TEXT, 'readme file and gateway folder come from the entrypoint');
});

test('Real data (database, a backup, a print file) or DATA_FOLDER_WARNING=0: no hint', () => {
  const d = afterEntrypoint();
  assert.equal(hintFor(d, { DATA_FOLDER_WARNING: '0' }), '');
  fs.writeFileSync(path.join(d, 'printfiles', 'Drucke', 'part.3mf'), 'x');
  assert.equal(hintFor(d), '', 'print file');
  const e = afterEntrypoint();
  fs.writeFileSync(path.join(e, 'backups', 'layerholm-2026-12-14.tar'), 'x');
  assert.equal(hintFor(e), '', 'backup');
  const f = afterEntrypoint();
  fs.writeFileSync(path.join(f, 'layerholm.db'), 'x');
  assert.equal(hintFor(f), '', 'database');
});

test('The text names the line ./daten:/data and no renaming', () => {
  assert.match(EMPTY_MOUNT_TEXT, /\.\/data:\/data in \.\/daten:\/data/);
  assert.match(EMPTY_MOUNT_TEXT, /Lege dann kein Konto an/);
  assert.doesNotMatch(EMPTY_MOUNT_TEXT, /mv /);
});

/**
 * Response of GET /api/auth/state of an installation.
 * @param {boolean} withUser whether an account already exists
 * @returns {Promise<any>}
 */
async function authStateOf(withUser) {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  /** Remember the response. @param {any} res Response @param {number} _code Status @param {any} body Content @returns {void} */
  function send(res, _code, body) { res.body = body; }
  const auth = createAuth({ db, HttpError, send, readBody: async () => ({}) });
  if (withUser) db.prepare("INSERT INTO users (name, pass, role, created_at) VALUES ('boss', 'x', 'admin', '2026-12-15')").run();
  const res = /** @type {any} */ ({});
  await auth.handle({ method: 'GET', headers: {} }, res, ['auth', 'state'], null);
  return res.body;
}

test('Setup page: GET /api/auth/state returns data_hint as long as there is no account', async () => {
  startHintSet('data-folder-empty', EMPTY_MOUNT_TEXT);
  assert.equal((await authStateOf(false)).data_hint, EMPTY_MOUNT_TEXT);
  assert.equal('data_hint' in await authStateOf(true), false, 'no hint with an account');
  startHintSet('data-folder-empty', '');
  assert.equal('data_hint' in await authStateOf(false), false, 'no field without a hint');
});

/** Run the page's login check with this answer of the server; returns what the screen was filled with. @param {any} state @returns {Promise<string>} */
async function pageOf(state) {
  let filled = '';
  /** Records the HTML an element gets. @param {string} _ position @param {string} h HTML @returns {void} */
  const insert = (_, h) => { filled += h; };
  /** An element of the fake page. @returns {any} */
  const element = () => {
    const e = { insertAdjacentHTML: insert, querySelector: () => ({ insertAdjacentHTML: insert }) };
    Object.defineProperty(e, 'innerHTML', { set: (h) => insert('', h) });
    return Object.assign(e, { addEventListener: Boolean, focus: Boolean });
  };
  const ctx = loadScripts(['auth-ui.js'], { fetch: async () => ({ ok: true, json: async () => state }), esc: (/** @type {string} */ x) => x,
    document: { createElement: element, body: { appendChild: Boolean }, documentElement: { dataset: {} } }, location: { protocol: 'https:', hostname: 'x' },
    $: (/** @type {string} */ sel) => (sel === '#auth-form' ? element() : null), inputEl: () => null, setTimeout: () => 0, sourceFootHtml: () => '',
    lockedSubmit: (/** @type {Function} */ action) => action });
  assert.equal(await ctx.authEnsureLogin(), false);
  return filled;
}

test('UI: die Einrichtungsseite zeigt den Hinweis aus auth/state', async () => {
  const page = await pageOf({ setup: true, data_hint: 'Ordner leer\nLage\nSchritt eins\nNeu? Alles gut' });
  assert.match(page, /id="auth-data-hint"/);
  assert.match(page, /<li>Schritt eins<\/li>/);
  assert.doesNotMatch(await pageOf({ setup: true }), /auth-data-hint/);
});

// ---------- docker folder docs ----------
// Audit run 12, bt12-5 and l12-2: The Docker guides said three different things about the host folder (data stays, rename it, ./daten is written in the file),
// and `mv daten data` nested the data because the package already brings a folder data. Now the same statement applies everywhere:
// new installation = ./data, old installation = enter ./daten:/data in the new docker-compose.yml, rename nothing.
// Control check: with the state before the fix (old texts) the tests "one statement" and "no mv" are red.

/** Source text of a repository path. @param {string} p path from the root @returns {string} */
function source(p) { return fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'); }
const DOCS = ['README.md', 'layerholm/INSTALLATION.md', 'docs/setup.md', 'layerholm/public/help-faq-2.js', 'layerholm/docker-compose.yml',
  'layerholm/CHANGELOG.md', 'tools/build-packages.mjs'];

// source guard: the same statement in every Docker guide
test('Eine Aussage: jede Docker-Anleitung nennt ./daten:/data für alte Installationen', () => {
  for (const f of DOCS) assert.match(source(f), /\.\/daten:\/data/, `${f} nennt ./daten:/data nicht`);
});

// source guard: forbidden instruction in the guides
test('Kein „benenne um“: mv daten data steht nirgends als Anweisung, nur als Warnung vor dem Verschachteln', () => {
  for (const f of [...DOCS, 'docs/handbook.md']) {
    const text = source(f);
    for (const m of text.matchAll(/mv daten data/g)) {
      assert.match(text.slice(m.index, m.index + 120), /verschachtel|nested/, `${f}: mv daten data als Anweisung`);
    }
    assert.doesNotMatch(text, /Benenne `\.\/daten` um/, `${f}: alte Umbenennen-Anweisung`);
  }
});

// source guard: forbidden sentences in the guides
test('Keine alten Widersprüche: „Compose-Datei nimmt ./daten“, „Ordner daten bleibt“, „Unterordner daten muss“', () => {
  const all = DOCS.map(source).join('\n');
  assert.doesNotMatch(all, /Compose-Datei nimmt `\.\/daten`/);
  assert.doesNotMatch(all, /Der Ordner (`|<code>)daten(`|<\/code>) bleibt/);
  assert.doesNotMatch(all, /Unterordner (`|<code>|„)daten(`|<\/code>|“) muss/);
  assert.doesNotMatch(all, /den Ordner "daten" daneben/);
});

// source guard: Docker reads the compose file; the package hint is written by the package build and is a text
test('Die mitgelieferte docker-compose.yml hängt ./data ein, das Paket bringt data mit Hinweis mit', () => {
  assert.match(source('layerholm/docker-compose.yml'), /^\s+- \.\/data:\/data\s*$/m);
  const build = source('tools/build-packages.mjs');
  assert.match(build, /DATA_(?:HINT|NOTE)[\s\S]{0,600}\.\/daten:\/data/);
  assert.doesNotMatch(build, /funktioniert weiter, wenn/);
});

// ---------- dockerfiles ----------
// Docker image and Home Assistant add-on bring the same system packages (bt10-12: the add-on lacked tesseract-ocr).

/**
 * Packages of all “apk add” lines of a Dockerfile (line continuations with \ joined).
 * @param {string} path path relative to the repo
 * @returns {Set<string>} package names
 */
function apkPackages(path) {
  const text = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\\\r?\n/g, ' ');
  const packages = new Set();
  for (const m of text.matchAll(/apk add --no-cache ([^&\n]+)/g)) {
    for (const p of m[1].trim().split(/\s+/)) packages.add(p);
  }
  return packages;
}

test('HA-Add-on hat alle Systempakete des Docker-Abbilds', () => {
  const docker = apkPackages('layerholm/Dockerfile');
  const ha = apkPackages('homeassistant/layerholm/Dockerfile');
  assert.ok(docker.has('tesseract-ocr'), 'Docker-Abbild ohne tesseract-ocr – Test prüft nichts mehr');
  const missing = [...docker].filter((p) => !ha.has(p));
  assert.deepEqual(missing, [], `im HA-Add-on fehlen: ${missing.join(', ')}`);
});
