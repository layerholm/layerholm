// A restore and the state of the messages (lib/db/restore-notices.js): into this installation the state stays as it is, or old webhooks would go out
// again; into a new installation the reported marks come from the backup, the waiting messages do not.
// Counter-test: without noticesKeep in lib/db/trash.js the first test finds the old webhook and the old phone message again, the second one too.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createInvoice } from '../../layerholm/lib/billing/invoice.js';
import { createHookSender } from '../../layerholm/lib/core/webhook-queue.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** Transaction of the practice database. @param {DatabaseSync} db */
const inOneStep = (db) => (/** @type {() => void} */ work) => { db.exec('BEGIN'); work(); db.exec('COMMIT'); };

/** A fresh installation with the tables a restore and the webhook queue touch. @returns {DatabaseSync} */
function freshDb() {
  const db = new DatabaseSync(path.join(tempDir('lh-notices-'), 'layerholm.db'));
  setupSchema(db);
  createStockWorkshopTables(db);
  createInvoice({ db, HttpError, send: () => true, readBody: async () => ({}), getSettings: () => ({}), today: () => '2026-12-26', transaction: inOneStep(db) });
  db.exec('CREATE TABLE IF NOT EXISTS sessions (user_id INTEGER, token TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS webhooks (id INTEGER PRIMARY KEY, name TEXT, url TEXT, events TEXT, secret TEXT, active INTEGER)');
  return db;
}
/** Marks in alert_state. @param {DatabaseSync} db @param {Record<string, string>} rows */
function marks(db, rows) {
  for (const [k, v] of Object.entries(rows)) db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(k, v);
}
/** A message waiting for the phone. @param {DatabaseSync} db @param {string} text */
const phone = (db, text) => db.prepare("INSERT INTO notify_queue (ts, type, msg) VALUES ('t', 'x', ?)").run(JSON.stringify({ text }));
/** Keys in alert_state. @param {DatabaseSync} db */
const keys = (db) => db.prepare('SELECT key FROM alert_state ORDER BY key').all().map((r) => r.key);
/** Texts that wait for the phone. @param {DatabaseSync} db */
const texts = (db) => db.prepare('SELECT msg FROM notify_queue ORDER BY id').all().map((r) => JSON.parse(String(r.msg)).text);

/** The state of the day of the backup: things reported and waiting. */
function oldBackup() {
  const db = freshDb(), file = path.join(tempDir('lh-notices-bk-'), 'layerholm-2026-11-28.db');
  marks(db, { 'n:stock:1': '2026-11-28T00:00:00Z', 'w:job:1': 'sent:2026-11-28T00:00:00Z', 'hook:old': '{}', 'resend:old': '{}', 'pace:hook:1': '{}',
    'badge:first': '2026-11-01' });
  phone(db, 'old message');
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  db.close();
  return file;
}
/** Restore `file` into `db`. @param {DatabaseSync} db @param {string} file @param {boolean} keepCredentials */
const restore = (db, file, keepCredentials) => createTrash({ db, HttpError, transaction: inOneStep(db), deviceId: 'd' })
  .restoreBackup(file, { keepCredentials });

test('restore into this installation: the state of the messages stays as it is now, marks of the data come from the backup', () => {
  const db = freshDb();
  marks(db, { 'n:stock:1': '2026-11-28T00:00:00Z', 'n:stock:2': '2026-12-20T00:00:00Z', 'hook:new': '{}' });
  phone(db, 'new message');
  restore(db, oldBackup(), true);
  assert.deepEqual(keys(db), ['badge:first', 'hook:new', 'n:stock:1', 'n:stock:2']);
  assert.deepEqual(texts(db), ['new message']);
});

test('move into a new installation: reported marks come along, nothing that waits to be sent', () => {
  const db = freshDb();
  restore(db, oldBackup(), false);
  assert.deepEqual(keys(db), ['badge:first', 'n:stock:1', 'w:job:1']);
  assert.deepEqual(texts(db), []);
});

// The smoke watch holds its alarm and its outages in memory (lib/auth/security.js), and a running dryer is an outlet that is on right now: a row of
// the backup day would be read after the next start and lock switches or switch off.
test('a running alarm, detector outages and a running dryer stay those of this installation', () => {
  const file = path.join(tempDir('lh-notices-run-'), 'layerholm-2026-11-28.db'), old = freshDb(), db = freshDb();
  const names = ['dryer_run', 'smoke_outage', 'smoke_running'];
  for (const k of names) old.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(k, '"then"');
  old.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  old.close();
  db.prepare("INSERT INTO settings (key, value) VALUES ('dryer_run', '\"now\"')").run();
  restore(db, file, true);
  const rows = db.prepare('SELECT key, value FROM settings WHERE key IN (?, ?, ?)').all(...names);
  assert.deepEqual(rows.map((r) => [r.key, r.value]), [['dryer_run', '"now"']]);
});

test('a webhook that is on its way during a restore is not sent a second time', async () => {
  const db = freshDb(), file = oldBackup();
  db.exec("INSERT INTO webhooks (id, name, url, events, secret, active) VALUES (1, 'h', 'http://127.0.0.1:9/', '[\"*\"]', 's', 1)");
  const entry = { hook: 1, payload: { event: 'x', title: 't' }, ts: new Date().toISOString() };
  marks(db, { 'hook:live': JSON.stringify(entry) });
  let posts = 0;
  /** @type {(status: string) => void} */
  let arrive;
  /** A request whose answer the test gives later. @returns {Promise<string>} */
  function post() {
    posts++;
    return new Promise((resolve) => { arrive = resolve; });
  }
  const sender = createHookSender({ db, post, featureOn: () => true });
  const sent = sender.flush();
  await new Promise((resolve) => { setImmediate(resolve); });
  restore(db, file, true);
  arrive('ok 200');
  await sent;
  await sender.flush();
  assert.equal(posts, 1);
  assert.deepEqual(keys(db).filter((k) => k.startsWith('hook:')), []);
});
