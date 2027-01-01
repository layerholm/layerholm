// The way back from marked prints to v2026.12.29 (the REAL previous version, extracted with git archive). This version adds two columns of a print
// (mark, no_grams_ok), only additive. The previous app starts on the new database, shows, edits, deletes and restores such prints; after the next
// update the mark and the confirmation are still there.
// Run: node tests/rollback-print-mark-real-old-test.mjs
import { ok, client } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';
import { spoolCreate } from './mqtt-stub.mjs';

const { oldApp, data } = previousSetup('37c4bcefb', 'lh-mark-');
const login = { name: 'chef', password: 'Konto-Passwort-fuer-Markierung' };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: ReturnType<typeof client>) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });
/** The prints as the app answers them, by name. @param {ReturnType<typeof client>} call */
const prints = async (call) => Object.fromEntries((await call('GET', 'prints?limit=50')).body.map((/** @type {any} */ p) => [p.name, p]));
/** The spool's rest. @param {ReturnType<typeof client>} call */
const rest = async (call) => (await call('GET', 'spools')).body[0].remaining_g;

const made = await run('the new app', undefined, async (call) => {
  const spool = await spoolCreate(call, { manufacturer: 'Acme', color: 'Rot' });
  const day = new Date().toISOString().slice(0, 10);
  /** @param {string} name @param {object} extra */
  const record = async (name, extra) => (await call('POST', 'prints', { name, date: day, duration_s: 60, items: [{ spool_id: spool.id, grams: 100 }], ...extra })).body.id;
  await record('Probe', { result: 'failed', mark: 'test' });
  await record('Stopped', { result: 'failed', mark: 'aborted' });
  const bare = await record('Bare', { items: [] });
  ok((await call('PUT', `prints/${bare}`, { no_grams_ok: true })).status === 200, 'confirmed without filament');
  return { rest: await rest(call) };
}, 'auth/setup');

await run('the previous app (v2026.12.29)', oldApp, async (call) => {
  const all = await prints(call);
  ok(['Probe', 'Stopped', 'Bare'].every((n) => all[n]), 'shows all three');
  ok(await rest(call) === made.rest, 'the rest of the spool is unchanged');
  ok((await call('GET', 'metrics')).status !== 500 && (await call('GET', 'review')).status === 200, 'its year review opens');
  ok((await call('PUT', `prints/${all.Probe.id}`, { notes: 'alt bearbeitet' })).status === 200, 'edits a marked print');
  ok((await call('DELETE', `prints/${all.Stopped.id}`)).status === 200, 'deletes a marked print');
  const bin = (await call('GET', 'trash')).body;
  const entry = (Array.isArray(bin) ? bin : bin.items)[0];
  ok((await call('POST', `trash/${entry.id}/restore`)).status === 200, 'and takes it back');
});

await run('the new app again', undefined, async (call) => {
  const all = await prints(call);
  ok(all.Probe.mark === 'test' && all.Probe.notes === 'alt bearbeitet', 'the mark stayed through the edit of the previous app');
  ok(all.Bare.no_grams_ok === 1, 'the confirmation stayed');
  ok((await call('GET', 'prints?limit=50&f=nograms')).body.length === 0, 'nothing is asked again');
  console.log(`restored by the previous app: mark=${JSON.stringify(all.Stopped?.mark)}`);
});
