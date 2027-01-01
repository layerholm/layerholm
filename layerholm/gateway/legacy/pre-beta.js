// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Die Layerholm-Autoren. Additional terms and origin: see the file public/NOTICE.
// Data of the gateway from before the beta (before v2026.12.26). This version no longer converts them: v2026.12.29 does. Here they are only
// recognised, and then the gateway stops without writing anything. Counterpart of lib/core/legacy/pre-beta.js in the app (same notice).
// Recognised: a gateway.db with a schema below 6 or with German stored words (schema 6 before 26.12.2026), and, without a gateway.db, the old file names.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BASE_SCHEMA } from '../lib/db-schema.js';
import { keysFromWire9, valuesFromWire10 } from '../lib/sync-names.js';
import { JSON_KEYS, catalogMoved, jsonTextMoved, keysMoved } from '../lib/legacy/json-keys.js';

/** The notice for the user, the same words as in the app */
export const PRE_BETA_TEXT = 'Diese Daten stammen aus einer Version vor dem 26.12.2026. Spiele sie zuerst in v2026.12.29 ein und aktualisiere dann.';
/** Names in the data folder before the English ones; they count only when there is no gateway.db */
const OLD_NAMES = ['pforte.db', 'sync-schluessel.json', 'trennung.json', 'dateien'];
/** quota.key of kind 'hint' before the beta */
const OLD_HINTS = "'bremse', 'scan_fehler', 'bremse_konto', 'viel_abruf'";
const WAIT_TIME_MS = 5000;

/**
 * Every stored text that the versions before the beta wrote with German keys or words, each with the step that would translate it.
 * @type {ReadonlyArray<readonly [string, (doc: unknown) => unknown]>}
 */
const STORED = [
  ["SELECT value AS text FROM settings WHERE key = 'catalog'", (d) => catalogMoved(d, true)],
  ["SELECT value AS text FROM settings WHERE key = 'offer'", (d) => keysMoved(d, JSON_KEYS.offer, true)],
  ['SELECT proposal AS text FROM wishes WHERE proposal IS NOT NULL', (d) => keysMoved(d, JSON_KEYS.suggestion, true)],
  ['SELECT payload AS text FROM events', keysFromWire9],
];

/**
 * Does a database with schema 6 still hold German words?
 * @param {DatabaseSync} db
 * @returns {boolean}
 */
function germanWords(db) {
  if (db.prepare(`SELECT 1 FROM quota WHERE kind = 'hint' AND key IN (${OLD_HINTS})`).get()) return true;
  const level = db.prepare("SELECT value FROM settings WHERE key = 'protection'").get()?.value;
  if (level !== undefined && /** @type {{ protection: unknown }} */ (valuesFromWire10({ protection: level })).protection !== level) return true;
  return STORED.some(([sql, move]) => db.prepare(sql).all().some((row) => jsonTextMoved(row.text, move) !== null));
}

/**
 * Is this a gateway database from before the beta? A missing, broken or locked file is not: the normal start handles that.
 * @param {string} file database file
 * @returns {boolean}
 */
export function databaseBeforeBeta(file) {
  if (!fs.existsSync(file)) return false;
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.exec(`PRAGMA busy_timeout = ${WAIT_TIME_MS}`);
    const tables = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get();
    if (!Number(tables?.n)) return false;
    return Number(db.prepare('PRAGMA user_version').get()?.user_version) < BASE_SCHEMA || germanWords(db);
  } catch { return false; /* broken or locked: the normal start says so */ } finally { db?.close(); }
}

/**
 * Stop when the data folder of the gateway comes from before the beta. Nothing is written.
 * @param {string} dataFolder
 * @param {string} dbFile
 * @returns {void}
 * @throws {Error} with the notice
 */
export function preBetaRefuse(dataFolder, dbFile) {
  const old = !fs.existsSync(dbFile) && OLD_NAMES.some((name) => fs.existsSync(path.join(dataFolder, name)));
  if (old || databaseBeforeBeta(dbFile)) throw new Error(`${PRE_BETA_TEXT} Der Gast-Zugang hat nichts verändert.`);
}
