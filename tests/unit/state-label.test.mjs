// F5: the German status word of a print is called `state_label` (it was `state_de`). Server answer, Telegram bot and MCP tool read the same name.
// A name changed on one side only gives the raw state (RUNNING) instead of the word ('druckt', printing) and turns a test red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../../layerholm/lib/printers/printer-state.js';
import { createBotWorkshopCommands } from '../../layerholm/lib/bot/bot-workshop.js';
import { createMcp } from '../../layerholm/lib/ai/mcp.js';

const CALL = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'printer_status', arguments: {} } };

/** Live state as the route printer/live builds it from a raw Bambu report. @returns {Record<string, any>} */
const liveOf = () => summarize({ print: { gcode_state: 'RUNNING', mc_percent: 42, mc_remaining_time: 30, subtask_name: 'Vase.3mf' } });

test('printer/live: the print carries state_label and no state_de', () => {
  const print = liveOf().print;
  assert.equal(print.state, 'RUNNING');
  assert.equal(print.state_label, 'druckt');
  assert.equal('state_de' in print, false);
});

test('Telegram /drucker reads state_label', () => {
  const live = { enabled: true, status: 'connected', nozzles: [], bed: null, chamber: null, print: liveOf().print, ams: [], hms: [] };
  const bot = createBotWorkshopCommands({ data: { live: () => live } });
  assert.match(bot.cmdPrinter(), /Drucker: druckt/);
});

test('MCP printer_status reads state_label', async () => {
  /** @type {(me: object, method: string, path: string) => Promise<{ status: number, body: any }>} */
  const call = async (me, method, path) => ({ status: 200,
    body: path === 'printer/list' ? [{ id: 1, name: 'P1', connected: true }] : liveOf() });
  const mcp = createMcp({ featOn: () => true, apiUser: () => ({ id: 1 }), call, allowed: () => true });
  /** Body of the request as a stream. @returns {AsyncGenerator<string>} */
  async function* body() { yield JSON.stringify(CALL); }
  const req = { method: 'POST', [Symbol.asyncIterator]: body };
  /** @type {{ code: number, text: string }} */
  const out = { code: 0, text: '' };
  /** @type {any} */
  const res = { writeHead(c) { out.code = c; }, end(t) { out.text = t; } };
  await mcp.handle(req, res);
  const printer = JSON.parse(out.text).result.structuredContent.printers[0];
  assert.equal(printer.state, 'druckt');
  assert.equal(printer.print.state, 'druckt');
});
