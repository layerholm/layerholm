// The line between app and gateway misbehaves: both run for real, a proxy on 127.0.0.1 stands between them. All 11 kinds of events are written by the
// gateway and read by the app while every event arrives twice and in reverse order; answers break off, acknowledgements get lost, one side restarts.
// Nothing may be lost or happen twice, and the app names the reason in German. The guest files run against a mock clamd (NOT a real one).
import http from 'node:http';
import { client, setFeatures, ok, startServer, tempDir, waitUntil } from './helpers.mjs';
import { EICAR, startClamdStub } from './clamd-stub.mjs';
import { guestInvite, guestPort, run, start, syncRounds } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';

const PW = 'Lila-Pinguin-Tanzt-77!';
const data = tempDir('lh-gateway-line-');
run(data, {}, '--create-key');
const clamd = await startClamdStub({ fileMode: 'real' });
const GATEWAY_ENV = { GATEWAY_FILES: '1', GATEWAY_CLAMD: clamd.target };
let gateway = await start(data, GATEWAY_ENV);

/** What the proxy does to the line: 'pass', 'hold' (no events), 'cut' (answer breaks off), 'page' (a web page instead), 'lose' (acknowledgement answer lost). */
const line = { mode: 'pass', twist: false, kinds: new Set(), broken: 0, lost: 0 };

/** Answer of the gateway, changed on the way: every event twice and in reverse order. */
function twisted(body) {
  const answer = JSON.parse(body.toString('utf8'));
  for (const e of answer.events) line.kinds.add(e.kind);
  if (line.twist) answer.events = [...answer.events, ...answer.events].reverse();
  return Buffer.from(JSON.stringify(answer));
}

/** Send the answer of the gateway on to the app, as the current mode says. */
function deliver(req, res, status, headers, body) {
  const events = req.url.startsWith('/sync/events');
  if (req.url.startsWith('/sync/command') && line.mode === 'lose-command') { line.lost += 1; return res.destroy(); }
  if (req.url.startsWith('/sync/ack') && line.mode === 'lose') { line.lost += 1; return res.destroy(); }
  const out = events && status === 200 ? twisted(body) : body;
  res.writeHead(status, { ...headers, 'content-length': String(out.length) });
  if (events && line.mode === 'cut') { line.broken += 1; return res.write(out.subarray(0, Math.floor(out.length / 2)), () => res.destroy()); }
  return res.end(out);
}

const proxy = http.createServer((req, res) => {
  const events = req.url.startsWith('/sync/events');
  if (events && line.mode === 'hold') return res.writeHead(503).end('{}');
  if (events && line.mode === 'page') { line.broken += 1; return res.writeHead(200, { 'content-type': 'text/html' }).end('<html>Wartung</html>'); }
  // no pooled upstream socket: the gateway closes idle ones after 5 s, a reuse at that moment would break a command the test never meant to break
  const up = http.request(new URL(req.url, gateway.I), { method: req.method, headers: req.headers, agent: false }, (r) => {
    const parts = [];
    r.on('data', (d) => parts.push(d));
    r.on('end', () => deliver(req, res, r.statusCode, r.headers, Buffer.concat(parts)));
  });
  up.on('error', () => res.destroy());
  req.pipe(up);
  return undefined;
});
// the same for the other leg: the proxy does not close idle sockets of the app
proxy.keepAliveTimeout = 60000;
await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));

const env = { GATEWAY_URL: `http://127.0.0.1:${proxy.address().port}`, GATEWAY_KEY_FILE: `${data}/sync-key.json`, GATEWAY_INTERVAL_MS: '200' };
let app = await startServer({ env, keepData: false });
const call = client(app.H);
/** Request to the guest port (the gateway may have been restarted). */
const guest = (...a) => guestPort(gateway.G)(...a);
/** Raw upload to a wish. */
const upload = async (cookie, ref, name, bytes) => (await fetch(`${gateway.G}/api/wishes/${ref}/file?name=${name}`, {
  method: 'POST', headers: { 'X-Guest-Dialect': 'en2', 'Content-Type': 'application/octet-stream', cookie }, body: bytes })).status;
/** STL with n triangles. */
const stl = (n) => { const b = Buffer.alloc(84 + 50 * n, 1); b.writeUInt32LE(n, 80); return b; };
/** STL that the mock clamd takes for a virus. */
const virus = () => { const b = stl(2); b.write(EICAR, 0); return b; };
/** Wait for a condition (30 s). */
const until = (f) => waitUntil(f, 30000, 150);
/** Wishes of the app. */
const wishes = async () => (await call('GET', 'wishes')).body.items || [];
/** Wish of the app by title. */
const appWish = async (title) => (await wishes()).find((w) => w.title === title);
/** Wish as the guest sees it. */
const gatewayWish = async (cookie, ref) => (await guest('GET', `/api/wishes/${ref}`, undefined, cookie)).data;
/** Gateway status of the app. */
const status = async () => (await call('GET', 'gateway/status')).body;
/** Guest list of the app. */
const guests = async () => (await call('GET', 'gateway/guests')).body.guests || [];
/** How often a text stands in the app log. */
const count = (text) => app.log().split(text).length - 1;
/** Hold the events back, do something, let them through twisted, and wait until the app has taken them all. */
async function heldAndTwisted(act) {
  line.mode = 'hold';
  await act();
  line.twist = true;
  line.mode = 'pass';
  await syncRounds(call);
  line.twist = false;
}

