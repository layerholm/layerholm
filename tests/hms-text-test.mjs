// Printer errors without text: supplement list, own texts (precedence, check, rights), H2C pause message,
// reloading on an unknown code (only against a dummy), calibration names, phase 13.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { APP_URL, ok, startServer, client, tempDir, waitUntil } from './helpers.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Start the server for part 6 right away – it comes up while parts 1–5 run
const serverStart = startServer({ env: { LAYERHOLM_HMS_URL: 'http://127.0.0.1:9/aus' } });

// ---------- Fake of the Bambu list (never to the network) ----------
let fakeHits = 0;
const fake = http.createServer((req, res) => {
  fakeHits++;
  const long = new URL(req.url, 'http://x').searchParams.get('lang');
  const list = long === 'de' ? [{ ecode: '0700AAAA00010001', intro: 'Neu von Bambu' }] : [];
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ data: { device_hms: { [long]: list }, device_error: { [long]: [] } } }));
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const FAKE_URL = `http://127.0.0.1:${fake.address().port}/query.php`;
process.env.LAYERHOLM_HMS_URL = FAKE_URL; // set before assist.js is loaded

const { createAssist, hmsKey } = await import(`${APP_URL}/lib/bot/assist.js`);
const { summarize, jobTitle, printErrorCode } = await import(`${APP_URL}/lib/printers/printer-state.js`);

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
/**
 * Assist with dummies; list of the Bambu texts as a file in its own folder.
 * @param {{ de?: [string,string][], en?: [string,string][], ageMs?: number }} list
 */
function makeAssist(list, live = {}) {
  const dir = tempDir('lh-hms-');
  fs.writeFileSync(path.join(dir, 'hms-texts.json'), JSON.stringify({ de: list.de || [], en: list.en || [], ts: Date.now() - (list.ageMs || 0) }));
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.exec("CREATE TABLE printers (iface TEXT, ip TEXT); INSERT INTO printers VALUES ('bambu', '192.0.2.1')"); // without a Bambu printer nothing is fetched
  const notes = [];
  // AMS detection off: the dummy database has no AMS tables
  const settings = { printer_snapshot: 0, ui: { features: { ams_auto: false } } };
  const a = createAssist({
    db, getRow: () => null, getSettings: () => settings, HttpError, notify: (...x) => notes.push(x), clearNotify: () => {}, notifyConfig: () => ({ cool_c: 30 }),
    TZ: 'Europe/Berlin', DATA_DIR: dir, PRINTFILES_DIR: dir, ACTIVE: new Set(['RUNNING', 'PREPARE', 'PAUSE']),
    summarize, bambuLive: (pid) => live[pid] || null, mainPrinterId: () => 1, roleOf: () => 'printer', printerIds: () => [1, 2],
    prTag: (p) => (p === 1 ? '' : ` (Drucker ${p})`), unitsOf: () => [], today: () => '2026-11-25', outlets: () => [], powerConfig: () => ({}),
    printerConfig: () => ({}),
    // Pause: 10 attempts like in operation, but 50 ms instead of 2 s spacing (lib/printers/printer-messages.js)
    pauseReasonPolls: 10, pauseReasonPollMs: 50,
  });
  return { a, db, notes, dir };
}

// ---------- 1. Code spelling ----------
ok(hmsKey('0300_9600_0003_0001') === '0300960000030001' && hmsKey('0500_809c') === '0500809C' && hmsKey('HMS_0300_9600_0003_0001') === '0300960000030001', 'Codes werden vereinheitlicht');
ok(hmsKey('0300_9600') === '03009600' && hmsKey('xyz') === null && hmsKey('__proto__') === null && hmsKey('0300_9600_0003') === null, 'ungültige Codes abgelehnt');
ok(printErrorCode(83919004) === '0500_809C' && printErrorCode(0) === null, 'print_error 83919004 → 0500_809C');

// ---------- 2. Supplement list and precedence ----------
{
  const { a } = makeAssist({ de: [['07000000000000AA', 'Irgendwas']] });
  const i1 = a.hmsInfo('0300_9600_0003_0001'), i2 = a.hmsInfo('0500_809C');
  ok(i1.text === 'Positionierung der Druckplatte prüfen' && i1.source === 'supplement' && i1.known, 'Ergänzung: 0300_9600_0003_0001');
  ok(i2.text === 'Positionierung der Druckplatte prüfen' && i2.source === 'supplement', 'Ergänzung: 0500_809C');
  const own = a.setOwnHmsText('0500_809C', '  Platte  sitzt\nschief <b>!</b> ');
  ok(own.text === 'Platte sitzt schief b ! /b' && own.source === 'own', `eigener Text hat Vorrang, bereinigt: „${own.text}“`);
  ok(a.hmsInfo('0500809C').source === 'own', 'eigener Text auch bei anderer Schreibweise');
  a.setOwnHmsText('0500_809C', '');
  ok(a.hmsInfo('0500_809C').source === 'supplement', 'leer speichern löscht den eigenen Text');
  let err = null; try { a.setOwnHmsText('Hallo', 'x'); } catch (e) { err = e; }
  ok(err && err.status === 400, 'ungültiger Code → 400');
  err = null; try { a.setOwnHmsText('0500_809C', 'x'.repeat(201)); } catch (e) { err = e; }
  ok(err && err.status === 400, 'Text über 200 Zeichen → 400');
  ok(a.setOwnHmsText('0500_809C', 'x'.repeat(200)).text.length === 200, '200 Zeichen gehen');
}
{
  const { a } = makeAssist({ de: [['0500809C', 'Bambu deutsch']], en: [['0300960000030001', 'Bambu english']] });
  ok(a.hmsInfo('0500_809C').text === 'Bambu deutsch' && a.hmsInfo('0500_809C').source === 'bambu', 'Bambu deutsch vor Ergänzung');
  ok(a.hmsInfo('0300_9600_0003_0001').text === 'Bambu english', 'Bambu englisch vor Ergänzung');
  a.setOwnHmsText('0500_809C', 'Mein Text');
  ok(a.hmsInfo('0500_809C').text === 'Mein Text', 'eigener Text vor Bambu');
}
ok(fakeHits === 0, 'frische Liste: nichts nachgeladen');

