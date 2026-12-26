// Camera only as live video (lib/printers/adapters/camera-live.js, Creality K2 with original firmware): a still image does not work, but the printer
// offers the WebRTC page on port 8000. Instead of "Camera: HTTP 404" a hint comes (409, live_only) with the address of the live page, only
// for accounts that may see the printer address. MJPEG under /webcam/ and the camera list with snapshot_url work as before.
// The printers are dummies in the test network 192.0.2.x (tests/camera-live-fake.mjs replaces fetch in the test server).
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const fake = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'camera-live-fake.mjs')).href;
const s = await startServer({ args: [`--import=${fake}`] });
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Create a printer and set interface and address. @param {string} name @param {string} iface @param {string} ip @returns {Promise<number>} */
async function printer(name, iface, ip) {
  const r = await call('POST', 'printers', { name }, 'a');
  const w = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { w.prepare('UPDATE printers SET iface = ?, ip = ? WHERE id = ?').run(iface, ip, r.body.id); } finally { w.close(); }
  return r.body.id;
}
/** Number of requests to port 8000 of this printer according to the server log. @param {string} ip @returns {number} */
const probes = (ip) => (s.log().match(new RegExp(`LIVEPROBE ${ip.replace(/\./g, '\\.')}`, 'g')) || []).length;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') }, 'a');
  await call('POST', 'users', { name: 'reader', password: PW, role: 'view' }, 'a');
  await call('POST', 'auth/login', { name: 'reader', password: PW }, 'v');
  const k2 = await printer('K2', 'moonraker', '192.0.2.10');
  const mjpeg = await printer('Offen', 'moonraker', '192.0.2.11');
  const list = await printer('Liste', 'moonraker', '192.0.2.12');
  const k2c = await printer('K2 Creality', 'creality', '192.0.2.13');
  const k1 = await printer('K1', 'creality', '192.0.2.14');
  const none = await printer('Ohne', 'moonraker', '192.0.2.15');
  const k2name = await printer('K2-Fiete', 'moonraker', '192.0.2.16'); // model only in the name, page on port 8000 without identification
  const k2tip = await printer('K2 ohne Seite', 'moonraker', '192.0.2.17');

  const a = await call('GET', `printer/snapshot?id=${k2}&test=1`, undefined, 'a');
  ok(a.status === 409 && a.body.live_only === true && /nur als Live-Video/.test(a.body.error) && !/404/.test(a.body.error),
    `K2: Hinweis statt Fehler (${a.status} ${a.text.slice(0, 120)})`);
  ok(a.body.live_url === 'http://192.0.2.10:8000/', `K2: Admin bekommt die Adresse der Live-Seite (${a.body.live_url})`);
  const v = await call('GET', `printer/snapshot?id=${k2}`, undefined, 'v');
  ok(v.status === 409 && v.body.live_only === true && !v.text.includes('192.0.2'), `K2: „Nur ansehen“ sieht den Hinweis, aber keine Adresse (${v.text.slice(0, 120)})`);
  const before = probes('192.0.2.10');
  await call('GET', `printer/snapshot?id=${k2}`, undefined, 'v');
  await call('GET', `printer/snapshot?id=${k2}`, undefined, 'a');
  ok(probes('192.0.2.10') === before, 'K2: weitere Abrufe fragen den Drucker nicht noch einmal (Schleuse und Zwischenspeicher)');
  const st = (await call('GET', 'status', undefined, 'a')).text;
  ok(!/Kamera K2/.test(st), 'K2: kein roter Eintrag „Kamera“ im Status');

  const m = await call('GET', `printer/snapshot?id=${mjpeg}&test=1`, undefined, 'a');
  ok(m.status === 200 && /^image\/jpeg/.test(m.headers.get('content-type')), `MJPEG unter /webcam/: Bild wie bisher (${m.status})`);
  const l = await call('GET', `printer/snapshot?id=${list}&test=1`, undefined, 'a');
  ok(l.status === 200 && /^image\/jpeg/.test(l.headers.get('content-type')), `Kameraliste mit snapshot_url: Bild wie bisher (${l.status})`);
  ok(probes('192.0.2.11') === 0 && probes('192.0.2.12') === 0, 'mit Bild: Port 8000 wird nicht angefragt');
  const k1r = await call('GET', `printer/snapshot?id=${k1}&test=1`, undefined, 'a');
  ok(k1r.status === 200 && /^image\/jpeg/.test(k1r.headers.get('content-type')), `Creality K1 (MJPEG Port 8080): Bild wie bisher (${k1r.status})`);
  const c = await call('GET', `printer/snapshot?id=${k2c}&test=1`, undefined, 'a');
  ok(c.status === 409 && c.body.live_only === true && c.body.live_url === 'http://192.0.2.13:8000/',
    `Creality K2 (Port 8080 zu, Port 8000 Live-Seite): Hinweis (${c.status} ${c.text.slice(0, 100)})`);
  const n = await call('GET', `printer/snapshot?id=${none}&test=1`, undefined, 'a');
  ok(n.status === 502 && /HTTP 404/.test(n.body.error) && !n.body.live_only, `ohne Live-Seite: Fehler wie bisher (${n.status} ${n.text.slice(0, 100)})`);
  const f = await call('GET', `printer/snapshot?id=${k2name}&test=1`, undefined, 'a');
  ok(f.status === 409 && f.body.live_only === true && f.body.live_url === 'http://192.0.2.16:8000/',
    `K2 nur am Namen erkannt, Seite antwortet 200: Hinweis (${f.status} ${f.text.slice(0, 100)})`);
  const t = await call('GET', `printer/snapshot?id=${k2tip}&test=1`, undefined, 'a');
  ok(t.status === 502 && /HTTP 404/.test(t.body.error) && t.body.error.includes('http://192.0.2.17:8000/'),
    `K2 ohne Live-Seite: Fehler mit Tipp samt Adresse für Admin (${t.status} ${t.text.slice(0, 160)})`);
  const tv = await call('GET', `printer/snapshot?id=${k2tip}`, undefined, 'v');
  ok(tv.status === 502 && !tv.text.includes('192.0.2') && !/Live-Bild am Drucker/.test(tv.text),
    `K2 ohne Live-Seite: „Nur ansehen“ sieht weder Adresse noch Tipp (${tv.text.slice(0, 120)})`);
  const st2 = (await call('GET', 'status', undefined, 'v')).body;
  const line = (st2.items || []).find((i) => i.name === 'Kamera K2 ohne Seite');
  ok(line && /Live-Bild am Drucker: http:\/\/<Drucker>:8000\/ im Browser öffnen/.test(line.text) && !line.text.includes('192.0.2'),
    `Status nennt den Tipp ohne Adresse (${line && line.text})`);
  ok(!(st2.items || []).some((i) => i.name === 'Kamera K2-Fiete'), 'K2 mit Hinweis: kein Status-Eintrag');

  // button "open live image" on tablet tile and printer page: the page asks GET printer/camera-live (same permissions as live_url)
  const ka = await call('GET', `printer/camera-live?id=${k2c}`, undefined, 'a');
  const adminSees = ka.status === 200 && ka.body.live_only === true && ka.body.live_url === 'http://192.0.2.13:8000/';
  ok(adminSees, `camera-live: Admin bekommt Hinweis und Adresse (${ka.text.slice(0, 100)})`);
  const kv = await call('GET', `printer/camera-live?id=${k2c}`, undefined, 'v');
  ok(kv.status === 200 && kv.body.live_only === true && !('live_url' in kv.body) && !kv.text.includes('192.0.2'),
    `camera-live: „Nur ansehen“ weiß es, bekommt aber keine Adresse (${kv.text.slice(0, 100)})`);
  const km = await call('GET', `printer/camera-live?id=${mjpeg}`, undefined, 'a');
  ok(km.status === 200 && km.body.live_only === false && !('live_url' in km.body), `camera-live: Drucker mit Standbild: kein Knopf (${km.text.slice(0, 80)})`);
  const kn = await call('GET', `printer/camera-live?id=${none}`, undefined, 'a');
  ok(kn.status === 200 && kn.body.live_only === false, `camera-live: Fehler ohne Live-Seite bleibt Fehler, kein Knopf (${kn.text.slice(0, 80)})`);
  const bambu = await printer('Bambu', 'bambu', '192.0.2.30');
  const kb = await call('GET', `printer/camera-live?id=${bambu}`, undefined, 'a');
  ok(kb.status === 200 && kb.body.live_only === false && probes('192.0.2.30') === 0, 'camera-live: Bambu wird nicht gefragt (kein Videostrom für einen Knopf)');
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
} finally {
  await s.stop();
}
