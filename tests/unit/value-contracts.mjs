// The value contracts of the app: for every state that is stored or sent, where the producer's words and the readers' maps are in the code
// (tests/unit/value-contracts.test.mjs compares them, tests/value-flows-test.mjs holds real answers against them).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { walkSource } from '../../tools/source-walk.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** @param {string} rel file below layerholm/ @returns {string} */
const text = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * Value of a constant that is a plain literal in the source (`const NAME = …;`).
 * @param {string} rel file below layerholm/
 * @param {string} name constant
 * @returns {any}
 */
function constant(rel, name) {
  const source = text(rel);
  const found = source.match(new RegExp(`const ${name} =\\s*(?:/\\*\\*[\\s\\S]*?\\*/\\s*)?(?:new Set)?\\(?`));
  // source guard: reader of a word contract. A constant that the producer side no longer has must fail instead of comparing nothing
  assert.ok(found, `${name} not found in ${rel}`);
  const from = /** @type {number} */ (found.index) + found[0].length;
  const end = source.slice(from).search(/;[ \t]*(?:\/\/[^\n]*)?\r?\n/);
  const literal = source.slice(from, from + end).replace(/\)\s*$/, '');
  return new Function('LEGACY_DELETION_KINDS', `return ${literal}`)([]);
}

/** Words of a list constant: entries are words or [word, …] pairs. @param {string} rel @param {string} name @returns {string[]} */
const listed = (rel, name) => constant(rel, name).map((/** @type {any} */ e) => (Array.isArray(e) ? e[0] : e));
/** Keys of a map constant. @param {string} rel @param {string} name @returns {string[]} */
const keys = (rel, name) => Object.keys(constant(rel, name));

/**
 * The first group of every match, without repeats; an empty result is an error (the pattern no longer finds the producer).
 * @param {string[]} files files below layerholm/
 * @param {RegExp} pattern with the g flag
 * @returns {string[]}
 */
function found(files, pattern) {
  const words = files.flatMap((f) => [...text(f).matchAll(pattern)].map((m) => m[1]));
  // source guard: reader of a word contract. An empty result means the pattern no longer finds the producer, which must fail
  assert.ok(words.length, `${pattern} finds nothing in ${files.join(', ')}`);
  return [...new Set(words)];
}

/** Quoted words inside expressions that match `pattern` (group 1 = the expression). @param {string[]} files @param {RegExp} pattern @returns {string[]} */
const quotedIn = (files, pattern) => [...new Set(found(files, pattern).flatMap((part) => [...part.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])))];

/** The words of `delivered` that `known` lacks. @param {string[]} delivered @param {string[]} known @returns {string[]} */
export const unknownTo = (delivered, known) => delivered.filter((w) => !known.includes(w));

/** All .js files of a folder below layerholm/. @param {string} dir @returns {string[]} */
const filesOf = (dir) => walkSource(path.join(ROOT, dir)).filter((f) => f.endsWith('.js')).map((f) => path.relative(ROOT, f).replaceAll('\\', '/'));

/**
 * Contracts: `made` = words the producer can deliver, `read` = maps and lists of readers that must know every one of them,
 * `asked` = words a reader compares with or filters by, each of which the producer has to be able to deliver.
 * @type {Record<string, () => { made: string[], read?: Record<string, string[]>, asked?: Record<string, string[]> }>}
 */
