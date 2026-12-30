// Diagnosis files and problem reports without personal data

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRedactor, SERIAL_KIND } from '../../layerholm/lib/core/diagnosis-redact.js';
import { subscribe, rawReport, httpBelongs, keyHttp, subscribeSocket } from '../../layerholm/lib/printers/printer-listener.js';
import { diagnosisFileName } from '../../layerholm/lib/core/diagnosis.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createStatus } from '../../layerholm/lib/core/status.js';
import { loadScripts, iconHtml } from './browser-source.mjs';

// ---------- diagnosis redact ----------
// Unit tests: anonymizing the diagnosis files (lib/core/diagnosis-redact.js) and listeners (lib/printers/printer-listener.js).
// All values are made up (addresses from the documentation networks 192.0.2.0/24 and 2001:db8::/32).

const SERIES = '01P00A391800123';
const CODE = 'a1b2c3d4';
/** Made-up Bambu message with everything that must become unrecognizable. */
const bambuMessage = () => ({
  print: {
    sn: SERIES, gcode_state: 'RUNNING', mc_percent: 42, nozzle_temper: 219.5, wifi_signal: '-52dBm',
    subtask_name: 'Geschenk für Oma Erna', gcode_file: '/cache/Geschenk für Oma Erna.gcode.3mf',
    net: { conf: 16, info: [{ ip: 3221225989, mask: 16777215 }] },
    ipcam: { rtsp_url: 'rtsps://bblp:a1b2c3d4@192.0.2.17:322/streaming/live/1' },
    ssid: 'FritzBox-Mustermann', upgrade_state: { sn: 'AMS0042XYZ', new_ver_list: [] },
    info: { module: [{ name: 'ota', sw_ver: '01.08.02.00', sn: SERIES }] },
    hms: [{ attr: 50336000, code: 131073 }], time_txt: '12:30:45',
    user_id: '1234567', owner: 'max.sample', mail: 'max.sample@example.org', mac: 'aa:bb:cc:dd:ee:01',
  },
});

/**
 * Redact a Bambu message with prefilled serial number and access code.
 * @returns {any} redacted message
 */
function bambuRedacted() {
  const sw = createRedactor();
  sw.prefill(SERIAL_KIND, SERIES);
  sw.prefill('ZUGANGSCODE', CODE);
  return sw.redact(bambuMessage());
}

test('Bambu-Meldung: Geheimnisse und Namen ersetzt', () => {
  const out = bambuRedacted();
  const txt = JSON.stringify(out);
  for (const secret of [SERIES, CODE, '192.0.2.17', '3221225989', 'FritzBox', 'Oma Erna', 'AMS0042XYZ', '1234567', 'max.sample', 'example.org', 'aa:bb:cc']) {
    assert.ok(!txt.includes(secret), `„${secret}“ steht noch in der Datei`);
  }
  const p = out.print;
  assert.equal(p.sn, 'SERIENNUMMER_1');
  assert.equal(p.info.module[0].sn, 'SERIENNUMMER_1', 'gleicher Wert → gleicher Platzhalter');
  assert.equal(p.upgrade_state.sn, 'SERIENNUMMER_2');
  assert.equal(p.subtask_name, 'DRUCKDATEI_1');
  assert.equal(p.gcode_file, '/cache/DRUCKDATEI_1.gcode.3mf', 'Endung und Firmware-Ordner bleiben');
  assert.equal(p.ssid, 'WLAN_1');
  assert.equal(p.net.info[0].ip, 'IP_1');
  assert.equal(p.net.info[0].mask, 16777215, 'Netzmaske ist kein Geheimnis');
  assert.equal(p.ipcam.rtsp_url, 'rtsps://BENUTZER_1:ZUGANGSCODE_1@IP_2:322/streaming/live/1');
  assert.equal(p.mail, 'EMAIL_1');
  assert.equal(p.mac, 'MAC_1');
});

test('Bambu-Meldung: Messwerte, Versionen, Fehlercodes und Uhrzeiten bleiben', () => {
  const p = bambuRedacted().print;
  // measured values, versions, error codes, times of day stay readable
  assert.equal(p.mc_percent, 42);
  assert.equal(p.nozzle_temper, 219.5);
  assert.equal(p.info.module[0].sw_ver, '01.08.02.00', 'Firmware-Version ist keine IP-Adresse');
  assert.equal(p.time_txt, '12:30:45', 'Uhrzeit ist keine IPv6-/MAC-Adresse');
  assert.equal(p.hms[0].code, 131073);
  assert.equal(p.wifi_signal, '-52dBm');
});

