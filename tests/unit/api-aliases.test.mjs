// german-all: allow legacy names (old API paths and field spellings are the test data of the alias layers)
// Old API paths and field spellings still reach the app

import test from 'node:test';
import assert from 'node:assert/strict';
import { aliasApply, aliasLogger, aliasParse, aliasShape, API_ALIASES } from '../../layerholm/lib/http/api-aliases.js';
import fs from 'node:fs';
import { fieldAliasBegin, fieldAliasBody } from '../../layerholm/lib/http/field-aliases.js';
import vm from 'node:vm';
import { loadScripts, source } from './browser-source.mjs';
import { sendRequestError } from '../../layerholm/lib/http/http-answer.js';
import { certificateInfo } from '../../layerholm/lib/mail/mail-certificate.js';

// ---------- api aliases ----------
// Unit test: table of the old API paths (lib/http/api-aliases.tsv, R32 stage 2b): read, rewrite, throttle the log, table consistent in itself.

test('aliasParse: Zeilen mit # und Leerzeilen zählen nicht, Unterpfade und Dauer werden gelesen', () => {
  const table = aliasParse('# Kopf\n\nalt\tneu\ta=b;c.csv=d.csv\tpermanent\nnur\tnur\t\ttransition\n');
  assert.equal(table.size, 2);
  assert.deepEqual([...table.get('alt').words], [['a', 'b'], ['c.csv', 'd.csv']]);
  assert.equal(table.get('alt').lasting, true);
  assert.equal(table.get('nur').lasting, false);
});

test('aliasApply: Bereich und Unterpfade werden umgeschrieben, Zahlen und Kennungen bleiben, der Rest bleibt unberührt', () => {
  /** Rewritten path. @param {string} p path @returns {string} */
  const rewritten = (p) => aliasApply(p).pathname;
  assert.equal(rewritten('/api/rechnung/12/storno'), '/api/invoices/12/cancel');
  assert.equal(rewritten('/api/rechnung/buch.csv'), '/api/invoices/ledger.csv');
  assert.equal(rewritten('/api/pforte/wunsch/7/abholung'), '/api/gateway/wish/7/pickup');
  assert.equal(rewritten('/api/umzug/nas/einspielen'), '/api/migration/nas/restore');
  assert.equal(rewritten('/api/labels/deckel.3mf'), '/api/labels/cap.3mf');
  assert.equal(rewritten('/api/public/auftrag/abcdefghijklmnopqrstu'), '/api/public/order/abcdefghijklmnopqrstu');
  assert.equal(rewritten('/api/sicherung/verschluesselung-einrichten'), '/api/backup-plan/encryption-setup');
  for (const same of ['/api/spools/5', '/api/v1/spool', '/api/scale/recent', '/api/spooltag/raw', '/api/auth/login', '/api/invoices/12/cancel', '/sync/stand', '/gast', '/api']) {
    assert.deepEqual(aliasApply(same), { pathname: same, changed: false, lasting: false }, same);
  }
});

test('aliasApply: Namen wie constructor oder __proto__ sind kein Bereich; der neue Name wird nicht noch einmal umgeschrieben', () => {
  assert.equal(aliasApply('/api/constructor/x').changed, false);
  assert.equal(aliasApply('/api/__proto__/x').changed, false);
  assert.equal(aliasApply('/api/gateway/guests').changed, false, 'gateway/guests ist schon neu');
  assert.equal(aliasApply('/api/rechnung/9/storno', new Map()).changed, false, 'Gegenprobe: leere Tabelle schreibt nichts um');
});

test('aliasApply: permanent = Bereiche, die Dritte nutzen (Umzugspaket, Exporte, Etiketten)', () => {
  assert.equal(aliasApply('/api/umzug/export').lasting, true);
  assert.equal(aliasApply('/api/export/lager.csv').lasting, true);
  assert.equal(aliasApply('/api/kaufbeleg/beleg').lasting, false);
});

test('aliasLogger: eine Zeile je alter Pfad und Zeitraum, Kennungen zählen als *, danach wieder', () => {
  const lines = [];
  let at = 0;
  /** Clock of the test. @returns {number} */
  function now() { return at; }
  const log = aliasLogger({ log: lines.push.bind(lines), everyMs: 1000, now });
  assert.equal(log('/api/rechnung/12/storno', '/api/invoices/12/cancel'), true);
  assert.equal(log('/api/rechnung/99/storno', '/api/invoices/99/cancel'), false, 'andere Nummer, derselbe Pfad');
  assert.equal(log('/api/zubehoer', '/api/accessories'), true, 'anderer Pfad: eigene Zeile');
  at = 1500;
  assert.equal(log('/api/rechnung/1/storno', '/api/invoices/1/cancel'), true, 'nach dem Zeitraum wieder');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Hinweis: Alter API-Pfad \/api\/rechnung\/\*\/storno ist veraltet, bitte \/api\/invoices\/\*\/cancel verwenden/);
});

