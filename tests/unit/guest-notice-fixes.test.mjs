// Guests and notifications together: what a page or a message says has to match what is there (review 13, findings f13m).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { cut, source } from './browser-source.mjs';
import { createStatus, createStatusSecurity } from '../../layerholm/lib/core/status.js';
import { createBotWorkshopCommands } from '../../layerholm/lib/bot/bot-workshop.js';
import { namesStock } from '../../layerholm/lib/bot/bot-format.js';
import { BOOK_BY_BUTTON, RATE_BY_BUTTON } from '../../layerholm/lib/mail/notify-words.js';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { pickupVisibility } from '../../layerholm/gateway/lib/wish-pickup.js';
import { createGatewayPickup } from '../../layerholm/lib/gateway/gateway-pickup-routes.js';
import { HttpError } from './http-fakes.mjs';
import { timesText } from '../../layerholm/lib/util/util.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Text of a file of the repo. @param {string} file @returns {string} */
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('guest page: opening a wish on a freshly loaded page brings the photo card for a message', async () => {
  const gateway = path.join(ROOT, 'layerholm', 'gateway', 'public');
  const seen = { paths: /** @type {string[]} */ ([]), photos: false };
  /** Stand-in for what the page script provides besides the two files under test. */
  const quiet = () => {};
  const ctx = vm.createContext({ guestOpt: null, guestStops: quiet, guestInterval: quiet, guestExpired: quiet,
    /** Stand-in request. @param {string} url @returns {Promise<object>} */
    async guestSend(url) {
      seen.paths.push(url);
      return { status: 200, data: url === '/api/wishes/options' ? { images: { on: true } } : { unread: 0 } };
    } });
  vm.runInContext(fs.readFileSync(path.join(gateway, 'guest-image.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(gateway, 'guest-wishes.js'), 'utf8'), ctx);
  /** Stand-in for drawing: note what is offered at that moment. */
  ctx.guestDetailShow = () => { seen.photos = ctx.guestImagesOn(); };
  await ctx.guestDetail('abcdefghijkl');
  assert.ok(seen.photos, `photos are offered when the wish is drawn (asked: ${seen.paths.join(', ')})`);
});

test('guest page: a picked up wish shows no pickup date that looks like one still to come', () => {
  const row = { appointment_day: '2026-12-28', appointment_time: '18:00', appointment_by: 'guest', appointment_state: 'confirmed' };
  assert.equal(pickupVisibility({ ...row, state: 'ready_for_pickup' }).appointment.text, 'Termin steht fest');
  assert.equal(pickupVisibility({ ...row, state: 'collected' }).appointment, null);
});

test('pickup card: a picked up wish offers no date the guest would never see', () => {
  /** Stand-in for the helpers of the page. @returns {string} */
  const empty = () => '';
  const ctx = vm.createContext({ esc: String, fmtDate: String, today: empty, daysFromToday: empty, DATE_APPOINTMENT_DAYS: 1,
    /** Admin with the feature on. @returns {boolean} */
    feat: () => true, isAdmin: () => true });
  const page = source('gateway-pickup.js');
  vm.runInContext(page.slice(0, page.indexOf('/** Suffix after every confirmation')), ctx);
  const wish = { id: 1, gateway_ref: 'abc', ready_for_pickup: 1 };
  assert.match(ctx.pickupHtml({ ...wish, status: 'printed' }), /Termin vorschlagen/);
  assert.doesNotMatch(ctx.pickupHtml({ ...wish, status: 'collected' }), /Termin vorschlagen|Abholbereit melden/);
  assert.match(ctx.pickupHtml({ ...wish, status: 'collected' }), /Hinweis speichern/);
});

test('"Fertig bis" says before saving that it needs a project, unless the wish has one', () => {
  /** Stand-in for the date helpers. @returns {string} */
  const empty = () => '';
  const ctx = vm.createContext({ esc: String, fmtDate: String, dateAttrs: empty, daysFromToday: empty, DATE_APPOINTMENT_DAYS: 1 });
  vm.runInContext(cut(source('print-wishes.js'), 'function wishAppointmentFormHtml'), ctx);
  assert.match(ctx.wishAppointmentFormHtml({ state: null }, ''), /braucht ein Projekt\. Gibt es noch keins, legt Layerholm es dafür an/);
  assert.doesNotMatch(ctx.wishAppointmentFormHtml({ state: { text: 'Geplant' } }, ''), /braucht ein Projekt/);
});

test('withdrawn wish: the note names only what is still there', () => {
  const ctx = vm.createContext({});
  vm.runInContext(cut(source('gateway-pickup.js'), 'function wishLeftoverHtml'), ctx);
  /** @param {object|null} state @param {boolean} queued @returns {string} */
  const note = (state, queued) => ctx.wishLeftoverHtml({ status: 'withdrawn', state, queued });
  assert.match(note(null, true), /Der Eintrag in der Warteschlange ist noch da/);
  assert.doesNotMatch(note(null, true), /Projekt/);
  assert.match(note({}, false), /Das Projekt ist noch da/);
  assert.doesNotMatch(note({}, false), /Warteschlange/);
  assert.match(note({}, true), /Projekt und Eintrag/);
  assert.equal(note(null, false), '');
  // source guard: wiring of the field the page test above reads
  assert.match(read('layerholm/lib/printing/print-wishes.js'), /queued: Boolean\(/, 'the app delivers the field the page reads');
});

test('workshop dialog for a wish names no limits of guests', () => {
  // source guard: the sentence is a constant, no function to run
  assert.doesNotMatch(cut(source('print-wishes.js'), 'const WISH_FREE_FIELDS'), /als Gast/);
});

/** Pickup routes with one printed wish of the gateway. @param {boolean} connected @returns {Promise<any>} answer of PUT …/pickup */
async function pickupAnswer(connected) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE wishes (id INTEGER PRIMARY KEY, gateway_ref TEXT, status TEXT, ready_for_pickup INTEGER, pickup_hint TEXT, finished_photo TEXT,
    finished_photo_sent TEXT, appointment_day TEXT, appointment_time TEXT, appointment_by TEXT, appointment_state TEXT, updated_at TEXT);
    INSERT INTO wishes (id, gateway_ref, status) VALUES (1, 'abcdefghijkl', 'printed')`);
  let answer = null;
  /** Keep what the route sends. @param {any} _res @param {number} _code @param {any} body */
  const send = (_res, _code, body) => { answer = body; };
  const routes = createGatewayPickup({ db, HttpError, send,
    readBody: async () => ({ ready_for_pickup: true }), featOn: () => true, today: () => '2026-12-24', dataDir: os.tmpdir(), connected: () => connected });
  await routes.handle({ method: 'PUT' }, {}, ['gateway', 'wish', '1', 'pickup']);
  return answer;
}

test('pickup: while the gateway does not answer, no "at most 20 seconds" is promised', async () => {
  for (const [connected, expected] of /** @type {const} */ ([[false, /sobald der Gast-Zugang wieder erreichbar ist/], [true, /höchstens 20 Sekunden/]])) {
    const view = await pickupAnswer(connected);
    const said = [];
    /** Stand-in request. @returns {Promise<object>} */
    const api = async () => view;
    const ctx = vm.createContext({ api, toast: said.push.bind(said) });
    const page = source('gateway-pickup.js');
    vm.runInContext(page.slice(page.indexOf('const PICKUP_INTERVAL_HINT'), page.indexOf('/** Upload a photo')), ctx);
    await ctx.pickupSend('1', {}, () => {}, 'Als abholbereit gemeldet.');
    assert.match(said[0], expected);
  }
});

/** Text of the notification line of "Mehr › Status". @param {string} channel @param {string} error @returns {string} */
function statusLine(channel, error) {
  /** A service that does nothing. @returns {undefined} */
  const nothing = () => undefined;
  /** A service whose answer is empty. @returns {object} */
  const empty = () => ({});
  const services = { publicConfig: empty, summary: empty, state: empty };
  const core = /** @type {any} */ ({ appVersion: '', DATA_DIR: os.tmpdir(), offsite: services, ha: services, spoolmanApi: services, receiptArchive: services });
  core.notifications = { lastError: error.toString.bind(error) };
  core.notifyConfig = Object.bind(null, { channel });
  core.late = { statusSecurityAndStock: nothing, updateState: empty };
  core.backup = { statusRows: nothing };
  core.storage = { drives: Array.bind(null, 0) };
  core.printersOverview = core.listBackups = core.storage.drives;
  core.settingsView = empty;
  core.db = new DatabaseSync(':memory:');
  createStatus(core);
  return core.systemStatus().items.find((/** @type {any} */ i) => i.name === 'Benachrichtigungen').text;
}

test('status: the error of a destination names it once', () => {
  assert.equal(statusLine('ntfy', 'ntfy: 503'), 'ntfy: 503');
  assert.equal(statusLine('telegram', 'Telegram: Bad Gateway'), 'Telegram: Bad Gateway');
  assert.equal(statusLine('email', 'Mailserver antwortet nicht'), 'E-Mail: Mailserver antwortet nicht');
});

/** Text of the virus scanner line with signatures of this age. @param {Date} signatures @returns {string} */
function scannerLine(signatures) {
  const scanner = { engine: 'ClamAV', ready: true, note: '', signatures: signatures.toISOString() };
  const core = /** @type {any} */ ({ DATA_DIR: os.tmpdir(), virusScan: { info: Object.bind(null, scanner) } });
  core.functionAn = Boolean.bind(null, false);
  core.platformInfo = Object.bind(null, {});
  core.filamentDb = { info: Object.bind(null, {}) };
  core.db = new DatabaseSync(':memory:');
  const lines = /** @type {string[][]} */ ([]);
  createStatusSecurity(core);
  core.statusSecurityAndStock((/** @type {string[]} */ ...line) => lines.push(line));
  return lines.find(([, name]) => name === 'Virenscanner')?.[3] ?? '';
}

test('status: signatures are "von heute" only on the same calendar day, not for 24 hours', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-24T07:00:00Z').getTime() });
  assert.match(scannerLine(new Date('2026-12-24T01:00:00Z')), /Signaturen von heute/);
  assert.match(scannerLine(new Date('2026-12-23T12:00:00Z')), /Signaturen 1 Tag alt \(23\.12\.2026\)/);
});

test('Telegram /kosten names the month in words', () => {
  const data = { costs: Object.bind(null, { rows: [], byCat: [], total: 0 }) };
  const bot = createBotWorkshopCommands(/** @type {any} */ ({ data }));
  assert.equal(bot.cmdCosts('2026-12'), 'Keine Ausgaben im Dezember 2026.');
});

test('Telegram: a short search for material and colour is a search, a question is not', () => {
  for (const q of ['petg blau', 'PLA grün', 'tpu', 'petg-cf schwarz']) assert.ok(namesStock(q), q);
  for (const q of ['thanks', 'blau', 'petg trocknen', 'danke dir']) assert.ok(!namesStock(q), q);
  // source guard: wiring of the helper run above
  assert.match(read('layerholm/lib/bot/bot.js'), /isWhereQuestion \|\| namesStock\(query\)/);
});

test('"1 Mal" reads as a word', () => {
  assert.equal(timesText(1), 'genau einmal');
  assert.equal(timesText(3), '3 Mal');
  // source guard: no wording left that bypasses the helper run above
  assert.doesNotMatch(read('layerholm/lib/gateway/gateway-security.js') + read('layerholm/lib/gateway/gateway-start.js'), /\} Mal /);
});

test('Telegram group: no sentence about buttons it does not get; the own chat keeps it', async (t) => {
  const bodies = /** @type {Record<string, any>} */ ({});
  /** Telegram stand-in. @param {any} _url @param {any} options @returns {Promise<Response>} */
  const telegram = async (_url, options) => {
    const body = JSON.parse(String(options.body));
    bodies[body.chat_id] = body;
    return Response.json({ ok: true, result: {} });
  };
  t.mock.method(globalThis, 'fetch', telegram);
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT); CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  const settings = { tg_token: '1:t', tg_chat: '42', tg_group: '-100', tg_group_types: ['print'], notify_channel: 'telegram' };
  /** No webhooks, no job events. @returns {null} */
  const nothing = () => null;
  const n = createNotifications(/** @type {any} */ ({ db, getSettings: () => settings, featOn: () => true, getInterface: nothing, eventFromNotify: nothing }));
  for (const [key, sentence] of [['book', BOOK_BY_BUTTON], ['rate', `Rollen prüfen ${RATE_BY_BUTTON}.`]]) {
    await n.notify('print', key, { title: 'Druck fertig', text: 'x', html: `<i>${sentence}</i>`, buttons: [[{ text: 'Gut', data: 'x' }]] });
    assert.match(bodies['42'].text, /[Uu]nten/, `${key}: own chat`);
    assert.doesNotMatch(bodies['-100'].text, /[Uu]nten/, `${key}: group`);
    assert.match(bodies['-100'].text, /in der App/i);
  }
});

/** What the settings and the handbook call urgent. */
const URGENT = ['Druckerfehler', 'Pausen', 'Abbrüche', 'Druckstart', 'Trockner', 'Notfall-Knopf', 'Rauchmelder', 'Drucker-Zertifikat', 'Speicher',
  'Sicherung', 'Belegarchiv', 'Sicherungsverschlüsselung', 'Gast-Zugang', 'Sicherheitsmeldungen', 'Virenfund'];

test('quiet hours: settings and handbook list every source of urgent messages', () => {
  const settings = read('layerholm/public/settings.js').replace(/\s+/g, ' ');
  const app = /In der Ruhezeit kommt nur Dringendes sofort: ([^<]*?)\. Den Rest/.exec(settings)?.[1] ?? '';
  const book = /Dringendes kommt sofort: (.*?)\.\s\*\*Geht/.exec(read('docs/handbook.md'))?.[1] ?? '';
  for (const word of URGENT) {
    // source guard: two lists of words that have to stay complete
    assert.ok(app.includes(word), `settings: ${word}`);
    // source guard: the handbook half of the same list
    assert.ok(book.includes(word), `handbook: ${word}`);
  }
  // a new source of urgent messages has to be added to both lists (and to URGENT above)
  const lib = path.join(ROOT, 'layerholm');
  const files = [...fs.readdirSync(path.join(lib, 'lib'), { recursive: true }).map((f) => `lib/${String(f).replaceAll('\\', '/')}`), 'server.js']
    .filter((f) => f.endsWith('.js'));
  const urgent = files.filter((f) => /urgent: true|urgent: kind|priority: (4|NTFY_HIGH|PRIORITY_ERROR|PRIORITY_FULL|levelNow|NIGHTLY_FAILURE|FAILURE_PRIORITY)/
    .test(fs.readFileSync(path.join(lib, f), 'utf8'))).sort();
  // source guard: a new sender of urgent messages has to be added to both lists
  assert.deepEqual(urgent, ['lib/auth/detector-outage.js', 'lib/auth/security.js', 'lib/backup/backup-test.js', 'lib/backup/backup.js', 'lib/backup/backups.js',
    'lib/backup/offsite.js',
    'lib/billing/receipt-archive.js', 'lib/db/storage.js', 'lib/gateway/gateway-outage.js', 'lib/gateway/gateway-security.js', 'lib/guests/wish-files.js',
    'lib/mail/notify-safety.js', 'lib/printers/printer-messages.js', 'lib/printing/order-message.js', 'lib/printing/print-start-check.js', 'server.js']);
});
