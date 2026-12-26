// Varieties without case sensitivity at the real start (concept 01.12., F2): A database from before the switch with
// duplicate varieties ("Bambu PLA Rot" / "bambu pla rot") is merged at start – before that the start creates "Stand vorher" (previous state).
// Without duplicates no backup is made. Run: node tests/varieties-merge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { startServer, client, ok } from './helpers.mjs';

const OLD_SORTS = `CREATE TABLE sorts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT NOT NULL, material TEXT NOT NULL, color TEXT NOT NULL DEFAULT '',
    min_stock INTEGER, nozzle_temp TEXT, bed_temp TEXT, plate TEXT, flow_ratio TEXT, k_value TEXT,
    studio_profile TEXT, notes TEXT, UNIQUE (manufacturer, material, color))`;

/**
 * Reset sorts in the database to the old structure and fill it.
 * @param {string} dbFile
 * @param {string[][]} varieties [manufacturer, material, color, nozzle temperature]
 * @returns {void}
 */
function oldVarieties(dbFile, varieties) {
  const db = new DatabaseSync(dbFile);
  const columns = db.prepare('PRAGMA table_info(sorts)').all().map((c) => String(c.name)).filter((c) => !OLD_SORTS.includes(` ${c} `));
  db.exec(`DROP TABLE sorts; ${OLD_SORTS};`);
  for (const c of columns) db.exec(`ALTER TABLE sorts ADD COLUMN ${c}`);
  const inside = db.prepare('INSERT INTO sorts (manufacturer, material, color, nozzle_temp) VALUES (?, ?, ?, ?)');
  for (const s of varieties) inside.run(...s);
  db.close();
}

/**
 * "Stand vorher" (previous state) backups in the data folder.
 * @param {string} data
 * @returns {string[]}
 */
const before = (data) => (fs.existsSync(path.join(data, 'backups')) ? fs.readdirSync(path.join(data, 'backups')).filter((f) => f.startsWith('before-')) : []);

let s = await startServer({ keepData: true });
try {
  const dbFile = path.join(s.data, 'layerholm.db');
  // 1. without duplicates: switch without backup
  await s.stop();
  oldVarieties(dbFile, [['Bambu', 'PLA', 'Rot', '220'], ['Bambu', 'PLA', 'Blau', '']]);
  s = await s.restartServer();
  ok(before(s.data).length === 0, 'ohne Doppel-Sorten: keine Sicherung beim Start');
  await s.stop();
  let db = new DatabaseSync(dbFile);
  ok(/COLLATE NOCASE/.test(String(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'sorts'").get()?.sql)), 'Tabelle sorts ohne Groß-/Kleinschreibung');
  db.close();

  // 2. with duplicates: backup first, then a variety with filled-in values
  oldVarieties(dbFile, [['Bambu', 'PLA', 'Rot', ''], ['bambu', 'pla', 'rot', '230'], ['Bambu', 'PLA', 'Blau', '']]);
  s = await s.restartServer();
  const backups = before(s.data);
  ok(backups.length === 1, `mit Doppel-Sorten: „Stand vorher“ angelegt (${backups.join(', ')})`);
  ok(/Doppel-Sorte\(n\) ohne Groß-\/Kleinschreibung zusammengeführt/.test(s.log()), 'Start meldet das Zusammenführen');
  await s.stop();
  db = new DatabaseSync(dbFile);
  const rot = db.prepare("SELECT * FROM sorts WHERE manufacturer = 'BAMBU' AND material = 'pla' AND color = 'ROT'").all();
  ok(rot.length === 1 && rot[0].manufacturer === 'Bambu' && rot[0].nozzle_temp === '230', `eine Sorte „Bambu PLA Rot“, Temperatur übernommen (${JSON.stringify(rot)})`);
  ok(db.prepare('SELECT COUNT(*) n FROM sorts').get()?.n === 2, 'Blau bleibt eigene Sorte');
  const old = new DatabaseSync(path.join(s.data, 'backups', backups[0]), { readOnly: true });
  ok(old.prepare('SELECT COUNT(*) n FROM sorts').get()?.n === 3, 'die Sicherung enthält den Stand vor dem Zusammenführen');
  old.close();
  db.close();
  // 3. restore the backup with the duplicate varieties: works, the duplicates are merged again
  s = await s.restartServer();
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const rs = await call('POST', `backups/${encodeURIComponent(backups[0])}/restore`, {});
  ok(rs.status === 200, `ältere Sicherung mit Doppel-Sorten zurückgespielt (${rs.status} ${JSON.stringify(rs.body).slice(0, 120)})`);
  await s.stop();
  db = new DatabaseSync(dbFile);
  const after = db.prepare('SELECT manufacturer, material, color, nozzle_temp FROM sorts ORDER BY id').all().map((r) => ({ ...r }));
  ok(after.length === 2 && after[0].nozzle_temp === '230', `danach wieder eine Sorte „Bambu PLA Rot“ (${JSON.stringify(after)})`);
  db.close();
  const error = s.log().split('\n').filter((z) => /TypeError|ReferenceError|SyntaxError|SqliteError/.test(z));
  ok(!error.length, `keine Programmfehler im Log${error.length ? `: ${error.slice(0, 2).join(' | ')}` : ''}`);
} catch (err) { console.log('FEHLER', err.message); process.exitCode = 1; }
fs.rmSync(s.data, { recursive: true, force: true });
