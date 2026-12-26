// Barcodes via the interface (lib/inventory/variety-profile.js, lib/labels/label-number.js): a remembered code is found in every notation
// (UPC-A/EAN-13, spaces, hand scanner line ending, older entries without leading 0), batch numbers like "C29/005" find the
// variety of another batch, and the number on the label is read with local text recognition (Tesseract stand-in).
// Run: node tests/barcode-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startServer, client, ok, tempDir, setFeatures } from './helpers.mjs';
import { DatabaseSync } from 'node:sqlite';

const tmp = tempDir('lh-barcode-');
const FAKE = path.join(tmp, 'fake-tesseract.mjs');
const OCR_TEXT = path.join(tmp, 'ocr-text.txt');
fs.writeFileSync(FAKE, `import fs from 'node:fs';
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log(['tesseract 5.3.0', ' leptonica-1.82.0'].join(String.fromCharCode(10))); process.exit(0); }
if (a[0] === '--list-langs') { console.log(['List of available languages in "/usr/share/tessdata/" (3):', 'deu', 'eng', 'osd'].join(String.fromCharCode(10))); process.exit(0); }
process.stdout.write(fs.readFileSync(process.env.FAKE_OCR_TEXT, 'utf8'));
`);
const PIXEL = ['data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////',
  '////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='].join('');
const PW = crypto.randomBytes(9).toString('hex');

let s = await startServer({ keepData: true, env: { LAYERHOLM_TESSERACT: FAKE, FAKE_OCR_TEXT: OCR_TEXT } });
try {
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  const sort = { manufacturer: 'Bambu', material: 'PLA', color: 'Rot' };
  /** Does the answer contain the variety with this color? */
  const same = (r, c) => r.status === 200 && r.body.sort && r.body.sort.color === c;

  // ---- notations ----
  let r = await call('PUT', 'codes', { code: '036000291452', ...sort });
  ok(r.status === 200 && r.body.code === '0036000291452', `UPC-A (12 Ziffern) wird als EAN-13 gemerkt (${r.body.code})`);
  ok(same(await call('GET', 'codes/0036000291452'), 'Rot'), 'gelesen als EAN-13 (Kamera, 13 Ziffern) → gefunden');
  ok(same(await call('GET', 'codes/036000291452'), 'Rot'), 'eingetippt als UPC-A (12) → gefunden');
  ok(same(await call('GET', `codes/${encodeURIComponent('0036 0002 91452\r\n')}`), 'Rot'), 'mit Leerzeichen und Zeilenende (Handscanner) → gefunden');
  ok(same(await call('GET', 'codes/00036000291452'), 'Rot'), 'als GTIN-14 mit führender 0 → gefunden');

  // ---- batch number (Filament Unger prints no barcode, only "C29/005") ----
  await call('PUT', 'codes', { code: 'C29/005', manufacturer: 'Filament Unger', material: 'PLA+', color: 'Perlweiß' });
  r = await call('GET', 'codes/C29%2F031');
  ok(same(r, 'Perlweiß') && r.body.via === 'C29/005', `andere Charge derselben Sorte (C29/031) findet die Sorte (${r.body.via})`);
  ok(same(await call('GET', `codes/${encodeURIComponent(' c29 / 005 ')}`), 'Perlweiß'), 'klein geschrieben, mit Leerzeichen um den Strich → gefunden');
  r = await call('GET', 'codes/C30%2F001');
  ok(r.status === 200 && r.body.sort === null, 'unbekannte Nummer einer anderen Reihe: keine Sorte (die App fragt nach)');

  // ---- number from the label by text recognition ----
  fs.writeFileSync(OCR_TEXT, 'PLA+ Perlweiß\nFILAMENT UNGER\nNozzel temp. 195-235°C\nNetto = 1Kg  D = 1.75mm\nC29/005\n');
  r = await call('POST', 'codes/ocr', { image: PIXEL });
  ok(r.status === 200 && r.body.number === 'C29/005', `Foto-Texterkennung liefert die Chargennummer (${r.status} ${JSON.stringify(r.body)})`);
  fs.writeFileSync(OCR_TEXT, 'PLA+ Perlweiß\nFILAMENT UNGER\nNetto = 1Kg\n');
  r = await call('POST', 'codes/ocr', { image: PIXEL });
  ok(r.status === 200 && r.body.number === null, 'Etikett ohne Nummer: number = null (kein Fehler)');
  r = await call('POST', 'codes/ocr', { image: 'no-image' });
  ok(r.status === 400, `ungültiges Bild → 400 (${r.status})`);
  r = await call('POST', 'codes/ocr', {});
  ok(r.status === 400, `ohne Bild → 400 (${r.status})`);
  await setFeatures(call, { label_number: false });
  r = await call('POST', 'codes/ocr', { image: PIXEL });
  ok(r.status === 403, `Funktion „Nummer vom Etikett lesen“ aus → 403 (${r.status})`);
  await setFeatures(call, { label_number: true });

  // ---- older entries (stored as 12 digits before normalization) ----
  await s.stop();
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare("INSERT INTO sort_codes (code, manufacturer, material, color) VALUES ('012345678905', 'Sunlu', 'PETG', 'Schwarz')").run();
  db.close();
  s = await s.restartServer();
  const call2 = client(s.H);
  await call2('POST', 'auth/login', { name: 'chef', password: PW });
  const old = await call2('GET', 'codes/0012345678905');
  ok(same(old, 'Schwarz'), `älterer 12-stelliger Eintrag wird mit 13-stelligem Scan gefunden (${old.status} ${JSON.stringify(old.body).slice(0, 100)})`);
  const del = await call2('DELETE', 'codes/0012345678905');
  const way = await call2('GET', 'codes/012345678905');
  ok(del.status === 200 && way.body.sort === null, 'Löschen mit 13-stelliger Schreibweise entfernt auch den älteren Eintrag');
  ok(!/TypeError|ReferenceError|SyntaxError|SqliteError/.test(s.log()), 'keine Programmfehler im Log');
} catch (err) {
  console.log('FEHLER', err.message, s.log().slice(-600));
  process.exitCode = 1;
} finally {
  await s.stop();
  for (const folder of [s.data, tmp]) fs.rmSync(folder, { recursive: true, force: true });
}
