// A page loaded before the update taps "Rückgängig" on the new server: the server of that time answered changes without `log`, `added` and
// `dried`, and the page sends them back as it got them. State and consumption come back; nothing is left counted or counted twice.
// Run: node tests/undo-old-page-test.mjs
import { ok } from './helpers.mjs';
import { trashServer } from './trash-helpers.mjs';

const world = await trashServer({ undo: true });
const { must } = world;
/** The change as the old server answered it. @param {number} id @param {object} body */
async function oldChange(id, body) {
  const { undo } = await must('PUT', `spools/${id}`, { ...body, _undo: true });
  for (const item of undo) { delete item.was.log; delete item.now.added; delete item.now.dried; }
  return undo;
}
/** Grams the usage log says left this spool. @param {number} id @returns {number} */
const used = (id) => world.inDb((db) => Number(/** @type {any} */ (db.prepare('SELECT ROUND(TOTAL(delta_g), 2) AS g FROM usage_log WHERE spool_id = ?').get(id)).g));

try {
  const steps = /** @type {Array<[string, object]>} */ ([['used up', { status: 'empty' }], ['corrected', { remaining_g: 250 }], ['dried', { dried_at: '2026-12-20' }]]);
  for (const [what, body] of steps) {
    const s = await world.add({ remaining_g: 600 }), was = used(s.id);
    const answer = await must('POST', 'spools/undo', { items: await oldChange(s.id, body) }), now = await world.spool(s.id);
    ok(answer.restored === 1 && now.status === 'opened' && now.remaining_g === 600 && !now.dried_at && used(s.id) === was,
      `${what}: taken back, consumption as before (${now.status} ${now.remaining_g} g, log ${used(s.id)} / ${was})`);
  }
  const s = await world.add({ remaining_g: 300 });
  await must('PUT', `spools/${s.id}`, { status: 'empty' });
  const gone = used(s.id);
  await must('POST', 'spools/undo', { items: await oldChange(s.id, { status: 'opened', remaining_g: 300 }) });
  ok((await world.spool(s.id)).status === 'empty' && used(s.id) === gone, `"Zurückholen" taken back: used up again, counted once (${used(s.id)} / ${gone})`);
} finally {
  await world.server.stop();
}
process.exit(process.exitCode || 0);
