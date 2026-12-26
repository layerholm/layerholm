// The old outlet value "printer" (= the main printer of that moment) is converted once, only when the printer is certain.
// Going back to the version before: its rules, applied to the converted value, never name another printer.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { settleOutletOwners, watchOutletOwners, ASK_OUTLET_ROLE } from '../../layerholm/lib/power/outlet-owner.js';

const KEY = '10.0.0.5#0';
/**
 * Database with printers ([ip, active] each), the old setting and a change log.
 * @param {Array<[string, number]>} printers
 * @param {string[]} log change texts, oldest first
 * @param {Record<string, any>} [settings]
 */
function world(printers, log = [], settings = { power_strips: ['10.0.0.5'], power_map: { [KEY]: 'printer' } }) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE printers (id INTEGER PRIMARY KEY, ip TEXT, active INTEGER);
    CREATE TABLE app_log (id INTEGER PRIMARY KEY, level TEXT, area TEXT, text TEXT); CREATE TABLE power_log (hour TEXT, key TEXT, role TEXT);
    CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)`);
  for (const [ip, active] of printers) db.prepare('INSERT INTO printers (ip, active) VALUES (?, ?)').run(ip, active);
  for (const text of log) db.prepare("INSERT INTO app_log (level, text) VALUES ('change', ?)").run(text);
  for (const [key, value] of Object.entries(settings)) db.prepare('INSERT INTO settings VALUES (?, ?)').run(key, JSON.stringify(value));
  db.prepare("INSERT INTO power_log VALUES ('2026-12-24T10', ?, 'printer')").run(KEY);
  return db;
}
/** Stored assignment after the conversion. @param {DatabaseSync} db @returns {Record<string, string>} */
const mapOf = (db) => JSON.parse(String(db.prepare("SELECT value FROM settings WHERE key = 'power_map'").get().value));
const SAVED = 'geändert: power/config';

test('certain: the outlet and its history get the number of the printer, once', () => {
  const cases = [world([['10.0.0.1', 1]]), world([['', 1], ['10.0.0.2', 1]], ['geändert: printers/1', SAVED]),
    world([['10.0.0.1', 1]], [SAVED, 'geändert: printers/1']), world([['', 1]])]; // the last one: the only printer, without an address
  for (const [db, owner] of [[cases[0], 1], [cases[1], 2], [cases[2], 1], [cases[3], 1]]) {
    assert.equal(settleOutletOwners(db), 'set');
    assert.equal(mapOf(db)[KEY], `printer:${owner}`);
    assert.equal(db.prepare('SELECT role FROM power_log').get().role, `printer:${owner}`);
    assert.equal(settleOutletOwners(db), 'none');
  }
});

test('not certain: the app asks and keeps the history as it is', () => {
  const doubts = {
    'two printers, none with an address': world([['', 1], ['', 1]]),
    'the only printer is retired': world([['', 0]]),
    'the only one left after another was deleted': world([['', 1]], [SAVED, 'gelöscht: printers/1']),
    'only a retired printer has an address': world([['10.0.0.1', 0], ['', 1]], [SAVED]),
    'printer 1 got an address after the save': world([['10.0.0.1', 1], ['10.0.0.2', 1]], [SAVED, 'geändert: printer/config']),
    'several printers and no trace of the save': world([['10.0.0.1', 1], ['10.0.0.2', 1]]),
    'a printer was deleted after the save': world([['10.0.0.2', 1]], [SAVED, 'gelöscht: printers/1']),
    'a printer came back from the trash': world([['10.0.0.1', 1], ['10.0.0.2', 1]], [SAVED, 'angelegt/ausgeführt: trash/3/restore']),
    'a backup was restored': world([['10.0.0.1', 1], ['10.0.0.2', 1]], [SAVED, 'angelegt/ausgeführt: backups/layerholm-2026-12-01.tar/restore']),
    'a package was imported': world([['10.0.0.1', 1], ['10.0.0.2', 1]], [SAVED, 'angelegt/ausgeführt: migration/import']),
  };
  for (const [why, db] of Object.entries(doubts)) {
    assert.equal(settleOutletOwners(db), 'ask', why);
    assert.equal(mapOf(db)[KEY], ASK_OUTLET_ROLE, why);
    assert.equal(db.prepare('SELECT role FROM power_log').get().role, 'printer', why);
    assert.equal(settleOutletOwners(db), 'none', why);
  }
});

test('the oldest form (power_ip, power_ch) is converted and removed, so no version reads "printer" into it again', () => {
  const db = world([['10.0.0.1', 1]], [], { power_ip: '10.0.0.5', power_ch: 0 });
  assert.equal(settleOutletOwners(db), 'set');
  assert.deepEqual(mapOf(db), { [KEY]: 'printer:1' });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key IN ('power_ip', 'power_ch')").get().n, 0);
});

test('way back: the version before reads the converted value as its printer or as unassigned, never as another one', () => {
  const map = { [KEY]: 'printer:2', '10.0.0.6#0': ASK_OUTLET_ROLE };
  for (const main of [1, 2, 3]) {
    /** Role rule of the version before. */
    const outletRoleOf = (pid) => (!pid || pid === main ? 'printer' : `printer:${pid}`); // rule of the version before
    for (const pid of [1, 2, 3]) {
      const found = Object.keys(map).find((key) => map[key] === outletRoleOf(pid)) || null;
      assert.equal(found, pid === 2 && main !== 2 ? KEY : null, `main ${main}, printer ${pid}`);
    }
  }
});

/**
 * Complete database with two printers and the tables the login and the log module create.
 * @param {string[]} log change texts, oldest first
 * @returns {{ db: DatabaseSync, file: string }}
 */
function installation(log) {
  const file = path.join(tempDir('lh-outlet-'), 'layerholm.db'), db = new DatabaseSync(file);
  setupSchema(db);
  db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY); CREATE TABLE app_log (id INTEGER PRIMARY KEY, ts TEXT, level TEXT, area TEXT, text TEXT, user TEXT);
    DELETE FROM printers; INSERT INTO printers (id, name, ip, active) VALUES (1, 'Eins', '10.0.0.1', 1), (2, 'Zwei', '10.0.0.2', 1)`);
  for (const text of log) db.prepare("INSERT INTO app_log (level, text) VALUES ('change', ?)").run(text);
  return { db, file };
}