// ---------- 3. Pause message like on the H2C ----------
// The three cases run at the same time: on a pause the app waits up to 10 × 2 s for an error code (phase 13 without code: 20 s);
// here via pauseReasonPollMs 10 × 50 ms (makeAssist)
/**
 * Pause with error code: calibration name, error number and text of the message.
 * @returns {Promise<void>}
 */
async function pauseWithError() {
  const raw = { print: { gcode_state: 'RUNNING', subtask_name: 'flow_rate_coarse_calib_mode', mc_percent: 0, layer_num: 0, total_layer_num: 7, stg_cur: 2 } };
  const live = {};
  const setLive = () => { live[1] = summarize(raw); };
  setLive();
  const { a, notes } = makeAssist({ de: [] }, live);
  a.onReport(raw, 1);
  Object.assign(raw.print, { gcode_state: 'PAUSE', print_error: 83919004, stg_cur: 13, hms: [{ attr: 0x03009600, code: 0x00030001 }] });
  setLive();
  ok(live[1].print.title === 'Fluss-Kalibrierung (grob)' && live[1].print.error === '0500_809C', 'Live: Kalibriername und Fehlernummer');
  a.onReport(raw, 1);
  await waitUntil(() => notes.some((n) => /^pause:/.test(n[1])), 30000);
  const p = notes.find((n) => /^pause:/.test(n[1]));
  ok(p && p[2].title === '⏸ Druck pausiert: Fluss-Kalibrierung (grob)', `Titel: ${p && p[2].title}`);
  const text = p ? p[2].text : '';
  ok(text.includes('⚠ Positionierung der Druckplatte prüfen (Fehler 0500_809C, Code 0300_9600_0003_0001)'), `Pausentext: ${JSON.stringify(text)}`);
  ok(text.includes('Bei 0 %, Schicht 0/7') && !text.includes('ohne Text') && !text.includes('Tipp:'), 'kein „ohne Text“, kein Tipp');
}
// Phase 13 without error code → hint about the homing run; phase 13 only BEFORE the pause → no homing hint
/**
 * Pause in phase 13 without error code: hint about the homing run.
 * @returns {Promise<void>}
 */
async function pausePhase13() {
  const raw = { print: { gcode_state: 'RUNNING', subtask_name: 'part.3mf', stg_cur: 13 } };
  const live = { 2: summarize(raw) };
  const { a, notes } = makeAssist({ de: [] }, live);
  a.onReport(raw, 2);
  Object.assign(raw.print, { gcode_state: 'PAUSE', stg_cur: 13 });
  live[2] = summarize(raw);
  const since = Date.now();
  a.onReport(raw, 2);
  await waitUntil(() => notes.length, 30000);
  // without error code the app waits out all attempts: with 10 × 50 ms under 5 s (in operation 10 × 2 s) – shows that the
  // setting pauseReasonPollMs takes effect
  ok(Date.now() - since < 5000, `Pause-Wartezeit aus dem Test wirkt (${Date.now() - since} ms)`);
  ok(notes[0] && /Referenzfahrt \(Homing\)/.test(notes[0][2].text) && notes[0][2].title === '⏸ Druck pausiert: part.3mf (Drucker 2)', `Phase 13: ${notes[0] && notes[0][2].text}`);
}
/**
 * Phase 13 only before the pause, code without text: tip instead of homing hint.
 * @returns {Promise<void>}
 */
