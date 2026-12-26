// Camera image only with a real image signature (lib/util/image-signature.js, lib/printers/bambu.js snapshot, lib/http/routes-printer.js printerSnapshot):
// A tampered printer (here a fake Moonraker on 127.0.0.1) reports an internal page as the camera address. Its response must
// not go to the browser as an "image": 502 with a neutral message, without the content. Larger than 10 MB: also 502. Real images:
// content type by signature, never by what the remote side claims. Plus the signature check itself (JPEG, PNG, WebP, GIF, nonsense).
// Order matters: the cache does not remember errors, a good image 8 s, so the good image comes last.
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, startServer, client, APP_URL } from './helpers.mjs';

const { imageKind, cameraImageCheck, MAX_CAMERA_IMAGE_BYTES, NO_IMAGE_TEXT } = await import(`${APP_URL}/lib/util/image-signature.js`);
const SECRET = 'GEHEIM-INTERNER-DIENST';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(700, 2)]);
/** What the fake camera currently delivers: content type and body */
/** Number of fetches of the fake camera (requests that reached the printer) */
let imageFetches = 0;
let camera = { type: 'image/jpeg', payload: Buffer.from(`<html>${SECRET}${'x'.repeat(800)}</html>`) };
const fake = http.createServer((req, res) => {
  const port = /** @type {import('node:net').AddressInfo} */ (fake.address()).port;
  if (req.url.startsWith('/server/webcams/list')) {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ result: { webcams: [{ enabled: true, snapshot_url: `http://127.0.0.1:${port}/secret` }] } }));
    return;
  }
  if (req.url.startsWith('/secret')) { imageFetches++; res.writeHead(200, { 'Content-Type': camera.type }); res.end(camera.payload); return; }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ result: {} })); // everything else (queries of the poller): empty response
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));

// ---- Signature check without server ----
ok(imageKind(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)])) === 'image/jpeg' && imageKind(PNG) === 'image/png'
  && imageKind(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')) === 'image/webp' && imageKind(Buffer.from('GIF89a......')) === 'image/gif', 'Signatur: JPEG, PNG, WebP, GIF erkannt');
ok(imageKind(Buffer.from('<html>keinbild</html>')) === null && imageKind(Buffer.alloc(3)) === null, 'Signatur: HTML und Zu-Kurzes kein Bild');
let tooLarge = '';
try { cameraImageCheck(Buffer.concat([PNG, Buffer.alloc(MAX_CAMERA_IMAGE_BYTES)])); } catch (e) { tooLarge = e.message; }
ok(tooLarge === NO_IMAGE_TEXT, `über 10 MB: abgelehnt (${tooLarge})`);

const s = await startServer();
const api = client(s.H);
try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const port = /** @type {import('node:net').AddressInfo} */ (fake.address()).port;
  const cfg = await api('PUT', 'printer/config', { iface: 'moonraker', ip: `127.0.0.1:${port}`, name: 'Klipper' });
  ok(cfg.status === 200, `Schein-Moonraker eingetragen (${cfg.status} ${cfg.text.slice(0, 100)})`);

  // test=1 = "Kamera testen" (test camera) in the settings: bypasses the minimum interval and error pause of the camera gate
  const html = await api('GET', 'printer/snapshot?test=1');
  ok(html.status === 502 && !html.text.includes(SECRET) && html.text.includes(NO_IMAGE_TEXT),
    `interne Seite als „Kamerabild“: 502, neutral, ohne Inhalt (${html.status} ${html.text.slice(0, 80)})`);
  camera = { type: 'image/jpeg', payload: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(MAX_CAMERA_IMAGE_BYTES + 1024, 1)]) };
  const large = await api('GET', 'printer/snapshot?test=1');
  ok(large.status === 502 && large.text.length < 1000, `Kamerabild über 10 MB: 502 (${large.status})`);
  camera = { type: 'text/html', payload: PNG };
  // without test=1: after the error the gate pauses the printer (no call to the printer), the test button still goes through
  const paused = await api('GET', 'printer/snapshot');
  ok(paused.status === 502 && /pausiert/.test(paused.text), `Kamera-Schleuse: nach Fehlern Pause statt neuer Abfrage (${paused.status} ${paused.text.slice(0, 80)})`);
  // test=1 only applies to admins: "nur ansehen" (view only) and workshop accounts as well as API keys stay in the pause (no fetch from the printer)
  const pw = crypto.randomBytes(9).toString('hex');
  await api('POST', 'users', { name: 'viewer', password: pw, role: 'view' });
  await api('POST', 'users', { name: 'bench', password: pw, role: 'workshop' });
  await api('POST', 'auth/login', { name: 'viewer', password: pw }, 'view');
  await api('POST', 'auth/login', { name: 'bench', password: pw }, 'bench-s');
  const key = (await api('POST', 'interface/keys', { name: 'dashboard', rights: 'read' })).body.key;
  const before = imageFetches;
  const viewer = await api('GET', 'printer/snapshot?test=1', undefined, 'view');
  const factory = await api('GET', 'printer/snapshot?test=1', undefined, 'bench-s');
  const withKey = await fetch(`${s.H}/api/printer/snapshot?test=1`, { headers: { authorization: `Bearer ${key}` } });
  ok(viewer.status === 502 && factory.status === 502 && withKey.status >= 400 && imageFetches === before,
    `test=1 von Ansicht/Werkstatt/API-Schlüssel: weiter Fehler und kein neuer Abruf (${viewer.status}/${factory.status}/${withKey.status}, Abrufe ${imageFetches - before})`);
  ok(/Kamerabild nicht abrufbar/.test(viewer.text) && !/pausiert/.test(viewer.text), 'Ansicht sieht nur die neutrale Meldung');
  const png = await api('GET', 'printer/snapshot?test=1');
  const pngType = String(png.headers.get('content-type') || '');
  ok(png.status === 200 && pngType === 'image/png', `echtes PNG mit falscher Angabe „text/html“: ausgeliefert als ${pngType} (${png.status})`);
} catch (err) {
  ok(false, `Abbruch: ${err.stack}`);
} finally {
  const error = s.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError/.test(x));
  ok(!error.length, `keine Programmfehler im Log${error.length ? `: ${error.slice(0, 3).join(' | ')}` : ''}`);
  s.stop();
  fake.close();
}
