// Every date field refuses nonsense years (3024, 0202), on the server and in the form alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DATE_MIN, dateMax, isPlausibleDate, latestDocumentDate, dayOrToday } from '../../layerholm/lib/util/util.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { createTablesAccess } from '../../layerholm/lib/db/tables.js';
import { cleanExtra } from '../../layerholm/lib/core/extra-fields.js';
import { readReceipt } from '../../layerholm/lib/billing/receipt-reader.js';
import { source } from './browser-source.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');

test('limits of a date', () => {
  assert.equal(isPlausibleDate('2026-02-28'), true);
  for (const bad of ['3024-01-01', '0202-01-01', '2026-02-30', '1989-12-31', '26-01-01', '']) assert.equal(isPlausibleDate(bad), false, bad);
  assert.equal(isPlausibleDate(dateMax()), true);
  assert.ok(latestDocumentDate() > '2000');
});

test('the tables refuse the year 3024', () => {
  const tables = createTablesAccess({ db: /** @type {any} */ ({}) });
  assert.throws(() => tables.cleanValue('date', '3024-01-01', 'purchase_date'), /außerhalb/);
  assert.equal(tables.cleanValue('date', '2026-01-01', 'purchase_date'), '2026-01-01');
});

test('extra fields, drying and maintenance refuse it too', () => {
  assert.throws(() => cleanExtra([{ key: 'd', label: 'Geprüft am', type: 'date', on: 'spool' }], 'spool', { d: '3024-01-01' }), /außerhalb/);
  assert.throws(() => dayOrToday('3024-01-01', HttpError), /außerhalb/);
  assert.match(dayOrToday('', HttpError), /^\d{4}-\d{2}-\d{2}$/);
});

test('a receipt date in the year 3024 is not taken over', async () => {
  /** A small e-invoice. @param {string} date */
  const xml = (date) => Buffer.from(`<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">
<cbc:ID>R-1</cbc:ID><cbc:IssueDate>${date}</cbc:IssueDate><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
<cac:LegalMonetaryTotal><cbc:PayableAmount currencyID="EUR">12.00</cbc:PayableAmount></cac:LegalMonetaryTotal></Invoice>`);
  assert.equal((await readReceipt(xml('3024-01-05'), 'application/xml', {})).date, null);
  assert.equal((await readReceipt(xml('2026-01-05'), 'application/xml', {})).date, '2026-01-05');
});

/** Date fields of one script without limits (the attributes follow on the same line or the next one). @param {string} file @returns {string[]} */
function unlimitedDateFields(file) {
  const rows = fs.readFileSync(path.join(PUBLIC, file), 'utf8').split('\n');
  const open = rows.map((line, i) => (/type="date"/.test(line) && !/dateAttrs|DateAttrs|\bmin=/.test(line + (rows[i + 1] ?? '')) ? `${file}:${i + 1}` : ''));
  return open.filter(Boolean);
}

test('every date field of the app pages states min and max', () => {
  assert.deepEqual(fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.js')).flatMap(unlimitedDateFields), []);
});

test('the form limits are the ones of the server', () => {
  const text = source('basics.js');
  const lines = text.split('\n');
  /** The line of the script that starts so. @param {string} start */
  const pick = (start) => lines.find((l) => l.startsWith(start));
  const ctx = vm.createContext({});
  const helpers = ['const localIsoDate', 'const today =', 'const daysFromToday', 'const DATE_INPUT_MIN',
    'const DATE_INPUT_YEARS_AHEAD', 'const dateAttrs', 'const documentDateAttrs'];
  vm.runInContext(helpers.map(pick).join('\n'), ctx);
  const attrs = vm.runInContext('dateAttrs()', ctx);
  assert.equal(attrs, ` min="${DATE_MIN}" max="${dateMax()}"`);
  assert.match(vm.runInContext('documentDateAttrs()', ctx), new RegExp(`max="\\d{4}-\\d\\d-\\d\\d"`));
});
