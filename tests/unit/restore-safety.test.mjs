// A restore checks everything before it writes, and what it replaces can always be had back (lib/core/package-info.js, lib/core/restore-files.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createPackageImport, writePackage, packageOutput, MEDIA_KIND } from '../../layerholm/lib/core/package-info.js';
import { replacedLeft } from '../../layerholm/lib/core/restore-files.js';
import { cleanBackupLeftovers } from '../../layerholm/lib/backup/backup.js';
import { keyCreate, isEncrypted } from '../../layerholm/lib/auth/encryption.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Error with a status like the HttpError of the app. */
class Refusal extends Error {
  /** @param {number} status @param {string} text */
  constructor(status, text) { super(text); this.status = status; }
}
const root = tempDir('lh-restore-safety-');
const PASSWORD = 'Ein sicheres Passwort 1';
const TABLES = 'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE users (id INTEGER); CREATE TABLE spools (id INTEGER, note TEXT); '
  + 'PRAGMA user_version = 23';

/** A database file of the app. @param {string} file @returns {string} */
function database(file) {
  const db = new DatabaseSync(file);
  db.exec(`${TABLES}; WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500) INSERT INTO spools SELECT i, hex(randomblob(40)) FROM n`);
  db.close();
  return file;
}
/** Overwrite the first page of the table spools: the file still opens and lists its tables. @param {string} file */
function damage(file) {
  const db = new DatabaseSync(file);
  const size = Number(db.prepare('PRAGMA page_size').get()?.page_size);
  const page = Number(db.prepare("SELECT rootpage FROM sqlite_master WHERE name = 'spools'").get()?.rootpage);
  db.close();
  const fd = fs.openSync(file, 'r+');
  fs.writeSync(fd, Buffer.alloc(size, 0x5a), 0, size, (page - 1) * size);
  fs.closeSync(fd);
}
/** Write a package. @param {string} file @param {{ db?: string|null, files: Record<string, string>, kind?: string, key?: any }} content */
async function pack(file, { db = null, files, kind = 'migration', key = null }) {
  const list = Object.entries(files).map(([name, text], i) => {
    const source = `${file}.${i}`;
    fs.writeFileSync(source, text);
    return /** @type {[string, string, number]} */ ([name, source, text.length]);
  });
  const out = fs.createWriteStream(file);
  const closed = new Promise((resolve) => out.once('close', resolve));
  await packageOutput(out, key, (sink) => writePackage(sink, { dbFile: db, files: list, info: { kind } }));
  out.end();
  await closed;
  return file;
}
/** An installation with one library file and one photo. @param {string} name @param {() => any} [restore] the database restore */
function installation(name, restore = () => ({ tables: 1 })) {
  const data = path.join(root, name);
  for (const [file, text] of [['library/a.stl', 'previous model'], ['photos/p.jpg', 'previous photo']]) {
    fs.mkdirSync(path.dirname(path.join(data, file)), { recursive: true });
    fs.writeFileSync(path.join(data, file), text);
  }
  const db = new DatabaseSync(':memory:');
  db.exec(TABLES);
  const importer = createPackageImport({ db, DATA_DIR: data, HttpError: Refusal, trash: { restoreBackup: restore }, today: () => '2026-12-31' });
  /** Content of a file of the installation, null if missing. @param {string} f */
  const read = (f) => (fs.existsSync(path.join(data, f)) ? fs.readFileSync(path.join(data, f), 'utf8') : null);
  return { data, importer, read, backups: path.join(data, 'backups') };
}
const FILES = { 'library/a.stl': 'from the package', 'library/new.stl': 'only in the package' };

test('a damaged database in the package is refused before anything is written', async () => {
  const db = database(path.join(root, 'damaged.db'));
  damage(db);
  const file = await pack(path.join(root, 'damaged.tar'), { db, files: FILES });
  const z = installation('damaged');
  for (const source of [file, db]) {
    await assert.rejects(z.importer.importFile(source), (/** @type {any} */ e) => e.status === 400 && /beschädigt.*nichts geändert/.test(e.message));
  }
  assert.equal(z.read('library/a.stl'), 'previous model');
  assert.equal(z.read('library/new.stl'), null);
  assert.deepEqual(fs.readdirSync(z.backups), [], 'no state before and no leftovers');
});

