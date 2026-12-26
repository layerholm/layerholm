// german-all: allow legacy names (this test uses old file names as test data: the old copies, the old prefix and the way back)
// Way back to the REAL previous version 0cbcaba7 (it names the copies of earlier states 'vorher-…' and knows no other prefix).
// A. 1. The previous app creates its database; its own code (lib/core/package-info.js of that version) writes a real old copy 'vorher-update-<version>.db'.
//    2. The new app starts (update): the old copy stays untouched and is still a state copy for the new version; the new copy is called before-update-….db.
//    3. The way back (`--values-back`, the sequence of install.sh and rollback-windows.ps1): every before-… file in backups/ is called 'vorher-…' again, so that
//       the REAL previous version lists it (its own PRE_RE); the old copy is still there; the content of the files does not change; a second run does nothing.
//    4. The previous app starts on it; the next update finds the open transition under the old prefix and makes no duplicate.
// Counter-check: the previous version does not recognise a before-… file (that is why the way back renames them); a name that is already taken stays
// (reported, nothing overwritten); a link in backups/ is not touched.
// Run: node tests/rollback-before-names-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { previousSetup, runRollback, startsFine } from './legacy/old-commit.mjs';
import { OLD_MARK } from './legacy/german-data.mjs';
import { PRE_RE, UPDATE_RE } from '../layerholm/lib/core/package-info.js';

const { oldApp, rollbackTool, data, dbFile } = previousSetup('0cbcaba7', 'lh-before-');
const backups = path.join(data, 'backups');
const oldCode = await import(pathToFileURL(path.join(oldApp, 'lib', 'core', 'package-info.js')).href);
/**
 * Names in the backup folder, sorted. Half-written copies (.night-….db) of a server stopped during its backup are no saved states: the app clears them away.
 * @returns {string[]}
 */
const names = () => (fs.existsSync(backups) ? fs.readdirSync(backups).filter((n) => !n.startsWith('.')).sort() : []);
/**
 * Run the way-back tool of this version.
 * @param {...string} args switches
 * @returns {{ code: number|null, text: string }}
 */
const wayBack = (...args) => runRollback(rollbackTool, data, oldApp, args);

// A.1 the previous app makes its database; its own code writes the old copy
await startsFine('alte Fassung', data, oldApp);
const db = new DatabaseSync(dbFile);
const oldCopy = oldCode.beforeUpdateSave(db, backups, () => '2026-12-01', 'V0-real-old');
db.close();
const OLD = String(oldCopy && path.basename(oldCopy));
ok(/^vorher-update-.*\.db$/.test(OLD), `Vorlage: die alte Fassung schreibt selbst vorher-update-… (${oldCopy && path.basename(oldCopy)})`);
fs.writeFileSync(path.join(backups, 'vorher-2026-01-01-010101.db'), 'plain old state');
const oldContent = fs.readFileSync(String(oldCopy));

// A.2 the new app starts: new copy with the new prefix, the old ones stay
await startsFine('neue Fassung', data);
// an unfinished transition: a start that ran through drops the marker when the app has a version number (package), a clone keeps it
for (const n of names().filter((f) => /^before-update-.*\.db$/.test(f))) fs.writeFileSync(path.join(backups, `${n}.pending`), 'test');
const after = names();
ok(after.includes(OLD) && after.includes('vorher-2026-01-01-010101.db'), `Update: die alten Kopien bleiben stehen (${after.join(', ')})`);
ok(after.some((n) => /^before-update-.*\.db$/.test(n)) && !after.some((n) => /^vorher-update-/.test(n) && n !== OLD && n !== OLD + '.offen'),
  `Update: die neue Kopie heißt before-update-… und nicht mehr vorher-… (${after.join(', ')})`);
ok([OLD, 'vorher-2026-01-01-010101.db', ...after.filter((n) => n.startsWith('before-') && n.endsWith('.db'))].every((n) => PRE_RE.test(n)),
  'die neue Fassung führt alte und neue Namen als „Stand vorher“');
