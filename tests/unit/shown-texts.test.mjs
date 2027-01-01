// What people read: amounts with thousands dot, name of the downloaded sample receipt, texts that depend on the account,
// the way through an import with too many rows and the message for a damaged backup file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { attachmentHeader, formatEuro, groupThousands } from '../../layerholm/lib/util/util.js';
import { createImport } from '../../layerholm/lib/util/import-export.js';
import { createPackageImport } from '../../layerholm/lib/core/package-info.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { source, cut } from './browser-source.mjs';
import { MATERIAL_WEEKS } from '../../layerholm/lib/inventory/drying-rules.js';

/** Error with status code like the HttpError of the app. */
class StatusError extends Error {
  /** @param {number} status @param {string} text */
  constructor(status, text) {
    super(text);
    this.status = status;
  }
}

test('an amount people read has a thousands dot', () => {
  assert.equal(formatEuro(1234.5), '1.234,50 €');
  assert.equal(formatEuro(-1234567), '−1.234.567,00 €');
  assert.equal(formatEuro(999.9), '999,90 €');
  assert.equal(groupThousands('10000,00'), '10.000,00');
});

test('the download of a sample receipt takes the file name the server gives', () => {
  const page = vm.createContext({});
  vm.runInContext(cut(source('basics.js'), 'function headerFileName'), page);
  /** The name the page takes for a header. */
  const nameFor = (/** @type {string|null} */ header) => {
    page.answer = { headers: { get: () => header } };
    return vm.runInContext('headerFileName(answer, "fallback.pdf")', page);
  };
  assert.equal(nameFor(attachmentHeader('BEISPIEL_Quittung_Müller (2).pdf')), 'BEISPIEL_Quittung_Müller (2).pdf');
  assert.equal(nameFor('attachment; filename="TEST_a.pdf"'), 'TEST_a.pdf');
  assert.equal(nameFor(null), 'fallback.pdf');
  // source guard: the call needs the whole invoice page; only that it asks the header matters here
  assert.match(cut(source('invoice-print.js'), 'async function invoiceReceiptDownload'), /headerFileName\(r, name\)/);
});

test('the settings tile names what the account can open, read on every draw', () => {
  let admin = true;
  const page = vm.createContext({ byRole: (/** @type {string} */ a, /** @type {string} */ b) => (admin ? a : b) });
  vm.runInContext(cut(source('more.js'), 'function moreSettingsTile'), page);
  const tile = vm.runInContext('moreSettingsTile("")', page);
  assert.match(tile[3], /Drucker/);
  admin = false;
  assert.equal(tile[3], 'Darstellung und dein Konto');
});

test('"Nur ansehen" reads the priority of a queue entry as a word and gets no choice', () => {
  const page = vm.createContext({ viewerOnly: () => true, QUEUE_PRIORITIES: ['p0', 'p1', 'p2'], esc: String });
  vm.runInContext(cut(source('queue.js'), 'function queueOrderHtml'), page);
  /** The order block of the only entry. */
  const html = (/** @type {number} */ priority) => vm.runInContext(`queueOrderHtml([{ id: 1, name: 'a', priority: ${priority} }], 0)`, page);
  assert.equal(html(0), '');
  assert.match(html(2), /Priorität: p2/);
  assert.doesNotMatch(html(2), /<select|<button/);
});

test('the question after taking a spool out names the unit known when the window opens', () => {
  let name = 'in die Mehrfarb-Einheit';
  const page = vm.createContext({ terms: () => name });
  const code = source('spool-actions.js');
  const start = code.indexOf('const SPOOL_AMS_AFTER_CAP');
  vm.runInContext(cut(code.slice(start), 'const SPOOL_AMS_AFTER_CAP'), page);
  name = 'ins CFS';
  assert.equal(vm.runInContext('SPOOL_AMS_AFTER_CAP.title', page), 'Gleich ins CFS legen?');
});

