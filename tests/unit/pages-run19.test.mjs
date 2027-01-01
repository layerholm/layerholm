// Audit run 19: every page has a help topic, the cost parts on the cards add up, and a maintenance task nobody did says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createMaintenance } from '../../layerholm/lib/core/maintenance.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Source of a browser file. @param {string} name @returns {string} */
const source = (name) => fs.readFileSync(path.join(PUBLIC_DIR, name), 'utf8');

/* ---------- Help topic for every page ---------- */

/**
 * The top-level keys of an object literal; strings, comments and nested brackets are blanked first.
 * @param {string} src source text
 * @param {number} open index of the opening brace
 * @returns {string[]}
 */
const literalKeys = (src, open) => {
  let depth = 0, flat = '';
  const token = /'(?:\\.|[^'\\])*'(\s*:)?|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{([]|[})\]]|[^'`/{}()[\]]+|\//g;
  token.lastIndex = open;
  for (let m = token.exec(src); m; m = token.exec(src)) {
    const t = m[0];
    if (/^[{([]$/.test(t)) depth++;
    else if (/^[})\]]$/.test(t)) depth--;
    else if (depth === 1 && !/^(`|\/\/|\/\*)/.test(t) && (!t.startsWith("'") || m[1])) flat += t;
    if (depth === 0) break;
  }
  return [...flat.matchAll(/(?:^|,)\s*'?([\w-]+)'?\s*:/g)].map((m) => m[1]);
};

