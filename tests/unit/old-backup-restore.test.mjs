// Restoring an old backup with filled wish and gateway tables

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { d3Names, oldDb } from '../legacy/d3-columns.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { createInvoice } from '../../layerholm/lib/billing/invoice.js';
import { D4_TABLES, LOG_TIME, appTables, columnsOf, d4Names, gatewayModules, oldDb as oldDbD4, tablesOf } from '../legacy/d4-columns.mjs';
import { OLD_LOG_NOTICE } from '../legacy/german-data.mjs';

// ---------- backup d3 ----------
// D3: an OLD backup with filled wish columns (old names, German words, gateway columns, photo list) is restored into a running installation with the new names:
// every value lands in the new column, the words are English, nothing stays under an old name, and a second restore changes nothing.
// Counter-check: without the D3 entries in the rename tables the restore finds no source column and the wish keeps its defaults (the test turns red).

/** Discard message. @returns {void} */
function nothing() { /* not needed */ }

/**
 * A running installation: current schema, module tables and the gateway columns, all under the new names, with one wish of its own.
 * @returns {DatabaseSync}
 */
function liveDb() {
  const db = new DatabaseSync(path.join(tempDir('lh-d3-live-'), 'layerholm.db'));
  setupSchema(db);
  createStockWorkshopTables(db);
  createGatewayWishes({ db, gateway: () => null, notify: nothing, log: nothing }).onDeleted('zzzzzzzzzzzz');
  db.exec("INSERT INTO wishes (user_id, user_name, title, status, created_at, updated_at, purpose) VALUES (1, 'Now', 'Only in live state', 'new', 't', 't', 'outside')");
  return db;
}

/** One transaction around fn. @param {DatabaseSync} db @returns {(fn: () => void) => void} */
const transactionOf = (db) => (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };

/**
 * Restore the old backup into the live database.
 * @param {DatabaseSync} live running installation
 * @returns {string} path of the backup file
 */
function restoreOld(live) {
  const old = oldDb();
  const file = path.join(tempDir('lh-d3-bk-'), 'layerholm-2026-12-14.db');
  old.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  old.close();
  createTrash({ db: live, HttpError, transaction: transactionOf(live) }).restoreBackup(file, { keepCredentials: false });
  return file;
}

test('an old backup with all 24 wish columns filled lands under the new names, the words in English', () => {
  const live = liveDb();
  restoreOld(live);
  const w = live.prepare('SELECT * FROM wishes').get();
  assert.deepEqual([w?.purpose, w?.guest_reply, w?.guest_hint, w?.seen, w?.more_colors, w?.wanted_by, w?.guest_read_until],
    ['decor', 'Ja, bitte', 'answer', 1, '[{"color":"Blau","hex":null}]', '2027-01-10', 5], 'stock columns');
  assert.deepEqual([w?.gateway_ref, w?.gateway_rev, w?.gateway_sent, w?.gateway_msg_until, w?.gateway_guest_msg_until],
    ['abcdefghijkl', 3, '{"title":"Vase"}', 4, 6], 'gateway links');
  assert.deepEqual([w?.ready_for_pickup, w?.pickup_hint, w?.appointment_day, w?.appointment_time, w?.appointment_by, w?.appointment_state, w?.finished_photo,
    w?.finished_photo_sent], [1, 'Klingeln', '2027-01-15', '14:00', 'guest', 'proposed', 'x.jpg', '2026-12-01'], 'pickup, appointment and photo (words English)');
  assert.equal(live.prepare('SELECT COUNT(*) AS n FROM wishes').get()?.n, 1, 'the wish of the live state is replaced by the backup');
  const messages = live.prepare('SELECT sender, gateway_id FROM wish_messages ORDER BY id').all().map((m) => `${m.sender}:${m.gateway_id}`);
  assert.deepEqual(messages, ['workshop:42', 'guest:43'], 'sender and link of the messages');
  const image = live.prepare('SELECT gateway_id, message_gateway_id FROM wish_images').get();
  assert.deepEqual([image?.gateway_id, image?.message_gateway_id], ['img0000000000001', 43], 'photo list');
  live.close();
});

test('after the restore no old column exists, and a second restore changes nothing', () => {
  const live = liveDb();
  const file = restoreOld(live);
  /** All wish rows as text. @returns {string} */
  const rows = () => ['wishes', 'wish_messages', 'wish_images'].map((t) => JSON.stringify(live.prepare(`SELECT * FROM ${t} ORDER BY id`).all())).join('\n');
  const first = rows();
  for (const [table, map] of Object.entries(d3Names())) {
    const columns = live.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    for (const old of Object.keys(map)) assert.ok(!columns.includes(old), `${table}.${old} is not made again by the restore`);
  }
  createTrash({ db: live, HttpError, transaction: transactionOf(live) }).restoreBackup(file, { keepCredentials: false });
  assert.equal(rows(), first, 'the second restore leaves every row as it was');
  live.close();
});

// ---------- backup d4 ----------
// D4: an OLD backup with filled gateway tables (old names: gateway_guests with einladung_bis …, gateway_deletion, pforte_dateien, pforte_geloescht) is restored
// into a running installation with the new names. With the access data taken over from the backup (keepCredentials: false) every value lands in the new
// column and the new table; the skip list for a kept live state names the new tables only; the backup does not
// bring old names or old tables back. A second restore changes nothing.
// Counter-check: without the D4 entries in the rename tables the restore finds no source column, the rows land empty or not at all (the test turns red).

/**
 * A running installation: current schema and the gateway modules, all under the new names, with one guest of its own.
 * @returns {DatabaseSync}
 */
