// Free-form questions to the AI (e.g. how much black PETG is left): the AI receives a text version
// of stock, AMS, printers, purchasing and costs and is meant to answer from that alone.
import { llmChat, llmOn } from '../ai/llm.js';
import { DEFAULT_SPOOL_G, plural } from '../util/util.js';
import { PRINTER_NEEDS, BOT_NEEDS, needsMet } from '../core/feature-needs.js';
import { euroOrDash, normalizeText, itemName, spoolLabel, yearMonth } from './bot-format.js';

// Filler words that mean nothing in a question during the variety search (already in normalizeText spelling)
const STOP = new Set(['wie', 'viel', 'viele', 'habe', 'hab', 'ich', 'noch', 'was', 'wo', 'ist', 'sind', 'der', 'die', 'das', 'den', 'dem', 'ein', 'eine',
  'einen', 'mein', 'meine', 'gibt', 'es', 'im', 'in', 'am', 'an', 'und', 'oder', 'mit', 'von', 'fuer', 'auf', 'stock', 'rolle', 'rollen', 'filament',
  'gramm', 'kg', 'davon', 'welche', 'welches', 'haben', 'wir', 'du', 'mir', 'zu', 'da']);
// short words carry no meaning ("pa" would match in every variety)
const MIN_WORD_LENGTH = 2;
const GRAMS_PER_KG = 1000;
// A local AI on weak hardware needs several minutes for one answer
const AI_TIMEOUT_MS = 6 * 60 * 1000;
const AI_MAX_TOKENS = 600;
// low, so the AI sticks to the numbers it was given instead of making things up
const AI_TEMPERATURE = 0.2;
const SYSTEM_PROMPT = 'Du bist der Assistent von Layerholm, der App einer privaten 3D-Druck-Werkstatt (Filamentlager, Drucker, Einkauf). '
  + 'Antworte kurz und freundlich auf Deutsch, nur anhand der folgenden Daten. Rechne Gramm zusammen, wenn danach gefragt wird '
  + '(neue Rollen haben ihr volles Rollengewicht, meist 1000 g). Wenn die Daten die Frage nicht beantworten, sag das ehrlich.';

/**
 * Roughly cut off the German ending so that "schwarzes" also finds "Schwarz".
   * @param {string} word normalized word
 * @returns {string}
 */
const stem = (word) => word.replace(/(es|en|em|er|e|s)$/, '');

/**
 * Search words of a question (without filler words, shortened).
 * @param {string} question question
 * @returns {string[]}
 */
const questionWords = (question) => normalizeText(question).split(/[^a-z0-9+]+/)
  .filter((w) => w.length >= MIN_WORD_LENGTH && !STOP.has(w)).map(stem).filter((w) => w.length >= MIN_WORD_LENGTH);

/**
 * AI answers for the bot.
 * @param {{ data: Record<string, Function>, getKi: () => import('../ai/llm.js').LlmConfig,
 *   sorts: (query: string) => Array<{ name: string, list: Record<string, any>[] }>, cmdPrinter: () => string, featureOn: (key: string) => boolean }} ctx
 * @returns {{ context: (question?: string) => string, askKi: (question: string) => Promise<string>,
 *   noAiNote: () => string|null }}
 */
