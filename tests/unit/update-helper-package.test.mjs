// Update helper: releases, signatures and packages it refuses, one counter-check per protection (see update-helper.test.mjs).
// Run: node --test tests/unit/update-helper-package.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { TAG, packageBytes, testKey } from '../update-helper-world.mjs';
import { refused } from '../update-helper-refused.mjs';

refused('falsche Signatur (Inhalt nach dem Signieren geändert)', (w) => { w.serve.manifest = w.serve.manifest.replace(/size=\d+/, 'size=5'); }, 'signature');
refused('fehlende Signatur', (w) => { w.serve.sig = null; }, 'download');
refused('kaputte Signatur', (w) => { w.serve.sig = Buffer.from('-----BEGIN SSH SIGNATURE-----\nAAAA\n-----END SSH SIGNATURE-----\n'); }, 'signature');
refused('fremder Schlüssel', (w) => { w.sign(TAG, testKey(w.root, 'other').file); }, 'signature');
refused('vertauschter Release-Name (alt signiert, neu angeboten)', (w) => { w.sign('v2026.12.20'); }, 'manifest');
// same size, one byte of the gzip time stamp changed: only the checksum can tell
refused('gleich großes, verändertes Paket', (w) => { const other = Buffer.from(w.serve.package); other[4] ^= 1; w.serve.package = other; }, 'checksum');
refused('kleineres Paket als signiert', (w) => { w.serve.package = w.serve.package.subarray(0, -1); }, 'checksum');
refused('größeres Paket als signiert', (w) => { w.serve.package = Buffer.concat([w.serve.package, Buffer.alloc(1)]); }, 'download');
refused('signiertes Paket mit anderer Version als der Name', (w) => { w.serve.package = packageBytes(w.root, { version: '2026-12-01 (old0000)' }); w.sign(); }, 'package');
/**
 * A signed package with something in it that does not belong there.
 * @param {any} w
 * @param {(root: string) => string[]} extra adds entries, returns the tar arguments
 */
function signedWith(w, extra) {
  w.serve.package = packageBytes(w.root, { extra });
  w.sign();
}
/** A link inside the package. @param {string} root */
function linkInside(root) {
  fs.symlinkSync('install.sh', path.join(root, 'layerholm', 'link'), 'file');
  return ['layerholm'];
}
/** A path that leaves the folder. @param {string} root */
function pathOutside(root) {
  fs.writeFileSync(path.join(root, 'x'), 'x');
  return ['-P', 'layerholm', 'layerholm/../x'];
}
/** A file next to the folder. @param {string} root */
function fileBeside(root) {
  fs.writeFileSync(path.join(root, 'evil.sh'), 'x');
  return ['layerholm', 'evil.sh'];
}
/** A file next to the folder, first in a list longer than a pipe holds: the check must not stop reading early. @param {string} root */
function fileBesideLongList(root) {
  fs.writeFileSync(path.join(root, 'evil.sh'), 'x');
  for (let i = 0; i < 1600; i++) fs.writeFileSync(path.join(root, 'layerholm', `${'n'.repeat(90)}-${i}`), '');
  return ['evil.sh', 'layerholm'];
}
refused('Paket mit Verknüpfung', (w) => signedWith(w, linkInside), 'package');
refused('Paket mit Pfad nach außen', (w) => signedWith(w, pathOutside), 'package');
refused('Paket mit Datei neben dem Ordner', (w) => signedWith(w, fileBeside), 'package');
refused('großes Paket mit Datei neben dem Ordner', (w) => signedWith(w, fileBesideLongList), 'package');
