// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// B3: head fields of the packages are English now (`geraet` -> `device`, `belege {modus, seit, ausgelassen}` -> `receipts {mode, since, skipped}`).
// Packages are written and read with the REAL code of this version and of the previous version fdfdebb8 (extracted with git archive), no stubs.
//   1. The previous version writes `geraet` and `belege`, this version writes `device` and `receipts` (and no German field), read from the files.
//   2. The previous version puts back a package of THIS version completely: a night package (database restored, receipts there) and a media package
//      (photo back, database untouched). Nothing is silently left out: the head fields are written for information and read nowhere in it.
//   3. This version puts back the packages of the previous version, with the same result.
// Counter-check: a reader that wants `device` only would not see the device of the previous version (null), a reader of `geraet` only none of this one.
// Run: node tests/b3-real-old-legacy-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok as expect, skip, tempDir } from './helpers.mjs';
import { packagesOf, putBack, realOldModules } from './package-real-old-helpers.mjs';
import { createBackup } from '../layerholm/lib/backup/backup.js';
import { createPackageImport } from '../layerholm/lib/core/package-info.js';

const real = await realOldModules('fdfdebb8');
if (!real) { skip('git oder Commit fdfdebb8 fehlt: Test der Paketköpfe gegen die echte vorige Fassung übersprungen'); process.exit(0); }
const { oldBackup, oldPackage } = real;
const root = tempDir('lh-b3-head-');
const previous = await packagesOf(oldBackup.createBackup, root, 'old');
const current = await packagesOf(createBackup, root, 'new');

/** Info file of a package. @param {any} module package module of a version @param {string} file @returns {Promise<any>} */
const infoOf = (module, file) => module.createPackageReader({ HttpError: Error }).readInfo(file);

// 1. the heads, read from the files
const [oldNight, newNight, oldMedia, newMedia] = [await infoOf(oldPackage, previous.night), await infoOf(oldPackage, current.night),
  await infoOf(oldPackage, previous.media), await infoOf(oldPackage, current.media)];
expect('geraet' in oldNight && !('device' in oldNight) && oldNight.geraet === 'aaaabbbbccccdddd', `Fassung davor schreibt geraet (${JSON.stringify(oldNight).slice(0, 120)})`);
expect(newNight.device === 'aaaabbbbccccdddd' && !('geraet' in newNight), 'diese Fassung schreibt device und kein geraet');
expect(newNight.belege === undefined && oldNight.belege !== undefined && newNight.receipts?.mode === 'all', 'Quittungsfeld: receipts statt belege');
expect(!('belege' in newNight) && !('belege' in newMedia) && !('geraet' in newMedia), 'kein deutsches Kopffeld im neuen Nacht- oder Medienpaket');
expect(oldMedia.kind === 'media' && newMedia.kind === 'media', 'beide Fassungen kennzeichnen das Medienpaket mit kind');

// 2. the previous version reads packages of this version
const n = await putBack(oldPackage, current.night, previous);
expect(n.answer && n.restored === 1 && n.receipt && n.answer.belegeFehlen === 0, `Fassung davor spielt ein Nachtpaket dieser Fassung ganz zurück, Beleg da (${n.error})`);
const m = await putBack(oldPackage, current.media, previous);
expect(m.answer?.medien === true && m.restored === 0 && m.photo, `Fassung davor spielt ein Medienpaket dieser Fassung zurück: Foto da, Datenbank unberührt (${m.error})`);
// 3. this version reads packages of the previous version
const n2 = await putBack({ createPackageImport }, previous.night, current);
expect(n2.answer && n2.restored === 1 && n2.receipt && n2.answer.receiptsMissing === 0, `diese Fassung spielt ein Nachtpaket der Fassung davor ganz zurück (${n2.error})`);
const m2 = await putBack({ createPackageImport }, previous.media, current);
expect(m2.answer?.media === true && m2.restored === 0 && m2.photo, `diese Fassung spielt ein Medienpaket der Fassung davor zurück (${m2.error})`);
// counter-check
expect(oldNight['device'] === undefined && newNight['geraet'] === undefined,
  'Gegenprobe: ein Leser nur für device sähe das Gerät der Fassung davor nicht, einer nur für geraet das dieser nicht');
fs.rmSync(root, { recursive: true, force: true });
