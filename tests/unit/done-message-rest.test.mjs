// The message "print finished": the rest named for a spool takes into account what the printer already reported for this job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createOrderMessage } from '../../layerholm/lib/printing/order-message.js';
import { startApp } from './spoolman-job-use.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

/** Nothing to do. */
const noop = () => {};

test('reported during the print: the message does not take it off a second time', async () => {
  const app = startApp(1000);
  await app.report(60);
  const dir = tempDir('lh-donemsg-');
  fs.writeFileSync(path.join(dir, 'a.gcode'), '');
  const job = { id: 1, printer_id: 1, name: 'Vase', file_name: 'a.gcode', plate: 1, state: 'FINISH', progress: 100,
    started_at: '2026-12-26T10:00:00Z', ended_at: '2026-12-26T11:00:00Z' };
  /** The spool now. */
  const spool = () => app.core().getRow('spools', 1);
  const text = createOrderMessage({ db: app.db(), getRow: (t) => (t === 'spools' ? spool() : job), PRINTFILES_DIR: dir, THUMB_DIR: dir,
    effRemaining: (s) => s.remaining_g, spoolLabel: (s) => `#${s.id}`, DEFAULT_SPOOL_G: 1000,
    parseFile: () => ({ plates: [{ index: 1, filaments: [{ used_g: 100 }] }] }), suggestFor: () => ({ filaments: [{ used_g: 100, best: 1 }] }),
    queueHintAfter: () => null, printerConfig: () => ({}), prTag: () => '', fmtDur: String, escH: String,
    notifications: { notifyConfig: () => ({ low_g: 150 }), notify: noop }, power: { closeJobEnergy: noop }, getAssist: () => null,
    getTimelapse: () => null, state: {}, fetchJobFile: noop, featOn: () => false, due: { finishOpen: noop } }).buildJobDoneMsg(1).text;
  assert.match(text, /900 g/);
  assert.doesNotMatch(text, /840 g/);
  fs.rmSync(dir, { recursive: true, force: true });
  app.close();
});
