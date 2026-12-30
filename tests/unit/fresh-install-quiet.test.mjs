// Unit tests: nothing is fetched before it is needed (filament database, Bambu error texts, ClamAV question), and the search for new
// versions waits for the setup wizard. The server side of the same rules runs in tests/fresh-install-network-test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../helpers.mjs';
import { loadScripts, iconHtml } from './browser-source.mjs';
import { createFilamentDb } from '../../layerholm/lib/inventory/filament-db.js';
import { createHmsTexts } from '../../layerholm/lib/printers/hms-texts.js';
import { wizardHolds, updateTimers, WIZARD_OPEN, WIZARD_HOLD_MS } from '../../layerholm/lib/core/update-check.js';
import { createVirusScan } from '../../layerholm/lib/backup/virus-scan.js';

const DAY = 86400000;
/** Let pending promises run. @returns {Promise<unknown>} */
const tick = () => new Promise((r) => setImmediate(r));
const ENTRY = { manufacturer: 'Acme', name: 'Black', material: 'PLA', color_hex: '000000', weight: 1000, spool_weight: 200, diameter: 1.75 };

/** fetch replaced for one test. @param {any} t @param {(url: string) => Promise<any>} answer @returns {string[]} asked addresses */
function fakeFetch(t, answer) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => { asked.push(String(url)); return answer(String(url)); });
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  return asked;
}
/** The database answers. @returns {Promise<any>} */
const listAnswer = async () => Response.json([ENTRY]);
/** No internet. @returns {Promise<never>} */
const offline = async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); };

test('filament database: the timer does not fetch a list that nobody ever used', async (t) => {
  const asked = fakeFetch(t, listAnswer);
  const dir = tempDir('lh-quiet-fdb-');
  const db = createFilamentDb({ DATA_DIR: dir });
  db.maybeRefresh();
  db.info();
  assert.equal(asked.length, 0);
  // once fetched, a copy older than a week is refreshed in the background
  fs.writeFileSync(path.join(dir, 'filament-db.json'), '[]');
  const old = new Date(Date.now() - 8 * DAY);
  fs.utimesSync(path.join(dir, 'filament-db.json'), old, old);
  db.maybeRefresh();
  await tick();
  assert.equal(asked.length, 1);
});

for (const [what, use] of /** @type {[string, (db: any) => unknown][]} */ ([
  ['search', (db) => db.search('acme')], ['empty weight', (db) => db.spoolWeight('Acme')], ['colour code', (db) => db.hexFor('Acme', 'PLA', 'Black')],
  ['colour names', (db) => db.colorNames('Acme', 'PLA')], ['nearest colours', (db) => db.nearestColors('PLA', '#000000')],
])) {
  test(`filament database: ${what} fetches the list`, async (t) => {
    const asked = fakeFetch(t, listAnswer);
    const db = createFilamentDb({ DATA_DIR: tempDir('lh-quiet-fdb-') });
    await use(db);
    for (let i = 0; i < 20 && !db.info().count; i++) await tick();
    assert.equal(asked.length, 1);
    assert.equal(db.info().count, 1);
  });
}

test('filament database: a preset with its own weight fetches nothing', async (t) => {
  const asked = fakeFetch(t, listAnswer);
  const db = createFilamentDb({ DATA_DIR: tempDir('lh-quiet-fdb-') });
  assert.equal(db.spoolWeight('Acme', 1000, false), null);
  assert.equal(asked.length, 0);
});

test('filament database: without internet the search answers with a sentence and does not try again at once in the background', async (t) => {
  const asked = fakeFetch(t, offline);
  const db = createFilamentDb({ DATA_DIR: tempDir('lh-quiet-fdb-') });
  const found = await db.search('acme');
  assert.match(String(found.error), /noch nicht geladen.*Internetverbindung/);
  assert.match(String(db.info().error), /kein Abruf möglich/);
  db.colorNames('Acme', 'PLA');
  db.spoolWeight('Acme');
  assert.equal(asked.length, 1);
});

test('filament database: a hanging download does not hang the search', async (t) => {
  fakeFetch(t, () => new Promise(() => {}));
  const db = createFilamentDb({ DATA_DIR: tempDir('lh-quiet-fdb-'), waitMs: 50 });
  const began = Date.now();
  const found = await db.search('acme');
  assert.ok(Date.now() - began < 5000);
  assert.match(String(found.error), /wird gerade geladen/);
});

