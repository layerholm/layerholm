// What each package kind takes from the data folder (p14c M3): the migration package carries the own background and print graphic, and whatever a
// kind leaves out is said in the dialog text and in the note after restoring.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { collectFiles, NIGHT_FOLDER, COMPLETE_FOLDER, NIGHT_MEDIA_FOLDER, packageFilesFor } from '../layerholm/lib/core/package-info.js';
import { packageNote } from '../layerholm/lib/core/package-names.js';

/** Every folder of the data folder with user files, with the word the note uses when a kind leaves it out. */
const FOLDERS = { library: 'Modell-Bibliothek', archive: 'Druckarchiv', queue: 'Warteschlange', photos: 'Fotos', 'purchase-receipts': 'Kaufbelege',
  clips: 'Clips', timelapse: 'Zeitraffer', 'wish-photos': 'Wunsch', quarantine: 'Modelle der Gäste', printfiles: 'Druckordner' };
const GRAPHICS = ['background.img', 'print-graphic.png'];
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000050001'
  + '0d0a2db40000000049454e44ae426082', 'hex');

/** Names of the entries of a tar. @param {Buffer} tar @returns {string[]} */
function tarNames(tar) {
  const names = [];
  for (let at = 0; at + 512 <= tar.length && tar[at];) {
    names.push(tar.toString('utf8', at, at + 100).replace(/\0.*$/s, ''));
    at += 512 + Math.ceil(parseInt(tar.toString('latin1', at + 124, at + 135), 8) / 512) * 512;
  }
  return names;
}
/** One file per folder and both graphics. @param {string} data data folder */
function fill(data) {
  for (const dir of Object.keys(FOLDERS)) {
    fs.mkdirSync(path.join(data, dir), { recursive: true });
    fs.writeFileSync(path.join(data, dir, 'own.txt'), dir);
  }
  for (const name of GRAPHICS) fs.writeFileSync(path.join(data, name), PNG);
}
/** A kind must carry each folder or name it in its note. @param {string} kind @param {string[]} names @param {string[]} [silent] */
function covered(kind, names, silent = []) {
  const unsaid = Object.entries(FOLDERS).filter(([dir, word]) => !silent.includes(dir) && !names.some((n) => n.startsWith(`${dir}/`))
    && !packageNote(kind).includes(word));
  ok(!unsaid.length, `${kind}: alles Fehlende steht im Hinweis (${unsaid.map(([dir]) => dir).join(', ') || 'vollständig'})`);
}

const S = await startServer(), call = client(S.H);
const T = await startServer();
try {
  const password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password });
  fill(S.data);
  const full = (await call('GET', 'migration/export')).buf, small = (await call('GET', 'migration/export?only=db')).buf;
  ok(GRAPHICS.every((g) => tarNames(full).includes(g)), `Umzugspaket trägt Hintergrund und Druckgrafik: ${tarNames(full).join(' ')}`);
  ok(!tarNames(small).some((n) => GRAPHICS.includes(n)), '„Nur Datenbank“ ohne Grafiken');
  covered('migration', tarNames(full));
  for (const [kind, folders] of [['night', NIGHT_FOLDER], ['complete', COMPLETE_FOLDER]]) {
    const names = (await collectFiles(S.data, folders, packageFilesFor(null))).map((f) => f[0]);
    ok(GRAPHICS.every((g) => names.includes(g)), `${kind}: Grafiken dabei`);
    covered(kind, names);
  }
  ok(['photos', 'clips'].every((d) => NIGHT_MEDIA_FOLDER.includes(d)), 'Medienpaket hat Fotos und Clips, wie der Hinweis zur Nachtsicherung sagt');
  const fresh = client(T.H);
  const done = (await fresh('POST', 'migration/import', full, undefined, 'application/x-tar')).body;
  ok(done.package_note === packageNote('migration'), `nach dem Einspielen gesagt: ${JSON.stringify(done)}`);
  ok(GRAPHICS.every((g) => fs.existsSync(path.join(T.data, g))), 'Grafiken liegen in der neuen Installation');
  await fresh('POST', 'auth/login', { name: 'chef', password });
  const again = (await fresh('POST', 'migration/import', small, undefined, 'application/x-tar')).body;
  ok(again.package_note === packageNote('database'), `Nur Datenbank: ${again.package_note || JSON.stringify(again)}`);
} catch (e) { ok(false, e.stack); } finally { await S.stop(); await T.stop(); }