test('Seriennummer im MQTT-Thema und in freiem Text, Konsistenz über mehrere Meldungen', () => {
  const sw = createRedactor();
  sw.prefill(SERIAL_KIND, SERIES);
  assert.equal(sw.text(`device/${SERIES}/report`), `device/${SERIAL_KIND}_1/report`);
  const a = sw.redact({ ip: '192.0.2.50', file: 'Teil.gcode' });
  const b = sw.redact({ msg: 'Verbindung zu 192.0.2.50 getrennt, Datei Teil.gcode', other: '192.0.2.51' });
  assert.equal(a.ip, 'IP_1');
  assert.equal(b.msg, 'Verbindung zu IP_1 getrennt, Datei DRUCKDATEI_1.gcode');
  assert.equal(b.other, 'IP_2');
  assert.equal(sw.text('Druck Lukas_Box.3mf fertig, 3 Teile'), 'Druck DRUCKDATEI_2.3mf fertig, 3 Teile', 'unbekannter Dateiname mitten im Text');
  assert.deepEqual(sw.counters(), { SERIENNUMMER: 1, IP: 2, DRUCKDATEI: 2 });
});

/**
 * Redact a Moonraker/OctoPrint/PrusaLink state with key and printer address.
 * @returns {any} redacted state
 */
function moonrakerRedacted() {
  const sw = createRedactor();
  sw.prefill('API_KEY', 'ERFUNDENER-SCHLUESSEL-0815');
  sw.address('http://192.0.2.30:7125');
  return sw.redact({
    // preview image comes BEFORE the file name – must still get the file's placeholder
    thumbnails: [{ relative_path: '.thumbs/Lukas Halter-300x300.png', width: 300 }],
    print_stats: { filename: 'Kunden/Lukas Halter.gcode', state: 'printing' },
    virtual_sdcard: { file_path: '/home/pi/printer_data/gcodes/Kunden/Lukas Halter.gcode', progress: 0.5 },
    job: { user: 'paul', file: { name: 'Lukas Halter.gcode', origin: 'local', display: 'Lukas Halter.gcode' } },
    webcam: { snapshot_url: 'http://192.0.2.30/webcam/?action=snapshot&token=geheim123' },
    hostname: 'pauls-voron', ipv6: '2001:db8::17', notice: 'API ERFUNDENER-SCHLUESSEL-0815 benutzt',
    settings: { api_key: 'other-0816', password: 'pw-invented', ssid: 'Heimnetz' },
  });
}

test('Moonraker/OctoPrint/PrusaLink: Dateipfade, Vorschaubilder, Benutzer, Schlüssel in Adressen', () => {
  const out = moonrakerRedacted();
  assert.equal(out.print_stats.filename, 'ORDNER_1/DRUCKDATEI_1.gcode');
  assert.equal(out.thumbnails[0].relative_path, '.thumbs/DRUCKDATEI_1-300x300.png');
  assert.equal(out.virtual_sdcard.file_path, '/home/ORDNER_2/printer_data/gcodes/ORDNER_1/DRUCKDATEI_1.gcode');
  assert.equal(out.job.user, 'BENUTZER_1');
  assert.equal(out.job.file.name, 'DRUCKDATEI_1.gcode');
  assert.equal(out.job.file.origin, 'local');
  assert.equal(out.webcam.snapshot_url, 'http://IP_1/webcam/?action=snapshot&token=TOKEN_1');
  assert.equal(out.hostname, 'GERAETENAME_1');
  assert.equal(out.ipv6, 'IP_2');
  assert.equal(out.notice, 'API API_KEY_1 benutzt');
  assert.deepEqual(out.settings, { api_key: 'API_KEY_2', password: 'PASSWORT_1', ssid: 'WLAN_1' });
  assert.equal(out.virtual_sdcard.progress, 0.5);
});