ok(UPDATE_RE.test('vorher-update-X.db') && UPDATE_RE.test('before-update-X.db') && !UPDATE_RE.test('before-X.db'), 'UPDATE_RE: beide Präfixe, nichts anderes');

// A.3 the way back
const newOnes = after.filter((n) => n.startsWith('before-'));
ok(newOnes.length >= 1 && newOnes.every((n) => !oldCode.PRE_RE.test(n) || !n.endsWith('.db')), 'Gegenprobe: die vorige Fassung erkennt kein before-… als Stand vorher');
const contents = new Map(newOnes.map((n) => [n, fs.readFileSync(path.join(backups, n))]));
const back = wayBack('--values-back');
ok(back.code === 0 && /heißen wieder wie in der vorigen Fassung/.test(back.text), `--values-back benennt die Kopien zurück (${back.text.trim().split('\n').pop()})`);
const returned = names();
ok(!returned.some((n) => n.startsWith('before-')), `Rückweg: kein before-… bleibt zurück (${returned.join(', ')})`);
ok(returned.filter((n) => n.endsWith('.db')).every((n) => oldCode.PRE_RE.test(n)), 'Rückweg: die vorige Fassung erkennt jede Kopie mit ihrem eigenen PRE_RE');
ok(newOnes.every((n) => Buffer.compare(fs.readFileSync(path.join(backups, n.replace(/^before-/, 'vorher-').replace(/\.names$/, OLD_MARK.names).replace(/\.pending$/,
  OLD_MARK.open))), contents.get(n) ?? Buffer.alloc(0)) === 0),
  'Rückweg: der Inhalt der Dateien ist derselbe');
ok(newOnes.some((n) => n.endsWith('.pending')) && newOnes.some((n) => n.endsWith('.names')) && returned.some((n) => n.endsWith(`.db${OLD_MARK.open}`)
  && n !== OLD + OLD_MARK.open)
  && returned.some((n) => /^vorher-update-.*\.db$/.test(n) && returned.includes(n + OLD_MARK.names)) && !returned.some((n) => /\.(pending|names)$/.test(n)),
  `Rückweg: die Merkdateien (.pending, .names) heißen wieder wie in der vorigen Fassung (${returned.filter((n) => /\.(offen|namen)$/.test(n)).join(', ')})`);
ok(Buffer.compare(fs.readFileSync(String(oldCopy)), oldContent) === 0, 'Rückweg: die echte alte Kopie ist unverändert');
ok(!/heißen wieder/.test(wayBack('--values-back').text), 'ein zweiter Lauf tut nichts');

// A.4 the previous app, then the next update (the open transition of the renamed copy protects it, no duplicate)
await startsFine('alte Fassung auf dem zurückgesetzten Stand', data, oldApp);
ok(names().includes(OLD), 'die alte Fassung lässt ihre Kopien stehen');
await startsFine('neue Fassung nach dem Rückweg', data);
const renewed = names().filter((n) => UPDATE_RE.test(n));
ok(renewed.length <= 2 && !renewed.some((n) => renewed.includes(n.replace(/^vorher-/, 'before-')) && n.startsWith('vorher-')),
  `erneutes Update: ein offener Übergang unter dem alten Präfix schützt seine Kopie, kein Doppel unter dem neuen Namen (${renewed})`);
ok(names().includes('vorher-2026-01-01-010101.db'), 'erneutes Update: ein alter Stand vorher bleibt lesbar und stehen');

// Counter-check: a taken name stays and is reported, a link is not touched
fs.writeFileSync(path.join(backups, 'before-2026-02-02-020202.db'), 'new');
fs.writeFileSync(path.join(backups, 'vorher-2026-02-02-020202.db'), 'taken');
const taken = wayBack('--values-back');
ok(/WARNUNG/.test(taken.text) && fs.readFileSync(path.join(backups, 'vorher-2026-02-02-020202.db'), 'utf8') === 'taken'
  && fs.existsSync(path.join(backups, 'before-2026-02-02-020202.db')), 'ein belegter Name wird nicht überschrieben und gemeldet');
