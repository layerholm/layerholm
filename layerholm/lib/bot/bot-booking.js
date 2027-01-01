// Booking filament by chat (feature "tg_booking"): find the roll, show remainder before and after, book only after the button
// "Buchen", offer "Rückgängig". The booking itself goes the way of the app (data.bookSpool / data.unbook in lib/core/extra-modules.js).
import crypto from 'node:crypto';
import { escHtml, plural } from '../util/util.js';
import { MS_PER_MINUTE } from '../util/time-units.js';
import { grams, matches, normalizeText, namesStock, spoolLabel } from './bot-format.js';
import { multicolorNameNow } from '../core/terms.js';
import { readBooking } from './bot-booking-text.js';
import { telegramCall } from './bot-telegram.js';
import { offNotice, BOT_INPUT_NEEDS } from '../core/feature-needs.js';

/** How many rolls the chat offers to choose from. */
const MAX_CHOICES = 6;
/** A button works this long; older ones say so and book nothing. */
const BUTTON_MS = 30 * MS_PER_MINUTE;
const MAX_OPEN = 200;
const TOKEN_BYTES = 6;
const EXAMPLE = 'z. B. „40 g vom schwarzen PLA“ oder „verbrauch 40 g rolle 12“';
const PROBLEMS = {
  unclear: `So verstehe ich die Buchung nicht. Schreib ${EXAMPLE}.`,
  negative: 'Eine Menge unter 0 g buche ich nicht. Ein zu hoher Verbrauch lässt sich in der App an der Rolle korrigieren.',
  zero: '0 g buche ich nicht. Schreib die verbrauchte Menge dazu.',
  huge: 'So viel passt auf keine Rolle. Ich habe nichts gebucht.',
  several: `Bitte eine Rolle je Nachricht, ${EXAMPLE}.`,
};
const OLD_BUTTON = 'Dieser Knopf ist alt oder schon benutzt. Ich habe nichts geändert. Prüfe den Rest in der App oder schreib die Buchung neu.';

/**
 * THE one place that decides who may book by chat: only the owner in their own chat with the bot. A group (also one entered as
 * the main chat) and everybody else reading along may not. The bot knows no app accounts, so "Nur ansehen" never gets here.
 * @param {Record<string, any>} cfg notification settings
 * @param {string} chat chat ID
 * @param {{ id?: number|string }|undefined} from Telegram sender
 * @returns {boolean}
 */
export const mayBook = (cfg, chat, from) => chat === String(cfg.tg_chat) && !chat.startsWith('-') && (from?.id === undefined || String(from.id) === chat);

/** Telegram fields for buttons under a message. @param {{ text: string, data: string }[][]|undefined} buttons @returns {Record<string, any>} */
export const keyboardOf = (buttons) => (buttons?.length
  ? { reply_markup: { inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) } } : {});

/** A word without the ending of an adjective: "schwarzen" → "schwarz". @param {string} word @returns {string} */
const stem = (word) => normalizeText(word).replace(/(?<=.{3})(en|em|er|es|e)$/, '');

/** Do all words name this roll? @param {Record<string, any>} s @param {string[]} words @returns {boolean} */
const named = (s, words) => {
  const text = `${s.manufacturer} ${s.material} ${s.color || ''}`;
  return words.every((w) => matches(text, w) || matches(text, stem(w)));
};

/**
 * Chat booking.
 * @param {{ data: Record<string, Function>, findSpools: (query: string) => Record<string, any>[], featureOn: (key: string) => boolean }} ctx
 * @returns {{ message: (cfg: Record<string, any>, msg: Record<string, any>, text: string) => Promise<boolean>,
 *   press: (cfg: Record<string, any>, callbackQuery: Record<string, any>) => null | { html: string, done: boolean, buttons?: { text: string, data: string }[][] } }}
 */
