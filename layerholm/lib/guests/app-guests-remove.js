// Migration M9: guests now exist only through the guest gateway. An app guest is an account with role "gast" and no row in gateway_guests
// (gateway guests have only a shadow account in the app, without login, managed by the gateway). On start the app removes all app guests:
// deletion list, all wishes with their data (accepted ones too), sessions, account;
// plus an entry in the deletion log and a one-time notice to the admin. Idempotent: without app guests the call does nothing.
// Entry point: appGuestsRemove({ db, rememberGuest, deleteData, protocol, report, log }) → number of removed accounts.
import fs from 'node:fs';

/**
 * Text of the notice and of the deletion log (m9p-2: also names the deleted wishes).
 * @param {number} n accounts
 * @param {number} [wishes] deleted wishes
 * @returns {string}
 */
export const appGuestsText = (n, wishes = 0) => `${n} ${n === 1 ? 'alter App-Gast' : 'alte App-Gäste'} und `
  + `${wishes} ${wishes === 1 ? 'Wunsch' : 'Wünsche'} entfernt, auch angenommene. Gäste laufen jetzt über die Pforte.`;

/**
 * Does this table exist?
 * @param {import('../core/types.js').Db} db
 * @param {string} name
 * @returns {boolean}
 */
const hasTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

/**
 * Accounts with role "gast" that do not belong to the gateway.
 * @param {import('../core/types.js').Db} db
 * @returns {Array<{ id: number, name: string }>}
 */
export function appGuests(db) {
  const withoutGateway = hasTable(db, 'gateway_guests') ? ' AND id NOT IN (SELECT user_id FROM gateway_guests)' : '';
  return db.prepare(`SELECT id, name FROM users WHERE role = 'guest'${withoutGateway} ORDER BY id`).all().map((u) => ({ id: Number(u.id), name: String(u.name) }));
}

/**
 * Remove all app guests. If adding to the deletion list fails, the account stays (the next start tries again).
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {(id: number, name: string) => void} deps.rememberGuest deletion list (throws if it cannot be written)
 * @param {(id: number) => number} deps.deleteData remove all wishes and data of the guest; returns the number of deleted wishes
 * @param {(e: { kind: string, accountNo: number, notice: string }) => void} deps.protocol deletion log
 * @param {(text: string) => void} deps.report one-time notice to the admin
 * @param {(m: string) => void} [deps.log]
 * @returns {number} removed accounts
 */
export function appGuestsRemove({ db, rememberGuest, deleteData: dataDelete, protocol: protocolWrite, report, log = () => {} }) {
  let n = 0, wishes = 0;
  for (const u of appGuests(db)) {
    try {
      rememberGuest(u.id, u.name);
      const way = Number(dataDelete(u.id)) || 0;
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
      n += 1;
      wishes += way;
    } catch (e) {
      log(`App-Gast ${u.id} ließ sich nicht entfernen: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (n) {
    protocolWrite({ kind: 'app_guests', accountNo: 0, notice: appGuestsText(n, wishes) });
    report(appGuestsText(n, wishes));
  }
  return n;
}

/** Tables of the former move and of the app invitations that no longer exist */
const OLD = JSON.parse(fs.readFileSync(new URL('./legacy/app-guests-leftovers.json', import.meta.url), 'utf8'));
const OLD_TABLES = OLD.tables;
/** Settings of the former move and of the deadlines for app guests */
const OLD_SETTINGS = OLD.settings;

/**
 * Remove leftovers of the former move and of the app invitations: the wish numbers in the gateway move to gateway_wish_ref (the rebuild needs them),
 * the tables of the move and of the invitations and the settings of the move are dropped. Idempotent.
 * @param {import('../core/types.js').Db} db
 * @returns {string[]} deleted tables
 */
export function migrationLeftoversRemove(db) {
  db.exec('CREATE TABLE IF NOT EXISTS gateway_wish_ref (wish_id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE)');
  if (hasTable(db, OLD.wishMoveTable)) db.exec(`INSERT OR IGNORE INTO gateway_wish_ref (wish_id, ref) SELECT wish_id, ref FROM ${OLD.wishMoveTable}`);
  const way = OLD_TABLES.filter((/** @type {string} */ t) => hasTable(db, t));
  for (const t of way) db.exec(`DROP TABLE ${t}`);
  const setting = db.prepare(`DELETE FROM settings WHERE key IN (${OLD_SETTINGS.map(() => '?').join(', ')})`);
  setting.run(...OLD_SETTINGS);
  return way;
}
