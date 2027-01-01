// Seed of the comparison tests: prints and used-up rolls in this month, the month before and long ago. Not a test script of its own.
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { APP_URL, startServer, client, tempDir } from './helpers.mjs';
import { beforeMonths, TODAY } from './period-data.mjs';

const { setupSchema } = await import(`${APP_URL}/lib/db/schema.js`);

/** Two prints today, one on the first of the month before, one eight months ago. @param {DatabaseSync} db @returns {void} */
function fill(db) {
  const printer = Number(db.prepare("INSERT INTO printers (name, price, purchase_date) VALUES ('Testdrucker', 500, '2024-02-01')").run().lastInsertRowid);
  const print = db.prepare('INSERT INTO prints (printer_id, name, date, duration_s, grams, cost_total, cost_material, success) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  print.run(printer, 'Heute gut', TODAY, 36000, 400, 8, 6, 1);
  print.run(printer, 'Heute Fehler', TODAY, 3600, 100, 2, 1, 0);
  print.run(printer, 'Vormonat', beforeMonths(1, 1), 18000, 250, 5, 4, 1);
  print.run(printer, 'Lange her', beforeMonths(8, 10), 7200, 300, 6, 5, 1);
  const spool = db.prepare(`INSERT INTO spools (manufacturer, material, color, price, weight_g, remaining_g, status, emptied_at, purchase_date)
    VALUES ('Testmarke', ?, 'Schwarz', ?, 1000, ?, ?, ?, ?)`);
  spool.run('PLA', 20, 0, 'empty', TODAY, beforeMonths(8, 1));
  spool.run('PETG', 25, 700, 'opened', null, TODAY);
  db.prepare("INSERT INTO expenses (date, category, description, price) VALUES (?, 'Tools', 'Spatula', 7)").run(beforeMonths(1, 1));
}

/** Server with the seeded data and a signed-in owner. @returns {Promise<{ S: any, call: ReturnType<typeof client> }>} */
export async function seededOwner() {
  const data = tempDir('lh-compare-');
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  setupSchema(db);
  fill(db);
  db.close();
  const S = await startServer({ data }), call = client(S.H, { strictMode: true });
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  return { S, call };
}
