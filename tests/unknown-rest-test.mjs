// An opened roll whose rest nobody knows is not "0 g": the demand of the queue says that the rest is unknown, "Reicht die Rolle?" and the next print say so too.
// Fake Moonraker printers, made-up data. Run: node tests/unknown-rest-test.mjs
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, statePolls } from './fake-moonraker.mjs';
import { spoolCreate } from './mqtt-stub.mjs';

const { A, B, s, call, pA } = await startTwoPrinterApp('unknown-rest-password');

/** The one demand of the queue. @returns {Promise<any>} */
const need = async () => (await call('GET', 'planned')).body.needs[0];
/** Fit of the queued entry on printer A. @returns {Promise<any>} */
const fit = async () => (await call('GET', 'queue/fit')).body[0].printers.find((p) => p.id === pA.id);

try {
  await setFeatures(call, { queue: true, next_print: true, spool_enough: true });
  const [clip] = (await call('POST', 'planned/upload?name=Clip.gcode', testGcode(0.4), 'a', 'application/octet-stream')).body.ids;
  await waitQueueFit(call, 1);
  const holder = (await call('GET', 'ams_units')).body.find((u) => u.printer_id === pA.id);
  const spool = await spoolCreate(async (...a) => call(...a), { manufacturer: 'Acme', status: 'opened', remaining_g: null });
  await call('POST', 'ams/load', { unit_id: holder.id, slot: 1, spool_id: spool.id });

  const open = await need();
  ok(open.missing_g === 0 && open.unknown_rest?.length === 1 && open.unknown_rest[0].includes('Acme'),
    `unknown rest: named, nothing called missing (${JSON.stringify(open)})`);
  /** Is the hint there? */
  const hinted = async () => (await fit()).unweighed?.length === 1;
  ok(await waitUntil(hinted, 20000, 300), `the roll check says that it does not know (${JSON.stringify(await fit())})`);
  ok((await fit()).short.length === 0, 'and does not claim that it is too little');

  // a demand no roll of this kind can hold: at least the difference is missing for certain
  await call('PUT', `planned/${clip}`, { qty: 99 });
  const many = await need();
  ok(many.need_g > 1000 ? many.missing_g === many.need_g - 1000 : many.missing_g === 0, `more than a full roll is missing for certain (${JSON.stringify(many)})`);
  await call('PUT', `planned/${clip}`, { qty: 1 });

  A.state = ''; A.progress = 0.4;
  ok(await waitUntil(async () => (await fit()).busy, 30000, 300), 'the printer prints');
  await statePolls(A);
  A.progress = null; A.state = 'complete';
  let shown;
  /** Does printer A have a proposal? */
  const proposed = async () => { shown = (await call('GET', 'queue/next')).body.printers.find((p) => p.printer_id === pA.id); return !!shown?.suggestion; };
  ok(await waitUntil(proposed, 30000, 300), 'proposal');
  ok(shown.suggestion.warnings.includes('Den Rest der Rolle kennt die App nicht'), `the next print says it (${JSON.stringify(shown.suggestion.warnings)})`);

  // weighed: the warnings go, the demand is honest again
  await call('PUT', `spools/${spool.id}`, { remaining_g: 900 });
  const weighed = await need();
  ok(weighed.unknown_rest.length === 0 && weighed.have_g === 900 && weighed.missing_g === 0, `weighed (${JSON.stringify(weighed)})`);
  ok((await fit()).unweighed.length === 0, 'no hint any more');
} finally {
  await s.stop();
  for (const x of [A, B]) x.srv.close();
}
