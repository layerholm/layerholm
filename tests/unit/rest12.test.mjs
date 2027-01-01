// Remaining findings of test run 12, round 3 (medium and low): bt12d3-5/-6/-7, f12d3-7, j12d3-2, k12d3-3/-5/-6, l12d3 texts, m12d3-4/-5.
// Every test names its finding; the counter-check (red without the fix) is noted in the test.
// Run: node --test tests/unit/rest12.test.mjs
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { setSetting } from '../../layerholm/gateway/lib/helpers.js';
import { createGuestApi } from '../../layerholm/gateway/lib/guest-api.js';
import { DIALECT_HEADER } from '../../layerholm/gateway/lib/guest-names.js';
import test from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DatabaseSync } from 'node:sqlite';
import { createWishState } from '../../layerholm/lib/guests/wish-state.js';
import { partsProgress } from '../../layerholm/lib/guests/wish-parts.js';
import { formatEuro } from '../../layerholm/lib/util/util.js';
import { euroText } from '../../layerholm/lib/billing/invoice-basics.js';
import { newRef as appNewRef } from '../../layerholm/lib/gateway/gateway-rebuild-data.js';
import { newRef as gatewayNewRef } from '../../layerholm/gateway/lib/wish-data.js';
import { refForm } from '../../layerholm/gateway/lib/wish-input.js';
import { walClear as appWalClear } from '../../layerholm/lib/db/wal-clear.js';
import { walClear as gatewayWalClear } from '../../layerholm/gateway/lib/helpers.js';
import { fittingMaterials } from '../../layerholm/lib/inventory/material-help.js';
import { baseKindFrom } from '../../layerholm/shared/material-choice.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { createInfo } from '../../layerholm/gateway/lib/info.js';
import { guestInfo } from '../../layerholm/gateway/lib/info-guest.js';
import { source, cut } from './browser-source.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
/**
 * Read a file of the repository.
 * @param {string} rel path below the repository root
 * @returns {string}
 */
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
// source guard: the Inno Setup script (Pascal) cannot run in a test, there is no compiler for it here
test('bt12d3-5: the browser checkbox of the Windows setup appears only while the app answers, one health check serves both places', () => {
  const iss = read('tools/windows/layerholm.iss');
  assert.match(iss, /BrowserTarget\}"; Description: "Layerholm jetzt im Browser öffnen"; Flags: postinstall shellexec nowait skipifsilent; Check: BrowserCanOpen/);
  const gate = iss.slice(iss.indexOf('function BrowserCanOpen'));
  assert.match(gate.slice(0, 200), /WizardSilent then Result := True else Result := ServiceHealthyCached\(\)/, 'the silent run does not wait');
  const done = iss.slice(iss.indexOf('if CurStep = ssDone then begin'));
  assert.match(done.slice(0, 200), /if not ServiceHealthyCached\(\) then begin/, 'ssDone reuses the result: a dead app costs the wait only once');
  assert.ok(iss.includes('ServiceHealthyCached(): Boolean;'));
  assert.match(iss, /ServiceState = 0/);
});

