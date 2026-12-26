// german-all: allow legacy names (step 17 moves the stored German words of the AI results, of the AI provider and of the kinds of phone notifications;
// the old form is the input and the expected output of the way back)
// Package 5, names version 17: (1) ai_jobs.result: orders[].mail_type and orders[].items[].category are English; (2) settings.ai_provider "off" instead of the
// German word; (3) the kinds of phone notifications (keys of notify_types, list tg_group_types, webhooks.events, notify_queue.type) are English.
// Each part: forward, way back, second run changes nothing, restored old backup, unreadable data stays. Readers accept both words.
// Run: node --test tests/unit/ai-notify-legacy.test.mjs
import scenario from 'node:test';
import check from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate } from '../../layerholm/lib/db/names-migration.js';
import { valuesRename, valuesMigrationNeeded } from '../../layerholm/lib/db/values-migration.js';
import { valuesBackPlan, valuesBackRun } from '../../layerholm/lib/db/names-rollback.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { dataFolderFrom, noLog, wayBackTo16 } from './names-step-helpers.mjs';
import { createAiMatching } from '../../layerholm/lib/ai/ai-assignment.js';
import { createAiSettings } from '../../layerholm/lib/ai/ai-settings.js';
import { llmConfig, llmOn } from '../../layerholm/lib/ai/llm.js';
import { orderWithWords, providerWord, storedWord } from '../../layerholm/lib/ai/ai-words.js';
import { notifyKeysWord, notifyTypeWord } from '../../layerholm/lib/mail/notify-words.js';
import { createInterface } from '../../layerholm/lib/core/interface.js';
import { SECURITY_KIND } from '../../layerholm/lib/gateway/gateway-security.js';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { HttpError } from './http-fakes.mjs';

const folder = tempDir('lh-p5-ai-');
scenario.after(() => fs.rmSync(folder, { recursive: true, force: true }));

/** Reads the prepared body of a fake request. @param {any} req @returns {Promise<any>} */
const bodyOf = async (req) => req.body;

/** A stored result as the version before writes it, and in the new form. */
const OLD_RESULT = [
  { mail_type: 'bestellbestaetigung', shop: 'Shop',
    items: [{ category: 'filament', name: 'PLA' }, { category: 'zubehoer', name: 'Duese' },
      { category: 'ersatzteil', name: 'Teil' }, { category: 'sonstiges', name: 'Gutschein' }] },
  { mail_type: 'versandbestaetigung', items: [] },
  { mail_type: 'zahlungsbeleg', items: [{ category: 'sonstiges' }] },
  { mail_type: 'sonstiges', items: [{ name: 'ohne Kategorie' }] },
];
const NEW_RESULT = [
  { mail_type: 'order_confirmation', shop: 'Shop',
    items: [{ category: 'filament', name: 'PLA' }, { category: 'accessory', name: 'Duese' },
      { category: 'spare_part', name: 'Teil' }, { category: 'other', name: 'Gutschein' }] },
  { mail_type: 'shipping_confirmation', items: [] },
  { mail_type: 'payment_receipt', items: [{ category: 'other' }] },
  { mail_type: 'other', items: [{ name: 'ohne Kategorie' }] },
];
const OLD_TYPES = { print: true, mahnung: false, pforte: false, belegarchiv: true, pforte_sicherheit: true };
const NEW_TYPES = { print: true, dunning: false, gateway: false, receipt_archive: true, gateway_security: true };

/**
 * A database with the tables of the parts of this step and some rows (the old form).
 * @returns {DatabaseSync}
 */
function oldDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE ai_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT, result TEXT);
    CREATE TABLE webhooks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, events TEXT NOT NULL DEFAULT '["*"]');
    CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT)`);
  const put = db.prepare('INSERT INTO settings VALUES (?, ?)');
  put.run('ai_provider', '"aus"');
  put.run('notify_types', JSON.stringify(OLD_TYPES));
  put.run('tg_group_types', JSON.stringify(['print', 'mahnung', 'pforte']));
  db.prepare('INSERT INTO ai_jobs (status, result) VALUES (?, ?)').run('done', JSON.stringify(OLD_RESULT));
  db.prepare('INSERT INTO ai_jobs (status, result) VALUES (?, ?)').run('queued', null);
  db.prepare('INSERT INTO webhooks (name, events) VALUES (?, ?)').run('hook', JSON.stringify(['print', 'mahnung', 'belegarchiv']));
  db.prepare('INSERT INTO webhooks (name) VALUES (?)').run('all');
  db.prepare('INSERT INTO notify_queue (ts, type, msg) VALUES (?, ?, ?)').run('2026-12-20', 'mahnung', '{}');
  db.prepare('INSERT INTO notify_queue (ts, type, msg) VALUES (?, ?, ?)').run('2026-12-20', 'print', '{}');
  return db;
}
/** The rows of this step in a readable form. @param {DatabaseSync} db @returns {Record<string, any>} */
function state(db) {
  /** One setting, parsed. @param {string} k key @returns {any} */
  const setting = (k) => JSON.parse(String(/** @type {any} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(k)).value));
  return {
    provider: setting('ai_provider'), types: setting('notify_types'), group: setting('tg_group_types'),
    results: db.prepare('SELECT result FROM ai_jobs ORDER BY id').all().map((r) => (r.result === null ? null : JSON.parse(String(r.result)))),
    hooks: db.prepare('SELECT events FROM webhooks ORDER BY id').all().map((r) => JSON.parse(String(r.events))),
    queue: db.prepare('SELECT type FROM notify_queue ORDER BY id').all().map((r) => r.type),
  };
}
const OLD_STATE = { provider: 'aus', types: OLD_TYPES, group: ['print', 'mahnung', 'pforte'], results: [OLD_RESULT, null],
  hooks: [['print', 'mahnung', 'belegarchiv'], ['*']], queue: ['mahnung', 'print'] };
const NEW_STATE = { provider: 'off', types: NEW_TYPES, group: ['print', 'dunning', 'gateway'], results: [NEW_RESULT, null],
  hooks: [['print', 'dunning', 'receipt_archive'], ['*']], queue: ['dunning', 'print'] };

scenario('update: AI results, provider, notification kinds in all four places are English; unknown words and "*" stay; a second run does nothing', () => {
  const db = oldDb();
  check.equal(valuesMigrationNeeded(db), true);
  valuesRename(db);
  check.deepEqual(state(db), NEW_STATE);
  check.equal(valuesMigrationNeeded(db), false);
  const again = state(db);
  valuesRename(db);
  check.deepEqual(state(db), again, 'the second run changes nothing');
  db.close();
});

scenario('way back (to a version that does not know step 17): exactly the old form; a version that knows step 17 gets nothing back', () => {
  const db = oldDb();
  valuesRename(db);
  valuesRename(db, noLog, true, 17);
  check.deepEqual(state(db), NEW_STATE, 'known = 17: nothing goes back');
  valuesRename(db, noLog, true, 16);
  check.deepEqual(state(db), OLD_STATE);
  check.equal(valuesMigrationNeeded(db, true, 16), false, 'a second run of the way back does nothing');
  db.close();
});

scenario('restoring an old backup: valuesRename (the call of lib/db/trash.js) brings it to the new form', () => {
  const db = oldDb();
  valuesRename(db);
  check.deepEqual(state(db), NEW_STATE);
  db.close();
});

scenario('a list that already holds the new word does not get it twice; a key under both names keeps the new value', () => {
  const db = oldDb();
  db.prepare("UPDATE settings SET value = ? WHERE key = 'tg_group_types'").run(JSON.stringify(['dunning', 'mahnung', 'print']));
  db.prepare("UPDATE settings SET value = ? WHERE key = 'notify_types'").run(JSON.stringify({ mahnung: false, dunning: true }));
  valuesRename(db);
  check.deepEqual(state(db).group, ['dunning', 'print']);
  check.deepEqual(state(db).types, { dunning: true });
  db.close();
});

scenario('unreadable or foreign data stays byte for byte (no object, no list, broken text, other provider)', () => {
  const db = oldDb();
  db.exec("UPDATE settings SET value = '{kaputt' WHERE key IN ('notify_types', 'tg_group_types')");
  db.exec("UPDATE settings SET value = '\"ollama\"' WHERE key = 'ai_provider'");
  db.exec("UPDATE ai_jobs SET result = 'kein json' WHERE id = 1; UPDATE webhooks SET events = '{\"a\":1}' WHERE id = 1");
  valuesRename(db);
  const rows = Object.fromEntries(/** @type {any[]} */ (db.prepare('SELECT key, value FROM settings').all()).map((r) => [r.key, r.value]));
  check.equal(rows['notify_types'], '{kaputt');
  check.equal(rows['tg_group_types'], '{kaputt');
  check.equal(rows['ai_provider'], '"ollama"');
  check.equal(/** @type {any} */ (db.prepare('SELECT result FROM ai_jobs WHERE id = 1').get()).result, 'kein json');
  check.equal(/** @type {any} */ (db.prepare('SELECT events FROM webhooks WHERE id = 1').get()).events, '{"a":1}');
  db.close();
});

scenario('a database without the tables (new installation, minimal test database) is not touched and does not fail', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  check.equal(valuesMigrationNeeded(db), false);
  valuesRename(db);
  db.close();
});

scenario('way back through the program (names-rollback): version 16 gets the old form, version 17 asks for nothing', async () => {
  const source = oldDb();
  valuesRename(source);
  const { data, file } = dataFolderFrom(folder, 'back', source, 17);
  source.close();
  const db = await wayBackTo16(data, file);
  check.deepEqual(state(db), OLD_STATE);
  db.close();
  check.equal(valuesBackPlan({ dataDir: data, namesVersion: 16 }).needed, false);
});

scenario('words: the readers know both forms, every other value stays', () => {
  check.equal(storedWord('bestellbestaetigung'), 'order_confirmation');
  check.equal(storedWord('order_confirmation'), 'order_confirmation');
  check.equal(storedWord('filament'), 'filament');
  check.equal(storedWord(undefined), undefined);
  check.equal(providerWord('aus'), 'off');
  check.equal(providerWord('ollama'), 'ollama');
  check.equal(notifyTypeWord('mahnung'), 'dunning');
  check.equal(notifyTypeWord('dry'), 'dry');
  check.deepEqual(notifyKeysWord({ mahnung: false, print: true }), { dunning: false, print: true });
  check.deepEqual(notifyKeysWord({ mahnung: false, dunning: true }), { dunning: true });
  const order = { mail_type: 'sonstiges', items: [{ category: 'zubehoer' }, null] };
  check.deepEqual(orderWithWords(order), { mail_type: 'other', items: [{ category: 'accessory' }, null] });
  check.equal(order.mail_type, 'sonstiges', 'the stored object stays');
});

scenario('AI provider: a stored old word means "off" and never falls through to Ollama; PUT ai/settings accepts the old word and stores the new one', () => {
  const settings = { ai_url: 'http://10.0.0.5:11434', ai_model: 'm' };
  for (const word of ['aus', 'off']) {
    const cfg = llmConfig({ ...settings, ai_provider: word }, {});
    check.equal(cfg.provider, 'off', word);
    check.equal(llmOn(cfg), false, word);
  }
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const { saveSettings } = createAiSettings({ db, HttpError });
  saveSettings({ ai_provider: 'aus' });
  check.equal(JSON.parse(String(/** @type {any} */ (db.prepare("SELECT value FROM settings WHERE key = 'ai_provider'").get()).value)), 'off');
  check.throws(() => saveSettings({ ai_provider: 'gibtsnicht' }), /Unbekannter KI-Anbieter/);
  db.close();
});

scenario('proposal for a goods receipt: a job stored with the old words gives the same answer as one with the new words', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec('CREATE TABLE IF NOT EXISTS ai_alias (kind TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL, PRIMARY KEY (kind, src))');
  const { mapOrder } = createAiMatching({ db, round2: (n) => Math.round(n * 100) / 100 });
  /** @param {any} mailType @param {any} category @returns {any} */
  const order = (mailType, category) => ({ mail_type: mailType, shop: 'Shop', order_number: '12345', order_date: '2026-12-01', total: 25, currency: 'EUR',
    items: [{ category, name: 'Gutschein Geschenk', brand: null, quantity: 1, line_total: 25 }] });
  const cases = [['bestellbestaetigung', 'order_confirmation', 'sonstiges', 'other'], ['zahlungsbeleg', 'payment_receipt', 'ersatzteil', 'spare_part'],
    ['versandbestaetigung', 'shipping_confirmation', 'zubehoer', 'accessory']];
  for (const [oldType, newType, oldCat, newCat] of cases) {
    const fromOld = mapOrder(order(oldType, oldCat)), fromNew = mapOrder(order(newType, newCat));
    check.deepEqual(fromOld, fromNew, oldType);
    check.equal(fromNew.mail_type, newType);
    check.equal(fromNew.raw_items[0].category, newCat);
  }
  check.equal(mapOrder(order('unbekannt', 'other')).mail_type, 'other', 'an unknown type becomes "other"');
  const spare = /** @type {any} */ (mapOrder(order('order_confirmation', 'spare_part'))).items[0];
  check.equal(spare.category, 'Ersatzteile', 'the category "spare_part" gives the cost category of spare parts');
  db.close();
});

scenario('webhooks: an old kind in a request becomes the new one (a script that still names "mahnung" keeps its subscription)', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  /** @type {any} */
  let answer = null;
  /** Keeps the body of the answer. @param {any} _res @param {number} _code @param {any} body @returns {void} */
  const send = (_res, _code, body) => { answer = body; };
  const known = { print: 'x', dunning: 'x', gateway: 'x', receipt_archive: 'x' };
  const api = createInterface({ db, HttpError, send, readBody: bodyOf, featOn: () => true, logEvent: noLog, notifyTypes: () => known, appUrl: () => '' });
  const admin = { role: 'admin', name: 'Admin' };
  const body = { name: 'h', url: 'http://127.0.0.1:9/hook', events: ['mahnung', 'pforte', 'print', 'nonsense'] };
  await api.handle({ method: 'POST', body, headers: {} }, {}, ['interface', 'hooks'], admin);
  check.deepEqual(answer.events, ['dunning', 'gateway', 'print']);
  db.close();
});

/**
 * The notifications module over a database with the settings and the queue (the routes it needs are stubs).
 * @param {DatabaseSync} db
 * @returns {ReturnType<typeof createNotifications>}
 */
function notificationsOn(db) {
  const saved = /** @type {Record<string, any>} */ ({});
  /** Settings of the database (parsed) with what was saved on top. @returns {Record<string, any>} */
  const getSettings = () => {
    const stored = /** @type {any[]} */ (db.prepare('SELECT key, value FROM settings').all());
    return { ...Object.fromEntries(stored.map((r) => [r.key, JSON.parse(String(r.value))])), ...saved };
  };
  /** Keeps a saved setting. @param {string} k key @param {any} v value @returns {void} */
  const setSettingValue = (k, v) => { saved[k] = v; };
  /** Answer of a route: the body itself. @param {any} _r @param {number} _c @param {any} body @returns {any} */
  const reply = (_r, _c, body) => body;
  return createNotifications(/** @type {any} */ ({
    db, HttpError, today: () => '2026-12-10', getRow: () => undefined, readBody: bodyOf, reply, setSettingValue, queryId: () => 0, getSettings,
    effRemaining: () => null, spoolLabel: () => '', listShopping: () => [], featOn: () => true, getInterface: () => null, eventFromNotify: noLog, buildJobDoneMsg: () => ({}),
  }));
}

scenario('notifications: the body of PUT notify/config and of the Telegram group may still use old kinds; every kind a caller names is known (SECURITY_KIND)', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT);'
    + ' CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  const notifications = notificationsOn(db);
  check.ok(Object.hasOwn(notifications.NOTIFY_TYPES, SECURITY_KIND), 'the kind of the security notices of the gateway is a known kind');
  for (const kind of ['dunning', 'gateway', 'gateway_security', 'certificate', 'receipt_archive']) check.ok(Object.hasOwn(notifications.NOTIFY_TYPES, kind), kind);
  for (const old of ['mahnung', 'pforte', 'pforte_sicherheit', 'zertifikat', 'belegarchiv']) check.ok(!Object.hasOwn(notifications.NOTIFY_TYPES, old), old);
  /** PUT notify/config with a body. @param {any} body @returns {any} */
  const put = (body) => notifications.notifyRoutes({ req: { body, headers: {} }, res: {}, url: new URL('http://x/'), method: 'PUT', action: 'config' });
  const config = await put({ types: { mahnung: false, belegarchiv: false } });
  check.equal(config.types.dunning, false, 'the old key switches the new kind off');
  check.equal(config.types.receipt_archive, false);
  check.equal(config.types.print, true);
  db.close();
});
