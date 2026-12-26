// Unit tests R25: fixed identifiers (lib/core/format-ids.js) stay byte-identical, and packages from the state BEFORE the removal of the switch
// (tests/fixtures/old-state/, built by tests/legacy/state-old-create.mjs with the unchanged state) can be opened with the current state.
// Control check: if you change one byte of an identifier, decryption fails. Also: the earlier name appears nowhere in the repository.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { FILE_MAGIC, KEY_AAD, BLOCK_AAD, HKDF_INFO, HUEFORGE_PREFIX } from '../../layerholm/lib/core/format-ids.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import { decrypt, isEncrypted, keyOut, passwordCheck } from '../../layerholm/lib/auth/encryption.js';
import { execFileSync } from 'node:child_process';
import { hueforgeExport } from '../../layerholm/lib/profiles/hueforge.js';
import { OLD_ENC, OLD_GATEWAY_FILE } from '../legacy/german-data.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const LIB = path.join(ROOT, 'layerholm', 'lib');
const FIX = path.join(ROOT, 'tests', 'fixtures', 'old-state');
const expected = JSON.parse(fs.readFileSync(path.join(FIX, 'expected.json'), 'utf8'));
const tmp = tempDir('fk-');

/** Hex of the fixed bytes in the order FILE_MAGIC, KEY_AAD, BLOCK_AAD, HKDF_INFO, HUEFORGE_PREFIX. */
const FIXED = {
  FILE_MAGIC: '4453545542452d454e43310a',
  KEY_AAD: '647275636b73747562652d7363686c75657373656c2d7631',
  BLOCK_AAD: '647275636b73747562652d626c6f636b2d7631',
  HKDF_INFO: '647275636b73747562652d70616b65742d7631',
  HUEFORGE_PREFIX: '647275636b73747562653a',
};

/**
 * Contents of a simple tar archive (name → bytes).
 * @param {Buffer} buf
 * @returns {Map<string, Buffer>}
 */
function tarRead(buf) {
  const m = new Map();
  for (let pos = 0; pos + 512 <= buf.length && buf[pos] !== 0;) {
    const name = buf.toString('utf8', pos, pos + 100).replace(/\0.*$/s, '');
    const size = parseInt(buf.toString('ascii', pos + 124, pos + 135).trim(), 8);
    m.set(name, buf.subarray(pos + 512, pos + 512 + size));
    pos += 512 + Math.ceil(size / 512) * 512;
  }
  return m;
}

/**
 * Decrypt a file from tests/fixtures/old-state.
 * @param {string} name file name
 * @param {string} [pw] password or code
 * @param {{ decrypt: typeof decrypt }} [module] Module for decrypting
 * @returns {Promise<Buffer>}
 */
async function openArchive(name, pw = expected.password, module = { decrypt }) {
  const target = path.join(tmp, `${name}.${Math.random().toString(36).slice(2)}.klar`);
  await module.decrypt(path.join(FIX, name), target, pw);
  return fs.readFileSync(target);
}

/**
 * Customer names from the bytes of an SQLite database.
 * @param {Buffer} bytes
 * @returns {{ customers: string, setting: string }} Customer names and the key entry of the backup
 */
function databaseRead(bytes) {
  const file = path.join(tmp, `db-${Math.random().toString(36).slice(2)}.db`);
  fs.writeFileSync(file, bytes);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const customers = db.prepare('SELECT name FROM customers ORDER BY name').all().map((k) => k.name).join('|');
    const s = db.prepare(`SELECT value FROM settings WHERE key = '${OLD_ENC.setting}'`).get();
    return { customers: customers, setting: s ? s.value : '' };
  } finally { db.close(); }
}

test('feste Kennungen: Bytes unverändert (Format-Kennung, nie ändern)', () => {
  assert.equal(FILE_MAGIC.toString('hex'), FIXED.FILE_MAGIC);
  assert.equal(KEY_AAD.toString('hex'), FIXED.KEY_AAD);
  assert.equal(BLOCK_AAD.toString('hex'), FIXED.BLOCK_AAD);
  assert.equal(HKDF_INFO.toString('hex'), FIXED.HKDF_INFO);
  assert.equal(HUEFORGE_PREFIX.toString('hex'), FIXED.HUEFORGE_PREFIX);
});

test('HueForge-Kennungen der Filamente bleiben dieselben wie im Stand davor', () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec('CREATE TABLE spools (manufacturer TEXT, material TEXT, color TEXT, color_hex TEXT, status TEXT);');
  db.exec('CREATE TABLE sorts (manufacturer TEXT, material TEXT, color TEXT, td REAL);');
  db.exec("INSERT INTO spools VALUES ('Prusament','PLA','Galaxy Black','#1A1A1A','new'),('eSun','PETG','Rot','#CC0000','stock')");
  db.exec("INSERT INTO sorts VALUES ('Prusament','PLA','Galaxy Black',2.5),('eSun','PETG','Rot',3.1)");
  const list = hueforgeExport(db).file.Filaments.map((f) => [f.Brand, f.Name, f.uuid]);
  assert.deepEqual(list, [['Prusament', 'Galaxy Black', 'c5a7807a-4276-5d2a-91da-8463860cda9f'], ['eSun', 'Rot', 'bad16a92-1705-5524-bb88-3d276cef8de4']]);
});

