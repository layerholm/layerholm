// german-all: allow legacy names (this test drives the real earlier versions: their German routes, feature keys and file names)
// Update from the REAL earlier versions 4b16453 (German names) and 75b05453 with files: photo of a wish, guest model file, library model, print
// file, queued file and a purchase receipt, all stored through the routes of that version, plus photo and preview of a print (those come from a
// printer, so they are put where that version writes them). Then: this version shows every file byte for byte, the way
// back as install.sh runs it leaves the earlier version with all of them, and the second update shows them again.
// Run: node tests/update-files-legacy-real-old-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { previousSetup, runRollback } from './legacy/old-commit.mjs';

const ACCOUNT = { name: 'anna', password: crypto.randomBytes(9).toString('hex') };
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const PDF = Buffer.from('%PDF-1.4\n% invented receipt\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const STL = Buffer.from('solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 9 0 0\nvertex 0 9 0\nendloop\nendfacet\nendsolid t\n');
const GCODE = Buffer.from('; estimated printing time = 1h 2m\n; filament used [g] = 12.5\n; filament_type = PLA\nG28\nG1 X1 Y1\n');
/** A tiny PNG (preview of a print). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpOuQAAAABJRU5ErkJggg==', 'base64');
const RAW = 'application/octet-stream';
/** "Open anyway" for a file without a virus scanner, under its old and its current name. */
const ANYWAY = 'anyway=1&trotzdem=1';
/** How the two earlier versions call the same things. */
const VERSIONS = {
  '4b16453': {
    features: { wuensche: true, bibliothek: true, kaufbelege: true, warteschlange: true },
    photo: 'foto', foto: 'foto', folder: 'fotos', preview: 'vorschau', receipts: 'kaufbeleg', part: 'datei' },
  '75b05453': {
    features: { wishes: true, library: true, receipts: true, queue: true },
    photo: 'photo', foto: 'photo', folder: 'photos', preview: 'preview', receipts: 'purchase-receipts', part: 'file' },
};
const NOW = { photo: 'photo', receipts: 'purchase-receipts', part: 'file' };

/** Every server this script started: all are stopped at the end, also after an abort. @type {any[]} */
const started = [];
/** Start an app on a data folder and sign in. @param {string} data @param {string} [app] program folder @returns {Promise<{ s: any, call: any }>} */
async function start(data, app) {
  const s = await startServer({ dir: app, data, keepData: true });
  started.push(s);
  if (!s.isReady) throw new Error(`Start: ${s.log().slice(-600)}`);
  const call = client(s.H), state = (await call('GET', 'auth/state')).body;
  await call('POST', state.setup ? 'auth/setup' : 'auth/login', ACCOUNT);
  return { s, call };
}

/**
 * Store one of each kind through the routes of the earlier version.
 * @param {any} call
 * @param {(typeof VERSIONS)['4b16453']} v
 * @returns {Promise<Record<string, number>>} ids
 */
async function fill(call, v) {
  await setFeatures(call, v.features);
  /** A call that has to work. @param {...any} a @returns {Promise<any>} */
  const must = async (...a) => {
    const r = await call(...a);
    ok(r.status < 300, `gespeichert: ${a[0]} ${a[1]} (${r.status} ${r.status < 300 ? '' : r.text.slice(0, 160)})`);
    return r.body;
  };
  const wish = (await must('POST', 'wishes', { title: 'Vase für Ömer', [v.foto]: `data:image/jpeg;base64,${JPEG.toString('base64')}` })).id;
  await must('POST', `wishes/${wish}/file?name=Vase%20gro%C3%9F.stl`, STL, 'a', RAW);
  const model = (await must('POST', 'library/upload?name=Halter%20%C3%BC.stl', STL, 'a', RAW)).id;
  await must('POST', 'printfiles/upload?name=Teil.gcode', GCODE, 'a', RAW);
  await must('POST', 'planned/upload?name=Platte.gcode', GCODE, 'a', RAW);
  const printer = (await call('GET', 'printers')).body[0].id;
  await must('PUT', `${v.receipts}/printer/${printer}/${v.part}?name=Beleg.pdf`, PDF, 'a', 'application/pdf');
  // the file check runs after the upload
  await waitUntil(async () => (await call('GET', `wishes/${wish}/file?${ANYWAY}`)).status === 200, 20000);
  const print = (await must('POST', 'prints', { name: 'Teil', items: [] })).id;
  return { wish, model, printer, print };
}

/**
 * Photo and preview of the print, written where the earlier version writes what a printer delivers (the app is stopped).
 * @param {string} data
 * @param {(typeof VERSIONS)['4b16453']} v
 * @param {number} id print
 * @returns {void}
 */
function printImages(data, v, id) {
  const folder = path.join(data, v.folder), photo = `print-${id}-1.jpg`, thumb = `${v.preview}-${id}.png`;
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, photo), JPEG);
  fs.writeFileSync(path.join(folder, thumb), PNG);
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try { db.prepare('UPDATE prints SET photo = ?, thumb = ? WHERE id = ?').run(photo, thumb, id); } finally { db.close(); }
}

