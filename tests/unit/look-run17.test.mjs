// Test run 17 (look and understandability): wrong or misleading texts, menu paths that do not exist and small layout markup.
// Run: node --test tests/unit/look-run17.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { cut, source } from './browser-source.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');

/** Run cut-out pieces in a fresh context and return the value of the last line. @param {string} code @param {Record<string, any>} [globals] @returns {any} */
const run = (code, globals = {}) => vm.runInNewContext(code, { esc: String, ...globals });

/** All scripts below a folder of the app, without foreign, legacy and generated ones. @param {string} folder @returns {string[]} */
function scripts(folder) {
  return fs.readdirSync(path.join(APP, folder), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.js$/.test(f) && !/vendor|legacy|gen[\\/]/.test(f)).map((f) => path.join(APP, folder, f));
}
/** The lines of those scripts that are no comments, as [file, line]. @returns {[string, string][]} */
function textLines() {
  return ['public', 'lib', 'gateway'].flatMap(scripts).flatMap((file) => fs.readFileSync(file, 'utf8').split('\n')
    .filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).map((l) => /** @type {[string, string]} */ ([path.basename(file), l.replaceAll('&amp;', '&')])));
}

test('M2: with the XRechnung incomplete, ZUGFeRD stands in a line of its own', () => {
  const show = run(`${cut(source('invoice-settings.js'), 'function invoiceBizCheckHtml')}invoiceBizCheckHtml`);
  const missing = show({ invoice: [], xml: ['Deine Telefonnummer'], zugferd: [], hints: [] });
  assert.ok(missing.includes('✓ auch für ZUGFeRD'), missing);
  assert.ok(!missing.includes(' und ZUGFeRD'), missing);
  assert.ok(show({ invoice: [], xml: [], zugferd: [], hints: [] }).includes('auch für die XRechnung und ZUGFeRD'));
});

