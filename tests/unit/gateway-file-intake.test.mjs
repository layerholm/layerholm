// Files of guests: fetching, checksum and virus scan

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayFiles, resultForScan } from '../../layerholm/lib/gateway/gateway-files.js';
import { bytesLimited, createGatewayClient, checkEvent } from '../../layerholm/lib/gateway/gateway-client.js';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fixedPort, tempDir, waitUntil } from '../helpers.mjs';
import { createClamd, valueAnswerOut } from '../../layerholm/gateway/lib/clamd.js';
import { ConfigError, clamdTarget, loadConfig } from '../../layerholm/gateway/lib/config.js';
import { EICAR, startClamdStub } from '../clamd-stub.mjs';

// ---------- gateway files ----------
// App side of the guest gateway, M4: fetch guests' files, compare checksum, have them checked and scanned, report the result. With stubs (gateway client,
// store/scan), without network. Every claim has a counter-check. The client methods against a real gateway are checked by tests/gateway-m4-test.mjs.

const REF = 'abcdefabcdef';
const DID = '0123456789abcdef';
const CONTENT = Buffer.from('Modell-Bytes');
const SHA = crypto.createHash('sha256').update(CONTENT).digest('hex');

/** Error with status, as the app's client throws it. */
const withStatus = (status, text = 'x') => Object.assign(new Error(text), { status });

/** Entry of a file in the file list of the wish (default: matches 'INHALT', still open). */
const fileEntry = (app_status = 'open', size = CONTENT.length) => ({ id: DID, sha256: SHA, size_bytes: size, name: 'Teil.stl', app_status });

/** Stub for the gateway client: answers and errors come from the state s, calls are recorded. */
function clientStub(s) {
  return {
    /** Wish of the gateway with file list (or the configured error). */
    wish: async () => { if (s.wishError) throw s.wishError; return { files: s.files }; },
    /** Bytes of the file (or the configured error); remembers the call. */
    file: async (id) => { s.fetchedIds.push(id); if (s.file) throw s.file; return s.answer; },
    /** Report the result to the gateway (or the configured error); remembers the report. */
    fileResult: async (id, f) => { if (s.resultError) throw s.resultError; s.reportedList.push([id, f]); return { ok: true }; },
  };
}

/** Setup: database with a wish, stubs for client, store, fetch wish; everything recorded. */
function layout({ wish = true, files: files = [fileEntry()], an = true, scan = { state: 'clean', detail: null } } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE wishes (id INTEGER PRIMARY KEY, gateway_ref TEXT, user_id INTEGER)');
  if (wish) db.prepare('INSERT INTO wishes (id, gateway_ref, user_id) VALUES (7, ?, 3)').run(REF);
  const s = { db, reportedList: [], stored: [], viren: [], fetchedIds: [], logs: [], answer: { buf: CONTENT, sha256: SHA }, scan, files: files, an,
    wishError: null, file: null, resultError: null, storeError: null, fetchWish: 0 };
  const client = clientStub(s);
  s.d = createGatewayFiles({ db, gateway: () => ({ connection: { client } }), filesOn: () => s.an,
    /** Wish catchUp: only counts the call. */
    fetchWish: async () => { s.fetchWish += 1; },
    /** Store the file in the workshop (or the configured error); returns the scan state. */
    storeFile: async (id, content, name) => {
      if (s.storeError) throw s.storeError;
      s.stored.push([id, content.toString(), name]);
      return s.scan;
    },
    reportVirus: (sig) => s.viren.push(sig), log: (m) => s.logs.push(m) });
  s.lineText = () => db.prepare('SELECT * FROM gateway_files WHERE file_id = ?').get(DID);
  s.isReady = (n = { ref: REF, file_id: DID }) => s.d.event({ kind: 'file_ready', payload: n });
  return s;
}