export const CONTRACTS = {
  'spool status': () => ({
    made: listed('lib/db/tables.js', 'SPOOL_STATUS'),
    read: { 'status names of the page': keys('public/basics.js', 'SPOOL_STATUS'), 'sort order': keys('public/basics.js', 'SPOOL_STATUS_ORDER'),
      'text of the bot': keys('lib/bot/bot-stock.js', 'SPOOL_STATE_TEXT'), 'filter chips': keys('public/stock.js', 'STOCK_STATUS_FILTER') },
    asked: { 'pick order of the AMS': keys('public/ams.js', 'AMS_PICK_STATUS_ORDER') },
  }),
  'hotend status': () => ({
    made: listed('lib/db/tables.js', 'HOTEND_STATUS'),
    read: { page: keys('public/basics.js', 'HOTEND_STATUS') },
  }),
  'project stage': () => ({
    made: listed('lib/billing/sales.js', 'STAGES'),
    read: { board: keys('public/sales.js', 'SALES_STAGE_LABEL'), calendar: keys('public/calendar.js', 'CALENDAR_STAGE') },
    asked: { 'open for friends': listed('public/friends.js', 'FRIEND_OPEN_STATES'), 'done column': listed('public/sales.js', 'SALES_BOARD_DONE_STAGES') },
  }),
  'document status of invoices': () => ({
    made: found(['lib/billing/invoice-payments.js'], /st: '([a-z_]+)'/g),
    read: { 'pill of the list': keys('public/invoice.js', 'INVOICE_STATUS') },
    asked: { 'open in the book': listed('lib/billing/invoice-book.js', 'OPEN_STATES'), 'open in the dunning list': listed('lib/billing/dunning-list.js', 'OPEN_STATES') },
  }),
  'document type': () => ({
    made: [...new Set(Object.values(JSON.parse(text('lib/db/legacy/values-history.json')).invoiceTypes))].map(String),
    read: { 'mail templates of the page': keys('public/invoice-settings.js', 'INVOICE_TPL_KINDS') },
    asked: { 'mail templates of the server': listed('lib/core/settings.js', 'MAIL_TEMPLATE_KINDS') },
  }),
  'accessory state': () => ({
    made: listed('lib/inventory/accessories.js', 'ACCESSORIES_STATES'),
    read: { page: keys('public/accessories.js', 'ACC_STATE_LABEL') },
  }),
  'print result': () => ({
    made: listed('lib/printing/prints-capture.js', 'RESULTS'),
    read: { 'list of prints': listed('public/prints.js', 'PRINTS_RESULTS'), 'print statistics': keys('public/print-statistics.js', 'PRINT_STATS_TRACE_RESULTS') },
    asked: { rating: listed('lib/http/routes-printer.js', 'RATING_RESULTS') },
  }),
  'wish status in the app': () => ({
    made: keys('lib/printing/print-wishes.js', 'WISH_STATUS'),
    asked: { 'page of the wishes': found(['public/print-wishes.js'], /\bw\.status (?:===|!==) '([a-z_]+)'/g),
      'written by the gateway import': found(['lib/gateway/gateway-wish-import.js'], /status = '([a-z_]+)'/g) },
  }),
  'guest state': () => ({
    made: quotedIn(['lib/gateway/gateway-guests.js'], /export function guestState\(([\s\S]*?)\n}/g).filter((w) => w !== 'deleting'),
    read: { 'guest list': keys('public/gateway-guests.js', 'GUEST_ADMIN_STATE') },
    asked: { 'compared by the page': found(['public/gateway-guests.js'], /g\.state (?:===|!==) '([a-z_]+)'/g) },
  }),
  'kind of a deletion in the log': () => ({
    made: found(filesOf('lib/gateway'), /(?:reserve|logEntry)\([^;]*?kind: '([a-z_]+)'/g).concat(found(['lib/gateway/gateway-deletion-flow.js'], /opt\.kind \|\| '([a-z_]+)'/g),
      found(['lib/gateway/gateway-guests.js'], /requestDeletion\(id, '([a-z_]+)'/g)),
    read: { 'log of the page': keys('public/gateway-rebuild.js', 'REBUILD_KINDS') },
  }),
  'mail order job': () => ({
    made: found(['lib/ai/ai-queue.js'], /status(?:: | = )'([a-z_]+)'/g),
    read: { page: keys('public/mail.js', 'MAIL_JOB_STATUS') },
  }),
  'printer state': () => ({
    made: [...new Set(['creality', 'moonraker', 'prusalink', 'raise3d'].flatMap((a) => Object.values(constant(`lib/printers/adapters/${a}.js`, 'STATE'))))].map(String),
    read: { 'word of the server': keys('lib/printers/printer-state.js', 'STATE_DE'), 'AMS page': keys('public/ams.js', 'AMS_PR_STATE') },
  }),
  'row of the status page': () => ({
    made: quotedIn(filesOf('lib'), /\badd\('[^'\n]+', [^\n]+?, ((?:[^,\n]*\? )?'(?:ok|warn|error|off|info)'(?: : [^,\n]+)?),/g),
    read: { icon: keys('public/status.js', 'STATUS_ICON'), word: keys('public/status.js', 'STATUS_TXT'), color: keys('public/status.js', 'STATUS_CLASS') },
  }),
  'storage level': () => ({
    made: quotedIn(['lib/db/storage.js'], /space\.free < limits\.\w+ \* MB\) return ('[a-z]+')/g).concat('ok'),
    read: { 'storage page': keys('public/storage.js', 'STORAGE_LEVELS') },
  }),
  'kind of an NFC tag': () => ({
    made: Object.values(constant('lib/labels/nfc.js', 'LINK_KINDS')).map(String),
    read: { page: keys('public/nfc.js', 'NFC_TAG_KIND_LABELS') },
  }),
  'event of the gateway': () => ({
    made: found(filesOf('gateway/lib'), /(?:writeEvent\(db, |wishEvent\(db, |write\(account, ref, )'([a-z_]+)'/g),
    read: { 'pickup of the app': [...constant('lib/gateway/gateway-link.js', 'WISH_KINDS'), ...constant('lib/gateway/gateway-link.js', 'FILE_KINDS'),
      ...found(filesOf('lib/gateway'), /kind [!=]== '(account_[a-z]+)'/g)] },
    asked: { 'wish events': [...constant('lib/gateway/gateway-link.js', 'WISH_KINDS')], 'file events': [...constant('lib/gateway/gateway-link.js', 'FILE_KINDS')],
      'account events': found(filesOf('lib/gateway'), /kind [!=]== '(account_[a-z]+)'/g) },
  }),
  'command to the gateway': () => ({
    made: found(filesOf('gateway/lib'), /^ +([a-z]+(?:_[a-z]+)+)(?=\(|: )/gm),
    asked: { 'sent by the app': found(filesOf('lib/gateway'), /\bcommand\('([a-z_]+)'/g) },
  }),
  'kind of a hint of the gateway': () => ({
    made: listed('gateway/lib/hints.js', 'HINT_KINDS'),
    read: { 'numbers read by the app': listed('lib/gateway/gateway-client.js', 'HINT_KINDS') },
  }),
  'level of the log': () => ({
    made: listed('lib/util/log.js', 'LEVELS'),
    read: { 'status page': keys('public/status.js', 'STATUS_LOG_LV') },
  }),
};

