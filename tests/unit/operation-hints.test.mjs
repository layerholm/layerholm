// Unit test R29 and R31: permissions check (rightsProblems) and age of a list (listOld) in lib/core/operating-hints.js.
// The permissions come from a stub for stat so that the test also runs on Windows. Control check: permissions exactly at the limit and fresh lists
// report nothing; a check that always or never reports fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { rightsEntries, rightsProblems, rightsInvolve, DATABASE_MODE, listOld, ENV_FILE_STANDARD, LIST_OLD_DAYS } from '../../layerholm/lib/core/operating-hints.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** @param {Record<string, number>} modes permissions per file name @returns {(p: string) => { mode: number }} */
const stub = (modes) => (p) => {
  const m = modes[path.basename(p)];
  if (m === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
  return { mode: 0o100000 | m };
};
const ENTRIES = rightsEntries('/var/lib/layerholm', { LAYERHOLM_ENV_FILE: '/etc/default/layerholm' });

test('Soll-Rechte: Einstellungsdatei 0640, Schlüssel 0600, Datenbank 0640', () => {
  const to = Object.fromEntries(ENTRIES.map((e) => [path.basename(e.file), e.max]));
  assert.deepEqual(to, { layerholm: 0o640, 'gateway-key.json': 0o600, 'gateway-capsule.key': 0o600, 'layerholm.db': 0o640 });
  assert.equal(rightsEntries('/x', {})[0].file, ENV_FILE_STANDARD);
});

test('zu offene Rechte werden gemeldet, mit Ist und Soll', () => {
  const p = rightsProblems(ENTRIES, 'linux', stub({ layerholm: 0o644, 'gateway-key.json': 0o640, 'gateway-capsule.key': 0o600, 'layerholm.db': 0o600 }));
  assert.deepEqual(p.map((x) => [path.basename(x.file), x.actual, x.max]), [['layerholm', '0644', '0640'], ['gateway-key.json', '0640', '0600']]);
});

test('Gegenprobe: Rechte genau am Limit oder enger, fehlende Dateien und Windows melden nichts', () => {
  const eng = { layerholm: 0o640, 'gateway-key.json': 0o600, 'gateway-capsule.key': 0o400, 'layerholm.db': 0o600 };
  assert.deepEqual(rightsProblems(ENTRIES, 'linux', stub(eng)), []);
  assert.deepEqual(rightsProblems(ENTRIES, 'linux', stub({})), [], 'keine Datei da');
  assert.deepEqual(rightsProblems(ENTRIES, 'win32', stub({ layerholm: 0o777 })), [], 'Windows hat keine Unix-Rechte');
});

test('schon ein einziges zusätzliches Bit zählt: Gruppe schreibt, andere lesen, Ausführen', () => {
  for (const mode of [0o660, 0o604, 0o700 | 0o001, 0o750 & ~0o040 | 0o020]) {
    const p = rightsProblems([{ name: 'x', file: '/a/file', max: 0o640 }], 'linux', stub({ file: mode }));
    assert.equal(p.length, mode & ~0o640 & 0o777 ? 1 : 0, mode.toString(8));
  }
});

test('Liste älter als 30 Tage: Alter in Tagen, sonst null (auch ohne Datei)', () => {
  const d = tempDir('lh-list-');
  const f = path.join(d, 'hms-texts.json');
  assert.equal(listOld(f), null, 'missing');
  fs.writeFileSync(f, '{}');
  const now = fs.statSync(f).mtimeMs; // ages are counted from the file, not from the clock of this process
  assert.equal(listOld(f, now), null, 'fresh');
  assert.equal(listOld(f, now + LIST_OLD_DAYS * 86400000 - 3600000), null, 'knapp unter der Grenze');
  assert.equal(listOld(f, now + (LIST_OLD_DAYS + 1) * 86400000 + 3600000), LIST_OLD_DAYS + 1, 'knapp darüber');
  assert.equal(LIST_OLD_DAYS, 30);
});

test('rightsInvolve: legt umask-022-Dateien (0644) auf höchstens 0640, entfernt nur Bits und lässt Enges in Ruhe', () => {
  const modes = { 'layerholm.db': 0o644, 'layerholm.db-wal': 0o666, 'layerholm.db-shm': 0o600 };
  const set = {};
  const stat = stub(modes);
  /** Remember permissions instead of setting them. @param {string} p @param {number} m */
  const chmod = (p, m) => { set[path.basename(p)] = m; };
  const paths = ['/d/layerholm.db', '/d/layerholm.db-wal', '/d/layerholm.db-shm', '/d/fehlt.db'];
  const changed = rightsInvolve(paths, DATABASE_MODE, 'linux', stat, chmod);
  assert.deepEqual(changed, ['/d/layerholm.db', '/d/layerholm.db-wal']);
  assert.equal(set['layerholm.db'], 0o640);
  assert.equal(set['layerholm.db-wal'], 0o640, 'nie mehr als vorher: 0666 & 0640');
  assert.equal(set['layerholm.db-shm'], undefined, '0600 bleibt');
  assert.equal(DATABASE_MODE, 0o640);
});

test('rightsInvolve: Gegenprobe Windows und Fehler beim Setzen ändern nichts und werfen nicht', () => {
  let callLog = 0;
  /** Counts the attempt and fails as with a foreign owner. */
  const chmod = () => { callLog++; throw new Error('EPERM'); };
  assert.deepEqual(rightsInvolve(['/d/a.db'], 0o640, 'win32', stub({ 'a.db': 0o777 }), chmod), []);
  assert.deepEqual(rightsInvolve(['/d/a.db'], 0o640, 'linux', stub({ 'a.db': 0o777 }), chmod), []);
  assert.equal(callLog, 1, 'unter Linux versucht, unter Windows nicht');
});

test('echte Datei: nach rightsInvolve meldet rightsProblems nichts mehr (unter Windows übersprungen)', (t) => {
  if (process.platform === 'win32') return t.skip('keine Unix-Rechte');
  const d = tempDir('lh-rz-');
  const f = path.join(d, 'layerholm.db');
  fs.writeFileSync(f, 'x'); fs.chmodSync(f, 0o644);
  const entry = [{ name: 'Datenbank', file: f, max: DATABASE_MODE }];
  assert.equal(rightsProblems(entry).length, 1, 'vorher: Warnung');
  rightsInvolve([f], DATABASE_MODE);
  assert.deepEqual(rightsProblems(entry), []);
});
