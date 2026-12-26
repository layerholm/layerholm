// Guest gateway M2, app side against a real gateway: invitation, polling at the interval, encrypted capsule (E7), commands (block, unblock,
// extend, delete), switch off = no network access, counter-checks (wrong key, modified capsule, error before the acknowledgement).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ok, tempDir, waitUntil } from './helpers.mjs';
import { run, start } from './gateway-helpers.mjs';
import { createGatewayCollector, createGatewayClient, foreignText, capsuleDecrypt, capsuleEncrypt, checkEvent } from '../layerholm/lib/gateway/gateway-client.js';
import { PROTOCOL_LATEST } from '../layerholm/shared/protocol.js';
import { createGatewayLink, checkCapsuleAccount } from '../layerholm/lib/gateway/gateway-link.js';
import { startGuestGateway } from '../layerholm/lib/gateway/gateway-start.js';

const data = tempDir('lh-gateway-app-');
const appDir = tempDir('lh-app-data-');
run(data, {}, '--create-key');
const KEY_FILE = path.join(data, 'sync-key.json');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(KEY_FILE, 'utf8')).key, 'hex');
const STRONG = 'Lila-Pinguin-Tanzt-77!';
/** Now in seconds. */
const NOW = () => Math.floor(Date.now() / 1000);
const s = await start(data);

/**
 * Wait briefly.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function pause(ms) {
  return new Promise((done) => { setTimeout(done, ms); });
}

/**
 * Function that always returns the same value.
 * @param {unknown} value
 * @returns {() => unknown}
 */
function always(value) {
  /** The fixed value. @returns {unknown} */
  return function fixedValue() {
    return value;
  };
}

/** Request to the guest port. */
async function guest(route, body) {
  const r = await fetch(`${s.G}${route}`, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), 'X-Guest-Dialect': 'en2' },
    body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  return { status: r.status, data: t.startsWith('{') ? JSON.parse(t) : {} };
}