test('Datei holen: Ereignis merkt vor, der Durchgang holt, prüft die Prüfsumme, legt ab und meldet „geprueft“; danach nichts mehr zu tun', async () => {
  const s = layout();
  s.isReady();
  s.isReady(); // duplicate event: one row
  assert.equal(s.d.queued(), 1);
  assert.equal(await s.d.afterPass(), 1);
  assert.deepEqual(s.stored, [[7, 'Modell-Bytes', 'Teil.stl']]);
  assert.deepEqual(s.reportedList, [[DID, { app_status: 'checked' }]]);
  assert.equal(s.lineText().reported, 1);
  assert.equal(s.d.queued(), 0);
  assert.equal(await s.d.afterPass(), 0);
  assert.equal(s.reportedList.length, 1, 'nicht zweimal gemeldet');
});

test('Scan der App: ein Fund wird „abgelehnt“ mit Grund, „fehler“ und „ungeprueft“ bleiben „geprueft“ (gesperrt in der App), sauber geprüft', async () => {
  assert.deepEqual(resultForScan({ state: 'found', detail: 'Eicar' }), { result: 'rejected', reason: 'Schadsoftware gefunden' });
  for (const state of ['clean', 'error', 'unchecked']) assert.deepEqual(resultForScan({ state, detail: null }), { result: 'checked', reason: null }, state);
  const s = layout({ scan: { state: 'found', detail: 'Eicar-Test-Signature' } });
  s.isReady();
  await s.d.afterPass();
  assert.deepEqual(s.reportedList, [[DID, { app_status: 'rejected', reason: 'Schadsoftware gefunden' }]]);
  assert.ok(!JSON.stringify(s.reportedList).includes('Eicar'), 'der Name der Signatur geht nicht an den Gast');
});

test('Modell besteht die Prüfung nicht (400): abgelehnt mit dem Grund der App; andere Fehler der App wiederholen den Versuch', async () => {
  const s = layout();
  s.storeError = withStatus(400, 'Keine gültige 3MF');
  s.isReady();
  await s.d.afterPass();
  assert.deepEqual(s.reportedList, [[DID, { app_status: 'rejected', reason: 'Keine gültige 3MF' }]]);
  const t = layout();
  t.storeError = new Error('Platte voll');
  t.isReady();
  await t.d.afterPass();
  assert.deepEqual([t.lineText().result, t.lineText().attempts], [null, 1], 'Fehlversuch gezählt, kommt wieder');
  t.storeError = null;
  assert.equal(await t.d.afterPass(), 1, 'Gegenprobe: im nächsten Durchgang klappt es');
  assert.equal(t.reportedList[0][1].app_status, 'checked');
});

test('Prüfsumme, Größe oder Kopf stimmen nicht: nichts wird abgelegt, nach mehreren Versuchen abgelehnt; Gegenprobe: stimmen sie, geht es durch', async () => {
  const s = layout();
  s.answer = { buf: Buffer.from('anderer Inhalt'), sha256: SHA };
  s.isReady();
  for (let i = 0; i < 5; i += 1) { await s.d.afterPass(); assert.equal(s.lineText().result, null, `Versuch ${i + 1}`); }
  assert.equal(s.stored.length, 0);
  await s.d.afterPass();
  assert.equal(s.lineText().result, 'rejected');
  assert.deepEqual(s.reportedList, [[DID, { app_status: 'rejected', reason: 'Prüfsumme stimmt nicht' }]]);
  const k = layout();
  k.answer = { buf: CONTENT, sha256: 'f'.repeat(64) }; // header of the answer differs
  k.isReady();
  await k.d.afterPass();
  assert.equal(k.stored.length, 0, 'auch ein abweichender Kopf zählt');
  const g = layout();
  g.files = [fileEntry('open', CONTENT.length + 1)];
  g.isReady();
  await g.d.afterPass();
  assert.equal(g.stored.length, 0, 'falsche Größe');
});

test('Datei nicht mehr am Wunsch (ersetzt, gelöscht): abgelehnt, ohne zu laden und ohne Meldung an die Pforte; bei 404 des Wunschs ebenso', async () => {
  const s = layout({ files: [] });
  s.isReady();
  await s.d.afterPass();
  assert.deepEqual(s.fetchedIds, []);
  assert.deepEqual(s.reportedList, []);
  assert.deepEqual([s.lineText().result, s.lineText().reported], ['rejected', 1]);
  const t = layout();
  t.wishError = withStatus(404);
  t.isReady();
  await t.d.afterPass();
  assert.deepEqual([t.lineText().result, t.lineText().reported, t.fetchedIds.length], ['rejected', 1, 0]);
  const u = layout({ files: [fileEntry('checked')] });
  u.isReady();
  await u.d.afterPass();
  assert.deepEqual([u.fetchedIds.length, u.lineText().result, u.lineText().reported], [0, 'checked', 1],
    'schon gemeldet (Antwort ging verloren): nichts neu laden');
});

