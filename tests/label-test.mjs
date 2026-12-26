// Label printers: Brother QL raster and ZPL against a fake printer (TCP), settings and permissions via the app
import net from 'node:net';
import crypto from 'node:crypto';
import { APP_URL, ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
const { brotherGrid, zplGrid, testPage, BROTHER_MEDIA } = await import(`${APP_URL}/lib/labels/label-printer.js`);

// ---- Brother: structure of the data stream ----
const pg = testPage(696, 271); // die-cut
const b = brotherGrid([pg], { model: 'QL-820NWB', media: '62x29' });
ok(b.subarray(0, 200).every((x) => x === 0) && b[200] === 0x1b && b[201] === 0x40, 'Brother: 200 × 0x00 (Puffer leeren), dann ESC @');
const zi = b.indexOf(Buffer.from([0x1b, 0x69, 0x7a]));
ok(zi > 0 && b[zi + 4] === 0x0b && b[zi + 5] === 62 && b[zi + 6] === 29 && b.readUInt32LE(zi + 7) === 271, 'Brother: Medieninfo (gestanzt, 62 × 29 mm, 271 Zeilen)');
const g = [...b.toString('latin1').matchAll(/g\x00Z/g)].length; // „g 0x00 90“ = 0x67 0x00 0x5A
ok(g === 271, `Brother: 271 Rasterzeilen à 90 Byte (${g})`);
ok(b[b.length - 1] === 0x1a, 'Brother: am Ende Drucken mit Vorschub (0x1A)');
// Mirroring: dot at the top left of the image (x=10) lands on the right in the head: bit = margin 12 + (696 − 1 − 10) = 697
const firstQuad = b.indexOf(Buffer.from([0x67, 0x00, 90]), zi) + 3 + 90 * 3 * 0; // first row
const lineAt = (y) => { let p = zi; for (let i = 0; i <= y; i++) p = b.indexOf(Buffer.from([0x67, 0x00, 90]), p + 1); return b.subarray(p + 3, p + 3 + 90); };
const l20 = lineAt(20);
const bit = (line, i) => (line[i >> 3] >> (7 - (i & 7))) & 1;
ok(bit(l20, 12 + 695 - 10) === 1 && bit(l20, 12 + 695 - 700 < 0 ? 0 : 12 + 695 - 200) === 0, 'Brother: gespiegelt mit 12 Punkten Rand rechts');
ok(firstQuad > 0, '');
const b2 = brotherGrid([testPage(306, 120)], { model: 'QL-700', media: '29', copies: 2 });
ok([...b2.toString('latin1').matchAll(/\x1bia\x01/g)].length === 2 && b2[b2.length - 1] === 0x1a && b2.includes(0x0c), 'Brother: 2 Kopien endlos 29 mm (Seitenwechsel 0x0C, Ende 0x1A)');
let e1 = ''; try { brotherGrid([pg], { model: 'QL-820NWB', media: '102' }); } catch (e) { e1 = e.message; }
ok(/QL-1100/.test(e1), '102 mm nur mit QL-1100/1110');
const wide = brotherGrid([testPage(1164, 50)], { model: 'QL-1110NWB', media: '102' });
ok(wide.subarray(0, 400).every((x) => x === 0) && wide.includes(Buffer.from([0x67, 0x00, 162])), 'QL-1110: 400 × 0x00 und 162 Byte je Zeile');
// ---- ZPL ----
const z = zplGrid([testPage(496, 232)], { copies: 3 }).toString('latin1');
ok(/^\^XA\^CI28\^PW496\^LL232\^LH0,0\^FO0,0\^GFA,14384,14384,62,[0-9A-F]+\^FS\^PQ3\^XZ\n$/.test(z), `ZPL: ^GFA mit 62 Byte je Zeile, 3 Kopien (${z.length} Zeichen)`);

// ---- via the app against a fake printer ----
const got = [];
const fake = net.createServer((s) => { const c = []; s.on('data', (d) => c.push(d)); s.on('end', () => got.push(Buffer.concat(c))); s.on('error', () => {}); });
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const FP = fake.address().port;
const S = await startServer();
const call = client(S.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const wpw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'worker', password: wpw, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'worker', password: wpw }, 'w');
  ok((await call('GET', 'label-printers')).status === 404, 'Funktion aus → Bereich wie nicht vorhanden (404)');
  await setFeatures(call, { label_printer: true });
  ok((await call('PUT', 'label-printers', { printers: [] }, 'w')).status === 403, 'Einrichten nur Admin');
  ok((await call('PUT', 'label-printers', { printers: [{ name: 'x', type: 'brother_ql', host: 'bad host!' }] })).status === 400, 'ungültige Adresse abgelehnt');
  const typo = await call('PUT', 'label-printers', { printers: [{ name: 'x', type: 'zpl', host: '999.999.1.1' }] });
  ok(typo.status === 400 && /IP-Adresse ungültig/.test(typo.body.error), 'Zahlen ohne gültige IP-Adresse abgelehnt', JSON.stringify(typo.body));
  const sv = await call('PUT', 'label-printers', { printers: [{ name: 'Brother Werkstatt', type: 'brother_ql', host: '127.0.0.1', port: FP, model: 'QL-820NWB', media: '62' }, { name: 'Zebra', type: 'zpl', host: '127.0.0.1', port: FP, dpi: 203, w_mm: 62, h_mm: 29 }] });
  ok(sv.status === 200 && sv.body.printers.length === 2 && sv.body.printers[0].geometry.w === 696 && sv.body.printers[1].geometry.w === 496, `eingerichtet (Breiten ${sv.body.printers.map((p) => p.geometry.w).join('/')} Punkte)`);
  const [pB, pZ] = sv.body.printers;
  const t1 = await call('POST', `label-printers/${pB.id}/test`, {});
  await waitUntil(() => got.length === 1); // the printer connection ends after the answer
  ok(t1.status === 200 && got.length === 1 && got[0][200] === 0x1b && got[0][got[0].length - 1] === 0x1a, `Testetikett an Brother (${got[0] && got[0].length} Bytes)`);
  // Label as from the browser: 696 × 300 dots, one stripe
  const w = 696, h = 300, rb = 87, bits = Buffer.alloc(rb * h); for (let x = 0; x < w; x++) bits[150 * rb + (x >> 3)] |= 0x80 >> (x & 7);
  const pr = await call('POST', `label-printers/${pB.id}/print`, { pages: [{ w, h, bits: bits.toString('base64') }], copies: 2 }, 'w');
  await waitUntil(() => got.length === 2); // the printer connection ends after the answer
  ok(pr.status === 200 && pr.body.labels === 1 && got.length === 2 && [...got[1].toString('latin1').matchAll(/g\x00Z/g)].length === 600, `Werkstatt druckt 1 Etikett × 2 (${[...got[1].toString('latin1').matchAll(/g\x00Z/g)].length} Zeilen)`);
  const zz = await call('POST', `label-printers/${pZ.id}/print`, { pages: [{ w: 496, h: 232, bits: Buffer.alloc(62 * 232).toString('base64') }] }, 'w');
  await waitUntil(() => got.length === 3); // the printer connection ends after the answer
  ok(zz.status === 200 && /^\^XA/.test(got[2].toString('latin1')), 'ZPL an Zebra');
  ok((await call('POST', `label-printers/${pZ.id}/print`, { pages: [{ w: 900, h: 10, bits: Buffer.alloc(1200).toString('base64') }] })).status === 400, 'zu breites Etikett abgelehnt');
  await call('PUT', 'label-printers', { printers: [{ name: 'Aus', type: 'zpl', host: '127.0.0.1', port: 1 }] });
  const off = (await call('GET', 'label-printers')).body.printers[0];
  const tt = await call('POST', `label-printers/${off.id}/test`, {});
  ok(tt.status === 502 && /lehnt ab|antwortet nicht/.test(tt.body.error), `Drucker aus → verständliche Meldung (${tt.body.error})`);
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'keine Programmfehler im Log');
} catch (e) { ok(false, e.stack); }
finally { fake.close(); if (process.exitCode) console.log(S.log().slice(-1500)); await S.stop(); process.exit(process.exitCode || 0); }