test('App-Sicherung (Nachtpaket) aus dem Stand davor: mit Passwort und mit Code zu öffnen, Datenbank samt Schlüsseleintrag lesbar', async () => {
  assert.ok(isEncrypted(path.join(FIX, expected.night)));
  for (const pw of [expected.password, expected.code]) {
    const tar = tarRead(await openArchive(expected.night, pw));
    const db = databaseRead(/** @type {Buffer} */ (tar.get('layerholm.db')));
    assert.equal(db.customers, expected.customer);
    // the key in the settings was wrapped by the old state with KEY_AAD: it must open with the password
    await passwordCheck(keyOut(JSON.parse(db.setting)[OLD_ENC.key]), expected.password);
  }
});

test('Medienpaket aus dem Stand davor: Foto und Beleg zurück', async () => {
  const tar = tarRead(await openArchive('layerholm-media-2026-12-14.tar'));
  assert.equal(String(tar.get('fotos/f1.jpg')), expected.photo);
  assert.equal(String(tar.get('kaufbelege/k1.pdf')), expected.receipt);
});

test('Umzugspaket aus dem Stand davor: Datenbank und Pforte-Schlüssel zurück', async () => {
  const tar = tarRead(await openArchive('layerholm-move-old.tar'));
  assert.equal(databaseRead(/** @type {Buffer} */ (tar.get('layerholm.db'))).customers, expected.customer);
  assert.equal(String(tar.get(OLD_GATEWAY_FILE.key)), expected.gatewayKey);
  assert.equal(String(tar.get(OLD_GATEWAY_FILE.capsules)), expected.gatewayCapsules);
});

test('Kopie der Home-Assistant-Sicherung aus dem Stand davor: zu öffnen', async () => {
  assert.equal(databaseRead(await openArchive('ha-backup.db')).customers, expected.customer);
});

/**
 * Copy of encryption.js with a changed identifier (one byte of the identifier: last hex pair shifted by one).
 * @param {string} which name of the identifier in format-ids.js
 * @returns {Promise<{ decrypt: typeof decrypt }>}
 */
async function moduleWithChangedByte(which) {
  const folder = fs.mkdtempSync(path.join(tmp, 'copy-'));
  fs.mkdirSync(path.join(folder, 'auth')); fs.mkdirSync(path.join(folder, 'core'));
  fs.copyFileSync(path.join(LIB, 'auth', 'encryption.js'), path.join(folder, 'auth', 'encryption.js'));
  let source = fs.readFileSync(path.join(LIB, 'core', 'format-ids.js'), 'utf8');
  if (which) {
    const hex = FIXED[which];
    const wrong = hex.slice(0, -2) + (hex.endsWith('1') ? '32' : '31');
    // source guard: precondition of the counter-check: the constant must be in the module to be changed in a copy, which then is run
    assert.ok(source.includes(hex), `${which} steht als Hex im Modul`);
    source = source.replace(hex, wrong);
  }
  fs.writeFileSync(path.join(folder, 'core', 'format-ids.js'), source);
  return import(pathToFileURL(path.join(folder, 'auth', 'encryption.js')).href);
}

test('Gegenprobe: unveränderte Kopie des Moduls öffnet das alte Paket, mit einem geänderten Byte je Kennung scheitert es', async () => {
  const same = await moduleWithChangedByte('');
  assert.ok((await openArchive('layerholm-media-2026-12-14.tar', expected.password, same)).length > 0, 'Kopie ohne Änderung geht');
  for (const which of ['FILE_MAGIC', 'KEY_AAD', 'BLOCK_AAD', 'HKDF_INFO']) {
    const changed = await moduleWithChangedByte(which);
    await assert.rejects(openArchive('layerholm-media-2026-12-14.tar', expected.password, changed), `${which}: ein Byte anders, Entschlüsseln scheitert`);
  }
});

/**
 * Files that git tracks (leftover, unversioned files do not count).
 * @returns {string[] | null} null if the folder is not a clone (copy without .git, no git): then there is nothing to check
 */
function repoFiles() {
  try {
    /** Call git in the project folder. @param {...string} a arguments @returns {string} output */
    const run = (...a) => execFileSync('git', ['-c', 'safe.directory=*', ...a], { timeout: 300000, cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8');
    if (path.resolve(run('rev-parse', '--show-toplevel').trim()) !== ROOT) return null; // the copy sits in a foreign clone
    return run('ls-files', '-z').split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

// source guard: forbidden pattern: the former name of the app is written nowhere in the repository
test('der frühere Name der App steht nirgends im Repository (ohne Unterschied zwischen Groß- und Kleinschreibung)', (t) => {
  const files = repoFiles();
  if (!files) return t.skip('kein Git-Klon (Kopie ohne .git): die Dateiliste fehlt');
  const name = ['dru', 'ckstube'].join('');
  const hit = files.filter((d) => !d.includes('/fixtures/') && (d.toLowerCase().includes(name)
    || fs.readFileSync(path.join(ROOT, d)).toString('latin1').toLowerCase().includes(name)));
  assert.deepEqual(hit, []);
});