test('Netzfehler beim Laden oder Melden: der Durchgang endet ohne Wurf, die Zeile bleibt; Ergebnis wird erneut gemeldet, '
  + 'ohne die Datei noch einmal zu prüfen; 404 beim Melden gilt als erledigt', async () => {
  const s = layout();
  s.file = new Error('Pforte nicht erreichbar');
  s.isReady();
  assert.equal(await s.d.afterPass(), 0);
  assert.equal(s.lineText().result, null);
  assert.equal(s.lineText().attempts, 0, 'Netzfehler zählen nicht als Fehlversuch');
  s.file = null;
  s.resultError = new Error('Pforte nicht erreichbar');
  await s.d.afterPass();
  assert.deepEqual([s.lineText().result, s.lineText().reported, s.stored.length], ['checked', 0, 1], 'geprüft, aber noch nicht gemeldet');
  s.resultError = null;
  await s.d.afterPass();
  assert.deepEqual([s.lineText().reported, s.stored.length, s.reportedList.length, s.fetchedIds.length], [1, 1, 1, 2],
    'nur noch gemeldet; geladen wurde zweimal (ein Fehlversuch, ein Erfolg), nicht öfter');
  const t = layout();
  t.resultError = withStatus(404);
  t.isReady();
  await t.d.afterPass();
  assert.equal(t.lineText().reported, 1, 'Pforte kennt die Datei nicht mehr: erledigt');
});

test('Wunsch fehlt in der App: die App holt ihn (wunschHolen); fehlt er danach noch, zählt das als Fehlversuch, die Datei wird nicht geladen', async () => {
  const s = layout({ wish: false });
  s.isReady();
  await s.d.afterPass();
  assert.equal(s.fetchWish, 1);
  assert.deepEqual(s.fetchedIds, []);
  assert.equal(s.lineText().result, null);
  assert.ok(s.logs.some((m) => /Wunsch in der Werkstatt nicht vorhanden/.test(m)));
  s.db.prepare('INSERT INTO wishes (id, gateway_ref) VALUES (9, ?)').run(REF);
  await s.d.afterPass();
  assert.deepEqual(s.stored.map((a) => a[0]), [9], 'Gegenprobe: ist der Wunsch da, geht es weiter');
});

test('Funktion ausgeschaltet: Ereignisse werden vorgemerkt, aber nichts geholt; eingeschaltet kommt alles nach', async () => {
  const s = layout({ an: false });
  s.isReady();
  assert.equal(await s.d.afterPass(), 0);
  assert.deepEqual([s.fetchedIds.length, s.reportedList.length, s.d.queued()], [0, 0, 1]);
  s.an = true;
  assert.equal(await s.d.afterPass(), 1);
  assert.equal(s.reportedList.length, 1);
});

test('Ereignisse: unbrauchbare Nummern werden übersprungen, datei_virus meldet ohne Namen, fremde Arten bleiben unberührt', () => {
  const s = layout();
  s.isReady({ ref: '../x', file_id: DID });
  s.isReady({ ref: REF, file_id: 'nope' });
  s.isReady({ ref: REF });
  s.isReady({});
  assert.equal(s.d.queued(), 0);
  assert.equal(s.logs.length, 4);
  s.d.event({ kind: 'file_virus', payload: { account_id: 'k', ext_id: 5, signature: 'Eicar-Test-Signature' } });
  s.d.event({ kind: 'file_virus', payload: {} });
  assert.deepEqual(s.viren, ['Eicar-Test-Signature', '']);
  s.d.event({ kind: 'wish_new', payload: { ref: REF } });
  assert.equal(s.d.queued(), 0);
});

