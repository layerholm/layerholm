// Small findings before the release after v2026.12.27-2: notes and messages around backups, the way back and API keys after --reset-password.
// Run: node --test tests/unit/n27b-backup.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createPackageReader, tarHeader, tarPad } from '../../layerholm/lib/core/package-info.js';
import { packNote, packageNote } from '../../layerholm/lib/core/package-names.js';
import { apiKeysKeptNote, apiKeysRevoke, REVOKE_KEYS_FLAG } from '../../layerholm/lib/auth/reset-keys.js';
import { main } from '../../layerholm/lib/db/names-rollback.js';
import { createSettingsForBrowser } from '../../layerholm/lib/core/settings.js';
import { noteFilaments } from '../../layerholm/lib/guests/wish-parts-queue.js';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';
import { createLog, oneLineFor } from '../../layerholm/lib/util/log.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { printFilesDelete, NEUTRAL_PRINT } from '../../layerholm/lib/guests/guest-workshop.js';
import { giveUpOlder, keptUnlessGone } from '../../layerholm/lib/camera/timelapse.js';
import { addressWithoutSecrets } from '../../layerholm/lib/backup/data-export.js';
import { shareCopyNote, shareCopiesPlan, shareNotes } from '../../layerholm/lib/guests/share-copy.js';
import { withoutEmpty } from '../../layerholm/lib/printers/empty-record.js';
import { createPrintList } from '../../layerholm/lib/printing/prints-list.js';

/** Does nothing: stands in where a call does not matter. */
const noop = () => {};

class HttpError extends Error {
  /** Like HttpError of the app. @param {number} status @param {string} message */
  constructor(status, message) { super(message); this.status = status; }
}
const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');

/** A tar with one entry. @param {string} name @returns {string} path of the file */
function oneEntry(name) {
  const file = path.join(tempDir('lh-n27b-'), 'p.tar'), data = Buffer.from('x');
  fs.writeFileSync(file, Buffer.concat([tarHeader(name, data.length, Date.now()), data, tarPad(data.length), Buffer.alloc(1024)]));
  return file;
}

test('a move package without any file held the database only, whatever its age', () => {
  assert.equal(packNote('migration', 0), packageNote('database'));
  assert.equal(packNote('migration', 3), packageNote('migration'));
});

test('a package with files but no database says so', async () => {
  const reader = createPackageReader({ HttpError: /** @type {any} */ (HttpError) });
  const dir = tempDir('lh-n27b-');
  await assert.rejects(reader.untar(oneEntry('photos/a.jpg'), path.join(dir, 'a.db'), path.join(dir, 'stage')), /nur Dateien, keine Datenbank/);
  await assert.rejects(reader.untar(oneEntry('nothing/a.txt'), path.join(dir, 'b.db'), path.join(dir, 'stage')), /keine Sicherung von Layerholm/);
});

test('API keys stay after --reset-password and are named; --revoke-api-keys removes them', () => {
  const db = new DatabaseSync(':memory:');
  assert.equal(apiKeysKeptNote(/** @type {any} */ (db)), '', 'no table: nothing to say');
  assert.match(apiKeysRevoke(/** @type {any} */ (db)), /^0 /);
  db.exec('CREATE TABLE api_keys (id INTEGER PRIMARY KEY); INSERT INTO api_keys VALUES (1), (2)');
  const note = apiKeysKeptNote(/** @type {any} */ (db));
  assert.match(note, /^2 API-Schlüssel gelten weiter/);
  assert.ok(note.includes(REVOKE_KEYS_FLAG));
  assert.match(apiKeysRevoke(/** @type {any} */ (db)), /^2 API-Schlüssel widerrufen/);
  assert.equal(apiKeysKeptNote(/** @type {any} */ (db)), '');
});

test('the way back keeps before-… when the previous version reads that name', async () => {
  const data = tempDir('lh-n27b-'), backups = path.join(data, 'backups');
  fs.mkdirSync(backups);
  fs.writeFileSync(path.join(backups, 'before-2026-12-27-101010.db'), 'x');
  const log = console.log;
  console.log = noop;
  try { assert.equal(await main(['--data', data, '--previous', APP, '--no-warning']), 0); } finally { console.log = log; }
  assert.deepEqual(fs.readdirSync(backups), ['before-2026-12-27-101010.db']);
});

