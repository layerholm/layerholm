// Telegram bot: answer commands (/bestand, /drucker …) and free-form questions (AI).
// The server fetches new messages itself (long polling) – no external access needs to be opened.
// Only replies to the registered chat (and to a group registered by the owner).
// Layout:
//   bot-telegram.js   calls to the Telegram API
//   bot-stock.js      commands for stock, spools, AMS, small parts …
//   bot-booking.js   booking consumption by chat (the sentence is read in bot-booking-text.js)
//   bot-workshop.js  commands for printers, purchasing, costs, maintenance, system …
//   bot-ai.js         free-form questions to the AI
//   bot.js            accepts and dispatches messages, buttons, polling loop
import { escHtml, sleep } from '../util/util.js';
import { telegramCall, telegramOptional, reply, sendPhoto, sendVideo, downloadFile } from './bot-telegram.js';
import { createBotStockCommands } from './bot-stock.js';
import { createBotWorkshopCommands, zoneTime } from './bot-workshop.js';
import { createBotAi } from './bot-ai.js';
import { createBotBooking, keyboardOf } from './bot-booking.js';
import { namesStock } from './bot-format.js';
import { multicolorText } from '../core/terms.js';
import { BOT_NEEDS, BOT_INPUT_NEEDS, needsMet, offNotice } from '../core/feature-needs.js';
import { cutText } from '../../shared/cut-text.js';

/**
 * Commands of the bot with a short description, in the order of the help text and the Telegram menu. The command word comes from the word list of the
 * language (see COMMAND_WORDS). A function because the name of the multicolor unit depends on the printers.
 * @returns {string[][]} [command id, description]
 */
export const botCommands = () => [
  ['stock', 'Bestand je Sorte, z. B. /bestand petg'],
  ['spool', 'Einzelne Rollen suchen, z. B. /rolle grün'],
  ['ams', 'Was steckt in welchem Fach ' + multicolorText('der Mehrfarb-Einheit')],
  ['printer', 'Druckerstatus, Fortschritt, Temperaturen'],
  ['image', 'Aktuelles Kamerabild vom Drucker'],
  ['offers', 'Heutige Angebote (Wunschpreis, günstiger, wieder da)'],
  ['cart', 'Einkaufszettel mit Preisen und Angeboten'],
  ['wishlist', 'Wunschzettel'],
  ['low', 'Fast leere Rollen und Mindestbestand'],
  ['costs', 'Ausgaben diesen Monat (oder /kosten 2026-10)'],
  ['queue', 'Geplante Drucke'],
  ['wishes', 'Offene Druckwünsche von Gästen'],
  ['small_parts', 'Kleinteile-Bestand, z. B. /kleinteile m3'],
  ['k', 'K-Wert und Flow je Düse, z. B. /k petg grün'],
  ['lid', 'Rolle zu einem Deckel, z. B. /deckel 12'],
  ['humidity', 'Luftfeuchte im Lager'],
  ['maintenance', 'Fällige Wartung je Drucker'],
  ['system', 'Systemzustand (Dienste, Sicherung, Speicher)'],
  ['errors', 'Letzte Fehler und Warnungen aus dem Protokoll'],
  ['help', 'Alle Befehle'],
];
// What users type after the slash → the command id the program uses inside. One word list per language: the German one is the only one for now; the
// English commands come with the English interface (R11), as a second list `en` in the same shape. The first word of a row is the one the help
// text and the Telegram menu show; the other words are alternative spellings and English names.
/** @type {Record<string, string[][]>} */
export const COMMAND_WORDS = {
  de: [
    ['help', 'hilfe', 'start', 'help'], ['stock', 'bestand'], ['spool', 'rolle', 'suche', 'wo'], ['ams', 'ams'], ['printer', 'drucker', 'status'],
    ['image', 'bild', 'kamera', 'foto'], ['offers', 'angebote', 'deals', 'angebot'], ['cart', 'warenkorb', 'einkauf', 'einkaufszettel'],
    ['wishlist', 'wunsch', 'wunschzettel'], ['low', 'knapp', 'leer'], ['costs', 'kosten'], ['queue', 'warteschlange', 'queue', 'geplant'],
    ['wishes', 'wuensche', 'wünsche'], ['small_parts', 'kleinteile', 'teile'], ['k', 'k', 'kwert', 'kalibrierung', 'flow'], ['lid', 'deckel'],
    ['humidity', 'feuchte', 'luftfeuchte'], ['maintenance', 'wartung'], ['system', 'system', 'zustand'], ['errors', 'fehler', 'protokoll', 'log'],
  ],
};
/** Language of the command words. Later it follows the language of the app. */
const COMMAND_LANGUAGE = 'de';
/** @type {Map<string, Map<string, string>>} language → (typed word → command id) */
const wordTables = new Map();
/**
 * The typed word → command id table of a language.
 * @param {string} language language of the command words
 * @returns {Map<string, string>}
 */