function liveDbD4() {
  const db = new DatabaseSync(path.join(tempDir('lh-d4-live-'), 'layerholm.db'));
  setupSchema(db);
  appTables(db);
  gatewayModules(db);
  db.exec("INSERT INTO gateway_guests (user_id, status, invitation_until, account_created_at) VALUES (99, 'active', 0, 't')");
  db.exec("INSERT INTO gateway_deletion (ext_id, kind, since) VALUES (98, 'admin', 't')");
  return db;
}

/**
 * Restore the old backup into the live database.
 * @param {DatabaseSync} live running installation
 * @param {boolean} keepAccess keep the live state of the gateway tables
 * @param {string} [file] an earlier backup file, to restore the same one again
 * @returns {string} path of the backup file
 */
function restoreOldD4(live, keepAccess, file) {
  let target = file;
  if (!target) {
    const old = oldDbD4();
    target = path.join(tempDir('lh-d4-bk-'), 'layerholm-2026-12-14.db');
    old.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    old.close();
  }
  createTrash({ db: live, HttpError, transaction: transactionOf(live) }).restoreBackup(target, { 'keepCredentials': keepAccess });
  return target;
}

/** All rows of the nine tables as text. @param {DatabaseSync} db @returns {string} */
const rows = (db) => [...Object.keys(d4Names())].map((t) => JSON.stringify(db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all())).join('\n');

test('an old backup with all 31 gateway columns filled lands under the new names (live state not kept)', () => {
  const live = liveDbD4();
  restoreOldD4(live, false);
  const guest = live.prepare('SELECT status, invitation_until AS iu, expires_at AS e, permanent AS p, account_id AS a, account_created_at AS c, account_days AS d '
    + 'FROM gateway_guests WHERE user_id = 1').get();
  assert.deepEqual({ ...guest }, { status: 'invited', iu: 1900000000, e: 1950000000, p: 0, a: 'k1', c: '2026-12-01T10:00:00Z', d: 30 }, 'guest with deadlines');
  assert.equal(live.prepare('SELECT COUNT(*) AS n FROM gateway_guests').get()?.n, 4, 'the guest of the live state is replaced by the four of the backup');
  assert.deepEqual({ ...live.prepare('SELECT kind, app_part AS a, since, attempts, last_error AS l, gateway_counter AS g FROM gateway_deletion WHERE ext_id = 9').get() },
    { kind: 'admin_account', a: 0, since: '2026-12-11T08:00:00Z', attempts: 1, l: 'x', g: '{"accounts":1}' }, 'open deletion with its counters');
  assert.deepEqual({ ...live.prepare('SELECT time, kind, account_no AS n, gateway, app, listed, notice FROM gateway_deletion_log').get() },
    { time: LOG_TIME, kind: 'self', n: 77, gateway: '{"accounts":1,"wishes":2}', app: '{"account":1}', listed: 1, notice: OLD_LOG_NOTICE }, 'log line');
  assert.deepEqual({ ...live.prepare('SELECT since, attempts, last_error AS l FROM gateway_block_pending').get() },
    { since: '2026-12-09T08:00:00Z', attempts: 2, l: 'Pforte weg' });
  assert.equal(live.prepare('SELECT counters FROM gateway_delete_pending').get()?.counters, '{"accounts":1}');
  assert.equal(live.prepare('SELECT time FROM gateway_delete_times').get()?.time, 1798000000000);
  assert.deepEqual({ ...live.prepare('SELECT since, reason FROM gateway_inquiry_open').get() }, { since: '2026-12-08T08:00:00Z', reason: 'Pforte nicht erreichbar' });
  assert.deepEqual({ ...live.prepare('SELECT file_id, result, reason, reported, attempts, size_bytes AS s FROM gateway_files').get() },
    { file_id: 'abcdef0123456789', result: 'rejected', reason: 'Prüfsumme stimmt nicht', reported: 1, attempts: 4, s: 1234 }, 'file list (table was pforte_dateien)');
  assert.equal(live.prepare('SELECT done FROM gateway_deleted').get()?.done, 0, 'delete marks (table was the old gateway table)');
  live.close();
});

test('a restore that keeps the live state leaves every gateway table as it is', () => {
  const live = liveDbD4();
  // the restore reads the invoices, so their tables must exist
  createInvoice(/** @type {any} */ ({ db: live, HttpError, getSettings: () => ({}), today: () => '2026-12-23', transaction: transactionOf(live) }));
  const names = ['gateway_guests', 'gateway_deletion', 'gateway_deletion_log', 'gateway_block_pending', 'gateway_delete_pending', 'gateway_delete_times',
    'gateway_inquiry_open', 'gateway_deleted'];
  /** Rows of each table as text. @returns {string[]} */
  const now = () => names.map((t) => `${t}: ${JSON.stringify(live.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all())}`);
  const before = now();
  restoreOldD4(live, true);
  assert.deepEqual(now(), before);
  live.close();
});

test('after the restore no old column or table exists, and a second restore changes nothing', () => {
  const live = liveDbD4();
  const file = restoreOldD4(live, false);
  const first = rows(live);
  for (const [table, map] of Object.entries(d4Names())) {
    const columns = columnsOf(live, table);
    for (const old of Object.keys(map)) assert.ok(!columns.includes(old), `${table}.${old} is not made again by the restore`);
  }
  const tables = tablesOf(live);
  assert.ok(!tables.some((t) => t in D4_TABLES || /_aside_/.test(t)), 'no old table, nothing put aside');
  restoreOldD4(live, false, file);
  assert.equal(rows(live), first, 'the second restore leaves every row as it was');
  live.close();
});
