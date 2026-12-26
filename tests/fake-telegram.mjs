// Stand-in Telegram for tests of the messages: `node --import=<this file> server.js`. Every call of the Bot API is written as one JSON line
// into the file LAYERHOLM_FAKE_TG ({ method, fields }; a file field as { name, type, size }) and answered with ok. Periodic timers of a
// minute and longer run every LAYERHOLM_FAKE_TICK_MS, so that hourly and daily checks happen within a test (set the day with fake-clock.mjs).
// getUpdates hands out what the test appended to LAYERHOLM_FAKE_TG + '.in' (one update as JSON per line), else nothing after a short wait.
// getFile and the download answer with the content of the file LAYERHOLM_FAKE_TG + '.file'.
import fs from 'node:fs';

const TICK_MS = Number(process.env.LAYERHOLM_FAKE_TICK_MS || 0);
const MINUTE = 60000;
const realInterval = globalThis.setInterval;
if (TICK_MS) globalThis.setInterval = /** @type {any} */ ((fn, ms, ...args) => realInterval(fn, ms >= MINUTE ? TICK_MS : ms, ...args));
const realFetch = globalThis.fetch;
/** Fields of a request body. @param {any} body @returns {Record<string, unknown>} */
function fieldsOf(body) {
  if (!(body instanceof FormData)) return JSON.parse(String(body || '{}'));
  return Object.fromEntries([...body].map(([k, v]) => [k, typeof v === 'string' ? v : { name: v.name, type: v.type, size: v.size }]));
}
let taken = 0;
/** The updates the test has added since the last call. @returns {Promise<any[]>} */
async function updates() {
  const file = `${process.env.LAYERHOLM_FAKE_TG}.in`;
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  if (lines.length <= taken) await new Promise((r) => setTimeout(r, 200)); // a long poll: Telegram also answers only after a while
  const fresh = lines.slice(taken).map((l) => JSON.parse(l));
  taken = lines.length;
  return fresh;
}
/** Telegram answers from here, everything else as usual. @param {any} address @param {any} [options] @returns {Promise<Response>} */
globalThis.fetch = async (address, options) => {
  if (!String(address).startsWith('https://api.telegram.org/')) return realFetch(address, options);
  const method = String(address).split('/').pop();
  if (String(address).includes('/file/bot')) return new Response(fs.readFileSync(`${process.env.LAYERHOLM_FAKE_TG}.file`));
  if (method === 'getFile') return Response.json({ ok: true, result: { file_path: 'documents/file' } });
  if (method === 'getUpdates') return Response.json({ ok: true, result: await updates() });
  fs.appendFileSync(String(process.env.LAYERHOLM_FAKE_TG), `${JSON.stringify({ method, fields: fieldsOf(options?.body) })}\n`);
  return Response.json({ ok: true, result: { message_id: 1 } });
};