test('zwei Durchgänge gleichzeitig laufen nicht doppelt', async () => {
  const s = layout();
  s.isReady();
  const [a, b] = await Promise.all([s.d.afterPass(), s.d.afterPass()]);
  assert.equal(a + b, 1);
  assert.equal(s.stored.length, 1);
});

/** Response with a body made of chunks. */
const answer = (parts, head = {}, status = 200) => {
  const power = new ReadableStream({
    /** Queue all chunks and close the stream. */
    start(c) { for (const t of parts) c.enqueue(t); c.close(); },
  });
  return new Response(power, { status, headers: head });
};

test('Client: Datei kommt begrenzt (über der Grenze Abbruch), Fehlerstatus wird zum Fehler mit status, Prüfwert aus dem Kopf', async () => {
  const ok = await bytesLimited(answer([Buffer.from('ab'), Buffer.from('cd')], { 'content-length': '4' }), 10);
  assert.equal(ok.toString(), 'abcd');
  await assert.rejects(() => bytesLimited(answer([Buffer.alloc(8), Buffer.alloc(8)]), 10), /zu groß/);
  await assert.rejects(() => bytesLimited(answer([Buffer.alloc(2)], { 'content-length': '99' }), 10), /zu groß/);
  const callLog = [];
  /** Configured answer of the gateway: 404 for addresses with "404", otherwise the file "xyz"; remembers the call. */
  const fetchFn = async (url, opt) => {
    callLog.push([String(url), opt.method, Boolean(opt.headers['X-Layerholm-Signature'] || Object.keys(opt.headers).length)]);
    if (String(url).includes('404')) return new Response('{"error":"gone"}', { status: 404 });
    return answer([Buffer.from('xyz')], { 'content-length': '3', 'x-file-sha256': 'ab'.repeat(32) });
  };
  const client = createGatewayClient({ address: 'http://127.0.0.1:3101', key: Buffer.alloc(32, 1), fetchFn });
  const r = await client.file('0123456789abcdef', 100);
  assert.deepEqual([r.buf.toString(), r.sha256], ['xyz', 'ab'.repeat(32)]);
  assert.deepEqual(callLog[0].slice(0, 2), ['http://127.0.0.1:3101/sync/files/0123456789abcdef', 'GET']);
  await assert.rejects(() => client.file('404', 100), (e) => e.status === 404 && /gone/.test(e.message));
  await client.fileResult('0123456789abcdef', { app_status: 'checked' }).catch(() => {}); // answer does not matter: only the call is checked
  assert.deepEqual(callLog.at(-1).slice(0, 2), ['http://127.0.0.1:3101/sync/files/0123456789abcdef/result', 'POST']);
});

/** Second file in the same wish (other number) for the tests with several files. */
const DID2 = 'fedcba9876543210';

test('Eine unbrauchbare Datei hält die anderen nicht an: zu groß oder von der Pforte 404 heißt abgelehnt, die nächste und das Melden laufen weiter', async () => {
  const s = layout({ files: [{ ...fileEntry(), size_bytes: 61 * 1024 * 1024 }, { ...fileEntry(), id: DID2 }] });
  s.isReady();
  s.isReady({ ref: REF, file_id: DID2 });
  assert.equal(await s.d.afterPass(), 2);
  const reason = s.db.prepare('SELECT result, reason, reported FROM gateway_files WHERE file_id = ?').get(DID);
  assert.deepEqual([reason.result, reason.reported, /zu groß/.test(reason.reason)], ['rejected', 1, true]);
  assert.equal(s.db.prepare('SELECT result FROM gateway_files WHERE file_id = ?').get(DID2).result, 'checked', 'die zweite Datei kommt durch');
  const t = layout();
  t.file = withStatus(404);
  t.isReady();
  await t.d.afterPass();
  assert.deepEqual([t.lineText().result, t.lineText().reported], ['rejected', 1], '404 beim Holen: dauerhaft, kein ewiges Wiederholen');
  assert.equal(t.reportedList.length, 1);
});