/** Bambu texts on a database with these printers. @param {any} t @param {[string|null, string|null][]} printers iface, ip @returns {number} fetches */
async function hmsFetches(t, printers) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const asked = fakeFetch(t, async () => ({ ok: true, json: async () => ({ data: {} }) }));
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE printers (iface TEXT, ip TEXT)');
  for (const [iface, ip] of printers) db.prepare('INSERT INTO printers VALUES (?, ?)').run(iface, ip);
  const texts = createHmsTexts({ db, HttpError: Error, DATA_DIR: tempDir('lh-quiet-hms-') }, {
    /** Nothing to store here. */
    setSetting: () => {},
  });
  texts.hmsInfo('0300_9600_0003_0001'); // an unknown or supplement code must not fetch without a Bambu printer either
  t.mock.timers.tick(5 * 60000);
  await tick();
  return asked.length;
}

test('Bambu texts: the empty default printer of a new installation asks nothing', async (t) => {
  assert.equal(await hmsFetches(t, [[null, null]]), 0);
});
test('Bambu texts: a Klipper printer asks nothing', async (t) => {
  assert.equal(await hmsFetches(t, [['moonraker', '192.0.2.1']]), 0);
});
test('Bambu texts: a Bambu printer with an address asks', async (t) => {
  assert.ok(await hmsFetches(t, [['bambu', '192.0.2.1']]) >= 1);
});
test('Bambu texts: a printer entered without interface counts as Bambu', async (t) => {
  assert.ok(await hmsFetches(t, [[null, '192.0.2.1']]) >= 1);
});

/** Settings table with or without the mark. @param {number|null} since */
function markDb(since) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE users (id INTEGER); INSERT INTO users VALUES (1)');
  if (since !== null) db.prepare('INSERT INTO settings VALUES (?, ?)').run(WIZARD_OPEN, JSON.stringify(since));
  return db;
}

test('update search: waits while the wizard is open, at most 24 hours; existing installations search as before', () => {
  assert.equal(wizardHolds(markDb(null)), false, 'no mark: existing installation');
  assert.equal(wizardHolds(markDb(Date.now())), true);
  assert.equal(wizardHolds(markDb(Date.now() - WIZARD_HOLD_MS + 60000)), true);
  assert.equal(wizardHolds(markDb(Date.now() - WIZARD_HOLD_MS - 1000)), false);
  assert.equal(wizardHolds(markDb(Date.now() + 60000)), true, 'clock set back a little');
  assert.equal(wizardHolds(markDb(Date.now() + 3 * WIZARD_HOLD_MS)), false, 'clock far off: no endless wait');
});

test('update search: the timer asks only after the wizard', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const db = markDb(Date.now());
  let runs = 0;
  updateTimers(db, async () => { runs++; return true; });
  t.mock.timers.tick(30 * 60000);
  await tick();
  assert.equal(runs, 0);
  db.prepare('DELETE FROM settings WHERE key = ?').run(WIZARD_OPEN);
  t.mock.timers.tick(10 * 60000);
  await tick();
  assert.ok(runs >= 1);
});

/** The wizard with a stand-in page. @returns {{ page: any, sent: any[], dialog: () => any, buttons: Function[], modal: any }} */
function wizard() {
  const sent = [], buttons = [], closed = [], tour = [], box = { checked: false };
  let dialog = null, modal = { oncancel: null, querySelector: () => box }; // the one dialog of the page
  const page = loadScripts(['folds.js', 'setup.js'], {
    /** Stand-in of the page: storage that says "show the wizard". */
    state: { spools: [] }, location: { origin: 'http://x' }, sessionStorage: { getItem: () => '1', setItem() {}, removeItem() {} },
    /** Records what goes to the server. */
    api: async (m, p, body) => { sent.push([m, p, body]); return []; },
    /** Stand-in of the switch on the status page. */
    statusUpdateSwitch: async (on) => { sent.push(['switch', on]); },
    /** Stand-in of the page: errors and texts. */
    fail: (e) => { throw e; }, usageQuestionHtml: () => '', featSettingsHtml: () => '', TERMS_UNCHECKED: '', esc: String, feat: () => true,
    /** Stand-in of the page: elements. */
    $: () => null, $$: () => [{ addEventListener: (_type, fn) => buttons.push(fn) }], formModal: modal, formEl: () => ({ dataset: {} }),
    /** Stand-in of the page: what to call once the window has been closed. */
    formAfterClose: (fn) => { closed.push(fn); },
    /** Stand-in of the page: storage for "later". */
    localStorage: { getItem: () => null, removeItem() {} },
    /** Stand-in of the page: formOpenModal. */
    formOpenModal: (o) => { dialog = o; },
    /** The guided tour (tour.js): what the wizard asks of it. */
    tourOffer: () => { tour.push('offer'); }, tourAsk: () => { tour.push('ask'); },
  });
  return { page, sent, dialog: () => dialog, buttons, closed, tour };
}
const DONE = ['PUT', 'settings', { setup_wizard_done: true }];
/** A value from the page's vm context as one of this context. @param {unknown} v @returns {any} */
const plain = (v) => JSON.parse(JSON.stringify(v));

