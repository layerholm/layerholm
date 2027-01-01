// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// K1: the field `art` of layerholm-migration.json is `kind` now. Packages are written and read with the REAL code of this version and of the previous
// version 3a3fd5ed (NAMES_VERSION 8, extracted with git archive); the writers are the nightly backup (night package, media package), no stubs for them.
//   1. The previous version writes `art`, this version writes `kind` (and no `art`): read from the files themselves.
//   2. This version refuses the media package of the previous version (`art`, from before the beta) with the notice and changes nothing; its own media
//      package is put back as media (only the files, the database is not touched); a night package of either version is a database package.
//   3. The previous version reads its own package as before. A media package of THIS version it cannot take for what it is (no `art`): it treats it as a
//      database package and refuses it because there is no database inside; nothing is replaced. That is the written-down behaviour; the checks pin it.
// Run: node tests/package-kind-real-old-legacy-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok as expect, skip, tempDir } from './helpers.mjs';
import { packagesOf, putBack, realOldModules } from './package-real-old-helpers.mjs';
import { createBackup } from '../layerholm/lib/backup/backup.js';
import { createPackageImport, createPackageReader } from '../layerholm/lib/core/package-info.js';

const real = await realOldModules('3a3fd5ed');
if (!real) { skip('git oder Commit 3a3fd5ed fehlt: Test der Paketkennung gegen die echte vorige Fassung übersprungen'); process.exit(0); }
const { oldBackup, oldPackage } = real;
const root = tempDir('lh-k1-kind-');
const previous = await packagesOf(oldBackup.createBackup, root, 'old');
const current = await packagesOf(createBackup, root, 'new');
expect(fs.existsSync(previous.media) && fs.existsSync(current.media), 'beide Fassungen schreiben ein Medienpaket (erster Lauf nach dem Übergang)');

/** Info file of a package with the reader of a version. @param {{ createPackageReader: typeof createPackageReader }} module @param {string} file @returns {Promise<any>} */
async function infoOf(module, file) {
  return module.createPackageReader({ HttpError: Error }).readInfo(file);
}
const [infoOldMedia, infoNewMedia, infoOldNight, infoNewNight] = [
  await infoOf(createPackageReaderOf(), previous.media), await infoOf(createPackageReaderOf(), current.media),
  await infoOf(createPackageReaderOf(), previous.night), await infoOf(createPackageReaderOf(), current.night)];
/** This version's reader module. @returns {{ createPackageReader: typeof createPackageReader }} */
function createPackageReaderOf() { return { createPackageReader }; }
expect(infoOldMedia?.['art'] === 'media' && infoOldMedia.kind === undefined, `Fassung davor schreibt die Kennung als art (${JSON.stringify(infoOldMedia)})`);
expect(infoNewMedia?.kind === 'media' && infoNewMedia['art'] === undefined, `diese Fassung schreibt kind und kein art (${JSON.stringify(infoNewMedia)})`);
expect(infoOldNight?.['art'] === 'night' && infoNewNight?.kind === 'night' && infoNewNight['art'] === undefined, 'Nachtpakete: art vorher, kind jetzt');

const thisModule = { createPackageImport };
// 2. this version
const a = await putBack(thisModule, previous.media, current);
expect(!a.answer && a.restored === 0 && !a.photo && /vor dem 26\.12\.2026/.test(a.error),
  `diese Fassung lehnt ein Medienpaket der Fassung davor (art, vor der Beta) mit dem Hinweis ab, nichts ersetzt (${a.error})`);
const b = await putBack(thisModule, current.media, current);
expect(b.answer?.['media'] === true && b.restored === 0 && b.photo, 'diese Fassung liest ihr eigenes Medienpaket (kind) als Medienpaket');
const c = await putBack(thisModule, previous.night, current);
expect(c.answer && !c.answer['media'] && c.restored === 1, `ein Nachtpaket der Fassung davor ist ein Datenbankpaket (${c.error})`);
const d = await putBack(thisModule, current.night, current);
expect(d.answer && !d.answer['media'] && d.restored === 1, `ein Nachtpaket dieser Fassung ist ein Datenbankpaket (${d.error})`);

// 3. the previous version
const e = await putBack(oldPackage, previous.media, previous);
expect(e.answer?.['medien'] === true && e.restored === 0 && e.photo, 'Fassung davor liest ihr eigenes Medienpaket wie bisher');
const f = await putBack(oldPackage, current.night, previous);
expect(f.answer && f.restored === 1, `Fassung davor liest ein Nachtpaket dieser Fassung (die Kennung zählt dort nicht) (${f.error})`);
const g = await putBack(oldPackage, current.media, previous);
expect(!g.answer && g.restored === 0 && !g.photo && /Datenbank/.test(g.error),
  `Fassung davor lehnt ein Medienpaket dieser Fassung ab: ohne art hält sie es für ein Datenbankpaket, es fehlt die Datenbank; nichts ersetzt (${g.error})`);
fs.rmSync(root, { recursive: true, force: true });
