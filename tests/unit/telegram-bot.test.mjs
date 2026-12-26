// Telegram: commands, printer list and photo at the end of a print

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBotWorkshopCommands } from '../../layerholm/lib/bot/bot-workshop.js';
import { commandId } from '../../layerholm/lib/bot/bot.js';
import { createAssistShared } from '../../layerholm/lib/bot/assist-shared.js';

// ---------- bot printers ----------
// Telegram /drucker names every active printer (short blocks) and shows a single one in detail. Control: before, only the main
// printer was answered, whatever else was running.

const RUNNING = { enabled: true, status: 'connected', print: { state: 'RUNNING', state_label: 'busy', title: 'Vase', percent: 40, remaining_min: 65 },
  bed: { cur: 60, tgt: 60 }, hms_info: [] };
const IDLE = { enabled: true, status: 'connected', print: null, bed: { cur: 20 }, hms_info: [{ code: '0300', text: 'Düse prüfen' }] };
const OFF = { enabled: false, status: 'off', print: null };
/** /drucker with these printers. @param {Array<[string, object]>} list @returns {string} */
const answer = (list) => createBotWorkshopCommands({ data: { live: () => list[0][1], printers: () => list.map(([name, live], i) => ({ id: i + 1, name, live })) } })
  .cmdPrinter();

test('zwei aktive Drucker: beide mit Name, Stand und Fortschritt, kurz', () => {
  const text = answer([['H2C', RUNNING], ['P1S <Keller>', IDLE], ['Alt', OFF]]);
  assert.match(text, /<b>H2C<\/b>: busy\nVase: <b>40 %<\/b>\nnoch 1 h 05 min/);
  assert.match(text, /<b>P1S &lt;Keller&gt;<\/b>: bereit\n⚠ Düse prüfen/);
  assert.doesNotMatch(text, /Alt|Bett/);
});

test('nur ein aktiver Drucker (auch wenn er nicht der erste ist): ausführlich wie bisher', () => {
  const text = answer([['Alt', OFF], ['H2C', RUNNING]]);
  assert.match(text, /^<b>Drucker: busy<\/b>/);
  assert.match(text, /Bett: 60\/60 °C/);
});

test('kein aktiver Drucker: Hinweis; nicht erreichbar steht mit Namen da', () => {
  assert.equal(answer([['Alt', OFF]]), 'Drucker-Verbindung ist ausgeschaltet.');
  assert.match(answer([['A', RUNNING], ['B', { enabled: true, status: 'error', print: null }]]), /<b>B<\/b>: \S/);
});

// ---------- bot words ----------
// Telegram commands: users type German words, the program works with English command ids (table COMMAND_WORDS in lib/bot/bot.js).

/** Word → command id for every word the bot understood before the English ids (menu words and alternative spellings). */
const BEFORE = {
  'hilfe': 'help', 'start': 'help', 'help': 'help', 'bestand': 'stock', 'rolle': 'spool', 'suche': 'spool', 'wo': 'spool', 'ams': 'ams', 'drucker': 'printer', 'status': 'printer',
  'bild': 'image', 'kamera': 'image', 'foto': 'image', 'angebote': 'offers', 'deals': 'offers', 'angebot': 'offers', 'warenkorb': 'cart', 'einkauf': 'cart',
  'einkaufszettel': 'cart', 'wunsch': 'wishlist', 'wunschzettel': 'wishlist', 'knapp': 'low', 'leer': 'low', 'kosten': 'costs', 'warteschlange': 'queue', 'queue': 'queue',
  'geplant': 'queue', 'wuensche': 'wishes', 'wünsche': 'wishes', 'kleinteile': 'small_parts', 'teile': 'small_parts', 'k': 'k', 'kwert': 'k', 'kalibrierung': 'k', 'flow': 'k',
  'deckel': 'lid', 'feuchte': 'humidity', 'luftfeuchte': 'humidity', 'wartung': 'maintenance', 'system': 'system', 'zustand': 'system', 'fehler': 'errors',
  'protokoll': 'errors', 'log': 'errors',
};

test('every German command word of the bot leads to its command id, capitals do not matter', () => {
  for (const [word, id] of Object.entries(BEFORE)) {
    assert.equal(commandId(word), id, word);
    assert.equal(commandId(word.toUpperCase()), id, `${word} in capitals`);
  }
});

test('an English command id or an unknown word is no command (as before: the internal names are not typed)', () => {
  for (const w of ['stock', 'cost', 'xyz', '', 'small_parts', 'printer']) assert.equal(commandId(w), '', w);
});

test('a language without a word list knows no command (no silent fall back to the German words)', () => {
  assert.equal(commandId('hilfe', 'xx'), '');
  assert.equal(commandId('help', 'xx'), '');
});

// ---------- photo replacement ----------
// Unit test: photo at the end of a print (lib/bot/assist-shared.js photo): if the camera does not answer, it is asked once more and
// then the last time-lapse image is taken (29.11.: H2C camera briefly unreachable at the end of a print → only preview image).

/**
 * Helper with a printer without a reachable camera.
 * @param {(pid: number) => Buffer|null} replacementImage
 */
const helper = (replacementImage) => createAssistShared({ db: null, getSettings: () => ({}), TZ: 'Europe/Berlin', printerConfig: () => ({ iface: 'bambu', ip: '' }),
  replacementImage, fotoPauseMs: 1 });

test('Kamera antwortet nicht: letztes Zeitraffer-Bild als Foto', async () => {
  const image = Buffer.from('zeitraffer');
  const questions = [];
  const photo = await helper((pid) => { questions.push(pid); return image; }).photo(7);
  assert.equal(photo, image);
  assert.deepEqual(questions, [7]);
});

test('Kamera antwortet nicht und kein Zeitraffer-Bild: null (dann nimmt die Meldung das Vorschaubild)', async () => {
  assert.equal(await helper(() => null).photo(1), null);
  assert.equal(await createAssistShared({ db: null, getSettings: () => ({}), printerConfig: () => ({}), fotoPauseMs: 1 }).photo(1), null, 'ohne Ersatz-Funktion');
});
