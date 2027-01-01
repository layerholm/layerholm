// The way back from texts per piece and parts left out to v2026.12.29 (the REAL previous version, extracted with git archive). This version adds
// planned_prints.piece_texts and printer_jobs.parts_count/parts_skipped, only additive. The previous app starts on the new database, shows, edits,
// deletes and restores such an entry; after the next update the texts are still there.
// Run: node tests/rollback-piece-texts-real-old-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, client, setFeatures } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';

const { oldApp, data } = previousSetup('b8b5549f5', 'lh-pieces-');
const login = { name: 'chef', password: 'Konto-Passwort-fuer-Stuecktexte' };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: ReturnType<typeof client>) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });
/** One statement on the database between two runs. @param {string} text @param {...any} args @returns {any} */
function sql(text, ...args) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  const row = db.prepare(text).get(...args);
  db.close();
  return row;
}
/** The only queue entry. @param {ReturnType<typeof client>} call */
const entry = async (call) => (await call('GET', 'planned')).body.items[0];

await run('the new app', undefined, async (call) => {
  await setFeatures(call, { queue: true, piece_texts: true });
  const project = (await call('POST', 'projects', { name: 'Fair' })).body.id;
  const id = Number(sql("INSERT INTO planned_prints (project_id, name, qty, filaments, created_at) VALUES (?, 'Sign', 2, '[]', '2026-12-01') RETURNING id", project).id);
  ok((await call('PUT', `planned/${id}/pieces`, { texts: ['Anna', 'Ben'], before: [] })).status === 200, 'texts stored');
}, 'auth/setup');

await run('the previous app (v2026.12.29)', oldApp, async (call) => {
  const item = await entry(call);
  ok(item?.name === 'Sign', 'shows the entry');
  ok((await call('PUT', `planned/${item.id}`, { qty: 3 })).status === 200, 'edits it');
  ok((await call('DELETE', `projects/${item.project_id}`)).status === 200, 'deletes its project');
  const bin = (await call('GET', 'trash')).body;
  const gone = (Array.isArray(bin) ? bin : bin.items)[0];
  ok((await call('POST', `trash/${gone.id}/restore`)).status === 200, 'and takes it back');
});

await run('the new app again', undefined, async (call) => {
  const item = await entry(call);
  ok(item.qty === 3 && item.piece_texts.map((/** @type {any} */ p) => p.t).join() === 'Anna,Ben', 'the texts stayed');
});
