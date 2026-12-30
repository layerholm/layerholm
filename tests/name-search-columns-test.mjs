// Every text column of the app database is either searched by the name search (lib/util/name-fields.js) or listed there with the reason why not.
// A new column in neither list turns this red: decide whether a person's name can end up in it.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, APP, APP_URL } from './helpers.mjs';

const { NAMED_FIELDS, EXEMPT_COLUMNS, ACCOUNT_NAME_COLUMNS, ACCOUNT_NAME_KEPT, PERSON_NAME_COLUMNS } = await import(`${APP_URL}/lib/util/name-fields.js`);
const exempt = new Set(Object.values(EXEMPT_COLUMNS).flatMap((list) => list.split(/\s+/).filter(Boolean)));
const named = new Set(NAMED_FIELDS.map((f) => `${f.table}.${f.column}`));

const s = await startServer({ keepData: true });
await s.stop();
const db = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => String(t.name));
/** Columns of a table with their type. @param {string} t @returns {Array<{ name: string, type: string }>} */
const columns = (t) => /** @type {any[]} */ (db.prepare(`PRAGMA table_info(${t})`).all());

const open = tables.flatMap((t) => columns(t).filter((c) => /TEXT|CHAR|^$/i.test(c.type)).map((c) => `${t}.${c.name}`))
  .filter((key) => !named.has(key) && !exempt.has(key) && !exempt.has(`${key.split('.')[0]}.*`));
ok(!open.length, `every text column is searched or exempt with a reason${open.length ? `: ${open.join(' ')}` : ''}`);

const present = new Set(tables.flatMap((t) => columns(t).map((c) => `${t}.${c.name}`)));
// tables that only appear when their feature first runs
const created = fs.readdirSync(path.join(APP, 'lib'), { recursive: true }).map(String).filter((f) => f.endsWith('.js'))
  .flatMap((f) => [...fs.readFileSync(path.join(APP, 'lib', f), 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]));
const lazy = [...new Set(created)].filter((t) => !tables.includes(t));
const uncovered = lazy.filter((t) => !exempt.has(`${t}.*`) && !NAMED_FIELDS.some((f) => f.table === t));
// source guard: such a table is not in a fresh database, its name can only come from the code
ok(!uncovered.length, `tables created later are covered too (${lazy.join(' ')})${uncovered.length ? `: missing ${uncovered.join(' ')}` : ''}`);

// a column that sounds like it holds a person's name says what deleting that person does with it
const classified = new Set([...ACCOUNT_NAME_COLUMNS, ...ACCOUNT_NAME_KEPT].map((c) => c.join('.')).concat(Object.keys(PERSON_NAME_COLUMNS),
  'wishes.appointment_by', 'wishes.wanted_by')); // no names: 'guest' or 'workshop', and a date
const personal = tables.flatMap((t) => columns(t).map((c) => `${t}.${c.name}`)).filter((key) => /\.(user|user_name|by|person|quote_for|lent_to|designer)$|_by$/.test(key));
const unsorted = personal.filter((key) => !classified.has(key) && !exempt.has(`${key.split('.')[0]}.*`));
ok(!unsorted.length, `every column with a person's name says how deleting works${unsorted.length ? `: ${unsorted.join(' ')}` : ''}`);
const known = [...named, ...[...exempt].filter((k) => !k.endsWith('.*'))];
const stale = known.filter((k) => tables.includes(k.split('.')[0]) && !present.has(k));
ok(!stale.length, `no entry for a column that does not exist${stale.length ? `: ${stale.join(' ')}` : ''}`);
const both = [...named].filter((k) => exempt.has(k));
ok(!both.length, `no column is in both lists${both.length ? `: ${both.join(' ')}` : ''}`);
const labels = NAMED_FIELDS.filter((f) => tables.includes(f.table) && !present.has(`${f.table}.${f.label}`)).map((f) => `${f.table}.${f.label}`);
ok(!labels.length, `every label column exists${labels.length ? `: ${labels.join(' ')}` : ''}`);
const notNull = NAMED_FIELDS.filter((f) => f.mode === 'clear' && columns(f.table).some((c) => c.name === f.column && /** @type {any} */ (c).notnull))
  .map((f) => `${f.table}.${f.column}`);
ok(!notNull.length, `no required column is emptied${notNull.length ? `: ${notNull.join(' ')}` : ''}`);
db.close();
fs.rmSync(s.data, { recursive: true, force: true });
