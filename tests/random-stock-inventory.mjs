// The stocktaking steps of tests/random-stock-test.mjs. The app side is the real code of the page (public/stocktaking.js, run in a vm
// with the api of the test); what has to come out is worked out here from the books of the test, never from the code.
import vm from 'node:vm';
import { source } from './unit/browser-source.mjs';

export const SHELVES = ['Regal A', 'Regal B'];
const NONE = '__none';

/**
 * The stocktaking page as the browser runs it, with the api of the test.
 * @param {(method: string, route: string, body?: any) => Promise<any>} api request that must succeed
 * @returns {any} vm context; `picks` are the choices of the reconciliation page, `failed` the error the page showed
 */
function page(api) {
  /** Nothing to do. */
  const nothing = () => {};
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const ctx = vm.createContext({ PAGES_NO_BREAK_SPACE: ' ', feat: () => false, state: {}, location: { hash: '' }, store: { set: nothing, get: () => null },
    today: () => day, fmtDate: (/** @type {string} */ d) => d.split('-').reverse().map(Number).join('.'), loadSuggest: nothing, toast: nothing,
    undoChange: nothing, undoable: (/** @type {string} */ m, /** @type {string} */ r, /** @type {any} */ b) => api(m, r, { ...b, _undo: true }),
    api: (/** @type {string} */ method, /** @type {string} */ route, /** @type {any} */ body) => api(method, route, body), view: null });
  /** The page shows an error. */
  ctx.fail = (/** @type {Error} */ e) => { ctx.failed = e; };
  ctx.$$ = (/** @type {string} */ selector) => ctx.picks[selector] || [];
  /** As stock-basics.js: the page reloads the storage locations before it books. */
  ctx.locationsSet = (/** @type {any[]} */ items) => { ctx.state.locations = items; };
  vm.runInContext(source('stocktaking.js'), ctx, { filename: 'stocktaking.js' });
  return ctx;
}

