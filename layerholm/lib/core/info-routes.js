// Info routes: suggestions for forms, version, „Was ist neu?“, evaluation (stats), download the backup.
import { nameKey } from '../util/name-key.js';
import { priceSql, vatConfig } from '../inventory/vat-price.js';
import { TABLES } from '../db/tables.js';
import { reportText, reportKind, REPORT_KINDS } from './report-text.js';
import { round2, today, errorText, NORMAL_SPOOL_SQL } from '../util/util.js';
import { periodOutRequest, periodCompute, periodCondition, periodBarsCondition } from '../util/period.js';
import { comparablePeriod } from '../billing/period-compare.js';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { pipeline } from 'node:stream';
import { changelogEntries, changelogBaseline } from './changelog.js';
import { printShare } from './print-share.js';
import { lostSql } from '../inventory/spool-facts.js';

/** @typedef {import('node:http').ServerResponse & { staticPage?: boolean }} AppResponse Response */
/** @typedef {import('./types.js').DbRow} DbRow Record as SQLite returns it */
/** @typedef {import('../util/period.js').Period} Period */

// all expenses as one list (date, category, amount), the basis of the evaluations
const SPENDING_SQL = `
  SELECT purchase_date AS d, 'Filament' AS cat, price AS amount FROM spools
  UNION ALL SELECT purchase_date, 'Düsen & Hotends', price FROM hotends
  UNION ALL SELECT purchase_date, 'Druckplatten', price FROM plates WHERE price > 0
  UNION ALL SELECT substr(done_at, 1, 10), 'Wartung', cost FROM maint_log WHERE cost > 0
  UNION ALL SELECT date, 'Versand', shipping FROM purchases WHERE shipping_distributed = 0 AND shipping > 0
  UNION ALL SELECT date, CASE category WHEN 'Hotends & Düsen' THEN 'Düsen & Hotends' ELSE category END, price FROM expenses`;

/**
 * Returns expenses in total and split up; byMonth per bar of the period (without a period: last 12 months).
 * @param {import('./types.js').Db} db
 * @param {Period|null} period only expenses in it; null = all
 * @returns {{ total: number, byCategory: DbRow[], byYear: DbRow[], byMonth: DbRow[] }} expenses in total and split up
 */
function spendingStats(db, period) {
  const range = periodCondition(period, 'd'), args = range.args;
  const barPeriod = period || periodCompute('12m', today(), null), bars = periodBarsCondition(barPeriod, 'd');
  const spending = `SELECT * FROM (${SPENDING_SQL}) WHERE ${range.sql}`;
  return {
    total: round2(db.prepare(`SELECT COALESCE(SUM(amount),0) AS t FROM (${spending})`).get(...args).t),
    byCategory: db.prepare(`SELECT cat, ROUND(SUM(amount),2) AS amount FROM (${spending}) GROUP BY cat ORDER BY amount DESC`).all(...args),
    byYear: db.prepare(`SELECT substr(COALESCE(d,''),1,4) AS year, cat, ROUND(SUM(amount),2) AS amount FROM (${spending}) GROUP BY year, cat
      ORDER BY year DESC`).all(...args),
    byMonth: db.prepare(`SELECT substr(d,1,${barPeriod.dateChars}) AS month, ROUND(SUM(amount),2) AS amount FROM (${SPENDING_SQL})
      WHERE ${bars.sql} GROUP BY month ORDER BY month`).all(...bars.args),
  };
}

/** Spending of the same stretch before the period, for the comparison. @param {any} db @param {Period|null} period @returns {{ total: number }|null} */
function spendingBefore(db, period) {
  const earlier = period && comparablePeriod(db, period, today());
  return earlier ? { total: spendingStats(db, earlier).total } : null;
}