export function createBotAi({ data, getKi: getAi, sorts, cmdPrinter, featureOn }) {
  /**
   * Varieties that best match the question (most hits).
   * @param {string[]} words search words
   * @returns {Array<{ name: string, list: Record<string, any>[] }>}
   */
  function bestSorts(words) {
    const scored = sorts('').map((x) => {
      const text = normalizeText(`${x.name} ${x.list.map((s) => s.location || '').join(' ')}`);
      return { ...x, score: words.filter((w) => text.includes(w)).length };
    }).filter((x) => x.score > 0);
    if (!scored.length) return [];
    const best = Math.max(...scored.map((x) => x.score));
    return scored.filter((x) => x.score === best);
  }

  /**
   * Pre-compute which varieties match the question and how much of each is in stock – small models count poorly.
   * @param {string} question question
   * @returns {string} '' without a matching variety
   */
  function matchSummary(question) {
    const words = questionWords(question);
    if (!words.length) return '';
    const hits = bestSorts(words);
    if (!hits.length) return '';
    let rolls = 0, total = 0;
    const lines = hits.map(({ name, list }) => {
      const sortGrams = list.reduce((s, sp) => s + (data.rest(sp) ?? (sp.weight_g || DEFAULT_SPOOL_G)), 0);
      rolls += list.length; total += sortGrams;
      return `- ${name}: ${list.length} ${plural(list.length, 'Rolle', 'Rollen')}, zusammen ca. ${Math.round(sortGrams)} g`;
    });
    const kg = total < GRAMS_PER_KG ? '' : ` (${(total / GRAMS_PER_KG).toFixed(1).replace('.', ',')} kg)`;
    const sum = `SUMME: ${rolls} ${plural(rolls, 'Rolle', 'Rollen')}, ca. ${Math.round(total)} g${kg}`;
    return `PASSENDE SORTEN ZUR FRAGE (schon ausgerechnet, bitte diese Zahlen verwenden):\n${lines.join('\n')}\n${sum}`;
  }

  /** Stock per variety as text lines. @returns {string[]} */
  function stockLines() {
    return sorts('').map(({ name, list }) => {
      /** Fill level of a spool that is not new. @param {any} s */
      const rest = (s) => (data.rest(s) !== null && s.status !== 'new' ? ` ${Math.round(data.rest(s))}g` : '');
      const states = list.map((s) => `${s.status}${rest(s)}${s.location ? ` @${data.place_of ? data.place_of(s) : s.location}` : ''}`);
      return `- ${name}: ${list.length} (${states.join('; ')})`;
    });
  }

  /** Shopping list and wish list as one line (empty = no line). @returns {string[]} */
  function shoppingLines() {
    if (!needsMet(BOT_NEEDS.cart, featureOn)) return [];
    const shop = data.shopping().filter((/** @type {any} */ it) => !it.wish || featureOn('wishlist'));
    if (!shop.length) return [];
    const entries = shop.map((it) => `${itemName(it)} ${euroOrDash(it.effective_price)}${it.wish ? ' (Wunsch)' : ''}${it.target_hit ? ' [Wunschpreis erreicht]' : ''}`);
    return [`EINKAUF/WUNSCH: ${entries.join('; ')}`];
  }

  /** AMS slots; nothing while the feature is off. @returns {string[]} */
  function amsLines() {
    if (!needsMet(BOT_NEEDS.ams, featureOn)) return [];
    /** One unit with its slots. @param {Record<string, any>} u @returns {string} */
    const unit = (u) => `- ${u.name}: ${u.slot_list.map((/** @type {any} */ x) => (x.spool ? `${x.slot}=${spoolLabel(x.spool)}` : `${x.slot}=leer`)).join(', ')}`;
    return ['MEHRFARB-EINHEITEN:', ...data.ams().map(unit)];
  }
  /** Printer state; nothing while the feature is off. @returns {string[]} */
  const printerLines = () => (needsMet(PRINTER_NEEDS, featureOn) ? [`DRUCKER: ${cmdPrinter().replace(/<[^<>]+>/g, '').replace(/\n/g, '; ')}`] : []);
  /** Expenses of this month; nothing while the feature is off. @returns {string[]} */
  const costLines = () => (needsMet(BOT_NEEDS.costs, featureOn) ? [`AUSGABEN DIESEN MONAT: ${euroOrDash(data.costs(yearMonth(new Date())).total)}`] : []);

  /**
   * Data for the AI as text: date, matching varieties, stock, AMS, printers, purchasing, costs.
   * @param {string} [question] question (for the pre-computed varieties)
   * @returns {string}
   */
  function context(question = '') {
    const lines = [`Heute: ${new Date().toLocaleDateString('de-DE')}`];
    const summary = question ? matchSummary(question) : '';
    if (summary) lines.push(summary);
    lines.push('BESTAND (Sorte: Anzahl Rollen, Status, Rest, Lagerort):', ...stockLines());
    lines.push(...amsLines(), ...printerLines(), ...shoppingLines(), ...costLines());
    return lines.join('\n');
  }

  /** Sentence for a free question while no AI is set up, null with one. @returns {string|null} */
  const noAiNote = () => (llmOn(getAi()) ? null
    : 'Für freie Fragen ist keine KI eingerichtet (Einstellungen › KI). Befehle wie /bestand oder /rolle gehen trotzdem, Übersicht mit /hilfe.');

  /**
   * Ask the configured AI a question.
   * @param {string} question question
   * @returns {Promise<string>} answer (plain text) or a notice that no AI is set up
   */
  async function askAi(question) {
    const ai = getAi();
    const none = noAiNote();
    if (none) return none;
    const ans = await llmChat(ai, {
      system: `${SYSTEM_PROMPT}\n\n${context(question)}`,
      messages: [{ role: 'user', content: question }], temperature: AI_TEMPERATURE, maxTokens: AI_MAX_TOKENS, timeoutMs: AI_TIMEOUT_MS,
    });
    return ans.trim() || 'Die KI hat keine Antwort geliefert.';
  }

  return { context, askKi: askAi, noAiNote };
}
