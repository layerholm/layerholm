// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Die Layerholm-Autoren. Additional terms and origin: see the file NOTICE.
// Data from before the beta (before v2026.12.26). This version no longer converts them: v2026.12.29 does. Here they are only recognised, and then
// nothing is changed or deleted: the server shows one notice instead of the app (never an empty app), the installers stop before they swap
// anything, a restore is refused. Only node builtins: the installers also run this file on its own.
//   node lib/core/legacy/pre-beta.js <data folder>    exit 4 and the notice when the folder holds such data, otherwise exit 0
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

/** The notice for the user, everywhere the same words */
export const PRE_BETA_TEXT = 'Diese Daten stammen aus einer Version vor dem 26.12.2026. Spiele sie zuerst in v2026.12.29 ein und aktualisiere dann.';
/** user_version of the database in every version since the beta */
export const BETA_SCHEMA = 23;
/** Exit code of the command line check when such data are there */
export const PRE_BETA_EXIT = 4;
/** Folders of the data folder before the beta; they count only when there is no database (v2026.12.26 and later rename them at start) */
const OLD_FOLDERS = ['kaufbelege', 'bibliothek', 'zeitraffer', 'fotos', 'archiv', 'wunsch-fotos'];
/** Names of the copy of the database in a Home Assistant backup: since the beta, and before */
const HA_COPY = 'ha-backup.db', HA_COPY_BEFORE = 'ha-sicherung.db';
const LOCK_WAIT_MS = 10000;
const FINE = 200, UNAVAILABLE = 503, CONFLICT = 409;

/**
 * Is this a database of the app from before the beta (tables, but an older user_version)? A missing, broken or unreadable file is not:
 * the normal start handles that.
 * @param {string} file database file
 * @returns {boolean}
 */
export function databaseBeforeBeta(file) {
  if (!fs.existsSync(file)) return false;
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.exec(`PRAGMA busy_timeout = ${LOCK_WAIT_MS}`);
    const tables = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get();
    return Number(tables?.n) > 0 && Number(db.prepare('PRAGMA user_version').get()?.user_version) < BETA_SCHEMA;
  } catch { return false; /* broken or locked: the normal start says so */ } finally { db?.close(); }
}

/**
 * Refuse to restore a database from before the beta.
 * @param {string} file database to restore
 * @param {new (status: number, message: string) => Error} HttpError
 * @returns {void}
 * @throws {Error} HttpError 409 with the notice
 */
export function beforeBetaRefuse(file, HttpError) {
  if (databaseBeforeBeta(file)) throw new HttpError(CONFLICT, PRE_BETA_TEXT);
}

/** Is it a folder with something in it? @param {string} folder @returns {boolean} */
function filled(folder) {
  try { return fs.readdirSync(folder).length > 0; } catch { return false; /* missing or not a folder */ }
}

/**
 * What in the data folder comes from before the beta.
 * @param {string} dataDir data folder
 * @returns {string|null} path of the find, null when there is none
 */
export function preBetaFind(dataDir) {
  /** @param {string} name @returns {string} */
  const at = (name) => path.join(dataDir, name);
  if (fs.existsSync(at('layerholm.db'))) return databaseBeforeBeta(at('layerholm.db')) ? at('layerholm.db') : null;
  if (fs.existsSync(at(HA_COPY))) return databaseBeforeBeta(at(HA_COPY)) ? at(HA_COPY) : null;
  if (fs.existsSync(at(HA_COPY_BEFORE))) return at(HA_COPY_BEFORE);
  const folder = OLD_FOLDERS.find((name) => filled(at(name)));
  return folder ? at(folder) : null;
}

/** The page that stands in for the whole app. */
const PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Layerholm</title><style>:root{color-scheme:light dark}body{font:1.1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem}</style></head>
<body><h1>Layerholm</h1><p>${PRE_BETA_TEXT}</p><p>Layerholm hat nichts verändert.</p></body></html>`;

/**
 * Answer of the notice server: the page, JSON for the API, and a good health check (a watchdog would only restart it again and again).
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @returns {void}
 */
function noticeAnswer(req, res) {
  const url = String(req.url);
  const [status, type, body] = /\/health(\?|$)/.test(url) ? [FINE, 'application/json', '{"ok":true,"notice":"pre-beta"}']
    : url.includes('/api/') ? [UNAVAILABLE, 'application/json', JSON.stringify({ error: PRE_BETA_TEXT })] : [UNAVAILABLE, 'text/html', PAGE];
  res.writeHead(Number(status), { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
  res.end(body);
}

/**
 * Serve the notice instead of the app. Never returns: the process stays until it is stopped.
 * @param {{ found: string, port: number, hosts: string[] }} where found = what was recognised (log only)
 * @returns {Promise<never>}
 */
export function preBetaStop({ found, port, hosts }) {
  console.error(`FEHLER: ${PRE_BETA_TEXT} Layerholm hat nichts verändert. Gefunden: ${found}`);
  for (const host of hosts) http.createServer(noticeAnswer).on('error', (e) => console.error(`Hinweisseite auf ${host}:${port}: ${String(e)}`)).listen(port, host);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(0));
  return new Promise(() => {});
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (preBetaFind(path.resolve(process.argv[2] || '.'))) { console.log(PRE_BETA_TEXT); process.exitCode = PRE_BETA_EXIT; }
}
