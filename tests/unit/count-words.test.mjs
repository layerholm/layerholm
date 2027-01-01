// Sentences with a count in them: one piece reads in the singular (missing parts, finished pieces), and the date after the middle dot keeps its space.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { cut, source } from './browser-source.mjs';

/** Count and word, as in basics.js. @param {number} n @param {string} one @param {string} many */
const counted = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Page names the scripts expect. */
const page = {
  esc: String, fmtDate: () => '28.12.2026', fmtEur: (v) => `${v} €`, plural: (n, one, many) => (n === 1 ? one : many), feat: () => true, viewerOnly: () => false,
  counted, prodsCostHtml: () => '', prodlPlacesHtml: () => '', prodsShortHtml: () => '',
};
/** A vm context with these functions of one page script. @param {string} file @param {string[]} names @param {Record<string, any>} [more] */
const load = (file, names, more = {}) => {
  const ctx = vm.createContext({ ...page, ...more });
  /** How the function starts in the source. @param {string} n */
  const start = (n) => (source(file).includes(`async function ${n}(`) ? `async function ${n}(` : `function ${n}(`);
  vm.runInContext(names.map((n) => cut(source(file), start(n))).join('\n'), ctx);
  return ctx;
};
/** The reprint sentences for so many missing pieces. @param {number} missing @param {number} total */
function reprint(missing, total) {
  const ctx = vm.createContext({ ...page, URLSearchParams }), q = { print_id: 1, name: 'Vase', date: '2026-12-28', missing, total };
  vm.runInContext(source('reprint.js'), ctx);
  /** One sentence of the page script. @param {string} name */
  const html = (name) => vm.runInContext(name, ctx);
  return [html('reprintCardHtml')([q]), html('reprintBodyHtml')(q), html('reprintNoteHtml')(q)].join(' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

test('one missing part: „fehlt“, several: „fehlen“', () => {
  const one = reprint(1, 1);
  assert.match(one, /1 von 1 Teil fehlt · 28\.12\.2026/);
  assert.match(one, /Von Vase fehlt 1 von 1 Teil\./);
  assert.match(one, /Nachdruck: 1 von 1 Teil fehlt\./);
  assert.doesNotMatch(one, /fehlen 1|Teil fehlen/);
  assert.match(reprint(3, 10), /3 von 10 Teilen fehlen · /);
});

test('finished pieces in words: one and several', () => {
  const assign = load('product-assign.js', ['prodaDeleteHint']);
  /** Question before a print is deleted. */
  const hint = (whole, countedParts) => assign.prodaDeleteHint({ dataset: { counted: whole, countedParts } });
  assert.equal(hint('1', '0'), ' Er zählt 1 Stück im Bestand. Das fällt dann weg.');
  assert.equal(hint('4', '1'), ' Er zählt 4 Stück und 1 Teil im Bestand. Das fällt dann weg.');
  const project = load('product-project.js', ['prodpCostHtml']);
  /** Cost lines of a project. */
  const cost = (unknown) => project.prodpCostHtml({ pieces: 0, planned_pieces: 0, unknown, elsewhere: 0 });
  assert.match(cost(1), /1 Stück ohne bekannte Kosten, es zählt hier nicht mit/);
  assert.match(cost(2), /2 Stück ohne bekannte Kosten, sie zählen hier nicht mit/);
  const stock = load('product-stock.js', ['prodsNotesHtml']);
  /** Notes below a variant. */
  const notes = (waiting) => stock.prodsNotesHtml({ parts: [], waiting });
  assert.match(notes(1), /1 Stück wartet auf Bewertung/);
  assert.match(notes(3), /3 Stück warten auf Bewertung/);
});

/** The question the page asks about a storage place with so many finished pieces.
 * @param {string} script
 * @param {string} name
 * @param {number} pieces
 * @param {(ctx: any) => Promise<any>} ask
 */
async function asked(script, name, pieces, ask) {
  const questions = [], place = { id: 1, name: 'Regal', product_store: 1, only_accessories: false };
  /** Keeps the question and says no. @param {string} text */
  const confirm = (text) => { questions.push(text); return false; };
  const ctx = load(script, [name], { state: { spools: [] }, locationsListState: {}, locById: () => place, confirm });
  /** So many pieces lie there. */
  ctx.locationsPiecesAt = async () => pieces;
  await ask(ctx);
  return questions[0];
}

test('a storage place with one finished piece asks in the singular', async () => {
  /** Change the kind of the place. */
  const kind = (ctx) => ctx.locationsKindAsked({ id: 1, name: 'Regal', product_store: 1 }, { product_store: 0, only_accessories: true });
  assert.match(await asked('locations.js', 'locationsKindAsked', 1, kind), /liegt noch etwas: 1 fertiges Teil\./);
  assert.match(await asked('locations.js', 'locationsKindAsked', 5, kind), /liegt noch etwas: 5 Stück fertige Teile\./);
  /** Delete the place. */
  const remove = (ctx) => ctx.locationsDelete(1);
  assert.match(await asked('locations-list.js', 'locationsDelete', 1, remove), / 1 fertiges Teil dort steht dann ohne Ort/);
  assert.match(await asked('locations-list.js', 'locationsDelete', 5, remove), / 5 Stück fertige Teile dort stehen dann ohne Ort/);
});

test('the list of places counts one piece in the singular', async () => {
  for (const [qty, words] of [[1, '1 fertiges Teil'], [2, '2 Stück fertige Teile']]) {
    const row = { dataset: { lpieces: '7' }, textContent: '' };
    const lying = { products: [{ variants: [{ places: [{ id: 7, qty }] }] }] };
    const ctx = load('locations-list.js', ['locationsFillPieces'], { $$: () => [row], api: async () => lying });
    await ctx.locationsFillPieces();
    assert.equal(row.textContent, words);
  }
});