/** Can this roll of the books be counted at the place: there, not empty, not in the AMS? @param {any} m @param {string} loc @returns {boolean} */
const countable = (m, loc) => !m.deleted && m.status !== 'empty' && m.slot === null && (loc === NONE ? !m.loc : m.loc === loc);
/** The page functions read what the app says now. @param {any} w @returns {Promise<void>} */
async function redraw(w) {
  w.inv.byId.clear();
  for (const s of await w.must('GET', 'spools')) w.inv.byId.set(s.id, s);
}
/** The context object of the page. @param {any} w @returns {any} */
function pageCtx(w) {
  const { loc, expected, found, byId } = w.inv;
  return { inv: { loc, expected, found }, byId, isNone: () => loc === NONE,
    /** The test keeps the count itself. */
    save: () => {},
    atLoc: (/** @type {any} */ s) => w.page.run('invAtLoc')(s, loc) };
}
/** The app starts a stocktaking at existing locations only: create the shelves once. @param {Function} must @returns {Promise<void>} */
async function shelfRecords(must) {
  const known = new Set((await must('GET', 'locations')).map((/** @type {any} */ l) => l.name));
  for (const name of SHELVES.filter((n) => !known.has(n))) await must('POST', 'locations', { name });
}
/** Start a stocktaking at a shelf (or for the rolls without one) and tick off some rolls. @param {any} w @returns {Promise<void>} */
export async function invStart(w) {
  if (w.inv) return invTick(w);
  await shelfRecords(w.must);
  w.page ??= { ctx: page(w.must), run: null };
  w.page.run = (/** @type {string} */ name) => vm.runInContext(name, w.page.ctx);
  w.inv = { loc: w.r.pick([...SHELVES, ...SHELVES, NONE]), expected: [], found: [], byId: new Map() };
  await redraw(w);
  const at = w.page.run('invAtLoc'), counts = w.page.run('invCountable');
  w.inv.expected = [...w.inv.byId.values()].filter((s) => counts(s) && at(s, w.inv.loc)).map((s) => s.id);
  const want = w.spools.filter((m) => countable(m, w.inv.loc)).map((m) => m.id);
  w.check(want.length === w.inv.expected.length && want.every((id) => w.inv.expected.includes(id)),
    `stocktaking ${w.inv.loc} expects ${w.inv.expected}, the books ${want}`);
  return invTick(w);
}
/** Tick off some of the rolls. @param {any} w */
function invTick(w) {
  for (const id of w.inv.expected) if (!w.inv.found.includes(id) && w.r.chance(0.4)) w.inv.found.push(id);
}
/** The reconciliation page: what is missing is fixed now, other steps may follow before the button. @param {any} w @returns {Promise<void>} */
export async function invReconcile(w) {
  if (!w.inv) return;
  await redraw(w);
  const exp = w.page.run('invExpectedNow')(pageCtx(w));
  w.inv.shown = { exp, missing: exp.filter((s) => !w.inv.found.includes(s.id)) };
}
/** Leave the stocktaking without finishing: nothing more happens to the rolls. @param {any} w */
export function invAbort(w) { w.inv = null; }
/** The choices of the person for the missing rolls (and the places for the found ones without a shelf). @param {any} w @returns {any} */
function choose(w) {
  const { loc, found, shown } = w.inv, elsewhere = SHELVES.filter((s) => s !== loc);
  const miss = shown.missing.map((s) => ({ dataset: { miss: String(s.id) }, value: w.r.pick(['keep', 'empty', 'empty', `loc:${w.r.pick(elsewhere)}`]) }));
  const place = loc !== NONE ? [] : shown.exp.filter((s) => found.includes(s.id)).map((s) => ({ dataset: { place: String(s.id) },
    value: w.r.pick(['', ...SHELVES]) }));
  return { '[data-miss]': miss, '[data-place]': place };
}
/** The books after the button: only rolls that are still where the count was are written off or moved. @param {any} w @param {any} picks @returns {number} */
function bookChoices(w, picks) {
  const { loc } = w.inv, byId = new Map(w.spools.map((m) => [m.id, m]));
  for (const sel of picks['[data-place]']) { const m = byId.get(Number(sel.dataset.place)); if (sel.value && countable(m, loc)) m.loc = sel.value; }
  let gone = 0;
  for (const sel of picks['[data-miss]']) {
    const m = byId.get(Number(sel.dataset.miss));
    if (!countable(m, loc)) { gone += 1; continue; }
    if (sel.value.startsWith('loc:')) m.loc = sel.value.slice(4);
    if (sel.value !== 'empty') continue;
    Object.assign(m, { before: { status: m.status, rest: m.status === 'new' ? null : m.rest }, status: 'empty', missingAt: true, invNote: true, done: false });
  }
  return gone;
}
/** Finish the stocktaking with the button of the page. @param {any} w @returns {Promise<void>} */
export async function invFinish(w) {
  if (!w.inv) return;
  if (!w.inv.shown) await invReconcile(w);
  const { loc, shown } = w.inv, picks = choose(w);
  Object.assign(w.page.ctx, { picks, failed: null });
  const before = await w.must('GET', 'stocktaking');
  const gone = bookChoices(w, picks);
  await w.page.run('invFinish')(pageCtx(w), shown.exp, [], shown.missing);
  w.check(!w.page.ctx.failed, `the stocktaking finishes: ${w.page.ctx.failed?.message}`);
  const place = loc === NONE ? 'ohne Lagerort' : loc, saved = (await w.must('GET', 'stocktaking')).find((r) => r.location === place);
  w.check(saved?.n === (before.find((r) => r.location === place)?.n || 0) + 1, `stocktaking of ${place} saved once`);
  const row = w.lastInventory();
  const expected = shown.exp.length - gone, missing = shown.missing.length - gone;
  w.check(row.expected === expected && row.missing === missing && row.found === expected - missing,
    `counts of the stocktaking: ${row.expected}/${row.found}/${row.missing}, expected ${expected}/${expected - missing}/${missing}`);
  w.inv = null;
}
/** Move a roll to a shelf or away from it; a roll in the AMS comes out. @param {any} w @param {any} m */
export async function move(w, m) {
  const to = w.r.pick([...SHELVES, null]);
  if (m.slot === null && m.loc === to) return;
  await w.must('PUT', `spools/${m.id}`, { location: to });
  Object.assign(m, { loc: to, slot: null });
}
/** The missing stock names every booked-out roll that is not marked as done. @param {any} w @returns {Promise<any[]>} */
async function missingList(w) {
  const list = await w.must('GET', 'stocktaking/missing');
  const want = w.spools.filter((m) => !m.deleted && m.status === 'empty' && !m.done);
  w.check(list.length === want.length && want.every((m) => list.some((s) => s.id === m.id)),
    `missing stock ${list.map((s) => s.id)}, expected ${want.map((m) => m.id)}`);
  for (const s of list) {
    const m = w.spools.find((x) => x.id === s.id), kind = m?.missingAt || m?.invNote ? 'stocktaking' : 'recent';
    w.check(s.kind === kind, `missing stock ${s.id}: kind ${s.kind}, expected ${kind}`);
  }
  return want;
}
/** A missing roll turns up again, or is given up for good. @param {any} w @returns {Promise<void>} */
export async function foundAgain(w) {
  const m = w.r.pick(await missingList(w));
  if (!m) return;
  if (w.r.chance(0.25)) {
    await w.must('POST', 'stocktaking/dismiss', { id: m.id });
    Object.assign(m, { done: true, missingAt: false });
    return;
  }
  const to = w.r.pick([...SHELVES, undefined]);
  await w.must('POST', 'stocktaking/restore', { id: m.id, ...(to ? { location: to } : {}) });
  const { status, rest } = m.before;
  Object.assign(m, { status, rest: status === 'new' ? null : rest, loc: to ?? m.loc, slot: null, missingAt: false, invNote: false, done: false });
}

