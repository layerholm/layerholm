// Guest gateway M4 as a real process (with --permission as in the service): file upload for wishes, instant scan via a mock clamd (NOT tested against a real clamd),
// quotas across a restart, collecting and result via the signed internal port (with the app's real client), cleanup, switches. 127.0.0.1 only.
import crypto from 'node:crypto';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { appRequest, run, sendCommand, start, sync } from './gateway-helpers.mjs';
import { EICAR, startClamdStub } from './clamd-stub.mjs';
import { createGatewayClient } from '../layerholm/lib/gateway/gateway-client.js';

const MB = 1048576;
const STRONG = 'Lila-Pinguin-Tanzt-77!';
const data = tempDir('lh-gateway-m4-');
run(data, {}, '--create-key');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
let counter = 0;

/** Binary STL with n triangles; optionally with a string in the header. */
const stl = (n = 3, head = '') => { const b = Buffer.alloc(84 + 50 * n, 1); b.write(head, 0); b.writeUInt32LE(n, 80); return b; };

/** Request to the guest port; body JSON or raw data. */
const guestTool = (s) => async (method, route, body, cookie = '', head = {}) => {
  const raw = Buffer.isBuffer(body);
  const kind = raw ? { 'Content-Type': 'application/octet-stream' } : (body !== undefined ? { 'Content-Type': 'application/json' } : {});
  const h = { 'X-Guest-Dialect': 'en2', ...kind, ...(cookie ? { Cookie: cookie } : {}), ...head };
  const r = await fetch(`${s.G}${route}`, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const text = await r.text();
  let d = {};
  try { d = JSON.parse(text); } catch { d = {}; }
  return { status: r.status, text, data: d, cookie: /gateway_session=([a-f0-9]{64})/.exec(r.headers.get('set-cookie') || '')?.[0] || '' };
};

/** Signed request of the app to the internal port. */
const appTool = (s) => appRequest(s.I, KEY);

/** Create a guest account via an invitation; returns the session cookie. */
const accountTool = (guest, command) => async (name, ext) => {
  const token = crypto.randomBytes(18).toString('base64url');
  await command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name, ext_id: ext,
    valid_until: Math.floor(Date.now() / 1000) + 3600, account_expires_at: null, permanent: 0 });
  return (await guest('POST', `/api/public/invitation/${token}`, { password: STRONG })).cookie;
};

/** Requests to a running gateway: guest port, commands and sync of the app. */
function tools(s) {
  const guest = guestTool(s);
  /** Command to the gateway via the signed internal port. */
  const command = (kind, fields = {}) => sendCommand(s.I, KEY, ++counter, kind, fields);
  return { guest: guest, runCommand: command, app: appTool(s), account: accountTool(guest, command) };
}

/**
 * Raw upload start: headers with a large length but without a body. Reports the status line and whether the gateway closes the connection.
 * @param {string} address Address of the guest port (http://host:port)
 * @param {string[]} head additional headers
 * @param {string} [target] Path with query (default: file upload of the app)
 * @param {number} [length] Value for Content-Length
 * @returns {Promise<{ status: number, closed: boolean }>}
 */
function withoutBody(address, head, target = '/api/files?name=a.stl', length = 40000000) {
  const { port } = new URL(address);
  const lineEnd = String.fromCharCode(13, 10);
  /** Status code from the first line of the response. */
  const statusFrom = (/** @type {string} */ t) => Number(t.split(' ')[1]);
  return new Promise((done) => {
    const sock = net.connect(Number(port), '127.0.0.1');
    let text = '';
    const end = setTimeout(() => { sock.destroy(); done({ status: statusFrom(text), closed: false }); }, 3000); // upper limit only: the close of the connection ends the wait
    sock.on('data', (d) => { text += d; });
    sock.on('close', () => { clearTimeout(end); done({ status: statusFrom(text), closed: true }); });
    sock.on('error', () => { /* abort by the gateway is the expected end here */ });
    sock.write([`POST ${target} HTTP/1.1`, 'Host: x', `Content-Length: ${length}`, ...head, '', ''].join(lineEnd));
  });
}

