// The record "Drucker" that installations before 29.12.2026 started with: the app made it, nothing was set up. Lists of printers leave it out;
// its prints, costs and repairs stay findable where the past is listed. A printer a person created or saved (added_by_user) never is one, whatever its
// name. This is the one rule for it, the browser reads it as `empty`.

/** The main printer, which also owns units and nozzles without one (as mainPrinterId in printer-connections.js). */
const MAIN_SQL = `SELECT id FROM printers ORDER BY active = 0, COALESCE(ip, '') = '', id LIMIT 1`;

/**
 * Never touched by a person, everything as the app made it; no address, serial number or model, no unit, no nozzle built in, no maintenance task or entry.
 * An older version did not note who saved a printer: a price, date, note or other wear figures tell it. Prints recorded with it make it the printer in
 * use as long as there is no other: its running hours and maintenance stay in sight.
 */
const EMPTY_SQL = `SELECT p.id, EXISTS (SELECT 1 FROM prints r WHERE r.printer_id = p.id) AS printed FROM printers p
  WHERE p.added_by_user IS NULL AND p.name = 'Drucker' AND COALESCE(p.ip, '') = '' AND COALESCE(p.serial, '') = '' AND COALESCE(p.model, '') = ''
  AND COALESCE(p.price, 0) = 0 AND COALESCE(p.purchase_date, '') = '' AND COALESCE(p.notes, '') = '' AND p.lifetime_hours = 5000 AND p.power_w = 150
  AND NOT EXISTS (SELECT 1 FROM ams_units u WHERE COALESCE(u.printer_id, (${MAIN_SQL})) = p.id)
  AND NOT EXISTS (SELECT 1 FROM hotends h WHERE h.status = 'installed' AND COALESCE(h.printer_id, (${MAIN_SQL})) = p.id)
  AND NOT EXISTS (SELECT 1 FROM maint_tasks t WHERE t.printer_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM maint_log l WHERE l.printer_id = p.id)
  AND (NOT EXISTS (SELECT 1 FROM prints r WHERE r.printer_id = p.id) OR EXISTS (SELECT 1 FROM printers o WHERE o.id <> p.id AND o.active = 1))`;

/**
 * The empty records: number → are prints recorded with it (the statistics then still name it).
 * @param {import('../core/types.js').Db} db
 * @returns {Map<number, boolean>}
 */
export function emptyRecords(db) {
  try { return new Map(db.prepare(EMPTY_SQL).all().map((p) => [Number(p.id), !!p.printed])); } catch { return new Map(); /* partial database */ }
}

/**
 * A list of printers without the empty records.
 * @param {import('../core/types.js').Db} db
 * @param {any[]} list
 * @returns {any[]}
 */
export function withoutEmpty(db, list) {
  const empty = emptyRecords(db);
  return list.filter((p) => !empty.has(Number(p.id)));
}

/**
 * The printers in use, in the order they were set up, without the empty record. Only when there is nothing else the empty record itself: a print still needs a
 * printer to belong to, and its figures are those of a new entry.
 * @param {import('../core/types.js').Db} db
 * @returns {any[]} whole rows (they contain the access code: never send one on)
 */
export function activePrinters(db) {
  const all = db.prepare('SELECT * FROM printers WHERE active = 1 ORDER BY id').all();
  if (all.length < 2) return all;
  const real = withoutEmpty(db, all);
  return real.length ? real : all;
}
