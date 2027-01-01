// The calls of the batch window, shared by the batch start tests: what the window shows and what it sends.
import fs from 'node:fs';

/**
 * The calls of one test.
 * @param {() => (...a: any[]) => Promise<any>} api the current API client (a test may sign in again after a restart)
 */
export function batchCalls(api) {
  /** What the batch window shows. @param {string} [who] @returns {Promise<any>} */
  const view = async (who) => (await api()('GET', 'queue/batch', undefined, who)).body;
  /** A ticked row, as the window sends it. @param {any} r */
  const ticked = (r) => ({ printer_id: r.printer_id, entry_id: r.entry.id, spools: r.spools_key, bed: r.bed,
    warnings: r.warnings.map((/** @type {any} */ w) => w.key), bed_clear: true, bed_plate: true });
  /** The body of "start the ticked ones". @param {any} v @param {object} [more] */
  const body = (v, more = {}) => ({ rows: v.printers.map(ticked), rev: v.rev, gap_s: 0, own_risk: true, ...more });
  return { view, ticked, body };
}

/** State of a printer in a run. @param {any} run @param {{ id: number }} p */
export const rowOf = (run, p) => run.rows.find((/** @type {any} */ r) => r.printer_id === p.id);

/** Stop the app, remove its data folder and close the fake printers. @param {any} s app server @param {any[]} fakes */
export async function closeWorld(s, fakes) {
  await s.stop();
  fs.rmSync(s.data, { recursive: true, force: true, maxRetries: 5 });
  for (const f of fakes) { f.srv.closeAllConnections?.(); f.srv.close(); }
}
