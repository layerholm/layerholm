// Bot commands around printers, purchasing and operations: printer status, offers, shopping and wish list, costs,
// queue, print wishes, maintenance, system status and log. Each function returns ready-made Telegram HTML.
import { escHtml, TZ } from '../util/util.js';
import { euroOrDash, formatDuration, itemName, yearMonth } from './bot-format.js';
import { multicolorNameNow } from '../core/terms.js';
import { printerStatusText, NO_DATA_TEXT } from '../printers/printer-status-text.js';
import { cutText } from '../../shared/cut-text.js';

// Shorten longer lists so that a reply stays readable
const MAX_QUEUE_LINES = 30;
const MAX_ERROR_TEXT = 200;
const BYTES_PER_GB = 1073741824;
// A lowest price only counts once there is enough price history; tolerance against rounding errors in the comparison
const MIN_HISTORY_DAYS = 3;
const PRICE_TOLERANCE = 0.005;
/** Options for the time of day in the app's time zone. @returns {Intl.DateTimeFormatOptions} */
const zoneShort = () => ({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TZ });
/** Options for the time of day in the app's time zone. @returns {Intl.DateTimeFormatOptions} */
export const zoneTime = () => ({ hour: '2-digit', minute: '2-digit', timeZone: TZ });
/** Icon per state of a wish that /wuensche lists (lib/printing/print-wishes.js WISH_OPEN_STATES). */
export const WISH_ICONS = { new: '🆕', changed: '✏️', query: '❓', accepted: '✅', printed: '🖨' };
const MONTHS = 12;
/** The month names as the app shows them, lower case */
const MONTH_NAMES = Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(2000, i, 15)).toLocaleDateString('de-DE', { month: 'long', timeZone: 'UTC' }).toLowerCase());
/**
 * Month of /kosten: "2026-10", a month name (the latest one that has begun) or nothing (current month); null = not understood.
 * @param {string} arg
 * @param {Date} [now]
 * @returns {string|null} "YYYY-MM"
 */
export function costsMonth(arg, now = new Date()) {
  const text = String(arg || '').trim().toLowerCase();
  const current = yearMonth(now);
  if (!text) return current;
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) return text;
  const month = MONTH_NAMES.indexOf(text === 'maerz' ? 'märz' : text) + 1;
  if (!month) return null;
  const year = now.getFullYear() - (month > now.getMonth() + 1 ? 1 : 0);
  return `${year}-${String(month).padStart(2, '0')}`;
}
/**
 * A line of the log without names of accounts (no names through Telegram). Failed logins name what was typed, so their quotes go entirely.
 * @param {{ area?: string, text: string }} entry
 * @param {string[]} names account names
 * @returns {string}
 */
export function withoutNames(entry, names) {
  let text = String(entry.text);
  if (/anmeld/i.test(`${entry.area || ''} ${text}`)) text = text.replace(/„[^“]*“/g, '„…“');
  for (const name of names.filter((n) => String(n).trim().length > 1)) {
    const word = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'giu'), '…');
  }
  return text;
}
// Printer states in which a print is running and progress is shown
const ACTIVE_STATES = ['RUNNING', 'PAUSE', 'PREPARE'];

/**
 * Temperature "215/220 °C" (actual/target), "–/220 °C" with the target only, or "–".
 * @param {{ cur: number|null, tgt?: number }|null|undefined} x reading
 * @returns {string}
 */
const temperature = (x) => (x && (x.cur != null || x.tgt) ? `${x.cur == null ? '–' : Math.round(x.cur)}${x.tgt ? `/${Math.round(x.tgt)}` : ''} °C` : '–');

/**
 * Energy in kWh with two decimal places.
 * @param {number} wh watt-hours
 * @returns {string}
 */
const kwh = (wh) => (wh / 1000).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Line for a printer socket without measurement. @param {{ on: boolean|null }} power @returns {string} */
const unmeasuredText = (power) => `${power.on ? 'Drucker-Dose ist an' : 'Drucker-Dose ist aus'} (misst nicht)`;