test('aliasLogger: der Speicher ist begrenzt', () => {
  const log = aliasLogger({ log: String, max: 3, everyMs: 1e9, now: Date.now });
  for (let i = 0; i < 10; i++) assert.equal(log(`/api/x${i}`, '/api/y'), true);
  assert.equal(log('/api/x9', '/api/y'), false, 'der letzte Pfad ist noch gemerkt');
});

test('Tabelle: neue Namen sind eindeutig, ein alter Bereich ist nie der neue Name eines anderen, Unterpfade ohne Doppelungen', () => {
  const targets = new Map();
  for (const [old, rule] of API_ALIASES) {
    if (old !== rule.area) {
      assert.equal(targets.has(rule.area), false, `${rule.area} ist Ziel von zwei Bereichen`);
      targets.set(rule.area, old);
    }
    const news = [...rule.words.values()];
    assert.equal(new Set(news).size, news.length, `${old}: zwei Unterpfade mit demselben neuen Namen`);
    for (const [from, to] of rule.words) assert.notEqual(from, to, `${old}/${from} ist unverändert`);
  }
  for (const [old, rule] of API_ALIASES) {
    if (old === rule.area) continue;
    assert.equal(API_ALIASES.has(rule.area) && API_ALIASES.get(rule.area).area !== rule.area, false, `${rule.area} ist selbst ein alter Bereich`);
  }
});

test('Tabelle: Pfade, die nicht angefasst werden (Spoolman, Waage, Chip-Leser, Abgleich), stehen nicht darin', () => {
  for (const area of ['v1', 'scale', 'spooltag', 'sync', 'gast']) assert.equal(API_ALIASES.has(area), false, area);
});

test('aliasShape: freie Pfadteile werden *, bekannte Unterpfade und Kennungen bleiben als Form (s12-2)', () => {
  assert.equal(aliasShape('/api/zubehoer/x1'), '/api/zubehoer/*');
  assert.equal(aliasShape('/api/zubehoer/x1/y/z'), '/api/zubehoer/*', 'freier Text beendet den Pfad');
  assert.equal(aliasShape('/api/zubehoer/bestand'), '/api/zubehoer/bestand');
  assert.equal(aliasShape('/api/rechnung/12/storno'), '/api/rechnung/*/storno');
  assert.equal(aliasShape('/api/rechnung/1/2/3/4/5/6'), '/api/rechnung/*', 'aufeinanderfolgende Kennungen: ein *');
  assert.equal(aliasShape('/api/rechnung'), '/api/rechnung');
});

/** Stopped clock of the test. @returns {number} */
function zero() { return 0; }

test('aliasLogger: 3000 erfundene Pfade ergeben wenige Zeilen, nicht je Anfrage eine (s12-2)', () => {
  const lines = [];
  const log = aliasLogger({ log: lines.push.bind(lines), everyMs: 3600000, now: zero });
  for (let i = 0; i < 3000; i++) log(`/api/zubehoer/x${i}`);
  assert.equal(lines.length, 1, 'ein freier Pfadteil ist eine Form');
  // different areas and subpaths: at most maxLines lines per period, with a note at the end
  const capped = [];
  const log2 = aliasLogger({ log: capped.push.bind(capped), everyMs: 1000, now: zero, maxLines: 5, max: 10000 });
  for (let i = 0; i < 200; i++) log2(`/api/bereich${i}/x`);
  assert.equal(capped.length, 5);
  assert.match(capped[4], /Weitere alte Pfade/);
  let later = 0;
  /** Clock with adjustable time. @returns {number} */
  function clock() { return later; }
  const log3 = aliasLogger({ log: String, everyMs: 1000, now: clock, maxLines: 2 });
  assert.equal(log3('/api/a/x') && log3('/api/b/x'), true);
  assert.equal(log3('/api/c/x'), false, 'Obergrenze erreicht');
  later = 1500;
  assert.equal(log3('/api/c/x'), true, 'im nächsten Zeitraum wieder');
});

// ---------- apialias ----------
// Unit test (apialias): request fields with an old spelling are aliased, answers and browser code carry English names only.

const OLD_FIELD = 'trotzdem';
const ROOT = new URL('../../layerholm/', import.meta.url);
/** @param {string} file @returns {string} */
const read = (file) => fs.readFileSync(new URL(file, ROOT), 'utf8');

