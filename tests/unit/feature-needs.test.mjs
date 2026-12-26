// A switched-off feature is off on every way in: each bot command and MCP tool names its switch in ONE table (lib/core/feature-needs.js).
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { BOT_NEEDS, MCP_NEEDS, HA_NEEDS, HA_ALWAYS, METRICS_ALWAYS, haNeeds, offNotice } from '../../layerholm/lib/core/feature-needs.js';
import { FEATURES } from '../../layerholm/lib/core/features.js';
import { createBot, botCommands, COMMAND_WORDS } from '../../layerholm/lib/bot/bot.js';
import { createMcp } from '../../layerholm/lib/ai/mcp.js';
import { createMetrics } from '../../layerholm/lib/billing/metrics.js';
import { createTelegramButtons } from '../../layerholm/lib/core/extra-modules.js';

const OFF = /^Die Funktion „.+“ ist ausgeschaltet \(Einstellungen › Funktionen\)\.$/;
const CFG = { tg_token: '1:abc', tg_chat: '42', tg_group: '-100' };
const WORDS = new Map(COMMAND_WORDS.de.map(([id, word]) => [id, word]));
/** @type {Array<Record<string, any>>} */
let sent = [];
const realFetch = globalThis.fetch;
/** The stand-in for Telegram. @param {any} url @param {any} options */
globalThis.fetch = async (url, options) => {
  sent.push({ method: String(url).split('/').pop(), ...JSON.parse(String(options.body)) });
  return Response.json({ ok: true, result: {} });
};
test.after(() => { globalThis.fetch = realFetch; });

/** Every single switch the table of one surface names. @param {Record<string, any[]>} table @returns {string[]} */
const switches = (table) => [...new Set(Object.values(table).flat(2))];
/** A bot with these features off. @param {string[]} off @returns {ReturnType<typeof createBot>} */
const botWithout = (off) => createBot({ getConfig: () => CFG, getKi: () => ({}), data: /** @type {any} */ ({ spools: () => [], feat: (k) => !off.includes(k),
  /** Neither a file nor a mail may get through. */
  queueFile: () => { throw new Error('must not be queued'); }, mailJob: () => { throw new Error('must not be read'); } }) });
/** What the bot says to a message. @param {string[]} off @param {Record<string, any>} msg @returns {Promise<string>} */
async function ask(off, msg) {
  sent = [];
  await botWithout(off)._handle(CFG, { chat: { id: 42 }, ...msg });
  return sent.map((x) => x.text || '').join('\n').trim();
}

test('every bot command and every MCP tool has a row in the table, and every switch named there exists', () => {
  assert.deepEqual(Object.keys(BOT_NEEDS).sort(), botCommands().map(([id]) => id).sort());
  const mcp = createMcp({ featOn: () => true, apiUser: () => null, call: async () => ({ status: 200, body: [] }), allowed: () => true });
  assert.deepEqual(Object.keys(MCP_NEEDS).sort(), [...mcp.tools].sort());
  const known = new Set(FEATURES.map((f) => f.key));
  for (const key of [...switches(BOT_NEEDS), ...switches(MCP_NEEDS)]) assert.ok(known.has(key), key);
});

test('with its feature off a command answers with the one sentence; help and menu leave it out', async () => {
  for (const [id, needs] of Object.entries(BOT_NEEDS)) {
    for (const key of needs.flat()) {
      assert.match(await ask([key], { text: `/${WORDS.get(id)}` }), OFF, `${id} without ${key}`);
      assert.ok(!(await ask([key], { text: `/${WORDS.get('help')}` })).includes(`/${WORDS.get(id)}:`), `help without ${key}: ${id}`);
      sent = [];
      await botWithout([key])._setMenu('1:abc');
      assert.ok(!sent[0].commands.some((c) => c.command === WORDS.get(id)), `menu without ${key}: ${id}`);
    }
  }
});

test('a print file and an order mail are refused with the same sentence', async () => {
  const mail = { text: `Deine Bestellung\n${'x'.repeat(300)}\nSumme 12,50 €` };
  for (const key of ['tg_file', 'queue']) assert.match(await ask([key], { document: { file_name: 'a.gcode', file_id: 'f' } }), OFF, key);
  for (const key of ['order_mail', 'mail_share']) assert.match(await ask([key], mail), OFF, key);
});

/** JSON-RPC answer of the MCP endpoint. @param {string[]} off @param {string} method @param {object} [params] @returns {Promise<any>} */
async function rpc(off, method, params) {
  const shopping = [{ id: 1, material: 'PLA', wish: 0 }, { id: 2, material: 'PETG', wish: 1 }];
  const mcp = createMcp({ featOn: (k) => !off.includes(k), apiUser: () => ({ id: 1, role: 'workshop' }), allowed: () => true,
    call: async () => ({ status: 200, body: shopping }) });
  /** The request as the server sees it. */
  const req = Object.assign((async function* body() { yield JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }); }()), { method: 'POST', headers: {} });
  let out = '';
  /** Collects the answer. */
  await mcp.handle(req, { writeHead: () => {}, end: (x) => { out = x; } });
  return JSON.parse(out).result;
}

test('MCP: a switched-off tool is not listed and a call says why; the wish list leaves the shopping list', async () => {
  for (const [name, needs] of Object.entries(MCP_NEEDS)) {
    for (const key of needs.flat()) {
      const listed = (await rpc([key], 'tools/list')).tools.map((t) => t.name);
      assert.ok(!listed.includes(name), `${name} without ${key}`);
      const answer = await rpc([key], 'tools/call', { name, arguments: {} });
      assert.equal(answer.isError, true, name);
      assert.match(answer.content[0].text, OFF, name);
    }
  }
  const list = await rpc(['wishlist'], 'tools/call', { name: 'shopping_list', arguments: {} });
  assert.deepEqual(list.structuredContent.entries.map((x) => x.id), [1]);
  const add = await rpc(['wishlist'], 'tools/call', { name: 'shopping_list_add', arguments: { manufacturer: 'a', material: 'b', wish: true } });
  assert.match(add.content[0].text, /ist ausgeschaltet \(Einstellungen › Funktionen\)/);
});

