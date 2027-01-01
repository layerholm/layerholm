// A print wish with two rows and a sliced library file: accepting it puts the file into the queue per row, finished pieces count for their own row
// and the guest reads the right total.
import './offline.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { partsProgress } from '../layerholm/lib/guests/wish-parts.js';
import { ok, startServer, client, setFeatures, guestCreate } from './helpers.mjs';
import { databaseOf } from './fresh-install.mjs';
import { zipFiles } from '../layerholm/lib/util/zip.js';

const SLICE = '<config><plate><metadata key="index" value="1"/><filament id="1" type="PLA" color="#FF0000" used_g="4"/></plate></config>';
const S = await startServer(), call = client(S.H), db = databaseOf(S);

/** Signed-in owner, a model with a sliced file and an accepted wish of 10 pieces. @returns {Promise<number>} wish */
async function seed() {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { library: true, wishes: true });
  const file = zipFiles([['Metadata/slice_info.config', SLICE], ['Metadata/plate_1.gcode', 'G28']]);
  const up = await call('POST', 'library/upload?name=bracket.gcode.3mf', file, 'a', 'application/octet-stream');
  const model = up.body.id;
  const id = guestCreate(S.data, 'anna', [{ title: 'Halter', qty: 10, material: 'PLA', color: 'Rot', model_id: model }]).wishIds[0];
  await call('POST', `wishes/${id}/plan`, {});
  return id;
}

/** The queue entries of the wish. @param {number} id */
const entries = (id) => db('SELECT id, name, qty, done, wish_part_id FROM planned_prints WHERE wish_id = ? ORDER BY id', id);
/** Progress as it goes to the guest. @param {number} id */
const progress = (id) => {
  const d = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return partsProgress(d, id); } finally { d.close(); }
};

try {
  const id = await seed();
  ok(entries(id).length === 1 && entries(id)[0].wish_part_id !== null, 'one row: its entry knows the row');
  const first = (await call('GET', 'wishes')).body.items.find((w) => w.id === id).parts[0];
  const rows = [{ id: first.id, qty: 7, material: 'PLA', color: 'Rot' }, { qty: 3, material: 'PETG', color: 'Blau' }];
  ok((await call('POST', `wishes/${id}/parts`, { parts: rows })).status === 200, 'split into 7 and 3');
  // the workshop throws the entries away, rejects and accepts again: the rows stay
  db('DELETE FROM planned_prints WHERE wish_id = ?', id);
  await call('PUT', `wishes/${id}`, { status: 'rejected' });
  await call('POST', `wishes/${id}/plan`, {});
  const now = entries(id);
  ok(now.map((e) => e.qty).join() === '7,3' && new Set(now.map((e) => e.wish_part_id)).size === 2, `one entry per row: ${JSON.stringify(now)}`);
  ok(/· PETG Blau$/.test(now[1].name), `the name says which row: ${now[1].name}`);
  // the workshop ticks the first entry off, piece by piece as „✓ Gedruckt“ does
  await call('PUT', `planned/${now[0].id}`, { done: true });
  const p = progress(id);
  ok(p.done === 7 && p.total === 10, `guest reads ${p.done} von ${p.total}`);
} finally {
  await S.stop();
}
