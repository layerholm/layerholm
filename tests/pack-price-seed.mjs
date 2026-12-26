// Shared data of the set tests: one spool Sunlu PLA Red in stock (15 €) and a note entry with three shops:
// link 1 single spool 16 €, link 2 set with 4 spools 50 €, another shop 30 € (set size still 1).
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Create the account, role and note.
 * @param {{ data: string }} server started server (startServer)
 * @param {Function} call API caller (client)
 * @returns {Promise<{ id: number, linkId: number }>} Entry and row of the other shop
 */
export async function seedSet(server, call) {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, price: 15, status: 'new', purchase_date: '2026-10-01' });
  const made = await call('POST', 'shopping', { kind: 'spool', manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', qty: 4,
    url: 'https://a.example/rot', url2: 'https://b.example/rot-set' });
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  db.prepare('UPDATE shopping SET shop_price = 16, shop2_price = 50 WHERE id = ?').run(made.id);
  db.prepare("INSERT INTO shop_links (shopping_id, url, price) VALUES (?, 'https://c.example/rot-set', 30)").run(made.id);
  const linkId = Number(db.prepare('SELECT id FROM shop_links').get().id);
  db.close();
  return { id: made.id, linkId };
}
