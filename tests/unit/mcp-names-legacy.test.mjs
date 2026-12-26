// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// MCP tools and Home Assistant attributes: English field names; the old German names stay for one more version (answers carry both, old inputs are taken).
// The names are listed as strings (new → old) in lib/ai/mcp.js and lib/core/extra-modules.js; lib/util/old-names.js applies them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addOldNames, takeOldArgs } from '../../layerholm/lib/util/old-names.js';
import { createMcp } from '../../layerholm/lib/ai/mcp.js';
import { mcpAnswer } from './names-step-helpers.mjs';

/**
 * Call one MCP tool with the given inputs against a stub of the internal API.
 * @param {string} tool tool name
 * @param {Record<string, any>} args inputs
 * @param {(path: string) => any} data answers of the internal API by path
 * @returns {Promise<any>} structuredContent of the answer
 */
async function callTool(tool, args, data) {
  /**
   * Stub of the internal API.
   * @param {any} _me user
   * @param {string} _method HTTP method
   * @param {string} path path
   * @returns {Promise<{ status: number, body: any }>} answer
   */
  async function call(_me, _method, path) {
    return { status: 200, body: data(path) };
  }
  const mcp = createMcp({ featOn: () => true, apiUser: () => ({ id: 1 }), call, allowed: () => true });
  const msg = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } };
  return (await mcpAnswer(mcp, msg)).result.structuredContent;
}
const SPOOLS = [{ id: 1, manufacturer: 'eSun', material: 'PLA', color: 'rot', status: 'opened', remaining_g: 400, location: 'A1' },
  { id: 2, manufacturer: 'eSun', material: 'PLA', color: 'rot', status: 'empty' }];

test('stock_search: new names and the answer carries the old ones too', async () => {
  const r = await callTool('stock_search', { query: 'esun', include_empty: true }, () => SPOOLS);
  assert.equal(r.count, 2);
  assert.equal(r.spools[0].manufacturer, 'eSun');
  assert.equal(r.spools[0].location, 'A1');
  assert.ok('manufacturer' in r.spools[0] && Object.keys(r.spools[0]).length > 10, 'old names come beside the new ones');
});

test('addOldNames and takeOldArgs', () => {
  const o = addOldNames({ a: { b: 1 }, list: [{ b: 2 }] }, { b: 'old_b' });
  assert.deepEqual(o, { a: { b: 1, old_b: 1 }, list: [{ b: 2, old_b: 2 }] });
  const keep = addOldNames({ b: 1, old_b: 5 }, { b: 'old_b' });
  assert.equal(keep.old_b, 5, 'an existing key stays');
  /** @type {string[]} */
  const noted = [];
  assert.deepEqual(takeOldArgs({ old_b: 1, c: 2 }, { b: 'old_b' }, (old, now) => noted.push(`${old}>${now}`)), { b: 1, c: 2 });
  assert.deepEqual(noted, ['old_b>b']);
});