test('a gateway message makes one line in the event log, though console lines are logged too', async () => {
  const db = new DatabaseSync(':memory:');
  const log = createLog({ db: /** @type {any} */ (db) });
  const lines = [];
  const real = console.log;
  console.log = noop;
  log.hookConsole();
  try { oneLineFor(log.event, 'Gast-Pforte', (l) => lines.push(l))('warn', 'Gast-Pforte: Konto 1: gesperrt'); } finally { console.log = real; }
  const { items } = log.list({});
  assert.deepEqual(items.map((i) => [i.area, i.text]), [['Gast-Pforte', 'Konto 1: gesperrt']]);
  assert.deepEqual(lines, ['Gast-Pforte: Konto 1: gesperrt']);
  // source guard: server.js must not write a gateway message twice; its wiring cannot be run here
  assert.doesNotMatch(fs.readFileSync(path.join(APP, 'server.js'), 'utf8'), /console\.(log|error)\([^\n]*\n?[^\n]*logEvent\([^\n]*'Gast-Zugang'/);
});

test('the rebuild report names the accounts it deleted in the gateway', () => {
  const ctx = vm.createContext({ esc: String, plural: (n, one, many) => (Number(n) === 1 ? one : many), fmtDateTime: String });
  const code = source('gateway-rebuild.js');
  vm.runInContext([code.split('\n').find((z) => z.startsWith('const rebuildReason')), cut(code, 'function rebuildDeletedHtml'),
    cut(code, 'function rebuildReportHtml')].join('\n'), ctx);
  /** The report as the page shows it. */
  const html = (accounts) => vm.runInContext(`rebuildReportHtml(${JSON.stringify({ time: 't', reason: 'r', accounts })})`, ctx);
  assert.match(html({ orphans_deleted: 1 }), /1 Konto im Gast-Zugang gelöscht, weil es in der App keinen Gast dazu gibt/);
  assert.match(html({ deleted_in_gateway: 2 }), /2 Konten im Gast-Zugang gelöscht, weil die App den Gast schon gelöscht hatte/);
  assert.doesNotMatch(html({ orphans_deleted: 0 }), /gelöscht, weil/);
});

test('a split parts list names every material and color in the card head and no color twice in the queue', () => {
  const ctx = vm.createContext({ esc: String, dot: () => '●' });
  const code = source('print-wishes.js');
  const names = source('wish-material.js').split('\n').find((z) => z.startsWith('const wishNames'));
  const pieces = [names, /^const wishMoreColorsHtml[\s\S]*?join\(''\);$/m.exec(code)[0], cut(source('wish-material.js'), 'function wishMaterialHtml')];
  vm.runInContext(pieces.join('\n'), ctx);
  const wish = { material: 'PLA', color: 'Weiß', more_colors: [], parts: [{ material: 'PLA', color: 'Weiß' }, { material: 'PETG', color: 'weiß' }] };
  assert.equal(vm.runInContext(`wishMaterialHtml(${JSON.stringify(wish)})`, ctx), ' · PLA, PETG · weiß');
  const filaments = noteFilaments({ material: 'PLA', color: 'Weiß', more_colors: JSON.stringify([{ color: 'weiß' }, { color: 'Rot' }]) });
  assert.deepEqual(filaments.map((f) => f.name), ['Weiß', 'Rot']);
});

test('the guest page names every material and color of a split parts list', () => {
  const rows = [];
  /** An element that takes anything. */
  const node = () => ({ append() {}, });
  const ctx = vm.createContext({ guestEl: node, guestDetailRow: (dl, label, value) => rows.push([label, value]), guestParts: node, guestDayText: String,
    guestPurposeText: () => '', guestImagesRow: () => null, guestLinkElement: node });
  const code = fs.readFileSync(path.join(APP, 'gateway', 'public', 'guest-wishes.js'), 'utf8');
  vm.runInContext([code.split('\n').find((z) => z.startsWith('const guestNames')), cut(code, 'function guestDetails')].join('\n'), ctx);
  const wish = { quantity: 4, material: 'PLA', colors: [{ name: 'Weiß' }], parts: [{ material: 'PLA', color: 'Weiß' }, { material: 'PETG', color: 'Weiß' }] };
  vm.runInContext(`guestDetails(${JSON.stringify(wish)})`, ctx);
  assert.equal(Object.fromEntries(rows).Material, 'PLA, PETG');
  assert.equal(Object.fromEntries(rows)['Farben'], 'Weiß');
});

test('a draft another account left in the tab is not shown', () => {
  const store = new Map();
  /** Tab storage of the made-up browser. */
  const sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const ctx = vm.createContext({ sessionStorage, GUEST_DRAFT: 'd' });
  const code = fs.readFileSync(path.join(APP, 'gateway', 'public', 'guest-new.js'), 'utf8');
  const ask = "const guestEmptyDraft = () => ({ request_id: 'new' }); const GUEST_REQUEST_FORM = /x/; let guestOwner = 'anna';";
  vm.runInContext(`${ask} ${cut(code, 'function guestDraftRead')}`, ctx);
  sessionStorage.setItem('d', JSON.stringify({ title: 'x', colors: [], owner: 'ben' }));
  assert.equal(vm.runInContext('guestDraftRead().title', ctx), undefined);
  sessionStorage.setItem('d', JSON.stringify({ title: 'x', colors: [], owner: 'anna' }));
  assert.equal(vm.runInContext('guestDraftRead().title', ctx), 'x');
  // source guard: the draft names its owner; saving needs the whole guest page
  assert.match(cut(code, 'function guestDraftSave'), /owner: guestOwner/);
});

test('the settings for the browser carry neither the ids of the last import nor the notes about share copies', () => {
  const core = /** @type {any} */ ({ db: null });
  createSettingsForBrowser(core);
  const out = core.publicSettings({ last_import: { ids: [1, 2] }, share_copies: { since: 1, copies: [] }, currency: 'EUR' });
  assert.deepEqual([out.last_import, out.share_copies], [undefined, undefined]);
});

test('deleting a guest also removes the camera images kept from a failed video of their print', () => {
  const dataDir = tempDir('n27b-kept-'), db = new DatabaseSync(':memory:');
  for (const name of ['kept-7-1', 'kept-8-1']) fs.mkdirSync(path.join(dataDir, 'timelapse', name), { recursive: true });
  db.exec(`CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, project_id INTEGER, file_name TEXT, thumb TEXT, photo TEXT, timelapse TEXT);
    CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, print_id INTEGER);
    INSERT INTO prints (id, project_id) VALUES (1, 3), (2, 4);
    INSERT INTO printer_jobs VALUES (7, 1), (8, 2);`);
  printFilesDelete(db, { dataDir }, [{ id: 1 }]);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'timelapse')), ['kept-8-1']);
  db.close();
});

