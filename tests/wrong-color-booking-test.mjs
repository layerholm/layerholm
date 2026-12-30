// A file needs blue and the AMS holds only red: nothing is booked from the red spool on its own, neither at the print start nor at its end.
// When the printer names the slot it prints from, the slot counts, whatever the colour. Bambu stand-in, real app.
import { ok, waitUntil } from './helpers.mjs';
import { slotWorld, load, rest, clear, job, start, items, close, finish } from './spool-slot-world.mjs';

const BLUE = '#0000FF';
const w = await slotWorld();
/** The file of the print on the card of the stand-in. @param {string} name */
const run = async (name) => {
  const { zipFiles } = await import('../layerholm/lib/util/zip.js');
  const slice = '<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="1800"/>'
    + `<filament id="1" type="PLA" color="${BLUE}" used_g="100"/></plate></config>`;
  w.card.push({ name: `${name}.gcode.3mf`, data: zipFiles([['Metadata/slice_info.config', slice]]) });
  Object.assign(w.printer, { state: 'RUNNING', percent: 0, task: w.printer.task + 1, name, tray: 255, stage: 0 });
};
/** The end of the current job. */
const end = async () => {
  Object.assign(w.printer, { state: 'FINISH', percent: 100 });
  if (!await waitUntil(() => job(w).ended_at, 30000)) throw new Error('end not noted');
  Object.assign(w.printer, { state: 'IDLE', tray: 255 });
};

try {
  const [red] = await load(w, [[{ rest: 800 }]]);
  await run('blue');
  if (!await waitUntil(() => job(w)?.book_reason, 30000)) throw new Error(`no reason: ${JSON.stringify(job(w))}`);
  ok(!job(w).print_id && rest(w, [red])[0] === 800, `start: nothing booked on the red spool (Rest ${rest(w, [red])})`);
  ok(/keine passende Rolle/.test(job(w).book_reason), `the card says that no spool fits (${job(w).book_reason})`);
  await end();
  ok(!job(w).print_id && rest(w, [red])[0] === 800, `end: still nothing booked (Rest ${rest(w, [red])})`);
  await clear(w, [red]);

  const [other] = await load(w, [[{ rest: 700 }]]);
  await start(w, { name: 'named', file: [{ g: 100, color: BLUE }], tray: 0 });
  ok(JSON.stringify(items(w)) === JSON.stringify([[other, 100]]) && rest(w, [other])[0] === 600,
    `the printer names the slot: the red spool pays (${JSON.stringify(items(w))})`);
  await finish(w);
  await clear(w, [other]);

  const [late] = await load(w, [[{ rest: 900 }]]);
  await run('later');
  if (!await waitUntil(() => job(w)?.book_reason, 30000)) throw new Error(`no reason: ${JSON.stringify(job(w))}`);
  ok(!job(w).print_id, 'no slot named yet: not booked');
  w.printer.tray = 0;
  ok(await waitUntil(() => job(w).print_id, 30000) && rest(w, [late])[0] === 800, `the slot named during the print: booked then (Rest ${rest(w, [late])})`);
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await close(w);
}
