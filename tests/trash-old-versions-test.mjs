// Trash entries written by older versions (states c739183e and ffb26f63): without the credited grams, the "used up" day and the state of
// the spool that today's entries carry. The fixtures are databases of those versions with invented data: prints deleted with their filament,
// spools, a unit, a nozzle, a plate, an expense that booked small parts, a project, a storage location, a list entry. A printer cannot be
// deleted in any version (400), so none lies in the trash. Brought back with today's code, stock, consumption per month and costs are as
// before the deletions; one spool was weighed while its print lay in the trash and keeps that weight.
// The databases were converted once as v2026.12.29 converts them. The entries of c739183e still carry the column names from before the beta: they
// stay in the trash and say so.
// Run: node tests/trash-old-versions-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir, TESTS } from './helpers.mjs';
import { OLD_ENTRY_TEXT } from '../layerholm/lib/db/legacy/old-trash.js';

const FIX = path.join(TESTS, 'fixtures', 'old-trash');
/** The same invented history in both old versions: ids of the spools, the trash entries in the order of deletion, the state before. */
const { names, printer, trash, before } = JSON.parse(fs.readFileSync(path.join(FIX, 'expected.json'), 'utf8'));

const QUERIES = {
  spools: 'SELECT id, status, remaining_g, cap_no, ams_unit_id, ams_slot, location FROM spools ORDER BY id',
  items: 'SELECT print_id, spool_id, grams, cost FROM print_items ORDER BY print_id, spool_id, grams',
  prints: 'SELECT id, grams, cost_material, project_id FROM prints ORDER BY id',
  usage: `SELECT spool_id, substr(date, 1, 7) AS month, ROUND(SUM(delta_g), 2) AS grams FROM usage_log WHERE source <> 'print-undo'
    GROUP BY spool_id, month HAVING ROUND(SUM(delta_g), 2) <> 0 ORDER BY spool_id, month`,
  parts: 'SELECT id, stock FROM parts ORDER BY id',
  expenses: 'SELECT id, price, part_id FROM expenses ORDER BY id',
  shopping: 'SELECT id, description AS name FROM shopping ORDER BY id',
  ...Object.fromEntries(['hotends', 'plates', 'projects', 'ams_units', 'locations'].map((t) => [t, `SELECT id, name FROM ${t} ORDER BY id`])),
};

/** What must be there again. @param {string} data data folder */
function picture(data) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try { return Object.fromEntries(Object.entries(QUERIES).map(([k, sql]) => [k, db.prepare(sql).all().map((r) => ({ ...r }))])); } finally { db.close(); }
}

/** The spool was weighed to 500 g while its print was in the trash: that stays, and the consumption adds up to what left the spool. */
function expected() {
  const out = structuredClone(before);
  out.spools.find((s) => s.id === names.weighed).remaining_g = 500;
  out.usage = out.usage.filter((u) => u.spool_id !== names.weighed);
  return out;
}

/** Grams that left a spool according to the usage log. @param {any[]} usage @param {number} id */
const used = (usage, id) => usage.filter((u) => u.spool_id === id).reduce((sum, u) => sum + u.grams, 0);

/** Take the state of the spool out of the first print entry, as if it had never been stored. @param {string} file database */
function forgetState(file) {
  const db = new DatabaseSync(file);
  const entry = /** @type {any} */ (db.prepare('SELECT data FROM trash WHERE id = ?').get(trash[0].id)), data = JSON.parse(entry.data);
  data.debits.forEach((d) => delete d.prev);
  db.prepare('UPDATE trash SET data = ? WHERE id = ?').run(JSON.stringify(data), trash[0].id);
  db.close();
}

/** Restore every entry. @param {any} call client of the server @param {boolean} reversed last deleted first? */
async function restoreAll(call, reversed) {
  const failed = [], notes = [];
  for (const entry of reversed ? [...trash].reverse() : trash) {
    const r = await call.plain('POST', `trash/${entry.id}/restore`);
    if (r.status !== 200) failed.push(`${entry.key}: ${r.status} ${r.body?.error}`);
    notes.push(...(r.body?.notes || []));
  }
  return { failed, notes };
}

/** Everything is back as before; only a missing state is said. @param {string} data data folder @param {string} tag @param {string[]} notes @param {boolean} gap */
function compare(data, tag, notes, gap) {
  const now = picture(data), want = expected(), weighed = used(now.usage, names.weighed);
  now.usage = now.usage.filter((u) => u.spool_id !== names.weighed);
  for (const key of Object.keys(QUERIES)) ok(JSON.stringify(now[key]) === JSON.stringify(want[key]), `${tag}: ${key} as before ${JSON.stringify(now[key])}`);
  ok(weighed === -500, `${tag}: the weighed spool counts 500 g as used, not more (${weighed})`);
  ok(gap ? notes.length === 1 && /Prüfe die Restmenge/.test(notes[0]) : !notes.length,
    `${tag}: ${gap ? 'a missing state is said' : 'nothing is missing, so there is nothing to say'} ${JSON.stringify(notes)}`);
}

/** Open the old database with today's code and bring everything back. @param {string} rev @param {boolean} reversed last deleted first? @param {boolean} [gap] */
async function bringBack(rev, reversed, gap = false) {
  const data = tempDir('lh-old-trash-'), file = path.join(data, 'layerholm.db');
  fs.writeFileSync(file, zlib.gunzipSync(fs.readFileSync(path.join(FIX, `trash-${rev}.db.gz`))));
  if (gap) forgetState(file);
  const server = await startServer({ data });
  try {
    const call = client(server.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomUUID() });
    const tag = `${rev}, ${reversed ? 'newest' : 'oldest'} first`, { failed, notes } = await restoreAll(call, reversed);
    ok(!failed.length, `${tag}: every entry comes back ${failed.join(' | ')}`);
    compare(data, tag, notes, gap);
    const was = JSON.stringify(picture(data)), again = await call.plain('POST', `trash/${trash[0].id}/restore`);
    ok(again.status === 404 && JSON.stringify(picture(data)) === was, `${tag}: a second time changes nothing (${again.status})`);
    ok((await call.plain('DELETE', `printers/${printer}`)).status === 400, `${tag}: a printer cannot be deleted`);
  } finally {
    await server.stop();
  }
}

/** Entries with column names from before the beta are refused with the reason and stay in the trash. */
async function refused() {
  const data = tempDir('lh-old-trash-'), file = path.join(data, 'layerholm.db');
  fs.writeFileSync(file, zlib.gunzipSync(fs.readFileSync(path.join(FIX, 'trash-c739183e.db.gz'))));
  const server = await startServer({ data });
  try {
    const call = client(server.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomUUID() });
    const { failed } = await restoreAll(call, false);
    ok(failed.length > 0 && failed.every((line) => line.endsWith(`409 ${OLD_ENTRY_TEXT}`)), `old entries are refused with the reason: ${failed.join(' | ')}`);
    const db = new DatabaseSync(file, { readOnly: true });
    const left = Number(db.prepare('SELECT COUNT(*) AS n FROM trash WHERE restored_at IS NULL').get()?.n);
    db.close();
    ok(left === failed.length, `the refused entries stay in the trash (${left} of ${failed.length})`);
  } finally {
    await server.stop();
  }
}

await refused();
for (const reversed of [true, false]) await bringBack('ffb26f63', reversed);
await bringBack('ffb26f63', true, true);
process.exit(process.exitCode || 0);