/** Four opened rolls on a shelf of their own. @param {Function} must @returns {Promise<number[]>} */
async function fourSpools(must) {
  const ids = [];
  for (const color of ['Weiß', 'Gold', 'Türkis', 'Pink']) {
    ids.push((await must('POST', 'spools', { manufacturer: 'Inv', material: 'PLA', color, weight_g: 1000, price: 20, status: 'opened', remaining_g: 500,
      location: 'Regal Z' })).id);
  }
  return ids;
}

/**
 * Fixed case: between the reconciliation and the button a print empties one missing roll, another goes into the AMS, one is deleted and one
 * gets a print booked. Only the last one is written off, with what it holds now, and nothing else is touched.
 * @param {(method: string, route: string, body?: any) => Promise<any>} must request that must succeed
 * @param {(held: unknown, text: string) => void} ok
 * @returns {Promise<void>}
 */
export async function changedSinceReconciliation(must, ok) {
  const ids = await fourSpools(must);
  const [used, loaded, deleted, printed] = ids;
  const ctx = page(must), run = (/** @type {string} */ name) => vm.runInContext(name, ctx);
  const byId = new Map((await must('GET', 'spools')).map((s) => [s.id, s]));
  const inv = { loc: 'Regal Z', expected: ids, found: [] }, missing = ids.map((id) => byId.get(id));
  const unit = await must('POST', 'ams_units', { name: 'AMS Inventur', slots: 4 });
  await must('POST', 'locations', { name: inv.loc }); // the app starts a stocktaking at existing locations only
  await must('PUT', `spools/${used}`, { status: 'empty' });
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: loaded });
  await must('DELETE', `spools/${deleted}`);
  await must('POST', 'prints', { name: 'während der Inventur', duration_s: 60, items: [{ spool_id: printed, grams: 80 }] });
  Object.assign(ctx, { picks: { '[data-miss]': ids.map((id) => ({ dataset: { miss: String(id) }, value: 'empty' })) }, failed: null });
  await run('invFinish')({ inv, byId, isNone: () => false,
    /** Nothing to save. */
    save: () => {}, atLoc: (/** @type {any} */ s) => run('invAtLoc')(s, inv.loc) }, missing, [], missing);
  ok(!ctx.failed, `stocktaking with a roll deleted meanwhile finishes (${ctx.failed?.message || 'no error'})`);
  const now = new Map((await must('GET', 'spools')).map((s) => [s.id, s]));
  ok(!/Inventur/.test(now.get(used).notes || ''), 'a roll used up meanwhile is not written off again');
  ok(now.get(loaded).status === 'opened' && now.get(loaded).ams_slot === 1, 'a roll loaded into the AMS meanwhile stays there');
  await must('POST', 'stocktaking/restore', { id: printed });
  const back = await must('GET', `spools/${printed}`);
  ok(back.remaining_g === 420, `the roll printed from meanwhile comes back with what is left (${back.remaining_g} g, expected 420)`);
  await removeUnit(must, unit.id);
}
/** Empty and delete the AMS of the fixed case. @param {Function} must @param {number} id */
async function removeUnit(must, id) {
  await must('POST', 'ams/unload', { unit_id: id, slot: 1 });
  await must('DELETE', `ams_units/${id}`);
}