test('images left from a print of a deleted guest are removed, not kept', () => {
  const root = tempDir('n27b-left-'), db = new DatabaseSync(':memory:'), dir = path.join(root, `tmp-1-${Date.parse('2026-12-01T10:00:00Z')}`);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'f00001.jpg'), 'x');
  db.exec('CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, printer_id INTEGER, name TEXT, started_at TEXT)');
  const add = db.prepare('INSERT INTO printer_jobs (printer_id, name, started_at) VALUES (1, ?, ?)');
  add.run(NEUTRAL_PRINT, '2026-12-01T10:00:00.000Z');
  add.run('next', '2026-12-02T10:00:00.000Z');
  assert.equal(giveUpOlder(db, root, 1), null);
  assert.deepEqual(fs.readdirSync(root), []);
  db.close();
});

test('the outlet button in Telegram writes the event log', async () => {
  const code = fs.readFileSync(new URL('../../layerholm/lib/core/extra-modules.js', import.meta.url), 'utf8');
  const logged = [], printers = [{ id: 1 }];
  const world = vm.createContext({ db: { prepare: (sql) => ({ all: () => (sql === 'SELECT id FROM printers' ? printers : []) }) }, withoutEmpty, escHtml: String, prTag: () => '',
    assist: { switchPrinter: noop },
    core: { security: { alarmGuard: noop }, logEvent: (...entry) => logged.push(entry), printerConfig: () => ({ name: 'K1' }), mainPrinterId: () => 1 } });
  vm.runInContext(cut(code, 'function botPowerSwitch').replace(/^(?!async)/, 'async '), world);
  await vm.runInContext("botPowerSwitch(['off:p', 'off'])", world);
  assert.deepEqual(logged, [['warn', 'Steckdose', 'K1: Die Steckdose ist ausgeschaltet (Telegram)']]);
  printers.push({ id: 2 });
  const old = await vm.runInContext("botPowerSwitch(['off', 'off'])", world);
  assert.match(old.html, /nennt keinen Drucker/, 'several printers and a button without one: nothing is switched');
  assert.equal(logged.length, 1);
});

