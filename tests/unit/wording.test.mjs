// Counted texts use the singular and word lists stay outside the code

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';
import { addendumText } from '../../layerholm/lib/gateway/gateway-report-throttle.js';
import { statusSummary } from '../../layerholm/lib/core/report-text.js';
import { backupSpan, infoFrame } from '../../layerholm/lib/guests/guest-data.js';
import { leadNote } from '../../layerholm/lib/inventory/lead-times.js';
import { guestInfo } from '../../layerholm/gateway/lib/info-guest.js';
import path from 'node:path';
import { allFinds, findsIn, largeConstants, ROOT } from './count-words-scan.mjs';
import { DE_SEARCH_WORDS, DE_COLOR_WORDS, SKIP_HOST_NAMES, COLORS, VARIANTS } from '../../layerholm/lib/inventory/word-tables.js';
import { HA_MEASURE_WORDS, HA_PERIOD_WORDS, HA_PLUG_WORDS, HA_TOTAL_NAME_RE } from '../../layerholm/lib/power/ha-words.js';
import { readWordTable, listRows } from '../../layerholm/lib/util/word-table.js';

// ---------- count texts ----------
// Texts with a number, really produced with 0, 1 and 2: the singular only for exactly one ("1 Rolle", "0 Rollen").

/** A script of the guest pages of the gateway. @param {string} file */
const readGateway = (file) => fs.readFileSync(new URL(`../../layerholm/gateway/public/${file}`, import.meta.url), 'utf8');
/** The lines from one name to the next, for top-level constants. @param {string} file @param {string} from @param {string} to */
const block = (file, from, to) => source(file).slice(source(file).indexOf(from), source(file).indexOf(to));
/** Visible text of a piece of HTML. @param {string} html */
const visible = (html) => html.replace(/<[^<>]+>/g, '').replace(/\s+/g, ' ').trim();

const page = vm.createContext({ Date, Math, Number, Object, String, MS_PER_DAY: 86400000, me: null, fmtEur: (n) => `${n} €`, fmtDate: (d) => d, esc: (s) => String(s),
  pagesTimeHhmm: () => '12:00', CALENDAR_CONFIRM_MAX_ITEMS: 5, CALENDAR_STAGE: {}, pagesFmtHours: (h) => `${h} h` });
/** Run code in the page context. @param {string} code */
const run = (code) => vm.runInContext(code, page);
run(source('basics.js').split('\n').find((l) => l.startsWith('const fmtNum')));
run(block('basics.js', 'const plural =', 'const PRICE_EPSILON'));
run(block('data-import.js', 'const IMPORT_COUNT_WORDS', '/**\n * Undo the last import').replaceAll('const ', 'var '));
run(block('goods-receipt.js', 'const goodsReceiptBookedText', '/** booked from the inflow'));
run(block('maintenance.js', 'const maintenanceAddedText', 'const maintenanceTextClass').replaceAll('const ', 'var '));
for (const [file, name] of [['more.js', 'function moreTrashExtra'], ['calendar.js', 'function calendarLoadHtml'], ['calendar.js', 'function calendarConfirmBodyHtml'],
  ['invitations.js', 'function inviteText']]) run(cut(source(file), name));
run(block('analysis.js', 'const analysisStockText', '/**\n * Load and draw').replaceAll('const ', 'var '));
/** Run a function of the page. @param {string} call */
const text = (call) => visible(String(run(call)));