/** Menu paths of one line that name no group or tile. @param {string} line @param {string[]} groups @param {string[]} tiles @returns {string[]} */
function wrongPaths(line, groups, tiles) {
  const out = /\bDrucke › Druck\b|unter Drucker › Meldungen/.test(line) ? [line.trim().slice(0, 80)] : [];
  for (const [, menu, rest] of line.matchAll(/(Einstellungen|Mehr) › (?:<[^>]*>)?([^<'"`“]*)/g)) {
    const names = menu === 'Mehr' ? tiles : groups;
    // a text goes on in the next string or line in the middle of a name: what is there must begin one
    const known = !rest.trim() || FOREIGN.test(rest) || names.some((n) => rest.startsWith(n) || n.startsWith(rest.trim()));
    if (!known) out.push(`${menu} › ${rest.slice(0, 40)}`);
  }
  return out;
}
// menus of other programs: Home Assistant, the printer, a slicer
const FOREIGN = /^(Netzwerk|Gerät|Add-ons|Apps|System|Personen|Konfigurieren|Materialien|Spoolman\)|Application Keys)/;

test('low 4: every menu path into the settings and „Mehr“ names a menu that exists', () => {
  const groups = [...scripts('public')].flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/grpOpen\('[\w-]+', '[^']*', '([^']+)'/g)].map((m) => m[1]));
  // the headings above the groups, and the groups whose name is put together while drawing
  groups.push(...[...source('settings.js').matchAll(/settingsHead\('([^']+)'\)/g)].map((m) => m[1]), 'Drucker & Mehrfarb-Einheiten', 'Drucker & AMS', 'Mein Konto');
  const more = source('more.js');
  const tiles = [...more.matchAll(/'#[\w?=-]+', '[^']*', '([^']+)', '/g)].map((m) => m[1]);
  tiles.push(...[...more.matchAll(/^\s*\['([^']+)', \[$/gm)].map((m) => m[1]), 'Etiketten, QR-Deckel & NFC', 'Etiketten', 'Handbuch & PDFs');
  // menus of other programs: Home Assistant, the printer, a slicer
  const foreign = /^(Netzwerk|Gerät|Add-ons|Apps|System|Personen|Konfigurieren|Materialien|Spoolman\)|Application Keys)/;
  const wrong = textLines().flatMap(([file, line]) => wrongPaths(line, groups, tiles).map((w) => `${file}: ${w}`));
  // source guard: menu paths in visible texts against the menu names
  assert.ok(groups.length > 15 && tiles.length > 20, `${groups.length} groups, ${tiles.length} tiles`);
  // source guard: menu paths in visible texts against the menu names
  assert.deepEqual(wrong, []);
});

test('low 6, 9 and the help: no fixed container number, one spelling of „geslict“, no „er“ for a guest, nothing from development', () => {
  const help = ['help-data.js', 'help-faq-1.js', 'help-faq-2.js', 'storage.js', 'wish-for-guest.js'].map(source).join('\n');
  assert.doesNotMatch(help, /pct resize \d/);
  assert.doesNotMatch(textLines().map(([, l]) => l).join('\n'), /[Gg]eslicet/);
  assert.doesNotMatch(help, /Hat er (die|schon)|ihm, er sieht|sein alter Zugang|Löscht (der|ein) Gast sein|Seitdem hat sich der Code/);
});

test('low 5: a project without prints says nothing about private prints', () => {
  const text = source('projects.js').split('\n').find((l) => l.startsWith('const projectCostText'));
  const row = run(`${text}\n${cut(source('projects.js'), 'function projectCostsRow')}projectCostsRow`, { featSlim: () => false, fmtEur: (n) => `${n} €`, fmtNum: String });
  assert.equal(row({ cost: 0 }, false), 'Kosten: <b>0 €</b>');
  assert.match(row({ cost: 3 }, true), /Alle Drucke sind privat.*Drucker › Verlauf › Druck öffnen › Zweck/);
});

test('low 3: the hint of an order without a price stands under its name', () => {
  const row = run(`${cut(source('invoice-ledger.js'), 'function ledgerPickRowHtml')}ledgerPickRowHtml`, { fmtEur: (n) => `${n} €` });
  const html = row({ id: 1, name: 'Modelleisenbahnanlage', price_agreed: 0 });
  assert.match(html, /kein Preis: Projekt öffnen<\/div><\/span>\s*<span class="price-box"><\/span>/);
  assert.match(row({ id: 1, name: 'x', price_agreed: 5 }), /<span class="price-box">5 €<\/span>/);
});

test('a goods receipt line without a price shows no sum of 0,00 €', () => {
  let total = 0;
  const text = run(`${cut(source('goods-receipt.js'), 'function goodsReceiptLineSumText')}goodsReceiptLineSumText`,
    { goodsReceiptLineQty: () => 1, goodsReceiptLineTotal: () => total, vatPaid: (n) => n, fmtEur: (n) => `${n} €` });
  assert.equal(text({}), '');
  total = 4;
  assert.equal(text({}), '1 Stück = 4 €');
});

test('a task without a help page of the maker offers „Im Web suchen“', () => {
  const code = source('maintenance.js');
  const label = run(`${cut(code, 'const MAINTENANCE_HELP_SITE')}\n${/^const maintenanceSearchLabel = .*$/m.exec(code)[0]}\nmaintenanceSearchLabel`);
  assert.equal(label('Selbstbau'), 'Im Web suchen');
  assert.equal(label('P1S'), 'In Bambu-Wiki suchen');
});

test('low 11: a number and its unit stay together', () => {
  const code = source('basics.js');
  const lines = ['const KG_G', 'const BYTES_PER_GB', 'const BYTES_MB_COMMA_UNDER', 'const fmtWeight']
    .map((s) => code.split('\n').find((l) => l.startsWith(s)));
  const [weight, bytes] = run(`${lines.join('\n')}\n${cut(code, 'const fmtBytes = (b) =>')}\n[fmtWeight, fmtBytes]`, { fmtNum: String });
  for (const text of [weight(5), weight(2000), bytes(0), bytes(5 * 1048576), bytes(2 * 1073741824)]) assert.match(text, /^\d+\u00a0(g|kg|KB|MB|GB)$/);
});

test('low 10: the palette says „Farbcode“, not „Hex“', () => {
  // source guard: visible words of the palette
  assert.doesNotMatch(source('colors.js'), /Ohne Hex|Hex fehlt/);
});

/** Stand-in for MouseEvent: only the type counts. */
class FakeClick {
  /** Keep the type. @param {string} type */
  constructor(type) { this.type = type; }
}

/** preventDefault of the stand-in events. @returns {void} */
function nothing() { /* there is no default to prevent */ }

/** Is the element marked as pressable? Both stand-ins answer for keyPressAsClick. @returns {boolean} */
const marked = () => true;
/** An element that is not marked. @returns {boolean} */
const unmarked = () => false;

test('M3: Enter and Space press what is marked PRESSABLE once, and only that', () => {
  const press = run(`${cut(source('basics.js'), 'function keyPressAsClick')}keyPressAsClick`, { MouseEvent: FakeClick, CSS: { escape: String } });
  const clicks = [];
  const element = { matches: marked, attributes: [], isConnected: true, dispatchEvent: clicks.push.bind(clicks) };
  for (const key of ['Enter', ' ', 'a']) press({ key, target: element, preventDefault: nothing });
  press({ key: 'Enter', target: { ...element, matches: unmarked }, preventDefault: nothing });
  assert.deepEqual(clicks.map((e) => e.type), ['click', 'click']);
  // a second handler of its own would press twice
  for (const file of ['sales.js', 'workshop-tablet.js', 'stock-list.js', 'status.js']) {
    // source guard: no file keeps a key handler of its own
    assert.doesNotMatch(source(file), /addEventListener\('keydown', \(e\) => \{ if \(e\.key === 'Enter'|onkeydown = statusTopinfoKey/, file);
  }
});