/**
 * Status reply when the printer is not connected.
 * @param {Record<string, any>} live live state
 * @returns {string}
 */
function disconnectedText(live) {
  const plug = live.power && live.power.ok ? live.power : null;
  const power = !plug ? '' : plug.w === null ? `\n⚡ ${unmeasuredText(plug)}` : `\n⚡ Strom an der Drucker-Dose: ${Math.round(plug.w)} W`;
  return `Drucker: ${escHtml(printerStatusText(live.status))}${live.error ? `. ${escHtml(live.error)}` : ''}${power}`;
}

/**
 * Progress and remaining time of a running print.
 * @param {Record<string, any>} print print state
 * @returns {string[]}
 */
function progressLines(print) {
  const end = print.remaining_min ? new Date(Date.now() + print.remaining_min * 60000).toLocaleTimeString('de-DE', zoneTime()) : '';
  const layer = print.layer != null ? `, Schicht ${print.layer}/${print.total_layers ?? '?'}` : '';
  const lines = [`${escHtml(print.title || print.file || 'Druck')}: <b>${print.percent ?? '?'} %</b>${layer}`];
  if (print.remaining_min != null) {
    const hours = Math.floor(print.remaining_min / 60), minutes = String(print.remaining_min % 60).padStart(2, '0');
    lines.push(`noch ${hours} h ${minutes} min${end ? ` (fertig ~${end})` : ''}`);
  }
  return lines;
}

/**
 * Nozzle temperatures (right nozzle first, with the side when there are two nozzles).
 * @param {Record<string, any>} live live state
 * @param {Record<string, any>|null} print print state
 * @returns {string[]}
 */
function nozzleLines(live, print) {
  return [...(live.nozzles || [])].sort((a, b) => b.id - a.id).map((z) => {
    const side = live.nozzles.length > 1 ? (z.id === 1 ? 'links' : 'rechts') : '';
    return `Düse ${side}: ${temperature(z.temp)}${z.active && print && print.state === 'RUNNING' ? ' ● druckt' : ''}`;
  });
}

/**
 * Power (Shelly): printer now, AMS combined, total today – or the measurement error.
 * @param {Record<string, any>} live live state
 * @returns {string[]}
 */
function powerLines(live) {
  if (live.power && live.power.ok) {
    const amsW = (live.ams || []).reduce((s, a) => s + (a.power_w || 0), 0);
    const today = live.power.today_wh ? ` · heute ${kwh(live.power.today_wh)} kWh` : '';
    if (live.power.w === null) return [`⚡ ${unmeasuredText(live.power)}${amsW >= 1 ? ` · ${Math.round(amsW)} W ${multicolorNameNow()}` : ''}${today}`];
    return [`⚡ Strom: <b>${Math.round(live.power.w)} W</b> Drucker${amsW >= 1 ? ` · ${Math.round(amsW)} W ${multicolorNameNow()}` : ''}${today}`];
  }
  return live.power ? [`⚡ Strom: ${escHtml(live.power.error || 'keine Messwerte')}`] : [];
}

/**
 * Drying AMS units and printer messages (HMS).
 * @param {Record<string, any>} live live state
 * @returns {{ drying: string[], hms: string[] }}
 */
function amsAndHmsLines(live) {
  const amsUnits = live.ams || [];
  const drying = amsUnits.filter((a) => a.drying)
    .map((a) => `💧 ${escHtml(a.name)} trocknet${a.dry_min ? ` (noch ${a.dry_min} min)` : ''}${a.power_w != null ? ` · ${Math.round(a.power_w)} W` : ''}`);
  let hms = [];
  if (live.hms_info && live.hms_info.length) hms = live.hms_info.map((h) => `⚠ ${h.text ? escHtml(h.text) : 'Meldung ohne Text bei Bambu'} <i>(${escHtml(h.code)})</i>`);
  else if (live.hms && live.hms.length) hms = [`⚠ ${live.hms.length} Meldung(en): ${escHtml(live.hms.join(', '))}`];
  return { drying, hms };
}