function wordTable(language) {
  if (!wordTables.has(language)) wordTables.set(language, new Map((COMMAND_WORDS[language] || []).flatMap(([id, ...words]) => words.map((w) => [w, id]))));
  return /** @type {Map<string, string>} */ (wordTables.get(language));
}
/**
 * The command id of a typed word.
 * @param {string} word word after the slash
 * @param {string} [language] language of the command words
 * @returns {string} '' for an unknown word
 */
export const commandId = (word, language = COMMAND_LANGUAGE) => wordTable(language).get(String(word).toLowerCase()) || '';
/** Command id → the word the help text and the menu show. */
const commandWord = (/** @type {string} */ id, language = COMMAND_LANGUAGE) => (COMMAND_WORDS[language] || []).find((r) => r[0] === id)?.[1] || id;
// In a group only stock and printing work – no camera, no log, no costs, no system state
export const GROUP_COMMANDS = new Set(['help', 'printer', 'stock', 'spool', 'ams', 'queue', 'low', 'wishes']);
// Telegram gives bots files up to 20 MB
const TG_MAX_FILE_BYTES = 20 * 1024 * 1024;
// No Telegram set up: how long to wait before the settings are read again
const IDLE_WAIT_MS = 20000;
// getUpdates waits up to this many seconds for new messages
const LONG_POLL_S = 50;
// do not answer older messages any more (e.g. the "Hallo" used to find the chat, or messages sent while the server was off)
const MAX_MESSAGE_AGE_S = 180;
const RETRY_MS = 15000;
// wrong token: poll rarely, otherwise Telegram blocks the polling
const RETRY_UNAUTHORIZED_MS = 300000;
// feedback for a button press (Telegram shows at most 200 characters) or video caption (at most 1024)
const BUTTON_ANSWER_MAX = 180;
const VIDEO_CAPTION_MAX = 1000;
/** Commands whose feature is switched on, with their descriptions. @param {(key: string) => boolean} featOn @returns {string[][]} */
const offeredCommands = (featOn) => botCommands().filter(([id]) => needsMet(BOT_NEEDS[id], featOn));
/** Help line about booking; only in the own chat and with the feature on. @param {(key: string) => boolean} featOn @param {boolean} inGroup @returns {string} */
const bookingHelp = (featOn, inGroup) => (!inGroup && featOn('tg_booking') ? '\n\nVerbrauch buchen: Schreib z. B. „40 g vom schwarzen PLA“.' : '');
/** Help text of the bot; a group only hears what works there. @param {(key: string) => boolean} featOn @param {boolean} [inGroup] @returns {string} HTML */
function helpText(featOn, inGroup = false) {
  const lines = offeredCommands(featOn).filter(([id]) => !inGroup || GROUP_COMMANDS.has(id)).map(([id, text]) => `/${commandWord(id)}: ${escHtml(text)}`);
  const ask = inGroup ? '' : '\n\nOder schreib eine Frage, z. B. „Wie viel schwarzes PETG habe ich noch?“ Die KI antwortet, wenn eine eingerichtet ist.';
  return `<b>Das kann Layerholm</b>\n${lines.join('\n')}${bookingHelp(featOn, inGroup)}${ask}`;
}

