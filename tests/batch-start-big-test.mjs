// Batch start and operator view in the large test workshop (12 printers as stand-ins on loopback, 30 queued files): every printer is
// either proposed or named with a reason, no entry and no roll appears twice, reading sends nothing. No real printer.
// Run: node tests/batch-start-big-test.mjs
import fs from 'node:fs';
import { ok, setFeatures } from './helpers.mjs';
import { startPrinterFarm } from './helpers-workshop.mjs';
import { testGcode } from './fake-moonraker.mjs';

const w = await startPrinterFarm('big');
/** No value twice? @param {unknown[]} list */
const unique = (list) => new Set(list).size === list.length;
try {
  await setFeatures(w.call, { queue: true, direct_send: true, bambu_send: true, live_control: true, batch_start: true, operator_view: true, tablet: true });
  // the Klipper stand-ins report no filament: three jobs that name none, so the two idle printers of that kind can take one each
  const gcode = testGcode(0.4).replace(/^; filament.*\n/gm, '');
  for (const name of ['Job_A', 'Job_B', 'Job_C']) await w.call('POST', `planned/upload?name=${name}.gcode`, gcode, 'a', 'application/octet-stream');
  const started = Date.now();
  const view = (await w.call('GET', 'queue/batch')).body;
  const took = Date.now() - started;
  const spools = view.printers.flatMap((p) => [...new Set(p.spools.map((s) => s.spool_id).filter(Boolean))]);
  console.log(`proposed ${view.printers.length}, left out ${view.left_out.length}, ${took} ms`);
  for (const p of view.left_out) console.log(`  ${p.printer}: ${p.why}`);
  ok(view.printers.length === 2, `both idle Klipper printers get a job of their own (${JSON.stringify(view.printers.map((p) => [p.printer, p.entry.name]))})`);
  ok(view.printers.length + view.left_out.length === 12, `all twelve printers are accounted for (${view.printers.length} + ${view.left_out.length})`);
  ok(view.left_out.every((p) => p.why), 'every printer without a proposal says why');
  ok(unique(view.printers.map((p) => p.entry.id)) && unique(spools), 'no entry and no roll twice');
  ok(view.left_out.some((p) => /druckt gerade/.test(p.why)), 'busy printers stay out');
  for (const p of w.printers) {
    const r = await w.call('GET', `queue/operator?printer_id=${p.id}`);
    ok(r.status === 200 && ['free', 'printing', 'paused', 'offline'].includes(r.body.state), `operator view of ${r.body?.printer?.name}: ${r.body?.state}`);
  }
  const run = (await w.call('GET', 'queue/batch')).body.run;
  ok(run === null, 'reading starts no run');
} finally {
  await w.stop();
  if (w.s?.data) fs.rmSync(w.s.data, { recursive: true, force: true, maxRetries: 5 });
}