test('Anderer Fehler bei einer Datei (z. B. 500 der Pforte): Fehlversuch, nach sechs abgelehnt; die nächste Datei wird trotzdem bearbeitet', async () => {
  const s = layout({ files: [fileEntry(), { ...fileEntry(), id: DID2 }] });
  s.file = withStatus(500);
  s.isReady();
  for (let i = 0; i < 5; i += 1) await s.d.afterPass();
  assert.deepEqual([s.lineText().result, s.lineText().attempts], [null, 5]);
  await s.d.afterPass();
  assert.equal(s.lineText().result, 'rejected');
  s.file = null;
  s.isReady({ ref: REF, file_id: DID2 });
  await s.d.afterPass();
  assert.equal(s.db.prepare('SELECT result FROM gateway_files WHERE file_id = ?').get(DID2).result, 'checked');
});

// ---------- gateway m4 clamd ----------
// Guest gateway M4: instant scan via clamd (INSTREAM) against the tests' mock clamd (tests/clamd-stub.mjs). NOT tested against a real clamd:
// The procedure on the wire (command, chunks with length header, final chunk, answers) is proven, the detection of real malware is not.

const MB = 1048576;

/** Temp file with content; returns the path. */
function file(content) {
  const d = tempDir('lh-clamd-');
  const p = path.join(d, 'x.bin');
  fs.writeFileSync(p, content);
  return p;
}

/** Target entry of the stub as an object for createClamd. */
const target = (a) => clamdTarget(a.target);

test('Antworten von clamd: OK, FOUND mit gesäubertem Namen, ERROR, Unbekanntes ist „fehler“, nie „sauber“', () => {
  assert.deepEqual(valueAnswerOut('stream: OK\0'), { status: 'clean' });
  assert.deepEqual(valueAnswerOut('stream: Eicar-Test-Signature FOUND\n'), { status: 'found', signature: 'Eicar-Test-Signature' });
  assert.equal(valueAnswerOut('stream: Win.Test<script>alert(1)</script>.X FOUND').signature, 'Win.Testscriptalert1/script.X', 'Zeichen außerhalb des Satzes fallen weg');
  assert.equal(valueAnswerOut('INSTREAM size limit exceeded. ERROR').status, 'error');
  assert.match(valueAnswerOut('INSTREAM size limit exceeded. ERROR').reason, /StreamMaxLength/);
  for (const t of ['', 'hello', 'stream: OKAY', 'stream: OK extra', 'OK']) assert.equal(valueAnswerOut(t).status, 'error', `„${t}“`);
});

test('sauber und EICAR: das Verfahren auf der Leitung stimmt (Befehl, Blöcke, Abschluss), das Ergebnis folgt dem Inhalt', async () => {
  const a = await startClamdStub({ fileMode: 'real' });
  try {
    const c = createClamd(target(a));
    assert.deepEqual(await c.scan(file('ein harmloses Modell')), { status: 'clean' });
    const f = await c.scan(file(`vorne ${EICAR} hinten`));
    assert.deepEqual(f, { status: 'found', signature: 'Eicar-Test-Signature' }, 'Gegenprobe: dieselbe Leitung meldet den Fund');
    const p = a.protocol();
    assert.equal(p.length, 2);
    assert.ok(p.every((e) => e.runCommand === 'zINSTREAM' && e.frameOk), 'jeder Scan: zINSTREAM, saubere Rahmung, nichts nach dem Abschlussblock');
    assert.deepEqual(p.map((e) => e.eicar), [false, true]);
  } finally { await a.stop(); }
});

test('große Datei: in Blöcken von höchstens 64 KB, alle Bytes kommen an', async () => {
  const a = await startClamdStub({ fileMode: 'clean' });
  try {
    const size = 5 * MB + 123;
    assert.equal((await createClamd(target(a)).scan(file(Buffer.alloc(size, 7)))).status, 'clean');
    const e = a.protocol()[0];
    assert.equal(e.bytes, size);
    assert.ok(e.blocks >= Math.ceil(size / 65536) && e.frameOk);
  } finally { await a.stop(); }
});