test('Creality: CFS-Fächer bleiben, Dateiname ersetzt, lange Base64-Bilder gekürzt', () => {
  const sw = createRedactor();
  const image = 'iVBORw0KGgo'.padEnd(5000, 'A');
  const out = sw.redact({ printFileName: '/usr/data/printer_data/gcodes/Anna Vase.gcode', state: 1, nozzleTemp: '219.8',
    boxsInfo: { materialBoxs: [{ type: 0, materials: [{ type: 'PLA', color: '#0FF0000', name: 'Hyper PLA' }] }] },
    previewImg: `data:image/png;base64,${image}`, rawImage: image, model: 'F012', modelVersion: 'K2 Plus V1.1.2.10' });
  assert.equal(out.printFileName, '/usr/data/printer_data/gcodes/DRUCKDATEI_1.gcode');
  assert.deepEqual(out.boxsInfo.materialBoxs[0].materials[0], { type: 'PLA', color: '#0FF0000', name: 'Hyper PLA' });
  assert.match(out.previewImg, /^\[Base64 gekürzt: \d+ Zeichen\]$/);
  assert.match(out.rawImage, /^\[Base64 gekürzt: 5000 Zeichen\]$/);
  assert.equal(out.modelVersion, 'K2 Plus V1.1.2.10');
  assert.equal(out.nozzleTemp, '219.8');
});

test('Original bleibt unverändert, Bambu-Platten-Datei bleibt lesbar', () => {
  const sw = createRedactor();
  const inside = { print: { gcode_file: 'Metadata/plate_1.gcode', subtask_name: 'Teil X' } };
  const out = sw.redact(inside);
  assert.equal(inside.print.subtask_name, 'Teil X');
  assert.equal(out.print.gcode_file, 'Metadata/plate_1.gcode');
  assert.equal(out.print.subtask_name, 'DRUCKDATEI_1');
});

test('Mithörer: gibt Daten unverändert weiter, Fehler des Empfängers stören nicht, Abmelden', () => {
  const belongs = [];
  const ab = subscribe(keyHttp('http://192.0.2.30:7125'), (q, d) => belongs.push([q, d]));
  const data = { result: { status: {} } };
  assert.equal(httpBelongs('http://192.0.2.30:7125', '/printer/objects/query', data), data);
  assert.equal(httpBelongs('http://192.0.2.31:7125', '/x', 1), 1, 'anderer Drucker: nichts gehört');
  assert.deepEqual(belongs, [['/printer/objects/query', data]]);
  ab();
  httpBelongs('http://192.0.2.30:7125', '/y', 2);
  assert.equal(belongs.length, 1, 'nach dem Abmelden nichts mehr');
  const ab2 = subscribe('x', () => { throw new Error('broken'); });
  const error = console.error; console.error = () => {};
  try { assert.equal(rawReport('x', 'q', 5), 5); } finally { console.error = error; ab2(); }
});

test('Mithörer-WebSocket: zusätzlicher Empfänger, Senden unverändert', () => {
  class Stub extends EventTarget { constructor(url) { super(); this.url = url; this.sentList = []; } send(x) { this.sentList.push(x); } }
  const Class = subscribeSocket(7, /** @type {any} */ (Stub));
  const belongs = [];
  const ab = subscribe('printer:7', (q, d) => belongs.push([q, d]));
  const ws = new Class('ws://192.0.2.90:9999');
  let normal = null;
  ws.addEventListener('message', (ev) => { normal = ev.data; });
  const ev = new Event('message'); ev.data = '{"state":1}';
  ws.dispatchEvent(ev);
  ab();
  assert.equal(ws.url, 'ws://192.0.2.90:9999');
  assert.deepEqual(belongs, [['websocket', '{"state":1}']]);
  assert.equal(normal, '{"state":1}');
  assert.deepEqual(ws.sentList, [], 'Mithörer sendet nichts');
});

test('Dateiname der Diagnose-Datei', () => {
  assert.equal(diagnosisFileName({ iface: 'creality', model: 'K1' }, Date.parse('2026-11-27T10:00:00Z')), 'layerholm-diagnosis-creality-k1-2026-11-27.json');
  assert.equal(diagnosisFileName({ iface: 'bambu', model: '' }, Date.parse('2026-11-27T10:00:00Z')), 'layerholm-diagnosis-bambu-unknown-2026-11-27.json');
});

