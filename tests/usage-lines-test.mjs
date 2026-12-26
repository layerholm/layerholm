// Two positions of one print on the same spool: changing or removing one may only take its own line out of the usage log.
// Always: the usage lines of a spool add up to its positions.
import fs from 'node:fs';
import { ok, startServer, client } from './helpers.mjs';
import { must, rows } from './spool-slot-world.mjs';

const app = await startServer({ keepData: true });
const w = { app, call: client(app.H) };
await must(w, 'POST', 'auth/setup', { name: 'chef', password: 'usage-lines-123' });
/** A spool with 1000 g. */
const spool = async () => (await must(w, 'POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, status: 'opened',
  remaining_g: 1000 })).id;
const a = await spool(), b = await spool();
const print = (await must(w, 'POST', 'prints', { name: 'Doppelt', date: '2026-12-01', duration_s: 3600,
  items: [{ spool_id: a, grams: 100 }, { spool_id: b, grams: 50 }, { spool_id: b, grams: 30 }] })).id;
/** Positions of the print. */
const items = () => rows(w, 'SELECT id, spool_id, grams FROM print_items WHERE print_id = ? ORDER BY id', print);
/** Usage of one spool by this print (deleting gives it back). @param {number} id */
const used = (id) => -rows(w, "SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE print_id = ? AND spool_id = ? AND source IN ('print', 'print-undo')", print, id)[0].g;
/** Do usage log, positions and remainder agree? @param {string} title */
function agree(title) {
  for (const id of [a, b]) {
    const booked = items().filter((i) => i.spool_id === id).reduce((sum, i) => sum + i.grams, 0);
    const left = rows(w, 'SELECT remaining_g AS g FROM spools WHERE id = ?', id)[0].g;
    ok(used(id) === booked && left === 1000 - booked, `${title}, Rolle ${id === a ? 'A' : 'B'}: Protokoll ${used(id)} g, Positionen ${booked} g, Rest ${left} g`);
  }
}
/** Change positions of the print. @param {object[]} changes */
const change = (changes) => must(w, 'PUT', `prints/${print}`, { items: changes });

agree('Gebucht');
const [, second, third] = items();
await change([{ id: items()[0].id, spool_id: b, grams: 100 }]);
agree('Position von A auf B geschoben (drei auf B)');
await change([{ id: second.id, spool_id: b, grams: 70 }]);
agree('Eine von drei auf B geändert');
await change([{ id: third.id, spool_id: a, grams: 30 }]);
agree('Eine wieder auf A');
await change([{ remove: true, spool_id: b }]);
agree('Eine von zwei auf B entfernt');
await must(w, 'DELETE', `prints/${print}?restore=1`);
agree('Mit Gutschrift gelöscht');

await app.stop();
fs.rmSync(app.data, { recursive: true, force: true, maxRetries: 5 });