/**
 * /drucker in detail (one printer): state, progress, temperatures, power and messages.
 * @param {Record<string, any>|null} live live state
 * @returns {string}
 */
function printerDetail(live) {
  if (!live || !live.enabled) return 'Drucker-Verbindung ist ausgeschaltet.';
  if (live.status !== 'connected') return disconnectedText(live);
  if (live.silent) return `Drucker: ${NO_DATA_TEXT}`;
  const print = live.print;
  const lines = [`<b>Drucker: ${escHtml(print ? print.state_label : 'bereit')}</b>`];
  if (print && ACTIVE_STATES.includes(print.state)) lines.push(...progressLines(print));
  lines.push(...nozzleLines(live, print));
  lines.push(`Bett: ${temperature(live.bed)}${live.chamber ? ` · Bauraum: ${temperature(live.chamber)}` : ''}`);
  const { drying, hms } = amsAndHmsLines(live);
  lines.push(...drying, ...powerLines(live), ...hms);
  return lines.join('\n');
}

/**
 * Short block of one printer for several printers (readable on a phone): state, progress, drying and messages.
 * @param {string} name printer name
 * @param {Record<string, any>} live live state
 * @returns {string}
 */
function printerShort(name, live) {
  const print = live.print, connected = live.status === 'connected' && !live.silent;
  const state = live.silent ? NO_DATA_TEXT : !connected ? printerStatusText(live.status) : print ? print.state_label : 'bereit';
  const lines = [`<b>${escHtml(name)}</b>: ${escHtml(state)}`];
  if (!connected) return lines[0];
  if (print && ACTIVE_STATES.includes(print.state)) lines.push(...progressLines(print));
  const { drying, hms } = amsAndHmsLines(live);
  return [...lines, ...drying, ...hms].join('\n');
}

/**
 * Offers: target price reached, traffic light green, back in stock, or lowest price of the last few days.
 * @param {Record<string, any>[]} items shopping list entries
 * @returns {Record<string, any>[]}
 */
function dealsOf(items) {
  return items.filter((it) => it.effective_price !== null && (it.target_hit || it.signal === 'green' || it.back_link
    || (it.hist_low !== null && it.hist_days >= MIN_HISTORY_DAYS && it.effective_price <= it.hist_low + PRICE_TOLERANCE)));
}

/**
 * Reason why an entry counts as an offer.
 * @param {Record<string, any>} it shopping list entry
 * @returns {string}
 */
function dealReason(it) {
  if (it.target_hit) return `Wunschpreis ${euroOrDash(it.target_price)} erreicht`;
  if (it.back_link) return 'wieder lieferbar';
  if (it.hist_low !== null && it.effective_price <= it.hist_low + PRICE_TOLERANCE && it.hist_days >= MIN_HISTORY_DAYS) return `Tiefstpreis der letzten ${it.hist_days} Tage`;
  return 'so günstig wie zuletzt gekauft oder günstiger';
}

/**
 * Line of an offer with shop and link.
 * @param {Record<string, any>} it shopping list entry
 * @returns {string}
 */
function dealLine(it) {
  const host = it.best_host ? ` bei ${escHtml(it.best_host)}` : '';
  return `• <b>${escHtml(itemName(it))}</b>: ${euroOrDash(it.effective_price)}${host} · ${dealReason(it)}${it.best_url ? `\n  ${escHtml(it.best_url)}` : ''}`;
}

/**
 * Line of the shopping or wish list (🔥 = on offer right now).
 * @param {Record<string, any>} it entry
 * @param {Set<number>} deals IDs of the offers
 * @returns {string}
 */
