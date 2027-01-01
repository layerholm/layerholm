// Bot commands around the stock: inventory, spool search, AMS slots, nearly empty spools, small parts,
// calibration values, lid numbers and humidity. Each function returns ready-made Telegram HTML.
import { escHtml, DEFAULT_SPOOL_G, counted } from '../util/util.js';
import { nameKey } from '../util/name-key.js';
import { grams, matches, formatNumber, spoolLabel } from './bot-format.js';
import { multicolorNameNow, multicolorText } from '../core/terms.js';

// Shorten longer lists so that a reply stays readable (otherwise Telegram splits it into many messages)
const MAX_SPOOL_LINES = 40;
const MAX_PART_LINES = 40;
const MAX_CALIB_GROUPS = 25;
// Sort order of the search results: spool in the AMS first, then opened ones, then new ones
const ORDER_IN_AMS = 0;
const ORDER_OPENED = 1;
const ORDER_OTHER = 2;
// Spools without a known remainder go to the end within their group
const UNKNOWN_REST_SORT = 1e9;
// stored spool status -> word in the chat
const SPOOL_STATE_TEXT = /** @type {Record<string, string>} */ ({ new: 'neu', opened: 'angebrochen', empty: 'leer' });

/**
 * Is a small part below its minimum stock?
 * @param {Record<string, any>} part small part
 * @returns {boolean}
 */
const isLowPart = (part) => part.min != null && part.stock < part.min;

/** Answer without a single spool. @param {string} query @param {string} sampleText @returns {string} */
function botStockNone(query, sampleText) {
  if (sampleText) return `Keine Rolle.${sampleText}`;
  return query ? `Nichts gefunden zu „${escHtml(query)}“.` : 'Lager ist leer.';
}
/**
 * The /bestand answer: head line, one line per variety, the line about samples.
 * @param {{ query: string, total: number, sortCount: number, lines: string[], sampleText: string }} x
 * @returns {string}
 */
function botStockText({ query, total, sortCount, lines, sampleText }) {
  const head = `Bestand${query ? ` „${escHtml(query)}“` : ''}: ${total} ${total === 1 ? 'Rolle' : 'Rollen'}, ${counted(sortCount, 'Sorte', 'Sorten')}`;
  return `<b>${head}</b>\n${lines.join('\n')}${sampleText}`;
}
/** Line about the color samples, which are no stock. @param {Record<string, any>[]} spools @param {string} query @returns {string} ('' = none) */
function botStockSamples(spools, query) {
  const n = spools.filter((s) => s.is_sample && s.status !== 'empty' && matches(spoolLabel(s), query)).length;
  return n ? `\nDazu ${counted(n, 'Probe', 'Proben')}.` : '';
}

/**
 * The storage location the text names exactly, as it is stored; '' if it names none.
 * @param {Record<string, any>[]} spools
 * @param {string} text search text
 * @returns {string}
 */
function locationNamed(spools, text) {
  const wanted = nameKey(String(text).trim());
  return spools.find((s) => s.status !== 'empty' && nameKey(String(s.location || '').trim()) === wanted)?.location || '';
}

/** Text that the spool search looks through: label and lid number, not the storage location. @param {Record<string, any>} s @returns {string} */
const spoolSearchText = (s) => `${s.manufacturer} ${s.material} ${s.color || ''} ${s.cap_no ? `deckel ${s.cap_no}` : ''}`;

/**
 * Heading of a spool list: what was searched for, or the storage location it names.
 * @param {Record<string, any>[]} all every spool
 * @param {number} count hits
 * @param {string} query
 * @returns {string} HTML
 */
function spoolHeading(all, count, query) {
  const location = locationNamed(all, query);
  const about = location ? `am Lagerort „${escHtml(location)}“` : `zu „${escHtml(query)}“`;
  return `<b>${count} ${count === 1 ? 'Rolle' : 'Rollen'} ${about}</b>`;
}

/**
 * Stock commands of the bot.
 * @param {{ data: Record<string, Function> }} ctx data = the app's data sources (spools, rest, ams …)
 * @returns {Record<string, (...args: any[]) => any>} commands (cmd…) and search helpers
 */