if (!s.running) ok(false, `Pforte startet nicht: ${s.log()}`);
else {
  const client = createGatewayClient({ address: s.I, key: KEY });
  const link = createGatewayLink({ dir: appDir, client });
  const collector = createGatewayCollector({ client, handleEvent: link.handleEvent });

  // ---- Invitation and collecting ----
  const { token } = await link.commands.invitation({ name: 'Anna', extId: 501, validUntil: NOW() + 3600 });
  ok((await guest(`/api/public/invitation/${token}`)).data.name === 'Anna', 'Einladung der App gilt in der Pforte (nur der Hash wurde übertragen)');
  const created = await guest(`/api/public/invitation/${token}`, { password: STRONG });
  ok(created.status === 200, 'Gast löst die Einladung ein');
  ok(await collector.once() >= 1, 'Abholer holt das Ereignis „konto_angelegt“');
  const list = link.accounts();
  ok(list.length === 1 && list[0].ext_id === 501 && list[0].name === 'Anna', 'App kennt das Konto samt Nummer');
  ok(await collector.once() === 0, 'zweiter Durchgang: nichts Neues (quittiert)');

  // ---- Capsule (E7) ----
  const rawCapsules = fs.readFileSync(path.join(appDir, 'gateway-capsules.json'), 'utf8');
  ok(!/scrypt\$/.test(rawCapsules) && !rawCapsules.includes(STRONG), 'Kapsel-Datei enthält keinen Hash im Klartext');
  const content = link.capsuleFor(list[0].account_id);
  ok(String(content.pass_hash).startsWith('scrypt$'), 'entschlüsselt: Hash vorhanden');
  const key = fs.readFileSync(path.join(appDir, 'gateway-capsule.key'), 'utf8').trim();
  const k = rawCapsules.match(/"capsule":"([^"]+)"/)[1];
  const keyBuf = Buffer.from(key, 'hex');
  const foreign = Buffer.alloc(32, 7);
  let error = false;
  try { capsuleDecrypt(k, foreign); } catch { error = true; }
  ok(error, 'Gegenprobe: falscher Schlüssel entschlüsselt nicht');
  error = false;
  // a character in the middle: the last base64 character can carry only padding bits, then the bytes stay the same (flaky before)
  const middle = Math.floor(k.length / 2);
  try { capsuleDecrypt(k.slice(0, middle) + (k[middle] === 'A' ? 'B' : 'A') + k.slice(middle + 1), keyBuf); } catch { error = true; }
  ok(error, 'Gegenprobe: veränderte Kapsel wird erkannt');
  ok(capsuleEncrypt({ a: 1 }, keyBuf) !== capsuleEncrypt({ a: 1 }, keyBuf), 'jede Kapsel hat eigene Zufallswerte');
  /** Read the capsule key from the file. */
  function keyRead() {
    return fs.readFileSync(path.join(appDir, 'gateway-capsule.key'), 'utf8').trim();
  }
  createGatewayLink({ dir: appDir, client });
  ok(keyRead() === key, 'Schlüsseldatei wird nie überschrieben');

  // ---- commands ----
  await link.commands.block(501);
  ok((await guest('/api/auth/login', { name: 'Anna', password: STRONG })).status !== 200, 'gesperrt: Anmeldung scheitert');
  await link.commands.release(501);
  ok((await guest('/api/auth/login', { name: 'Anna', password: STRONG })).status === 200, 'freigegeben: Anmeldung klappt wieder');
  await link.commands.extend(501, NOW() - 5);
  ok((await guest('/api/auth/login', { name: 'Anna', password: STRONG })).status !== 200, 'Frist abgelaufen: Anmeldung scheitert');
  await link.commands.extend(501, NOW() + 3600);
  ok((await guest('/api/auth/login', { name: 'Anna', password: STRONG })).status === 200, 'verlängert: Anmeldung klappt');
  await link.commands.purge(501);
  ok(link.accounts().length === 0 && (await guest('/api/auth/login', { name: 'Anna', password: STRONG })).status !== 200, 'gelöscht: weg in App und Pforte');
  await collector.once();
  ok(link.accounts().length === 0, 'Ereignis „konto_geloescht“ lässt die App unverändert');
  const capsuleFile = path.join(appDir, 'gateway-capsules.json');
  ok(!fs.readFileSync(capsuleFile, 'utf8').includes('Anna') && !fs.existsSync(`${capsuleFile}.tmp`), 
    'c10-02: nach dem Löschen steht der Klarname nicht mehr in der Kapsel-Datei der App');

  // ---- counter-checks ----
  const wrongKey = createGatewayClient({ address: s.I, key: Buffer.alloc(32, 9) });
  let rejected = false;
  try { await wrongKey.events(0); } catch (e) { rejected = /401/.test(e.message); }
  ok(rejected, 'falscher Schlüssel: Pforte lehnt mit 401 ab');
  let failed = 0;
  for (const a of ['http://u:p@127.0.0.1:1', 'ftp://127.0.0.1', 'http://127.0.0.1:1/pfad']) {
    try { createGatewayClient({ address: a, key: KEY }); } catch { failed++; }
  }
  ok(failed === 3, 'ungültige Adressen werden abgelehnt');
  const bidi = String.fromCharCode(0x202e);
  const sauber = foreignText(`a${String.fromCharCode(0)}b${bidi}c\n`);
  ok(sauber === 'a b c' && foreignText('x'.repeat(999)).length === 200, 'Fremdtext: Steuerzeichen (auch Umkehr der Schreibrichtung) raus, Länge begrenzt');

  // a gateway that redirects or delivers too much is not obeyed (SEC: answers of the gateway are foreign)
  const valid = JSON.stringify({ protocol: PROTOCOL_LATEST, events: [], until_seq: 0, open: 0 });
  const foreignService = http.createServer((req, res) => {
    if (/(seit|since)=7$/.test(req.url)) res.end(valid.replace(`"protocol":${PROTOCOL_LATEST}`, '"protocol":99'));
    else if (/^\/sync\/events/.test(req.url)) { res.writeHead(302, { Location: '/target' }); res.end(); }
    else res.end(req.url === '/target' ? valid : 'x'.repeat(1048577));
  });
  await new Promise((done) => { foreignService.listen(0, '127.0.0.1', done); });
  const foreignClient = createGatewayClient({ address: `http://127.0.0.1:${foreignService.address().port}`, key: KEY });
  let forwarded = 'nein';
  try { await foreignClient.events(0); } catch (e) { forwarded = String(e.message); }
  let tooLarge = 'nein';
  try { await foreignClient.capsule(); } catch (e) { tooLarge = String(e.message); }
  let foreignLog = 'nein';
  try { await foreignClient.events(7); } catch (e) { foreignLog = String(e.message); }
  foreignService.close();
  ok(/Versionen/.test(foreignLog), 'andere Protokollversion der Pforte: Meldung statt stiller Verarbeitung');
  ok(forwarded !== 'nein', 'Weiterleitung der Pforte wird nicht befolgt (das Ziel hätte eine gültige Antwort geliefert)');
  ok(/zu groß/.test(tooLarge), 'zu große Antwort der Pforte wird abgelehnt');
  let bad = 0;
  const broken = [null, { seq: 0, kind: 'x', payload: '{}' }, { seq: 1, kind: 'X;DROP', payload: '{}' }, { seq: 1, kind: 'ok', payload: '[]' },
    { seq: 1, kind: 'ok', payload: 'x'.repeat(5000) }];
  for (const z of broken) {
    try { checkEvent(z); } catch { bad++; }
  }
  ok(bad === 5, 'ungültige Ereignisse werden abgelehnt');

  // error during processing: no acknowledgement, the event comes again
  const { token: t2 } = await link.commands.invitation({ name: 'Ben', extId: 502, validUntil: NOW() + 3600 });
  await guest(`/api/public/invitation/${t2}`, { password: STRONG });
  let shouldThrow = true;
  const seen = [];
  /** Processing that remembers every event and fails as long as "shouldThrow" applies. */
  async function rememberAndThrow(e) {
    seen.push(e.seq);
    if (shouldThrow) throw new Error('broken');
  }
  const a2 = createGatewayCollector({ client, handleEvent: rememberAndThrow });
  let fell = false;
  try { await a2.once(); } catch { fell = true; }
  shouldThrow = false;
  ok(fell && a2.status().errors === 1, 'Verarbeitung scheitert: Fehler im Status');
  ok(await a2.once() >= 1 && seen.length >= 2 && seen[0] === seen[1], 'Ereignis kommt nach dem Fehler erneut (nichts geht verloren)');

  // ---- Switch off / not set up ----
  ok(startGuestGateway({ env: {}, dataDir: appDir, featOn: always(true) }) === null, 'ohne GATEWAY_URL: nichts startet');
  let callLog = 0;
  /** Processing without effect. */
  async function nothingDo() {
    callLog += 0;
  }
  /** Client stub that only counts the requests. */
  async function countingQuery() {
    callLog++;
    return { events: [], until_seq: 0, open: 0 };
  }
  const a3 = createGatewayCollector({ client: { events: countingQuery }, handleEvent: nothingDo });
  ok(await a3.once() === 0 && callLog === 1, 'Abholer arbeitet je Aufruf einmal');
  const keyFile = path.join(appDir, 'k.json');
  fs.writeFileSync(keyFile, JSON.stringify({ version: 1, key: KEY.toString('hex') }));
  let an = false;
  /** Current state of the feature switch. */
  function switchState() {
    return an;
  }
  const service = startGuestGateway({ env: { GATEWAY_URL: s.I, GATEWAY_KEY_FILE: keyFile }, dataDir: appDir, featOn: switchState, intervalMs: 40, log: always(undefined) });
  await pause(200); // five intervals: with the feature off nothing may be fetched, and there is no event for "not fetched"
  ok(service && service.collector.status().lastSync === null, 'Funktion aus: kein Abholen trotz Einrichtung');
  an = true;
  await waitUntil(() => service && service.collector.status().lastSync !== null);
  ok(service && service.collector.status().lastSync !== null, 'Funktion an: Abholen läuft im Takt');
  service?.stop();
  ok(!fs.readFileSync(path.join(appDir, 'gateway-capsules.json'), 'utf8').includes('scrypt$'), 'auch nach dem Takt: keine Klartext-Hashes auf der Platte');

  // ---- Audit run 10: reading with a limit, invalid events, rebuild, capsule shape, plain text ----
  // a1b-1: a gateway that sends data endlessly does not fill the app's memory: the limit already applies while reading
  let sent = 0;
  let connectionShut = false;
  const endless = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const piece = Buffer.alloc(65536, 0x20);
    /** Send a piece of the endless answer until the other side aborts. */
    const send = () => {
      if (res.destroyed || res.writableEnded) { connectionShut = true; return; }
      sent += piece.length;
      if (sent > 64 * 1048576) { res.end(); return; }
      if (res.write(piece)) setImmediate(send); else res.once('drain', send);
    };
    res.on('close', () => { connectionShut = true; });
    send();
  });
  await new Promise((done) => { endless.listen(0, '127.0.0.1', done); });
  const endlessClient = createGatewayClient({ address: `http://127.0.0.1:${endless.address().port}`, key: KEY });
  let endlessError = 'nein';
  const t0 = Date.now();
  try { await endlessClient.events(0); } catch (e) { endlessError = String(e.message); }
  await waitUntil(() => connectionShut);
  ok(/zu groß/.test(endlessError) && Date.now() - t0 < 5000, 'Endlose Antwort: Abbruch mit „zu groß“, nicht erst nach dem Lesen von allem');
  ok(sent < 8 * 1048576 && connectionShut, `Gelesen wurden nur wenige MiB (${(sent / 1048576).toFixed(1)} MiB), die Verbindung ist zu`);
  endless.close();
  const giant = http.createServer((req, res) => { res.writeHead(200, { 'Content-Length': String(3 * 1024 ** 3), 'Content-Type': 'application/json' }); res.write('{'); });
  await new Promise((done) => { giant.listen(0, '127.0.0.1', done); });
  let giantsError = 'nein';
  try { await createGatewayClient({ address: `http://127.0.0.1:${giant.address().port}`, key: KEY }).events(0); } catch (e) { giantsError = String(e.message); }
  giant.closeAllConnections();
  giant.close();
  ok(/zu groß/.test(giantsError), 'Angekündigte Länge über dem Limit: sofort abgelehnt');

  // bt10-07: an invalid event does not stop the queue
  const gut = { seq: 3, kind: 'account_changed', wish_ref: null, account_id: 'abc', payload: '{"ext_id":1}', created_at: 1 };
  const bad2 = { seq: 2, kind: 'X;DROP', payload: '{}' };
  const mixService = http.createServer((req, res) => {
    res.end(JSON.stringify({ protocol: PROTOCOL_LATEST, events: [bad2, gut, { seq: 4, kind: 'ok', payload: 'x'.repeat(5000) }], until_seq: 4, open: 3 }));
  });
  await new Promise((done) => { mixService.listen(0, '127.0.0.1', done); });
  const mixClient = createGatewayClient({ address: `http://127.0.0.1:${mixService.address().port}`, key: KEY });
  const mix = await mixClient.events(0);
  mixService.close();
  ok(mix.events.length === 1 && mix.events[0].seq === 3 && mix.invalid.length === 2 && mix.invalid[0].seq === 2,
    'Client liefert gültige Ereignisse und meldet die ungültigen getrennt');
  const acknowledgedUntil = [];
  const reported = [];
  const processed = [];
  /** Stub: remembers the acknowledgement. */
  const poisonClient = { events: async () => mix, receipt: async (/** @type {number} */ until) => { acknowledgedUntil.push(until); } };
  const poison = createGatewayCollector({
    client: poisonClient,
    /** Stub: remembers the processed numbers. */
    handleEvent: async (e) => { processed.push(e.seq); },
    reportInvalid: (seq, reason) => reported.push([seq, reason]),
  });
  ok(await poison.once() === 1 && processed[0] === 3 && acknowledgedUntil[0] === 4,
    'Abholer verarbeitet das gültige Ereignis und quittiert die ganze Seite (die Schlange steht nicht)');
  ok(reported.length === 2 && poison.status().skipped === 2 && poison.status().lastError === '', 'Ungültige Ereignisse: gemeldet und gezählt, kein Dauerfehler');

  // bt10-06: after the gateway is rebuilt (numbers start at 1) new events are not lost
  const requested = [];
  const answers = [
    { events: [gut], invalid: [], until_seq: 3, open: 1 },
    { events: [], invalid: [], until_seq: 3, open: 2 }, // gateway new: two open events with number 1 and 2, "since" is 3
    { events: [{ ...gut, seq: 1 }, { ...gut, seq: 2 }], invalid: [], until_seq: 2, open: 2 },
  ];
  const newClient = {
    /** Stub: remembers the requested number. */
    events: async (/** @type {number} */ since) => { requested.push(since); return answers[Math.min(requested.length - 1, 2)]; },
    /** Stub: acknowledgement without effect. */
    receipt: async () => { /* acknowledgement is not checked here */ },
  };
  /** Stub: processing without effect. */
  const fresh = createGatewayCollector({ client: newClient, handleEvent: async () => { /* processing is not checked here */ } });
  await fresh.once();
  await fresh.once();
  ok(await fresh.once() === 2 && JSON.stringify(requested) === '[0,3,0]',
    `Offene Ereignisse hinter einem zu hohen „since“: Abholer fängt von vorn an (angefragt: ${requested})`);

  // a1b-9: capsule accounts are checked for shape
  const account0 = { account_id: '0123456789abcdef', ext_id: 5, name: 'Zoe', pass_hash: 'scrypt$' + 'a'.repeat(32) + '$' + 'b'.repeat(64), password_strong: 1, totp_secret: null,
    totp_last: null, recovery_hashes: '[]', status: 'active', expires_at: null, permanent: 0 };
  ok(checkCapsuleAccount(account0).name === 'Zoe', 'Kapsel-Konto in richtiger Form wird angenommen');
  const spoiled = [{ ...account0, account_id: '../../x' }, { ...account0, pass_hash: 'plaintext' }, { ...account0, status: 'admin' }, { ...account0, ext_id: 'x' },
    { ...account0, name: 'x'.repeat(100) }, { ...account0, totp_secret: '<script>' }, { ...account0, recovery_hashes: '["x"]' }, { ...account0, permanent: 2 }, null];
  ok(spoiled.every((v) => { try { checkCapsuleAccount(v); return false; } catch { /* rejected as expected */ return true; } }), 'Verdorbene Kapsel-Konten werden abgelehnt');
  const foreignFields = checkCapsuleAccount({ ...account0, extra: 'evil', role: 'admin' });
  ok(!('extra' in foreignFields.secret) && !('role' in foreignFields.secret), 'Unbekannte Felder werden nicht in die Kapsel übernommen');
  const dir3 = tempDir('lh-app-capsule-');
  const capsuleClient = { capsule: async () => [{ ...account0, pass_hash: 'x' }] };
  const an3 = createGatewayLink({ dir: dir3, client: capsuleClient });
  const result = await an3.handleEvent({ seq: 1, kind: 'account_created', account_id: account0.account_id, payload: {} });
  ok(result === 'skipped' && an3.accounts().length === 0, 'Anbindung übernimmt ein formfehlerhaftes Konto nicht, überspringt es aber (f2d2-1: kein Dauerfehler)');

  // bt10-11: without need no key file is created; a1b-2: the capsule file is written once per page
  ok(!fs.existsSync(path.join(dir3, 'gateway-capsule.key')), 'Anbindung legt den Kapsel-Schlüssel nicht schon beim Anlegen an');
  const gutClient = { capsule: async (id) => [{ ...account0, account_id: id, ext_id: id === 'aaaaaaaaaaaaaaaa' ? 7 : 8 }] };
  const an4 = createGatewayLink({ dir: dir3, client: gutClient });
  await an4.handleEvent({ seq: 1, kind: 'account_created', account_id: 'aaaaaaaaaaaaaaaa', payload: {} });
  await an4.handleEvent({ seq: 2, kind: 'account_created', account_id: 'bbbbbbbbbbbbbbbb', payload: {} });
  ok(an4.accounts().length === 2 && !fs.existsSync(path.join(dir3, 'gateway-capsules.json')), 'Mehrere Ereignisse einer Seite: noch nichts auf die Platte geschrieben');
  an4.handleEvent.afterPage();
  const written = Object.keys(JSON.parse(fs.readFileSync(path.join(dir3, 'gateway-capsules.json'), 'utf8'))).length;
  ok(written === 2 && fs.existsSync(path.join(dir3, 'gateway-capsule.key')), 'Nach „fertig“: einmal geschrieben, Schlüssel jetzt angelegt');
  const an5 = createGatewayLink({ dir: dir3, client: gutClient });
  ok(an5.accounts().length === 2, 'Neuer Start liest die Kapseldatei wieder');

  // Question 13: connection app <-> gateway always over https; http only on the same device (localhost, 127.0.0.1, ::1), no switch against it
  /** Does the client allow this address? Returns the error message ('' = allowed). */
  const clear = (a, extra = {}) => {
    try { createGatewayClient({ address: a, key: KEY, ...extra }); return ''; } catch (e) { return e.message; } // message of the rejection
  };
  const allowed = ['http://127.0.0.1:3101', 'http://localhost:3101', 'http://[::1]:3101', 'https://gateway.example.de', 'https://192.168.178.5:3101'];
  ok(allowed.every((a) => clear(a) === ''), 'https überall und http auf demselben Gerät: erlaubt');
  const httpRejected = ['http://192.168.178.5:3101', 'http://10.0.0.7:3101', 'http://gateway:3101', 'http://gateway.fritz.box:3101', 'http://203.0.113.5:3101',
    'http://gateway.example.de:3101', 'http://[2001:db8::1]:3101', 'http://[fe80::1]:3101'];
  ok(httpRejected.every((a) => clear(a) !== ''), 'http im Heimnetz und zu fremden Adressen: abgelehnt');
  ok(/https/.test(clear('http://192.168.178.5:3101')) && /Reverse-Proxy/.test(clear('http://192.168.178.5:3101')) && /GATEWAY_URL/.test(clear('http://gateway:3101')),
    'Die Meldung erklärt, wie https eingerichtet wird');
  ok(clear('http://203.0.113.5:3101', { plaintextException: true }) !== '', 'Es gibt keinen Schalter, der http zulässt (alte Option wirkt nicht mehr)');

  // Do not flood the log: the same error every 20 s does not appear every time
  const lines = [];
  const loudApp = tempDir('lh-app-loud-');
  fs.writeFileSync(path.join(loudApp, 'k.json'), JSON.stringify({ version: 1, key: KEY.toString('hex') }));
  const loudEnv = { GATEWAY_URL: 'http://127.0.0.1:1', GATEWAY_KEY_FILE: path.join(loudApp, 'k.json') };
  const loud = startGuestGateway({ env: loudEnv, dataDir: loudApp, featOn: always(true), intervalMs: 15, log: (z) => lines.push(z) });
  await waitUntil(() => lines.length >= 1);
  await pause(400); // fixed: many intervals of 15 ms in which the same error must not be written again
  loud.stop();
  ok(lines.length >= 1 && lines.length <= 2, `Gleicher Fehler wird nicht bei jedem Takt wiederholt (${lines.length} Zeilen)`);
  ok(!fs.existsSync(path.join(loudApp, 'gateway-capsule.key')), 'Auch bei laufendem Takt ohne Konten: keine Schlüsseldatei');
  await s.stop();
}
