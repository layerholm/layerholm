// Old data with storage places "AMS …": the start turns them into multi-colour units (4 slots, 1 for HT and external), puts the spools that
// are not empty onto the slots in the order of their entry, leaves the surplus where it was and removes those storage places. Once only.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, ok, lineRead } from './helpers.mjs';

let s = await startServer({ keepData: true });
await client(s.H)('POST', 'auth/setup', { name: 'chef', password: 'ams-migration-password' });
await s.stop();
const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
db.exec(`DELETE FROM ams_units; DELETE FROM spools;
  INSERT INTO locations (name) VALUES ('AMS links'), ('AMS HT oben'), ('Regal')`);
const add = db.prepare("INSERT INTO spools (id, material, manufacturer, color, location, status) VALUES (?, 'PLA', 'M', 'Rot', ?, ?)");
// six in "AMS links", one of them empty; two in the HT, one on the external holder, one on a shelf
for (const [id, place, status] of [[11, 'AMS links', 'opened'], [12, 'AMS links', 'empty'], [13, 'AMS links', 'new'], [14, 'AMS links', 'new'],
  [15, 'AMS links', 'opened'], [16, 'AMS links', 'new'], [21, 'AMS HT oben', 'new'], [22, 'AMS HT oben', 'new'], [31, 'Externe Spule', 'opened'],
  [41, 'Regal', 'new']]) add.run(id, place, status);
db.close();

s = await startServer({ data: s.data, keepData: true });
await s.stop();
/** All rows. @param {string} sql */
const rows = (sql) => { const d = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true }); try { return d.prepare(sql).all(); } finally { d.close(); } };
const units = rows('SELECT name, type, slots FROM ams_units ORDER BY sort');
ok(JSON.stringify(units.map((u) => [u.name, u.type, u.slots])) === JSON.stringify([['AMS HT oben', 'AMS HT', 1], ['AMS links', 'AMS 2 Pro', 4],
  ['Externe Spule', 'Extern', 1]]), `units: ${JSON.stringify(units)}`);
const placed = Object.fromEntries(rows('SELECT s.id, s.location, s.ams_slot, u.name AS unit FROM spools s LEFT JOIN ams_units u ON u.id = s.ams_unit_id')
  .map((r) => [r.id, [r.unit, r.ams_slot, r.location]]));
/** @param {number} id @param {string|null} unit @param {number|null} slot @param {string} what */
const at = (id, unit, slot, what) => ok(placed[id][0] === unit && placed[id][1] === slot, `${what}: spool ${id} ${JSON.stringify(placed[id])}`);
[[11, 1], [13, 2], [14, 3], [15, 4]].forEach(([id, slot]) => at(id, 'AMS links', slot, 'first four that are not empty'));
at(12, null, null, 'empty spool stays');
at(16, null, null, 'the fifth is surplus');
at(21, 'AMS HT oben', 1, 'HT has one slot');
at(22, null, null, 'HT surplus');
at(31, 'Externe Spule', 1, 'external spool holder');
ok(placed[16][2] === 'AMS links' && placed[41][2] === 'Regal' && placed[41][0] === null, 'surplus and shelf keep their storage place');
ok(placed[11][2] !== placed[13][2] && placed[11][2].startsWith('AMS links'), `slots have their own names (${placed[11][2]}, ${placed[13][2]})`);
ok(JSON.stringify(rows("SELECT name FROM locations WHERE name LIKE 'AMS%' OR name = 'Regal'").map((r) => r.name)) === '["Regal"]', 'AMS storage places are gone');
const before = JSON.stringify(placed);
s = await startServer({ data: s.data });
ok(lineRead(s.data, 'SELECT COUNT(*) AS n FROM ams_units').n === 3 && before === JSON.stringify(placed), 'a second start adds nothing');
await s.stop();
