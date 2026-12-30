// Buttons under the "finished" message, tapped in an invented Telegram: booking once, a stranger's tap, a switched-off feature; then a print file for the bot.
import fs from 'node:fs';
import { ok, waitUntil } from './helpers.mjs';
import { printWorld } from './print-world.mjs';

const { LOG, calls, message, question, printer, gcode, srv, s, call, inDb, spool, connect } = await printWorld({ NO_BOT: '' });
let updateNo = 0;
/** Tap a button in the chat `chat`; returns the answer Telegram shows. @param {string} data @param {number} [chat] @returns {Promise<string>} */
async function tap(data, chat = 42) {
  const before = calls().filter((c) => c.method === 'answerCallbackQuery').length;
  const update = { update_id: ++updateNo, callback_query: { id: `q${updateNo}`, data, message: { message_id: 1, chat: { id: chat } } } };
  fs.appendFileSync(`${LOG}.in`, `${JSON.stringify(update)}\n`);
  await waitUntil(() => calls().filter((c) => c.method === 'answerCallbackQuery').length > before, 20000);
  return calls().filter((c) => c.method === 'answerCallbackQuery')[before]?.fields.text || '';
}
/** Prints booked so far. @returns {number} */
const booked = () => inDb((db) => db.prepare('SELECT COUNT(*) AS n FROM prints').get().n);
try {
  await connect({ printing: true });
  await spool({});
  printer.file = 'Clip.gcode';
  printer.state = 'printing';
  await waitUntil(() => inDb((db) => db.prepare('SELECT 1 FROM printer_jobs').get()), 40000);
  printer.state = 'complete';
  const done = await question('Clip');
  const data = done.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data || '';
  ok(/^b:\d+:good$/.test(data), `the message carries the booking button (${data})`);
  ok((await tap(data, 7)) === 'Nicht erlaubt' && booked() === 0, 'a tap from a foreign chat books nothing');
  await call('PUT', 'settings', { ui: { features: { printing: false } } });
  ok((await tap(data)).includes('ist ausgeschaltet') && booked() === 0, 'with printing off the button says so and books nothing');
  await call('PUT', 'settings', { ui: { features: { printing: true } } });
  const first = await tap(data);
  ok(booked() === 1 && /Gebucht/.test(first), `the tap books the print (${first})`);
  ok(calls().some((c) => c.method === 'editMessageReplyMarkup'), 'the buttons disappear');
  const second = await tap(data);
  ok(booked() === 1, `a second tap books nothing more (${second})`);

  // a sliced file sent to the bot lands in the queue
  fs.writeFileSync(`${LOG}.file`, gcode);
  const document = { file_name: 'Halter.gcode', file_id: 'f1', file_size: gcode.length };
  fs.appendFileSync(`${LOG}.in`, `${JSON.stringify({ update_id: ++updateNo, message: { date: Math.round(Date.now() / 1000), chat: { id: 42, type: 'private' }, document } })}\n`);
  ok((await message('liegt in der Warteschlange')).text.includes('Halter'), 'the bot confirms the file');
  const queued = (await call('GET', 'planned')).body;
  ok(JSON.stringify(queued).includes('Halter'), 'the queue of the app holds it');
} finally {
  await s.stop();
  srv.close();
}