function shoppingLine(it, deals) {
  const host = it.best_host ? ` (${escHtml(it.best_host)})` : '';
  const target = it.target_price ? ` · Wunsch ${euroOrDash(it.target_price)}` : '';
  return `${deals.has(it.id) ? '🔥' : '•'} ${it.qty > 1 ? `${it.qty}× ` : ''}${escHtml(itemName(it))}: ${euroOrDash(it.effective_price)}${host}${target}`;
}

/**
 * Line of a print wish – without the guest's name (owner's decision 30 Nov., review run 5 K5-2: no names in Telegram).
 * @param {Record<string, any>} w print wish
 * @returns {string}
 */
function wishLine(w) {
  const what = w.material || w.color ? ` (${escHtml([w.material, w.color].filter(Boolean).join(' '))})` : '';
  const file = w.file_name ? ` · 📎 ${w.file_state === 'clean' ? 'geprüft' : escHtml(w.file_state || '')}` : '';
  return `${WISH_ICONS[w.status] || '•'} <b>${escHtml(w.title)}</b>${w.qty > 1 ? ` × ${w.qty}` : ''}${what}${file}`;
}

/**
 * Workshop commands of the bot.
 * @param {{ data: Record<string, Function> }} ctx data = the app's data sources (live, shopping, costs …)
 * @returns {Record<string, (...args: any[]) => any>} commands (cmd…)
 */
