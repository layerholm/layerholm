// The Telegram bot and its lists, each held against its source (f13c-9, f13c-10, f13c-11), no account names in /fehler (f13c-6) and the month of
// /kosten. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBot, botCommands, COMMAND_WORDS, GROUP_COMMANDS } from '../../layerholm/lib/bot/bot.js';
import { costsMonth, withoutNames, WISH_ICONS } from '../../layerholm/lib/bot/bot-workshop.js';
import { WISH_STATUS, WISH_OPEN_STATES } from '../../layerholm/lib/printing/print-wishes.js';

/** @type {string[]} */
let said = [];
const realFetch = globalThis.fetch;
/** The stand-in for every receiver. @param {any} url @param {any} options */
globalThis.fetch = async (url, options) => {
  said.push(String(JSON.parse(String(options.body)).text ?? ''));
  return Response.json({ ok: true, result: {} });
};
test.after(() => { globalThis.fetch = realFetch; });

const CFG = { tg_token: '1:abc', tg_chat: '42', tg_group: '-100' };

/** What the bot answers to a message. @param {string} text @param {{ group?: boolean, data?: Record<string, any> }} [opts] @returns {Promise<string>} */
async function ask(text, opts = {}) {
  said = [];
  const bot = createBot({ getConfig: () => CFG, getKi: () => ({}), data: /** @type {any} */ ({ spools: () => [], ...opts.data }) });
  await bot._handle(CFG, { chat: { id: opts.group ? -100 : 42 }, text });
  return said.join('\n');
}

test('every state of a wish is either listed by /wuensche with its icon or finished', () => {
  const finished = ['collected', 'rejected', 'withdrawn'];
  assert.deepEqual([...WISH_OPEN_STATES, ...finished].sort(), Object.keys(WISH_STATUS).sort());
  assert.deepEqual(Object.keys(WISH_ICONS).sort(), [...WISH_OPEN_STATES].sort());
});

const WORDS = new Map(COMMAND_WORDS.de.map(([id, word]) => [id, word]));

test('menu, words, group list and handlers name the same commands', async () => {
  const ids = botCommands().map(([id]) => id);
  assert.deepEqual([...WORDS.keys()].sort(), [...ids].sort());
  for (const id of GROUP_COMMANDS) assert.ok(ids.includes(id), id);
  for (const id of ids) assert.doesNotMatch(await ask(`/${WORDS.get(id)}`), /kenne ich nicht/, id);
});

test('the group hears only the commands that work there', async () => {
  const help = `/${WORDS.get('help')}`;
  const group = await ask(help, { group: true }), own = await ask(help);
  for (const [id] of botCommands()) {
    const word = WORDS.get(id);
    assert.ok(own.includes(`/${word}:`), `own chat: /${word}`);
    assert.equal(group.includes(`/${word}:`), GROUP_COMMANDS.has(id), `group: /${word}`);
  }
  assert.doesNotMatch(await ask('/nonsense', { group: true }), /Oder schreib eine Frage/);
});

test('without an AI there is no "one moment"; a mistyped command is not a question', async () => {
  for (const text of ['Wie viel PETG habe ich?', '/', '/123', '//help']) {
    const answer = await ask(text);
    assert.doesNotMatch(answer, /Moment/, text);
    assert.match(answer, text.startsWith('/') ? /kenne ich nicht/ : /keine KI eingerichtet/, text);
  }
  assert.doesNotMatch(await ask(`/${WORDS.get('help')}\nbitte`), /keine KI/);
});

test('/fehler names no account and nothing that was typed at the login', () => {
  const names = ['Anna Berg', 'chef'];
  assert.equal(withoutNames({ area: 'Anmeldung', text: 'Fehlgeschlagen: „geheim123“ von 10.0.0.1' }, names), 'Fehlgeschlagen: „…“ von 10.0.0.1');
  assert.equal(withoutNames({ area: 'Druck', text: 'Anna Berg hat „Vase“ gestartet, Chefsache' }, names), '… hat „Vase“ gestartet, Chefsache');
  assert.equal(withoutNames({ area: 'x', text: 'chef (chef): a.b' }, ['chef', 'a.b']), '… (…): …');
});

test('/kosten: month number checked, month names understood', () => {
  const now = new Date(2026, 11, 23);
  assert.equal(costsMonth('', now), '2026-12');
  assert.equal(costsMonth('2026-10', now), '2026-10');
  assert.equal(costsMonth('2026-13', now), null);
  assert.equal(costsMonth('2026-00', now), null);
  assert.equal(costsMonth('Dezember', now), '2026-12');
  assert.equal(costsMonth('März', now), '2026-03');
  assert.equal(costsMonth('Dezember', new Date(2027, 0, 5)), '2026-12');
  assert.equal(costsMonth('nonsense', now), null);
});