test('a1b-8: Etiketten-Kennungen, Freitext, Hostnamen, DynDNS-Adressen und Seriennummer im MQTT-Thema', () => {
  const sw = createRedactor();
  const raw = {
    ams: { tray: [{ tag_uid: '0A1B2C3D4E5F6071', tray_uuid: 'F00DBABE12345678F00DBABE12345678' }] },
    plate: { name: 'x', title: 'Weihnachten bei Familie Mustermann', note: 'für Tante Frieda', location: 'Köln-Ehrenfeld', subtask: 'Hochzeit Erika' },
    hostname_alias: 'printer-example', dev: 'workshop-example',
    url: 'https://example-workshop.ddnss.de:8443/api', topic: 'device/03W00X123456789/report', text: 'Thema device/03W00X123456789/request', firmware: 'V1.2.3.4',
  };
  const txt = JSON.stringify(sw.redact(raw));
  for (const secret of ['0A1B2C3D4E5F6071', 'F00DBABE', 'Mustermann', 'Frieda', 'Ehrenfeld', 'Erika', 'ddnss',
    'example-workshop', '03W00X123456789', 'printer-example', 'workshop-example']) {
    assert.ok(!txt.toLowerCase().includes(secret.toLowerCase()), `„${secret}“ steht noch in der Datei: ${txt}`);
  }
  assert.ok(txt.includes('V1.2.3.4') && txt.includes('8443'), 'Versionen und Ports bleiben');
  assert.equal(JSON.parse(txt).topic, `device/${SERIAL_KIND}_1/report`);
});

test('Trivialwerte (None, null, true/false, leer, kurze Zahlen) bleiben stehen, echte Kennungen werden weiter ersetzt', () => {
  const sw = createRedactor();
  const raw = {
    box: { T1: { uuid: ['None', 'f3a9c1d2-7b4e-4c5a-9d10-aa11bb22cc33', 'None', ''], sn: 'K2CFS00012345', state: 'connect', type: 'CFS',
        filament: 'None', mode: '2', version: '-1' },
      T2: { uuid: 'None', state: 'None', type: 'None', filament: 'None', temperature: 'None', sn: 'null', mode: 5, user_id: 7, flag: true, off: false, empty: null } },
    hint: 'Fach None gemeldet, Wert null',
  };
  const out = sw.redact(raw);
  const txt = JSON.stringify(out);
  assert.deepEqual(out.box.T1.uuid, ['None', 'KENNUNG_1', 'None', ''], 'None bleibt, die echte UUID wird ersetzt');
  assert.equal(out.box.T1.sn, 'SERIENNUMMER_1', 'echte Seriennummer wird ersetzt');
  assert.deepEqual([out.box.T2.uuid, out.box.T2.state, out.box.T2.type, out.box.T2.filament, out.box.T2.temperature], ['None', 'None', 'None', 'None', 'None']);
  assert.deepEqual([out.box.T2.sn, out.box.T2.mode, out.box.T2.user_id, out.box.T2.flag, out.box.T2.off, out.box.T2.empty], ['null', 5, 7, true, false, null]);
  assert.equal(out.hint, 'Fach None gemeldet, Wert null', 'auch in Freitext bleibt None stehen');
  assert.equal(sw.counters().KENNUNG, 1, 'nur eine echte Kennung gezählt');
  assert.ok(!txt.includes('f3a9c1d2') && !txt.includes('K2CFS00012345'));
});

test('Trivialwerte: auch vorbelegte Werte wie None färben nichts ein; kurze Kennung mit Buchstaben bleibt geschützt', () => {
  const sw = createRedactor();
  sw.prefill('SERIENNUMMER', 'None');
  sw.prefill('BENUTZER', '');
  sw.prefill('SERIENNUMMER', 'AB12CD34');
  const out = sw.redact({ a: 'None', b: 'Seriennummer AB12CD34 ok', c: { sn: '1234567', user: 'pi' } });
  assert.equal(out.a, 'None');
  assert.equal(out.b, 'Seriennummer SERIENNUMMER_1 ok');
  assert.equal(out.c.sn, 'SERIENNUMMER_2', 'siebenstellige Nummer ist keine kurze Zahl');
  assert.equal(out.c.user, 'BENUTZER_1');
});

// ---------- problem report ----------
// Unit tests: "report a problem" in the diagnosis dialog (public/diagnosis.js) and the issue templates. Usage: node --test tests/unit/

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Source text of a file in public/. @param {string} n @returns {string} */
function source(n) { return fs.readFileSync(path.join(PUBLIC, n), 'utf8'); }

/**
 * Open the diagnosis dialog of a printer on a stand-in page with the real printer-type table.
 * @param {boolean} on feature "report_issue"
 * @returns {Promise<{ body: string, clicks: Record<string, Function>, reports: string[][], type: string }>}
 */
