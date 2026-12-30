// An invented Moonraker printer and an invented Telegram around a running app, for the tests of the messages of a print run.
// `printer` (state, file) is set by the test; `gcode` needs 500 g of red PLA.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { startServer, client, tempDir, waitUntil, TESTS } from './helpers.mjs';
import { testGcode } from './fake-moonraker.mjs';

/** Set up account, Telegram and the printer, with these features on. @param {ReturnType<typeof client>} call @param {http.Server} srv */
function connector(call, srv) {
  /** @param {Record<string, boolean>} features */
  return async (features) => {
    await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
    await call('PUT', 'settings', { auto_book: 0, ui: { features } });
    await call('PUT', 'notify/config', { channel: 'telegram', tg_token: `123456:${'a'.repeat(30)}`, tg_chat: '42' });
    const added = (await call('POST', 'printers', { name: 'Voron', active: true })).body;
    await call('PUT', 'printer/config', { id: added.id, ip: `127.0.0.1:${/** @type {any} */ (srv.address()).port}`, iface: 'moonraker', enabled: true, model: 'VORON' });
    return added;
  };
}

/** The invented printer: `state` and `file` are set by the test. */
async function inventedPrinter() {
  const printer = { state: 'standby', file: '' };
  const gcode = testGcode(0.4).replace('filament used [g] = 12.5', 'filament used [g] = 500');
  const srv = http.createServer((req, res) => {
    const url = req.url || '';
    if (url.startsWith('/server/files/gcodes/')) return res.end(gcode);
    res.setHeader('content-type', 'application/json');
    const status = { print_stats: { state: printer.state, filename: printer.file, print_duration: 60 }, virtual_sdcard: { progress: 0.5 },
      extruder: { temperature: 25, target: 0 }, heater_bed: { temperature: 24, target: 0 } };
    if (url.startsWith('/printer/objects/list')) return res.end(JSON.stringify({ result: { objects: Object.keys(status) } }));
    if (url.startsWith('/printer/objects/query')) return res.end(JSON.stringify({ result: { status } }));
    return res.end(JSON.stringify({ result: {} }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));

  return { printer, gcode, srv };
}

/** Wait for a message with buttons: a roll with an unknown rest is announced before, without any. @param {(part: string) => any[]} sent */
const questionIn = (sent) => async (/** @type {string} */ part) => {
  /** The first with buttons. */
  const found = () => sent(part).find((f) => f.reply_markup);
  await waitUntil(() => !!found(), 40000);
  return found() || { text: '' };
};

/** Start both stand-ins and the app. @param {Record<string, string>} [env] for the app */
export async function printWorld(env = {}) {
  const LOG = path.join(tempDir('tg-'), 'telegram.jsonl');
  /** Calls Telegram got. @returns {Array<{ method: string, fields: any }>} */
  const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  /** Messages with `part` in the text. @param {string} part @returns {any[]} */
  const sent = (part) => calls().filter((c) => c.method === 'sendMessage' && c.fields.text.includes(part)).map((c) => c.fields);
  /** Wait for the n-th such message. @param {string} part @param {number} [n] @returns {Promise<any>} */
  const message = async (part, n = 1) => { await waitUntil(() => sent(part).length >= n, 40000); return sent(part)[n - 1] || { text: '' }; };

  // The invented printer: `state` and `file` are set by the test; every print file needs 500 g of red PLA
  const { printer, gcode, srv } = await inventedPrinter();
  const load = [`--import=${pathToFileURL(path.join(TESTS, 'fake-telegram.mjs')).href}`];
  const s = await startServer({ args: load, env: { LAYERHOLM_FAKE_TG: LOG, ...env } });
  const call = client(s.H);
  /** Run SQL on the app's database. @param {(db: DatabaseSync) => any} fn */
  function inDb(fn) {
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    try { return fn(db); } finally { db.close(); }
  }
  /** A red PLA spool of Acme. @param {object} more @returns {Promise<number>} id */
  const spool = async (more) => (await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', color_hex: '#FF0000', weight_g: 1000,
    price: 20, status: 'opened', ...more })).body.id;
  return { calls, message, question: questionIn(sent), printer, gcode, srv, s, call, inDb, spool, connect: connector(call, srv), LOG };
}