/**
 * Download every file through the routes of the running version.
 * @param {any} call
 * @param {{ photo: string, receipts: string, part: string }} v
 * @param {Record<string, number>} ids
 * @returns {Promise<Record<string, string>>} status and hash per file
 */
async function shown(call, v, ids) {
  const paths = { photo: `wishes/${ids.wish}/${v.photo}`, guestModel: `wishes/${ids.wish}/file?${ANYWAY}`, model: `library/${ids.model}/file`,
    receipt: `${v.receipts}/printer/${ids.printer}/${v.part}`,
    printPhoto: `prints/${ids.print}/photo`, preview: `prints/${ids.print}/thumb` };
  /** @type {Record<string, string>} */
  const out = {};
  for (const [key, p] of Object.entries(paths)) {
    const r = await call('GET', p);
    out[key] = `${r.status} ${crypto.createHash('sha256').update(r.buf).digest('hex').slice(0, 16)}`;
  }
  return out;
}

/**
 * Contents of all user files of the data folder (without database, backups and caches), independent of folder names.
 * @param {string} data
 * @returns {string[]} sorted hashes of the files that carry one of the stored contents
 */
function contents(data) {
  const known = new Map([['photo', JPEG], ['pdf', PDF], ['stl', STL], ['gcode', GCODE], ['png', PNG]]);
  return fs.readdirSync(data, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !/backups/.test(e.parentPath))
    .flatMap((e) => {
      const buf = fs.readFileSync(path.join(e.parentPath, e.name));
      return [...known].filter(([, b]) => b.equals(buf)).map(([kind]) => `${kind}:${e.name}`);
    }).sort();
}

/**
 * Start the new version, compare every file with what the earlier version showed, stop.
 * @param {string} label
 * @param {string} data
 * @param {{ ids: Record<string, number>, before: Record<string, string>, files: string[] }} old
 * @returns {Promise<void>}
 */
async function newVersion(label, data, old) {
  const n = await start(data);
  const now = await shown(n.call, NOW, old.ids), wishes = (await n.call('GET', 'wishes')).body;
  await n.s.stop();
  ok(JSON.stringify(now) === JSON.stringify(old.before), `${label}: die neue Fassung zeigt jede Datei unverändert (${JSON.stringify(now)})`);
  ok(JSON.stringify(wishes).includes('Vase für Ömer'), `${label}: der Wunsch ist da`);
  ok(contents(data).length >= old.files.length, `${label}: keine Datei fehlt (${contents(data).join()})`);
}

/**
 * The whole way for one earlier version.
 * @param {keyof typeof VERSIONS} commit
 * @returns {Promise<void>}
 */
async function way(commit) {
  const v = VERSIONS[commit], { oldApp, rollbackTool, data } = previousSetup(commit, `lh-upd-${commit}-`);
  let { s, call } = await start(data, oldApp);
  const ids = await fill(call, v);
  await s.stop();
  printImages(data, v, ids.print);
  ({ s, call } = await start(data, oldApp));
  const before = await shown(call, v, ids), filesBefore = contents(data);
  await s.stop();
  ok(filesBefore.length >= 8 && Object.values(before).every((x) => x.startsWith('200 ')), `${commit}: die alte Fassung zeigt alle Dateien (${JSON.stringify(before)})`);
  /** The new version on this data folder. @param {string} label @returns {Promise<void>} */
  const fresh = (label) => newVersion(`${commit} ${label}`, data, { ids, before, files: filesBefore });
  await fresh('Update');
  const check = runRollback(rollbackTool, data, oldApp, ['--check']);
  const back = runRollback(rollbackTool, data, oldApp, check.code === 3 ? ['--values-back'] : ['--yes']);
  ok(back.code === 0, `${commit} Rückweg (${check.code}): ${back.text.trim().split('\n').pop()?.slice(0, 160)}`);
  ({ s, call } = await start(data, oldApp));
  const again = await shown(call, v, ids);
  await s.stop();
  ok(JSON.stringify(again) === JSON.stringify(before), `${commit} Rückweg: die alte Fassung zeigt jede Datei wieder (${JSON.stringify(again)})`);
  ok(contents(data).join() === filesBefore.join(), `${commit} Rückweg: die Dateien heißen und liegen wie vorher (${contents(data).join()} | vorher ${filesBefore.join()})`);
  await fresh('zweites Update');
}

try {
  for (const commit of /** @type {(keyof typeof VERSIONS)[]} */ (Object.keys(VERSIONS))) await way(commit);
} catch (err) {
  ok(false, `Abbruch: ${err.stack || err.message}`);
} finally {
  for (const s of started) await s.stop(); // stopping a stopped server does nothing
}
