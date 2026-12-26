// Guest gateway M4, app side (lib/gateway/gateway-files.js): the app against a real gateway with a mock clamd (NOT tested against a real clamd).
// A guest uploads a model, the app fetches it, checks the checksum and the model, puts it into quarantine, scans it itself
// and reports the result back; the guest sees "checked" or "rejected". With counter-checks
// (app feature off, file on the wish instead of loose, invalid model, mock virus).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { client, setFeatures, ok, startServer, tempDir, waitUntil } from './helpers.mjs';
import { EICAR, startClamdStub } from './clamd-stub.mjs';
import { run, start, syncRounds } from './gateway-helpers.mjs';

const data = tempDir('lh-gateway-m4app-');
run(data, {}, '--create-key');
const KEY_FILE = `${data}/sync-key.json`;
const PW = 'Lila-Pinguin-Tanzt-77!';
const clamd = await startClamdStub({ fileMode: 'real' });
const gateway = await start(data, { GATEWAY_FILES: '1', GATEWAY_CLAMD: clamd.target });
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: KEY_FILE, GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H);

/** STL with n triangles. */
const stl = (n = 4) => { const b = Buffer.alloc(84 + 50 * n, 1); b.writeUInt32LE(n, 80); return b; };
/** Mock 3MF: a ZIP for the gateway (header and end), not a valid model for the app. */
const wrongThreeMf = () => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(100, 9), Buffer.from([0x50, 0x4b, 5, 6]), Buffer.alloc(18)]);

/** Headers for a request to the guest port (kind of body, session cookie). */
function guestHead(body, cookie) {
  const head = { 'X-Guest-Dialect': 'en2' };
  if (Buffer.isBuffer(body)) head['Content-Type'] = 'application/octet-stream';
  else if (body) head['Content-Type'] = 'application/json';
  if (cookie) head.cookie = cookie;
  return head;
}

/** Request to the guest port of the gateway (JSON or raw data). */
async function guest(method, route, body, cookie = '') {
  const bodyText = Buffer.isBuffer(body) ? body : body && JSON.stringify(body);
  const r = await fetch(`${gateway.G}${route}`, { method: method, headers: guestHead(body, cookie), body: bodyText });
  const text = await r.text();
  const newCookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { status: r.status, data: text.startsWith('{') ? JSON.parse(text) : {}, cookie: newCookie };
}

/** Invite a guest and log in. */
async function guestAccount(name) {
  const invitation = await call('POST', 'gateway/guests', { name, permanent: true });
  const token = invitation.body.path.slice(3);
  const login = await guest('POST', `/api/public/invitation/${token}`, { password: PW });
  return { id: invitation.body.guest.user_id, cookie: login.cookie };
}

/** Wish in the app (admin's list). */
const appWish = async (title) => {
  const list = (await call('GET', 'wishes')).body.items || [];
  return list.find((w) => w.title === title);
};
/** File of the wish at the guest in the gateway. */
const gatewayFile = async (cookie, ref) => (await guest('GET', `/api/wishes/${ref}`, undefined, cookie)).data.file;
/** Waits until the condition holds (10 s). */
const until = (f) => waitUntil(f, 10000, 150);
/** Files in the gateway folder (without tmp). */
const imFolder = () => (fs.existsSync(path.join(data, 'files')) ? fs.readdirSync(path.join(data, 'files')).filter((n) => n !== 'tmp') : []);