/** Restore the backup into the running installation. @param {{ db: DatabaseSync }} live @param {{ file: string }} backup */
function restore(live, backup) {
  /** One transaction around fn. */
  const transaction = (fn) => { live.db.exec('BEGIN'); try { fn(); live.db.exec('COMMIT'); } catch (e) { live.db.exec('ROLLBACK'); throw e; } };
  createTrash({ db: live.db, HttpError, transaction }).restoreBackup(backup.file, { keepCredentials: false });
}

test('a restored backup is judged by its own change log, not by that of the running app', () => {
  const later = 'geändert: printer/config';
  for (const [backupLog, liveLog, role] of [[[SAVED], [SAVED, later], 'printer:1'], [[SAVED, later], [SAVED], ASK_OUTLET_ROLE]]) {
    const backup = installation(backupLog), live = installation(liveLog);
    backup.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('power_strips', '[\"10.0.0.5\"]'), ('power_map', ?)").run(JSON.stringify({ [KEY]: 'printer' }));
    backup.db.close();
    restore(live, backup);
    assert.equal(mapOf(live.db)[KEY], role);
    live.db.close();
  }
});

/** notify() as the app has it: a message with a key goes out once, until its mark is deleted. */
const once = (db, sent) => (type, key) => {
  if (db.prepare('INSERT OR IGNORE INTO alert_state (key, value) VALUES (?, ?)').run(`n:${key}`, 'sent').changes) sent.push(`${type} ${key}`);
};
/** Store the assignment of the one outlet. */
const assign = (db, outletRole) => db.prepare("UPDATE settings SET value = ? WHERE key = 'power_map'").run(JSON.stringify({ [KEY]: outletRole }));

test('one notification per question, also when it opens while the app runs', () => {
  const db = world([['10.0.0.1', 1], ['10.0.0.2', 1]]), sent = [];
  const look = watchOutletOwners(db, once(db, sent));
  assert.deepEqual(sent, [], 'not while the app is still being put together');
  look(); look();
  assert.deepEqual(sent, ['power power_owner'], 'asked at the start, once');
  assign(db, 'printer:2');
  look();
  assign(db, ASK_OUTLET_ROLE);
  look(); look();
  assert.equal(sent.length, 2, 'answered, then a restore opens it again');
  watchOutletOwners(db, once(db, sent))();
  assert.equal(sent.length, 2, 'a restart does not repeat it');
});

test('a restart between the question and the first look does not lose it', () => {
  const db = world([['10.0.0.1', 1], ['10.0.0.2', 1]]), sent = [];
  watchOutletOwners(db, once(db, sent)); // the process ends before it looks
  watchOutletOwners(db, once(db, sent))();
  assert.deepEqual(sent, ['power power_owner']);
});

test('an old mark does not silence a question that opens by converting or by a restore', () => {
  const stale = world([['10.0.0.1', 1], ['10.0.0.2', 1]]);
  stale.exec("INSERT INTO alert_state VALUES ('n:power_owner', 'x'), ('w:power_owner', 'x')");
  assert.equal(settleOutletOwners(stale), 'ask');
  assert.equal(stale.prepare('SELECT COUNT(*) AS n FROM alert_state').get().n, 0);
  const backup = installation([SAVED]), live = installation([SAVED]);
  backup.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('power_map', ?)").run(JSON.stringify({ [KEY]: ASK_OUTLET_ROLE }));
  backup.db.exec("INSERT INTO alert_state VALUES ('n:power_owner', 'x')");
  backup.db.close();
  restore(live, backup);
  assert.equal(live.db.prepare("SELECT COUNT(*) AS n FROM alert_state WHERE key = 'n:power_owner'").get().n, 0);
  live.db.close();
});

test('the change log in German words (no paths) is read too', () => {
  /** World whose log lines carry an area. @param {Array<[string, string]>} log */
  const words = (log) => {
    const db = world([['10.0.0.1', 1], ['10.0.0.2', 1]]);
    for (const [area, text] of log) db.prepare("INSERT INTO app_log (level, area, text) VALUES ('change', ?, ?)").run(area, text);
    return db;
  };
  const saved = /** @type {[string, string]} */ (['Strom', 'geändert']);
  assert.equal(settleOutletOwners(words([saved])), 'set');
  for (const after of [['Drucker', 'geändert (Nr. 1)'], ['Drucker', 'gelöscht (Nr. 1)'], ['Papierkorb', 'zurückgeholt (Nr. 3)'], ['Sicherung', 'zurückgeholt']]) {
    assert.equal(settleOutletOwners(words([saved, /** @type {[string, string]} */ (after)])), 'ask', after.join(' '));
  }
  assert.equal(settleOutletOwners(words([['Drucker', 'geändert'], saved])), 'set', 'a change before the save does not count');
});
