// german-all: allow legacy names (old MCP tool, input and answer names stay valid for one more version, read from layerholm/legacy/aliases-p5.tsv)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMcp } from '../../layerholm/lib/ai/mcp.js';
import { mcpAnswer } from './names-step-helpers.mjs';

const SPOOLS = [{ id: 1, manufacturer: 'eSun', material: 'PLA', color: 'rot', status: 'opened', remaining_g: 400, location: 'A1' },
  { id: 2, manufacturer: 'eSun', material: 'PLA', color: 'rot', status: 'empty' }];
/** @type {{ method: string, path: string, body?: any }[]} */
let seen = [];

/**
 * Send one JSON-RPC message to the MCP endpoint (stub of the internal API behind it).
 * @param {object} msg JSON-RPC message
 * @param {{ role?: string }} [me] user of the key
 * @returns {Promise<any>} parsed answer
 */
async function send(msg, me = { role: 'workshop' }) {
  /**
   * Stub of the internal API.
   * @param {any} _me user
   * @param {string} method HTTP method
   * @param {string} path path
   * @param {any} [body] body
   * @returns {Promise<{ status: number, body: any }>} answer
   */
  async function call(_me, method, path, body) {
    seen.push({ method, path, body });
    return { status: 200, body: path === 'spools' ? SPOOLS : method === 'POST' ? { id: 9 } : [] };
  }
  const mcp = createMcp({ featOn: () => true, apiUser: () => me, call, allowed: () => true });
  return mcpAnswer(mcp, msg);
}
/** JSON-RPC message that calls a tool. @param {string} name tool @param {any} args inputs @returns {object} message */
const callOf = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

test('tools/list shows only the new tool names', async () => {
  const names = (await send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools.map((/** @type {any} */ t) => t.name);
  assert.deepEqual(names, ['stock_search', 'stock_overview', 'printer_status', 'print_queue', 'recent_prints', 'shopping_list', 'shopping_list_add']);
  const OLD = ['lager_suchen', 'lager_uebersicht', 'drucker_status', 'warteschlange', 'drucke_letzte', 'einkaufszettel', 'einkaufszettel_hinzufuegen'];
  for (const old of OLD) assert.equal(names.includes(old), false, old);
});

test('tools/call: new name works, old name works and gives the same answer', async () => {
  const now = (await send(callOf('stock_search', { query: 'esun', include_empty: true }))).result.structuredContent;
  const old = (await send(callOf('lager_suchen', { query: 'esun', include_empty: true }))).result.structuredContent;
  assert.equal(now.count, 2);
  assert.deepEqual(old, now);
  const pairs = [['lager_uebersicht', 'stock_overview'], ['einkaufszettel', 'shopping_list'], ['warteschlange', 'print_queue'],
    ['drucke_letzte', 'recent_prints'], ['drucker_status', 'printer_status']];
  for (const [oldName, newName] of pairs) {
    assert.ok(!(await send(callOf(oldName, {}))).result.isError, oldName);
    assert.ok(!(await send(callOf(newName, {}))).result.isError, newName);
  }
});

test('tools/call: old inputs are taken, the new one wins when both come', async () => {
  const legacy = (await send(callOf('stock_search', { suche: 'esun', auch_leere: true }))).result.structuredContent;
  assert.equal(legacy.count, 2);
  const both = (await send(callOf('stock_search', { query: 'esun', include_empty: false, auch_leere: true }))).result.structuredContent;
  assert.equal(both.count, 1);
});

test('tools/call: the answer carries the old field names beside the new ones', async () => {
  const r = (await send(callOf('stock_search', { query: 'esun' }))).result.structuredContent;
  assert.equal(r.anzahl, 1);
  assert.equal(r.rollen[0].hersteller, 'eSun');
  assert.equal(r.rollen[0].lagerort, 'A1');
});

test('shopping_list_add: old tool name and old inputs write the same entry', async () => {
  seen = [];
  const r = await send(callOf('einkaufszettel_hinzufuegen', { hersteller: 'Polymaker', material: 'PETG', farbe: 'Grau', anzahl: 2, wunsch: true }));
  assert.ok(!r.result.isError);
  assert.deepEqual(seen[0].body, { kind: 'spool', manufacturer: 'Polymaker', material: 'PETG', color: 'Grau', qty: 2, wish: true });
});

test('an unknown name (also a prototype name) is refused as an unknown tool', async () => {
  for (const name of ['gibt_es_nicht', 'constructor', '__proto__', 'toString']) {
    const r = await send(callOf(name, {}));
    assert.equal(r.error.code, -32602, name);
  }
});
