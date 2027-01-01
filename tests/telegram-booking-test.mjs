// Booking consumption by chat (feature "tg_booking"): sentence → question with the remainder → "Buchen" → "Rückgängig", with the real app
// and an invented Telegram. Off by default, only in the own chat, one button books once, everything else stays search and question.
import fs from 'node:fs';
import { ok, waitUntil } from './helpers.mjs';
import { printWorld } from './print-world.mjs';

const { LOG, calls, srv, s, call, inDb, spool, connect } = await printWorld({ NO_BOT: '' });
let updateNo = 0;
/** Hand an update to the bot. @param {object} update */
const push = (update) => fs.appendFileSync(`${LOG}.in`, `${JSON.stringify({ update_id: ++updateNo, ...update })}\n`);
/** Messages sent so far. @returns {any[]} */
const messages = () => calls().filter((c) => c.method === 'sendMessage').map((c) => c.fields);
/** Write to the bot; returns its next message. @param {string} text @param {{ chat?: number, from?: number }} [who] @returns {Promise<any>} */
async function say(text, { chat = 42, from = chat } = {}) {
  const before = messages().length;
  push({ message: { date: Math.round(Date.now() / 1000), chat: { id: chat, type: chat < 0 ? 'group' : 'private' }, from: { id: from }, text } });
  await waitUntil(() => messages().length > before, 20000);
  return messages()[before] || { text: '' };
}
/** Tap a button; returns the short answer and the message that follows. @param {string} data @param {{ chat?: number, from?: number, reply?: boolean }} [who] */
async function tap(data, { chat = 42, from = chat, reply = true } = {}) {
  /** Short answers to taps so far. */
  const answers = () => calls().filter((c) => c.method === 'answerCallbackQuery');
  const before = answers().length, sent = messages().length;
  push({ callback_query: { id: `q${updateNo}`, data, from: { id: from }, message: { message_id: 1, chat: { id: chat } } } });
  await waitUntil(() => answers().length > before && (!reply || messages().length > sent), 20000);
  return { answer: answers()[before]?.fields.text || '', message: messages()[sent] || { text: '' } };
}
/** Button data by the start of its label. @param {any} message @param {string} label @returns {string} */
const button = (message, label) => message.reply_markup?.inline_keyboard?.flat().find((b) => b.text.includes(label))?.callback_data || '';
/** A spool row. @param {number} id */
const row = (id) => inDb((db) => db.prepare('SELECT status, remaining_g, ams_unit_id, location FROM spools WHERE id = ?').get(id));
/** Usage log of a spool. @param {number} id */
const lines = (id) => inDb((db) => db.prepare("SELECT delta_g, source FROM usage_log WHERE spool_id = ? AND source <> 'opened' ORDER BY id").all(id));
/** Change log entries of the bot. */
const logged = () => inDb((db) => db.prepare("SELECT COUNT(*) AS n FROM app_log WHERE user = 'Telegram'").get().n);

