// Deleting and bringing back, in every order and with "Rückgängig" in between, ends with the same stock, the same consumption in the same
// month and the same costs (audit run 19, p19c). Random sequences from a fixed start value (printed when red), checked after every step
// against a simple recomputation. TRASH_SEED=<n> runs one sequence.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { APP_URL } from './helpers.mjs';

const SEQUENCES = 30, STEPS = 14;
const { consumptionCounts } = await import(`${APP_URL}/lib/inventory/spool-booking.js`);
const server = await startServer({ keepData: true });
/** Requests that must succeed; `call` answers with status and body. */
const must = client(server.H, { strictMode: true }), call = must.plain;
await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomUUID() });
await setFeatures(must, { undo: true, empty_spools: true });

/** A small fixed random source. @param {number} seed @returns {(n: number) => number} 0 … n-1 */
function source(seed) {
  let s = seed;
  return (n) => { s = (s * 48271) % 2147483647; return s % n; };
}
/** Read the database. @param {(db: DatabaseSync) => any} fn */
function inDb(fn) {
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'), { readOnly: true });
  try { return fn(db); } finally { db.close(); }
}
/** Two decimals, as the app stores grams. @param {number} n */
const round = (n) =>Math.round(n * 100) / 100;
const DATES = ['2026-09-10', '2026-10-05', '2026-11-20', '2026-12-01'];

/** Spools with prints; some corrected upward (the credit is capped then), some used up. @param {(n: number) => number} r */
async function setUp(r) {
  const spools = [], prints = [];
  for (let i = 0; i < 3; i++) {
    const fresh = r(3) === 0;
    const s = await must('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: `C${i}`, weight_g: 1000,
      ...(fresh ? { status: 'new' } : { status: 'opened', remaining_g: 500 + r(500) }) });
    spools.push({ id: s.id, plain: true });
  }
  for (let i = 0; i < 5; i++) {
    const on = [spools[r(3)]];
    if (r(4) === 0) on.push(spools[(spools.indexOf(on[0]) + 1) % 3]);
    const items = on.map((s) => ({ spool_id: s.id, grams: 10 + r(90) }));
    const p = await must('POST', 'prints', { name: `Teil ${i}`, date: DATES[r(DATES.length)], items });
    prints.push({ id: p.id, items });
  }
  for (const s of spools) await handChange(r, s);
  return { spools, prints };
}
/** At the start: weighed with more on it, or booked out. @param {(n: number) => number} r @param {{ id: number, plain: boolean }} s */
async function handChange(r, s) {
  const now = await must('GET', `spools/${s.id}`), what = r(5);
  if (now.status !== 'opened') return;
  if (what === 0) await must('PUT', `spools/${s.id}`, { remaining_g: Math.min(1000, now.remaining_g + 1 + r(60)) });
  else if (what === 1) await must('PUT', `spools/${s.id}`, { status: 'empty' });
  else return;
  s.plain = false;
}

/** What a sequence has to keep: per spool state and consumption per month, per print its costs. @param {Awaited<ReturnType<typeof setUp>>} w */
function picture(w) {
  return inDb((db) => {
    const spools = w.spools.map(({ id }) => {
      const s = db.prepare('SELECT status, remaining_g, opened_at, emptied_at FROM spools WHERE id = ?').get(id);
      return s ? { ...s, remaining_g: s.status === 'new' ? 1000 : s.remaining_g } : null;
    });
    const prints = w.prints.map(({ id }) => db.prepare('SELECT date, grams, cost_material, cost_total FROM prints WHERE id = ?').get(id) || null);
    return { spools, prints, months: months(db, w) };
  });
}
/** Consumption per spool and month, counted as the reports count it. @param {DatabaseSync} db @param {Awaited<ReturnType<typeof setUp>>} w */
const months = (db, w) => w.spools.map(({ id }) => Object.fromEntries(db.prepare(`SELECT substr(date, 1, 7) AS m, ROUND(-SUM(delta_g), 2) AS g FROM usage_log
  WHERE spool_id = ? AND ${consumptionCounts()} GROUP BY m ORDER BY m`).all(id).map((x) => [x.m, x.g])));

/** The simple recomputation: prints that are there, or gone without a credit, count; a credit gives the grams back. */
function expected(start, w, gone) {
  const counted = start.months.map((m) => ({ ...m })), stock = start.spools.map((s) => s.remaining_g);
  w.prints.forEach((p, i) => {
    if (!gone.get(p.id)?.credit) return;
    for (const it of p.items) {
      const at = w.spools.findIndex((s) => s.id === it.spool_id), month = start.prints[i].date.slice(0, 7);
      counted[at][month] = round(counted[at][month] - it.grams);
      if (!counted[at][month]) delete counted[at][month];
      stock[at] = round(stock[at] + it.grams);
    }
  });
  return { counted, stock };
}
/** Compare the state after a step with the recomputation. @returns {string} '' = as expected */
function differs(start, w, gone, spoolsGone) {
  const want = expected(start, w, gone), now = picture(w);
  if (JSON.stringify(now.months) !== JSON.stringify(want.counted)) return `consumption ${JSON.stringify(now.months)} expected ${JSON.stringify(want.counted)}`;
  const wrong = w.spools.findIndex((s, i) => s.plain && !spoolsGone.has(s.id) && Math.abs(now.spools[i].remaining_g - want.stock[i]) > 0.01);
  return wrong < 0 ? '' : `stock of spool ${wrong}: ${now.spools[wrong].remaining_g} expected ${want.stock[wrong]}`;
}