if (!gateway.running || !app.isReady) ok(false, `Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { guest_gateway: true, wishes: true });
  ok(await until(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
  const anna = await guestAccount('Anna');

  // ---- Counter-check: app feature off (default): the file stays "being checked" in the gateway ----
  const ref1 = (await guest('POST', '/api/wishes', { title: 'Vase' }, anna.cookie)).data.ref;
  const high = await guest('POST', `/api/wishes/${ref1}/file?name=Vase.stl`, stl(), anna.cookie);
  ok(high.status === 200 && high.data.file.status === 'checking', 'Upload zum Wunsch: „wird geprüft“');
  ok(await until(async () => !!(await appWish('Vase'))), 'Der Wunsch kommt in die App');
  await syncRounds(call);
  const out = await appWish('Vase');
  ok(!out.file_name && (await gatewayFile(anna.cookie, ref1)).status === 'checking' && imFolder().length === 1,
    'Funktion „gastpforte_dateien“ aus: die App holt nichts, die Datei wartet in der Pforte');

  // ---- Feature on: the file follows ----
  await setFeatures(call, { guest_gateway_files: true });
  ok(await until(async () => (await gatewayFile(anna.cookie, ref1)).status === 'checked'), 'Funktion an: der Gast sieht „geprüft“');
  const vase = await appWish('Vase');
  ok(vase.file_name === 'Vase.stl' && vase.file_kind === 'stl' && vase.file_size === stl().length, 'App: Datei am Wunsch (Name, Art, Größe)');
  ok(['clean', 'unchecked', 'error'].includes(vase.file_state), `App: Scan-Stand gesetzt (${vase.file_state})`);
  ok(fs.existsSync(path.join(app.data, 'quarantine', String(vase.id), 'Vase.stl')), 'App: die Datei liegt in der Quarantäne');
  ok(imFolder().length === 0, 'Die Pforte hat ihre Bytes nach dem Ergebnis gelöscht');
  ok(!/sha256|pfad/.test(JSON.stringify(await gatewayFile(anna.cookie, ref1))), 'Gast sieht keine Prüfsumme');

  // ---- loose file, attached on submit ----
  const loose = await guest('POST', '/api/files?name=Holder.stl', stl(6), anna.cookie);
  ok(loose.status === 200, 'Lose Datei hochgeladen');
  const fresh = await guest('POST', '/api/wishes', { title: 'Holder', file_id: loose.data.file.id }, anna.cookie);
  ok(fresh.status === 200 || fresh.status === 201, 'Wunsch mit angehängter Datei abgeschickt');
  ok(await until(async () => (await gatewayFile(anna.cookie, fresh.data.ref))?.status === 'checked'), 'Lose Datei: Gast sieht „geprüft“');
  ok((await appWish('Holder')).file_name === 'Holder.stl', 'App: Holder.stl am Wunsch „Holder“');

  // ---- model that the app rejects (a ZIP for the gateway) ----
  const ref3 = (await guest('POST', '/api/wishes', { title: 'Kaputt' }, anna.cookie)).data.ref;
  const broken = await guest('POST', `/api/wishes/${ref3}/file?name=Broken.3mf`, wrongThreeMf(), anna.cookie);
  ok(broken.status === 200, 'Pforte nimmt die Schein-3MF an (Kopf und Ende eines ZIP)');
  ok(await until(async () => (await gatewayFile(anna.cookie, ref3))?.status === 'rejected'), 'App prüft das Modell und lehnt ab: der Gast sieht „abgelehnt“');
  const rejected = await gatewayFile(anna.cookie, ref3);
  ok(/Abgelehnt: .+/.test(rejected.text) && rejected.reason, `Gast bekommt einen Grund (${rejected.text})`);
  ok(!(await appWish('Kaputt')).file_name, 'App: abgelehnte Datei liegt nicht am Wunsch');

  // ---- late event for an already accepted wish: the file is rejected, the app file stays untouched ----
  await setFeatures(call, { guest_gateway_files: false });
  const ref5 = (await guest('POST', '/api/wishes', { title: 'Spaet' }, anna.cookie)).data.ref;
  await guest('POST', `/api/wishes/${ref5}/file?name=Late.stl`, stl(3), anna.cookie);
  ok(await until(async () => !!(await appWish('Spaet'))), 'Der Wunsch „Spaet“ kommt in die App');
  const late = await appWish('Spaet');
  await call('PUT', `wishes/${late.id}`, { status: 'accepted' });
  await setFeatures(call, { guest_gateway_files: true });
  ok(await until(async () => (await gatewayFile(anna.cookie, ref5))?.status === 'rejected'), 'Angenommener Wunsch: die Datei wird abgelehnt gemeldet');
  ok(!(await appWish('Spaet')).file_name && !fs.existsSync(path.join(app.data, 'quarantine', String(late.id))), 'App: keine Datei am angenommenen Wunsch');

  // ---- mock virus: the gateway already rejects, the app never sees a file ----
  const ref4 = (await guest('POST', '/api/wishes', { title: 'Virus' }, anna.cookie)).data.ref;
  const b = stl(2);
  b.write(EICAR, 0);
  const virus = await guest('POST', `/api/wishes/${ref4}/file?name=Virus.stl`, b, anna.cookie);
  ok(virus.status === 422, 'Schein-Virus: die Pforte weist ab (422)');
  await syncRounds(call);
  ok(!(await appWish('Virus')).file_name && imFolder().length === 0, 'App und Pforte haben keine Datei zum Virus');
  ok(!/Trace|node:internal/.test(app.log() + gateway.log()), 'Kein Absturz in den Protokollen');
}
await app.stop?.();
await gateway.stop();
await clamd.stop();
