// Another spool into a slot the running print has printed from, while the printer prints from another one: "from the start" moves that
// slot's part to the new spool, "swapped" (and no answer) splits it. Bambu stand-in, real server, remainders to the gram.
import { ok } from './helpers.mjs';
import { slotWorld, must, rows, load, create, rest, start, go, finish, noted, history, clear, close, BLACK } from './spool-slot-world.mjs';

const w = await slotWorld();
const FILE = [{ g: 100 }, { g: 50, color: BLACK }];
let no = 0;
/** Which spool the app says the running print has printed with from slot 1. */
const fedSpool = async (unit) => (await must(w, 'GET', 'ams')).find((u) => u.id === unit).slot_list[0].fed_spool;

/**
 * Two-colour print: slot 1 to 40 %, then slot 2. Slot 1 gets another spool at 50 %.
 * @param {string|undefined} printed answer of the user
 * @param {boolean} again slot 1 feeds again from 70 % on
 * @returns {Promise<{ ids: number[], rest: Array<number|null>, lines: string[] }>}
 */
async function run(printed, again) {
  const ids = await load(w, [[{ rest: 800 }, { rest: 900, color: BLACK }]]);
  await start(w, { name: `part-${no += 1}`, file: FILE, tray: 0 });
  const unit = rows(w, 'SELECT ams_unit_id AS u FROM spools WHERE id = ?', ids[0])[0].u;
  ok(await fedSpool(unit) === null, 'no question while the printer prints from the slot');
  await go(w, 40, { tray: 1 });
  ok(await fedSpool(unit) === ids[0], 'the app asks: the slot has printed and another one prints now');
  await go(w, 50);
  const fresh = await create(w, { rest: 1000 });
  await must(w, 'POST', 'ams/load', { unit_id: unit, slot: 1, spool_id: fresh, old_action: 'stock', printed });
  if (again) { await go(w, 70, { tray: 0 }); await noted(w, fresh); }
  await finish(w);
  const out = { ids: [...ids, fresh], rest: rest(w, [...ids, fresh]), lines: history(w) };
  Object.assign(w.printer, { state: 'IDLE', tray: 255 });
  await clear(w, out.ids);
  return out;
}
/** Compare the remainders. @param {string} title @param {Array<number|null>} got @param {number[]} want old spool 1, spool 2, new spool */
const left = (title, got, want) => ok(JSON.stringify(got) === JSON.stringify(want), `${title}: Rest ${JSON.stringify(got)}, erwartet ${JSON.stringify(want)}`);

try {
  const from = await run('from_start', false);
  left('from the start: the new spool gets slot 1, the old one nothing', from.rest, [800, 850, 900]);
  ok(from.lines.some((h) => h.startsWith('Rolle korrigiert') && h.includes('von Anfang an')), `history says so (${from.lines.join(' | ')})`);
  const swapped = await run('swapped', false);
  left('swapped, slot not used again: the old spool printed it all', swapped.rest, [700, 850, 1000]);
  const silent = await run(undefined, false);
  left('no answer: as before', silent.rest, [700, 850, 1000]);
  const again = await run('from_start', true);
  left('from the start, slot prints again', again.rest, [800, 850, 900]);
  const split = await run('swapped', true);
  ok(split.rest[0] < 800 && split.rest[2] < 1000 && Math.abs(split.rest[0] + split.rest[2] - 1700) < 0.2, `swapped, slot prints again: split (${split.rest})`);
  console.log(`split: ${split.rest}`);
} finally {
  await close(w);
}