/** Files in the gateway folder (without tmp). */
const imFolder = () => (fs.existsSync(path.join(data, 'files')) ? fs.readdirSync(path.join(data, 'files')).filter((n) => n !== 'tmp').sort() : []);
/** Files in the tmp folder of the gateway. */
const imTmp = () => (fs.existsSync(path.join(data, 'files', 'tmp')) ? fs.readdirSync(path.join(data, 'files', 'tmp')) : []);

// ---- Part 1: switch off (default) ----
{
  const s = await start(data);
  if (!s.running) ok(false, `Pforte startet nicht: ${s.log()}`);
  else {
    const w = tools(s);
    const A = await w.account('Anna', 301);
    await w.app('GET', '/sync/events?since=0');
    const opt = await w.guest('GET', '/api/wishes/options', undefined, A);
    ok(opt.status === 200 && opt.data.files && opt.data.files.enabled === false, 'Vorgabe: Dateien sind aus (options.files.enabled = false)');
    const ref = (await w.guest('POST', '/api/wishes', { title: 'Holder' }, A)).data.ref;
    const out = await w.guest('POST', `/api/wishes/${ref}/file?name=a.stl`, stl(), A);
    ok(out.status === 503, 'Dateien aus: Upload wird mit 503 abgewiesen');
    ok(!fs.existsSync(path.join(data, 'files')), 'Dateien aus: kein Ordner angelegt');
  }
  await s.stop();
}

