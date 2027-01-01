// What a click does where stock or money changes: booking a goods receipt, cancelling one, the total of an order, the note about spools without a
// price and anonymizing a customer. The page scripts run; only the page around them is a stand-in.
// Run: node --test tests/unit/money-clicks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut, pluralSource, lockSource } from './browser-source.mjs';
import { ANONYMIZE_WORD } from '../../layerholm/lib/billing/sales.js';

const basics = source('basics.js'), receipt = source('goods-receipt.js');

/** A line of a script that declares this name. @param {string} text @param {string} name @returns {string} */
function line(text, name) {
  return new RegExp(`^const ${name} = .*$`, 'm').exec(text)[0];
}

/**
 * Stand-ins for page functions: each of these names gives back the same value.
 * @param {string} names separated by blanks
 * @param {unknown} [value]
 * @returns {Record<string, () => unknown>}
 */
function stubs(names, value) {
  return Object.fromEntries(names.split(' ').map((name) => [name, () => value]));
}

/** The text as it is. @param {unknown} text @returns {string} */
function same(text) {
  return String(text);
}

/** An amount. @param {number} n @returns {string} */
function euro(n) {
  return `${n} €`;
}

/**
 * What the person is asked and what goes to the server.
 * @param {boolean} answer what the person answers to a question
 * @param {(url: string) => unknown} [data] what the server gives back
 * @returns {{ asked: string[], sent: string[], confirm: Function, api: Function }}
 */
function talk(answer, data) {
  const asked = [], sent = [];
  /** Notes the question. @param {string} text @returns {boolean} */
  function confirm(text) {
    asked.push(text);
    return answer;
  }
  /** Notes the request. @param {string} method @param {string} url @returns {Promise<unknown>} */
  async function api(method, url) {
    sent.push(`${method} ${url}`);
    return data ? data(url) : {};
  }
  return { asked, sent, confirm, api };
}

/** Runs the action of a button at once. @param {unknown} _button @param {() => unknown} action @returns {Promise<void>} */
async function atOnce(_button, action) {
  await action();
}

/**
 * The page around the button that books a goods receipt.
 * @param {ReturnType<typeof talk>} said
 * @returns {any} context with the booking function
 */
function bookingPage({ confirm, api }) {
  const ctx = vm.createContext({ confirm, apiBookOnce: api, withBusy: atOnce, goodsReceiptDraft: null, HEX_RE: /^#[0-9a-f]{6}$/i, moreColorsValid: () => true,
    ...stubs('inflowEmptyDraft', { items: [] }), ...stubs('goodsReceiptAppTakeOverNextOrder', false),
    ...stubs('toast buttonEl locCatchUp goodsReceiptBookBody goodsReceiptSayBooked purchaseUpdateShopBadge goodsReceiptSaveDraft loadSuggest renderGoodsReceipt') });
  vm.runInContext(`${pluralSource()}\n${line(receipt, 'goodsReceiptForeign')}\n${line(receipt, 'goodsReceiptOpenPrices')}`, ctx);
  for (const name of ['function goodsReceiptDraftValidationError', 'function goodsReceiptOpenPricesOk', 'async function goodsReceiptBookDraft']) {
    vm.runInContext(cut(receipt, name), ctx);
  }
  return ctx;
}

test('booking a mail without euro prices asks first: with no nothing is booked, with yes it is', async () => {
  for (const [answer, expected] of /** @type {const} */ ([[false, []], [true, ['POST receipt']]])) {
    const said = talk(answer), ctx = bookingPage(said);
    ctx.goodsReceiptDraft = { ki: { currency: 'CHF' }, items: [{ kind: 'spool', manufacturer: 'M', material: 'PLA', price: '' }] };
    await ctx.goodsReceiptBookDraft();
    assert.equal(said.asked.length, 1);
    assert.match(said.asked[0], /1 Position hat noch keinen Preis/);
    assert.deepEqual(said.sent, expected, `answer ${answer}`);
  }
});

/**
 * The list of recent receipts with one entry, two of its rolls opened; its trash button is tapped once.
 * @param {boolean} answer
 * @returns {Promise<ReturnType<typeof talk>>}
 */
async function cancelTapped(answer) {
  const entry = { id: 4, date: '2026-12-01', spool_count: 3, hotend_count: 0, expense_count: 0, opened_count: 2 };
  const said = talk(answer, (url) => (url === 'purchases' ? [entry] : {})), handlers = [];
  /** Keeps the handler of the button. @param {string} _type @param {Function} handler */
  function addEventListener(_type, handler) {
    handlers.push(handler);
  }
  const button = { dataset: { receiptCancel: '4' }, textContent: '', disabled: false, addEventListener };
  /** The trash buttons of the list. @param {string} selector @returns {object[]} */
  function $$(selector) {
    return selector === '[data-receipt-cancel]' ? [button] : [];
  }
  const ctx = vm.createContext({ PURCHASES_SHOWN: 20, confirm: said.confirm, api: said.api, $$, fmtDate: same, ...stubs('$', { innerHTML: '' }),
    ...stubs('focusReturn', () => {}), ...stubs('goodsReceiptPurchaseRowHtml goodsReceiptUsedText', ''), ...stubs('undoToast fail') });
  vm.runInContext(`${pluralSource()}\n${lockSource()}\n${cut(receipt, 'async function goodsReceiptDrawPurchases')}`, ctx);
  await ctx.goodsReceiptDrawPurchases();
  handlers[0]({ currentTarget: button });
  await new Promise((done) => setImmediate(done)); // the click runs on its own
  return said;
}

