// german-all: allow legacy names (old German columns and tables of the gateway part of the app database, and the way back)
// D4 (field names, wave 2): the gateway part of the app database gets English names (NAMES_VERSION 8): 24 columns of seven gateway tables
// (gateway_guests, gateway_deletion, gateway_deletion_log, gateway_block_pending, gateway_delete_pending, gateway_delete_times, gateway_inquiry_open), the table
// pforte_dateien → gateway_files (6 columns) and pforte_geloescht → gateway_deleted (1 column). The gateway database and the wire do not change.
// Parts: the names and their SINCE steps, the move of an old database with all columns filled (also through setupSchema and the gateway modules that
// make tables and columns later: no empty second table or column, R2), the open deletion queue over the update (the deletion goes on, the guest is deleted,
// the pending block and the self deletions over the limit are done), the answers of the deletion list and log with the new names only, the way back by steps
// (version 7, and the whole way to version 1), the creation texts and the LIESMICH list of the export.
// The full way back against the real previous version: tests/rollback-d4-real-old-test.mjs.
// Counter-checks are named in each test (what has to be red without the change). Run: node --test tests/unit/names-d4-legacy.test.mjs
import scenario from 'node:test';
import check from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NAMES_VERSION, TABLE_RENAMES, COLUMN_RENAMES, TABLE_SINCE, COLUMN_SINCE, oldColumnName, newColumnName, oldTableName,
  newTableName } from '../../layerholm/lib/db/names-migration.js';
import { stepsBack, stepsBackList } from '../../layerholm/lib/db/names-steps.js';
import { valuesRename } from '../../layerholm/lib/db/values-migration.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { niceName, renamedLines } from '../../layerholm/lib/backup/data-export.js';
import { D4_LIST, D4_TABLES, appTables, columnsOf, d4Names, gatewayModules, oldDb, tablesOf } from '../legacy/d4-columns.mjs';

const LIB = path.join(import.meta.dirname, '..', '..', 'layerholm', 'lib');
const D4 = Object.freeze(d4Names());
/**
 * Table name in the previous version (0cbcaba7): the same, except the two tables that were German.
 * @param {string} table new name
 * @returns {string}
 */
function before7(table) {
  return Object.entries(D4_TABLES).find(([, now]) => now === table)?.[0] ?? table;
}

/**
 * The 31 columns as text, rows in rowid order (the same under old and new names), for a checksum.
 * @param {DatabaseSync} db database
 * @param {boolean} fresh new names
 * @returns {string}
 */
function snapshot(db, fresh) {
  return Object.entries(D4).map(([table, map]) => {
    const name = fresh ? table : before7(table);
    const cols = Object.entries(map).map(([old, now]) => `"${fresh ? now : old}"`).join(', ');
    return JSON.stringify(db.prepare(`SELECT ${cols} FROM "${name}" ORDER BY rowid`).all().map((r) => Object.values(r)));
  }).join('\n');
}

/**
 * An old database after the update start: the move and the creation texts, with a users table that holds the guests.
 * @returns {DatabaseSync}
 */
function updated() {
  const db = oldDb();
  setupSchema(db);
  return db;
}

scenario('the 31 columns and 2 tables are in the rename tables and carry NAMES_VERSION 8 (Gegenprobe: an entry without SINCE would count from version 1)', () => {
  check.ok(NAMES_VERSION >= 8);
  let n = 0;
  for (const [table, map] of Object.entries(D4)) {
    for (const [old, now] of Object.entries(map)) {
      n++;
      check.equal(/** @type {any} */ (COLUMN_RENAMES)[table][old], now, `${table}.${old}`);
      check.equal(/** @type {any} */ (COLUMN_SINCE)[table][old], 8, `${table}.${old} since 8`);
      check.equal(oldColumnName(table, now), old);
      check.equal(newColumnName(table, old), now);
    }
  }
  check.equal(n, 31);
  check.equal(D4_LIST.length, 31);
  for (const [old, now] of Object.entries(D4_TABLES)) {
    check.equal(/** @type {any} */ (TABLE_RENAMES)[old], now);
    check.equal(/** @type {any} */ (TABLE_SINCE)[old], 8);
    check.equal(newTableName(old), now);
    check.equal(oldTableName(now), old);
  }
});