test('wizard: the last step stores the choice first and then reports that it is over', async () => {
  const w = wizard();
  w.page.authWizardStep(5);
  await w.dialog().onSubmit({}, { update_check: { checked: false } });
  assert.deepEqual(plain(w.sent), [['switch', false], DONE]);
  assert.deepEqual(w.tour, ['offer']); // the question itself comes with the next page
});

test('wizard: an earlier step does not report the end', async () => {
  const w = wizard();
  w.page.authWizardStep(3);
  w.page.setTimeout = () => 0;
  await w.dialog().onSubmit({}, {});
  assert.deepEqual(plain(w.sent), []);
});

test('wizard: skipped with button counts as over', async () => {
  const w = wizard();
  w.page.authWizardStep(5);
  w.buttons[0]();
  await tick();
  assert.deepEqual(plain(w.sent), [['switch', false], DONE]);
  assert.deepEqual(w.tour, ['offer', 'ask']); // no page follows a skipped wizard: asked here
});

test('wizard: closed with Escape means later, nothing is reported as over', async () => {
  const w = wizard();
  w.page.authWizardStep(5);
  w.closed[0]();
  await tick();
  assert.deepEqual(plain(w.sent), []);
});

test('wizard: a stored gateway address that was left as shown is not written again', async () => {
  const w = wizard();
  const field = { value: 'http://gate.local:3100', defaultValue: 'http://gate.local:3100' };
  /** Stand-in of the page: gate block and address field. */
  w.page.$ = (sel) => (sel === '#wz-gateway' ? { hidden: false } : field);
  assert.equal(await w.page.authWizardGatewaySave(), true);
  assert.deepEqual(plain(w.sent), []);
  field.value = 'http://other.local:3100';
  /** Stand-in of the server: answers with settings. */
  w.page.api = async (m, p, body) => { w.sent.push([m, p, body]); return {}; };
  await w.page.authWizardGatewaySave();
  assert.deepEqual(plain(w.sent), [['PUT', 'settings', { gateway_guest_address: 'http://other.local:3100' }]]);
});

test('wizard: not shown because there are spools already: over as well', async () => {
  const w = wizard();
  w.page.state.spools = [{ id: 1 }];
  await w.page.authMaybeWizard();
  assert.deepEqual(plain(w.sent), [DONE]);
});

/** Programs as on a Linux machine with ClamAV: every one exists, "--version" names signature number 28194. @param {any} t @returns {void} */
function fakeClamPrograms(t) {
  t.mock.method(childProcess, 'spawn', (_cmd, args) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(), stderr: new EventEmitter(),
      /** Nothing to end. */
      kill() {},
    });
    setImmediate(() => {
      if (args[0] === '--version') child.stdout.emit('data', 'ClamAV 1.4.7/28194/Mon Jan  5 09:30:00 2026\n');
      child.emit('close', 0);
    });
    return child;
  });
  syncBuiltinESMExports();
}

/** Virus scanner as on Linux with own signatures. @param {any} t @param {boolean} needed @returns {Promise<number>} DNS questions to ClamAV */
async function clamQuestions(t, needed) {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
  fakeClamPrograms(t);
  const questions = t.mock.method(dns.promises, 'resolveTxt', async () => [['1.4.7:63:28194:0']]);
  try {
    const dir = tempDir('lh-quiet-av-');
    fs.mkdirSync(path.join(dir, 'clamav'));
    fs.writeFileSync(path.join(dir, 'clamav', 'daily.cvd'), '');
    const scan = createVirusScan({ DATA_DIR: dir, needed: () => needed });
    for (let i = 0; i < 100 && !scan.info().engine; i++) await tick();
    assert.match(String(scan.info().engine), /ClamAV/);
    return questions.mock.callCount();
  } finally {
    Object.defineProperty(process, 'platform', platform);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
}

test('ClamAV: no DNS question while no uploads have to be scanned', async (t) => {
  assert.equal(await clamQuestions(t, false), 0);
});
test('ClamAV: DNS question when print wishes are on', async (t) => {
  assert.ok(await clamQuestions(t, true) >= 1);
});