test('the database restore fails after the files: they are as before again', async () => {
  const z = installation('fails', () => { throw new Error('constraint failed'); });
  const file = await pack(path.join(root, 'fails.tar'), { db: database(path.join(root, 'fails.db')), files: FILES });
  await assert.rejects(z.importer.importFile(file), (/** @type {any} */ e) => e.status === 400 && /constraint failed\. Deine Daten und Dateien sind wie vorher/.test(e.message));
  assert.equal(z.read('library/a.stl'), 'previous model');
  assert.equal(z.read('library/new.stl'), null);
  assert.deepEqual(replacedLeft(z.backups), []);
});

test('a full disk during the restore answers 507 and puts the files back', async () => {
  const z = installation('full', () => { throw Object.assign(new Error('x'), { code: 'ENOSPC' }); });
  const file = await pack(path.join(root, 'full.tar'), { db: database(path.join(root, 'full.db')), files: FILES });
  await assert.rejects(z.importer.importFile(file), (/** @type {any} */ e) => e.status === 507 && /Speicher ist voll/.test(e.message));
  assert.equal(z.read('library/a.stl'), 'previous model');
});

test('a successful restore leaves no copies of the replaced files', async () => {
  const z = installation('fine');
  await z.importer.importFile(await pack(path.join(root, 'fine.tar'), { db: database(path.join(root, 'fine.db')), files: FILES }));
  assert.equal(z.read('library/a.stl'), 'from the package');
  assert.equal(fs.readdirSync(z.backups).filter((n) => !n.startsWith('before-')).length, 0);
});

test('a package cut off exactly behind an entry is refused and changes nothing', async () => {
  const z = installation('cut');
  const full = await pack(path.join(root, 'cut.tar'), { db: database(path.join(root, 'cut.db')), files: FILES });
  const media = await pack(path.join(root, 'cut-media.tar'), { files: { 'photos/p.jpg': 'photo of the package' }, kind: MEDIA_KIND });
  for (const file of [full, media]) {
    fs.truncateSync(file, fs.statSync(file).size - 1024); // the two end blocks
    await assert.rejects(z.importer.importFile(file), (/** @type {any} */ e) => e.status === 400 && /Das Ende fehlt/.test(e.message));
  }
  assert.equal(z.read('library/a.stl'), 'previous model');
  assert.equal(z.read('photos/p.jpg'), 'previous photo');
});

test('encrypted media package with photos: restored; wrong password changes nothing', async () => {
  const key = await keyCreate(PASSWORD);
  const file = await pack(path.join(root, 'media.tar'), { files: { 'photos/p.jpg': 'photo of the package', 'clips/c.mp4': 'clip' }, kind: MEDIA_KIND, key });
  assert.ok(isEncrypted(file));
  const z = installation('media');
  await assert.rejects(z.importer.importFile(file, { password: 'falsch falsch falsch' }), (/** @type {any} */ e) => e.status === 400);
  assert.equal(z.read('photos/p.jpg'), 'previous photo');
  const r = await z.importer.importFile(file, { password: PASSWORD });
  assert.ok(r.media && r.files === 2);
  assert.equal(z.read('photos/p.jpg'), 'photo of the package');
  assert.equal(z.read('clips/c.mp4'), 'clip');
});

test('stopped hard after the files: the previous ones stay, also over the next start', async () => {
  const z = installation('stopped');
  const file = await pack(path.join(root, 'stopped.tar'), { db: database(path.join(root, 'stopped.db')), files: FILES });
  const child = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'restore-stop-fixture.mjs');
  const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', child, z.data, file], { encoding: 'utf8', timeout: 60000 });
  assert.equal(run.status, 7, run.stderr);
  cleanBackupLeftovers(z.backups, Date.now(), 0); // the next start
  const [folder] = replacedLeft(z.backups);
  assert.equal(fs.readFileSync(path.join(z.backups, folder, 'library', 'a.stl'), 'utf8'), 'previous model');
  assert.equal(z.read('library/a.stl'), 'from the package');
});
