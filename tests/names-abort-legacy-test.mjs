// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// bt12-8: If the copy fails before the names switch ("backups" is a file, or the copy cannot be written, as with a full disk), the app does
// not start and leaves the database untouched (old names, user_version 0). Control check: if the copy is
// possible, it starts, migrates and creates exactly one copy with a marker file. Run: node tests/names-abort-legacy-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, tempDir, TESTS } from './helpers.mjs';

const FIX = path.join(TESTS, 'fixtures', 'old-state', 'names-old.db');
/**
 * Fingerprint of the database: version and whether the old table is still there.
 * @param {string} file database file
 * @returns {{ version: number, old: boolean }}
 */
function look(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return { version: db.prepare('PRAGMA user_version').get().user_version, old: !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'pforte_gaeste'").get() };
  } finally { db.close(); }
}

const good = tempDir('lh-abort-ok-');
fs.copyFileSync(FIX, path.join(good, 'layerholm.db'));
const g = await startServer({ data: good, keepData: true });
let copy = '';
try {
  const copies = fs.readdirSync(path.join(good, 'backups')).filter((f) => /^before-.*\.db$/.test(f));
  copy = copies[0];
  ok(g.isReady && copies.length === 1, `Gegenprobe: mit Platz startet sie und legt genau eine Kopie an (${copies.join(', ')})`);
  ok(fs.existsSync(path.join(good, 'backups', `${copies[0]}.names`)), 'Merkdatei für den Rückweg liegt daneben');
} finally { await g.stop(); fs.rmSync(good, { recursive: true, force: true }); }

/**
 * A start that cannot make the copy: it ends with code 1 and leaves database and folders as they were.
 * @param {string} what for the output
 * @param {(data: string) => void} block puts the obstacle into the data folder
 * @param {RegExp} message what the log has to say
 */
async function aborted(what, block, message) {
  const data = tempDir('lh-abort-');
  fs.copyFileSync(FIX, path.join(data, 'layerholm.db'));
  block(data);
  fs.mkdirSync(path.join(data, 'druckdateien'));
  fs.writeFileSync(path.join(data, 'druckdateien', 'x.txt'), 'x');
  fs.mkdirSync(path.join(data, 'warteschlange'));
  const s = await startServer({ data, keepData: true });
  if (s.srv.exitCode === null) await new Promise((r) => s.srv.once('exit', r));
  ok(!s.isReady && s.srv.exitCode === 1, `${what}: App startet nicht (Rückgabewert ${s.srv.exitCode})`);
  ok(message.test(s.log()), `${what}: klare Meldung im Protokoll`);
  const after = look(path.join(data, 'layerholm.db'));
  ok(after.version === 0 && after.old, `${what}: Datenbank unberührt: alte Namen, user_version 0`);
  // f12d3-1: the folders renamed at startup go back, otherwise the previous version would not find its print files
  ok(fs.existsSync(path.join(data, 'druckdateien', 'x.txt')) && !fs.existsSync(path.join(data, 'printfiles')),
    `${what}: Ordner druckdateien liegt wieder unter dem alten Namen`);
  ok(fs.existsSync(path.join(data, 'warteschlange')) && !fs.existsSync(path.join(data, 'queue')), `${what}: Ordner warteschlange ebenso`);
  fs.rmSync(data, { recursive: true, force: true });
}
await aborted('Datei statt Ordner backups', (data) => fs.writeFileSync(path.join(data, 'backups'), 'Datei statt Ordner'), /der Ordner „[^“]+“ lässt sich nicht anlegen/);
// something lies where the copy is written: the copy itself fails, as with a full disk
await aborted('Kopie misslingt', (data) => fs.mkdirSync(path.join(data, 'backups', `${copy}.tmp`), { recursive: true }),
  /Stand vor dem Umstieg auf die englischen Namen konnte nicht gesichert werden/);
