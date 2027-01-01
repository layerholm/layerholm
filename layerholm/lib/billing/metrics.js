// Metrics for Prometheus / Grafana (function "prometheus", off by default).
//   GET /metrics   Prometheus text format (text/plain; version=0.0.4) – read only.
//   Login: its own key instead of a session – header "Authorization: Bearer <key>" (or ?token=<key>).
//   Only the SHA-256 value of the key is stored (setting metrics_token, never delivered, like all *_token);
//   the key is shown once, when it is created.
//   Only from the home network or VPN, never from outside.
//   /api/metrics/token: GET = is one set? · POST = create a new one · DELETE = delete (admin only)
import crypto from 'node:crypto';
import { DEFAULT_SPOOL_G, errorText, sameConstantTime } from '../util/util.js';
import { brakeAddressOf } from '../auth/auth.js';
import { createKeyThrottle } from '../http/key-throttle.js';
import { settingSet, settingDelete } from '../core/setting-save.js';
import { PRINTER_NEEDS, needsMet } from '../core/feature-needs.js';
import { openOutcomeSql } from '../db/open-print.js';

const TOKEN_BYTES = 24;
const RUNNING_STATES = ['RUNNING', 'PREPARE', 'PAUSE'];
const VALUE_DECIMALS_FACTOR = 1000; // round values to three decimal places
const SECONDS_PER_MINUTE = 60;
const SHA256_HEX = /^[a-f0-9]{64}$/;  // stored key hash
const BEARER_RE = /^Bearer\s+(\S{20,200})$/i;
const SPOOLS_BY_STATUS_SQL = "SELECT status, COUNT(*) AS n FROM spools WHERE COALESCE(is_sample, 0) = 0 GROUP BY status";
const STOCK_BY_MATERIAL_SQL = `SELECT COALESCE(NULLIF(TRIM(material), ''), '?') AS material,
        SUM(CASE WHEN status = 'empty' THEN 0 WHEN remaining_g IS NOT NULL THEN remaining_g
          WHEN status = 'new' THEN COALESCE(weight_g, ${DEFAULT_SPOOL_G}) ELSE 0 END) AS g, COUNT(*) AS n
      FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0 GROUP BY 1 ORDER BY 1`;
const PRINTS_BY_RESULT_SQL = `SELECT CASE WHEN ${openOutcomeSql('prints')} THEN 'unrated' WHEN mark IS NOT NULL THEN mark
  WHEN success = 0 AND COALESCE(waste_pct, 100) >= 100 THEN 'failed' WHEN success = 0 THEN 'partial'
          WHEN flawed = 1 THEN 'flawed' ELSE 'good' END AS result,
        COUNT(*) AS n, COALESCE(SUM(grams), 0) AS g, COALESCE(SUM(duration_s), 0) AS s, COALESCE(SUM(cost_total), 0) AS c FROM prints GROUP BY 1`;

/**
 * @typedef {(name: string, help: string, type: string, rows: Array<[object, unknown]>) => void} MetricFn
 *   Writes one metric series: rows = [[label, value], …]
 */

/** Escape a label value following the Prometheus rules. @param {unknown} s @returns {string} */
const escapeLabelValue = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');

/** Labels as `{a="1",b="2"}` (empty if there are none). @param {Record<string, unknown>|null|undefined} o @returns {string} */
const labels = (o) => {
  const entries = Object.entries(o || {});
  return entries.length ? `{${entries.map(([k, v]) => `${k}="${escapeLabelValue(v)}"`).join(',')}}` : '';
};

/** Number to three decimal places as text, otherwise null. @param {unknown} v @returns {string|null} */
const formatValue = (v) => (Number.isFinite(Number(v)) ? String(Math.round(Number(v) * VALUE_DECIMALS_FACTOR) / VALUE_DECIMALS_FACTOR) : null);

/** Collects metric series in text format; series without a valid value are left out. @returns {{ metric: MetricFn, text: () => string }} */
function createMetricWriter() {
  const lines = [];
  /** Append one metric series (see MetricFn). @param {string} name @param {string} help @param {string} type @param {any[]} rows @returns {void} */
  const metric = (name, help, type, rows) => {
    const valid = rows.filter(([, v]) => formatValue(v) !== null);
    if (!valid.length) return;
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    for (const [rowLabels, v] of valid) lines.push(`${name}${labels(rowLabels)} ${formatValue(v)}`);
  };
  return { metric, text: () => `${lines.join('\n')}\n` };
}