export function createBotWorkshopCommands({ data }) {
  /** /drucker: every active printer, one in detail, several in short blocks. @returns {string} */
  function cmdPrinter() {
    const active = data.printers ? data.printers().filter((/** @type {{ live?: Record<string, any> }} */ p) => p.live && p.live.enabled) : [];
    if (active.length > 1) return active.map((/** @type {{ name: string, live: Record<string, any> }} */ p) => printerShort(p.name, p.live)).join('\n\n');
    return printerDetail(active.length ? active[0].live : data.live());
  }

  /** /angebote: what is cheap today? @returns {string} */
  function cmdOffers() {
    const deals = dealsOf(data.shopping());
    if (!deals.length) return 'Heute nichts Besonderes: kein Eintrag ist gerade besonders günstig.';
    return `<b>🔥 Heute ${deals.length === 1 ? 'ein Angebot' : `${deals.length} Angebote`}</b>\n${deals.map(dealLine).join('\n')}`;
  }

  /**
   * /warenkorb or /wunsch: shopping list or wish list with prices.
   * @param {boolean} [wish] true = wish list
   * @returns {string}
   */
  function cmdCart(wish = false) {
    const items = data.shopping().filter((it) => !!it.wish === wish);
    if (!items.length) return wish ? 'Der Wunschzettel ist leer.' : 'Der Einkaufszettel ist leer.';
    const deals = new Set(dealsOf(items).map((x) => x.id));
    const sum = items.reduce((s, it) => s + (it.line_total ?? (it.effective_price || 0) * (it.qty || 1)), 0);
    const title = `<b>${wish ? 'Wunschzettel' : 'Einkaufszettel'}: ${items.length} Posten, ca. ${euroOrDash(sum)}</b>`;
    return `${title}\n${items.map((it) => shoppingLine(it, deals)).join('\n')}${deals.size ? '\n🔥 = gerade günstig, Details mit /angebote' : ''}`;
  }

  /**
   * /kosten: expenses of a month per category.
   * @param {string} arg month "JJJJ-MM" or a month name ('' = current month)
   * @returns {string}
   */
  function cmdCosts(arg) {
    const ym = costsMonth(arg);
    if (!ym) return `Den Monat „${escHtml(arg)}“ verstehe ich nicht. Schreib z. B. /kosten 2026-10 oder /kosten Oktober.`;
    const c = data.costs(ym);
    const month = new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    if (!c.rows.length) return `Keine Ausgaben im ${month}.`;
    return `<b>Ausgaben ${month}: ${euroOrDash(c.total)}</b>\n${c.byCat.map(([cat, v]) => `• ${escHtml(cat)}: ${euroOrDash(v)}`).join('\n')}`;
  }

  /** /warteschlange: scheduled prints. @returns {string} */
  function cmdQueue() {
    const list = data.queue ? data.queue() : [];
    if (!list.length) return 'Die Warteschlange ist leer.';
    const lines = list.slice(0, MAX_QUEUE_LINES)
      .map((p, i) => `${i + 1}. ${escHtml(p.name)}${p.qty > 1 ? ` × ${p.qty}` : ''}${p.duration_s ? ` · ${formatDuration(p.duration_s)}` : ''}`);
    return `<b>Warteschlange: ${list.length} ${list.length === 1 ? 'Druck' : 'Drucke'}</b>\n${lines.join('\n')}`;
  }

  /** /wuensche: open print wishes from guests. @returns {string} */
  function cmdWishes() {
    const list = data.wishes ? data.wishes() : [];
    if (!list.length) return 'Keine offenen Druckwünsche. 🎉';
    return `<b>Druckwünsche: ${list.length} offen</b>\n${list.map(wishLine).join('\n')}`;
  }

  /** /wartung: due and soon-due maintenance per printer. @returns {string} */
  function cmdMaintenance() {
    const list = data.maintenance ? data.maintenance() : [];
    const lines = [];
    for (const p of list) {
      const dueTasks = p.tasks.filter((x) => x.due || x.soon);
      lines.push(...dueTasks.map((t) => `${t.due ? '🔧 fällig' : '⏳ bald'} · <b>${escHtml(p.printer.name)}</b>: ${escHtml(t.name || t.title || 'Aufgabe')}`));
    }
    return lines.length ? `<b>Wartung</b>\n${lines.join('\n')}` : 'Keine Wartung fällig. ✓';
  }

  /** /system: errors and notices from the services, low storage. @returns {string} */
  function cmdSystem() {
    const s = data.system ? data.system() : null;
    if (!s) return 'Status nicht verfügbar.';
    const errors = s.items.filter((i) => i.state === 'error'), warnings = s.items.filter((i) => i.state === 'warn');
    const drives = s.drives.filter((d) => d.state !== 'ok');
    const icons = { error: '✕', warn: '!' };
    const title = errors.length ? `✕ ${errors.length} Fehler` : warnings.length ? '! Läuft, etwas ist zu prüfen' : '✓ Alles läuft';
    const itemLines = [...errors, ...warnings].map((i) => `${icons[i.state]} <b>${escHtml(i.name)}</b>: ${escHtml(i.text)}`).join('\n');
    const driveLines = drives.length
      ? `\n${drives.map((d) => `💾 ${escHtml(d.path)}: nur noch ${(d.free / BYTES_PER_GB).toFixed(1).replace('.', ',')} GB frei`).join('\n')}` : '';
    return `<b>${title}</b>\n${itemLines}${driveLines}`;
  }

  /** /fehler: latest errors and warnings from the log. @returns {string} */
  function cmdError() {
    const list = data.errors ? data.errors() : [];
    if (!list.length) return 'Keine Fehler oder Warnungen im Protokoll. ✓';
    const lines = list.map((x) => {
      const area = x.area ? ` <b>${escHtml(x.area)}</b>` : '';
      const text = cutText(withoutNames(x, data.names ? data.names() : []), MAX_ERROR_TEXT);
      return `${x.level === 'error' ? '✕' : '!'} ${new Date(x.ts).toLocaleString('de-DE', zoneShort())}${area}: ${escHtml(text)}`;
    });
    return `<b>Letzte Fehler und Warnungen</b>\n${lines.join('\n')}`;
  }

  return { cmdPrinter, cmdOffers, cmdCart, cmdCosts, cmdQueue, cmdWishes, cmdMaintenance:
    cmdMaintenance, cmdSystem, cmdError };
}