/** Bring one deleted thing back. @param {Map<number, any>} gone @param {Map<number, any>} spoolsGone @param {number} at */
async function bringBack(gone, spoolsGone, at) {
  const [map, id] = [...[...gone.keys()].map((k) => [gone, k]), ...[...spoolsGone.keys()].map((k) => [spoolsGone, k])][at];
  await must('POST', `trash/${map.get(id).trash}/restore`);
  map.delete(id);
  return `back ${map === gone ? 'print' : 'spool'} ${id}`;
}
/** "Verbraucht" and at once "Rückgängig", or "Verbraucht", "Zurückholen" and its "Rückgängig". @param {number} id @param {boolean} takeBack */
async function usedUp(id, takeBack) {
  const s = await must('GET', `spools/${id}`);
  if (s.status === 'empty') {
    const done = await must('PUT', `spools/${id}`, { status: 'opened', remaining_g: 40, _undo: true });
    await must('POST', 'spools/undo', { items: done.undo });
    return `take back and undo ${id}`;
  }
  const first = await must('PUT', `spools/${id}`, { status: 'empty', _undo: true });
  if (takeBack) {
    const second = await must('PUT', `spools/${id}`, { status: 'opened', remaining_g: 40, _undo: true });
    await must('POST', 'spools/undo', { items: second.undo });
  }
  await must('POST', 'spools/undo', { items: first.undo });
  return `used up and undo ${id}`;
}
/** One random step. @returns {Promise<string>} what it was */
async function step(r, w, gone, spoolsGone) {
  const what = r(8), count = gone.size + spoolsGone.size;
  if (what <= 2) {
    const left = w.prints.filter((p) => !gone.has(p.id));
    if (!left.length) return 'nothing';
    const p = left[r(left.length)], credit = what !== 2;
    gone.set(p.id, { credit, trash: (await must('DELETE', `prints/${p.id}${credit ? '?restore=1' : ''}`)).trash_id });
    return `delete print ${p.id}${credit ? ' with credit' : ''}`;
  }
  const live = w.spools.filter((s) => !spoolsGone.has(s.id));
  if (what === 3 && live.length) {
    const s = live[r(live.length)];
    spoolsGone.set(s.id, { trash: (await must('DELETE', `spools/${s.id}`)).trash_id });
    return `delete spool ${s.id}`;
  }
  if (what === 7 && live.length) return usedUp(live[r(live.length)].id, r(2) === 0);
  return count ? bringBack(gone, spoolsGone, r(count)) : 'nothing';
}

/** One sequence; answers '' or what went wrong, with the steps so far. @param {number} seed */
async function sequence(seed) {
  const r = source(seed), w = await setUp(r), start = picture(w), gone = new Map(), spoolsGone = new Map(), log = [];
  /** @param {string} what */
  const failed = (what) => `seed ${seed}: ${what}\n    ${log.join(' | ')}`;
  /** One step: random, after the last one only bringing back. */
  const next = (i) => (i < STEPS ? step(r, w, gone, spoolsGone) : bringBack(gone, spoolsGone, r(gone.size + spoolsGone.size)));
  for (let i = 0; i < STEPS || gone.size + spoolsGone.size; i++) {
    const done = await next(i).then((what) => ({ what, wrong: '' }), (e) => ({ what: 'failed', wrong: String(e.message) }));
    log.push(done.what);
    const wrong = done.wrong || differs(start, w, gone, spoolsGone);
    if (wrong) return failed(wrong);
  }
  const end = picture(w);
  return JSON.stringify(end) === JSON.stringify(start) ? '' : failed(`at the end ${JSON.stringify(end)}\n    at the start ${JSON.stringify(start)}`);
}

const seeds = process.env.TRASH_SEED ? [Number(process.env.TRASH_SEED)] : Array.from({ length: SEQUENCES }, (_, i) => 1000 + i);
const red = [];
for (const seed of seeds) {
  const wrong = await sequence(seed);
  if (wrong) red.push(wrong);
}
ok(!red.length, `${seeds.length} random sequences end as they began${red.length ? `: ${red.length} red\n${red.slice(0, 5).join('\n')}` : ''}`);
await server.stop();
process.exit(process.exitCode || 0);
