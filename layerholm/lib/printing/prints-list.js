// Read prints: print list with items and selling price, key figures, usage per plate/hotend and project overview.
// Entry: createPrintList (listPrints, printStats, archiveRestore), createProjectOverview (projectSummary, projectSummaryRoute,
// usageStats), core parts created in lib/core/core.js (PARTS). Needs ARCHIVE_DIR from lib/printing/prints-archive.js (created earlier).
import { withdrawnProjects } from '../guests/wish-attention.js';
import { failedSql, markedSql, noGramsSql, openOutcomeSql, succeededSql } from '../db/open-print.js';
import { copyIntoShareNoted } from '../guests/share-copy.js';
import fs from 'node:fs';
import path from 'node:path';
import { pageParams, pageOf, queryMatcher } from '../http/routes-helper.js';
import { sellingPrice } from '../util/util.js';
import { SECONDS_PER_HOUR } from '../util/time-units.js';
import { ratingFilter } from './print-rating.js';
import { projectStock, withStock } from '../inventory/project-stock.js';
import { restricted, lineFor } from '../core/view-visibility.js';

/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').AppRequest} AppRequest */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * The prints whose name or project holds every searched word, as in the print archive.
 * @param {import('../core/types.js').Db} db
 * @param {string} q search term
 * @returns {string} their ids as a JSON list
 */
function printsNamed(db, q) {
  const match = queryMatcher(q);
  const rows = db.prepare('SELECT p.id, p.name, pr.name AS project FROM prints p LEFT JOIN projects pr ON pr.id = p.project_id').all();
  return JSON.stringify(rows.filter((x) => match(x.name, x.project)).map((x) => x.id));
}

/**
 * What createPrintList registers in the core (scopes: see core in lib/core/core.js).
 * @typedef {object} CorePrintList
 * @property {(file: string) => { ok: boolean; file: string; }} archiveRestore
 * @property {(filter?: { pj?: string | number; f?: string; dr?: string | number; r?: number | string; mat?: string; q?: string; }) => {
 *   count: number; hours: number; cost: number; ok: number; bad: number; unrated: number; groups: DbRow[]; printers: DbRow[]; }}
 *   printStats key figures, project groups and printers of the (filtered) prints.
 * @property {number} PRINTS_DEFAULT_LIMIT
 * @property {(opts?: Record<string, any> | null) => DbRow[]} listPrints Prints with items, margin and selling price; paged with opts.limit.
 * @property {(s: string, d: any) => any} safeJson Read JSON, the default for a broken or empty value.
 */