scenario('an old database with all 31 columns filled moves and holds the same rows (setupSchema, second run changes nothing)', () => {
  const db = oldDb();
  const before = snapshot(db, false);
  check.ok(before.includes('Pforte nicht erreichbar') && before.includes('abcdef0123456789') && before.includes('{\\"konten\\":1}'), 'the fixture is filled');
  setupSchema(db); // what the server does at start: the move first, then the creation texts
  const after = snapshot(db, true);
  const kindsNow = before.replace('"admin_konto"', '"admin_account"').replace('"selbst"', '"self"') // English kinds since NAMES_VERSION 11
    .replace('{\\"konten\\":1,\\"wuensche\\":2}', '{\\"accounts\\":1,\\"wishes\\":2}').replace('{\\"konten\\":1}', '{\\"accounts\\":1}') // English counter keys since step p2 = 14
    .replace('"abgelehnt"', '"rejected"'); // English file result since step p2 = 14
  check.equal(after, kindsNow, 'same rows under the new names (the other words of these columns stay German values)');
  check.ok(!tablesOf(db).includes('pforte_dateien') && !tablesOf(db).includes('pforte_geloescht'), 'the old tables are gone');
  setupSchema(db);
  check.equal(snapshot(db, true), after, 'the second start changes nothing');
  check.equal(Number(db.prepare('PRAGMA user_version').get()?.user_version), NAMES_VERSION);
  db.close();
});

scenario('the creation texts of the gateway modules leave no empty old column and no second table after the move (R2)', () => {
  const db = updated();
  const rows = snapshot(db, true);
  gatewayModules(db);
  for (const [table, map] of Object.entries(D4)) {
    for (const [old, now] of Object.entries(map)) {
      check.ok(columnsOf(db, table).includes(now), `${table}.${now} exists`);
      check.ok(!columnsOf(db, table).includes(old), `${table}.${old} is not made again by a creation text or a module`);
    }
  }
  for (const old of Object.keys(D4_TABLES)) check.ok(!tablesOf(db).includes(old), `${old} is not made again by a module`);
  check.equal(db.prepare('SELECT COUNT(*) AS n FROM gateway_files').get()?.n, 2, 'the file list holds the old row and the new one');
  check.equal(snapshot(db, true).split('\n').slice(0, 6).join('\n'), rows.split('\n').slice(0, 6).join('\n'), 'the modules change no row of the seven tables');
  db.close();
});

scenario('a fresh installation makes the gateway tables with the new columns only', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  gatewayModules(db);
  check.deepEqual(columnsOf(db, 'gateway_deletion'), ['ext_id', 'kind', 'app_part', 'since', 'attempts', 'last_error', 'gateway_counter']);
  check.deepEqual(columnsOf(db, 'gateway_deletion_log'), ['id', 'time', 'kind', 'account_no', 'gateway', 'app', 'listed', 'notice']);
  check.deepEqual(columnsOf(db, 'gateway_block_pending'), ['user_id', 'since', 'attempts', 'last_error']);
  db.close();
});

/**
 * The answer of the gateway to a block.
 * @returns {Promise<object>}
 */
async function blockAnswer() { return { 'result': { 'blocked': 1 } }; }

/**
 * The link to the gateway: it answers a deletion with counters and a block with a result.
 * @param {number[]} sent ids it was asked to delete
 * @returns {object}
 */
function gatewayLink(sent) {
  /**
   * The answer of the gateway to a deletion (and a note of who was asked).
   * @param {number} id guest
   * @returns {Promise<object>}
   */
  async function deleteAnswer(id) { sent.push(id); return { 'result': { 'accounts': 1, 'wishes': 2 } }; }
  return { 'connection': { 'commands': { 'purge': deleteAnswer, 'block': blockAnswer } }, status: () => ({ 'connected': true }) };
}

/**
 * The app part of a deletion: note the id, drop the user.
 * @param {number[]} gone ids that were removed
 * @param {DatabaseSync} [db] database whose users row goes
 * @returns {(id: number) => void}
 */
function removeInto(gone, db) {
  return (id) => { gone.push(id); db?.prepare('DELETE FROM users WHERE id = ?').run(id); };
}