/** Every case: the call with N, then the words for 0, 1 and 2. */
const PAGE_CASES = [
  ["counted(N, 'Rolle', 'Rollen')", '0 Rollen', '1 Rolle', '2 Rollen'],
  ['countText(N, 1, "Tag", "Tage")', '0 Tage', '1 Tag', '2 Tage'],
  ['countText(N + 0.04, 1, "Tag", "Tage")', '0 Tage', '1 Tag', '2 Tage'],
  ['usageText({ prints: N, hours: 0, grams: 0, failed: N })', '0 Drucke · 0 h · 0 kg', '1 Druck · 0 h · 0 kg · 1 Fehldruck', '2 Drucke · 0 h · 0 kg · 2 Fehldrucke'],
  ['goodsReceiptBookedText({ spools: N, hotends: N })', 'Gebucht:', 'Gebucht: 1 Rolle, 1 Hotend', 'Gebucht: 2 Rollen, 2 Hotends'],
  ['moreTrashExtra({ kind: "purchase", counts: { spools: N, hotends: N } })', '', '1 Rolle · 1 Hotend', '2 Rollen · 2 Hotends'],
  ['calendarLoadHtml({ days: { d: { count: N, hours: 0 } } }, "d")', 'title="0 Projekte', 'title="1 Projekt', 'title="2 Projekte'],
  ['calendarConfirmBodyHtml({ date: "d", count: N, items: [], limits: { max: N, hours: 8 } }, "X")', 'stünden mit „X“ 0 Projekte', 'stünde mit „X“ 1 Projekt an',
    'stünden mit „X“ 2 Projekte'],
  ['inviteText({ name: "A", url: "u", days: N })', 'nur einmal', 'gilt 1 Tag und', 'gilt 2 Tage und'],
  ['String(N) + " " + importCountWord("spools", N)', '0 Rollen', '1 Rolle', '2 Rollen'],
  ['maintenanceAddedText(N)', '0 Aufgaben übernommen. Passe die Intervalle', '1 Aufgabe übernommen. Passe das Intervall', '2 Aufgaben übernommen. Passe die Intervalle'],
  ['maintenanceEveryTxt({ every_days: N, every_prints: N, every_hours: N })', '', 'jede Druckstunde oder jeden Druck oder jeden Tag',
    'alle 2 Druckstunden oder alle 2 Drucke oder alle 2 Tage'],
  ['analysisStockText({ stock: { count: N, value: 0 }, used: { count: N, value: 0 } })', '0 Rollen im Wert', '1 Rolle im Wert', '2 Rollen im Wert'],
];

test('page texts with 0, 1 and 2', () => {
  for (const [call, ...words] of PAGE_CASES) {
    words.forEach((want, n) => {
      const got = call.startsWith('calendarLoad') ? String(run(call.replaceAll('N', String(n)))) : text(call.replaceAll('N', String(n)));
      assert.ok(got.includes(want), `${call} with ${n}: „${got}“ lacks „${want}“`);
    });
  }
});

test('server texts with 0, 1 and 2', () => {
  assert.equal(addendumText(0), '');
  assert.match(addendumText(1), / 1 weitere Meldung der /);
  assert.match(addendumText(2), / 2 weitere Meldungen der /);
  for (const [warn, words] of [[1, '0 Fehler, 1 Warnung'], [2, '0 Fehler, 2 Warnungen']]) {
    const lines = statusSummary(Array.from({ length: warn }, () => ({ group: 'g', state: 'warn' })));
    assert.deepEqual(lines, [`- g: ${words}`]);
  }
  assert.match(backupSpan(1).regular, /rund 1 Monat /);
  assert.match(backupSpan(2).regular, /rund 2 Monate /);
  assert.match(JSON.stringify(infoFrame({ workshop: '', contact: '' }, { gatewayDeleteDays: 1 })), /es 1 Tag nach Ablauf.*?1 Tag nach dem Abschluss/);
  assert.match(leadNote({ source: 'shop', days: 0 }), /0 Tage/);
});

test('privacy information of the guest gateway with 1 and 2 days', () => {
  for (const [days, words] of [[1, '1 Tag'], [2, '2 Tage']]) {
    const told = JSON.stringify(guestInfo({ raw: {}, workshop: '', contact: '', deleteDays: days, ipDays: days, zone: 'Europe/Berlin', nowSec: 0 }).retention);
    assert.equal(told.split(`${words} `).length - 1, 3, told);
  }
});

