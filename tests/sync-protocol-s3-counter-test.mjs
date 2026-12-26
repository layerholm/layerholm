// Counter-test of package S3 with real processes: a key that is renamed on ONE side only must turn the flows red.
// The app is started from a copy of this clone with three changed names (a key of the settings the app sends, the list of files it reads from the wish, a key
// of the event answer it reads); the gateway is this clone. The steps of tests/sync-protocol-s3-test.mjs that are green there must now fail, and the wire check
// must find the stray name the app sends. The wait is short on purpose: every red step would otherwise wait the full 20 s of the normal test.
import fs from 'node:fs';
import path from 'node:path';
import { ok, waitUntil } from './helpers.mjs';
import { NEW_ROOT, unknownNames } from './sync-protocol-helpers.mjs';
import { mutatedCopy } from './sync-protocol-pairs.mjs';
import { connect, inviteGuest, makeHarness, stopAll, useApp, useGateway } from './sync-protocol-scenario.mjs';
import { fileFlow, settingsFlow, statusFlow } from './sync-protocol-s3.mjs';

const SHORT_WAIT_MS = 3000;
const POLL_MS = 150;
const APP = ['layerholm', 'lib', 'gateway'];

/**
 * Change one text in a file of the copy (every place).
 * @param {string} dir copy of the clone
 * @param {string} file name below layerholm/lib/gateway
 * @param {string} from
 * @param {string} to
 * @returns {void}
 */
function patch(dir, file, from, to) {
  const target = path.join(dir, ...APP, file);
  const text = fs.readFileSync(target, 'utf8');
  if (!text.includes(from)) throw new Error(`"${from}" is not in ${file} any more: adjust the counter-test`);
  fs.writeFileSync(target, text.replaceAll(from, to));
}

const mutant = mutatedCopy('layerholm-s3-mutant-', [...APP, 'gateway-settings.js'], 'delete_days: days(', 'delete_dayz: days(');
patch(mutant, 'gateway-files.js', 'raw.files', 'raw.filez');
patch(mutant, 'gateway-client.js', 'a.files_on', 'a.files_onn');
const h = await makeHarness(NEW_ROOT);
/** @type {string[]} */
const failed = [];
/** @type {(c: unknown, m: string) => void} */
const note = (c, m) => { if (!c) failed.push(m); };
try {
  await useGateway(h, NEW_ROOT);
  await useApp(h, mutant);
  ok(await connect(h), 'counter: gateway connected');
  h.until = (/** @type {() => Promise<boolean>|boolean} */ f) => waitUntil(f, SHORT_WAIT_MS, POLL_MS);
  await settingsFlow(h, note, 'C', 1);
  ok(failed.some((m) => m.includes('delete_days')), `counter: the settings flow is red when the app sends another name (${failed.slice(0, 2).join(' | ')})`);
  ok(failed.some((m) => m.includes('workshop and contact')) === false, 'counter: the names that were not changed still arrive (the red step is the changed one only)');
  failed.length = 0;
  await statusFlow(h, note, 'C');
  ok(failed.some((m) => m.includes('files_on')), `counter: the status flow is red when the app reads another name (${failed.slice(0, 2).join(' | ')})`);
  failed.length = 0;
  const anna = await inviteGuest(h, 'AnnaC');
  await fileFlow(h, note, 'C', anna);
  ok(failed.some((m) => m.includes('file: the app has the file')), `counter: the file flow is red when the app reads another name (${failed.slice(0, 2).join(' | ')})`);
  ok(unknownNames(h.recorder.exchanges).some((l) => l.includes('delete_dayz')), 'counter: the wire check finds the stray name');
} catch (e) { ok(false, `counter: unexpected error: ${/** @type {Error} */ (e).stack}`); } finally { await stopAll(h); fs.rmSync(mutant, { recursive: true, force: true }); }
