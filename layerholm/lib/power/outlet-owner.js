// Whose outlet is it? An outlet belongs to one printer by its number ("printer:<id>"), whichever printer is the main one.
// Older versions stored "printer" without a number, meaning the main printer of that moment. That value is converted exactly once
// (on start, and for a restored backup with the change log of that backup). When nobody can tell for certain whom it meant, it becomes "printer:ask":
// the app switches nothing for it and asks under the power settings. Going back to an older version, "printer:<id>" of the main
// printer is unknown there, so its outlet reads as unassigned, never as another printer's.
import { readPowerConfig } from './power-assignment.js';
import { settingSet, settingDelete } from '../core/setting-save.js';

/** Role of an outlet whose printer nobody can name for certain */
export const ASK_OUTLET_ROLE = 'printer:ask';
/** One-time key of the question: notify() marks it in the database, so it is asked once per question, also across restarts */
const QUESTION_KEY = 'power_owner';
// Both spellings of the change log: released versions wrote the API path ("geändert: power/config"), later ones only German words
// ("Strom: geändert"). The words are coarser, so they are read towards asking.
/** A record or a whole backup came back */
const BROUGHT_BACK = ['%: trash/%/restore', '%: backups/%/restore', '%: migration/import', '%: migration/ha-copy', '%: migration/nas/restore',
  'Papierkorb: zurückgeholt%', 'Sicherung: zurückgeholt%', 'Sonstiges: angelegt/ausgeführt%'];
/** Changes in the log that can turn another printer into the main one */
const PRINTER_CHANGES = ['%: printers', '%: printers/%', '%: printer/config', 'Drucker: angelegt/ausgeführt', 'Drucker: geändert%', 'Drucker: gelöscht%', ...BROUGHT_BACK];
/** With a single printer only adding, deleting and restoring count */
const LIST_CHANGES = ['%: angelegt/ausgeführt: printers', 'Drucker: angelegt/ausgeführt', 'Drucker: gelöscht%', '%: gelöscht: printers/%', ...BROUGHT_BACK];

/** Stored power settings as readPowerConfig wants them. @param {import('../core/types.js').Db} db @returns {Record<string, any>} */
function storedPower(db) {
  const rows = db.prepare("SELECT key, value FROM settings WHERE key IN ('power_strips', 'power_map', 'power_ip', 'power_ch')").all();
  return Object.fromEntries(rows.map((r) => { try { return [r.key, JSON.parse(String(r.value))]; } catch { return [r.key, r.value]; /* plain text */ } }));
}

/**
 * Was the printer list changed after the assignment was last saved?
 * @param {import('../core/types.js').Db} db
 * @param {'main'|'bk'} schema whose change log belongs to the settings: a restore does not take over the log of the attached backup
 * @returns {boolean}
 */
function changedSinceSave(db, schema) {
  const empty = "(SELECT 0 AS id, '' AS level, '' AS area, '' AS text)";
  const log = db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE name = 'app_log'`).get() ? `${schema}.app_log` : empty;
  const line = "COALESCE(area, '') || ': ' || text";
  const saved = Number(db.prepare(`SELECT COALESCE(MAX(id), 0) AS id FROM ${log} WHERE level = 'change'
    AND (${line} LIKE '%: power/config' OR ${line} LIKE 'Strom: geändert%')`).get()?.id);
  const single = Number(db.prepare('SELECT COUNT(*) AS n FROM printers').get()?.n) === 1;
  if (!saved && !single) return true; // several printers and no trace of the save: cannot tell
  const patterns = single ? LIST_CHANGES : PRINTER_CHANGES;
  const where = patterns.map(() => `${line} LIKE ?`).join(' OR ');
  return !!db.prepare(`SELECT 1 FROM ${log} WHERE level = 'change' AND id > ? AND (${where}) LIMIT 1`).get(saved, ...patterns);
}

/** Main printer of the older versions; the only printer there is counts without an address too. @param {import('../core/types.js').Db} db @returns {number|null} */
function mainPrinter(db) {
  const main = db.prepare("SELECT id FROM printers WHERE active = 1 AND COALESCE(ip, '') <> '' ORDER BY id LIMIT 1").get();
  if (main) return Number(main.id);
  const all = db.prepare('SELECT id, active FROM printers LIMIT 2').all();
  return all.length === 1 && all[0].active ? Number(all[0].id) : null;
}

/** Printer the old value "printer" stands for, null if that is not certain. @param {import('../core/types.js').Db} db @param {'main'|'bk'} schema @returns {number|null} */
function legacyOwner(db, schema) {
  const main = mainPrinter(db);
  return main && !changedSinceSave(db, schema) ? main : null;
}

/**
 * Convert the old value "printer" in the outlet assignment (and in the history of that outlet).
 * @param {import('../core/types.js').Db} db
 * @param {'main'|'bk'} [schema] database with the change log of these settings; 'bk' = attached backup during a restore
 * @returns {'none'|'set'|'ask'} none = nothing to convert
 */
export function settleOutletOwners(db, schema = 'main') {
  const { strips, map } = readPowerConfig(storedPower(db));
  const keys = Object.keys(map).filter((key) => map[key] === 'printer');
  if (!keys.length) return 'none';
  const owner = legacyOwner(db, schema), role = owner ? `printer:${owner}` : ASK_OUTLET_ROLE;
  for (const key of keys) map[key] = role;
  settingSet(db, 'power_strips', strips);
  settingSet(db, 'power_map', map);
  settingDelete(db, 'power_ip', 'power_ch');
  if (!owner) forgetOutletQuestion(db); // a question that opens now has not been asked
  if (owner) for (const key of keys) db.prepare("UPDATE power_log SET role = ? WHERE key = ? AND role = 'printer'").run(role, key);
  console.log(owner ? `Strom: Zuordnung gehört jetzt fest zu Drucker ${owner}`
    : 'Strom: Zu welchem Drucker die Steckdose gehört, ist nicht sicher. Wähle ihn unter Einstellungen › Strom & Steckdosen.');
  return owner ? 'set' : 'ask';
}

/** Does the app wait for an answer whose outlet it is? @param {import('../core/types.js').Db} db @returns {boolean} */
const ownerOpen = (db) => Object.values(readPowerConfig(storedPower(db)).map).includes(ASK_OUTLET_ROLE);

/** The question is answered, or opens anew: the next look may ask. @param {import('../core/types.js').Db} db @returns {void} */
export function forgetOutletQuestion(db) {
  db.prepare('DELETE FROM alert_state WHERE key IN (?, ?)').run(`n:${QUESTION_KEY}`, `w:${QUESTION_KEY}`); // phone and webhooks
}

/**
 * Convert at the start of the app, at once: nothing may switch by the old value. The returned function sends one notification per open
 * question (update, restore, or a page from before the update).
 * @param {import('../core/types.js').Db} db
 * @param {Function} notify
 * @returns {() => void} look again (when all parts of the app exist, then once a minute)
 */
export function watchOutletOwners(db, notify) {
  /** Ask while the question is open; notify() keeps quiet once it has taken the message. */
  const look = () => {
    if (!ownerOpen(db)) return forgetOutletQuestion(db);
    notify('power', QUESTION_KEY, { title: '🔌 Zu welchem Drucker gehört die Steckdose?', hash: '#settings?g=power&f=pw-outlets',
      text: 'Die App weiß es nicht sicher und schaltet die Steckdose deshalb nicht. Wähle den Drucker unter Einstellungen › Strom & Steckdosen.' });
  };
  settleOutletOwners(db);
  return look;
}