test('privacy notice of the guest pages: days and months', () => {
  /** Stand-in element. */
  const element = () => ({ textContent: '', kids: [], append(...more) { this.kids.push(...more); } });
  /** Text of an element with everything inside it. @param {any} node */
  const read = (node) => (typeof node === 'string' ? node : [node.textContent, ...node.kids.map(read)].join(' '));
  const notice = vm.createContext({ Math, Number, String, document: { createElement: element } });
  const head = readGateway('guest-head.js').split('\n').find((l) => l.startsWith('const guestPlural'));
  vm.runInContext(head, notice);
  vm.runInContext(readGateway('privacy-text.js'), notice);
  for (const [n, days, months] of [[1, '1 Tag nach Ablauf', 'rund 1 Monat,'], [2, '2 Tage nach Ablauf', 'rund 2 Monate,']]) {
    const told = vm.runInContext(`[privacyDuration({ delete_days: ${n}, ip_days: ${n} }), privacyCopies({ backup_months: ${n} })]`, notice).flat().map(read).join(' ');
    assert.ok(told.includes(days) && told.includes(months), told);
  }
});

test('number tiles of the year and month review name one thing in the singular', () => {
  const tiles = [];
  const review = vm.createContext({ Math, Number, Object, fmtPct: (n) => `${n} %`,
    fmtNum: (n) => String(n), fmtKg: String, fmtEur: String, pagesFmtDur: String, pagesFmtHours: String,
    pagesCostParts: () => [], yearReviewShare: () => '', reviewPictureMeters: () => 0,
    reviewPictureDistance: () => '0 m', reviewPictureCompare: () => '',
    MONTH_REVIEW_HOURS_PER_DAY: 24, MONTH_REVIEW_PERCENT: 100, MONTH_REVIEW_MAX_LINES: 3, countText: (n) => String(n), yearReviewPercent: () => 100,
    /** Collects the tiles. @param {string} value @param {string} label */
    yearReviewTile: (value, label) => { tiles.push(`${value} ${label}`); return ''; } });
  vm.runInContext(block('basics.js', 'const plural =', 'const PRICE_EPSILON'), review);
  for (const [file, name] of [['year-review.js', 'function yearReviewTilesHtml'], ['month-review.js', 'function monthReviewCards']]) {
    vm.runInContext(cut(source(file), name), review);
  }
  for (const [n, want] of [[1, ['1 Druck', '1 Rolle gekauft', '1 Rolle leer gedruckt', '1 Wartung erledigt', '1 Verkaufs-Druck']],
    [2, ['2 Drucke', '2 Rollen gekauft', '2 Rollen leer gedruckt', '2 Wartungen erledigt', '2 Verkaufs-Drucke']]]) {
    tiles.length = 0;
    const year = { prints: n, ok: n, kg: 1, hours: 1, cost: 1, material: 1, power: 0, bought: { n, kg: 1, eur: 1 }, emptied: n, dried: { n: 0 }, maint: { n, cost: 0 }, sold: n };
    vm.runInContext(`yearReviewTilesHtml(${JSON.stringify(year)})`, review);
    for (const tile of want) assert.ok(tiles.includes(tile), `${tile} missing in ${tiles.join(' | ')}`);
    const month = vm.runInContext(`monthReviewCards(${JSON.stringify({ ...year, colors: [], materials: [], longest_s: 0 })})`, review);
    assert.equal(month[0].title, n === 1 ? 'Druck' : 'Drucke');
  }
});

// ---------- plural days ----------
// "1 Tag", "1 Teil": singular in the delivery date of a project, the dunning views and the lead time; the delivery date counts calendar days.

/** Visible text of a piece of HTML. @param {string} html */
const textPluralDays = (html) => html.replace(/<[^<>]+>/g, '').replace(/\s+/g, ' ').trim();
const context = vm.createContext({ Date, Math, String, MS_PER_DAY: 86400000, PROJECT_DUE_TIGHT_SHARE: 0.5, today: () => '2027-06-10',
  feat: () => true, fmtDate: (d) => d, fmtNum: (n) => String(n), fmtEur: (n) => `${n} €`, esc: (s) => s, pagesFmtHours: (h) => `${h} h` });
