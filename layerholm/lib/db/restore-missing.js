// Tables a backup of an earlier version does not have (lib/db/trash.js). A restore leaves such a table as it is today. Where its rows hang on records
// of the workshop that are now those of the backup, they would point at records they never belonged to: these tables are emptied.
// Access data, invoices and the guest portal stay current anyway. tests/unit/restore-missing-tables.test.mjs names every table.
import { counted } from '../util/util.js';

/** Emptied when the backup does not have them: [table, condition for the rows that go]. Quote photos of a project with an invoice stay with it. */
export const EMPTY_IF_MISSING = Object.freeze({
  spool_photos: '1',
  quote_photos: '1', // the photos of an invoiced project stay, see KEPT
  spool_moves: '1', // the way of rolls that are now those of the backup
  wish_images: '1',
  wish_parts: '1',
  spoolman_job_use: '1', // names spools, usage entries and jobs
  print_products: '1', // names prints, which are now those of the backup (the products themselves stay)
  product_moves: '1', // names projects
  product_transfers: '1', // names storage locations, which are now those of the backup
  project_offers: '1', // released offers and their answers hang on projects, which are now those of the backup
  project_work_steps: '1', // likewise
  markets: '1', // their numbers are in the bookings (product_moves), which stay those of the running database
  market_items: '1',
  project_slips: '1', // job slips belong to projects, which are now those of the backup
  slip_steps: '1',
  queue_ticks: '1', // names jobs and queue entries
  print_reprints: '1', // names prints and queue entries
  shop_orders: '1', // names projects and customers, which are now those of the backup
  shop_item_map: '1', // names finished parts
  vat_undo: '1', // the undo list of the bulk change names rows as they were before the restore
});

/** Bookkeeping of the app itself: emptied without a word in the notice about photos and part lists. */
const UNNOTICED = new Set(['spoolman_job_use', 'vat_undo']);

/** Rows that stay, as long as the table named here exists. */
const KEPT = Object.freeze({ quote_photos: ['invoices', 'project_id NOT IN (SELECT project_id FROM main.invoices WHERE project_id IS NOT NULL)'] });

/**
 * Empty the tables of the list that the attached backup `bk` lacks.
 * @param {import('../core/types.js').Db} db
 * @returns {number} deleted rows
 */
export function emptyMissing(db) {
  const has = db.prepare("SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = ?");
  const inBackup = db.prepare("SELECT 1 FROM bk.sqlite_master WHERE type = 'table' AND name = ?");
  let gone = 0;
  for (const [table, condition] of Object.entries(EMPTY_IF_MISSING)) {
    if (!has.get(table) || inBackup.get(table)) continue;
    const [needed, kept] = KEPT[table] || [];
    const rows = Number(db.prepare(`DELETE FROM main.${table} WHERE ${needed && has.get(needed) ? kept : condition}`).run().changes);
    if (!UNNOTICED.has(table)) gone += rows;
  }
  return gone;
}

/** Sentence after a restore that emptied such a table (user text, German), '' without any. @param {number} n @returns {string} */
export const emptiedText = (n) => (n ? `Diese Sicherung kennt manche Fotos, Teilelisten, Auftragszettel und Bestandsbuchungen noch nicht. Die App hat ${counted(n,
  'Eintrag entfernt, der nicht sicher zu den zurückgespielten Daten passt.', 'Einträge entfernt, die nicht sicher zu den zurückgespielten Daten passen.')}` : '');