test('cancelling a receipt names the opened rolls; it deletes only after yes', async () => {
  for (const answer of [false, true]) {
    const said = await cancelTapped(answer);
    assert.match(said.asked[0], /3 Rollen \(davon 2 angebrochen\)/);
    assert.equal(said.sent.includes('DELETE purchases/4'), answer, `answer ${answer}: ${said.sent}`);
  }
});

test('the card of an order shows its total in euro, or says that there is none', () => {
  const ctx = vm.createContext({ esc: same, fmtDate: same, fmtEur: euro, ICON: {}, ...stubs('today', '2026-12-30'), ...stubs('inflowQty', 1),
    ...stubs('feat', false), ...stubs('inflowDaysAgoText inflowOpenPriceHtml trackingHtml inflowItemHtml inflowBookLabel iconHtml', '') });
  vm.runInContext(`${line(basics, 'fmtItemPrice')}\n${cut(source('inflow.js'), 'function inflowCardHtml')}`, ctx);
  /** The card of an order with this total. @param {number} total @returns {string} */
  function card(total) {
    return ctx.inflowCardHtml({ id: 1, total, date: '2026-12-01', draft: { items: [] } });
  }
  assert.match(card(42.5), /<span class="price">42\.5 €<\/span>/);
  assert.match(card(0), /<span class="price">ohne Preis<\/span>/);
});

const FREE = { spool_id: 7, grams: 120, cost: 0, label: 'PLA' };
const NOTE = /href="#spool\?id=7"/;

/** A context with the real note about spools without a price and stand-ins for the rest. @param {object} extra @returns {any} */
function costPage(extra) {
  const ctx = vm.createContext({ UNPRICED_BOOKED: '', esc: same, fmtEur: euro, fmtNum: same, ...stubs('feat', false), ...stubs('pagesCostParts', []), ...extra });
  vm.runInContext(cut(basics, 'function unpricedSpoolsHtml'), ctx);
  return ctx;
}

test('the cost preview of a print names the spool without a price', () => {
  const ctx = costPage({ ...stubs('pfSaleMargin', 30), ...stubs('featSlim', true), ...stubs('sellingPrice', 0),
    ...stubs('inputValue legacyValue tariffPriceHint', '') });
  vm.runInContext(cut(source('print-form.js'), 'function pfCostHtml'), ctx);
  const cost = { items: [FREE], rates: {}, total: 1, material: 0, hours: 1, depreciation: 0, consumables: 0, power: 0 };
  assert.match(ctx.pfCostHtml({ pf: {} }, cost), NOTE);
});

test('the costs of a project name it too', () => {
  const ctx = costPage({ ...stubs('projectQuoteShown', false),
    ...stubs('projectPrintRowHtml projectCostsRow projectLicenseHtml prodpBoxHtml slipProjectButtonHtml projectQuoteHtml', '') });
  vm.runInContext(cut(source('projects.js'), 'function projectExistingHtml'), ctx);
  assert.match(ctx.projectExistingHtml({ cost: 1 }, [{ items: [FREE] }]), NOTE);
});

test('the quote names it when it counts the printed rolls, not for an estimate', async () => {
  for (const usePrinted of [true, false]) {
    const out = { innerHTML: '' };
    /** The box of the quote; nothing else is on the page. @param {string} selector @returns {object|null} */
    function $(selector) {
      return selector === '#pj-quote-out' ? out : null;
    }
    const ctx = costPage({ $, window: {}, PROJECT_QUOTE_SELECT_FIELDS: [], PROJECT_QUOTE_INPUT_FIELDS: [],
      ...stubs('formEl', { ...stubs('addEventListener'), elements: {} }), ...stubs('api projectQuoteSummary', {}), ...stubs('projectQuoteProblem', null),
      ...stubs('projectQuoteCalculate', { usePrinted }), ...stubs('projectQuoteAgreedHtml projectQuoteResultHtml offerWorkDraw', '') });
    vm.runInContext(cut(source('projects.js'), 'async function projectDrawQuote'), ctx);
    await ctx.projectDrawQuote({ id: 1 }, [{ items: [FREE] }]);
    assert.equal(NOTE.test(out.innerHTML), usePrinted, out.innerHTML);
  }
});

test('anonymizing a customer asks for the word the server checks and sends what was typed', async () => {
  const sales = source('sales.js'), sent = [];
  let modal;
  /** Keeps the window. @param {any} options */
  function formOpenModal(options) {
    modal = options;
  }
  /** Notes the request. @param {string} method @param {string} url @param {object} body @returns {Promise<object>} */
  async function api(method, url, body) {
    sent.push([method, url, { ...body }]);
    return { name: 'K0001' };
  }
  const ctx = vm.createContext({ esc: same, formOpenModal, api, salesCustCache: [], ...stubs('toast renderCustomers') });
  vm.runInContext(`${cut(sales, 'function salesCustomerAnonymizeBody')}\n${cut(sales, 'function salesCustomerAnonymizeDialog')}`, ctx);
  ctx.salesCustomerAnonymizeDialog({ id: 3, name: 'Erika', customer_no: 'K0001', invoices: [{}] });
  assert.ok(modal.body.includes(`<b>${ANONYMIZE_WORD}</b>`), modal.body);
  assert.match(modal.body, /<b>1 Beleg\(e\)<\/b> unverändert/);
  assert.deepEqual(sent, [], 'opening the window sends nothing');
  const typed = ANONYMIZE_WORD.toLowerCase();
  await modal.onSubmit({ confirm: typed });
  assert.deepEqual(sent, [['POST', 'sales/gdpr/3', { confirm: typed }]]);
});