test('f12d3-7: a file entry linked to a wish of 3 pieces does not show "2 of 3" before the first print', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE wishes (id INTEGER PRIMARY KEY, status TEXT, qty INTEGER, project_id INTEGER, planned_id INTEGER, model_id INTEGER, guest_hint TEXT, updated_at TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, stage TEXT, closed INTEGER DEFAULT 0, handover TEXT);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, file TEXT, done INTEGER DEFAULT 0, wish_id INTEGER, model_id INTEGER, qty INTEGER DEFAULT 1);
    INSERT INTO wishes (id, status, qty) VALUES (1, 'accepted', 3);
    INSERT INTO planned_prints (id, file, qty) VALUES (10, 'a.3mf', 1), (11, 'b.3mf', 1);`);
  /** Error class like the app's. */
  class Err extends Error {
    /**
     * Error with an HTTP status.
     * @param {number} status
     * @param {string} text
     */
    constructor(status, text) { super(text); this.status = status; }
  }
  const state = createWishState({ db, HttpError: /** @type {any} */ (Err), transaction: (fn) => fn() });
  state.linkPrintFile({ id: 1, status: 'accepted', qty: 3 }, { planned_ids: [10] });
  assert.equal(db.prepare('SELECT qty FROM planned_prints WHERE id = 10').get().qty, 3);
  assert.deepEqual(partsProgress(db, 1), { total: 3, done: 0 }, 'before the first print nothing is finished');
  db.prepare('UPDATE planned_prints SET qty = 1 WHERE id = 10').run(); // one copy printed, the entry counts down
  assert.deepEqual(partsProgress(db, 1), { total: 3, done: 2 });
  assert.equal(db.prepare('SELECT qty FROM planned_prints WHERE id = 11').get().qty, 1, 'an entry that is not linked stays as it is');
});

test('j12d3-2: amounts in messages round to cents like everywhere (1.005 gives 1,01, not 1,00)', () => {
  assert.equal(euroText(1.005), '1,01');
  assert.equal(formatEuro(1.005), '1,01 €');
  assert.equal(formatEuro(1234.565), '1.234,57 €');
  assert.equal(euroText(12.3), '12,30');
  assert.equal(formatEuro(''), '0,00 €');
  assert.equal(formatEuro('abc'), 'NaN €', 'invalid input shows as before');
});

/**
 * The public hints of the gateway (GET /api/auth/info) with this stored number of days for addresses.
 * @param {string} stored value of the setting ip_days
 * @returns {Promise<any>} answer
 */
async function gatewayInfo(stored) {
  const db = openDb(':memory:');
  setSetting(db, 'ip_days', stored);
  const api = createGuestApi({ db, config: {}, accounts: {}, sessions: {} });
  let body = '';
  /** Nothing to record. @returns {void} */
  function none() {}
  /** Keep the answer. @param {any} text @returns {void} */
  function end(text) { body = String(text || ''); }
  const res = { setHeader: none, getHeader: none, writeHead: none, end };
  const req = { method: 'GET', url: '/api/auth/info', headers: { [DIALECT_HEADER]: 'en2' }, socket: { remoteAddress: '127.0.0.1' } };
  assert.equal(await api.handleRequest(req, res, '/api/auth/info'), true);
  return JSON.parse(body);
}

test('k12d3-5 and k12d3-6: the gateway reports at most 7 days for addresses', async () => {
  assert.equal((await gatewayInfo('30')).ip_days, 7, 'an older, longer value is not shown');
  assert.equal((await gatewayInfo('3')).ip_days, 3);
  assert.equal((await gatewayInfo('')).ip_days, 7);
});

// source guard: these names had no caller and must not come back
test('m12d3-4: the dead spots are gone (counter-check: each name existed before and had no caller)', () => {
  assert.doesNotMatch(read('layerholm/lib/core/legacy-use.js'), /legacyUseReset/);
  assert.doesNotMatch(read('tools/code-check.mjs'), /function hatJsdoc/);
  assert.doesNotMatch(read('layerholm/gateway/public/guest-pickup.js'), /guestAppointmentSentence/);
  assert.doesNotMatch(read('layerholm/public/calibration.js'), /CALIB_COLOR_INFO/);
  assert.ok(!read('layerholm/public/terms.js').includes('begrMehrfarb('));
});

test('m12d3-5: refs of the app and of the gateway pass the gateway rule; the shared pieces are one version', () => {
  for (let i = 0; i < 50; i++) {
    assert.ok(refForm(appNewRef()), 'app ref');
    assert.ok(refForm(gatewayNewRef()), 'gateway ref');
  }
  assert.equal(refForm('abc'), false, 'counter-check: the rule is not "anything goes"');
  assert.equal(appWalClear.toString().replace(/\s+/g, ' '), gatewayWalClear.toString().replace(/\s+/g, ' '), 'walClear: same body in app and gateway');
  // source guard: the app takes the shared rule instead of a copy of its own
  assert.match(read('layerholm/lib/inventory/material-help.js'), /import \{ baseKindFrom \} from '\.\.\/\.\.\/shared\/material-choice\.js'/);
  assert.equal(baseKindFrom('PETG-CF'), 'PETG');
  assert.deepEqual(fittingMaterials('outdoor', ['ASA', 'PLA', 'PETG-CF']), ['ASA', 'PETG-CF']);
});

/**
 * Data export of a gateway account, built by the real functions.
 * @returns {Record<string, any>}
 */
function realExport() {
  const db = openDb(':memory:');
  db.exec("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, created_at) VALUES ('0123456789abcdef', 7, 'Anna', 'anna', 'h', 'active', 100)");
  const raw = createInfo({ db }).forAccount('0123456789abcdef');
  return guestInfo({ raw, workshop: 'Werkstatt', contact: 'a@b.de', deleteDays: 30, ipDays: 7, zone: 'Europe/Berlin', nowSec: 1796872113 });
}

test('l12d3 texts: the guest data export speaks plainly, the sentence about secrets stands once, in the gateway part', () => {
  const info = realExport();
  const text = JSON.stringify(info);
  assert.match(info.gateway.notice, /Dein Passwort selbst \(der Gast-Zugang kennt nur einen Prüfwert davon\)/);
  assert.match(info.gateway.notice, /Sitzungsschlüssel/);
  assert.equal(text.split('Sitzungsschlüssel').length - 1, 1, 'once');
  assert.match(text, /Vermittler vor dem Gast-Zugang beim Betreiber \(Reverse-Proxy\)/);
  assert.doesNotMatch(text, /Zwei-Faktor-Geheimnis/);
});

test('l12d3 texts: the status page speaks plainly about old names', () => {
  const ctx = vm.createContext({ esc: String });
  const status = source('status.js');
  vm.runInContext(`var statusLegacyReadHtml = () => '';\n${cut(status, 'function statusLegacyHtml')}`, ctx);
  const html = vm.runInContext('statusLegacyHtml', ctx)({ api_paths: [], env: [] });
  assert.match(html, /Niemand hat eine alte Adresse der App aufgerufen/);
  assert.match(html, /du musst nichts tun/);
});

test('l12d3 texts: the guests page names the missing check result and the Windows setup', () => {
  const ctx = vm.createContext({ esc: String, ROUTES: {}, state: { settings: {} }, feat: () => true, $: () => null, $$: () => [] });
  vm.runInContext(source('gateway-guests.js'), ctx);
  const separation = vm.runInContext('guestAdminSeparationHtml', ctx)({ connected: true, self_test: { separation: 'unknown', permission_system: true } }, 'Linux');
  assert.match(separation, /Ein Ergebnis liegt noch nicht vor/);
  assert.match(vm.runInContext('guestAdminFilesNoteHtml', ctx)({ gateway_files: false }), /Windows \(Setup\)/);
});

// source guard: the docs name the variable
test('f12d3-9: LAYERHOLM_FFMPEG is documented for users and developers', () => {
  assert.match(read('layerholm/OPERATION.md'), /LAYERHOLM_FFMPEG/);
  assert.match(read('docs/tests-and-checks.md'), /`LAYERHOLM_FFMPEG`/);
});