test('wish file: body field trotzdem of POST wishes/<id>/library becomes anyway, the new one wins', () => {
  /** @param {any} body @returns {any} */
  const run = (body) => {
    const req = {};
    fieldAliasBegin(req, 'POST', ['wishes', '5', 'library'], new URL('http://x/'));
    return fieldAliasBody(req, body);
  };
  assert.deepEqual(run({ folder: 'W', [OLD_FIELD]: true }), { folder: 'W', anyway: true });
  assert.deepEqual(run({ [OLD_FIELD]: false, anyway: true }), { anyway: true });
});

test('wish file: query field trotzdem of file, thumb and mesh becomes anyway', () => {
  for (const sub of ['file', 'thumb', 'mesh']) {
    const url = new URL('http://x/api/wishes/5/' + sub + '?' + OLD_FIELD + '=1');
    const req = {};
    fieldAliasBegin(req, 'GET', ['wishes', '5', sub], url);
    assert.equal(url.searchParams.get('anyway'), '1', sub);
    assert.equal(url.searchParams.has(OLD_FIELD), false, sub);
  }
});

// source guard: forbidden pattern: the old field name is read nowhere in the wish file code (the server test above shows the new one works)
test('server and browser code of the wish file no longer read trotzdem as a field', () => {
  assert.doesNotMatch(read('lib/guests/wish-files.js'), /body\.trotzdem/);
  assert.doesNotMatch(read('lib/printing/print-wishes.js'), /get\('trotzdem'\)/);
  assert.doesNotMatch(read('public/print-wishes.js'), /\?trotzdem=|\{ folder: 'Wünsche', trotzdem/);
});

// ---------- route aliases ----------
// Old page names in the address work forever: every old name leads to an existing page, the printed and mailed targets are pinned.

const ctx = loadScripts(['legacy/old-names.js']);
const table = vm.runInContext('LEGACY_ROUTES', ctx);
/** Address after the legacy fix. @type {(hash: string) => string} */
const routeOf = (hash) => vm.runInContext(`legacyHash(${JSON.stringify(hash)})`, ctx);
/** Names of all registered pages: everything that is registered as a route in the interface. */
const files = [];
for (const name of fs.readdirSync(new URL('../../layerholm/public/', import.meta.url))) if (name.endsWith('.js')) files.push(source(name));
const registered = new Set();
const ASSIGN = /Object\.assign\(ROUTES, \{([\s\S]*?)\}\);/g;
const KEYS = /(?:^|[\s,{])'?([a-z][\w-]*)'?\s*:\s*(?:render|\(|\w)/g;
for (const text of files) {
  for (const m of text.matchAll(/ROUTES(?:\.(\w+)|\['([\w-]+)'\])\s*=/g)) registered.add(m[1] || m[2]);
  for (const m of text.matchAll(ASSIGN)) {
    for (const k of m[1].matchAll(KEYS)) registered.add(k[1]);
  }
}
const router = source('router.js');
for (const m of router.match(/const ROUTES = \{([\s\S]*?)\};/)[1].matchAll(/'?([a-z][\w-]*)'?\s*:/g)) registered.add(m[1]);

test('every old page name leads to a registered page', () => {
  for (const [old, name] of Object.entries(table)) assert.ok(registered.has(name), `${old} -> ${name} is not a page`);
});

test('printed QR codes and mail links keep working (permanent targets)', () => {
  const pinned = {
    '#deckel?no=7': '#lid?no=7', '#rolle?id=12': '#spool?id=12', '#fach?code=1-01': '#compartment?code=1-01',
    '#sorte?id=3': '#variety?id=3', '#drucke?id=5': '#prints?id=5', '#kleinteile?id=4': '#small-parts?id=4', '#lager': '#stock', '#ams': '#ams',
    '#einstellungen?g=backup&f=backup-list': '#settings?g=backup&f=backup-list',
    '#warteschlange': '#queue', '#bestellmail?id=9': '#order-mail?id=9',
    '#lagerwerkzeuge?t=verliehen': '#stock-tools?t=verliehen', '#mahnungen': '#dunnings',
    '#wuensche': '#wishes', '#wartung': '#maintenance', '#einkauf': '#purchase', '#projekte': '#projects', '#strom': '#power', '#feuchte': '#humidity',
    '#gaeste': '#guests', '#auswertung': '#analysis', '#bibliothek': '#library', '#zubehoer': '#accessories', '#waagebau': '#scale-kit',
  };
  for (const [old, now] of Object.entries(pinned)) assert.equal(routeOf(old), now);
});

test('a new, unknown or empty address stays as it is', () => {
  for (const hash of ['#stock', '#status', '#', '', '#unknown-page?x=1', '#STOCK']) assert.equal(routeOf(hash), hash);
});

test('the address in the browser is replaced at load and on every change', () => {
  const calls = [];
  const win = { location: { hash: '#lager?x=1' }, listeners: {} };
  win.history = {
    /** @param {any} state @param {string} title @param {string} url @returns {void} */
    replaceState(state, title, url) { calls.push(url); win.location.hash = url; },
  };
  /** @param {string} name @param {() => void} fn @returns {void} */
  win.addEventListener = function addEventListener(name, fn) { win.listeners[name] = fn; };
  loadScripts(['legacy/old-names.js'], { window: win });
  assert.deepEqual(calls, ['#stock?x=1']);
  win.location.hash = '#drucke?id=5';
  win.listeners.hashchange();
  assert.equal(win.location.hash, '#prints?id=5');
  win.location.hash = '#status';
  win.listeners.hashchange();
  assert.deepEqual(calls, ['#stock?x=1', '#prints?id=5']);
});

test('stored page names: old and new names are read as new names; the wire carries the new name as it is', () => {
  assert.equal(vm.runInContext("legacyValue('route', 'auftraege')", ctx), 'board');
  assert.equal(vm.runInContext("legacyValue('route', 'board')", ctx), 'board');
  assert.equal(vm.runInContext("legacyWireValue('route', 'board')", ctx), 'board');
  assert.equal(vm.runInContext("legacyWireValue('route', 'print-statistics')", ctx), 'print-statistics');
  assert.equal(vm.runInContext("legacyWireValue('route', 'ams')", ctx), 'ams');
});

// ---------- error hint alias ----------
// names-p5: the error answer carries `hint` (not the old German field) and the mail server certificate carries valid_until and error.
// Counter-check: an error without a hint has no hint field, and an error with the old property name does not leak it into the answer.

/**
 * A response stub that keeps the status and the JSON body.
 * @returns {{ res: any, out: { status: number, body: any } }}
 */
function stub() {
  const out = { status: 0, body: /** @type {any} */ (null) };
  const res = {
    headersSent: false,
    /** Headers do not matter here. @returns {void} */
    setHeader() {},
    /** Keeps the status. @param {number} status @returns {void} */
    writeHead(status) { out.status = status; res.headersSent = true; },
    /** Keeps the JSON body. @param {string} text @returns {void} */
    end(text) { out.body = text ? JSON.parse(text) : null; },
    getHeader: () => undefined,
    req: { headers: {} },
  };
  return { res, out };
}
const OLD_HINT = ['hin', 'weis'].join('');

test('error answer: the hint of a 502 goes out as hint', () => {
  const { res, out } = stub();
  const error = Object.assign(new Error('mail failed'), { status: 502, hint: 'check the port', certificate: { valid_until: '2030-01-01T00:00:00.000Z', error: '' } });
  sendRequestError(res, error);
  assert.equal(out.status, 502);
  assert.equal(out.body.hint, 'check the port');
  assert.ok(!(OLD_HINT in out.body), 'the old field is gone');
  assert.deepEqual(Object.keys(out.body.certificate).sort(), ['error', 'valid_until']);
});

test('counter-check: no hint, no hint field; the old property name is not sent', () => {
  const plain = stub();
  sendRequestError(plain.res, Object.assign(new Error('plain'), { status: 400 }));
  assert.ok(!('hint' in plain.out.body) && !(OLD_HINT in plain.out.body));
  const old = stub();
  sendRequestError(old.res, Object.assign(new Error('old'), { status: 502, [OLD_HINT]: 'old hint' }));
  assert.ok(!('hint' in old.out.body) && !(OLD_HINT in old.out.body), 'only hint is read');
});

test('certificate details: valid_until and error', () => {
  const peer = { fingerprint256: Array(32).fill('AB').join(':'), subject: { CN: 'mail.example.org' }, issuer: { CN: 'Test CA' }, valid_from: 'Jan  1 00:00:00 2026 GMT',
    valid_to: 'Jan  1 00:00:00 2030 GMT' };
  const socket = { getPeerCertificate: () => peer, authorizationError: 'SELF_SIGNED_CERT_IN_CHAIN' };
  const info = certificateInfo(/** @type {any} */ (socket));
  assert.ok(info && info.valid_until.startsWith('2030-01-01') && info.error === 'SELF_SIGNED_CERT_IN_CHAIN');
  assert.deepEqual(Object.keys(info).sort(), ['error', 'fingerprint256', 'issuer', 'name', 'valid_from', 'valid_until']);
});