scenario('the open deletion queue goes over the update: the entries keep all fields, the answer has the new names only, the guest is deleted afterwards', async () => {
  const db = updated();
  appTables(db);
  db.exec("INSERT INTO users (id, name, role) VALUES (4, 'Dora', 'guest'), (5, 'Erika', 'guest'), (2, 'Bea', 'guest')");
  const gone = /** @type {number[]} */ ([]);
  const sent = /** @type {number[]} */ ([]);
  const { flow } = gatewayModules(db, { gateway: gatewayLink(sent), remove: removeInto(gone, db) });
  const open = flow.list();
  check.deepEqual(open.map((z) => [z.user_id, z.kind, z.app_part, z.attempts, z.last_error]),
    [[4, 'admin', true, 3, 'Pforte nicht erreichbar'], [9, 'admin_account', false, 1, 'x'], [5, 'self_waiting', true, 0, null]], 'all entries survive with all fields');
  check.ok(!open.some((z) => ['art', 'app_teil', 'seit', 'versuche', 'letzter_fehler'].some((k) => k in z)), 'no old field in the answer');
  check.equal(await flow.catchUp(), 2, 'both entries of the queue are done');
  check.deepEqual(gone, [4], 'the guest of the queue is deleted in the app (the second entry has no app part)');
  check.deepEqual(sent, [4], 'the first entry asks the gateway once; the second one already holds its counters');
  check.equal(db.prepare('SELECT COUNT(*) AS n FROM gateway_deletion').get()?.n, 0, 'the queue is empty');
  check.equal(db.prepare('SELECT COUNT(*) AS n FROM gateway_guests WHERE user_id = 4').get()?.n, 0, 'the guest is off the list');
  const log = flow.protocol();
  check.deepEqual(log.map((z) => [z.kind, z.account_no, z.listed, z.notice]), [['admin_account', 9, true, null], ['admin', 4, true, null], ['self', 77, true, 'vorher']]);
  check.deepEqual(log[2].gateway, { 'accounts': 1, 'wishes': 2 }, 'the counters of the old line are read back');
  check.ok(!log.some((z) => ['zeit', 'art', 'konto_nr', 'pforte', 'liste', 'hinweis'].some((k) => k in z)), 'no old field in the log answer');
  db.close();
});

scenario('the self deletion that waited over the limit and the block that waited go on after the update', async () => {
  const db = updated();
  appTables(db);
  db.exec("INSERT INTO users (id, name, role) VALUES (5, 'Erika', 'guest'), (2, 'Bea', 'guest')");
  const gone = /** @type {number[]} */ ([]);
  const entries = /** @type {any[]} */ ([]);
  const { deleter, lock } = gatewayModules(db, { gateway: gatewayLink([]), remove: removeInto(gone), entries });
  check.equal(deleter.catchUp(), 1);
  check.deepEqual(gone, [5]);
  check.deepEqual(entries.map((e) => [e.kind, e.accountNo, e.gateway]), [['self', 5, { 'accounts': 1 }]], 'the counters of the waiting self deletion are used');
  check.equal(lock.pending(2), true);
  check.equal(await lock.catchUp(), 1, 'the waiting block is sent');
  check.equal(lock.pending(2), false);
  db.close();
});

scenario('the way back: to version 7 the 31 columns and 2 tables get their old names and the same rows, to version 8 nothing (Gegenprobe: without SINCE the list is empty)', () => {
  const db = updated();
  gatewayModules(db);
  const rows = snapshot(db, true);
  check.deepEqual(stepsBackList(db, 8).filter((s) => s.table in D4 || s.from in D4_TABLES || s.to in D4_TABLES), [], 'version 8 knows them');
  const ours = stepsBackList(db, 7).filter((s) => (s.kind === 'column' && D4[s.table]?.[s.to] === s.from) || s.kind === 'table');
  const steps = ours.map((s) => `${s.table ?? ''}.${s.from}→${s.to}`).sort();
  const expected = [...Object.entries(D4).flatMap(([t, m]) => Object.entries(m).map(([old, now]) => `${t}.${now}→${old}`)),
    ...Object.entries(D4_TABLES).map(([old, now]) => `.${now}→${old}`)].sort();
  check.deepEqual(steps.filter((s) => !/^\.(?!gateway_)/.test(s)), expected.filter((s) => !/^\.(?!gateway_)/.test(s)));
  const noSince = /** @type {any} */ ({ version: 8, tables: TABLE_RENAMES, columns: COLUMN_RENAMES, settings: {}, tableSince: {}, columnSince: {}, settingSince: {} });
  check.deepEqual(stepsBackList(db, 7, noSince), [], 'Gegenprobe: without the SINCE entries the way back would see nothing to do');
  db.exec('BEGIN');
  stepsBack(db, 7);
  db.exec('COMMIT');
  for (const [table, map] of Object.entries(D4)) for (const [old, now] of Object.entries(map)) {
    check.ok(columnsOf(db, before7(table)).includes(old) && !columnsOf(db, before7(table)).includes(now), `${table}.${old} is back`);
  }
  check.ok(tablesOf(db).includes('pforte_dateien') && tablesOf(db).includes('pforte_geloescht') && !tablesOf(db).includes('gateway_files'), 'the two tables are back');
  check.equal(snapshot(db, false), rows, 'same rows under the old names');
  check.deepEqual(stepsBackList(db, 7).filter((s) => s.table in D4), [], 'a second run finds nothing');
  db.close();
});

