// german-all: allow legacy names (update and rollback from a version with the old program folders 'gemeinsam' and 'ki' and the old data folder 'druckdateien')
// Unit test: the program folder renames of install.sh ('gemeinsam' -> shared, 'ki' -> ai, 15.12.2026) and the data folder rename ('druckdateien' -> printfiles)
// work from the old names and back (update, --rollback, failed start, failed swap). The runner is in install-swap.helpers.mjs.
// Usage: node --test tests/unit/   (skipped without bash)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BASH, CURL, run, bashRun, content, versionFrom } from './install-swap.helpers.mjs';
import { OLD_FOLDER_SUFFIXES } from '../legacy/german-data.mjs';

// ---- Renaming of the program folders: 'gemeinsam' -> shared, 'ki' -> ai (15.12.2026) --------------------------------------------------

/** @param {string} app @param {string[]} yes @param {string[]} no @param {string} what Text for the message */
function folders(app, yes, no, what) {
  for (const d of yes) assert.ok(fs.existsSync(path.join(app, d)), `${what}: ${d} fehlt`);
  for (const d of no) assert.ok(!fs.existsSync(path.join(app, d)), `${what}: ${d} liegt als Leiche herum`);
}
const NEW_NAMES = ['shared', 'ai'], OLD_NAMES = ['gemeinsam', 'ki'];
/** Program folders of the version before the rename */
const OLD_FOLDERS = ['public', 'lib', ...OLD_NAMES];

test('Umbenennung: Update von einer Fassung mit gemeinsam/ki auf shared/ai – alte Ordner wandern nach .alt, danach in .vorige', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ real: true, oldFolders: OLD_FOLDERS, start: 'new' });
  assert.equal(r.status, 0, r.outText);
  assert.equal(versionFrom(r.app), 'new');
  folders(r.app, NEW_NAMES, OLD_NAMES, 'APP_DIR');
  assert.equal(content(r.app, 'shared'), 'new');
  folders(`${r.app}.previous`, OLD_NAMES, NEW_NAMES, '.vorige');
  assert.equal(content(`${r.app}.previous`, 'gemeinsam'), 'old');
});

test('Umbenennung: --rollback nach dem Update bringt gemeinsam/ki zurück, shared/ai wandern in .vorige – und wieder vor', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ real: true, oldFolders: OLD_FOLDERS, start: 'new' });
  assert.equal(r.status, 0, r.outText);
  const z = bashRun({ real: true, start: 'back' }, r.tmp, path.join(r.tmp, 'src'), r.app);
  assert.equal(z.status, 0, z.outText);
  assert.equal(versionFrom(r.app), 'old');
  folders(r.app, OLD_NAMES, NEW_NAMES, 'APP_DIR nach --rollback');
  folders(r.app + OLD_FOLDER_SUFFIXES['.previous'], NEW_NAMES, OLD_NAMES, 'previous version after --rollback to an older version');
  const v = bashRun({ real: true, start: 'back' }, r.tmp, path.join(r.tmp, 'src'), r.app);
  assert.equal(v.status, 0, v.outText);
  assert.equal(versionFrom(r.app), 'new');
  folders(r.app, NEW_NAMES, OLD_NAMES, 'APP_DIR nach erneutem Vorwärts-Tausch');
  folders(`${r.app}.previous`, OLD_NAMES, NEW_NAMES, '.vorige nach erneutem Tausch');
});

test('Umbenennung: neue Fassung startet nicht → Rückrollen gibt gemeinsam/ki zurück, shared/ai liegen in .fehlgeschlagen', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ real: true, oldFolders: OLD_FOLDERS, freshWithoutModule: true, start: 'new' });
  assert.notEqual(r.status, 0);
  assert.equal(versionFrom(r.app), 'old');
  folders(r.app, OLD_NAMES, NEW_NAMES, 'APP_DIR nach Rückrollen');
  folders(`${r.app}.failed`, NEW_NAMES, [], '.fehlgeschlagen');
  assert.ok(!fs.existsSync(`${r.app}.old`));
});

test('Umbenennung: Tausch scheitert mittendrin (ERR-Rückweg) → gemeinsam/ki zurück, kein halbes shared/ai in APP_DIR', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ oldFolders: OLD_FOLDERS, swapFails: true });
  assert.notEqual(r.status, 0);
  folders(r.app, OLD_NAMES, NEW_NAMES, 'APP_DIR nach ERR-Rückweg');
  assert.equal(content(r.app, 'gemeinsam'), 'old');
});

test('Umbenennung: Rest eines abgebrochenen Updates (.alt mit gemeinsam/ki, in APP_DIR schon shared/ai) → keine Leichen', { skip: !CURL && 'kein bash/curl' }, () => {
  const r = run({ real: true, oldFolders: OLD_FOLDERS, halfNew: true, oldRest: true, freshWithoutModule: true, probe: true, start: 'new' });
  assert.notEqual(r.status, 0);
  assert.equal(versionFrom(r.app), 'rest');
  folders(r.app, OLD_NAMES, NEW_NAMES, 'APP_DIR nach Rest-Rückholung');
  assert.ok(!fs.existsSync(`${r.app}.old`));
});

test('bt12d3-1: scheitert die Vorprobe, bleiben Dienst und alter Ordnername unberührt (nichts umbenannt, nichts angehalten)', { skip: !CURL && 'kein bash/curl' }, () => {
  const r = run({ real: true, freshWithoutModule: true, probe: true, dataFile: 'druckdateien/x.3mf', start: 'new' });
  assert.notEqual(r.status, 0);
  assert.match(r.outText, /die bisherige Fassung läuft weiter/);
  assert.equal(r.log, '', 'Dienst nicht angehalten');
  assert.ok(fs.existsSync(path.join(r.tmp, 'data', 'druckdateien', 'x.3mf')), 'druckdateien liegt noch unter dem alten Namen');
  assert.ok(!fs.existsSync(path.join(r.tmp, 'data', 'printfiles')), 'printfiles wurde nicht angelegt');
});

test('bt12d3-1: besteht die Vorprobe, wird der Ordner nach dem Anhalten umbenannt (Gegenstück)', { skip: !CURL && 'kein bash/curl' }, () => {
  const r = run({ real: true, probe: true, dataFile: 'druckdateien/x.3mf', start: 'new' });
  assert.equal(r.status, 0, r.outText);
  assert.ok(fs.existsSync(path.join(r.tmp, 'data', 'printfiles', 'x.3mf')) && !fs.existsSync(path.join(r.tmp, 'data', 'druckdateien')));
  assert.match(r.log, /^stop layerholm/m);
});
