// Shared helper of the wish tests: in-memory database with the tables of the wish modules (createGatewayWishes adds the gateway columns).
import { DatabaseSync } from 'node:sqlite';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';

/** Discard the message. @returns {void} */
function nothing() { /* this check does not need the notification */ }
/** No gateway connected. @returns {null} */
function noGateway() { return null; }

/**
 * Database with guest Anna (number 7) and the tables of the wish modules.
 * @returns {any}
 */
export function wishDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, link TEXT, title TEXT, color TEXT, color_hex TEXT, material TEXT, qty INTEGER, note TEXT,
      purpose TEXT, more_colors TEXT, status TEXT, created_at TEXT, updated_at TEXT, wanted_by TEXT, guest_hint TEXT, seen INTEGER DEFAULT 0,
      guest_read_until INTEGER DEFAULT 0, workshop_read_until INTEGER DEFAULT 0, entered_by_workshop INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT, created_at TEXT);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, wish_id INTEGER, qty INTEGER DEFAULT 1, done INTEGER DEFAULT 0, wish_part_id INTEGER);
    CREATE TABLE wish_parts (id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id INTEGER NOT NULL, qty INTEGER NOT NULL DEFAULT 1, material TEXT, color TEXT, color_hex TEXT,
      done_qty INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, reprint INTEGER NOT NULL DEFAULT 0, given_up INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, material TEXT, color TEXT, color_hex TEXT, status TEXT, is_sample INTEGER DEFAULT 0);
    INSERT INTO users VALUES (7, 'Anna', 'guest');`);
  createGatewayWishes({ db, gateway: noGateway, notify: nothing, log: nothing }).onDeleted('zzzzzzzzzzzz');
  return db;
}

/**
 * Valid gateway wish with an empty history; fields can be overridden.
 * @param {string} ref
 * @param {Record<string, any>} [f] overridden fields of the wish
 * @returns {any}
 */
export function rawWish(ref, f = {}) {
  return { wish: { ref, account_id: 'k', ext_id: 7, name: 'Anna', title: 'Vase', link: null, colors: [{ name: 'Rot', hex: '#FF0000' }],
    material: 'PLA', quantity: 2, note: 'hi', purpose: null, catalog_answers: null, suggestion: null, catalog_version: 1, wanted_by: null, state: 'received', rev: 1,
    app_rev: 0, parts_done: 0, parts_total: 0, ...f }, messages: [] };
}