test('Zeitüberschreitung: clamd antwortet nie, der Scan endet als „fehler“ (kein „sauber“ durch Warten)', async () => {
  const a = await startClamdStub({ fileMode: 'hangs' });
  try {
    const t0 = Date.now();
    const r = await createClamd(target(a), { totalMs: 400 }).scan(file('x'));
    assert.equal(r.status, 'error');
    assert.match(r.reason, /Zeitüberschreitung/);
    assert.ok(Date.now() - t0 < 5000, 'bricht nach der Frist ab');
  } finally { await a.stop(); }
});

test('kein clamd erreichbar: „fehler“ mit Hinweis, keine Ausnahme', async () => {
  const free = await fixedPort(); // outside the range of outgoing connections: nobody listens
  const r = await createClamd({ host: '127.0.0.1', port: free }).scan(file('x'));
  assert.equal(r.status, 'error');
  assert.match(r.reason, /nicht erreichbar/);
});

test('zu groß für clamd (StreamMaxLength), Unsinn und ERROR: jeweils „fehler“ mit passendem Grund', async () => {
  const large = await startClamdStub({ fileMode: 'too-large' });
  try {
    const r = await createClamd(target(large)).scan(file(Buffer.alloc(3 * MB, 1)));
    assert.equal(r.status, 'error');
    assert.match(r.reason, /StreamMaxLength/, 'der Grund nennt StreamMaxLength (aus der Antwort oder aus dem Abbruch der Verbindung)');
  } finally { await large.stop(); }
  for (const [mode, reason] of [['nonsense', /unerwartete Antwort/], ['error', /Fehler/]]) {
    const a = await startClamdStub({ fileMode: mode });
    try {
      const r = await createClamd(target(a)).scan(file('x'));
      assert.equal(r.status, 'error', mode);
      assert.match(r.reason, reason, mode);
    } finally { await a.stop(); }
  }
});

test('Named Pipe bzw. Unix-Socket als Ziel (Pfad statt TCP)', async () => {
  const sock = process.platform === 'win32' ? `\\\\.\\pipe\\lh-clamd-${process.pid}-${Date.now()}` : path.join(tempDir('lh-clamd-s-'), 'clamd.sock');
  const a = await startClamdStub({ fileMode: 'real', target: sock });
  try {
    const z = clamdTarget(sock);
    assert.deepEqual(z, { path: sock });
    assert.equal((await createClamd(z).scan(file('clean'))).status, 'clean');
    assert.equal((await createClamd(z).scan(file(EICAR))).status, 'found');
  } finally { await a.stop(); }
});

test('GATEWAY_CLAMD: leer = aus, tcp: nur mit IP-Adresse, Pfade absolut, alles andere wird abgelehnt', () => {
  assert.equal(clamdTarget(''), null);
  assert.equal(clamdTarget(undefined), null);
  assert.deepEqual(clamdTarget('tcp:127.0.0.1:3310'), { host: '127.0.0.1', port: 3310 });
  assert.deepEqual(clamdTarget('tcp:[::1]:3310'), { host: '::1', port: 3310 });
  assert.deepEqual(clamdTarget('/run/clamav/clamd.ctl'), { path: '/run/clamav/clamd.ctl' });
  assert.deepEqual(clamdTarget('unix:/run/clamav/clamd.ctl'), { path: '/run/clamav/clamd.ctl' });
  for (const bad of ['tcp:clamd.example.org:3310', 'tcp:127.0.0.1', 'tcp:127.0.0.1:0', 'tcp:127.0.0.1:70000', 'clamd.sock', 'relative/path', 'http://x']) {
    assert.throws(() => clamdTarget(bad), ConfigError, bad);
  }
});