vm.runInContext(cut(source('projects.js'), 'function projectPlannedProgressHtml'), context);
for (const name of ['dunningRowHtml', 'dunningOverdueText', 'dunningFeesNote']) vm.runInContext(cut(source('reminder.js'), `function ${name}`), context);
/** Delivery date line of a project. @param {string} due @param {number} total */
const progress = (due, total) => textPluralDays(context.projectPlannedProgressHtml({ due_date: due }, { ready: 0, total, left_hours: 1 }));

test('delivery date of a project: calendar days, singular and plural', () => {
  // the clock does not matter: the day before is one day too late
  for (const [due, words] of [['2027-06-08', '2 Tage drüber'], ['2027-06-09', '1 Tag drüber'], ['2027-06-11', 'noch 1 Tag'],
    ['2027-06-12', 'noch 2 Tage']]) {
    assert.ok(progress(due, 2).endsWith(`Liefertermin ${due} (${words})`), `${due}: ${progress(due, 2)}`);
  }
  assert.doesNotMatch(progress('2027-06-10', 2), /Tag|drüber/, 'the day itself: neither late nor days left');
  assert.match(progress('2027-06-10', 1), /^0 von 1 Teil fertig /);
  assert.match(progress('2027-06-10', 2), /^0 von 2 Teilen fertig /);
});

test('overdue invoices and lead time: one day is singular', () => {
  for (const [days, words] of [[1, '1 Tag überfällig'], [3, '3 Tage überfällig']]) {
    const row = textPluralDays(context.dunningRowHtml({ id: 1, no: 'R1', customer: 'K', open: 5, days_overdue: days, due_date: '2027-06-01' }));
    assert.ok(row.includes(words), row);
  }
  assert.equal(leadNote({ source: 'shop', days: 1 }), ', Lieferzeit 1 Tag');
  assert.equal(leadNote({ source: 'shop', days: 4 }), ', Lieferzeit 4 Tage');
  assert.equal(leadNote({ source: 'default', days: 1 }), '');
});

// ---------- count words ----------
// "1 Rollen": no visible text may glue a number to a fixed plural noun. Every find of the scanner needs an entry with a
// reason in count-words-exceptions.json (file, a piece of the line, the noun); an entry that matches nothing is an error too.

const EXCEPTIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'unit', 'count-words-exceptions.json'), 'utf8'));
/** Does this exception cover the find? @param {any} e @param {any} f */
const matches = (e, f) => e.file === f.file && e.noun === f.noun && f.text.includes(e.has);

test('no number in front of a fixed plural noun (use plural() / guestPlural())', () => {
  const open = allFinds().filter((f) => !EXCEPTIONS.some((e) => matches(e, f)));
  // source guard: forbidden pattern, a number with a fixed plural noun is a fault of the source text (texts are run in wording.test.mjs)
  assert.deepEqual(open.map((f) => `${f.file}:${f.line} [${f.noun}] ${f.text}`), []);
});

test('every exception has a reason and still matches a line', () => {
  const finds = allFinds();
  for (const e of EXCEPTIONS) {
    // source guard: forbidden pattern, an exception without a reason
    assert.ok(e.reason.length > 10, `${e.file} ${e.has}: reason missing`);
    // source guard: forbidden pattern, a stale exception would hide a new fault
    assert.ok(finds.some((f) => matches(e, f)), `${e.file}: nothing matches "${e.has}" any more, remove the entry`);
  }
});

/** Nouns the scanner reports for one piece of source. @param {string} source @param {string} [file] */
const nouns = (source, file = 'a.js') => findsIn(source, file, largeConstants(['const LIMIT = 6;', 'const ONE = 1;'])).map((f) => f.noun);

