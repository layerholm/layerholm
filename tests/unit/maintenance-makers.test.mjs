// Maintenance values of the printer makers: they shape new suggestions, existing tasks only change when somebody takes a value over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createMaintenance } from '../../layerholm/lib/core/maintenance.js';

/** Notifications are not part of these tests. @returns {void} */
const nothing = () => undefined;

/** Maintenance on a memory database with one printer of this model. @param {string} model */
function bench(model) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, model TEXT, ip TEXT, serial TEXT, active INTEGER); 
    CREATE TABLE prints (id INTEGER PRIMARY KEY, grams REAL, printer_id INTEGER, created_at TEXT, duration_s REAL, grams_total REAL, result TEXT, wear_maint REAL);
    CREATE TABLE parts (id INTEGER PRIMARY KEY, name TEXT, unit TEXT, stock REAL, min REAL);`);
  db.prepare('INSERT INTO printers (id, name, model, active) VALUES (1, ?, ?, 1)').run('Eins', model);
  let answer;
  const maintenance = createMaintenance(/** @type {any} */ ({ db, HttpError: class extends Error {}, today: () => '2026-12-30', clearNotify: nothing, notify: nothing,
    /** The answer of a request. @param {any} _res @param {number} _status @param {any} body */
    send: (_res, _status, body) => { answer = body; },
    /** The form of a request. @param {any} req */
    readBody: async (req) => req.body,
    /** One row. @param {string} table @param {number} id */
    getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) }));
  /** One API call. @param {string} method @param {string} path @param {object} [body] */
  const call = async (method, path, body) => { await maintenance.handle({ method, body }, {}, path.split('/')); return answer; };
  /** The tasks of the printer, by title. */
  const tasks = async () => new Map((await call('GET', 'maintenance'))[0].tasks.map((/** @type {any} */ t) => [t.title, t]));
  return { db, call, tasks };
}

test('suggestions for a Prusa MK4 carry the maker values and say so, the rest stays a guide value', async () => {
  const w = bench('MK4');
  await w.call('POST', 'maintenance/suggest', { printer_id: 1 });
  const tasks = await w.tasks();
  const guides = tasks.get('Führungen reinigen und schmieren (X/Y)'), belt = tasks.get('Riemenspannung prüfen');
  assert.deepEqual([guides.every_hours, guides.every_days, guides.source], [200, null, 'maker']);
  assert.deepEqual([belt.every_hours, belt.every_days, belt.source], [200, null, 'maker']);
  assert.match(guides.maker.url, /^https:\/\/help\.prusa3d\.com\/article\//);
  assert.equal(tasks.get('Elektronik: Steckverbinder prüfen').every_hours, 600);
  assert.equal(tasks.get('Bauplatte reinigen (Spüli, warmes Wasser)').source, 'guide');
  assert.match(tasks.get('Z-Spindeln reinigen (nicht schmieren)').maker.note, /nicht schmieren/);
  assert.equal(tasks.has('Z-Spindeln reinigen und fetten'), false, 'Prusa says: no grease on the Z rods');
  assert.equal((await w.call('POST', 'maintenance/suggest', { printer_id: 1 })).added, 0);
});

test('a Bambu printer keeps the guide values: no maker value, no electronics task', async () => {
  const w = bench('P1S');
  await w.call('POST', 'maintenance/suggest', { printer_id: 1 });
  const tasks = await w.tasks();
  assert.ok([...tasks.values()].every((t) => t.maker === null && t.source === 'guide'));
  assert.equal(tasks.has('Elektronik: Steckverbinder prüfen'), false);
});

test('an existing plan stays as it is until the maker value is taken over, the counter stays', async () => {
  const w = bench('MK4');
  await w.call('POST', 'maintenance', { printer_id: 1, title: 'Riemenspannung prüfen', every_days: 90 });
  await w.call('POST', 'maintenance', { printer_id: 1, title: 'Z-Spindeln reinigen und fetten', every_hours: 1000, every_days: 180 });
  await w.call('POST', 'maintenance', { printer_id: 1, title: 'Führungen reinigen und schmieren (X/Y)', every_hours: 123 });
  assert.equal((await w.call('POST', 'maintenance/suggest', { printer_id: 1 })).added > 0, true);
  let tasks = await w.tasks();
  assert.equal([...tasks.keys()].filter((t) => t.startsWith('Z-Spindeln')).length, 1, 'the old spindle task counts, no second one');
  const belt = tasks.get('Riemenspannung prüfen');
  assert.deepEqual([belt.every_days, belt.every_hours, belt.source], [90, null, 'guide']);
  assert.equal(tasks.get('Führungen reinigen und schmieren (X/Y)').source, 'own');
  assert.equal(tasks.get('Führungen reinigen und schmieren (X/Y)').every_hours, 123);
  w.db.prepare('INSERT INTO prints (printer_id, duration_s, grams) VALUES (1, 36000, 10)').run();
  await w.call('PUT', `maintenance/${belt.id}`, belt.maker.every);
  tasks = await w.tasks();
  const taken = tasks.get('Riemenspannung prüfen');
  assert.deepEqual([taken.every_days, taken.every_hours, taken.source, taken.since_hours], [null, 200, 'maker', 10]);
});