async function diagnosisDialog(on) {
  const clicks = /** @type {Record<string, Function>} */ ({}), reports = /** @type {string[][]} */ ([]);
  let body = '';
  const ctx = loadScripts(['legacy/old-names.js', 'printer-drawings.js', 'diagnosis.js'], {
    state: { printers: [{ id: 3, iface: 'moonraker' }] }, TERMS_UNCHECKED: '', feat: () => on, 
    /** Stand-in of the page: fail. */
    api: async () => ({ state: 'none' }), lockedClick: (/** @type {Function} */ action) => action, fail: (/** @type {Error} */ e) => { throw e; }, esc: String,
    /** Stand-in of the page: formAfterClose. */
    helpReportIssue: (/** @type {string[]} */ ...a) => reports.push(a), formAfterClose: () => {},
    /** Stand-in of the page: formOpenModal. */
    formOpenModal: (/** @type {any} */ o) => { body = o.body; },
    $: (/** @type {string} */ sel) => (sel !== '#diag-report' || body.includes('id="diag-report"')
      /** Stand-in of the page: addEventListener. */
      ? { addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => { clicks[sel] = fn; }, style: {}, classList: { toggle() {}, add() {}, remove() {} } }
      : null),
  });
  /** Stand-in of the page: diagShow. */
  ctx.diagShow = () => {}; // the progress area is not part of this test
  /** Stand-in of the page: nor the place the window keeps. */
  ctx.diagKeepWidths = () => {};
  /** Stand-in of the page: formPinTop. */
  ctx.formPinTop = () => {};
  await ctx.diagOpen(3, 'Werkbank');
  return { body, clicks, reports, type: vm.runInContext("drawingIface('moonraker').name", ctx) };
}

test('Diagnose-Dialog: Knopf „Problem melden“ nur mit Funktion „melden“, ruft die Meldung für den Drucker auf', async () => {
  const on = await diagnosisDialog(true);
  assert.match(on.body, /id="diag-report"><svg[^>]*><\/svg> Problem melden</);
  on.clicks['#diag-report']();
  assert.equal(JSON.stringify(on.reports), JSON.stringify([['diagnosis', on.type]]));
  assert.ok(on.type.includes('Klipper'), on.type);
  const off = await diagnosisDialog(false);
  assert.doesNotMatch(off.body, /diag-report|Problem melden/);
  assert.equal(off.clicks['#diag-report'], undefined);
});

// source guard: contract between the issue template on GitHub and the printer types of the app
test('Vorlage printer-diagnosis.yml hat die Felder und jeden Druckertyp der App als Auswahl', () => {
  const template = fs.readFileSync(path.join(PUBLIC, '..', '..', '.github', 'ISSUE_TEMPLATE', 'printer-diagnosis.yml'), 'utf8');
  for (const id of ['version', 'printer_type']) assert.ok(template.includes(`    id: ${id}\n`), `Feld ${id} fehlt`);
  const drawings = source('printer-drawings.js');
  const block = drawings.slice(drawings.indexOf('const DRAWING_IFACES'));
  const names = [...block.slice(0, block.indexOf('\n];')).matchAll(/id: '[a-z0-9]+', name: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 6, 'Druckertypen in printer-drawings.js nicht gefunden');
  for (const n of names) assert.ok(template.includes(`        - ${n}\n`), `Auswahl „${n}“ fehlt in der Vorlage`);
});

/**
 * The program line of the status overview for an app with this version; all other services are stand-ins.
 * @param {string} appVersion
 * @returns {string} text of the line
 */
function programLine(appVersion) {
  /** A service that does nothing. @returns {undefined} */
  const nothing = () => undefined;
  const late = { statusSecurityAndStock: nothing, updateState: () => ({}) };
  const db = { prepare: () => ({ get: () => ({ quick_check: 'ok' }), all: () => [] }) };
  const core = /** @type {any} */ ({ db, appVersion, late, storage: { drives: () => [] }, settingsView: () => ({}), DATA_DIR: os.tmpdir(), printersOverview: () => [],
    listBackups: () => [], notifyConfig: () => ({ channel: 'off' }), notifications: {}, offsite: { publicConfig: () => ({}) }, backup: { statusRows: nothing },
    ha: { publicConfig: () => ({}) }, spoolmanApi: { publicConfig: () => ({}) }, receiptArchive: { summary: () => ({}) } });
  createStatus(core);
  return core.systemStatus().items.find((/** @type {any} */ i) => i.name === 'Layerholm').text;
}

test('Status zeigt ohne VERSION-Datei „Version unbekannt“ statt „Version ?“ (Lauf 10, L10-15)', () => {
  assert.match(programLine(''), /^Version unbekannt · /);
  assert.match(programLine('2026-12-01'), /^Version 2026-12-01 \(/);
});