/**
 * Print list and statistics (for the "Drucke" page and the CSV export).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintList(core) {
  const { HttpError, PRINTFILES_DIR, db, round2, getSettings, safeName, ARCHIVE_DIR } = core;

  // Put an archived file back into the share (to open in Bambu Studio / print again)
  /**
   * Fetches a file from the print archive back into the share.
   * @param {string} file file name in the archive
   * @returns {ReturnType<typeof copyIntoShareNoted>}
   */
  function archiveRestore(file) {
    const src = path.join(ARCHIVE_DIR, safeName(file));
    if (!fs.existsSync(src)) throw new HttpError(404, 'Datei nicht im Archiv');
    fs.mkdirSync(PRINTFILES_DIR, { recursive: true });
    return copyIntoShareNoted(db, src, PRINTFILES_DIR, safeName(file));
  }

  // Filter for the print list (loaded in pages): pj = project ID or 'none', f = 'ok'|'bad', review = only running/to be rated,
  // dr = printer ID or 'none' (prints without a printer, e.g. captured by hand)
  /**
   * WHERE part and values for the print list by project, printer, result, rating or ID.
   * @param {{ pj?: string|number, f?: string, review?: boolean|number|string, id?: number|string, dr?: string|number,
   *   r?: number|string, mat?: string, q?: string }} [filter] pj = project ID or 'none', f = 'ok'|'bad', dr = printer ID or 'none',
   *   r = at least this many stars, mat = words from material and color, q = words from name and project
   * @returns {{ sql: string, args: (number|string)[] }}
   */
  function printWhere({ pj = '', f = '', review = false, id = 0, dr = '', r = 0, mat = '', q = '' } = {}) {
    const w = [], a = [];
    if (q) { w.push('p.id IN (SELECT value FROM json_each(?))'); a.push(printsNamed(db, q)); }
    if (Number(id)) { w.push('p.id = ?'); a.push(Number(id)); }
    if (pj === 'none') w.push('p.project_id IS NULL'); else if (Number(pj)) { w.push('p.project_id = ?'); a.push(Number(pj)); }
    if (dr === 'none') w.push('p.printer_id IS NULL'); else if (Number(dr)) { w.push('p.printer_id = ?'); a.push(Number(dr)); }
    if (f === 'ok') w.push(succeededSql('p')); else if (f === 'bad') w.push(failedSql('p')); else if (f === 'nograms') w.push(noGramsSql('p'));
    if (review) w.push('p.review > 0'); // matches the partial index prints_review
    const rf = ratingFilter(r, mat);
    w.push(...rf.where); a.push(...rf.args);
    return { sql: w.length ? `WHERE ${w.join(' AND ')}` : '', args: a };
  }
  // Key figures and project groups of the (filtered) prints, without sending all prints to the browser
  /**
   * Key figures of the prints (count, hours, costs, succeeded) for the filtered list; plus the printers on which
   * anything was printed at all (for the "Drucker" selection, also retired ones, unfiltered).
   * @param {{ pj?: string|number, f?: string, dr?: string|number, r?: number|string, mat?: string, q?: string }} [filter] r = minimum stars,
   *   mat = material/color, q = name/project
   * @returns {{ count: number, hours: number, cost: number, ok: number, bad: number, unrated: number, marked: number, nograms: number, groups: DbRow[], printers: DbRow[] }}
   */
  function printStats({ pj = '', f = '', dr = '', r = 0, mat = '', q = '' } = {}) {
    const base = printWhere({ pj, dr, r, mat, q });
    const tot = /** @type {Record<string, any>} */ (db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(duration_s), 0) AS s, COALESCE(SUM(cost_total), 0) AS cost,
      COALESCE(SUM(${succeededSql('p')}), 0) AS ok, COALESCE(SUM(${openOutcomeSql('p')}), 0) AS unrated,
      COALESCE(SUM(${failedSql('p')}), 0) AS bad, COALESCE(SUM(${markedSql('p')}), 0) AS marked,
      COALESCE(SUM(${noGramsSql('p')}), 0) AS nograms FROM prints p ${base.sql}`).get(...base.args));
    const printers = db.prepare(`SELECT p.printer_id AS id, pt.name, COUNT(*) AS n FROM prints p LEFT JOIN printers pt ON pt.id = p.printer_id
      GROUP BY p.printer_id ORDER BY (p.printer_id IS NULL), sortkey(pt.name)`).all();
    const wf = printWhere({ pj, f, dr, r, mat, q });
    const groups = db.prepare(`SELECT p.project_id, pr.name AS project_name, pr.closed, COUNT(*) AS n, COALESCE(SUM(p.duration_s), 0) AS duration_s,
      COALESCE(SUM(p.grams), 0) AS grams, COALESCE(SUM(p.cost_total), 0) AS cost, SUM(${failedSql('p')}) AS bad, SUM(${openOutcomeSql('p')}) AS unrated,
      MIN(p.date) AS first, MAX(p.date) AS last FROM prints p LEFT JOIN projects pr ON pr.id = p.project_id ${wf.sql}
      GROUP BY p.project_id ORDER BY (p.project_id IS NULL), MAX(p.date) DESC`).all(...wf.args);
    return { count: tot.n, hours: tot.s / SECONDS_PER_HOUR, cost: round2(tot.cost), ok: tot.ok, bad: tot.bad, unrated: tot.unrated, marked: tot.marked, nograms: tot.nograms,
      groups, printers };
  }
  const PRINTS_DEFAULT_LIMIT = 500; // GET /api/prints without ?limit
  const PRINTS_LIMIT_MAX = 1000;    // largest page that can be requested with ?limit
  // Head of the print list: print with plate, project and printer names (history shows the printer from two printers on)
  const PRINTS_SELECT = `SELECT p.*, ${openOutcomeSql('p')} AS unrated,
      (SELECT MAX(j.parts_skipped) FROM printer_jobs j WHERE j.print_id = p.id) AS parts_skipped,
      (SELECT MAX(j.parts_count) FROM printer_jobs j WHERE j.print_id = p.id) AS parts_count, pl.name AS plate_name, pr.name AS project_name, pt.name AS printer_name FROM prints p
      LEFT JOIN plates pl ON pl.id = p.plate_id LEFT JOIN projects pr ON pr.id = p.project_id LEFT JOIN printers pt ON pt.id = p.printer_id`;
  /**
   * Prints with items, margin and selling price; paged with opts.limit.
   * @param {Record<string, any>|null} [opts] filter (printWhere) and limit/offset; null = all
   * @returns {DbRow[]}
   */
  function listPrints(opts = null) {
    const w = printWhere(opts || {});
    // Page: integers within fixed bounds (e.g. offset=1e400 would otherwise give "Infinity" and an SQL error)
    /** Integer between lo and hi, otherwise the default. @type {(v: any, lo: number, hi: number, d: number) => number} */
    const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isSafeInteger(n) ? Math.min(hi, Math.max(lo, n)) : d; };
    const paged = opts && Number(opts.limit) > 0;
    const lim = paged ? ' LIMIT ? OFFSET ?' : '';
    const largs = paged ? [int(opts.limit, 1, PRINTS_LIMIT_MAX, 100), int(opts.offset, 0, 10_000_000, 0)] : [];
    const prints = db.prepare(`${PRINTS_SELECT} ${w.sql} ORDER BY p.date DESC, p.id DESC${lim}`).all(...w.args, ...largs);
    // Items of the loaded prints only (with a page) or all (without a filter)
    const items = !opts ? db.prepare(`SELECT pi.*, s.color, s.color_hex, s.more_colors FROM print_items pi LEFT JOIN spools s ON s.id = pi.spool_id`).all()
      : prints.length ? db.prepare(`SELECT pi.*, s.color, s.color_hex, s.more_colors FROM print_items pi LEFT JOIN spools s ON s.id = pi.spool_id
          WHERE pi.print_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(prints.map((p) => p.id))) : [];
    const st = getSettings();
    const pjMargin = new Map(db.prepare('SELECT id, margin_pct FROM projects').all().map((x) => [x.id, x.margin_pct]));
    // Group the items by print once (instead of searching all items for every print)
    const itemsBy = new Map();
    for (const i of items) { if (!itemsBy.has(i.print_id)) itemsBy.set(i.print_id, []); itemsBy.get(i.print_id).push(i); }
    return prints.map((p) => {
      const margin = p.sale ? (pjMargin.get(p.project_id) ?? Number(st.default_margin_pct || 0)) : null;
      const source = p.grams > 0 || p.review === 2 || p.no_grams_ok ? {} : { file_from: core.late.refetchSource(p) };
      return { ...p, ...source, hotend_ids: safeJson(p.hotend_ids, []), items: itemsBy.get(p.id) || [],
        margin_pct: margin, sale_price: p.sale ? round2(sellingPrice(p.cost_total, margin)) : null };
    });
  }
  /**
   * Read JSON, the default for a broken or empty value.
   * @param {string} s
   * @param {any} d default
   * @returns {any} value read (any JSON)
   */
  const safeJson = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } }; // broken value: take the default

  Object.assign(core, /** @satisfies {CorePrintList} */ ({ archiveRestore, printStats, PRINTS_DEFAULT_LIMIT, listPrints, safeJson }));
}