test('a CSV file with too many rows: the message says how to get it in anyway', () => {
  // the message comes before any row is looked at, so a database without tables is enough
  /** A prepared statement that finds nothing. */
  const prepare = () => ({
    all: () => [],
    get: () => undefined,
    run: () => ({}),
  });
  const db = { prepare };
  const imports = /** @type {any} */ ({ db, HttpError: StatusError, late: {}, today: () => '2026-12-27' });
  createImport(imports); // hangs its functions on the object it gets
  const table = [['Name'], ...Array.from({ length: 5001 }, (_, i) => [`p${i}`])];
  assert.throws(() => imports.importPreview(table, 'list.csv'), (e) => /Zu viele Zeilen \(5001.*Teile die Datei.*Überschriftzeile/.test(e.message));
  assert.throws(() => imports.importPreview(table, 'Spoolman'), (e) => /Zu viele Rollen in Spoolman.*als CSV/.test(e.message));
});

test('a damaged database file is not reported as a package without database', async (t) => {
  const folder = tempDir('lh-damaged-');
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const db = new DatabaseSync(path.join(folder, 'live.db'));
  const importer = createPackageImport(/** @type {any} */ ({ db, DATA_DIR: folder, HttpError: StatusError, today: () => '2026-12-27', key: () => null, trash: {} }));
  for (const [name, content] of [['short.db', 'broken'], ['long.db', 'x'.repeat(5000)], ['zeros.db', '\0'.repeat(2048)]]) {
    const file = path.join(folder, name);
    fs.writeFileSync(file, content);
    await assert.rejects(() => importer.importFile(file), (e) => /beschädigt oder keine Sicherung/.test(e.message), name);
  }
  db.close();
});

// source guard: the message of the install script; the machine need not be called "layerholm"
test('the install script names no fixed host name in its messages', () => {
  const script = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'layerholm', 'install.sh'), 'utf8');
  assert.deepEqual(script.split('\n').filter((line) => /^\s*echo .*http:\/\/layerholm\./.test(line)), []);
});

// source guard: the print folder is called "Druckordner"; a network drive is named only where one is set up
test('help and library call the folder "Druckordner", not network drive', () => {
  for (const file of ['help-faq-1.js', 'help-faq-2.js', 'library.js', 'help-data.js']) {
    assert.doesNotMatch(source(file), /Warteschlange & Netzlaufwerk|vom Netzlaufwerk|auf dem Netzlaufwerk|Netzlaufwerk-Ordner|title: 'Netzlaufwerk/, file);
  }
});

// source guard: the sentence is fixed text; it names every material of the table with its number of weeks
test('settings: the drying hint names every material with weeks of its own', () => {
  const line = source('settings.js').match(/Feste Wochen: ([^;]*);/);
  assert.ok(line, 'the sentence is there');
  const said = line[1].toLowerCase().split('·').map((part) => ({ weeks: Number(part.match(/\d+\s*$/)?.[0]), words: part.split(/[^a-z]+/) }));
  for (const [material, weeks] of MATERIAL_WEEKS) assert.ok(said.some((s) => s.weeks === weeks && s.words.includes(material)), `${material} ${weeks}`);
});

// both places build the line on their own: the print view in the browser and the PDF of the server
test('receipts: the bank line names the account holder, on screen and in the PDF', () => {
  const from = { holder: 'Erika Muster', name: 'Druckerei', iban: 'DE02120300000000202051', bank: 'Musterbank' };
  const said = 'Kontoinhaber: Erika Muster · IBAN DE02 1203 0000 0000 2020 51 · Musterbank';
  const pdf = fs.readFileSync(new URL('../../layerholm/lib/pdf/receipt-pdf.js', import.meta.url), 'utf8');
  const screen = `const esc = String;\n${source('invoice-print.js').match(/^function invoiceBankLine[\s\S]*?^}/m)?.[0]}`;
  // the tags on screen only hold the IBAN on one line
  assert.equal(vm.runInNewContext(`${screen}\ninvoiceBankLine(from)`, { from }).replace(/<[^>]+>/g, ''), said);
  assert.equal(vm.runInNewContext(`${pdf.match(/^function bankLine[\s\S]*?^}/m)?.[0]}\nbankLine(from)`, { from }), said);
});
