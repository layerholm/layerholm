// Random work on the stock through the real routes of the app: add rolls and samples, open, weigh by hand and with the scale (chip and
// no chip), AMS slots, print, change and delete prints and bring them back, empty and revive, delete and restore a picked, restart the app, count a shelf,
// write off and find again (tests/random-stock-inventory.mjs).
// The test keeps its own books and compares them with the app after every step. Repeat one run: LH_SEED=<seed> LH_RUNS=1.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { consumptionCounts } from '../layerholm/lib/inventory/spool-booking.js';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { rng, firstSeed, runs } from './unit/random.helpers.mjs';
import { SHELVES, invStart, invReconcile, invFinish, invAbort, move, foundAgain, changedSinceReconciliation } from './random-stock-inventory.mjs';

const NOMINAL = [1000, 1000, 500, 250, 50];
const SORTS = [['Sunlu', 'PLA', 'Rot'], ['Unger', 'PETG', 'Blau'], ['Anker', 'PLA', 'Grau']];
const MIN_STOCK = 2;
const TARE = 200;
const OVERFILL = 1.1;
const UNDER_EMPTY = 30;
const PRINT_LINES = 3;
/** Grams to 0.01 g. */
const round2 = (/** @type {number} */ n) => Math.round(n * 100) / 100;

const app = await startServer({ keepData: true });
let server = app;
let call = client(app.H);
const password = crypto.randomBytes(9).toString('hex');
/** Request that must succeed. @param {string} method @param {string} route @param {any} [body] @returns {Promise<any>} */
async function must(method, route, body) {
  const answer = await call(method, route, body);
  if (answer.status >= 400) throw new Error(`${method} ${route} ${JSON.stringify(body)}: ${answer.status} ${JSON.stringify(answer.body)}`);
  return answer.body;
}

// ---------- the books of the test ----------
/** What the roll holds: a new roll holds its full weight, an empty one nothing. @param {any} m @returns {number} */
const holds = (m) => (m.status === 'empty' ? 0 : m.rest ?? (m.status === 'new' ? m.nominal : null));
/** Weight of the spool itself: samples come without one. @param {any} m @returns {number} */
const tareOf = (m) => (m.nominal <= 50 ? 0 : TARE);
/** Rolls on the shelf or in the machines. @param {any} w @returns {any[]} */
const live = (w) => w.spools.filter((m) => !m.deleted && m.status !== 'empty');
/** Spools that are not deleted. @param {any} w @returns {any[]} */
const present = (w) => w.spools.filter((m) => !m.deleted);