try {
  await connect({ printing: true });
  const black = await spool({ color: 'Schwarz', remaining_g: 600, location: 'Regal A' });
  const white = await spool({ color: 'Weiß', remaining_g: 30 });

  const off = await say('verbrauch 40 schwarz pla');
  ok(!off.reply_markup && !off.text.includes('abbuchen'), `switched off by default: the sentence runs as before (${off.text})`);
  ok(row(black).remaining_g === 600, 'and nothing is booked');
  ok(!(await say('/hilfe')).text.includes('Verbrauch buchen'), 'the help says nothing about booking while it is off');
  await call('PUT', 'settings', { ui: { features: { tg_booking: true } } });
  ok((await say('/hilfe')).text.includes('Verbrauch buchen'), 'the help names it when it is on');

  const ask = await say('40 g vom schwarzen PLA');
  ok(ask.text.includes('Schwarz') && ask.text.includes('Regal A') && ask.text.includes('600 g → <b>560 g'), `name, place and remainder before and after (${ask.text})`);
  ok(row(black).remaining_g === 600, 'the question alone books nothing');
  const yes = button(ask, 'Buchen');
  ok((await tap(yes, { from: 7, reply: false })).answer === 'Nicht erlaubt' && row(black).remaining_g === 600, 'somebody else tapping books nothing');
  ok((await tap(yes, { chat: -100, reply: false })).answer === 'Nicht erlaubt', 'a tap from another chat books nothing');
  const done = await tap(yes);
  ok(row(black).remaining_g === 560 && done.message.text.includes('560 g'), `"Buchen" books (${done.message.text})`);
  ok(JSON.stringify(lines(black)) === JSON.stringify([{ delta_g: -40, source: 'manual' }]), `one line in the usage log, as in the app (${JSON.stringify(lines(black))})`);
  ok(logged() === 1, 'and one in the change log');
  const again = await tap(yes);
  ok(row(black).remaining_g === 560 && again.answer.includes('Schon gebucht'), `a second tap books nothing (${again.answer})`);
  const undo = button(done.message, 'Rückgängig');
  const back = await tap(undo);
  ok(row(black).remaining_g === 600 && back.message.text.includes('600 g'), `"Rückgängig" restores the remainder (${back.message.text})`);
  ok(lines(black).length === 0, 'and the usage log');
  await tap(undo);
  ok(row(black).remaining_g === 600, 'a second "Rückgängig" changes nothing');
  ok((await tap(yes)).answer.includes('alt') && row(black).remaining_g === 600, 'the old "Buchen" button stays dead');
  ok((await tap('bk:000000000000:ok')).answer.includes('alt'), 'a button from before a restart books nothing');

  const stale = await say('verbrauch 100 rolle ' + black);
  await call('PUT', `spools/${black}`, { remaining_g: 500 });
  const renewed = await tap(button(stale, 'Buchen'));
  ok(row(black).remaining_g === 500 && renewed.message.text.includes('500 g → <b>400 g'), `changed meanwhile: it asks again with the new figures (${renewed.message.text})`);
  const cancelled = await tap(button(renewed.message, 'Abbrechen'));
  ok(row(black).remaining_g === 500 && cancelled.answer.includes('nichts gebucht'), 'cancel books nothing');

  const clear = [['verbrauch 40 weiß pla', 'nur noch 30 g'], ['-40 g vom schwarzen pla', 'unter 0 g'], ['verbrauch 0 schwarz', '0 g buche ich nicht'],
    ['verbrauch 999999999 pla', 'So viel passt'], ['verbrauch 2026-10', 'So verstehe ich'], ['verbrauch 40 rolle 999', 'Keine Rolle'],
    ['40 g vom grünen PETG', 'Keine Rolle'], ['verbrauch 40', 'Von welcher Rolle']];
  for (const [text, part] of clear) {
    const answer = await say(text);
    ok(answer.text.includes(part) && !answer.reply_markup, `„${text}“: ${part} (${answer.text})`);
  }
  ok((await say('verbrauch 0,5 kg schwarz pla')).text.includes('500 g → <b>0 g'), 'comma and kg');
  ok((await say('schwarz pla')).text.includes('1 Rolle zu'), 'the search stays the search');
  ok(!(await say('Reicht 40 g vom schwarzen PLA?')).reply_markup, 'a question books nothing');
  ok((await say('/rolle schwarz')).text.includes('1 Rolle zu'), 'commands stay');

  const empty = await say(`verbrauch 30 rolle ${white}`);
  ok(empty.text.includes('danach leer'), 'the last grams: it says the roll will be empty');
  const emptied = await tap(button(empty, 'Buchen'));
  ok(row(white).status === 'empty' && emptied.message.text.includes('leer'), 'booked to zero the roll counts as used up, as in the app');
  ok((await say(`verbrauch 1 rolle ${white}`)).text.includes('schon leer'), 'an empty roll says so');
  await tap(button(emptied.message, 'Rückgängig'));
  ok(row(white).status === 'opened' && row(white).remaining_g === 30, `undo brings the used up roll back (${JSON.stringify(row(white))})`);

  for (let i = 0; i < 7; i++) await spool({ color: 'Schwarz', remaining_g: 800, location: `Fach ${i}` });
  const many = await say('verbrauch 50 schwarz pla');
  ok(many.reply_markup?.inline_keyboard.length === 6 && many.text.includes('und 2 weitere'), `at most six to choose from (${many.text})`);
  const picked = await tap(many.reply_markup.inline_keyboard[0][0].callback_data);
  ok(picked.message.text.includes('abbuchen?'), 'the chosen roll is asked before booking');
  const before = inDb((db) => db.prepare('SELECT TOTAL(remaining_g) AS g FROM spools').get().g);
  await tap(button(picked.message, 'Buchen'));
  ok(inDb((db) => db.prepare('SELECT TOTAL(remaining_g) AS g FROM spools').get().g) === before - 50, 'exactly one roll is booked');

  await call('PUT', 'settings', { ui: { features: { tg_booking: false } } });
  const late = await say('verbrauch 40 rolle ' + black);
  ok(!late.reply_markup, 'switched off again: no question');
  ok((await tap(yes, { reply: false })).answer.includes('ausgeschaltet'), 'and an old button says so');
  await call('PUT', 'settings', { ui: { features: { tg_booking: true, tg_group: true } } });
  await call('PUT', 'notify/config', { tg_chat: '-100' });
  ok((await say('verbrauch 40 rolle ' + black, { chat: -100, from: 7 })).text.includes('eigenen Chat'), 'a group as main chat: no booking by readers');
} finally {
  await s.stop();
  srv.close();
}