async function pauseWithoutText() {
  const raw = { print: { gcode_state: 'RUNNING', subtask_name: 'part.3mf', stg_cur: 13 } };
  const live = { 1: summarize(raw) };
  const { a, notes } = makeAssist({ de: [] }, live);
  a.onReport(raw, 1);
  Object.assign(raw.print, { stg_cur: 0 }); a.onReport(raw, 1);
  Object.assign(raw.print, { gcode_state: 'PAUSE', stg_cur: 255, hms: [{ attr: 0x07000000, code: 0x00BBBBBB }] });
  live[1] = summarize(raw);
  a.onReport(raw, 1);
  await waitUntil(() => notes.length, 30000);
  const t = notes[0] ? notes[0][2].text : '';
  ok(!/Homing/.test(t) && /Meldung ohne Text bei Bambu \(Code 0700_0000_00BB_BBBB\)/.test(t) && /Tipp: Den Text vom Drucker-Display/.test(t), `ohne Text: Tipp, kein Homing: ${JSON.stringify(t)}`);
}
await Promise.all([pauseWithError(), pausePhase13(), pauseWithoutText()]);

// ---------- 4. Reload on an unknown code (fake) ----------
{
  const before = fakeHits;
  const { a } = makeAssist({ de: [], ageMs: 2 * 86400000 });
  ok(a.hmsInfo('0700_AAAA_0001_0001').text === null, 'unbekannt: zunächst ohne Text');
  a.hmsInfo('0700_AAAA_0001_0002');
  await waitUntil(() => a.hmsInfo('0700_AAAA_0001_0001').text !== null, 20000);
  ok(fakeHits - before === 2, `ein Nachladen (de + en): ${fakeHits - before} Abrufe`);
  ok(a.hmsInfo('0700_AAAA_0001_0001').text === 'Neu von Bambu', 'nach dem Nachladen mit Text');
  const mid = fakeHits;
  a.hmsInfo('0700_AAAA_0001_0003'); await sleep(300); // a reload would start at once; time for it to reach the fake
  ok(fakeHits === mid, 'Liste jetzt frisch: kein weiterer Abruf');
}
{
  // fetch fails: log quietly, at most one attempt per day
  const { a } = makeAssist({ de: [], ageMs: 3 * 86400000 });
  const savedErr = console.error; const errs = []; console.error = (...x) => errs.push(x.join(' '));
  fake.close(); fake.closeAllConnections?.();
  a.hmsInfo('0700_CCCC_0001_0001'); await waitUntil(() => errs.length >= 1);
  a.hmsInfo('0700_CCCC_0001_0002'); await sleep(300); // fixed: no second attempt may be logged
  console.error = savedErr;
  ok(errs.length === 1 && /HMS-Liste \(unbekannter Code\)/.test(errs[0]), `Fehler einmal protokolliert: ${errs.length}`);
}

// ---------- 5. calibration names ----------
ok(jobTitle('flow_rate_coarse_calib_mode') === 'Fluss-Kalibrierung (grob)' && jobTitle('flow_rate_fine_calib_mode.gcode') === 'Fluss-Kalibrierung (fein)', 'Fluss grob/fein');
ok(jobTitle('pa_line_calib_mode') === 'Druckausgleich-Kalibrierung (K-Wert)' && jobTitle('max_volumetric_speed_calib') === 'Kalibrierung max. Volumenstrom', 'K-Wert, Volumenstrom');
ok(jobTitle('temp_tower_calib') === 'Temperaturturm' && jobTitle('vfa_calib_mode') === 'Vibrations-Kalibrierung', 'Temperaturturm, Vibration');
ok(jobTitle('xyz_calib_mode') === 'Kalibrierung (xyz_calib_mode)' && jobTitle('temp_tower.3mf') === 'temp_tower.3mf' && jobTitle('Halter.3mf') === 'Halter.3mf' && jobTitle('') === '', 'unbekannt mit Rohname, normale Dateien unverändert');

// ---------- 6. Rights via the server (admin/workshop yes, view only no) ----------
{
  const S = await serverStart;
  const call = client(S.H, { whoFirst: true });
    try {
    await call('admin', 'POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
    for (const [name, role] of [['workshop', 'workshop'], ['viewer', 'view']]) {
      const pw = crypto.randomBytes(9).toString('hex');
      await call('admin', 'POST', 'users', { name, password: pw, role });
      await call(name, 'POST', 'auth/login', { name, password: pw });
    }
    const w = await call('workshop', 'POST', 'printer/hms/text', { code: '0700_DDDD_0001_0001', text: 'Vom Display' });
    ok(w.status === 200 && w.body.text === 'Vom Display' && w.body.source === 'own', `Werkstatt darf eintragen (${w.status})`);
    const v = await call('viewer', 'POST', 'printer/hms/text', { code: '0700_DDDD_0001_0001', text: 'Nein' });
    ok(v.status === 403, `Nur ansehen darf nicht (${v.status})`);
    const bad = await call('admin', 'POST', 'printer/hms/text', { code: 'abc', text: 'x' });
    ok(bad.status === 400, `Admin: ungültiger Code → ${bad.status}`);
    const st = (await call('admin', 'GET', 'settings')).body;
    ok(st.hms_own_texts && st.hms_own_texts['0700DDDD00010001'] === 'Vom Display', 'gespeichert in hms_own_texts');
  } catch (e) { ok(false, e.stack); console.log(S.log().slice(-2000)); } finally { await S.stop(); }
}
fake.close();
console.log(process.exitCode ? 'hms-text-test: FEHLER' : 'hms-text-test: alles OK');