// samples count in no number of spools (as on the stock page); what they cost stays in the sums. A price of 0 (not entered) counts in no average
/** Average price per spool and per kg of the normal rolls. */
const averagePricesSql = (net) => `ROUND(AVG(CASE WHEN ${NORMAL_SPOOL_SQL} AND price > 0 THEN ${priceSql(net)} END),2) AS avg_price,
      ROUND(SUM(CASE WHEN ${NORMAL_SPOOL_SQL} THEN ${priceSql(net)} END) * 1000.0
        / NULLIF(SUM(CASE WHEN ${NORMAL_SPOOL_SQL} AND price > 0 THEN weight_g END),0), 2) AS per_kg`;
/** Filament purchases per material. @param {string} where period condition @param {boolean} net calculate without VAT @returns {string} */
const byMaterialSql = (where, net) => `SELECT material, SUM(COALESCE(is_sample, 0) = 0) AS bought, SUM(status <> 'empty' AND COALESCE(is_sample, 0) = 0) AS in_stock,
      SUM(status = 'empty' AND COALESCE(is_sample, 0) = 0 AND NOT ${lostSql()}) AS used, ROUND(SUM(price),2) AS spent,
      ${averagePricesSql(net)}
      FROM spools WHERE ${where} GROUP BY namekey(material) HAVING bought > 0 OR spent > 0 ORDER BY spent DESC`;
/** Filament purchases per maker. @param {string} where period condition @param {boolean} net calculate without VAT @returns {string} */
const byManufacturerSql = (where, net) => `SELECT manufacturer, SUM(COALESCE(is_sample, 0) = 0) AS bought, ROUND(SUM(price),2) AS spent,
      ${averagePricesSql(net)}
      FROM spools WHERE ${where} GROUP BY namekey(manufacturer) HAVING bought > 0 OR spent > 0 ORDER BY spent DESC`;

/** One name per place, whatever its spelling; the first one counts. @param {string[]} names @returns {string[]} */
const onePerPlace = (names) => [...new Map([...names].reverse().map((n) => [nameKey(n), n])).values()].reverse();

/**
 * Suggestions, version, news, evaluation and backup download (/api/suggest|version|changelog|stats|backup).
 * @param {object} deps dependencies from server.js
 * @param {import('./types.js').Db} deps.db database
 * @param {import('./core.js').CoreApi} deps.core core (lib/core/core.js)
 * @param {any} deps.APP_DIR program folder (next to server.js)
 * @param {import('./types.js').SendFn} deps.send send a JSON response (lib/http/http-answer.js send)
 * @param {string} deps.VERSION version of the app
 * @param {string} deps.PLATFORM kind of installation (Windows, Docker, Home Assistant, Linux)
 * @param {string|null} deps.REPO_URL project page for 'Fehler melden'
 * @param {string} deps.SHARE_DIR folder of the print files
 */