/** Add a roll. @param {any} w @returns {Promise<void>} */
async function add(w) {
  const [manufacturer, material, color] = w.r.pick(SORTS), nominal = w.r.pick(NOMINAL), status = w.r.pick(['new', 'new', 'opened']);
  const rest = status === 'new' ? null : w.r.int(0, nominal), loc = w.r.pick([...SHELVES, ...SHELVES, null]);
  const made = await must('POST', 'spools', { manufacturer, material, color, weight_g: nominal, price: 20, status, ...(rest === null ? {} : { remaining_g: rest }),
    ...(nominal > 50 ? { tare_g: TARE } : {}), ...(loc ? { location: loc } : {}) });
  const uid = `04${crypto.createHash('md5').update(`${w.seed}-${made.id}`).digest('hex').slice(0, 12).toUpperCase()}`;
  await must('POST', 'nfc/tags', { uid, kind: 'spool', ref: String(made.id) });
  w.spools.push({ id: made.id, uid, nominal, status, rest, sort: [manufacturer, material, color].join('|'), deleted: null, slot: null, loc });
}
/** Open a new roll. @param {any} w @param {any} m */
async function open(w, m) {
  await must('PUT', `spools/${m.id}`, { status: 'opened' });
  if (m.status === 'new') m.rest = m.rest ?? m.nominal; // a full new roll keeps its full weight
  m.status = 'opened';
  m.rest = m.rest ?? null;
}
/** Weigh by hand. @param {any} w @param {any} m */
async function weighByHand(w, m) {
  const grams = w.r.int(0, m.nominal);
  await must('PUT', `spools/${m.id}`, { remaining_g: grams, status: 'opened' });
  Object.assign(m, { rest: grams, status: 'opened' });
}
/** The scale reports a measurement, by chip or with the roll chosen on the scale; booked at once or by the button. @param {any} w @param {any} m */
async function weighOnScale(w, m) {
  const tare = tareOf(m);
  const gross = w.r.pick([tare + w.r.int(0, m.nominal), tare + w.r.int(0, m.nominal), Math.max(0, tare - w.r.int(0, 60)), tare + Math.ceil(m.nominal * 1.2)]);
  const byChip = w.r.chance(0.5);
  const answer = await fetch(`${server.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': w.key },
    body: JSON.stringify(byChip ? { grams: gross, uid: m.uid } : { grams: gross, spool_id: m.id }) });
  const seen = await answer.json();
  if (answer.status >= 400) throw new Error(`scale: ${answer.status} ${JSON.stringify(seen)}`);
  const plausible = gross >= tare - UNDER_EMPTY && gross - tare <= m.nominal * OVERFILL;
  const net = Math.max(0, Math.round(gross - tare));
  w.check(seen.spool_id === m.id && seen.net === net, `scale names roll and remainder (${JSON.stringify(seen)}, expected ${net})`);
  w.check(seen.booked === (w.auto && plausible), `scale books only by switch and only plausible values (${gross} g, booked ${seen.booked})`);
  if (!w.auto && w.r.chance(0.6)) {
    const booked = await call('POST', `scale/${seen.id}/book`, {});
    w.check((booked.status < 400) === plausible, `"book" in the scale log: plausible ${plausible}, status ${booked.status}`);
  } else if (!seen.booked) return;
  if (!plausible) return;
  m.rest = net;
  if (m.status === 'new' && (await must('GET', `spools/${m.id}`)).status === 'opened') m.status = 'opened';
  w.check(m.status !== 'new' || !clearlyUsed(net, m.nominal), `a clearly used new roll counts as opened (${net} of ${m.nominal})`);
}
/** The rule of the help: more than 5 % and more than 20 g missing; samples up to 50 g: more than 5 g. @param {number} net @param {number} nominal */
const clearlyUsed = (net, nominal) => (nominal <= 50 ? nominal - net > 5 : nominal - net > 20 && nominal - net > nominal / 20);
/** Put the roll into a slot of the AMS; whoever sits there goes out. @param {any} w @param {any} m */
async function load(w, m) {
  const slot = w.r.int(1, 4);
  await must('POST', 'ams/load', { unit_id: w.unit, slot, spool_id: m.id });
  w.spools.filter((x) => x.slot === slot).forEach((x) => { x.slot = null; });
  m.slot = slot;
}
/** Take the roll out of its slot, sometimes as used up. @param {any} w @param {any} m */
async function unload(w, m) {
  if (m.slot === null) return;
  const empty = w.r.chance(0.3);
  await must('POST', 'ams/unload', { unit_id: w.unit, slot: m.slot, ...(empty ? { action: 'empty' } : {}) });
  m.slot = null;
  if (empty) Object.assign(m, { status: 'empty', before: { status: m.status, rest: m.rest }, missingAt: false, done: false });
}
/** Book a print from up to three rolls. @param {any} w */
async function print(w) {
  const spoolsUsed = [...live(w)].sort(() => w.r.next() - 0.5).slice(0, w.r.int(1, PRINT_LINES));
  if (!spoolsUsed.length) return;
  const items = spoolsUsed.map((m) => ({ spool_id: m.id, grams: w.r.chance(0.2) ? (holds(m) ?? m.nominal) + w.r.int(0, 50) + 1 : w.r.int(1, 3000) / 10 }));
  const saved = await must('POST', 'prints', { name: `Druck ${w.prints.length}`, duration_s: 3600, items });
  const lines = items.map((it, i) => {
    const m = spoolsUsed[i], held = holds(m), before = { status: m.status, rest: m.rest };
    Object.assign(m, { status: 'opened', rest: held === null ? null : round2(Math.max(0, held - it.grams)) });
    return { m, grams: it.grams, taken: held === null ? null : round2(Math.min(it.grams, held)), before };
  });
  w.prints.push({ id: saved.id, lines, deleted: null });
}
/** Undo of one line: the roll gets back what was taken, never above its full weight; a roll the print opened is new again. @param {any} line */
function giveBack(line) {
  const m = line.m;
  line.atDelete = { status: m.status, rest: m.rest };
  line.spoolGone = !!m.deleted;
  line.unsure = false;
  if (m.deleted || !line.taken || m.rest === null) return;
  const sum = round2(holds(m) + line.taken), back = Math.min(m.nominal, sum);
  // exactly full again, but opened before this print: the app cannot tell this from a roll the print opened (both opened that day)
  line.unsure = sum === m.nominal && line.before.status !== 'new';
  if (sum === m.nominal && line.before.status === 'new' && m.status !== 'empty') Object.assign(m, { status: 'new', rest: null });
  else Object.assign(m, { rest: back, status: 'opened' });
}
/** Delete a print and give the filament back to the rolls. @param {any} w @param {any} p */
async function deletePrint(w, p) {
  const gone = await must('DELETE', `prints/${p.id}?restore=1`);
  p.deleted = gone.trash_id;
  p.lines.forEach(giveBack);
  for (const line of p.lines.filter((l) => l.unsure)) {
    const shown = await must('GET', `spools/${line.m.id}`);
    if (shown.status === 'new') Object.assign(line.m, { status: 'new', rest: null });
  }
}
/** Bring a deleted print back from the trash: the roll is as before the deletion, or the filament is taken off again. @param {any} w @param {any} p */
async function restorePrint(w, p) {
  const answer = await call('POST', `trash/${p.deleted}/restore`);
  if (answer.status >= 400) return;
  p.deleted = null;
  for (const line of p.lines) {
    const m = line.m, held = holds(m);
    if (m.deleted || line.taken === null || held === null) continue;
    const then = holds({ ...m, ...line.atDelete });
    if (then !== null && Math.abs(held - line.taken - then) < 1) Object.assign(m, line.atDelete, m.status === 'empty' ? { status: 'empty' } : {});
    else Object.assign(m, { rest: round2(Math.max(0, held - line.taken)), status: m.status === 'empty' ? 'empty' : 'opened' });
    if (m.status === 'empty') m.slot = null;
  }
}
/** Change the grams of one line of a print: the spool gets the old amount back and is charged the new one. @param {any} w @param {any} p */
async function rebook(w, p) {
  const line = w.r.pick(p.lines.filter((l) => !l.m.deleted));
  if (!line) return;
  const m = line.m, grams = w.r.int(1, 2000) / 10;
  const saved = (await must('GET', 'prints')).find((x) => x.id === p.id).items.find((x) => x.spool_id === m.id);
  if (Math.abs(saved.grams - grams) < 0.01) return;
  await must('PUT', `prints/${p.id}`, { items: [{ id: saved.id, spool_id: m.id, grams }] });
  giveBack(line);
  if (line.unsure) Object.assign(m, { status: 'opened' });
  const held = holds(m), before = { status: m.status, rest: m.rest };
  Object.assign(m, { status: m.status === 'empty' ? 'empty' : 'opened', rest: held === null ? null : round2(Math.max(0, held - grams)) });
  Object.assign(line, { grams, taken: held === null ? null : round2(Math.min(grams, held)), before });
}
/** Mark a roll as used up. @param {any} w @param {any} m */
async function empty(w, m) {
  await must('PUT', `spools/${m.id}`, { status: 'empty', _empty_ask: true });
  Object.assign(m, { before: { status: m.status, rest: m.rest }, status: 'empty', slot: null, missingAt: false, done: false });
}
/** The empty roll is back. @param {any} w @param {any} m */
async function revive(w, m) {
  if (m.status !== 'empty') return;
  await must('PUT', `spools/${m.id}`, { status: 'opened' });
  const shown = await must('GET', `spools/${m.id}`);
  w.check(shown.remaining_g === null || shown.remaining_g <= m.nominal, `a revived roll holds at most its weight (${shown.remaining_g})`);
  Object.assign(m, { status: 'opened', rest: shown.remaining_g });
}
/** Delete a roll. @param {any} w @param {any} m */
async function remove(w, m) {
  const gone = await must('DELETE', `spools/${m.id}`);
  Object.assign(m, { deleted: gone.trash_id, was: m.slot, slot: null });
}
/** Restore a deleted roll. @param {any} w */
async function unremove(w) {
  const m = w.r.pick(w.spools.filter((x) => x.deleted));
  if (!m) return;
  await must('POST', `trash/${m.deleted}/restore`);
  m.deleted = null;
  const shown = await must('GET', `spools/${m.id}`);
  if (shown.ams_slot) m.slot = shown.ams_slot;
  else if (m.was !== null) m.loc = shown.location; // its slot was taken meanwhile: it comes back without a place
}
/** The app restarts. @param {any} w */
async function restart() {
  server = await server.restartServer();
  call = client(server.H);
  await must('POST', 'auth/login', { name: 'chef', password });
}

// ---------- the rules ----------
/** Compare the app with the books of the test. @param {any} w @returns {Promise<void>} */
async function compare(w) {
  const shown = new Map((await must('GET', 'spools')).map((s) => [s.id, s]));
  const slots = new Set();
  for (const m of w.spools) {
    const s = shown.get(m.id);
    if (m.deleted) { w.check(!s, `deleted roll ${m.id} is gone`); continue; }
    if (!w.check(!!s, `roll ${m.id} exists`)) continue;
    w.check(s.status === m.status, `roll ${m.id}: status ${s.status}, expected ${m.status}`);
    const got = s.status === 'empty' ? 0 : s.remaining_g ?? (s.status === 'new' ? m.nominal : null);
    const want = holds(m);
    w.check(got === want || (got !== null && want !== null && Math.abs(got - want) < 0.02), `roll ${m.id}: remainder ${got}, expected ${want}`);
    w.check(s.remaining_g === null || (s.remaining_g >= 0 && s.remaining_g <= m.nominal * OVERFILL), `roll ${m.id}: remainder in range (${s.remaining_g})`);
    w.check((s.ams_slot || null) === m.slot, `roll ${m.id}: slot ${s.ams_slot}, expected ${m.slot}`);
    if (m.slot === null) w.check((s.location || null) === m.loc, `roll ${m.id}: location ${s.location}, expected ${m.loc}`);
    if (s.ams_slot) { w.check(!slots.has(s.ams_slot), `only one roll in slot ${s.ams_slot}`); slots.add(s.ams_slot); }
  }
  const prints = await must('GET', 'prints');
  const want = w.prints.filter((p) => !p.deleted);
  w.check(prints.length === want.length && want.every((p) => prints.some((x) => x.id === p.id)), `each print booked once (${prints.length}, expected ${want.length})`);
  compareLog(w);
  await compareOrders(w);
}
/**
 * The usage log explains every print: what a saved print took from a spool stands there, a deleted one adds up to nothing.
 * @param {any} w
 * @returns {void}
 */
function compareLog(w) {
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'), { readOnly: true });
  const select = 'SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE print_id = ? AND spool_id = ?';
  const all = db.prepare(select), counted = db.prepare(`${select} AND ${consumptionCounts()}`);
  const lines = w.prints.flatMap((p) => p.lines.map((line) => ({ p, line })));
  // the log keeps what the print used, also when the spool held less; a deleted print counts no more, also without anything
  // to give back. A spool that was in the trash at that moment keeps the line
  for (const { p, line } of lines.filter((x) => !x.line.m.deleted && !(x.p.deleted && x.line.spoolGone))) {
    const got = (p.deleted ? counted : all).get(p.id, line.m.id).g, want = p.deleted ? 0 : -line.grams;
    w.check(Math.abs(got - want) < 0.02, `usage log of print ${p.id}, roll ${line.m.id}: ${got}, expected ${want}`);
  }
  db.close();
}
/** The minimum stock per variety and the proposed purchases follow the stock. @param {any} w @returns {Promise<void>} */
async function compareOrders(w) {
  const items = (await must('GET', 'order/suggest')).items;
  for (const [manufacturer, material, color] of SORTS) {
    const have = live(w).filter((m) => m.sort === [manufacturer, material, color].join('|')).length;
    const item = items.find((i) => i.manufacturer === manufacturer && i.color === color);
    const minimum = (item?.reasons || []).find((t) => t.startsWith('Mindestbestand'));
    w.check(have < MIN_STOCK ? minimum === `Mindestbestand ${MIN_STOCK}, da sind ${have}` : !minimum,
      `minimum stock ${manufacturer} ${color}: ${have} rolls, suggestion says ${minimum}`);
  }
}

const STEPS = [add, add, open, weighByHand, weighOnScale, weighOnScale, load, load, unload, print, print, print, rebook, rebook, deletePrint, restorePrint, empty,
  revive, remove, unremove, restart, move, move, invStart, invStart, invReconcile, invFinish, invFinish, invAbort, foundAgain, foundAgain];
/** Steps that are not about one roll. */
const WHOLE = [add, print, unremove, restart, invStart, invReconcile, invFinish, invAbort, foundAgain];
/** One step of the sequence. @param {any} w @returns {Promise<void>} */
async function step(w) {
  const what = w.r.pick(STEPS);
  if (what === restart && !w.r.chance(0.3)) return;
  const picked = w.r.pick(present(w).filter((m) => m.status !== 'empty' || what === revive));
  w.trace.push(`${what.name}${picked ? `(${picked.id})` : ''}`);
  if (WHOLE.includes(what)) await what(w);
  else if (what === deletePrint) { const p = w.r.pick(w.prints.filter((x) => !x.deleted)); if (p) await deletePrint(w, p); }
  else if (what === rebook) { const p = w.r.pick(w.prints.filter((x) => !x.deleted)); if (p) await rebook(w, p); }
  else if (what === restorePrint) { const p = w.r.pick(w.prints.filter((x) => x.deleted)); if (p) await restorePrint(w, p); }
  else if (picked && (what !== open || picked.status === 'new')) await what(w, picked);
}

/** The stocktaking saved last. @returns {any} */
function lastInventory() {
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'), { readOnly: true });
  const row = db.prepare('SELECT expected, found, missing FROM inventories ORDER BY id DESC LIMIT 1').get();
  db.close();
  return row;
}

/** Remember a broken rule. @param {string[]} failures @param {boolean} held @param {string} text @returns {boolean} */
function note(failures, held, text) {
  if (!held) failures.push(text);
  return held;
}

/** Empty the stock and set the scale for the next sequence. @param {any} r @param {number} seed @returns {Promise<{ unit: number, auto: boolean }>} */
async function fresh(r, seed) {
  for (const stored of await must('GET', 'spools')) await must('DELETE', `spools/${stored.id}`);
  for (const p of await must('GET', 'prints')) await must('DELETE', `prints/${p.id}`);
  const unit = await must('POST', 'ams_units', { name: `AMS ${seed}`, slots: 4 });
  const auto = r.chance(0.5);
  await must('PUT', 'scale/config', { auto });
  return { unit: unit.id, auto };
}

/** The steps of one sequence, until a rule breaks. @param {any} w @param {string[]} failures @returns {Promise<void>} */
async function work(w, failures) {
  const steps = w.r.int(15, 35);
  for (let i = 0; i < steps && !failures.length; i += 1) {
    await step(w);
    await compare(w);
  }
}

/** One sequence on a fresh stock. @param {number} seed @param {any} shared @returns {Promise<boolean>} true = all rules held */
async function sequence(seed, shared) {
  const r = rng(seed), failures = [];
  const { unit, auto } = await fresh(r, seed);
  const w = { seed, r, spools: [], prints: [], trace: [], unit, auto, key: shared.key, inv: null, page: null, must, lastInventory,
    check: note.bind(null, failures) };
  try { await work(w, failures); } catch (e) { failures.push(String(e.stack || e)); }
  await call('DELETE', `ams_units/${unit}`);
  if (failures.length) ok(false, `seed ${seed} (scale_auto ${auto}) after ${w.trace.join(' ')}: ${failures[0]}`);
  return !failures.length;
}

/** A print on a roll of unknown weight took nothing off it: deleting it after a weighing adds nothing. @returns {Promise<void>} */
async function nothingBackForUnknownWeight() {
  const made = await must('POST', 'spools', { manufacturer: 'Sunlu', material: 'ASA', color: 'Grau', weight_g: 1000, price: 20, status: 'opened' });
  const print = await must('POST', 'prints', { name: 'vor dem Wiegen', duration_s: 60, items: [{ spool_id: made.id, grams: 80 }] });
  await must('PUT', `spools/${made.id}`, { remaining_g: 500 });
  await must('DELETE', `prints/${print.id}?restore=1`);
  const got = (await must('GET', `spools/${made.id}`)).remaining_g;
  ok(got === 500, `weighed after a print at unknown weight: deleting it adds nothing (${got})`);
}

/** Nothing was taken from an emptied roll of unknown weight: deleting that print leaves it empty. @returns {Promise<void>} */
async function emptiedStaysEmpty() {
  const made = await must('POST', 'spools', { manufacturer: 'Sunlu', material: 'TPU', color: 'Schwarz', weight_g: 1000, price: 20, status: 'opened' });
  const print = await must('POST', 'prints', { name: 'vor dem Leeren', duration_s: 60, items: [{ spool_id: made.id, grams: 80 }] });
  await must('PUT', `spools/${made.id}`, { status: 'empty' });
  await must('DELETE', `prints/${print.id}?restore=1`);
  const got = (await must('GET', `spools/${made.id}`)).status;
  ok(got === 'empty', `nothing to give back: the emptied roll stays empty (${got})`);
}

/** A deleted print is no consumption any more, also when the roll's weight is unknown or it was empty. @returns {Promise<void>} */
async function deletedPrintNotCounted() {
  for (const [what, more] of [['unknown weight', { status: 'opened' }], ['nothing left', { status: 'opened', remaining_g: 0 }]]) {
    const made = await must('POST', 'spools', { manufacturer: 'Sunlu', material: 'ABS', color: what, weight_g: 1000, price: 20, ...more });
    const print = await must('POST', 'prints', { name: what, duration_s: 60, items: [{ spool_id: made.id, grams: 80 }] });
    await must('DELETE', `prints/${print.id}?restore=1`);
    const db = new DatabaseSync(path.join(server.data, 'layerholm.db'), { readOnly: true });
    const left = db.prepare(`SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE spool_id = ? AND ${consumptionCounts()}`).get(made.id).g;
    db.close();
    ok(left === 0, `${what}: the deleted print is no consumption any more (${left} g)`);
  }
}

/** A roll weighed since the print was not opened by it: deleting the print must not make it new again. @returns {Promise<void>} */
async function weighedSpoolStaysOpened() {
  const made = await must('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Gelb', weight_g: 500, price: 20 });
  const first = await must('POST', 'prints', { name: 'Teil A', duration_s: 60, items: [{ spool_id: made.id, grams: 270 }] });
  await must('PUT', `spools/${made.id}`, { remaining_g: 480 });
  await must('DELETE', `prints/${first.id}?restore=1`);
  const shown = await must('GET', `spools/${made.id}`);
  ok(shown.status === 'opened' && shown.remaining_g === 500, `weighed after the print: stays opened, never above full (${shown.status}, ${shown.remaining_g})`);
}

try {
  await must('POST', 'auth/setup', { name: 'chef', password });
  await setFeatures(call, { scale: true, nfc: true });
  await must('PUT', 'scale/config', { level2: true });
  for (const [manufacturer, material, color] of SORTS) await must('PUT', 'sorts', { manufacturer, material, color, min_stock: MIN_STOCK });
  const shared = { key: (await must('GET', 'scale/config')).key };
  await weighedSpoolStaysOpened();
  await deletedPrintNotCounted();
  await nothingBackForUnknownWeight();
  await emptiedStaysEmpty();
  await changedSinceReconciliation(must, ok);
  const start = firstSeed(1), count = runs(12);
  let failed = 0;
  for (let seed = start; seed < start + count && failed < 3; seed += 1) failed += (await sequence(seed, shared)) ? 0 : 1;
  ok(!failed, `random stock work, seeds ${start}..${start + count - 1}: app and books agree`);
} catch (e) {
  ok(false, String(e.stack || e));
} finally {
  await server.stop();
}