scenario('the way back to version 1 (words first, then the names) gives the German columns and words of version 1', () => {
  const db = updated();
  db.exec('BEGIN');
  valuesRename(db, () => undefined, true, 1);
  stepsBack(db, 1);
  db.exec('COMMIT');
  check.deepEqual(columnsOf(db, 'gateway_guests').slice(0, 8), ['user_id', 'status', 'einladung_bis', 'laeuft_ab_am', 'dauerhaft', 'konto_id', 'angelegt_am', 'token_hash']);
  check.equal(db.prepare('SELECT status AS v FROM gateway_guests WHERE user_id = 2').get()?.v, 'aktiv', 'the guest words go back with the values step');
  db.close();
});

scenario('the creation texts and queries use the new names (Gegenprobe: the scan finds an old name that is put back into an SQL text)', () => {
  const files = ['gateway/gateway-guests.js', 'gateway/gateway-deletion-flow.js', 'gateway/gateway-lock.js', 'gateway/gateway-info.js', 'gateway/gateway-guest-delete.js',
    'gateway/gateway-guest-actions.js', 'gateway/gateway-guest-renew.js', 'gateway/gateway-emergency.js', 'gateway/gateway-rebuild-steps.js', 'gateway/gateway-files.js',
    'gateway/gateway-wish-delete.js', 'gateway/gateway-rebuild-data.js', 'guests/guest-info.js', 'guests/guest-workshop.js', 'db/delete-list.js'];
  const old = [...new Set(D4_LIST.map((e) => e.split('=')[0].split('.')[1]))];
  /** SQL texts (quoted strings with an SQL keyword). @param {string} text @returns {string[]} */
  const sqlTexts = (text) => [...text.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/gs)].map((m) => m[2]).filter((t) => /\b(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER)\b/.test(t));
  /** Old names that an SQL text of a gateway table uses; `AS alias` words are no columns. @param {string} text @returns {string[]} */
  const found = (text) => sqlTexts(text).filter((t) => /gateway_|pforte_/.test(t)).flatMap((t) => old.filter((n) => new RegExp(`(?<!AS )\\b${n}\\b`).test(t)));
  for (const f of files) check.deepEqual(found(fs.readFileSync(path.join(LIB, f), 'utf8')), [], `${f} names an old column in an SQL text`);
  check.deepEqual(found("db.exec('ALTER TABLE gateway_guests ADD COLUMN konto_tage INTEGER')"), ['konto_tage'], 'Gegenprobe: the scan sees a put-back name');
  check.deepEqual(found("db.prepare('UPDATE pforte_dateien SET gemeldet = 1')"), ['gemeldet'], 'Gegenprobe: also in the table that was German');
});

scenario('export: the LIESMICH lists the columns and tables alt → neu without further upkeep', () => {
  const lines = renamedLines();
  for (const entry of D4_LIST) {
    const [path3, now] = entry.split('=');
    const [table, old] = path3.split('.');
    check.ok(lines.some((l) => l.endsWith(`Spalte ${old} → ${now}`) && l.includes(table)), `${table}.${old} → ${now} is listed`);
  }
  for (const [old, now] of Object.entries(D4_TABLES)) check.ok(lines.includes(`Blatt ${old} → ${niceName(now) ?? now}`), `${old} → ${now} is listed with its sheet name`);
});