test('Telegram buttons of a switched-off feature do nothing and say so', async () => {
  /** Whatever this touches must not happen. */
  const refuse = () => { throw new Error('must not run'); };
  const core = /** @type {any} */ ({ db: null, getRow: refuse, prTag: () => '', timelapse: null, HttpError: Error, bot: null, late: { functionAn: () => false },
    assist: { bookJob: refuse, ratePrint: refuse, switchPrinter: refuse } });
  createTelegramButtons(core);
  for (const data of ['b:1:good', 'r:1:good', 'tl:j1', 'on:p:1', 'off:p:1:anyway']) {
    const answer = await core.onBotButton(data);
    assert.match(answer.html, OFF, data);
    assert.equal(answer.done, false, data);
  }
});

test('the sentence names the switch as the settings list does', () => {
  assert.equal(offNotice(['queue'], () => false), 'Die Funktion „Warteschlange“ ist ausgeschaltet (Einstellungen › Funktionen).');
  assert.equal(offNotice(['queue'], () => true), null);
});

/** Ids of all sensors the source builds (the builders haStockEntities to haEntities), printer and slot numbers as 1. @returns {string[]} */
function sensorIds() {
  const source = fs.readFileSync(new URL('../../layerholm/lib/core/extra-modules.js', import.meta.url), 'utf8');
  const from = source.indexOf('function haStockEntities'), to = source.indexOf('const appVersion', from);
  const builders = source.slice(from, to);
  // source guard: sensors are read from the code, one that only some setups build must not slip through
  assert.ok(from > 0 && to > from && builders.includes('return haPublished(out, functionAn)'), 'every sensor leaves through haPublished');
  // source guard: sensors are read from the code, one that only some setups build must not slip through
  assert.equal(source.match(/function ha\w*Entit/g)?.length, builders.match(/function ha\w*Entit/g)?.length, 'a sensor builder outside the scanned part');
  const ids = [...builders.matchAll(/\bid: (['`])(.+?)\1, name:/g)].map((m) => m[2].replace(/\$\{[^}]+\}/g, '1'));
  // source guard: sensors are read from the code, one that only some setups build must not slip through
  assert.equal(ids.length, builders.match(/\{ id: /g)?.length, 'a sensor whose id the scan cannot read');
  return ids;
}

test('every Home Assistant sensor hangs on a switch or is listed with the reason why it is always sent', () => {
  const ids = sensorIds();
  // source guard: sensors are read from the code, one that only some setups build must not slip through
  assert.deepEqual(ids.filter((id) => !haNeeds(id).length && !HA_ALWAYS[id]), [], 'sensor without a row in HA_NEEDS or HA_ALWAYS');
  // source guard: sensors are read from the code, one that only some setups build must not slip through
  assert.deepEqual(ids.filter((id) => haNeeds(id).length && HA_ALWAYS[id]), [], 'in both lists');
  // source guard: sensors are read from the code, one that only some setups build must not slip through
  assert.deepEqual(Object.keys(HA_ALWAYS).filter((id) => !ids.includes(id)), [], 'listed sensor that no longer exists');
  // source guard: sensors are read from the code, one that only some setups build must not slip through
  assert.deepEqual(HA_NEEDS.filter(([re]) => !ids.some((id) => re.test(id))).map(String), [], 'row without a sensor');
});

/** Metric names of one scrape with these features on; a made-up database answers every query with one row. @param {(k: string) => boolean} featOn */
function metricNames(featOn) {
  const row = { status: 'new', material: 'PLA', result: 'good', n: 1, g: 1, s: 1, c: 1 };
  const token = 'metrics-token-for-the-test';
  const metrics = createMetrics({ db: /** @type {any} */ ({ prepare: () => ({ all: () => [row], get: () => row }) }), featOn,
    getSettings: () => ({ metrics_token: crypto.createHash('sha256').update(token).digest('hex') }), version: '1', HttpError: Error,
    /** One made-up printer. */
    printers: () => [{ id: 1, name: 'A', model: 'X1C' }],
    /** It prints. */
    live: () => ({ print: { state: 'RUNNING', percent: 1, remaining_min: 1, nozzle: 1, bed: 1, layer: 1, total_layers: 2 } }), 
    /** Not used by a scrape. */
    send: () => {} });
  let body = '';
  /** Collects the answer. */
  metrics.handleScrape(/** @type {any} */ ({ method: 'GET', headers: { authorization: `Bearer ${token}` }, socket: { remoteAddress: '127.0.0.1' } }),
    /** The answer; only the body counts. */
    /** @type {any} */ ({ writeHead: () => {}, setHeader: () => {}, end: (x) => { body = x; } }), new URL('http://127.0.0.1/metrics'));
  return [...body.matchAll(/^# TYPE (\S+)/gm)].map((m) => m[1]);
}

test('with everything off the metrics carry only what is listed as always there', () => {
  assert.deepEqual(metricNames((k) => k === 'prometheus').sort(), Object.keys(METRICS_ALWAYS).sort());
  const all = metricNames(() => true);
  for (const name of ['layerholm_prints_total', 'layerholm_shopping_open', 'layerholm_queue_items', 'layerholm_printer_connected']) {
    assert.ok(all.includes(name), name);
  }
});