/**
 * Does the text look like an order confirmation? (long, contains an order word, amount with currency)
 * @param {string} t message
 * @returns {boolean}
 */
const looksLikeOrder = (t) => t.length >= 300 && /bestell|order|auftrag|rechnung|kaufbeleg|invoice/i.test(t) && /\d[\d.,]*\s*(€|eur\b)|€\s*\d/i.test(t);

/** Strip HTML markup and shorten (for texts that Telegram shows without HTML). @param {string} html @param {number} maxLength @returns {string} */
const stripTags = (html, maxLength) => cutText(String(html).replace(/<[^<>]+>/g, ''), maxLength);

/** The reply to a button; an error is the reply. @param {() => any} run @returns {Promise<Record<string, any>>} */
async function buttonResult(run) {
  try { return await run(); } catch (e) { return { html: `Fehler: ${escHtml(e.message)}`, done: false }; /* the reason is the reply */ }
}

/**
 * Answer to an unknown command.
 * @param {string} word
 * @param {string} help help text for this chat
 * @returns {string}
 */
const unknownCommand = (word, help) => `Den Befehl /${escHtml(word)} kenne ich nicht.\n\n${help}`;

/**
 * Set the command menu in Telegram: once per token and again when a feature is switched.
 * @param {string} token
 * @param {{ commandsSet: string }} state remembers the menu already set
 * @param {(key: string) => boolean} featOn
 * @returns {Promise<void>}
 */
async function setMenu(token, state, featOn) {
  const commands = offeredCommands(featOn).map(([id, description]) => ({ command: commandWord(id), description }));
  const menu = `${token} ${commands.map((c) => c.command).join(' ')}`;
  if (state.commandsSet === menu) return;
  await telegramOptional(token, 'setMyCommands', { commands });
  state.commandsSet = menu;
}

/** What works in the group. @param {(key: string) => boolean} featOn @returns {string} */
const groupList = (featOn) => `In der Gruppe gehen: ${offeredCommands(featOn).filter(([id]) => GROUP_COMMANDS.has(id)).map(([id]) => `/${commandWord(id)}`).join(', ')}`;

/**
 * Telegram bot with long polling.
 * @param {{ getConfig: () => Record<string, any>, getKi: () => import('../ai/llm.js').LlmConfig, data: Record<string, Function>,
 *   log?: Pick<Console, 'error'|'log'> }} deps
 * @returns {{ start: () => void, _handle: Function, _commands: Record<string, Function>, _setMenu: (token: string) => Promise<void> }}
 */
