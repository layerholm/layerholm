// Shared by the tests of the stored-name steps (names-j1, receipt-archive-legacy, ai-notify-legacy) and the MCP tests (mcp-names, mcp-alias).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * A database with the settings table and some rows.
 * @param {Record<string, string>} rows key → stored text
 * @returns {DatabaseSync}
 */
export function dbWith(rows) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  for (const [k, v] of Object.entries(rows)) db.prepare('INSERT INTO settings VALUES (?, ?)').run(k, v);
  return db;
}

/**
 * All settings of a database.
 * @param {DatabaseSync} db
 * @returns {Record<string, string>} key → stored text
 */
export function allSettings(db) {
  const rows = /** @type {{ key: string, value: string }[]} */ (db.prepare('SELECT key, value FROM settings ORDER BY key').all());
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/**
 * Send one JSON-RPC message to an MCP endpoint without a network (request as a stream, answer collected).
 * @param {{ handle: (req: any, res: any) => Promise<void> }} mcp
 * @param {object} msg JSON-RPC message
 * @returns {Promise<any>} parsed answer
 */
export async function mcpAnswer(mcp, msg) {
  /** Body of the request as a stream. @returns {AsyncGenerator<string>} */
  async function* body() { yield JSON.stringify(msg); }
  const req = { method: 'POST', [Symbol.asyncIterator]: body };
  /** @type {{ text: string }} */
  const out = { text: '' };
  /** @type {any} */
  const res = { writeHead() { out.text = ''; }, end(/** @type {string} */ t) { out.text = t; } };
  await mcp.handle(req, res);
  return JSON.parse(out.text);
}

/**
 * Log function that says nothing (the migration reports go nowhere in a test).
 * @returns {void}
 */
export const noLog = () => {};