// ---- Part 2: files on, mock clamd ----
const clamd = await startClamdStub({ fileMode: 'real' });
const EXTRA = { GATEWAY_FILES: '1', GATEWAY_CLAMD: clamd.target, GATEWAY_FILE_MAX_MB: '1', GATEWAY_CLAMD_STRICT: '0' };
let s = await start(data, EXTRA);
if (!s.running) ok(false, `Pforte (Dateien an) startet nicht: ${s.log()}`);
else {
  let w = tools(s);
  const A = await w.account('Berta', 302);
  const B = await w.account('Carl', 303);
  await w.app('GET', '/sync/events?since=0'); // sign of life of the app (arises when collecting)
  const opt = await w.guest('GET', '/api/wishes/options', undefined, A);
  const od = opt.data.files;
  ok(od.enabled === true && od.instant_scan === true && od.max_mb === 1 && od.extensions.join() === '3mf,stl', 'Optionen: Dateien an, Sofortscan, Grenze, Endungen');
  const ref = (await w.guest('POST', '/api/wishes', { title: 'Holder' }, A)).data.ref;

  // Upload gut
  const model = stl(5);
  const gut = await w.guest('POST', `/api/wishes/${ref}/file?name=${encodeURIComponent('Hol der.STL')}`, model, A);
  ok(gut.status === 200 && gut.data.file.status === 'checking' && gut.data.file.text === 'Angekommen, wird geprüft', 'Upload: 200, Stand „wird geprüft“');
  ok(!/sha256|pfad|scan_status/.test(gut.text), 'Antwort an den Gast ohne Prüfsumme, Pfad und Scan-Stand');
  ok(gut.status === 200, `Upload-Antwort: ${gut.status} ${gut.text}`);
  const did = gut.data.file && gut.data.file.id;
  ok(imFolder().length === 1 && imFolder()[0] === `${did}.bin` && imTmp().length === 0,
    'Datei liegt unter ihrer Nummer, kein Rest in tmp (Temp-Datei und rename unter --permission)');
  const inside = clamd.protocol();
  ok(inside.length === 1 && inside[0].runCommand === 'zINSTREAM' && inside[0].bytes === model.length && inside[0].frameOk && !inside[0].eicar,
    'Schein-clamd bekam die Datei im INSTREAM-Verfahren, sauber');
  const wishGuest = await w.guest('GET', `/api/wishes/${ref}`, undefined, A);
  ok(wishGuest.data.file && wishGuest.data.file.id === did, 'Wunsch trägt die Datei');
  ok((await w.guest('GET', `/api/wishes/${ref}`, undefined, B)).status === 404, 'Fremder Gast sieht den Wunsch nicht');
  ok((await w.guest('DELETE', `/api/wishes/${ref}/file`, undefined, B)).status === 404, 'Fremder Gast kann die Datei nicht löschen');
  ok((await w.guest('POST', `/api/wishes/${ref}/file?name=x.stl`, stl(), B)).status === 404, 'Fremder Gast kann nicht an meinen Wunsch hochladen');

  // Protection of the upload
  /** Raw POST request with its own headers. */
  const raw = (extra, body = model, route = `/api/wishes/${ref}/file?name=a.stl`) => fetch(`${s.G}${route}`, { method: 'POST', headers: { Cookie: A, ...extra }, body });
  ok((await raw({ 'Content-Type': 'application/json' })).status === 415, 'Kein octet-stream: 415');
  ok((await raw({ 'Content-Type': 'application/octet-stream', Origin: 'https://boese.example' })).status === 403, 'Fremde Herkunft: 403');
  const withoutLogin = await fetch(`${s.G}/api/wishes/${ref}/file?name=a.stl`,
    { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: model });
  ok(withoutLogin.status === 401, 'Ohne Anmeldung: 401');
  const raw401 = await withoutBody(s.G, ['Content-Type: application/octet-stream']);
  ok(raw401.status === 401 && raw401.closed, 'Ohne Anmeldung und ohne Körper: 401, und die Pforte schließt die Verbindung sofort (hält sie nicht 30 Minuten offen)');
  const raw415 = await withoutBody(s.G, [`Cookie: ${A}`, 'Content-Type: application/json']);
  ok(raw415.status === 415 && raw415.closed, 'Falscher Inhaltstyp ohne Körper: 415, Verbindung wird geschlossen');
  ok((await w.guest('POST', `/api/wishes/${ref}/file?name=a.exe`, model, A)).status === 400, 'Endung .exe: 400');
  ok((await w.guest('POST', `/api/wishes/${ref}/file?name=a.stl`, Buffer.from('das ist kein Modell, nur Text'), A)).status === 400, 'Inhalt passt nicht zur Endung: 400');
  // headers only: the gateway answers 413 from Content-Length and closes; a client still writing the body would hit EPIPE under load
  const raw413 = await withoutBody(s.G, [`Cookie: ${A}`, 'Content-Type: application/octet-stream'], `/api/wishes/${ref}/file?name=a.stl`, MB + 10);
  ok(raw413.status === 413 && raw413.closed, 'Über der Grenze (1 MB hier): 413, Verbindung wird geschlossen');
  ok(imTmp().length === 0, 'Nach Fehlern bleiben keine Temp-Dateien');

  // Virus
  const virus = await w.guest('POST', `/api/wishes/${ref}/file?name=v.stl`, stl(2, EICAR), A);
  ok(virus.status === 422 && /Schadsoftware/.test(virus.data.error), 'Schein-Virus: 422 mit klarem Satz');
  ok(imFolder().length === 1 && imFolder()[0] === `${did}.bin`, 'Die infizierte Datei wurde nicht gespeichert, die vorige bleibt');
  const events = (await w.app('GET', '/sync/events?since=0')).data.events.map((e) => [e.kind, JSON.parse(e.payload)]);
  const vEv = events.filter(([a]) => a === 'file_virus');
  ok(vEv.length === 1 && vEv[0][1].signature === 'Eicar-Test-Signature' && vEv[0][1].ext_id === 302, 'Ereignis datei_virus für die App (Konto, Signatur)');
  ok(events.filter(([a]) => a === 'file_ready').length === 1, 'Ereignis datei_bereit nur für die gute Datei');

  // Quota 3 per wish and day: good, wrong content and virus count; further ones rejected
  const fourth = await w.guest('POST', `/api/wishes/${ref}/file?name=d.stl`, stl(), A);
  ok(fourth.status === 429 && /höchstens 3 Uploads/.test(fourth.data.error),
    'Kontingent: gute Datei, falscher Inhalt und Virus zählen je einen Upload, der vierte am Tag wird mit 429 abgewiesen');

  // the app fetches the file with the real client
  const client = createGatewayClient({ address: s.I, key: KEY });
  const info = (await client.wish(ref)).files;
  ok(Array.isArray(info) && info.length === 1 && info[0].app_status === 'open' && /^[0-9a-f]{64}$/.test(info[0].sha256),
    'Wunsch für die App trägt Dateiliste mit Prüfsumme');
  const number = info[0].id;
  const fetched = await client.file(number, 5 * MB);
  const sum = crypto.createHash('sha256').update(fetched.buf).digest('hex');
  ok(sum === info[0].sha256 && fetched.sha256 === info[0].sha256, 'Download: Bytes passen zur Prüfsumme (aus Wunsch und Kopf)');
  ok((await fetch(`${s.I}/sync/files/${number}`)).status === 401, 'Download ohne Signatur: 401');
  ok((await fetch(`${s.G}/sync/files/${number}`)).status === 404, 'Gäste-Port kennt /sync/dateien nicht');
  await client.fileResult(number, { app_status: 'rejected', reason: 'Modell beschädigt' });
  const after = (await w.guest('GET', `/api/wishes/${ref}`, undefined, A)).data.file;
  ok(after.status === 'rejected' && /Modell beschädigt/.test(after.text), 'Gast sieht „abgelehnt“ mit Grund');
  ok(!imFolder().includes(`${number}.bin`), 'Nach dem Ergebnis hat die Pforte die Bytes gelöscht');
  ok((await w.app('POST', `/sync/files/${number}/result`, { app_status: 'checked' })).status === 200, 'Ergebnis wiederholen: wirkungslos, aber 200');
  ok((await w.app('POST', '/sync/files/0123456789abcdef/result', { app_status: 'checked' })).status === 404, 'Unbekannte Datei: 404');
  ok((await w.app('POST', `/sync/files/${number}/result`, { app_status: 'open' })).status === 400, 'Schlechter Stand: 400');

  // clamd disturbed: loose files continue without instant scan (scan_status 'fehler'); the app scans
  await clamd.stop();
  const ref2 = (await w.guest('POST', '/api/wishes', { title: 'Zwei' }, A)).data.ref;
  const without = await w.guest('POST', `/api/wishes/${ref2}/file?name=z.stl`, stl(), A);
  ok(without.status === 200, 'clamd nicht erreichbar: Upload geht trotzdem durch (die App scannt)');
  const db = new DatabaseSync(path.join(data, 'gateway.db'), { readOnly: true });
  ok(db.prepare('SELECT scan_status FROM files WHERE id = ?').get(without.data.file.id).scan_status === 'error', 'scan_status „fehler“ vermerkt');
  db.close();

  // Restart: counters are in the database, not in memory
  await s.stop();
  const clamd2 = await startClamdStub({ fileMode: 'real' });
  s = await start(data, { ...EXTRA, GATEWAY_CLAMD: clamd2.target });
  w = tools(s);
  await w.app('GET', '/sync/events?since=0');
  const A2 = (await w.guest('POST', '/api/auth/login', { name: 'Berta', password: STRONG })).cookie || A;
  const again = await w.guest('POST', `/api/wishes/${ref}/file?name=e.stl`, stl(), A2);
  ok(again.status === 429 && /höchstens 3 Uploads/.test(again.data.error), 'Nach Neustart der Pforte gilt das Tageskontingent weiter (429)');
  await clamd2.stop();

  // Strict: without a reachable clamd nothing is accepted
  await s.stop();
  s = await start(data, { ...EXTRA, GATEWAY_CLAMD: 'tcp:127.0.0.1:9', GATEWAY_CLAMD_STRICT: '1' });
  w = tools(s);
  await w.app('GET', '/sync/events?since=0');
  const A3 = (await w.guest('POST', '/api/auth/login', { name: 'Berta', password: STRONG })).cookie || A;
  const ref3 = (await w.guest('POST', '/api/wishes', { title: 'Drei' }, A3)).data.ref;
  const strict = await w.guest('POST', `/api/wishes/${ref3}/file?name=s.stl`, stl(), A3);
  ok(strict.status === 503 && /Virenprüfung/.test(strict.data.error), 'GATEWAY_CLAMD_STRICT: ohne clamd 503, nichts gespeichert');
  ok(!/Trace|node:internal|at .*\.js:\d+/.test(s.log()), 'Kein Absturz und keine Einzelheiten im Protokoll');
}
await s.stop();