/** What the guests do while the events are held back: account, wishes, message, files, deletion. */
async function guestsAct({ anna, cara, invited }) {
  let ref = '';
  await heldAndTwisted(async () => {
    await guest('POST', `/api/public/invitation/${invited.body.path.slice(3)}`, { password: PW });
    ref = (await guest('POST', '/api/wishes', { title: 'Vase' }, anna.cookie)).data.ref;
    await guest('POST', `/api/wishes/${ref}/message`, { text: 'Bitte in Glanz' }, anna.cookie);
    await guest('PUT', `/api/wishes/${ref}`, { title: 'Vase groß', quantity: 3 }, anna.cookie);
    ok(await upload(anna.cookie, ref, 'Vase.stl', stl(4)) === 200, 'Anna lädt ein Modell hoch');
    const gone = (await guest('POST', '/api/wishes', { title: 'Dose' }, anna.cookie)).data.ref;
    await guest('POST', `/api/wishes/${gone}/withdraw`, {}, anna.cookie);
    ok(await upload(anna.cookie, ref, 'Virus.stl', virus()) === 422, 'Die Pforte weist den Schein-Virus ab');
    await guest('POST', '/api/auth/delete-account', { password: PW }, cara.cookie);
  });
  return ref;
}

/** Accounts, wishes and files: everything arrives once. */
async function accounts() {
  const anna = await guestInvite(call, guest, 'Anna');
  const cara = await guestInvite(call, guest, 'Cara');
  const invited = await call('POST', 'gateway/guests', { name: 'Bob', permanent: true });
  const ref = await guestsAct({ anna, cara, invited });
  const list = await wishes();
  ok(list.filter((w) => w.title === 'Vase groß').length === 1 && !list.some((w) => w.title === 'Vase'), 'Der Wunsch kommt einmal an, mit der letzten Änderung');
  const vase = await appWish('Vase groß');
  ok(vase.qty === 3 && vase.messages.filter((n) => n.text === 'Bitte in Glanz').length === 1, 'Die Nachricht steht einmal im Verlauf');
  ok(list.filter((w) => w.title === 'Dose').length === 1 && (await appWish('Dose')).status === 'withdrawn', 'Zurückgezogen, bevor die App ihn sah: er kommt als zurückgezogen an');
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).file?.status === 'checked'), 'Das Modell ist genau einmal geprüft');
  const known = await guests();
  ok(known.find((g) => g.name === 'Bob')?.state === 'active', 'Bobs Konto gilt als angelegt');
  ok(!known.some((g) => g.name === 'Cara'), 'Caras selbst gelöschtes Konto ist in der App weg');
  ok(count('ein Gast hat sein Konto im Gast-Zugang gelöscht') === 1, 'Die Löschung steht einmal im Protokoll');
  ok(count('Virus in einem Gast-Upload:') === 1, 'Der doppelt zugestellte Virusfund steht einmal im Protokoll');
  return { anna, ref, id: vase.id };
}

/** Reset link redeemed and password changed. */
async function resetAndPassword({ anna }) {
  const reset = await call('POST', `gateway/guests/${anna.id}/reset-link`, {});
  ok(reset.status === 200 || reset.status === 201, `Reset-Link erzeugt (${JSON.stringify(reset.body)})`);
  await heldAndTwisted(async () => {
    const r = await guest('POST', `/api/public/reset/${reset.body.token}`, { password: `${PW}neu` });
    anna.cookie = r.cookie || (await guest('POST', '/api/auth/login', { name: 'Anna', password: `${PW}neu` })).cookie;
    await guest('POST', '/api/auth/password', { old_password: `${PW}neu`, new_password: `${PW}neuer` }, anna.cookie);
  });
  ok(count(`Zugang von Gast ${anna.id} zurückgesetzt`) === 1, 'Das Einlösen steht einmal im Protokoll');
  ok((await guests()).find((g) => g.name === 'Anna')?.state === 'active', 'Annas Konto bleibt aktiv');
}