test('Konfiguration der Dateien: ab Werk aus, Vorgaben 50 MB / 500 MB / 150 MB / 3 Uploads / 48 Stunden, Grenzen geprüft', () => {
  const d = tempDir('lh-gateway-config-');
  const k = loadConfig({ GATEWAY_DATA_DIR: d });
  assert.equal(k.files, false, 'ohne GATEWAY_FILES=1 keine Uploads');
  assert.equal(k.clamd, null, 'ohne GATEWAY_CLAMD kein Sofortscan');
  assert.deepEqual([k.fileMaxBytes, k.filesSpaceBytes, k.fileDayBytes, k.fileUploadsPerDay, k.appSilentSec], [50 * MB, 500 * MB, 150 * MB, 3, 48 * 3600]);
  assert.equal(k.filesFolder, path.join(path.resolve(d), 'files'));
  const on = loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_FILES: '1', GATEWAY_CLAMD: 'tcp:127.0.0.1:3310', GATEWAY_CLAMD_STRICT: '1', GATEWAY_FILE_MAX_MB: '10' });
  assert.deepEqual([on.files, on.clamdStrict, on.fileMaxBytes, on.clamd], [true, true, 10 * MB, { host: '127.0.0.1', port: 3310 }]);
  const badEnv = [{ GATEWAY_FILE_MAX_MB: '0' }, { GATEWAY_FILE_MAX_MB: '61' }, { GATEWAY_FILE_MAX_MB: 'x' },
    { GATEWAY_CLAMD: 'tcp:name:1' }, { GATEWAY_FILE_UPLOADS_PER_DAY: '0' }];
  for (const env of badEnv) {
    assert.throws(() => loadConfig({ GATEWAY_DATA_DIR: d, ...env }), ConfigError, JSON.stringify(env));
  }
});

test('Verbindung, die erst nach Ablauf der Frist zustande kommt, wird sofort wieder geschlossen (kein offener Socket nach „fehler“)', async () => {
  const a = await startClamdStub({ fileMode: 'clean' });
  /** @type {net.Socket[]} */
  const late = [];
  /** Connection setup that takes longer than the scan deadline. */
  const slow = () => new Promise((resolve) => {
    setTimeout(() => {
      const tcp = a.target.startsWith('tcp:');
      const endpoint = tcp ? { host: '127.0.0.1', port: Number(a.target.split(':')[2]) } : { path: a.target.replace(/^unix:/, '') };
      const s = net.createConnection(/** @type {any} */ (endpoint));
      late.push(s);
      s.once('connect', () => resolve(s));
    }, 150); // later than the deadline of 30 ms below, on purpose
  });
  const filePath = path.join(tempDir('lh-clamd-'), 'x.stl');
  fs.writeFileSync(filePath, Buffer.alloc(100, 1));
  const e = await createClamd(clamdTarget(a.target), { totalMs: 30, connectFn: slow }).scan(filePath);
  assert.equal(e.status, 'error', 'zu spät: „fehler“, nie „sauber“');
  await waitUntil(() => late.length === 1 && late[0].destroyed);
  assert.equal(late.length, 1);
  assert.ok(late[0].destroyed, 'der spät verbundene Socket ist geschlossen');
  await a.stop();
});

// ---------- gateway virus twice ----------
// The event file_virus carries no state of its own: delivered twice (acknowledgement lost), it must warn the owner once, a new finding must warn again.

/** Files part with a fresh database; returns the findings it reported. */
function files() {
  const seen = [];
  /** Stand-ins: no gateway, nothing is fetched, findings are collected. */
  const part = createGatewayFiles({ db: new DatabaseSync(':memory:'), gateway: () => null, fetchWish: async () => {}, storeFile: async () => ({ state: 'clean', detail: '' }),
    /** Collect. */
    reportVirus: (s) => seen.push(s) });
  return { part, seen };
}

/** Event as the client hands it on, built from a line of the gateway. */
const line = (seq, created, account = 'aaaaaaaaaaaaaaaa') => checkEvent({ seq, kind: 'file_virus', account_id: account, generated_at: created,
  payload: JSON.stringify({ signature: 'Eicar' }) });

test('the same finding delivered twice warns once', () => {
  const { part, seen } = files();
  for (const e of [line(7, 100), line(7, 100)]) part.event(e);
  assert.deepEqual(seen, ['Eicar']);
});

test('another finding warns again, also after the gateway counts from 1 again', () => {
  const { part, seen } = files();
  for (const e of [line(1, 100), line(2, 100), line(1, 200), line(1, 100, 'bbbbbbbbbbbbbbbb')]) part.event(e);
  assert.equal(seen.length, 4);
});

test('the marks do not count as waiting files', () => {
  const { part } = files();
  part.event(line(3, 100));
  assert.equal(part.queued(), 0);
});