test('the data export leaves credentials in addresses out', () => {
  const camera = { camera_url: 'rtsp://user:geheim@cam.local:554/live?key=1' }, hook = { url: 'https://chat.example/hooks/geheim' };
  addressWithoutSecrets('printers', camera);
  addressWithoutSecrets('webhooks', hook);
  assert.deepEqual([camera.camera_url, hook.url], ['rtsp://cam.local:554/live', 'https://chat.example']);
});

test('deleting a guest forgets the notes about their files, and no note carries a file name', () => {
  const dataDir = tempDir('n27b-notes-'), share = path.join(dataDir, 'share'), db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  for (const dir of [share, path.join(dataDir, 'quarantine', '5')]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'quarantine', '5', 'anna-vase.stl'), 'solid anna');
  fs.writeFileSync(path.join(share, 'anna-vase.stl'), 'solid anna');
  fs.writeFileSync(path.join(share, 'other.stl'), 'solid other');
  for (const file of ['anna-vase.stl', 'other.stl']) shareCopyNote(db, share, { file, present: false });
  /** The notes as they stand in the database. */
  const stored = () => String(db.prepare("SELECT value FROM settings WHERE key = 'share_copies'").get()?.['value']);
  assert.doesNotMatch(stored(), /vase|other/);
  const remove = shareCopiesPlan(db, { dataDir, printfilesDir: share }, { wishes: [5], models: [], entries: [], prints: [] });
  fs.rmSync(path.join(share, 'anna-vase.stl')); // the owner has removed the copy before the guest is deleted
  remove();
  assert.equal(JSON.parse(stored()).copies.length, 1);
  db.close();
});

test('the plaintext database download asks first', () => {
  /** The browser's question, answered with no. */
  const asked = [], ctx = vm.createContext({ confirm: (text) => { asked.push(text); return false; }, stopped: 0 });
  vm.runInContext(cut(source('settings-groups.js'), 'function grpAskPlainDownload'), ctx);
  vm.runInContext('grpAskPlainDownload({ preventDefault: () => { stopped += 1; } })', ctx);
  assert.match(asked.join(), /NICHT verschlüsselt/);
  assert.equal(ctx['stopped'], 1);
  // source guard: the question is wired to the download link; the settings page as a whole cannot be drawn here
  assert.match(source('settings-events.js'), /\$\('a\[href="\/api\/backup"\]'\)\.addEventListener\('click', grpAskPlainDownload\)/);
});

test('a video that fails after its guest was deleted leaves no images behind', () => {
  const root = tempDir('n27b-failed-'), db = new DatabaseSync(':memory:'), dir = path.join(root, 'tmp-1-1');
  fs.mkdirSync(dir);
  db.exec('CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, name TEXT)');
  db.prepare('INSERT INTO printer_jobs VALUES (7, ?)').run(NEUTRAL_PRINT);
  assert.equal(keptUnlessGone(db, { id: 7, name: 'x' }, { dir, n: 30 }, path.join(root, 'job-7.mp4'), 'kein Video'), null);
  assert.deepEqual(fs.readdirSync(root), []);
  // source guard: finish() takes this path when the video fails; it needs a running recorder
  assert.match(fs.readFileSync(new URL('../../layerholm/lib/camera/timelapse.js', import.meta.url), 'utf8'), /catch \(e\) \{ failure = keptUnlessGone\(/);
  db.close();
});

test('a file fetched back from the archive is noted as a copy of the app', () => {
  const data = tempDir('n27b-archive-'), archive = path.join(data, 'archive'), share = path.join(data, 'share'), db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  fs.mkdirSync(archive);
  fs.writeFileSync(path.join(archive, 'f.3mf'), 'G1');
  const core = /** @type {any} */ ({ db, HttpError: Error, PRINTFILES_DIR: share, ARCHIVE_DIR: archive, safeName: String });
  createPrintList(core);
  core.archiveRestore('f.3mf');
  assert.equal(shareNotes(db).copies.length, 1);
  db.close();
});

test('the gateway check hears about a rolled back gateway', () => {
  // source guard: server.js hands the news of the pickup on; its wiring cannot be run here
  assert.match(fs.readFileSync(path.join(APP, 'server.js'), 'utf8'), /gatewayCheck\.due\(info\);/);
});