/** Stock: spools per state, remaining weight and spools per material. @param {import('../core/types.js').Db} db @param {MetricFn} metric @returns {void} */
function stockMetrics(db, metric) {
  const byStatus = db.prepare(SPOOLS_BY_STATUS_SQL).all();
  metric('layerholm_spools', 'Rollen je Zustand (neu, angebrochen, leer)', 'gauge', byStatus.map((r) => [{ status: r.status }, r.n]));
  const byMaterial = db.prepare(STOCK_BY_MATERIAL_SQL).all();
  metric('layerholm_filament_remaining_grams', 'Filament im Lager (Rest laut App) je Material', 'gauge', byMaterial.map((r) => [{ material: r.material }, r.g]));
  metric('layerholm_filament_spools_in_stock', 'Nicht leere Rollen je Material', 'gauge', byMaterial.map((r) => [{ material: r.material }, r.n]));
}

/** Prints (totals since the start – evaluate in Grafana with increase()). @param {import('../core/types.js').Db} db @param {MetricFn} metric @returns {void} */
function printMetrics(db, metric) {
  const byResult = db.prepare(PRINTS_BY_RESULT_SQL).all();
  metric('layerholm_prints_total', 'Erfasste Drucke je Ergebnis', 'counter', byResult.map((r) => [{ result: r.result }, r.n]));
  metric('layerholm_filament_used_grams_total', 'Verdrucktes Filament je Ergebnis', 'counter', byResult.map((r) => [{ result: r.result }, r.g]));
  metric('layerholm_print_seconds_total', 'Druckzeit je Ergebnis', 'counter', byResult.map((r) => [{ result: r.result }, r.s]));
  metric('layerholm_print_cost_euros_total', 'Kosten der Drucke je Ergebnis (Material, Strom, Anteil am Druckerpreis …)', 'counter',
    byResult.map((r) => [{ result: r.result }, r.c]));
}

/**
 * Open shopping list entries and planned prints, each while its feature is on.
 * @param {import('../core/types.js').Db} db
 * @param {MetricFn} metric
 * @param {(name: string) => boolean} featOn
 * @returns {void}
 */
function openItemMetrics(db, metric, featOn) {
  if (featOn('shopping')) try {
    const shopping = db.prepare('SELECT COUNT(*) AS n FROM shopping WHERE COALESCE(wish, 0) = 0').get();
    metric('layerholm_shopping_open', 'Offene Einträge auf dem Einkaufszettel', 'gauge', [[{}, shopping.n]]);
  } catch { /* database without table shopping – metric is omitted */ }
  if (featOn('queue')) try {
    const queue = db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE COALESCE(done, 0) = 0').get();
    metric('layerholm_queue_items', 'Geplante Drucke in der Warteschlange', 'gauge', [[{}, queue.n]]);
  } catch { /* without a queue – metric is omitted */ }
}

/**
 * Live values per printer (as far as connected) as rows per metric.
 * @param {() => Array<{ id: number, name: string, model?: string }>} printers
 * @param {(id: number) => object} live
 * @returns {Record<'up'|'printing'|'pct'|'rem'|'noz'|'bed', Array<[object, unknown]>>}
 */
function printerRows(printers, live) {
  const rows = { up: [], printing: [], pct: [], rem: [], noz: [], bed: [] };
  for (const p of printers()) {
    let state = null;
    try { state = live(p.id); } catch { /* connection off – counts as not connected */ }
    const rowLabels = { printer: p.name, model: p.model || '' };
    const print = state && state.print;
    const running = !!(print && RUNNING_STATES.includes(print.state));
    rows.up.push([rowLabels, state && state.status === 'connected' ? 1 : 0]);
    rows.printing.push([rowLabels, running ? 1 : 0]);
    if (running) {
      rows.pct.push([rowLabels, print.percent]);
      rows.rem.push([rowLabels, print.remaining_min != null ? print.remaining_min * SECONDS_PER_MINUTE : null]);
    }
    if (print) { rows.noz.push([rowLabels, print.nozzle_temp]); rows.bed.push([rowLabels, print.bed_temp]); }
  }
  return rows;
}
/**
 * Write the metric series of the printers.
 * @param {() => Array<{ id: number, name: string, model?: string }>} printers
 * @param {(id: number) => object} live
 * @param {MetricFn} metric
 * @returns {void}
 */
function printerMetrics(printers, live, metric) {
  const rows = printerRows(printers, live);
  metric('layerholm_printer_connected', 'Drucker verbunden (1) oder nicht (0)', 'gauge', rows.up);
  metric('layerholm_printer_printing', 'Drucker druckt gerade (auch Pause/Vorbereiten)', 'gauge', rows.printing);
  metric('layerholm_printer_progress_percent', 'Fortschritt des laufenden Drucks', 'gauge', rows.pct);
  metric('layerholm_printer_remaining_seconds', 'Restzeit des laufenden Drucks laut Drucker', 'gauge', rows.rem);
  metric('layerholm_printer_nozzle_celsius', 'Düsentemperatur', 'gauge', rows.noz);
  metric('layerholm_printer_bed_celsius', 'Betttemperatur', 'gauge', rows.bed);
}