test('the scanner finds the forms that occur in the app', () => {
  for (const [source, noun] of [
    ['toast(`${n} Rollen`);', 'Rollen'],
    ['`vor ${days} Tagen`', 'Tagen'],
    ['`<div><b>${d.count}</b><span>Drucke</span></div>`', 'Drucke'],
    ['`${r.moved} weitere Meldungen`', 'Meldungen'],
    ['const t = count + " Einträge gelöscht";', 'Einträge'],
    ["const t = String(n) + ' Dateien';", 'Dateien'],
    ['`${n} ` + `Bambu-Rollen`', 'Bambu-Rollen'],
    ['`${x}\n    Fotos`', 'Fotos'],
    ['`höchstens ${ONE} Dateien`', 'Dateien'],
  ]) assert.deepEqual(nouns(source), [noun], source);
  assert.deepEqual(nouns('echo "$n Sicherungen"', 'a.sh'), ['Sicherungen']);
  assert.deepEqual(nouns('Write-Host "$($x) $count Dateien"', 'a.ps1'), ['Dateien']);
});

test('the scanner leaves safe forms alone', () => {
  for (const source of [
    "`${n} ${plural(n, 'Rolle', 'Rollen')}`",
    "plural(n, '1 Eintrag', `Alle ${n} Einträge`)",
    "n === 1 ? '1 Druck' : `${n} Drucke`",
    "n > 1 ? `${n} Platten` : ''",
    '`höchstens ${LIMIT} Fotos`',
    '`${n} Stück, ${n} Zeichen, ${n} Fehler, ${n} Posten`',
    '// ${n} Rollen',
  ]) assert.deepEqual(nouns(source), [], source);
});

// ---------- word lists ----------
// The German word lists moved out of the code into .tsv files (lib/inventory/search-words-de.tsv, shop-words.tsv, lib/power/ha-words.tsv).
// The lists read from the files must equal the lists the code held before (frozen in tests/legacy/word-lists-before.json), order included.

const before = JSON.parse(fs.readFileSync(new URL('../legacy/word-lists-before.json', import.meta.url), 'utf8'));

test('filament search and colour words are the same as before', () => {
  assert.deepEqual(DE_SEARCH_WORDS, before.DE_SEARCH_WORDS);
  assert.deepEqual(DE_COLOR_WORDS, before.DE_COLOR_WORDS);
  assert.deepEqual(Object.keys(DE_SEARCH_WORDS), before.searchKeyOrder);
  assert.deepEqual(Object.keys(DE_COLOR_WORDS), before.colorKeyOrder);
});

test('price search lists are the same as before', () => {
  assert.deepEqual(SKIP_HOST_NAMES, before.SKIP);
  assert.deepEqual(COLORS, before.COLORS);
  // added on purpose since then: '285mm', so that "285mm" written in one word counts as another diameter
  assert.deepEqual(VARIANTS.filter((v) => v !== '285mm'), before.VARIANTS);
});

test('Home Assistant word lists are the same as before', () => {
  assert.equal(HA_MEASURE_WORDS.source, before.HA_MEASURE);
  assert.equal(HA_PERIOD_WORDS.source, before.HA_PERIOD);
  assert.equal(HA_TOTAL_NAME_RE.source, before.HA_TOTAL);
  assert.deepEqual([...HA_PLUG_WORDS], before.HA_PLUG);
  assert.ok(HA_PERIOD_WORDS.test('printer_energy_today') && !HA_PERIOD_WORDS.test('printer_energy'));
});

test('table reader skips comments and empty lines and keeps the order', () => {
  const rows = readWordTable(new URL('../../layerholm/lib/power/ha-words.tsv', import.meta.url));
  assert.ok(rows.length > 10 && rows.every((row) => !row[0].startsWith('#')));
  assert.deepEqual(listRows(rows, 'plug').map(([word]) => word), before.HA_PLUG);
});
