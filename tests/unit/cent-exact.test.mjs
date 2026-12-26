// What the calculation table, the offer and the invoice show adds up to the cent: many random, repeatable cases.
// Also: hours and percent are read the same way in the preview and when saving.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { moneyRulesScript } from '../../layerholm/lib/billing/money-rules.js';
import { createReceiptBlocks } from '../../layerholm/lib/billing/invoice-blocks.js';
import { splitExtras, channelFee } from '../../layerholm/lib/billing/offer-extras.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const basics = fs.readFileSync(path.join(PUBLIC, 'basics.js'), 'utf8');
/** Source of one top-level definition of basics.js. @param {string} start @param {string} end */
const cut = (start, end) => { const at = basics.indexOf(start); return basics.slice(at, basics.indexOf(end, at) + end.length - 1); };
const readNumber = `${cut('function readNumberText(', '\n}\n')}\n${cut('const typedNumber = ', '\n};\n')}`;
const channels = [{ name: 'Etsy', pct: 6.5, fixed: 0.2 }, { name: 'Markt', pct: 0, fixed: 1.5 }, { name: 'Groß', pct: 33.3, fixed: 0 }, { name: 'Halb', pct: 50, fixed: 0.01 }];
const ctx = vm.createContext({ Math, Number, String, Object, Array, JSON, featSlim: () => false, featSmallBusiness: () => false,
  state: { settings: { sales_channels: channels } }, feat: () => true,
  fmtEur: (v) => v, fmtNum: (v) => String(v), plural: (n, a, b) => (n === 1 ? a : b), esc: (v) => String(v) });
vm.runInContext(`${moneyRulesScript()}\n${readNumber}`, ctx);
for (const file of ['sales-channels.js', 'projects.js']) vm.runInContext(fs.readFileSync(path.join(PUBLIC, file), 'utf8'), ctx);
const { projectQuoteCalculate, projectQuoteResultHtml, projectOptionalDecimal } = /** @type {any} */ (vm.runInContext(
  '({ projectQuoteCalculate, projectQuoteResultHtml, projectOptionalDecimal })', ctx));

/** Repeatable random numbers (mulberry32). @param {number} seed @returns {() => number} */
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Whole cents of an amount. @param {number} v */
const cents = (v) => Math.round(v * 100);

/** Packaging and channel fee add up to the total with both, and the fee is the one of the document. @param {any} c @param {string} what */
function checkExtras(c, what) {
  if (!c.ext.channel && !c.ext.packaging) return;
  assert.equal(cents(c.total) + cents(c.ext.packaging) + cents(c.ext.fee), cents(c.ext.grand), what);
  if (c.ext.channel) assert.equal(cents(c.ext.fee), cents(channelFee(channels.find((x) => x.name === c.ext.channel), c.ext.grand)), what);
}

test('the rows of the calculation add up (3000 random cases)', () => {
  const rnd = random(7);
  /** One of the list. @param {any[]} list */
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  /** A random number with a decimal comma. @param {number} max @param {number} [digits] */
  const num = (max, digits = 2) => (rnd() * max).toFixed(digits).replace('.', ',');
  for (let i = 0; i < 3000; i++) {
    const fields = { quote_labor_h: num(5, 2), quote_rate: num(60), quote_extra: num(20), margin_pct: num(80, 1), quote_vat: pick(['0', '7', '19']),
      quote_qty: String(1 + Math.floor(rnd() * 25)), quote_round: pick(['0', '0', '0.05', '0.5', '1']), quote_channel: pick(['', 'Etsy', 'Markt', 'Groß', 'Halb']),
      quote_packaging: pick(['0', '1,5', num(8)]) };
    const q = { printed: { count: 0, cost: 0 }, planned: { cost: Number((rnd() * 90).toFixed(2)) }, defaults: { margin_pct: 0, vat_pct: 0, hourly_rate: 20 } };
    const c = projectQuoteCalculate(q, { elements: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v }])) });
    const what = `case ${i}: ${JSON.stringify(fields)} ${q.planned.cost}`;
    assert.equal(cents(c.base) + cents(c.labor) + cents(c.extra), cents(c.self), what);
    for (const k of ['self', 'net', 'gross', 'total']) assert.ok(Math.abs(c[k] * 100 - cents(c[k])) < 1e-6, `${k} not whole cents: ${what}`);
    const rows = [...projectQuoteResultHtml(q, c).matchAll(/<tr><td>([^<]*)<\/td><td [^>]*>(?:<b>)?(-?[\d.e-]+)/g)].map((m) => [m[1], Number(m[2])]);
    /** Sum of the rows with this label, in cents. @param {string} start */
    const of = (start) => rows.filter(([l]) => l.startsWith(start)).reduce((s, r) => s + cents(r[1]), 0);
    assert.equal(of('Selbstkosten') + of('+ ' + c.margin + ' % Marge') + of('+ ' + c.vat + ' % MwSt') + of('Rundung'), cents(c.total), what);
    checkExtras(c, what);
  }
});

test('offer and invoice lines add up (3000 random cases)', () => {
  const rnd = random(11);
  const { split, linesFor } = createReceiptBlocks({ db: null, HttpError: Error, getSettings: () => ({}), today: () => '2026-12-01' });
  for (let i = 0; i < 3000; i++) {
    const total = Number((1 + rnd() * 500).toFixed(2)), vat = [0, 7, 19][Math.floor(rnd() * 3)], qty = 1 + Math.floor(rnd() * 25);
    const amounts = split(total, vat);
    const extras = { packaging: rnd() < 0.5 ? Number((rnd() * 0.2 * total).toFixed(2)) : 0, channel: rnd() < 0.5 ? channels[Math.floor(rnd() * 3)] : null };
    const parts = splitExtras(amounts, vat, extras) || { goods: amounts, rows: [] };
    const lines = [...linesFor('Teil', '', qty, parts.goods.net, parts.goods.total), ...parts.rows];
    const what = `case ${i}: ${total} ${vat} ${qty}`;
    assert.equal(lines.reduce((s, l) => s + cents(l.total), 0), cents(amounts.total), what);
    assert.equal(lines.reduce((s, l) => s + cents(l.net), 0), cents(amounts.net), what);
    assert.equal(cents(amounts.net) + cents(amounts.tax), cents(amounts.total), what);
    for (const l of lines.filter((x) => x.qty > 1)) assert.equal(cents(l.piece_gross) * l.qty, cents(l.total), what);
  }
});

test('preview and saving read hours and percent alike', () => {
  assert.equal(projectOptionalDecimal('1.500'), 1.5);
  assert.equal(projectOptionalDecimal('1,5'), 1.5);
  assert.equal(projectOptionalDecimal(''), null);
  assert.equal(projectOptionalDecimal('abc'), 'abc', 'the server refuses it with a message');
  const c = projectQuoteCalculate({ printed: { count: 0, cost: 0 }, planned: { cost: 0 }, defaults: { margin_pct: 0, vat_pct: 0, hourly_rate: 20 } },
    { elements: { quote_labor_h: { value: '1.500' } } });
  assert.equal(c.hours, 1.5);
});