export function createInfoRoutes({ db, core, APP_DIR, send, VERSION, PLATFORM, REPO_URL, SHARE_DIR }) {
  /**
   * Storage location suggestions: the places for filament (spool, scale, incoming, relocate) without the places only for accessories and spare parts;
   * these are kept separately in accessory_location (for nozzles and small parts).
   * @param {string[]} accessoryPlaces places that appear on spools and nozzles
   * @returns {{ location: string[], accessory_location: string[] }}
   */
  function placeSuggestions(accessoryPlaces) {
    const places = /** @type {any[]} */ (db.prepare(`SELECT name, only_accessories, product_store FROM locations ORDER BY ${TABLES.locations.order}`).all());
    const accessories = places.filter((o) => o.only_accessories).map((o) => o.name);
    // places for finished products only take no filament either
    const locked = new Set([...accessories, ...places.filter((o) => o.product_store === 1).map((o) => o.name)].map((n) => n.toLowerCase()));
    const filament = [...places.filter((o) => !o.only_accessories && o.product_store !== 1).map((o) => o.name), ...accessoryPlaces];
    return { location: onePerPlace(filament).filter((n) => !locked.has(String(n).toLowerCase())), accessory_location: accessories };
  }
  /**
   * Returns suggestion lists for the forms (most frequent first)
   * @returns {Object<string, string[]>} suggestion lists for the forms (most frequent first)
   */
  function suggestions() {
    /**
     * Values of a column, most frequent first (same spelling merged regardless of case).
     * @param {string} table
     * @param {string} col
     * @returns {string[]}
     */
    const distinct = (table, col) => db.prepare(
      `SELECT ${col} AS v, COUNT(*) AS n FROM ${table} WHERE ${col} IS NOT NULL AND ${col} <> '' GROUP BY namekey(${col}) ORDER BY n DESC, sortkey(v)`
    ).all().map((r) => r.v);
    const merge = (...lists) => [...new Set(lists.flat())];
    return {
      ...placeSuggestions(merge(distinct('spools', 'location'), distinct('hotends', 'location'))),
      manufacturer: merge(distinct('spools', 'manufacturer'), distinct('hotends', 'manufacturer')),
      material: distinct('spools', 'material'),
      color: distinct('spools', 'color'),
      shop: merge(distinct('purchases', 'shop'), distinct('spools', 'shop'), distinct('hotends', 'shop'), distinct('expenses', 'shop')),
      hotend_name: distinct('hotends', 'name'),
      nozzle_type: distinct('hotends', 'nozzle_type'),
      flow: distinct('hotends', 'flow'),
      category: merge(distinct('expenses', 'category'),
        ['Drucker', 'Zubehör', 'Ersatzteile', 'Druckplatten', 'Werkzeug', 'Verbrauchsmaterial', 'Kleinteile', 'Versand', 'Gutschrift', 'Sonstiges']),
    };
  }

  /**
   * Evaluation for the overview (expenses, stock, usage). Stock (stock, used, hotends) always applies today;
   * expenses and filament purchases (byMaterial, byManufacturer) only within the period.
   * @param {Period|null} [period] null = as before (everything, monthly bars of the last 12 months)
   * @returns {Record<string, any>} expenses (as spendingStats), stock, used, byMaterial, byManufacturer, usedPerMonth, hotends, period
   */
  function stats(period = null) {
    const bought = periodCondition(period, 'purchase_date'), net = vatConfig(db).net, worth = priceSql(net); // stock value as calculated; "spent" = paid
    const stock = db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(${worth}),0) AS value,
      SUM(status='new') AS neu, SUM(status='opened') AS angebrochen, SUM(status='opened') AS opened FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0`).get();
    const used = db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(${worth}),0) AS value FROM spools
      WHERE status = 'empty' AND COALESCE(is_sample, 0) = 0 AND NOT ${lostSql()}`).get();
    const byMaterial = db.prepare(byMaterialSql(bought.sql, net)).all(...bought.args);
    const byManufacturer = db.prepare(byManufacturerSql(bought.sql, net)).all(...bought.args);
    const usedPerMonth = db.prepare(`SELECT substr(emptied_at,1,7) AS month, COUNT(*) AS count, ROUND(SUM(weight_g)/1000.0,3) AS kg
      FROM spools WHERE status='empty' AND COALESCE(is_sample, 0) = 0 AND NOT ${lostSql()} AND emptied_at >= date('now', local_offset(),'start of month','-11 months')
      GROUP BY month ORDER BY month`).all();
    const hotends = db.prepare(`SELECT status, COUNT(*) AS count, ROUND(SUM(${worth}),2) AS value FROM hotends GROUP BY status`).all();
    return {
      ...spendingStats(db, period),
      previous: spendingBefore(db, period),
      stock: { ...stock, value: round2(stock.value) }, used: { ...used, value: round2(used.value) },
      byMaterial, byManufacturer, usedPerMonth, hotends, period: period,
    };
  }

  /**
   * Fresh copy of the database in the temp folder (the caller deletes it). Runs in the backup thread (core.vacuumInto),
   * so the UI and printer connections do not stall for seconds with a large database.
   * @returns {Promise<string>} path of the copy
   */
  function backupFile() {
    return core.vacuumInto(path.join(os.tmpdir(), `layerholm-backup-${Date.now()}.db`));
  }

  /**
   * GET changelog: all entries, and how many of them are newer than the installation (null = installed before this was recorded).
   * @returns {{ version: string, entries: object[], new_since_install: number|null }}
   */
  function changelogReply() {
    const entries = changelogEntries(APP_DIR);
    const baseline = changelogBaseline(db);
    return { version: VERSION, entries, new_since_install: baseline > 0 ? Math.max(0, entries.length - baseline) : null };
  }

  /**
   * Send the database backup as a download; the temp copy is deleted afterwards.
   * @param {AppResponse} res response
   * @returns {Promise<void>}
   */
  async function sendBackupDownload(res) {
    let file;
    // Answer errors itself: the caller (handleInfoRoutes) does not wait for the result
    try { file = await backupFile(); } catch (e) {
      console.error('Sicherung herunterladen:', errorText(e));
      send(res, 500, { error: `Sicherung fehlgeschlagen: ${e.message}` });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="layerholm-${today()}.db"`,
    });
    const stream = fs.createReadStream(file);
    // Read error: close the connection instead of letting the process crash with an unhandled error
    stream.on('error', (e) => { console.error('Sicherung herunterladen:', errorText(e)); res.destroy(); });
    pipeline(stream, res, () => {}); // closes the file when the client leaves early (a12bd3-2)
    // Deleting the temp copy is cleanup: if it fails, the system cleans up the temp folder itself later
    stream.on('close', () => fs.unlink(file, () => {}));
  }

  /**
   * Ready-made issue text (report a problem) and the address of the issue page. The address only names the template.
   * @param {URL} url ?kind=bug|wish|diagnosis, device=, printer_type=, page=
   * @returns {{ text: string, issue_url: string|null, repo: string|null }}
   */
  function reportAnswer(url) {
    const kind = reportKind(url.searchParams.get('kind'));
    const models = db.prepare('SELECT model FROM printers WHERE model IS NOT NULL').all().map((r) => String(r.model));
    const text = reportText({ kind, version: VERSION, platform: PLATFORM, node: process.versions.node, device: url.searchParams.get('device') || '',
      printerType: url.searchParams.get('printer_type') || '', page: url.searchParams.get('page') || '', models, statusItems: kind === 'wish' ? [] : core.systemStatus().items });
    return { text, repo: REPO_URL, issue_url: REPO_URL ? `${REPO_URL.replace(/\/+$/, '')}/issues/new?template=${REPORT_KINDS[kind].template}` : null };
  }

  /**
   * Suggestions, version, news, evaluation, backup.
   * @param {AppResponse} res response
   * @param {string} resource first path part
   * @param {string} method HTTP method
   * @param {URL} url request address (stats: ?period=, lib/util/period.js; without it as before)
   * @returns {boolean} true if the request was answered
   */
  function handleInfoRoutes(res, resource, method, url) {
    if (method !== 'GET') return false;
    if (resource === 'suggest') send(res, 200, suggestions());
    else if (resource === 'version') send(res, 200, { version: VERSION, node: process.versions.node, platform: PLATFORM, repo: REPO_URL,
      share: printShare(PLATFORM, SHARE_DIR) }); // network share to the print folder: samba, ha or none
    else if (resource === 'report') send(res, 200, reportAnswer(url));
    else if (resource === 'changelog') send(res, 200, changelogReply());
    else if (resource === 'stats') send(res, 200, stats(periodOutRequest(url, db, null)));
    else if (resource === 'backup') void sendBackupDownload(res);
    else return false;
    return true;
  }

  return { handleInfoRoutes };
}