export function createBot({ getConfig, getKi: getAi, data, log = console }) {
  // offset: next message to fetch; offsetToken/commandsSet: which bot token the counter and command menu apply to;
  // running: polling loop is already running; kiBusy: the AI is currently answering a question (only one at a time)
  const state = { offset: 0, running: false, kiBusy: false, commandsSet: '', offsetToken: '' };
  const stock = createBotStockCommands({ data });
  const workshop = createBotWorkshopCommands({ data });
  /**
   * Is a feature switched on? Without feature switches (older callers) everything counts as on.
   * @param {string} key feature key
   * @returns {boolean}
   */
  const featureOn = (key) => !data.feat || data.feat(key);
  const { context, askKi: askAi, noAiNote } = createBotAi({ data, getKi: getAi, sorts: stock.sorts, cmdPrinter: workshop.cmdPrinter, featureOn });

  const booking = createBotBooking({ data, findSpools: stock.findSpools, featureOn });
  /**
   * Commands for additional features; key = command name. Whether they may run is decided in one place (answerCommand).
   * @param {string} arg argument of the command
   * @returns {Record<string, () => string>}
   */
  function extraCmds(arg) {
    return {
      queue: workshop.cmdQueue, wishes: workshop.cmdWishes, small_parts: () => stock.cmdSmallParts(arg), k: () => stock.cmdCalibration(arg),
      lid: () => stock.cmdLid(arg), humidity: stock.cmdHumidity, maintenance: workshop.cmdMaintenance, system: workshop.cmdSystem, errors: workshop.cmdError,
    };
  }

  /**
   * All commands with an argument; key = command name.
   * @param {string} arg argument of the command
   * @returns {Record<string, () => string>}
   */
  function allCommands(arg) {
    return {
      help: () => helpText(featureOn), stock: () => stock.cmdStock(arg), spool: () => stock.cmdSpool(arg), ams: stock.cmdAms, printer: workshop.cmdPrinter,
      offers: workshop.cmdOffers, cart: () => workshop.cmdCart(false), wishlist: () => workshop.cmdCart(true), low: stock.cmdTight,
      costs: () => workshop.cmdCosts(arg), ...extraCmds(arg),
    };
  }

  /**
   * Print file sent to the bot → into the queue.
   * @param {Record<string, any>} cfg notification settings
   * @param {string} chat chat ID
   * @param {Record<string, any>} doc Telegram document
   * @returns {Promise<void>}
   */
  async function onDocument(cfg, chat, doc) {
    const off = offNotice(BOT_INPUT_NEEDS.file, featureOn);
    if (off) { await reply(cfg, chat, off); return; }
    const name = String(doc.file_name || '');
    if (!/\.(gcode\.3mf|3mf|gcode|bgcode)$/i.test(name)) {
      await reply(cfg, chat, `„${escHtml(name)}“ ist keine geslicte Druckdatei (.gcode.3mf, .3mf, .gcode, .bgcode).`); return;
    }
    if (doc.file_size && doc.file_size > TG_MAX_FILE_BYTES) {
      await reply(cfg, chat, `„${escHtml(name)}“ ist größer als 20 MB. Telegram gibt so große Dateien nicht an Bots weiter. Lade sie in der App unter Warteschlange hoch.`);
      return;
    }
    try {
      const q = await data.queueFile(await downloadFile(cfg, doc.file_id), name);
      const url = cfg.app_url ? `\n${escHtml(cfg.app_url)}/#queue` : '';
      await reply(cfg, chat, `🗂 <b>${escHtml(q.file)}</b> liegt in der Warteschlange${q.plates > 1 ? ` (${q.plates} Druckplatten)` : ''}.${url}`);
    } catch (e) { await reply(cfg, chat, `Die Datei konnte ich nicht übernehmen: ${escHtml(e.message)}`); }
  }

  /**
   * Message from a foreign chat: at most a group registration by the owner, otherwise a notice.
   * @param {Record<string, any>} cfg notification settings
   * @param {Record<string, any>} msg Telegram message
   * @param {string} chat chat ID
   * @returns {Promise<void>}
   */
  async function onForeignChat(cfg, msg, chat) {
    const text = String(msg.text || '').trim();
    // only the owner themselves (their Telegram ID = ID of their own chat with the bot) may register a group –
    // otherwise anyone who knows the bot name could slip in a group of the same name
    if (['group', 'supergroup'].includes(msg.chat.type) && /^\/gruppe\b/i.test(text) && data.feat && data.feat('tg_group') && data.groupPending
      && msg.from && String(msg.from.id) === String(cfg.tg_chat)) {
      data.groupPending(chat, msg.chat.title || 'Gruppe');
      await reply(cfg, chat, '👋 Gruppe erkannt. Bestätige sie in der App unter <b>Einstellungen › Benachrichtigungen &amp; E-Mail › Telegram-Gruppe</b>.')
        .catch(() => { /* the confirmation is still shown in the app */ });
      return;
    }
    if (msg.chat.type === 'private') await telegramOptional(cfg.tg_token, 'sendMessage', { chat_id: chat, text: 'Dieser Bot gehört zu einem privaten Layerholm.' });
  }

  /**
   * /bild: send the current camera image; if that fails, send the reason.
   * @param {Record<string, any>} cfg notification settings
   * @param {string} chat chat ID
   * @returns {Promise<void>}
   */
  async function sendSnapshot(cfg, chat) {
    try {
      const img = await data.snapshot();
      await sendPhoto(cfg, chat, img, `Drucker ${new Date().toLocaleTimeString('de-DE', zoneTime())}`);
    } catch (e) { await reply(cfg, chat, `Kein Kamerabild: ${escHtml(e.message)}`); }
  }

  /**
   * Answer of a command as text; a switched-off feature is named instead.
   * @param {string} cmd command id ('' = unknown)
   * @param {{ word: string, arg: string, inGroup: boolean }} typed
   * @returns {Promise<string>}
   */
  async function answerCommand(cmd, { word, arg, inGroup }) {
    const off = offNotice(BOT_NEEDS[cmd] || [], featureOn);
    if (off) return off;
    const command = allCommands(arg)[cmd];
    try {
      if (cmd === 'help') return helpText(featureOn, inGroup);
      return command ? await command() : unknownCommand(word, helpText(featureOn, inGroup));
    } catch (e) { return `Geht gerade nicht: ${escHtml(e.message)}`; /* the reason is the answer */ }
  }

  /**
   * Run "/befehl argument".
   * @param {Record<string, any>} cfg notification settings
   * @param {string} chat chat ID
   * @param {RegExpMatchArray} match [_, runCommand, argument]
   * @param {boolean} inGroup message came from the group
   * @returns {Promise<void>}
   */
  async function runCommand(cfg, chat, match, inGroup) {
    const cmd = commandId(match[1]);
    const arg = match[2].trim();
    if (inGroup && cmd && !GROUP_COMMANDS.has(cmd)) { await reply(cfg, chat, groupList(featureOn)); return; }
    if (cmd === 'image' && needsMet(BOT_NEEDS.image, featureOn)) { await sendSnapshot(cfg, chat); return; }
    await reply(cfg, chat, await answerCommand(cmd, { word: match[1], arg, inGroup }));
  }

  /**
   * Order mail shared with the bot (e.g. from iPhone: Mail › Share › Telegram) → same as "Einkauf › Bestellmail auswerten".
   * @param {Record<string, any>} cfg notification settings
   * @param {string} chat chat ID
   * @param {string} text mail text
   * @returns {Promise<void>}
   */
  async function onOrderMail(cfg, chat, text) {
    const off = offNotice(BOT_INPUT_NEEDS.order_mail, featureOn);
    if (off) { await reply(cfg, chat, off); return; }
    try {
      const job = await data.mailJob(text);
      const url = cfg.app_url ? `\n${escHtml(cfg.app_url)}/#order-mail?id=${job.id}` : '';
      const name = escHtml(job.name || 'Bestellung');
      await reply(cfg, chat, job.status === 'done'
        ? `📧 Bestellmail erkannt: <b>${name}</b>. Prüfe sie in der App unter Einkauf › Bestellmail und übernimm sie nach „Unterwegs“ oder „Ware einbuchen“.${url}`
        : `📧 Bestellmail angenommen: <b>${name}</b>. Die KI liest sie gerade (kann ein paar Minuten dauern). Danach in der App unter Einkauf › Bestellmail prüfen.${url}`);
    } catch (e) { await reply(cfg, chat, `Die Mail konnte ich nicht auswerten: ${escHtml(e.message)}`); }
  }

  /**
   * "Wo ist PETG schwarz?" / "petg schwarz" → search directly, without involving the AI.
   * @param {Record<string, any>} cfg notification settings
   * @param {string} chat chat ID
   * @param {string} text message
   * @returns {Promise<boolean>} true = answered
   */
  async function trySpoolSearch(cfg, chat, text) {
    const wo = text.match(/^(?:wo\s+(?:ist|sind|liegt|liegen|hab\s+ich|habe\s+ich)\s+(?:mein(?:e|en)?\s+|das\s+|die\s+|der\s+)?)?(.+?)\??$/i);
    const query = wo ? wo[1].trim() : '';
    const isWhereQuestion = /^wo\s/i.test(text);
    // at most three words and no typical question-word question: then it is more likely a search term than a question to the AI
    const looksLikeSearch = query && (isWhereQuestion || query.split(/\s+/).length <= 3) && !/^(wie|was|warum|wann|welche|kann|soll|ist|hast|gibt)\b/i.test(text);
    if (!looksLikeSearch) return false;
    const spools = stock.findSpools(query);
    if (spools.length) { await reply(cfg, chat, stock.spoolList(spools, query)); return true; }
    if (isWhereQuestion || namesStock(query)) { await reply(cfg, chat, `Keine Rolle zu „${escHtml(query)}“ gefunden.`); return true; }
    return false;
  }

  /**
   * Free-form question → AI (only one at a time, because a local AI would otherwise be overloaded).
   * @param {Record<string, any>} cfg notification settings
   * @param {string} chat chat ID
   * @param {string} text question
   * @returns {Promise<void>}
   */
  async function answerWithAi(cfg, chat, text) {
    if (noAiNote() || state.kiBusy) { await reply(cfg, chat, noAiNote() || 'Ich bin noch mit der letzten Frage beschäftigt. Einen Moment.'); return; }
    state.kiBusy = true;
    try {
      await telegramOptional(cfg.tg_token, 'sendChatAction', { chat_id: chat, action: 'typing' });
      await reply(cfg, chat, getAi().provider === 'ollama' ? '🤔 Moment, die lokale KI schaut nach. Das kann 1–2 Minuten dauern …' : '🤔 Moment, die KI schaut nach …');
      const answer = await askAi(text);
      await reply(cfg, chat, escHtml(answer));
    } catch (e) {
      await reply(cfg, chat, `Die KI ist gerade nicht erreichbar (${escHtml(e.message)}). Die Befehle gehen trotzdem: /hilfe`)
        .catch(() => { /* Telegram itself unreachable: nobody left to notify */ });
    } finally { state.kiBusy = false; }
  }

  /**
   * Answer an incoming Telegram message (only own chat or registered group).
   * @param {Record<string, any>} cfg notification settings
   * @param {Record<string, any>} msg Telegram message
   * @returns {Promise<void>}
   */
  async function handle(cfg, msg) {
    const chat = String(msg.chat.id);
    // Family/workshop group (feature "tg_group"): only commands there, no AI, no files
    const inGroup = !!cfg.tg_group && chat === String(cfg.tg_group) && featureOn('tg_group');
    if (chat !== String(cfg.tg_chat) && !inGroup) { await onForeignChat(cfg, msg, chat); return; }
    if (msg.document && !inGroup) {
      if (data.queueFile) await onDocument(cfg, chat, msg.document);
      return;
    }
    const text = String(msg.text || '').trim();
    if (!text) return;
    if (inGroup && !text.startsWith('/')) return;
    const command = text.match(/^\/([a-zäöüß]+)(?:@\w+)?\s*([\s\S]*)$/i);
    if (text.startsWith('/')) {
      /** Answer to a slash text that is no command. */
      const unknown = () => reply(cfg, chat, unknownCommand(text.slice(1).split(/\s/)[0], helpText(featureOn, inGroup)));
      await (command ? runCommand(cfg, chat, command, inGroup) : unknown()); return;
    }
    if (looksLikeOrder(text) && data.mailJob) { await onOrderMail(cfg, chat, text); return; }
    if (!inGroup && await booking.message(cfg, msg, text)) return;
    if (await trySpoolSearch(cfg, chat, text)) return;
    await answerWithAi(cfg, chat, text);
  }

  /**
   * Button under a message tapped (e.g. "✓ Gut" to book): remove the buttons, send the result as the reply.
   * @param {Record<string, any>} cfg notification settings
   * @param {Record<string, any>} callbackQuery Telegram callback_query
   * @returns {Promise<void>}
   */
  async function onButton(cfg, callbackQuery) {
    const msg = callbackQuery.message;
    const chat = String(msg?.chat?.id ?? '');
    const answerButton = (text) => telegramOptional(cfg.tg_token, 'answerCallbackQuery', { callback_query_id: callbackQuery.id, text });
    if (chat !== String(cfg.tg_chat)) { await answerButton('Nicht erlaubt'); return; }
    let result = await buttonResult(() => booking.press(cfg, callbackQuery) || data.onButton(String(callbackQuery.data || '')));
    await answerButton(stripTags(result.html, BUTTON_ANSWER_MAX));
    if (result.done) await telegramOptional(cfg.tg_token, 'editMessageReplyMarkup', { chat_id: chat, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });
    if (result.video) {
      if (await sendVideo(cfg, chat, msg.message_id, result.video, stripTags(result.html, VIDEO_CAPTION_MAX))) return;
      result = { ...result, html: '🎞 Das Video ließ sich nicht senden. Sieh es in der App beim Druck an.' };
    }
    await telegramCall(cfg.tg_token, 'sendMessage', { chat_id: chat, text: result.html, parse_mode: 'HTML', disable_web_page_preview: true,
      reply_to_message_id: msg.message_id, ...keyboardOf(result.buttons) });
  }

  /**
   * One poll for new messages (long poll, up to LONG_POLL_S seconds); replies are handled in the background.
   * @param {Record<string, any>} cfg notification settings
   * @returns {Promise<void>}
   */
  async function pollOnce(cfg) {
    await setMenu(cfg.tg_token, state, featureOn);
    // new bot: its message counter starts at zero
    if (state.offsetToken !== cfg.tg_token) { state.offset = 0; state.offsetToken = cfg.tg_token; }
    const updates = await telegramCall(cfg.tg_token, 'getUpdates', { offset: state.offset, timeout: LONG_POLL_S, allowed_updates: ['message', 'callback_query'] });
    for (const u of updates) {
      state.offset = u.update_id + 1;
      if (u.callback_query) { onButton(cfg, u.callback_query).catch((e) => log.error('Bot-Knopf:', e.message)); continue; }
      if (u.message && Date.now() / 1000 - u.message.date > MAX_MESSAGE_AGE_S) continue;
      if (u.message) handle(cfg, u.message).catch((e) => log.error('Bot:', e.message));
    }
  }

  /**
   * Poll; on errors log and wait (wrong token: long).
   * @param {Record<string, any>} cfg notification settings
   * @returns {Promise<void>}
   */
  async function pollWithRetry(cfg) {
    try {
      await pollOnce(cfg);
    } catch (e) {
      // 409: a second poll is currently running (e.g. shortly after a restart) – not an error worth logging
      if (e.code !== 409) log.error('Bot:', e.message);
      await sleep(e.code === 401 ? RETRY_UNAUTHORIZED_MS : RETRY_MS);
    }
  }

  /** Endless polling loop; without Telegram set up it only waits. Runs at most once. @returns {Promise<void>} */
  async function loop() {
    if (state.running) return;
    state.running = true;
    for (;;) {
      const cfg = getConfig();
      if (cfg.channel !== 'telegram' || !cfg.tg_token || !cfg.tg_chat) { await sleep(IDLE_WAIT_MS); continue; }
      await pollWithRetry(cfg);
    }
  }

  const commands = {
    extraCmds, cmdStock: stock.cmdStock, cmdSpool: stock.cmdSpool, cmdAms: stock.cmdAms, cmdPrinter: workshop.cmdPrinter,
    cmdOffers: workshop.cmdOffers, cmdCart: workshop.cmdCart, cmdTight: stock.cmdTight, cmdCosts: workshop.cmdCosts, context, featureOn,
  };
  return { start: () => { loop(); }, _handle: handle, _commands: commands, _setMenu: (token) => setMenu(token, state, featureOn) };
}