export function createBotBooking({ data, findSpools, featureOn }) {
  /** Token of a button → what it stands for. @type {Map<string, Record<string, any>>} */
  const open = new Map();
  /** Remember a step behind buttons. @param {Record<string, any>} step @returns {string} token */
  function keep(step) {
    const token = crypto.randomBytes(TOKEN_BYTES).toString('hex');
    open.set(token, { ...step, at: Date.now() });
    if (open.size > MAX_OPEN) open.delete(/** @type {string} */ (open.keys().next().value));
    return token;
  }
  /** Where the roll lies, and who has a lent one (only the own chat books). @param {Record<string, any>} s @returns {string} */
  const place = (s) => [s.lent_to && featureOn('lent') ? `verliehen an ${s.lent_to}` : '',
    s.ams_unit_id ? `${data.ams_name?.(s.ams_unit_id) || multicolorNameNow()} Fach ${s.ams_slot}` : s.location || 'ohne Ort'].filter(Boolean).join(' · ');
  /** Name with the roll number. @param {Record<string, any>} s @returns {string} */
  const title = (s) => `${spoolLabel(s)} (Rolle ${s.id}${s.cap_no ? `, Deckel ${s.cap_no}` : ''})`;
  /** All rolls, samples included. @returns {Record<string, any>[]} */
  const allSpools = () => data.spools();
  /** A roll by its ID, unless it is a sample. @param {number} id */
  const spoolById = (id) => allSpools().find((s) => s.id === id && !s.is_sample);

  /** Why these grams cannot come off this roll; '' = they can. @param {Record<string, any>} s @param {number} g @returns {string} */
  function refusal(s, g) {
    if (s.status === 'empty') return `${escHtml(title(s))} ist schon leer. Ich habe nichts gebucht.`;
    const rest = data.rest(s);
    if (rest === null) return `Bei ${escHtml(title(s))} ist der Rest unbekannt. Wiege oder schätze die Rolle zuerst in der App.`;
    if (g > rest) return `Auf ${escHtml(title(s))} sind nur noch ${grams(rest)}. ${grams(g)} buche ich nicht. Schreib höchstens den Rest.`;
    return '';
  }

  /** The question before booking, with the buttons. @param {Record<string, any>} s @param {number} g */
  function card(s, g) {
    const no = refusal(s, g);
    if (no) return { html: no };
    const rest = data.rest(s), token = keep({ kind: 'book', id: s.id, g, rest });
    const emptied = rest - g <= 0 ? '\nDie Rolle ist danach leer.' : '';
    return { html: `<b>${grams(g)} abbuchen?</b>\n${escHtml(title(s))}\n📍 ${escHtml(place(s))}\nRest: ${grams(rest)} → <b>${grams(rest - g)}</b>${emptied}`,
      buttons: [[{ text: '✓ Buchen', data: `bk:${token}:ok` }, { text: 'Abbrechen', data: `bk:${token}:no` }]] };
  }

  /** Several rolls fit: offer the first ones. @param {Record<string, any>[]} list @param {number} g */
  function choice(list, g) {
    const token = keep({ kind: 'choose', g });
    const more = list.length > MAX_CHOICES ? `\n… und ${list.length - MAX_CHOICES} weitere. Schreib genauer oder nenne die Rollennummer.` : '';
    const buttons = list.slice(0, MAX_CHOICES).map((s) => {
      const rest = data.rest(s);
      return [{ text: `${s.id}: ${spoolLabel(s)} · ${rest === null ? 'Rest ?' : grams(rest)} · ${place(s)}`, data: `bk:${token}:${s.id}` }];
    });
    return { html: `<b>${grams(g)}: welche Rolle?</b>\n${list.length} ${plural(list.length, 'Rolle passt', 'Rollen passen')}.${more}`, buttons };
  }

  /** The rolls a booking sentence names. @param {Record<string, any>} b @returns {Record<string, any>[]} */
  function meant(b) {
    if (b.id !== null) return allSpools().filter((s) => s.id === b.id && !s.is_sample);
    if (b.cap !== null) return allSpools().filter((s) => s.cap_no === b.cap && s.status !== 'empty' && !s.is_sample);
    if (!b.words.length) return [];
    return findSpools('').filter((s) => !s.is_sample && named(s, b.words));
  }

  /** Without a verb or "vom" a sentence the search answers today stays a search. @param {Record<string, any>} b @param {string} text */
  const staysSearch = (b, text) => !b.verb && !b.from && b.id === null && b.cap === null && findSpools(text).length > 0;

  /** Answer to a booking sentence; null = it stays what it was before (search, question). @param {string} text */
  function read(text) {
    const b = readBooking(text);
    if (!b) return null;
    if ('error' in b) return { html: PROBLEMS[b.error] };
    if (staysSearch(b, text)) return null;
    const list = meant(b);
    if (list.length === 1) return card(list[0], b.grams);
    if (list.length) return choice(list, b.grams);
    // nothing found: only a sentence that is clearly meant as a booking gets an answer, everything else goes on as before
    if (!b.verb && b.id === null && b.cap === null && !(b.from && namesStock(b.words.map(stem).join(' ')))) return null;
    if (!b.query) return { html: `Von welcher Rolle? Schreib ${EXAMPLE}.` };
    return { html: `Keine Rolle zu „${escHtml(b.query)}“ gefunden. Ich habe nichts gebucht.` };
  }

  /** "Buchen": only if the roll still holds what the question showed. @param {Record<string, any>} step @param {string} token */
  function book(step, token) {
    const s = spoolById(step.id);
    if (!s) return { html: 'Diese Rolle gibt es nicht mehr. Ich habe nichts gebucht.', done: true };
    if (s.status === 'empty' || data.rest(s) !== step.rest) {
      const again = card(s, step.g);
      return { ...again, html: `Die Rolle hat sich inzwischen geändert.\n${again.html}`, done: true };
    }
    const undo = data.bookSpool(s.id, step.g);
    open.set(token, { kind: 'undo', items: undo, id: s.id, at: Date.now() });
    const now = spoolById(s.id) ?? s, left = data.rest(now);
    const emptied = now.status === 'empty' ? ' Die Rolle ist damit leer.' : '';
    return { html: `✓ ${grams(step.g)} gebucht: ${escHtml(title(s))}.\nRest ${grams(left)}.${emptied}`, done: true,
      buttons: [[{ text: '↩ Rückgängig', data: `bk:${token}:undo` }]] };
  }

  /** "Rückgängig", once. @param {Record<string, any>} step @param {string} token */
  function takeBack(step, token) {
    open.delete(token);
    const { restored, kept } = data.unbook(step.items);
    const s = spoolById(step.id);
    if (!restored || kept.length || !s) return { html: 'Nicht zurückgenommen: Die Rolle hat sich inzwischen geändert. Prüfe den Rest in der App.', done: true };
    return { html: `↩ Zurückgenommen: ${escHtml(title(s))}.\nRest wieder ${grams(data.rest(s))}.`, done: true };
  }

  /** A roll picked from the list. @param {Record<string, any>} step @param {string} what roll ID */
  function picked(step, what) {
    const s = spoolById(Number(what));
    return s ? { ...card(s, step.g), done: true } : { html: 'Diese Rolle gibt es nicht mehr.', done: true };
  }

  /** A booking button (`bk:<token>:<what>`); the caller has checked mayBook. @param {string} buttonData */
  function button(buttonData) {
    const off = offNotice(BOT_INPUT_NEEDS.booking, featureOn);
    if (off) return { html: off, done: false };
    const [, token, what] = buttonData.split(':');
    const step = open.get(token);
    if (!step || Date.now() - step.at > BUTTON_MS) return { html: OLD_BUTTON, done: true };
    if (step.kind === 'undo') return what === 'undo' ? takeBack(step, token) : { html: 'Schon gebucht. Ein zweites Mal buche ich nicht.', done: false };
    if (what === 'ok' && step.kind === 'book') return book(step, token);
    open.delete(token);
    return step.kind === 'choose' && /^\d+$/.test(what) ? picked(step, what) : { html: 'Abgebrochen. Ich habe nichts gebucht.', done: true };
  }

  /** Answer a message that books consumption; false = it is none. @param {Record<string, any>} cfg @param {Record<string, any>} msg @param {string} text */
  async function message(cfg, msg, text) {
    const chat = String(msg.chat.id);
    if (!data.bookSpool || !featureOn('tg_booking') || !readBooking(text)) return false;
    const answer = mayBook(cfg, chat, msg.from) ? read(text) : { html: 'Buchen geht nur in deinem eigenen Chat mit dem Bot.' };
    if (!answer) return false;
    await telegramCall(cfg.tg_token, 'sendMessage', { chat_id: chat, text: answer.html, parse_mode: 'HTML', ...keyboardOf(answer.buttons) });
    return true;
  }

  /** A booking button; null = another kind of button. @param {Record<string, any>} cfg @param {Record<string, any>} callbackQuery */
  function press(cfg, callbackQuery) {
    const pressed = String(callbackQuery.data || '');
    if (!pressed.startsWith('bk:')) return null;
    return mayBook(cfg, String(callbackQuery.message.chat.id), callbackQuery.from) ? button(pressed) : { html: 'Nicht erlaubt', done: false };
  }

  return { message, press };
}