/** All routes registered in the browser files. @returns {string[]} */
const routes = () => {
  const found = new Set();
  for (const name of fs.readdirSync(PUBLIC_DIR).filter((f) => f.endsWith('.js'))) {
    const src = source(name);
    for (const m of src.matchAll(/^ROUTES(?:\.([\w-]+)|\['([\w-]+)'\])\s*=/gm)) found.add(m[1] || m[2]);
    for (const m of src.matchAll(/(?:const ROUTES =|Object\.assign\(ROUTES,)\s*\{/g)) literalKeys(src, m.index + m[0].length - 1).forEach((k) => found.add(k));
  }
  return [...found].sort();
};

// source guard: the registrations of the pages and the topic table are read from the source; a new page without a topic is what counts
test('Jede Seite der App hat ein Hilfethema, das es gibt', () => {
  const all = routes();
  const table = vm.runInNewContext(`(${/const HELP_FOR_ROUTE = (\{[\s\S]*?\n\});/.exec(source('help.js'))?.[1]})`);
  // the reader of this test sees all registration forms: literal, assignment, Object.assign
  for (const known of ['stock', 'inflow', 'printer', 'prints', 'settings', 'invoices', 'dunnings', 'wall', 'scaling', 'order-mail', 'year-review']) {
    assert.ok(all.includes(known), `Route ${known} nicht gefunden: der Test liest die Registrierungen nicht mehr vollständig`);
  }
  const topics = new Set([...source('help-data.js').matchAll(/\bid: '([\w-]+)', icon:/g)].map((m) => m[1]));
  assert.deepEqual(all.filter((r) => !table[r]), [], 'Seiten ohne Hilfethema (HELP_FOR_ROUTE in help.js)');
  assert.deepEqual(Object.values(table).filter((t) => !topics.has(String(t))), [], 'Themen, die help-data.js nicht kennt');
});

/* ---------- Parts of the print costs ---------- */

const costCode = /const PAGES_ROUNDING_EUR = [\s\S]*?\nfunction pagesCostParts\(r\) \{[\s\S]*?\n\}/.exec(source('pages.js'))?.[0];
const parts = vm.runInNewContext(`${costCode}\n pagesCostParts`);

test('Druckkosten: alle Bestandteile stehen da und ergeben die Summe', () => {
  const r = { cost: 57.64, material: 41.6, power: 2.91, depreciation: 9, consumables: 2.13, parts: 1, markup: 1 };
  const list = [...parts(r)];
  assert.deepEqual(list.map(([name]) => name), ['Filament', 'Strom', 'Anteil Druckerpreis', 'Verbrauchsmaterial', 'Kleinteile', 'Fehldruck-Aufschlag']);
  assert.equal(Math.round(list.reduce((sum, [, eur]) => sum + eur, 0) * 100) / 100, r.cost);
});

test('Druckkosten: was die Bestandteile nicht erklären, steht als Sonstiges da; Leere fehlen', () => {
  const list = parts({ cost: 12, material: 4, power: 0, depreciation: 0, consumables: 0, parts: 0, markup: 0 });
  assert.equal(JSON.stringify(list), '[["Filament",4],["Strom",0],["Sonstiges",8]]');
});

test('Druck-Details: auch ein importierter Druck nur mit Gesamtbetrag geht auf', () => {
  const detail = /function printsPrintDetailCostHtml\(p\) \{[\s\S]*?\n\}/.exec(source('prints.js'))?.[0];
  const context = { fmtEur: (/** @type {number} */ v) => `${v} €`, fmtNum: String, unpricedSpoolsHtml: () => '', UNPRICED_BOOKED: '' };
  const html = vm.runInNewContext(`${costCode}\n${detail}\n printsPrintDetailCostHtml`, context);
  const out = html({ cost_total: 7, cost_material: 0, cost_depreciation: 0, cost_consumables: 0, cost_power: 0, items: [] });
  assert.match(out, /<td>Sonstiges<\/td><td>7 €<\/td>/);
});

/* ---------- Maintenance nobody did yet ---------- */

/** The maintenance API over an empty memory database with one printer. @returns {(method: string, parts: string[], body?: unknown) => Promise<any>} */
const maintenanceApi = () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, model TEXT, active INTEGER); INSERT INTO printers VALUES (1, 'Eins', 'P1S', 1);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, grams REAL, printer_id INTEGER, created_at TEXT, duration_s REAL, grams_total REAL, result TEXT, wear_maint REAL);
    CREATE TABLE parts (id INTEGER PRIMARY KEY, name TEXT, unit TEXT, stock REAL, min REAL);`);
  const answers = /** @type {any[]} */ ([]), bodies = /** @type {any[]} */ ([]);
  const maintenance = createMaintenance(/** @type {any} */ ({ db, HttpError: Error, today: () => '2026-12-26',
    /** Keep the answer. @param {unknown} _ @param {number} status @param {unknown} data */
    send: (_, status, data) => { answers.push(data); },
    /** The next request body. */
    /** The next request body. */
    readBody: async () => bodies.pop(), // the body of this request: a GET before leaves its own unread
    /** Not needed here. */
    clearNotify() {},
    /** Not needed here. */
    notify() {},
    /** One row. @param {string} table @param {number} id */
    getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) }));
  return async (method, requestParts, body = {}) => {
    bodies.push(body);
    await maintenance.handle(/** @type {any} */ ({ method }), /** @type {any} */ ({}), requestParts);
    return answers.pop();
  };
};

/** The line „zuletzt …“ of a task as the page draws it. @param {any} task @returns {string} */
const lastLine = (task) => {
  const fn = /function maintenanceTaskHtml\(t, model\) \{[\s\S]*?\n\}/.exec(source('maintenance.js'))?.[0];
  const stubs = { esc: String, fmtDate: (/** @type {string} */ d) => d, feat: () => false, ICON: {}, maintenanceEveryTxt: () => '', maintenanceTextClass: () => '',
    maintenanceLeftTxt: () => '', maintenanceBarHtml: () => '', maintenanceSourceTxt: () => '', maintenanceMakerHtml: () => '' };
  const html = vm.runInNewContext(`${fn}\n maintenanceTaskHtml`, stubs)(task);
  return /<div class="line2 small muted">([^<]*)</.exec(html)?.[1] ?? '';
};

test('Wartung: nie erledigt heißt „noch nie erledigt“, nach „Erledigt“ steht das Datum', async () => {
  const api = maintenanceApi();
  const made = await api('POST', ['maintenance'], { printer_id: 1, title: 'Schmieren', every_days: 30 });
  const read = async () => (await api('GET', ['maintenance']))[0].tasks.find((/** @type {any} */ t) => t.id === made.id);
  assert.equal(lastLine(await read()), 'noch nie erledigt');
  await api('POST', ['maintenance', String(made.id), 'done'], { date: '2026-12-26' });
  assert.equal(lastLine(await read()), 'zuletzt 2026-12-26');
});
