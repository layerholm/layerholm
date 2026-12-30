// "Rückgängig" while others book in between (audit run 19, p19c points 15 and 16): a print from the invented printer booked by a tap in the
// invented Telegram, and a remainder weighed with the invented scale.
import fs from 'node:fs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { printWorld } from './print-world.mjs';

const { calls, question, printer, s, call, inDb, spool, connect, LOG } = await printWorld({ NO_BOT: '' });
/** @param {number} id */
const stored = async (id) => (await call('GET', `spools/${id}`)).body;
/** A change as the app sends it for "Rückgängig". @param {number} id @param {object} body */
const change = async (id, body) => (await call('PUT', `spools/${id}`, { ...body, _undo: true })).body.undo;
/** @param {any[]} items */
const undo = async (items) => (await call('POST', 'spools/undo', { items })).body;

/** Let the printer finish `file` and book it from the chat. @param {string} file */
async function printerBooks(file) {
  /** Jobs the app has seen on the printer. */
  const jobs = () =>inDb((db) => db.prepare('SELECT COUNT(*) AS n FROM printer_jobs').get().n), before = jobs();
  Object.assign(printer, { file, state: 'printing' });
  await waitUntil(() => jobs() > before, 40000);
  printer.state = 'complete';
  const data = (await question(file.replace('.gcode', ''))).reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data;
  const update = { update_id: before + 1, callback_query: { id: `q${before}`, data, message: { message_id: 1, chat: { id: 42 } } } };
  fs.appendFileSync(`${LOG}.in`, `${JSON.stringify(update)}\n`);
  await waitUntil(() => calls().some((c) => c.method === 'answerCallbackQuery' && /Gebucht/.test(c.fields.text)), 30000);
}

/** The printer books between "Angebrochen" and "Rückgängig"; the drying date still comes back. */
async function printBetween() {
  const id = await spool({ status: 'new' });
  const opened = await change(id, { status: 'opened' });
  const dried = await change(id, { dried_at: '2026-12-20' });
  await printerBooks('Clip.gcode');
  /** Print lines in the usage log of this spool. */
  const lines = () =>inDb((db) => db.prepare("SELECT COUNT(*) AS n FROM usage_log WHERE spool_id = ? AND source = 'print'").get(id).n);
  ok(lines() === 1, 'the tap booked the print from the printer on this spool');
  const done = await undo([...opened, ...dried]), now = await stored(id);
  ok(now.status === 'opened' && lines() === 1 && !now.dried_at && done.kept[0]?.why === 'changed', `after the print: ${now.status} ${now.remaining_g} g ${JSON.stringify(done)}`);
  return id;
}

/** The scale books between "Verbraucht" and "Rückgängig". @param {number} id */
async function weighingBetween(id) {
  await setFeatures(call, { scale: true });
  const key = (await call('GET', 'scale/config')).body.key;
  /** @param {number} grams */
  const weigh = (grams) => fetch(`${s.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key }, body: JSON.stringify({ grams }) });
  await weigh(700);
  await call('PUT', `spools/${id}`, { tare_g: 200 });
  const moved = await change(id, { location: 'Regal' });
  const emptied = await change(id, { status: 'empty' });
  await call('PUT', `spools/${id}`, { status: 'opened', remaining_g: 400 });
  await call('POST', 'scale/rest', { spool_id: id });
  await weigh(500);
  const nr = (await call('GET', 'scale/rest')).body.job?.result?.nr;
  const confirmed = await call('POST', 'scale/rest/confirm', { nr });
  ok(confirmed.status === 200 && (await stored(id)).remaining_g === 300, `the scale booked 300 g (${confirmed.status} ${(await stored(id)).remaining_g})`);
  const done = await undo([...emptied, ...moved]), now = await stored(id);
  ok(now.status === 'opened' && now.remaining_g === 300 && done.kept.length > 0, `the weighed remainder stays: ${now.status} ${now.remaining_g} g ${JSON.stringify(done)}`);
}

try {
  await connect({ printing: true, undo: true });
  await weighingBetween(await printBetween());
} finally {
  await s.stop();
}
process.exit(process.exitCode || 0);