export function createBotStockCommands({ data }) {
  /**
   * Non-empty spools grouped by variety (manufacturer material color), alphabetically.
   * @param {string} query search words ('' = all)
   * @returns {Array<{ name: string, list: Record<string, any>[] }>}
   */
  function sorts(query) {
    const map = new Map();
    for (const s of data.spools()) {
      if (s.status === 'empty' || s.is_sample) continue; // samples are no stock (as on the stock page)
      const name = spoolLabel(s);
      if (query && !matches(name, query)) continue;
      const key = name.toLowerCase();
      if (!map.has(key)) map.set(key, { name, list: [] });
      map.get(key).list.push(s);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  /**
   * Status of a variety: how many new, how many open, remainders of the open ones.
   * @param {Record<string, any>[]} spools spools of the variety
   * @returns {string}
   */
  function stockStatus(spools) {
    const newCount = spools.filter((s) => s.status === 'new').length;
    const open = spools.filter((s) => s.status !== 'new');
    const rest = open.map((s) => data.rest(s)).filter((v) => v !== null);
    const restText = rest.map(grams).join(' / ');
    if (newCount && open.length) return ` (${newCount} neu, ${open.length} offen${rest.length ? ` ${restText}` : ''})`;
    if (newCount) return ' neu';
    return rest.length ? ` offen ${restText}` : ' offen';
  }

  /**
   * /bestand: number of spools per variety with remainders and storage locations.
   * @param {string} query search words ('' = everything)
   * @returns {string}
   */
  function cmdStock(query) {
    const list = sorts(query);
    if (!list.length) return botStockNone(query, botStockSamples(data.spools(), query));
    const total = list.reduce((s, x) => s + x.list.length, 0);
    const lines = list.map(({ name, list: spools }) => {
      const locations = [...new Set(spools.map((s) => (data.place_of ? data.place_of(s) : s.location)).filter(Boolean))];
      return `• <b>${escHtml(name)}</b>: ${spools.length}${stockStatus(spools)}${locations.length ? ` · ${escHtml(locations.join(', '))}` : ''}`;
    });
    return botStockText({ query, total, sortCount: list.length, lines, sampleText: botStockSamples(data.spools(), query) });
  }

  /**
   * Search spools: AMS spools first, then opened ones, then new ones; within each group the ones with little remaining first.
   * The exact name of a storage location gives what is stored there.
   * @param {string} query search words
   * @returns {Record<string, any>[]}
   */
  function findSpools(query) {
    const rank = (s) => (s.ams_unit_id ? ORDER_IN_AMS : s.status === 'opened' ? ORDER_OPENED : ORDER_OTHER);
    const location = locationNamed(data.spools(), query);
    /** Is the spool meant? @param {Record<string, any>} s */
    const hit = (s) => (location ? nameKey(s.location || '') === nameKey(location) : matches(spoolSearchText(s), query));
    return data.spools().filter((s) => s.status !== 'empty' && hit(s))
      .sort((a, b) => rank(a) - rank(b) || (data.rest(a) ?? UNKNOWN_REST_SORT) - (data.rest(b) ?? UNKNOWN_REST_SORT));
  }

  /**
   * One line of the spool list: label, fill level, location, lid.
   * @param {Record<string, any>} s spool
   * @returns {string}
   */
  function spoolLine(s) {
    const rest = data.rest(s), full = s.weight_g || DEFAULT_SPOOL_G;
    const amsName = () => (data.ams_name ? data.ams_name(s.ams_unit_id) || multicolorNameNow() : multicolorNameNow());
    const where = s.ams_unit_id ? `📍 ${amsName()} Fach ${s.ams_slot}` : `📍 ${s.location || 'ohne Ort'}`;
    const fill = s.status === 'new' ? 'neu' : rest !== null ? `${grams(rest)} (${Math.round((rest / full) * 100)} %)` : 'Rest unbekannt';
    return `• ${escHtml(spoolLabel(s))} · ${fill} · ${escHtml(where)}${s.cap_no ? ` · Deckel ${s.cap_no}` : ''}`;
  }

  /**
   * List of spools found (at most MAX_SPOOL_LINES).
   * @param {Record<string, any>[]} spools spools found
   * @param {string} query search words (for the heading)
   * @returns {string}
   */
  function spoolList(spools, query) {
    const more = spools.length > MAX_SPOOL_LINES ? `\n… und ${spools.length - MAX_SPOOL_LINES} weitere` : '';
    const lines = spools.slice(0, MAX_SPOOL_LINES).map(spoolLine).join('\n');
    return `${spoolHeading(data.spools(), spools.length, query)}\n${lines}${more}`;
  }

  /**
   * /rolle: search for individual spools.
   * @param {string} query search words
   * @returns {string}
   */
  function cmdSpool(query) {
    if (!query) return 'Suchbegriff fehlt, z. B. /rolle petg grün';
    const spools = findSpools(query);
    if (!spools.length) return `Keine Rolle zu „${escHtml(query)}“.`;
    return spoolList(spools, query);
  }

  /**
   * One slot line of the AMS overview.
   * @param {{ slot: number, spool: Record<string, any>|null }} x slot with spool
   * @returns {string}
   */
  function slotLine(x) {
    const s = x.spool;
    if (!s) return `  ${x.slot}: leer`;
    const rest = data.rest(s);
    return `  ${x.slot}: ${escHtml(spoolLabel(s))}${rest !== null ? `: ${grams(rest)}` : s.status === 'new' ? ': voll' : ''}`;
  }

  /** /ams: what is in which slot. @returns {string} */
  function cmdAms() {
    const units = data.ams();
    if (!units.length) return multicolorText('Keine Mehrfarb-Einheit') + ' eingerichtet.';
    return units.map((u) => `<b>${escHtml(u.name)}</b>\n${u.slot_list.map(slotLine).join('\n')}`).join('\n');
  }

  /**
   * Line of a nearly empty spool.
   * @param {Record<string, any>} x entry from data.tight().low
   * @returns {string}
   */
  const lowSpoolLine = (x) => `• ${escHtml(x.label)}: ${grams(x.rest)} · ${escHtml(x.where)}${x.spare ? ` (noch ${x.spare} im Lager)` : ' · keine weitere im Lager'}`;

  /** /knapp: nearly empty spools and varieties below minimum stock. @returns {string} */
  function cmdTight() {
    const k = data.tight();
    const lines = [];
    if (k.low.length) lines.push(`<b>Fast leer (≤ ${k.limit} g, kleine Rollen ein Viertel)</b>`, ...k.low.map(lowSpoolLine));
    if (k.under.length) lines.push('<b>Unter Mindestbestand</b>', ...k.under.map((x) => `• ${escHtml(x.label)}: ${x.present} von ${x.min}`));
    return lines.length ? lines.join('\n') : 'Alles im grünen Bereich: nichts fast leer, kein Mindestbestand unterschritten.';
  }

  /**
   * Line of a small part (⚠ = below minimum stock).
   * @param {Record<string, any>} p small part
   * @returns {string}
   */
  const partLine = (p) => {
    const min = p.min != null ? ` (min. ${formatNumber(p.min, 1)})` : '';
    return `${isLowPart(p) ? '⚠' : '•'} ${escHtml(p.name)}: <b>${formatNumber(p.stock, 1)} ${escHtml(p.unit || 'Stk')}</b>${min}${p.location ? ` · ${escHtml(p.location)}` : ''}`;
  };

  /**
   * /kleinteile: stock of small parts, optionally filtered.
   * @param {string} arg search words
   * @returns {string}
   */
  function cmdSmallParts(arg) {
    let list = data.parts ? data.parts() : [];
    if (arg) list = list.filter((p) => matches(`${p.name} ${p.category || ''} ${p.location || ''}`, arg));
    if (!list.length) return arg ? `Kein Kleinteil zu „${escHtml(arg)}“.` : 'Noch keine Kleinteile eingetragen.';
    const low = list.filter(isLowPart);
    const title = `<b>Kleinteile${arg ? ` „${escHtml(arg)}“` : ''}: ${list.length}${low.length ? ` · ⚠ ${low.length} knapp` : ''}</b>`;
    return `${title}\n${list.slice(0, MAX_PART_LINES).map(partLine).join('\n')}`;
  }

  /**
   * Line of a calibration value (per nozzle).
   * @param {Record<string, any>} c calibration value
   * @returns {string}
   */
  function calibrationLine(c) {
    const values = [c.k != null && `K ${formatNumber(c.k)}`, c.flow != null && `Flow ${formatNumber(c.flow)}`, c.temp != null && `${formatNumber(c.temp, 0)} °C`]
      .filter(Boolean).join(' · ');
    return `  Düse ${escHtml(c.nozzle || 'alle')}${c.kind === 'spool' ? ' (eine Rolle)' : ''}: ${values || '–'}`;
  }

  /**
   * /k: K value and flow per variety and nozzle.
   * @param {string} arg search words
   * @returns {string}
   */
  function cmdCalibration(arg) {
    let list = data.calib ? data.calib() : [];
    if (arg) list = list.filter((c) => matches(c.label, arg));
    if (!list.length) {
      return arg ? `Keine Kalibrierwerte zu „${escHtml(arg)}“. Eintragen: Steckbrief der Sorte › 🎯` : 'Noch keine Kalibrierwerte eingetragen (Steckbrief der Sorte › 🎯).';
    }
    const byLabel = new Map();
    for (const c of list) { if (!byLabel.has(c.label)) byLabel.set(c.label, []); byLabel.get(c.label).push(c); }
    const groups = [...byLabel.entries()].slice(0, MAX_CALIB_GROUPS)
      .map(([label, entries]) => `<b>${escHtml(label)}</b>\n${entries.map(calibrationLine).join('\n')}`);
    return `<b>Kalibrierung${arg ? ` „${escHtml(arg)}“` : ''}</b>\n${groups.join('\n')}`;
  }

  /**
   * /deckel: which spool carries the lid with this number?
   * @param {string} arg lid number
   * @returns {string}
   */
  function cmdLid(arg) {
    const no = Number(String(arg).replace(/\D/g, ''));
    if (!no) return 'Deckelnummer fehlt, z. B. /deckel 12';
    const s = data.cap ? data.cap(no) : null;
    if (!s) return `Deckel ${no} steckt auf keiner Rolle.`;
    const rest = data.rest(s);
    const restText = rest != null && s.status !== 'new' ? ` · ${grams(rest)}` : '';
    const placeText = s.ams_unit_id ? ` · im ${escHtml(data.ams_name(s.ams_unit_id) || multicolorNameNow())} Fach ${s.ams_slot}` : s.location ? ` · ${escHtml(s.location)}` : '';
    return `<b>Deckel ${no}</b>: ${escHtml(spoolLabel(s))}\n${SPOOL_STATE_TEXT[s.status] || s.status}${restText}${placeText}`;
  }

  /**
   * Line of a hygrometer.
   * @param {Record<string, any>} h reading per storage location
   * @returns {string}
   */
  const humidityLine = (h) => {
    const value = h.error ? escHtml(h.error) : `<b>${formatNumber(h.rh, 0)} %</b>${h.temp != null ? ` · ${formatNumber(h.temp, 1)} °C` : ''}`;
    return `${h.error ? '✕' : '💧'} ${escHtml(h.loc)}: ${value}`;
  };

  /** /feuchte: humidity per storage location. @returns {string} */
  function cmdHumidity() {
    const list = data.humidity ? data.humidity() : [];
    if (!list.length) return 'Keine Hygrometer zugeordnet (Mehr › Inventur & Luftfeuchte › Luftfeuchte).';
    return `<b>Luftfeuchte im Lager</b>\n${list.map(humidityLine).join('\n')}`;
  }
  return { sorts, findSpools, spoolList, cmdStock, cmdSpool, cmdAms, cmdTight, cmdSmallParts, cmdCalibration:
    cmdCalibration, cmdLid, cmdHumidity };
}