/**
 * Prometheus interface (/metrics) and management of the key (/api/metrics/token).
 * @param {{ db: import('../core/types.js').Db, getSettings: import('../core/types.js').GetSettingsFn, featOn: (name: string) => boolean, printers: () => object[],
 *   live: (id: number) => object, version?: string, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn }} deps
 * @returns {{ handleScrape: Function, handleApi: Function, render: () => string }}
 */
export function createMetrics({ db, getSettings, featOn, printers, live, version, HttpError, send }) {
  const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
  // Failed-attempt throttle like for the scale and API key (audit run 6, A1-06: 50 wrong keys gave only 401, never 429)
  const throttle = createKeyThrottle(HttpError, 'Messwerte-Schlüssel');
  /** Save a setting as JSON. @param {string} k @param {unknown} v @returns {any} */
  const setSetting = (k, v) => settingSet(db, k, v);
  const tokenHash = () => { const s = getSettings(); return typeof s.metrics_token === 'string' && SHA256_HEX.test(s.metrics_token) ? s.metrics_token : null; };

  /**
   * Does the key sent along match (Bearer header or ?token=)?
   * @param {import('node:http').IncomingMessage} req
   * @param {URL} url
   * @returns {boolean}
   */
  function authorized(req, url) {
    const storedHash = tokenHash();
    if (!storedHash) return false;
    const m = String(req.headers.authorization || '').match(BEARER_RE);
    const given = m ? m[1] : url.searchParams.get('token');
    if (!given) return false;
    const a = Buffer.from(sha(given), 'hex'), b = Buffer.from(storedHash, 'hex');
    return sameConstantTime(a, b);
  }

  /** All metrics in Prometheus text format. @returns {string} */
  function render() {
    const { metric, text } = createMetricWriter();
    metric('layerholm_info', 'Layerholm läuft (Version als Bezeichner)', 'gauge', [[{ version: version || '' }, 1]]);
    stockMetrics(db, metric);
    if (featOn('printing')) printMetrics(db, metric);
    openItemMetrics(db, metric, featOn);
    if (needsMet(PRINTER_NEEDS, featOn)) printerMetrics(printers, live, metric);
    return text();
  }

  /**
   * Check the key, with a failed-attempt throttle per address (IPv6 per /64); on rejection the response is already sent (429 or 401).
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   * @param {(code: number, msg: string) => void} deny send the rejection
   * @returns {boolean} true = key matches
   */
  function keyOk(req, res, url, deny) {
    const address = brakeAddressOf(req);
    if (authorized(req, url)) { throttle.success(address); return true; } // a correct key always passes, only wrong ones are throttled (A8a-03)
    try { throttle.check(address); } catch (e) { deny(429, errorText(e)); return false; }
    if (req.headers.authorization || url.searchParams.has('token')) throttle.failedAttempt(address); // only keys actually sent count
    res.setHeader('WWW-Authenticate', 'Bearer realm="layerholm"');
    deny(401, 'Schlüssel fehlt oder stimmt nicht');
    return false;
  }

  /**
   * GET /metrics (before login; own key).
   * @param {import('node:http').IncomingMessage & { isExternal?: boolean }} req
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   * @returns {void}
   */
  function handleScrape(req, res, url) {
    /** Rejection as plain text without caching. @param {number} code @param {string} msg @returns {void} */
    const deny = (code, msg) => {
      res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`${msg}\n`);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(405, 'Nur GET');
    if (!featOn('prometheus')) return deny(404, 'Funktion „Messwerte für Grafana / Prometheus“ ist ausgeschaltet');
    if (req.isExternal) return deny(403, 'Nur aus dem Heimnetz');
    if (!keyOk(req, res, url, deny)) return;
    let body;
    try { body = render(); } catch (e) { console.error('Messwerte:', errorText(e)); return deny(500, 'Fehler beim Erzeugen'); }
    res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  /**
   * /api/metrics/token (logged in, admin only).
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string[]} parts
   * @param {any} me
   * @returns {boolean} true = handled
   */
  function handleApi(req, res, parts, me) {
    if (parts[0] !== 'metrics' || parts[1] !== 'token') return false;
    if (!me || me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    if (req.method === 'GET') return send(res, 200, { set: !!tokenHash(), on: featOn('prometheus') }), true;
    if (req.method === 'POST') {
      const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
      setSetting('metrics_token', sha(token));
      console.log(`Messwerte: neuer Schlüssel erzeugt (durch „${me.name}“)`);
      return send(res, 200, { ok: true, token }), true;
    }
    if (req.method === 'DELETE') { settingDelete(db, 'metrics_token'); return send(res, 200, { ok: true }), true; }
    throw new HttpError(405, 'Nicht erlaubt');
  }
  return { handleScrape, handleApi, render };
}