/** Appointment proposed by the guest; checks the kinds seen. */
async function appointment({ anna, ref, id }) {
  await call('POST', `wishes/${id}/plan`);
  await call('PUT', `wishes/${id}`, { status: 'printed' });
  await call('PUT', `gateway/wish/${id}/pickup`, { ready_for_pickup: true });
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).appointment_possible === true), 'Der Gast kann einen Termin vorschlagen');
  await heldAndTwisted(async () => {
    ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: localDay(1), time: '09:15' }, anna.cookie)).status === 200, 'Anna schlägt einen Termin vor');
  });
  const pickup = (await call('GET', `gateway/wish/${id}/pickup`)).body;
  ok(pickup.appointment?.by === 'guest' && pickup.appointment.time === '09:15', 'Der Vorschlag kommt in der App an');
  ok(['account_created', 'account_changed', 'account_deleted', 'account_reset', 'file_virus', 'file_ready', 'wish_new', 'wish_changed', 'wish_withdrawn',
    'message_new', 'appointment_guest'].every((k) => line.kinds.has(k)), `Alle 11 Ereignisse liefen über die Leitung (${[...line.kinds].sort()})`);
}

/** One wish of the guest through a line in the given state; returns what the app showed as reason. */
async function broken(anna, mode, title, reason) {
  line.mode = mode;
  const before = line.broken;
  await guest('POST', '/api/wishes', { title }, anna.cookie);
  ok(await until(async () => line.broken > before && reason.test((await status()).last_error)),
    `${mode}: die App nennt den Grund auf Deutsch (${(await status()).last_error})`);
  ok(!(await appWish(title)), `${mode}: nichts halb übernommen`);
  line.mode = 'pass';
  ok(await until(async () => !!(await appWish(title))), `${mode}: danach kommt der Wunsch an`);
  await syncRounds(call);
  ok((await wishes()).filter((w) => w.title === title).length === 1, `${mode}: und zwar einmal`);
}

/** Broken answers and a lost acknowledgement. */
async function faults({ anna }) {
  await broken(anna, 'cut', 'Schale', /^Die Antwort des Gast-Zugangs brach mitten in der Übertragung ab/);
  await broken(anna, 'page', 'Teller', /^Antwort des Gast-Zugangs ungültig/);
  line.mode = 'lose';
  await guest('POST', '/api/wishes', { title: 'Tasse' }, anna.cookie);
  ok(await until(async () => line.lost >= 1 && !!(await appWish('Tasse'))), 'Die Antwort auf die Bestätigung geht verloren');
  line.mode = 'pass';
  await syncRounds(call);
  ok((await wishes()).filter((w) => w.title === 'Tasse').length === 1, 'Ohne angekommene Bestätigung: der Wunsch steht einmal da');
}

/** The answer to a command gets lost: the admin reads why, no guest is left over, the same name can be invited again. */
async function lostCommand() {
  line.mode = 'lose-command';
  const r = await call('POST', 'gateway/guests', { name: 'Dora', permanent: true });
  const lost = /^Der Gast-Zugang hat den Befehl nicht angenommen: Adresse .* nicht erreichbar/;
  ok(r.status === 502 && lost.test(r.body.error), `Verlorene Antwort auf die Einladung (${r.status} ${r.body.error})`);
  ok(!(await guests()).some((g) => g.name === 'Dora'), 'Kein halber Gast bleibt zurück');
  line.mode = 'pass';
  const again = await call('POST', 'gateway/guests', { name: 'Dora', permanent: true });
  ok(!!again.body.path, `Derselbe Name lässt sich danach einladen (${again.status} ${again.body.error || ''})`);
}

/** Restart of the app and of the gateway with events waiting. */
async function restarts({ anna }) {
  line.mode = 'hold';
  await guest('POST', '/api/wishes', { title: 'Haken' }, anna.cookie);
  app = await app.restartServer();
  line.mode = 'pass';
  await call('POST', 'auth/login', { name: 'chef', password: 'admin-password-1234' });
  ok(await until(async () => !!(await appWish('Haken'))), 'Neustart der App: der wartende Wunsch kommt an');
  line.mode = 'hold';
  await guest('POST', '/api/wishes', { title: 'Knauf' }, anna.cookie);
  await gateway.stop();
  line.mode = 'pass';
  ok(await until(async () => /nicht erreichbar|502|abgebrochen|brach/.test((await status()).last_error)), `Pforte aus: die App nennt den Grund (${(await status()).last_error})`);
  gateway = await start(data, GATEWAY_ENV);
  ok(await until(async () => !!(await appWish('Knauf'))), 'Neustart der Pforte: der wartende Wunsch kommt an');
  await syncRounds(call);
  const titles = (await wishes()).map((w) => w.title);
  ok(['Haken', 'Knauf'].every((t) => titles.filter((x) => x === t).length === 1), 'Beide genau einmal');
}

try {
  if (!gateway.running || !app.isReady) ok(false, `Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
  else {
    await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    await setFeatures(call, { guest_gateway: true, wishes: true, guest_gateway_files: true, guest_gateway_reset: true, guest_gateway_pickup: true });
    ok(await until(async () => (await status()).connected === true), 'Pforte verbunden');
    const s = await accounts();
    await resetAndPassword(s);
    await appointment(s);
    await faults(s);
    await lostCommand();
    await restarts(s);
  }
} finally {
  await app.stop();
  await gateway.stop();
  await clamd.stop();
  proxy.closeAllConnections();
  proxy.close();
}