/**
 * What createProjectOverview registers in the core (scopes: see core in lib/core/core.js).
 * @typedef {object} CoreProjectOverview
 * @property {(table: "plates" | "hotends") => object} usageStats Usage per build plate or hotend: prints, hours, grams, failed prints.
 * @property {(onlyId?: number) => DbRow[]} projectSummary Projects with print count, costs, duration, grams and price suggestion.
 * @property {(req: AppRequest, url: URL) => DbRow[] | { items: DbRow[]; total: number; offset: number; limit: number;
 *   }} projectSummaryRoute GET projectsummary: without parameters all projects (for selection lists); ?id= only this one (as a list); ?limit= a page with
 */
/**
 * Usage per hotend and build plate plus the project overview (sums per project, view for read-only accounts).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createProjectOverview(core) {
  const { db, round2, getSettings, safeJson } = core;
  const { jobSlips } = core.late; // created by a later part

  /**
   * Counts a print for a plate or a hotend.
   * @param {object} stats collection per ID
   * @param {number} key plate/hotend
   * @param {Record<string, any>} p print (duration_s, grams, success)
   * @returns {void}
   */
  function addUsage(stats, key, p) {
    const s = stats[key] || (stats[key] = { prints: 0, hours: 0, grams: 0, failed: 0 });
    s.prints++; s.hours += p.duration_s / SECONDS_PER_HOUR; s.grams += p.grams;
    if (p.unrated) s.unrated = (s.unrated || 0) + 1;
    else if (p.mark) s.marked = (s.marked || 0) + 1;
    else if (!p.success) s.failed++;
  }
  /**
   * Usage per build plate or hotend: prints, hours, grams, failed prints.
   * @param {'plates'|'hotends'} table for what
   * @returns {object} ID → key figures
   */
  function usageStats(table) {
    const stats = {};
    for (const p of db.prepare(`SELECT id, duration_s, grams, plate_id, hotend_ids, success, mark, ${openOutcomeSql('prints')} AS unrated FROM prints`).all()) {
      const ids = table === 'plates' ? (p.plate_id ? [p.plate_id] : []) : safeJson(p.hotend_ids, []);
      for (const hid of ids) addUsage(stats, hid, p);
    }
    for (const s of Object.values(stats)) { s.hours = round2(s.hours); s.grams = round2(s.grams); }
    return stats;
  }

  // Role "view only": no customer, sales and calculation data (print costs, duration, grams stay)
  /**
   * Project without what this reader may not see (lib/core/view-visibility.js).
   * @param {DbRow} p project
   * @param {any} me reader
   * @returns {DbRow}
   */
  const viewerProject = (p, me) => /** @type {DbRow} */ (lineFor(p, me));
  /**
   * Projects with print count, costs, duration, grams and price suggestion.
   * @param {number} [onlyId] only this project (0 = all)
   * @returns {DbRow[]}
   */
  function projectSummary(onlyId = 0) {
    const st = getSettings();
    // Price suggestion: costs of all prints, margin only on those marked as "Verkauf"
    const withdrawn = withdrawnProjects(db), stock = projectStock(db, st);
    return db.prepare(`SELECT pr.*, COUNT(p.id) AS print_count, COALESCE(SUM(p.cost_total),0) AS cost, COALESCE(SUM(p.duration_s),0) AS duration_s,
      COALESCE(SUM(p.grams),0) AS grams, COALESCE(SUM(CASE WHEN p.sale = 1 THEN p.cost_total ELSE 0 END),0) AS sale_cost,
      COALESCE(SUM(CASE WHEN p.sale = 1 THEN 1 ELSE 0 END),0) AS sale_count
      FROM projects pr LEFT JOIN prints p ON p.project_id = pr.id ${onlyId ? 'WHERE pr.id = ?' : ''}
      GROUP BY pr.id ORDER BY pr.closed, pr.created_at DESC, pr.id DESC`).all(...(onlyId ? [onlyId] : []))
      .map((row) => {
        const p = /** @type {Record<string, any>} */ (withStock(row, stock.get(Number(row.id))));
        const margin = p.margin_pct ?? Number(st.default_margin_pct || 0);
        // Margin only on the sale prints: remaining costs + selling price of the sale prints (one price rule, lib/billing/money-rules.js)
        // reserved pieces count in the price suggestion, not yet in the costs
        const suggestion = p.cost + (p.stock_planned || 0) - p.sale_cost + sellingPrice(p.sale_cost, margin);
        return { ...p, cost: round2(p.cost), sale_cost: round2(p.sale_cost), margin_used: margin, price_suggestion: round2(suggestion),
          wish_withdrawn: withdrawn.has(Number(p.id)) };
      });
  }
  // "Projekte" page: the row needs only these fields; everything else is loaded by the project window with ?id=
  const PROJECT_LIST_FIELDS = ['id', 'name', 'closed', 'stage', 'due_date', 'customer_id', 'invoice_no', 'print_count', 'duration_s', 'grams', 'cost', 'stock_unknown',
    'sale_count',
    'margin_used', 'price_suggestion', 'price_agreed', 'wish_withdrawn', 'slip', 'stock_cost', 'stock_planned', 'stock_margin'];
  /** Shorten a project to the list fields. @param {DbRow} p @returns {DbRow} */
  const slimProject = (p) => Object.fromEntries(PROJECT_LIST_FIELDS.map((k) => [k, p[k] ?? null]));
  /**
   * Filter of the project list: search over name, invoice number and (not for "view only") customer name; closed = '0' only open, '1' only closed.
   * @param {string} q search term
   * @param {string|null} closed
   * @param {boolean} viewer role “view only”
   * @returns {(p: DbRow) => boolean}
   */
  function projectFilter(q, closed, viewer) {
    const match = queryMatcher(q);
    const customers = q && !viewer ? new Map(db.prepare('SELECT id, name FROM customers').all().map((c) => [c.id, c.name])) : new Map();
    // "view only": searchable neither by customer nor by invoice number (otherwise both could be guessed via hits)
    return (p) => (closed !== '0' || !p.closed) && (closed !== '1' || !!p.closed) && match(p.name, viewer ? '' : p.invoice_no, customers.get(p.customer_id));
  }
  /**
   * The projects with their job slip count ("3 of 5 steps"), filtered by what is waiting ('pack' or 'ship').
   * @param {DbRow[]} list
   * @param {string|null} waiting
   * @returns {DbRow[]}
   */
  function withSlips(list, waiting) {
    const slips = jobSlips().counts();
    const rows = list.map((p) => ({ ...p, slip: slips.get(Number(p.id)) || null }));
    return waiting ? rows.filter((p) => p.slip?.waiting === waiting) : rows;
  }
  /** The first document of a project, also a cancelled one: such a project cannot be deleted. @param {number} id @returns {unknown} */
  function receiptOf(id) {
    try { return db.prepare('SELECT no FROM invoices WHERE project_id = ? ORDER BY id LIMIT 1').get(id)?.no; } catch { return undefined; } // no table yet
  }
  /** One project for its window. @param {number} id @param {any} me reader @returns {DbRow[]} */
  function oneProject(id, me) {
    const list = projectSummary(id);
    return restricted(me) ? list.map((p) => viewerProject(p, me)) : list.map((p) => ({ ...p, receipt_no: receiptOf(id) }));
  }
  /**
   * GET projectsummary: without parameters all projects (for selection lists); ?id= only this one (as a list); ?limit= a page with
   * slim rows ({ items, total, … }), searched (q) and filtered (closed, slip).
   * @param {AppRequest} req
   * @param {URL} url
   * @returns {DbRow[] | { items: DbRow[], total: number, offset: number, limit: number }}
   */
  function projectSummaryRoute(req, url) {
    const sp = url.searchParams, viewer = restricted(req.me);
    /** Projects for "view only" without customer and business data, otherwise unchanged. @param {DbRow[]} list @returns {DbRow[]} */
    const shape = (list) => (viewer ? list.map((p) => viewerProject(p, req.me)) : list);
    if (sp.has('id')) return oneProject(Math.max(0, Math.floor(Number(sp.get('id')))) || -1, req.me);
    const page = pageParams(sp);
    if (!page) return shape(projectSummary());
    const found = pageOf(withSlips(projectSummary().filter(projectFilter(page.q, sp.get('closed'), viewer)), sp.get('slip')), page);
    return { ...found, items: shape(found.items.map(slimProject)) };
  }

  Object.assign(core, /** @satisfies {CoreProjectOverview} */ ({ usageStats, projectSummary, projectSummaryRoute }));
}
