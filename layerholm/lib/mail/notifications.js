// Phone notifications (ntfy, Telegram, email): message types, quiet hours with re-sending, channels,
// stock and price alerts, daily reminders and the routes /api/notify/….
// A module of its own to keep the core lean; lib/core/extra-modules.js (createMessages) creates and wires it.
import { varietyGroupKey } from '../inventory/varieties.js';
import { isStopped, stoppedVarieties } from '../inventory/order-stopped.js';
import { sendMail, EMAIL_RE } from './mail.js';
import { errorText, hourInTimeZone, TZ, lowLimit, plural, hasLogin, LOGIN_TEXT, brokenAddress, germanDay, schemeMissing, schemeMissingText, formatEuro } from '../util/util.js';
import { readQuantity } from '../core/input-values.js';
import { sendNtfy, sendTelegram, telegramFindChat } from './notify.js';
import { isOn } from '../core/features.js';
import { settingInstruction, settingDelete } from '../core/setting-save.js';
import { MS_PER_DAY } from '../util/time-units.js';
import { multicolorNameNow, multicolorText } from '../core/terms.js';
import { withoutButtonWording } from './notify-words.js';
import { SAFETY_KIND, asSafety, configFor, storedWays, safetyReach } from './notify-safety.js';
import { enqueueMessage, enqueueOwn, dropTwin, waitingMessages, dropWaiting, keepOwed, settleWaiting, dropKeyed, stillQueued,
  QUEUE_MAX_DAYS, QUEUE_MAX_DAYS_URGENT, DAY_MS } from './notify-queue.js';
import { sampleIds } from '../db/sample-marks.js';
import { paceOf, paceDue, paceFailed, paceReset, paceHeld, isDue, nextTry, droppedAdd, droppedClear, droppedText, CONTENT_TRIES } from './retry-pace.js';
import { allOrNothing } from '../db/all-or-nothing.js';
import { placeWithPrinter } from '../db/slot-place.js';
import { plainMessage } from '../util/plain-error.js';

/** Message types (each can be switched off individually) with labels for the settings */
const NOTIFY_TYPES = {
  safety: 'Sicherheit: Rauchmelder, Notaus, Trockner lässt sich nicht ausschalten',
  print: 'Druck fertig oder abgebrochen (mit Knöpfen zum Buchen), Warteschlange und Hinweise im Druck',
  start: 'Beim Druckstart: Filament reicht evtl. nicht, falsches Material oder Start in der Ruhezeit',
  cool: 'Bett abgekühlt, Teil kann runter',
  hms: 'Druck pausiert und Druckerfehler (HMS) im Klartext',
  idle: 'Drucker im Leerlauf, auch automatisches Ausschalten',
  heat: 'Viele Drucker heizen gleichzeitig (Funktion „Heiz-Warnung“)',
  /** The name of the multicolor unit depends on the printers, hence a getter. @returns {string} */
  get low() { return 'Rolle ' + multicolorText('in der Mehrfarb-Einheit') + ' fast leer'; }, // getter: the name depends on the printers
  /** Like `low`: text with the current name. @returns {string} */
  get detected() { return 'Neu erkannt: ' + multicolorText('Mehrfarb-Einheit') + ' oder Bambu-Rolle'; },
  price: 'Preis-Hinweise (Wunschpreis, günstiger, wieder lieferbar)',
  stock: 'Sorte oder Kleinteil unter Mindestbestand',
  dry: 'Trocknen fertig oder Trockner ausgeschaltet',
  /** Like `low`: text with the current name. @returns {string} */
  get dryrec() { return 'Trocknen empfohlen (lange offen, ' + multicolorText('Mehrfarb-Einheit') + ' feucht)'; },
  shelf: 'Ladenhüter: offene Rollen lange unbenutzt (montags)',
  maint: 'Wartung fällig (je Drucker)',
  storage: 'Speicherplatz knapp / voll',
  backup: 'Sicherung: fehlgeschlagen, beschädigt, wieder in Ordnung oder Verschlüsselung geändert',
  wish: 'Druckwünsche: neu, geändert, Nachricht oder Abholtermin',
  pickup: 'Fertiges liegt noch da (Funktion „An Abholung erinnern“)',
  offer: 'Angebot über den Link angenommen oder abgelehnt (Funktion „Angebot per Link annehmen“)',
  guest_deleted: 'Gäste: Konto gelöscht oder alte App-Gäste entfernt',
  gateway: 'Gast-Zugang seit über 10 Minuten nicht erreichbar (und wieder erreichbar)',
  gateway_security: 'Gast-Zugang: Sicherheit (Anmeldeversuche, Virenfund, viele Abrufe, Programmdateien geändert; auch in der Ruhezeit)',
  certificate: 'Drucker-Zertifikat weicht ab (möglicherweise ein fremdes Gerät im Netz)',
  printer_address: 'Bambu-Drucker unter neuer IP-Adresse (Funktion „Bambu nach neuer IP wiederfinden“)',
  humid: 'Lager zu feucht (Hygrometer über Home Assistant)',
  virus: 'Virensignaturen veraltet (Prüfung der Gast-Uploads)',
  update: 'Neue Version von Layerholm erschienen (Funktion „Update-Prüfung“)',
  next: 'Vorschlag für den nächsten Druck (Funktion „Nächsten Druck vorschlagen“)',
  report: 'Monatsbericht (am 1. jedes Monats)',
  lent: 'Verliehene Rolle: überfällig oder noch im Drucker', due: 'Liefertermin eines Projekts naht / überfällig',
  power: 'Steckdosen: neu erkannt, neue IP-Adresse oder Zuordnung offen',
  dunning: 'Rechnung überfällig, nächste Mahnstufe fällig', receipt_archive: 'Belegarchiv: Belege/Kundendaten nicht abgelegt oder Datei mit anderem Inhalt' };
/** Public ntfy server, if none is entered */
const DEFAULT_NTFY_SERVER = 'https://ntfy.sh';
/** Default limit for "spool almost empty" in grams and allowed range */
const DEFAULT_LOW_G = 100;
const LOW_G_MIN = 10;
const LOW_G_MAX = 1000;
/** Default temperature for the message "bed cooled down" in °C and allowed range */
const DEFAULT_COOL_C = 35;
const COOL_C_MIN = 20;
const COOL_C_MAX = 60;
/** Last full hour of a day (quiet hours 0 to 23 o'clock) */
const MAX_HOUR = 23;
/** How often to check whether quiet hours are over and collected messages can be re-sent (1 minute) */
const QUIET_FLUSH_INTERVAL_MS = 60 * 1000;
/** From this ntfy priority on, messages are sent immediately even during quiet hours */
const URGENT_PRIORITY = 4;
/** report "almost empty" again only once the spool was clearly above the limit (no flip-flopping around the limit) */
const LOW_CLEAR_FACTOR = 1.5;
/** "Cheaper" only from 5 % below the last seen price (after rounding) */
const PRICE_DROP_FACTOR = 0.95;
const PRICE_EPSILON = 0.005;
/** Daily reminders: report at 10 o'clock local time, checked hourly for that */
const REMINDER_HOUR = 10;
const REMINDER_CHECK_MS = 3600000;
/** Delivery date: warn from 2 days before or when the remaining print time needs more than 60 % of the remaining time */
const DUE_WARN_DAYS = 2;
const DUE_BUSY_SHARE = 0.6;
const HOURS_PER_DAY = 24;

/**
 * Send the message as an email to the recipient address (empty: the sender address) (feature "email"): subject = title,
 * text + link; camera image as attachment (no video, too large).
 * @param {any} mailAccess SMTP access (mailConfig)
 * @param {{ email_to: string }} config notification settings
 * @param {any} msg message
 * @returns {Promise<void>}
 */
async function sendMessageMail(mailAccess, config, msg) {
  const text = `${String(msg.text || '').replace(/<[^<>]+>/g, '')}${msg.url ? `\n\nIn der App öffnen: ${msg.url}` : ''}\n\nLayerholm`;
  const attachments = msg.photo ? [{ filename: 'kamerabild.jpg', contentType: 'image/jpeg', content: msg.photo }] : [];
  const subject = String(msg.title || 'Layerholm').replace(/<[^<>]+>/g, '');
  await sendMail(mailAccess, { to: config.email_to || mailAccess.from, subject, text, attachments, important: msg.safety === true });
}

/**
 * Effective settings of the notifications.
 * @typedef {object} NotifyConfig
 * @property {string} channel 'ntfy' | 'telegram' | 'email' | 'off'
 * @property {string} email_to
 * @property {string} set_channel channel as stored, whatever the features say (safety messages, lib/mail/notify-safety.js)
 * @property {boolean} set_extra additional mail as stored and set up
 * @property {boolean} email_extra messages via ntfy/Telegram additionally by email (only with feature "email")
 * @property {string} ntfy_server
 * @property {string} ntfy_topic
 * @property {string} tg_token
 * @property {string} tg_chat
 * @property {string} tg_name
 * @property {Record<string, boolean>} types message type → switched on
 * @property {string} app_url address of the app for links (without trailing /)
 * @property {number} low_g
 * @property {number|null} quiet_from start of quiet hours (full hour) or null
 * @property {number|null} quiet_to end of quiet hours (full hour) or null
 * @property {number} cool_c
 * @property {string} tg_group
 * @property {string} tg_group_name
 * @property {any} tg_group_pending reported in the group, not yet confirmed ({ chat, title }) or null
 * @property {string[]} tg_group_types
 */

/**
 * Is the message one of the urgent ones (safety, emergency, data breach)? It is also repeated during quiet hours and kept longer.
 * @param {any} msg message
 * @returns {boolean}
 */
const isUrgent = (msg) => !!msg && (msg.urgent === true || msg.priority >= URGENT_PRIORITY);
/** Order in which the destinations of a message are served and named (lib/mail/notify-queue.js). */
const TARGET_ORDER = ['main', 'group', 'mail'];
/** Lane of a destination for the pace of its attempts. @param {string} target @returns {string} */
const lane = (target) => `notify:${target}`;
/** Start of the log line of a destination that did not take a message. @type {Record<string, string>} */
const TARGET_LOG = { main: 'Benachrichtigung:', group: 'Telegram-Gruppe:', mail: 'Benachrichtigung (zusätzliche E-Mail):' };
/** Start of the error text of a destination; the channel itself names itself (ntfy, Telegram, mail server). @type {Record<string, string>} */
const TARGET_PREFIX = { main: '', group: 'Telegram-Gruppe: ', mail: 'E-Mail: ' };

/**
 * Destinations of a message as the settings stand now: the channel, the Telegram group (for the chosen kinds, safety always) and the additional mail.
 * @param {any} config notification settings
 * @param {string|undefined} type message kind
 * @param {() => boolean} groupOn is the feature "Telegram group" switched on
 * @returns {string[]}
 */
function targetsNow(config, type, groupOn) {
  /** Did the user choose this kind for the group? @returns {boolean} */
  const chosen = () => config.channel === 'telegram' && !!type && config.tg_group_types.includes(type) && groupOn();
  const group = !!config.tg_group && (config.safety ? !!config.tg_token : chosen());
  return ['main', ...(group ? ['group'] : []), ...(config.channel !== 'email' && config.email_extra ? ['mail'] : [])];
}
/**
 * Send to one destination.
 * @param {string} target 'main' | 'group' | 'mail'
 * @param {any} config notification settings
 * @param {any} mailAccess SMTP access
 * @param {any} msg message
 * @returns {Promise<void>}
 */
async function sendTarget(target, config, mailAccess, msg) {
  if (target === 'mail' || (target === 'main' && config.channel === 'email')) return sendMessageMail(mailAccess, config, msg);
  if (target === 'main' && config.channel === 'ntfy') return sendNtfy({ server: config.ntfy_server, topic: config.ntfy_topic }, msg);
  if (target === 'main') return sendTelegram({ token: config.tg_token, chat: config.tg_chat }, msg);
  const { buttons, photo, video, ...plain } = msg; // buttons ("Buchen" …), camera images and time-lapse only in the own chat
  return sendTelegram({ token: config.tg_token, chat: config.tg_group }, plain.html ? { ...plain, html: withoutButtonWording(plain.html) } : plain);
}
/**
 * A waiting message that is still owed after its deadline is given up; if the channel never had it, its one-time key is released, so that
 * a condition that still holds is reported again.
 * @param {any} db database
 * @param {import('./notify-queue.js').Waiting} entry
 * @param {string[]} owed destinations still owed
 * @param {string} why error of the sending
 * @returns {string|null} note for the status page, or null if the message stays
 */
function giveUpOld(db, entry, owed, why) {
  const days = (Date.now() - new Date(entry.ts).getTime()) / DAY_MS;
  if (days <= (isUrgent(entry.msg) ? QUEUE_MAX_DAYS_URGENT : QUEUE_MAX_DAYS)) return null;
  dropWaiting(db, entry);
  if (entry.msg.queue_key && owed.includes('main')) db.prepare('DELETE FROM alert_state WHERE key = ?').run(`n:${entry.msg.queue_key}`);
  const text = `Meldung nach ${Math.floor(days)} Tagen verworfen, Versand ging nie: ${entry.msg.title}. ${why}`;
  console.error('Benachrichtigung verworfen:', text);
  return text;
}
/**
 * A destination refused the content of a message: it waits aside for that destination and does not hold the others (msg.aside).
 * After the last attempt it is given up there, with a note for the status page.
 * @param {any} db database
 * @param {import('./notify-queue.js').Waiting} entry changed in place, stored by the caller
 * @param {{ owed: string[], refused: string[], failed: Record<string, string> }} sent result of the sending
 * @returns {string[]} destinations still owed
 */
function holdRefused(db, entry, { owed, refused, failed }) {
  let left = owed;
  for (const target of refused) {
    const tries = (entry.msg.aside?.[target]?.tries ?? 0) + 1;
    if (tries >= CONTENT_TRIES) {
      left = left.filter((t) => t !== target);
      droppedAdd(db, lane(target), failed[target]);
      console.error('Benachrichtigung verworfen:', `Meldung nach ${tries} Versuchen verworfen: ${entry.msg.title}. ${failed[target]}`);
      continue;
    }
    if (tries === 1) console.error(TARGET_LOG[target], `lehnt eine Meldung ab, die nächsten gehen weiter: ${entry.msg.title}. ${failed[target]}`);
    entry.msg = { ...entry.msg, aside: { ...entry.msg.aside, [target]: { tries, next: nextTry(tries) } } };
  }
  return left;
}
/** Name of a waiting row (the id of a removed row is given out again). @param {import('./notify-queue.js').Waiting} entry */
const rowName = (entry) => `${entry.ref}|${entry.ts}`;
/** Run one job after the other, in the order they are asked for. @returns {<T>(job: () => Promise<T>) => Promise<T>} */
function oneByOne() {
  let last = Promise.resolve();
  return (job) => {
    const run = last.then(job);
    last = run.then(() => {}, () => {});
    return run;
  };
}
/**
 * Store what is still owed after the first sending.
 * @param {any} db database
 * @param {import('./notify-queue.js').Waiting} waiting its row in the queue
 * @param {{ owed: string[], refused: string[], failed: Record<string, string> }} sent
 * @param {string[]} targets destinations of the message
 * @param {Set<string>} sending rows on their way
 * @returns {boolean} true if the channel has it (or never takes it)
 */
function keepRest(db, waiting, sent, targets, sending) {
  const owed = holdRefused(db, waiting, sent);
  if (!owed.length) { dropWaiting(db, waiting); return true; }
  // a message without key that nobody took is stored as it is, so that it also goes to destinations that are switched on later
  if (waiting.msg.queue_key || sent.refused.length || owed.length < targets.length || !owed.includes('main')) settleWaiting(db, waiting, owed);
  dropTwin(db, waiting, (e) => sending.has(rowName(e)));
  return !owed.includes('main');
}
/**
 * Read the stored hour (0–23); empty or invalid → fallback value.
 * @param {any} value stored value
 * @param {number|null} fallback fallback value
 * @returns {number|null} full hour or fallback value
 */
const hourOpt = (value, fallback) => (value === '' || value === null || value === undefined ? fallback
  : Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= MAX_HOUR ? Number(value) : fallback);
/**
 * Key of a variety (manufacturer|material|color, lowercase).
 * @type {(variety: any) => string}
 */
const sortKeyOf = varietyGroupKey;
/**
 * Does the spool count toward stock? Samples do not.
 * @param {any} spool spool
 * @returns {boolean} true if it is stock
 */
const inStock = (spool) => !spool.is_sample;
/**
 * What the settings page shows about the additional mail.
 * @param {any} settings stored settings
 * @param {{ email_extra: boolean }} config notification settings
 * @param {string|null} error why the last additional mail failed
 * @returns {{ mail_server: boolean, mail_error: string|null }} mail server set up; error only while the additional mail is on
 */
const mailState = (settings, config, error) => ({ mail_server: isOn(settings, 'email') && !!settings.smtp_host, mail_error: config.email_extra ? error : null });
/** "1 Tag", otherwise "N Tage". @param {number} n @returns {string} */
const daysText = (n) => `${n} ${plural(n, 'Tag', 'Tage')}`;
/**
 * Text for the deadline.
 * @param {number} days days until the delivery date (negative = overdue)
 * @returns {string} e.g. "noch 3 Tage"
 */
const dueLabel = (days) => (days < 0 ? `${daysText(-days)} überfällig` : days === 0 ? 'heute fällig' : `noch ${daysText(days)}`);

/**
 * Quiet hours have a start and an end, or neither: half of it would be stored and do nothing.
 * @param {any} HttpError
 * @param {Record<string, any>} settings as stored
 * @param {Record<string, any>} body form data
 */
function quietHoursWhole(HttpError, settings, body) {
  const [from, to] = ['quiet_from', 'quiet_to'].map((k) => (k in body ? body[k] : settings[`notify_${k}`]));
  if (hourOpt(from, null) === null !== (hourOpt(to, null) === null)) throw new HttpError(400, 'Ruhezeit: Fülle beide Zeiten aus oder lass beide leer');
}

/**
 * Validate and save the notification settings from the form (channel, credentials, quiet hours, limits).
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {import('../core/types.js').HttpErrorClass} deps.HttpError
 * @param {() => object} deps.getSettings
 * @param {(key: string) => boolean} deps.featOn
 * @param {() => any} deps.publicNotifyConfig settings for the UI (without bot token)
 * @returns {{ saveNotifyConfig: (body: any, host?: string) => any }}
 */
function createReportSettings({ db, HttpError, getSettings, featOn, publicNotifyConfig }) {
  /** Bot token: "-" deletes, empty keeps the old one. @param {string} token @param {(k: string, v: any) => void} set @returns {void} */
  function saveTelegramToken(token, set) {
    if (token === '-') { set('tg_token', undefined); return; }
    if (!token) return;
    if (!/^\d+:[\w-]{20,}$/.test(token)) throw new HttpError(400, 'Bot-Token sieht nicht richtig aus (Zahl:Buchstaben…)');
    set('tg_token', token);
  }
  /**
   * Save the start or end of quiet hours (full hour); empty = quiet hours off.
   * @param {string} field 'quiet_from' | 'quiet_to'
   * @param {any} value hour
   * @param {(k: string, v: any) => void} set
   * @returns {void}
   */
  function saveQuietHour(field, value, set) {
    const hour = value === '' || value === null ? null : Number(value);
    if (hour !== null && !(Number.isInteger(hour) && hour >= 0 && hour <= MAX_HOUR)) throw new HttpError(400, 'Ruhezeit: volle Stunde 0 bis 23');
    set(`notify_${field}`, hour ?? undefined);
  }
  /**
   * Validate and save channel and credentials (email, ntfy, Telegram) – only the fields present in the body.
   * @param {any} body form data
   * @param {(k: string, v: any) => void} set store a setting
   * @returns {void}
   */
  function saveChannelSettings(body, set) {
    if ('channel' in body) {
      set('notify_channel', ['ntfy', 'telegram'].includes(body.channel) || (body.channel === 'email' && featOn('email')) ? body.channel : 'off');
    }
    if ('email_extra' in body) set('notify_email_extra', body.email_extra === true || body.email_extra === 'on');
    if ('email_to' in body) {
      const value = String(body.email_to || '').trim();
      if (value && !EMAIL_RE.test(value)) throw new HttpError(400, 'E-Mail-Adresse für Meldungen ungültig');
      set('notify_email_to', value);
    }
    if ('ntfy_server' in body) {
      const value = String(body.ntfy_server || '').trim() || DEFAULT_NTFY_SERVER;
      if (!/^https?:\/\//i.test(value)) throw new HttpError(400, 'ntfy-Server muss mit https:// oder http:// beginnen');
      if (hasLogin(value)) throw new HttpError(400, LOGIN_TEXT);
      if (brokenAddress(value, /** @type {any} */ (getSettings()).ntfy_server)) throw new HttpError(400, 'ntfy-Server ungültig (Beispiel: https://ntfy.sh)');
      set('ntfy_server', value);
    }
    if ('ntfy_topic' in body) {
      const value = String(body.ntfy_topic || '').trim();
      if (value && !/^[\w-]{6,64}$/.test(value)) throw new HttpError(400, 'Thema: 6–64 Zeichen, nur Buchstaben, Ziffern, - und _');
      set('ntfy_topic', value);
    }
    if ('tg_token' in body) saveTelegramToken(String(body.tg_token || '').trim(), set);
    if ('tg_chat' in body) set('tg_chat', String(body.tg_chat || '').trim());
  }
  /** Address of the app as typed: it goes into links, so it has to be a web address. A stored one stays as it is. @param {any} body @param {(k: string, v: any) => void} set */
  function saveAppUrl(body, set) {
    const appUrl = String(body.app_url || '').trim().replace(/(?<!\/)\/+$/, '');
    const stored = /** @type {any} */ (getSettings()).notify_app_url;
    if (schemeMissing(appUrl) && appUrl !== stored) throw new HttpError(400, schemeMissingText('Adresse der App', 'http://192.168.1.50:3000'));
    if (brokenAddress(appUrl, stored)) throw new HttpError(400, 'Adresse der App ungültig (Beispiel: http://192.168.1.50:3000)');
    if (appUrl && appUrl !== stored && !/^https?:\/\//i.test(appUrl)) throw new HttpError(400, 'Adresse der App muss mit http:// oder https:// beginnen');
    if (appUrl !== stored && hasLogin(appUrl)) throw new HttpError(400, LOGIN_TEXT);
    if ('app_url' in body && appUrl) set('notify_app_url', appUrl);
  }
  /**
   * Save the notification settings from the form (PUT /api/notify/config). All fields are checked first: one that is wrong changes nothing.
   * @param {any} body form data
   * @param {string} [host] host under which the phone currently calls the app
   * @returns {any} new settings
   */
  function saveNotifyConfig(body, host) {
    /** @type {[string, any][]} */
    const writes = [];
    collectWrites(body, host, (k, v) => writes.push([k, v]));
    const upsert = settingInstruction(db);
    allOrNothing(db, () => {
      for (const [k, v] of writes) if (v === undefined) settingDelete(db, k); else upsert.run(k, JSON.stringify(v));
      TARGET_ORDER.forEach((t) => { paceReset(db, lane(t)); droppedClear(db, lane(t)); }); // settings changed by hand: try again within a minute
    });
    return publicNotifyConfig();
  }
  /** Check the form and note what to write (error 400 before anything is stored). @param {any} body @param {string|undefined} host @param {(k: string, v: any) => void} set */
  function collectWrites(body, host, set) {
    saveChannelSettings(body, set);
    if (body.types && typeof body.types === 'object') {
      // kinds that were not sent stay as they are
      const types = { ...(/** @type {any} */ (getSettings())).notify_types, ...body.types };
      set('notify_types', Object.fromEntries(Object.keys(NOTIFY_TYPES).map((k) => [k, k === SAFETY_KIND || types[k] !== false])));
    }
    if ('low_g' in body) {
      const value = Math.round(readQuantity(body.low_g) ?? NaN);
      if (!(value >= LOW_G_MIN && value <= LOW_G_MAX)) throw new HttpError(400, 'Grenze für „fast leer“: 10 bis 1000 g');
      set('notify_low_g', value);
    }
    for (const k of ['quiet_from', 'quiet_to']) if (k in body) saveQuietHour(k, body[k], set);
    if ('quiet_from' in body || 'quiet_to' in body) quietHoursWhole(HttpError, /** @type {any} */ (getSettings()), body);
    if ('cool_c' in body) {
      const value = Math.round(Number(body.cool_c));
      if (!(value >= COOL_C_MIN && value <= COOL_C_MAX)) throw new HttpError(400, 'Bett abgekühlt: 20 bis 60 °C');
      set('notify_cool_c', value);
    }
    // without an own entry: the way the phone currently calls the app
    if (host && !(/** @type {any} */ (getSettings())).notify_app_url) set('notify_app_url', `http://${host}`);
    saveAppUrl(body, set);
  }
  return { saveNotifyConfig };
}

/**
 * Stock and price alerts: spools in the AMS almost empty, varieties below minimum stock (each once, until it
 * improves again), prices of the shopping list (target price, cheaper, available again).
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {() => string} deps.today
 * @param {(spool: object) => number|null} deps.effRemaining
 * @param {(spool: object) => string} deps.spoolLabel
 * @param {() => object[]} deps.listShopping shopping list with prices
 * @param {() => NotifyConfig} deps.notifyConfig effective settings
 * @param {(type: string, key: string|null, msg: any) => Promise<boolean>} deps.notify send a message
 * @param {(key: string) => any} deps.clearNotify release a one-time key
 * @param {(key: string) => boolean} deps.featOn is a feature switched on?
 * @returns {{ checkPriceAlerts: () => Promise<void>, stockTick: () => Promise<void> }}
 */
function createStockHints({ db, today, effRemaining, spoolLabel, listShopping, notifyConfig, notify, clearNotify, featOn }) {
  /**
   * Report spools in the AMS that are almost empty – with a note on whether identical spools are in storage.
   * @param {NotifyConfig} config settings (limit low_g)
   * @param {any[]} spools all non-empty spools
   * @returns {Promise<void>}
   */
  async function checkLowSpools(config, spools) {
    const units = new Map(db.prepare('SELECT id, name FROM ams_units').all().map((u) => [u.id, u.name]));
    for (const spool of spools.filter((x) => x.ams_unit_id)) {
      const remaining = effRemaining(spool);
      if (remaining === null) continue;
      const limit = lowLimit(spool.weight_g, config.low_g);
      if (remaining > limit * LOW_CLEAR_FACTOR) clearNotify(`low:${spool.id}`);
      if (remaining > limit) continue;
      const spare = spools.filter((x) => x.id !== spool.id && !x.ams_unit_id && inStock(x) && sortKeyOf(x) === sortKeyOf(spool)).length;
      const rebuy = featOn('shopping') && !isStopped(stoppedVarieties(db), spool);
      const none = `Keine weitere Rolle im Lager.${rebuy ? ' Du kannst sie auf den Einkaufszettel setzen.' : ''}`;
      const spareText = spare ? `Im Lager: ${spare} ${spare === 1 ? 'Rolle' : 'Rollen'}.` : none;
      const unit = placeWithPrinter(db, spool.ams_unit_id, units.get(spool.ams_unit_id) || multicolorNameNow());
      await notify('low', `low:${spool.id}`, {
        title: '🧵 Rolle fast leer', tags: ['warning'], hash: featOn('ams') ? '#ams' : '#stock',
        text: `${spoolLabel(spool)} (${unit}, Fach ${spool.ams_slot}) hat nur noch ${Math.round(remaining)} g. ${spareText}`,
      });
    }
  }
  /**
   * Check varieties with minimum stock; report if too few spools are available.
   * @param {any[]} spools non-empty spools
   * @returns {Promise<void>}
   */
  async function checkMinStock(spools) {
    const stopped = stoppedVarieties(db);
    for (const sort of db.prepare('SELECT * FROM sorts WHERE min_stock IS NOT NULL AND min_stock > 0').all()) {
      const key = sortKeyOf(sort);
      const available = spools.filter((x) => inStock(x) && sortKeyOf(x) === key).length;
      if (available >= sort.min_stock || Object.hasOwn(stopped, key)) { clearNotify(`stock:${key}`); continue; }
      await notify('stock', `stock:${key}`, {
        title: '📦 Mindestbestand unterschritten', hash: featOn('shopping') ? '#purchase' : '#stock',
        text: `${[sort.manufacturer, sort.material, sort.color].filter(Boolean).join(' ')}: noch ${available} von mindestens ${sort.min_stock}.`,
      });
    }
  }
  /** Check stock alerts (almost empty spools, minimum stock). @returns {Promise<void>} */
  async function checkStockAlerts() {
    const config = notifyConfig(); // no look at the channel: notify() also serves the webhooks
    const samples = sampleIds(db, 'spools'); // invented rolls raise no message
    const spools = db.prepare("SELECT * FROM spools WHERE status <> 'empty'").all().filter((s) => !samples.has(s.id));
    await checkLowSpools(config, spools);
    await checkMinStock(spools);
  }
  /**
   * Price alerts for a shopping list entry: target price reached, clearly cheaper, available again.
   * @param {any} item entry (effective_price, target_hit, shop_available …)
   * @param {any} getAlertValue prepared query (remembered value)
   * @param {any} setAlertValue prepared statement (remember the value)
   * @returns {Promise<void>}
   */
  async function priceAlertsFor(item, getAlertValue, setAlertValue) {
    const price = item.effective_price;
    const name = item.kind === 'spool' ? [item.manufacturer, item.material, item.color].filter(Boolean).join(' ') : item.description;
    const where = item.best_host ? ` bei ${item.best_host}` : '';
    if (item.target_hit) {
      await notify('price', `price:t:${item.id}:${price.toFixed(2)}`, { title: '💶 Wunschpreis erreicht', hash: '#purchase', tags: ['moneybag'],
        text: `${name}: ${formatEuro(price)}${where} (Wunsch ${formatEuro(Number(item.target_price))})` });
    }
    const prevRow = getAlertValue.get(`n:plast:${item.id}`);
    const prev = prevRow ? Number(prevRow.value) : null;
    if (prev !== null && price <= prev * PRICE_DROP_FACTOR - PRICE_EPSILON && !item.target_hit) {
      await notify('price', `price:d:${item.id}:${price.toFixed(2)}`, { title: '📉 Günstiger geworden', hash: '#purchase',
        text: `${name}: ${formatEuro(prev)} → ${formatEuro(price)}${where}` });
    }
    setAlertValue.run(`n:plast:${item.id}`, String(price));
    const back = item.back_link; // any shop link of the entry, not only the first one
    if (back) {
      const text = `${name}${back.host ? ` bei ${back.host}` : ''}: ${formatEuro(back.price ?? price)}`;
      await notify('price', `price:b:${item.id}:${today()}`, { title: '✅ Wieder lieferbar', hash: '#purchase', text });
    }
  }
  /** Check shopping list prices: target price reached, clearly cheaper, available again. @returns {Promise<void>} */
  async function checkPriceAlerts() {
    if (!featOn('shopping')) return;
    const getAlertValue = db.prepare('SELECT value FROM alert_state WHERE key = ?');
    const setAlertValue = db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)');
    for (const item of listShopping()) {
      if (/** @type {any} */ (item).effective_price === null) continue;
      await priceAlertsFor(item, getAlertValue, setAlertValue);
    }
  }
  /** Check stock alerts, only log errors (for the timer). @returns {Promise<void>} */
  const stockTick = () => checkStockAlerts().catch((e) => console.error('Bestands-Hinweise:', errorText(e)));
  return { checkPriceAlerts, stockTick };
}

/**
 * Daily reminders (at 10 o'clock local time, once per day and case): dunning levels, lent spools, delivery dates.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {(key: string) => boolean} deps.featOn
 * @param {(type: string, key: string|null, msg: any) => Promise<boolean>} deps.notify send a message
 * @returns {{ startDailyReminders: (modules: { dunning: object, stockTools: object, assist: object, pickupDue: () => any[] }) => void }}
 */
function createReminders({ db, featOn, notify }) {
  /** Report invoices whose next dunning level is due (once a day per invoice and level). @param {any} dunning @returns {void} */
  function remindDunning(dunning) {
    if (!featOn('dunning') || !featOn('invoicing')) return;
    try {
      for (const x of dunning.dueReminders().filter((/** @type {any} */ d) => !d.sample)) { // a sample invoice is shown, never reported
        notify('dunning', `dun:${x.id}:${x.next_level}`, { title: `🧾 ${x.next_title} für Rechnung ${x.no}?`, hash: '#dunnings',
          text: `${daysText(x.days_overdue)} überfällig · offen ${formatEuro(x.total_due)}${x.fees_open ? ' mit Mahngebühr' : ''}. An wen, steht in der App` }); // no names (K5-10)
      }
    } catch (e) { console.error('Mahnwesen:', errorText(e)); }
  }
  /**
   * Report lent spools whose return date has passed.
   * @param {any} stockTools
   * @param {string} day JJJJ-MM-TT
   * @returns {void}
   */
  function remindLent(stockTools, day) {
    if (!featOn('lent')) return;
    for (const spool of stockTools.overdueLent(day)) {
      notify('lent', `lent:${spool.id}:${day}`, { title: `📦 ${spool.label} ist noch verliehen`, hash: '#stock-tools?t=lent',
        text: `Verliehen seit ${germanDay(spool.lent_at) || '?'}, zurück sollte sie bis ${germanDay(spool.lent_until)}. An wen, steht in der App.` }); // without names (K5-10)
    }
  }
  /**
   * Check a project's delivery date: remaining print time against the remaining days.
   * @param {any} assist assist module (plannedList)
   * @param {any} project project { id, name, due_date }
   * @param {string} day JJJJ-MM-TT
   * @returns {void}
   */
  function remindDueProject(assist, project, day) {
    const progress = assist.plannedList(project.id).progress;
    if (!progress || progress.ready >= progress.total) return;
    // calendar days: with the clock time, yesterday counted as „today“ and today as „1 day left“
    const days = Math.round((Date.parse(`${project.due_date}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / MS_PER_DAY);
    if (days > DUE_WARN_DAYS && progress.left_hours <= Math.max(0, days) * HOURS_PER_DAY * DUE_BUSY_SHARE) return;
    notify('due', `due:${project.id}:${day}`, { title: `📅 Liefertermin ${project.name}`, hash: '#projects',
      text: `${dueLabel(days)} · ${progress.ready} von ${progress.total} ${progress.total === 1 ? 'Teil' : 'Teilen'} fertig`
        + ` · noch ca. ${String(progress.left_hours).replace('.', ',')} h Druck` });
  }
  /**
   * Check all open projects with a delivery date.
   * @param {any} assist assist module
   * @param {string} day JJJJ-MM-TT
   * @returns {void}
   */
  function remindDueDates(assist, day) {
    if (!featOn('delivery_date')) return;
    const projects = db.prepare("SELECT id, name, due_date FROM projects WHERE closed = 0 AND COALESCE(due_date, '') <> ''").all();
    const samples = sampleIds(db, 'projects');
    for (const project of projects.filter((p) => !samples.has(Number(p.id)))) remindDueProject(assist, project, day);
  }
  /** Report finished things that lie around, once each and again only after „Später erinnern“; no names. @param {() => any[]} pickupDue @returns {void} */
  function remindPickup(pickupDue) {
    const samples = { wish: sampleIds(db, 'wishes'), project: sampleIds(db, 'projects') };
    for (const x of pickupDue().filter((d) => !samples[d.kind === 'wish' ? 'wish' : 'project'].has(Number(d.id)))) {
      notify('pickup', `pickup:${x.key}:${x.later || ''}`, { title: '📦 Noch nicht abgeholt', hash: x.kind === 'wish' ? '#wishes' : '#projects',
        text: `${x.kind === 'wish' ? 'Ein Druckwunsch' : 'Ein Projekt'} ist seit ${x.waited} ${plural(x.waited, 'Tag', 'Tagen')} fertig und noch da. `
          + 'Welcher, steht in der App.' });
    }
  }
  /**
   * Daily reminders (lent spools, dunning levels, delivery dates, pickup) – checked hourly, reported at 10 o'clock.
   * Call only once dunning, storage tools and assist have been created.
   * @param {{ dunning: object, stockTools: object, assist: object, pickupDue: () => any[] }} modules
   * @returns {void}
   */
  function startDailyReminders({ dunning, stockTools, assist, pickupDue }) {
    setInterval(() => {
      try {
        const now = new Date();
        if (Number(now.toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', hour12: false })) !== REMINDER_HOUR) return;
        const day = now.toLocaleDateString('sv-SE', { timeZone: TZ });
        remindDunning(dunning);
        remindLent(stockTools, day);
        remindDueDates(assist, day);
        remindPickup(pickupDue);
      } catch (e) { console.error('Erinnerungen:', errorText(e)); }
    }, REMINDER_CHECK_MS).unref();
  }
  return { startDailyReminders };
}

/**
 * Delivery of one message to its destinations: each on its own, with what is still owed kept in the queue and the last error per destination.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {(key: string) => boolean} deps.featOn
 * @param {() => NotifyConfig} deps.notifyConfig effective settings
 * @param {() => any} deps.mailConfig SMTP access
 * @returns {{ errors: Map<string, string>, sending: Set<string>, targetsOf: (config: any, type?: string) => string[], lastError: () => string|null,
 *   deliver: Function, behindBacklog: (config: any, targets: string[], before: string) => string[],
 *   owedOf: (config: any, entry: import('./notify-queue.js').Waiting) => string[],
 *   flushOne: (config: any, entry: import('./notify-queue.js').Waiting, probe: Set<string>, stuck: Set<string>) => Promise<string[]> }}
 */
function createDelivery({ db, featOn, notifyConfig, mailConfig }) {
  /** Last error of each destination; cleared when that destination takes a message again. After a restart from the stored pace.
   * @type {Map<string, string>} */
  const errors = new Map(TARGET_ORDER.flatMap((t) => { const pace = paceOf(db, lane(t)); return pace ? [[t, pace.reason]] : []; }));
  /** Queue entries that are on their way, by rowName. @type {Set<string>} */
  const sending = new Set();
  /** Destinations as the settings stand now. @param {any} config @param {string} [type] @returns {string[]} */
  const targetsOf = (config, type) => targetsNow(config, type, () => featOn('tg_group'));
  /** What the status page shows: the last error of every destination that is switched on. @returns {string|null} */
  function lastError() {
    const config = notifyConfig();
    /** @type {Record<string, boolean>} */
    const on = { main: true, group: !!config.tg_group && config.channel === 'telegram' && featOn('tg_group'), mail: config.email_extra && config.channel !== 'email' };
    return TARGET_ORDER.filter((t) => on[t]).flatMap((t) => [errors.get(t), dropNote(t)]).filter(Boolean).join(' · ') || null;
  }
  /** Note about messages given up for a destination, or null. @param {string} target */
  function dropNote(target) {
    const note = droppedText(db, lane(target));
    return note && `${TARGET_PREFIX[target]}${note} Eine Testnachricht entfernt den Hinweis.`;
  }
  /**
   * Send to one destination and remember its last error.
   * @param {string} target 'main' | 'group' | 'mail'
   * @param {any} config settings
   * @param {any} msg message
   * @returns {Promise<{ text: string, refused: boolean }|null>} what went wrong, or null if it arrived
   */
  async function deliverTo(target, config, msg) {
    try { await sendTarget(target, config, mailConfig(), msg); errors.delete(target); paceReset(db, lane(target)); return null; } catch (e) {
      // the group's prefix already says Telegram
      const text = `${TARGET_PREFIX[target]}${target === 'group' ? errorText(e).replace(/^Telegram: /, '') : errorText(e)}`;
      const { refused, waitMs } = /** @type {{ refused?: boolean, waitMs?: number }} */ (e);
      errors.set(target, text);
      // refused for its content: the destination works, only this message waits aside (holdRefused)
      if (refused) paceReset(db, lane(target));
      else if (paceFailed(db, lane(target), text, waitMs)) console.error(TARGET_LOG[target], errorText(e));
      return { text, refused: !!refused };
    }
  }
  /**
   * Send to each destination on its own: a failure at one does not keep the message from the others.
   * @param {any} config settings
   * @param {any} msg message { title, text, url?, photo?, video?, buttons? … }
   * @param {string[]} targets destinations
   * @param {import('./notify-queue.js').Waiting|null} entry its row in the queue: keeps what is still owed after every success
   * @param {string[]} [held] destinations that are not tried now; they stay owed
   * @returns {Promise<{ owed: string[], failed: Record<string, string>, refused: string[] }>} destinations that did not take it, with their
   *   errors; refused = those that do not want this message
   */
  async function deliver(config, msg, targets, entry, held = []) {
    let owed = targets;
    /** @type {Record<string, string>} */
    const failed = {};
    const refused = /** @type {string[]} */ ([]);
    for (const target of targets.filter((t) => !held.includes(t))) {
      const error = await deliverTo(target, config, msg);
      if (error?.refused) refused.push(target);
      if (error) { failed[target] = error.text; continue; }
      owed = owed.filter((t) => t !== target);
      if (entry && owed.length) keepOwed(db, entry, owed); else if (entry) dropWaiting(db, entry); // noted at once: nothing sends it again
    }
    return { owed, failed, refused };
  }
  /**
   * Send one waiting message to the destinations still owed; it leaves the queue only as far as it arrived.
   * A destination that does not take messages is only tried when its pause is over (urgent messages: every time).
   * @param {any} config settings
   * @param {import('./notify-queue.js').Waiting} entry
   * @param {Set<string>} probe destinations to try once although their pause is not over
   * @param {Set<string>} stuck destinations that did not take an older message in this run
   * @returns {Promise<string[]>} destinations that did not get it: newer messages wait behind it there
   */
  async function flushOne(config, entry, probe, stuck) {
    const targets = owedOf(config, entry);
    if (!targets.length) { discard(config, entry); return []; } // the destination it waited for, or its kind, is switched off
    const held = targets.filter((t) => mustWait(entry, t, probe, stuck));
    const when = new Date(entry.ts).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
    const sent = await deliver(config, { ...entry.msg, title: `${entry.msg.quiet ? '🌙 ' : ''}${when} · ${entry.msg.title}` }, targets, entry, held);
    const owed = holdRefused(db, entry, sent);
    if (!owed.length) { dropWaiting(db, entry); return []; }
    const blocked = owed.filter((t) => !entry.msg.aside?.[t]);
    const note = giveUpOld(db, entry, owed, owed.map((t) => sent.failed[t] ?? errors.get(t)).filter(Boolean).join(' · '));
    if (note) errors.set(owed[0], note);
    else if (owed.length < targets.length || sent.refused.length || !owed.includes('main')) settleWaiting(db, entry, owed); // unchanged: stays as stored
    return blocked;
  }
  /**
   * A waiting message nobody wants any more. If the phone never had it, its one-time key is released, so that a condition that still
   * holds is reported again once the kind is switched on.
   * @param {any} config
   * @param {import('./notify-queue.js').Waiting} entry
   */
  function discard(config, entry) {
    dropWaiting(db, entry);
    const key = entry.msg.queue_key;
    if (config.types[entry.type] === false && key && (!entry.msg.to || entry.msg.to.includes('main'))) db.prepare('DELETE FROM alert_state WHERE key = ?').run(`n:${key}`);
  }
  /**
   * Is a destination not tried for this waiting message now? Refused content waits for its own time, urgent messages or not.
   * @param {import('./notify-queue.js').Waiting} entry
   * @param {string} target
   * @param {Set<string>} probe destinations to try once although their pause is not over
   * @param {Set<string>} stuck destinations that did not take an older message in this run
   * @returns {boolean}
   */
  function mustWait(entry, target, probe, stuck) {
    const aside = entry.msg.aside?.[target];
    if (aside && !isDue(aside.next)) return true;
    if (isUrgent(entry.msg)) return false;
    return stuck.has(target) || paceHeld(db, lane(target)) || (!probe.delete(target) && !paceDue(db, lane(target)));
  }
  /** Destinations a waiting message is still owed to. @param {any} base @param {import('./notify-queue.js').Waiting} entry @returns {string[]} */
  function owedOf(base, entry) {
    const config = configFor(base, entry.type);
    if (config.types[entry.type] === false) return []; // switched off while it waited
    const configured = targetsOf(config, entry.type);
    return entry.msg.to ? configured.filter((t) => entry.msg.to.includes(t)) : configured;
  }
  /**
   * Destinations that still have older messages waiting (after an outage, or collected during quiet hours): a new message must not
   * overtake those. An urgent one that is on its way does not count, it goes beside the others anyway.
   * @param {any} config settings
   * @param {string[]} targets
   * @param {string} before time of the new message
   * @returns {string[]}
   */
  function behindBacklog(config, targets, before) {
    const older = waitingMessages(db).filter((e) => e.ts < before && !(sending.has(rowName(e)) && isUrgent(e.msg)));
    const waiting = older.flatMap((e) => owedOf(config, e).filter((t) => !e.msg.aside?.[t]));
    return targets.filter((t) => waiting.includes(t));
  }
  return { errors, sending, targetsOf, lastError, deliver, flushOne, behindBacklog, owedOf };
}

/**
 * The waiting messages are sent again, once a minute (those collected during quiet hours in the morning, the others when the pause of
 * their destination is over).
 * @param {object} deps
 * @param {any} deps.db
 * @param {() => NotifyConfig} deps.notifyConfig
 * @param {(config: NotifyConfig) => boolean} deps.isQuiet
 * @param {ReturnType<typeof createDelivery>} deps.delivery
 * @returns {{ flushQuiet: (probe?: Set<string>, before?: string) => Promise<void>,
 *   catchUp: (config: any, targets: string[], entry: import('./notify-queue.js').Waiting) => Promise<string[]> }}
 */
function createResend({ db, notifyConfig, isQuiet, delivery }) {
  const { sending, flushOne, behindBacklog, owedOf } = delivery;
  /** Queue runs never overlap. */
  const runAlone = oneByOne();
  /**
   * Re-send waiting messages, in the order they came in.
   * @param {Set<string>} [probe] destinations to try once although their pause is not over
   * @param {string} [before] only the messages older than this
   * @returns {Promise<void>}
   */
  const flushQuiet = (probe = new Set(), before = undefined) => runAlone(() => flushRun(probe, before));
  /** One run: send first, then delete (on error the message stays). @param {Set<string>} probe @param {string} [before] */
  async function flushRun(probe, before) {
    const config = notifyConfig();
    if (config.channel === 'off' && config.set_channel === 'off') return;
    const run = { config, probe, quiet: isQuiet(config), stuck: /** @type {Set<string>} */ (new Set()), seen: /** @type {Set<string>} */ (new Set()) };
    for (let entry = nextOf(run, before); entry; entry = nextOf(run, before)) await flushEntry(entry, run);
  }
  /**
   * The oldest message this run has not looked at, read anew each time: while one is on its way, others are sent, replaced or moved.
   * @param {{ seen: Set<string> }} run
   * @param {string} [before]
   * @returns {import('./notify-queue.js').Waiting|undefined}
   */
  function nextOf(run, before) {
    /** Stays the same when a row moves beside the table. @param {import('./notify-queue.js').Waiting} e */
    const mark = (e) => `${e.ts}|${e.type}|${e.msg.title}|${e.msg.text}`;
    const entry = waitingMessages(db).find((e) => !run.seen.has(mark(e)) && !(before && e.ts >= before));
    if (entry) run.seen.add(mark(entry));
    return entry;
  }
  /**
   * One row of a run; during quiet hours only urgent ones. What cannot go now holds back the newer ones of its destinations.
   * @param {import('./notify-queue.js').Waiting} entry
   * @param {{ config: any, probe: Set<string>, quiet: boolean, stuck: Set<string> }} run
   */
  async function flushEntry(entry, run) {
    const config = configFor(run.config, entry.type);
    if (config.channel === 'off') return; // a safety message has its ways although the feature is off
    const urgent = isUrgent(entry.msg), name = rowName(entry);
    if (sending.has(name) || (run.quiet && !urgent)) {
      if (!urgent) owedOf(config, entry).filter((t) => !entry.msg.aside?.[t]).forEach((t) => run.stuck.add(t));
      return;
    }
    sending.add(name);
    try { (await flushOne(config, entry, run.probe, run.stuck)).forEach((t) => run.stuck.add(t)); } finally { sending.delete(name); }
  }
  /**
   * Before a new message goes out, the older ones of its destinations are tried once. It stays behind them if they do not arrive.
   * @param {NotifyConfig} config
   * @param {string[]} targets destinations of the new message
   * @param {import('./notify-queue.js').Waiting} entry its row in the queue
   * @returns {Promise<string[]>} destinations the new message must not be sent to yet
   */
  async function catchUp(config, targets, entry) {
    const behind = behindBacklog(config, targets, entry.ts);
    if (!behind.length) return behind;
    await flushQuiet(new Set(behind), entry.ts);
    return behindBacklog(config, behind, entry.ts);
  }
  setInterval(() => flushQuiet().catch((e) => console.error('Benachrichtigung (Ruhezeit nachschicken):', errorText(e))), QUIET_FLUSH_INTERVAL_MS).unref();
  return { flushQuiet, catchUp };
}

/**
 * Remember the key as "reported".
 * @param {import('../core/types.js').Db} db
 * @param {string} key message key
 * @returns {boolean} false if it already was
 */
function markSentOnce(db, key) {
  if (db.prepare('SELECT 1 FROM alert_state WHERE key = ?').get(`n:${key}`)) return false;
  db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(`n:${key}`, new Date().toISOString());
  return true;
}

/**
 * Create the notification module. On creation it starts the timer that re-sends messages collected during quiet hours
 * (every minute) – so the core (lib/core/extra-modules.js) creates it early, so that collected messages also go out after a restart.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {import('../core/types.js').HttpErrorClass} deps.HttpError
 * @param {() => string} deps.today
 * @param {(table: string, id: number) => object|undefined} deps.getRow
 * @param {(req: object) => Promise<object>} deps.readBody
 * @param {(res: object, status: number, body: any) => true} deps.reply
 * @param {(key: string, value: any) => any} deps.setSettingValue
 * @param {(url: URL) => number} deps.queryId
 * @param {() => object} deps.getSettings
 * @param {(spool: object) => number|null} deps.effRemaining
 * @param {(spool: object) => string} deps.spoolLabel
 * @param {() => object[]} deps.listShopping shopping list with prices (for price alerts)
 * @param {(key: string) => boolean} deps.featOn
 * @param {() => object|null} deps.getInterface webhooks (lib/core/interface.js, created only later)
 * @param {(type: string, key: string|null, msg: object) => void} deps.eventFromNotify record the message with the print job
 * @param {(jobId: number) => object} deps.buildJobDoneMsg done message of a job (for the preview)
 * @returns {{ NOTIFY_TYPES: Record<string, string>, notifyConfig: Function, mailConfig: Function, notify: Function, clearNotify: Function, withdraw: Function,
 *   checkPriceAlerts: Function, stockTick: Function, notifyRoutes: Function, startDailyReminders: Function, lastError: () => string|null, flushQuiet: () => Promise<void> }}
 */
export function createNotifications({ db, HttpError, today, getRow, readBody, reply, setSettingValue, queryId, getSettings, effRemaining,
  spoolLabel, listShopping, featOn, getInterface, eventFromNotify, buildJobDoneMsg }) {
  // ---------- Notifications to the phone (ntfy or Telegram) ----------
  /** Effective settings with defaults (incl. secrets – do not hand directly to the UI). @returns {NotifyConfig} */
  function notifyConfig() {
    const settings = /** @type {any} */ (getSettings());
    const types = Object.fromEntries(Object.keys(NOTIFY_TYPES).map((k) => [k, k === SAFETY_KIND || settings.notify_types?.[k] !== false]));
    const channelAllowed = (['ntfy', 'telegram'].includes(settings.notify_channel) && isOn(settings, 'notify')) || (settings.notify_channel === 'email' && isOn(settings, 'email'));
    return {
      channel: channelAllowed ? settings.notify_channel : 'off', ...storedWays(settings),
      email_to: settings.notify_email_to || '',
      email_extra: settings.notify_email_extra === true && isOn(settings, 'email'), // no mail sending without the feature "email"
      ntfy_server: settings.ntfy_server || DEFAULT_NTFY_SERVER, ntfy_topic: settings.ntfy_topic || '',
      tg_token: settings.tg_token || '', tg_chat: settings.tg_chat || '', tg_name: settings.tg_name || '',
      types, app_url: String(settings.notify_app_url || '').replace(/(?<!\/)\/+$/, ''), low_g: Number(settings.notify_low_g ?? DEFAULT_LOW_G) || DEFAULT_LOW_G,
      // quiet hours (full hours, local time); null = off
      quiet_from: hourOpt(settings.notify_quiet_from, null), quiet_to: hourOpt(settings.notify_quiet_to, null),
      cool_c: Number(settings.notify_cool_c ?? DEFAULT_COOL_C) || DEFAULT_COOL_C,
      // Telegram group (feature "tg_group"): messages of these types additionally into the group, without buttons
      tg_group: settings.tg_group || '', tg_group_name: settings.tg_group_name || '', tg_group_pending: settings.tg_group_pending || null,
      tg_group_types: Array.isArray(settings.tg_group_types) ? settings.tg_group_types : ['print', 'dry', 'hms', 'wish', 'report'],
    };
  }
  /** Current hour in local time. @param {Date} [d] point in time @returns {number} hour 0–23 */
  const localHour = (d = new Date()) => hourInTimeZone(TZ, d);
  /**
   * Is it quiet hours now (may span midnight)?
   * @param {NotifyConfig} [config] settings
   * @returns {boolean}
   */
  function isQuiet(config = notifyConfig()) {
    if (config.quiet_from === null || config.quiet_to === null || config.quiet_from === config.quiet_to) return false;
    const hour = localHour();
    return config.quiet_from < config.quiet_to ? hour >= config.quiet_from && hour < config.quiet_to
      : hour >= config.quiet_from || hour < config.quiet_to;
  }
  const delivery = createDelivery({ db, featOn, notifyConfig, mailConfig });
  const { errors, sending, targetsOf, lastError, deliver } = delivery;
  const { flushQuiet, catchUp } = createResend({ db, notifyConfig, isQuiet, delivery });
  /** New messages go out one after the other, so that none overtakes an older one. Urgent ones do not wait. */
  const sendInTurn = oneByOne();
  /** Mail server (feature "email"); the password (smtp_pass) like all *_pass never goes to the UI.
   * @returns {any} SMTP access { host, port, secure, user, pass, pin (pinned certificate fingerprint), from, from_name } */
  function mailConfig() {
    const settings = /** @type {any} */ (getSettings());
    return { host: settings.smtp_host || '', port: settings.smtp_port || null, secure: settings.smtp_secure || 'starttls',
      user: settings.smtp_user || '', pass: settings.smtp_pass || '', pin: settings.smtp_pin || '',
      from: settings.smtp_from || '', from_name: settings.smtp_from_name || settings.biz_name || 'Layerholm' };
  }
  /** Settings for the UI: without bot token (only whether one is set), with labels and last error. @returns {any} */
  const publicNotifyConfig = () => {
    const config = notifyConfig();
    const { tg_token, ...rest } = config;
    return { ...rest, ...mailState(getSettings(), config, errors.get('mail') ?? null), tg_token_set: !!tg_token, type_labels: NOTIFY_TYPES, last_error: lastError(),
      safety_reach: safetyReach(db, config, getSettings(), featOn('api_keys')) };
  };
  /**
   * Link into the app for the message.
   * @param {NotifyConfig} config settings
   * @param {any} msg message with hash
   * @returns {string|undefined}
   */
  const appLink = (config, msg) => (msg.hash && config.app_url ? `${config.app_url}/${msg.hash}` : undefined);
  /**
   * Send a message. During quiet hours it is collected and re-sent in the morning; urgent/priority ≥ 4 still goes out immediately.
   * A message that cannot be sent waits in the queue; its one-time key stays taken, so it neither gets lost nor goes out twice.
   * @param {string} type message type (can be switched off)
   * @param {string|null} key send only once (until clearNotify); null = every time
   * @param {any} given { title, text, html?, hash?, tags?, buttons?, photo?, urgent?, formerly? }; a safety message gets urgency and priority here
   * @returns {Promise<boolean>} sent or collected
   */
  async function notify(type, key, given) {
    const msg = plainMessage(type === SAFETY_KIND ? asSafety(given) : given);
    // record everything concerning a print on the job too – regardless of whether anything is reported
    try { eventFromNotify(type, key, msg); } catch (e) { console.error('Druck-Ereignis:', errorText(e)); }
    // Webhooks (feature "api_keys"): independent of Telegram/ntfy and their quiet hours
    try {
      const iface = /** @type {any} */ (getInterface());
      if (iface) iface.fire(type, key, msg);
    } catch (e) { console.error('Webhook:', errorText(e)); }
    const config = configFor(notifyConfig(), type);
    if (config.channel === 'off' || !config.types[type]) return false;
    const url = appLink(config, msg);
    const quiet = !isUrgent(msg) && isQuiet(config);
    /** Store it; the mark puts the moon sign on messages from quiet hours only. */
    const store = () => (quiet ? enqueueMessage(db, type, { ...msg, quiet: true }, url, key) : enqueueOwn(db, type, msg, url, key));
    // the key is taken and the message stored together: a process that ends in between loses neither
    const entry = allOrNothing(db, () => (key && !markSentOnce(db, key) ? null : store()));
    if (!entry) return false;
    return quiet ? true : sendTracked(config, type, msg, url, entry);
  }
  /**
   * Send now (the row is already stored); what a destination does not take stays in the queue (flushQuiet repeats it).
   * @param {NotifyConfig} config
   * @param {string} type
   * @param {any} msg
   * @param {string|undefined} url link into the app
   * @param {import('./notify-queue.js').Waiting} entry its row in the queue
   * @returns {Promise<boolean>} true if the channel has it
   */
  async function sendTracked(config, type, msg, url, entry) {
    const name = rowName(entry);
    sending.add(name);
    /** Send it. */
    const job = async () => {
      if (!stillQueued(db, entry)) return false; // taken back or replaced while it waited for its turn
      const targets = targetsOf(config, type);
      const failing = targets.filter((t) => paceOf(db, lane(t)));
      const held = isUrgent(msg) ? [] : [...await catchUp(config, targets, entry), ...targets.filter((t) => paceHeld(db, lane(t)))];
      const sent = await deliver(config, { ...msg, url }, targets, entry, held);
      const arrived = keepRest(db, entry, sent, targets, sending);
      // a destination works again (urgent message): what waits for it follows at once - only now, with this one out of the way
      if (failing.some((t) => !sent.owed.includes(t))) flushQuiet().catch((e) => console.error('Benachrichtigung (Ruhezeit nachschicken):', errorText(e)));
      return arrived;
    };
    try { return await (isUrgent(msg) ? job() : sendInTurn(job)); } finally { sending.delete(name); }
  }
  /**
   * Release the one-time key so reporting is allowed again.
   * @param {string} key message key
   * @returns {any} DB result
   */
  const clearNotify = (key) => db.prepare('DELETE FROM alert_state WHERE key IN (?, ?)').run(`n:${key}`, `w:${key}`);
  // Save settings, stock/price alerts and daily reminders (own parts above)
  const { saveNotifyConfig } = createReportSettings({ db, HttpError, getSettings, featOn, publicNotifyConfig });
  const { checkPriceAlerts, stockTick } = createStockHints({ db, today, effRemaining, spoolLabel, listShopping, notifyConfig, notify, clearNotify, featOn });
  const { startDailyReminders } = createReminders({ db, featOn, notify });
  /**
   * Settings for the UI. The ntfy topic works like a password (anyone who knows it reads all messages) –
   * only admins see it, the Telegram chats and the mail address; everyone else only whether a topic is set.
   * @param {any} req request (req.me = logged-in user)
   * @returns {object} settings
   */
  function notifyConfigFor(req) {
    const config = /** @type {ReturnType<typeof publicNotifyConfig> & { ntfy_topic_set?: boolean }} */ (publicNotifyConfig());
    if (req.me && req.me.role === 'admin') return config;
    config.ntfy_topic_set = !!config.ntfy_topic;
    for (const secret of ['ntfy_topic', 'email_to', 'tg_chat', 'tg_name', 'tg_group', 'tg_group_pending']) delete config[secret];
    return config;
  }
  /** Send a test message to every destination that is switched on. @returns {Promise<{ ok: boolean }>} success (error as HttpError 502) */
  async function sendTestNotification() {
    const config = notifyConfig();
    if (config.channel === 'off') throw new HttpError(400, 'Erst einen Kanal auswählen und speichern: ntfy, Telegram oder E-Mail');
    const msg = { title: '✅ Layerholm', text: 'Testnachricht: Benachrichtigungen funktionieren.', tags: ['tada'],
      url: config.app_url ? `${config.app_url}/#settings?g=notify&f=nf-form` : undefined };
    const targets = targetsOf(config);
    const { failed } = await deliver(config, msg, targets, null);
    targets.filter((t) => !failed[t]).forEach((t) => droppedClear(db, lane(t)));
    if (failed.main) throw new HttpError(502, Object.values(failed).join(' · '));
    const rest = Object.values(failed).join(' · ');
    if (rest) throw new HttpError(502, `Die Meldung ist angekommen, aber ein zusätzlicher Weg ging nicht. ${rest}`);
    return { ok: true };
  }
  /**
   * Preview of the done message for a job (without sending); without ?id the most recently finished.
   * @param {URL} url
   * @returns {object} message
   */
  function jobDonePreview(url) {
    const id = queryId(url) || (db.prepare('SELECT id FROM printer_jobs WHERE ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 1').get() || {}).id;
    const job = /** @type {any} */ (id ? getRow('printer_jobs', id) : undefined);
    if (!id || !job || !job.ended_at) throw new HttpError(404, 'Kein beendeter Druck');
    return buildJobDoneMsg(id);
  }
  /**
   * Telegram group: in the group "/gruppe" → confirm here (POST) or remove (DELETE); choose types (PUT).
   * @param {any} req request
   * @param {string} method HTTP method
   * @returns {Promise<any>} new settings
   */
  async function telegramGroup(req, method) {
    if (!featOn('tg_group')) throw new HttpError(403, 'Telegram-Gruppe ist unter Einstellungen › Funktionen abgeschaltet');
    const config = notifyConfig();
    if (method === 'POST') {
      if (!config.tg_group_pending) throw new HttpError(400, 'Noch keine Gruppe gemeldet. Hol den Bot in die Gruppe und schreib dort /gruppe');
      setSettingValue('tg_group', config.tg_group_pending.chat);
      setSettingValue('tg_group_name', config.tg_group_pending.title);
      settingDelete(db, 'tg_group_pending');
    } else if (method === 'DELETE') settingDelete(db, 'tg_group', 'tg_group_name', 'tg_group_pending');
    else if (method === 'PUT') {
      const body = /** @type {any} */ (await readBody(req));
      setSettingValue('tg_group_types', (Array.isArray(body.types) ? body.types : []).filter((k) => Object.hasOwn(NOTIFY_TYPES, k)));
    }
    return notifyConfigFor(req);
  }
  /** Find and save the own Telegram chat via the bot. @returns {Promise<any>} new settings */
  async function telegramFind() {
    let found;
    try { found = await telegramFindChat(notifyConfig().tg_token); } catch (e) { throw new HttpError(400, e.message); }
    setSettingValue('tg_chat', found.chat);
    setSettingValue('tg_name', found.name);
    return publicNotifyConfig();
  }
  /**
   * Routes /api/notify/<action>.
   * @param {{ req: any, res: any, url: URL, method: string, action: string }} ctx request context
   * @returns {Promise<boolean>} true if answered
   */
  async function notifyRoutes({ req, res, url, method, action }) {
    if (action === 'config' && method === 'GET') return reply(res, 200, notifyConfigFor(req));
    if (action === 'config' && method === 'PUT') return reply(res, 200, saveNotifyConfig(await readBody(req), req.headers.host));
    if (action === 'test' && method === 'POST') return reply(res, 200, await sendTestNotification());
    if (action === 'job-preview' && method === 'GET') return reply(res, 200, jobDonePreview(url));
    if (action === 'tg-group') return reply(res, 200, await telegramGroup(req, method));
    if (action === 'tg-find' && method === 'POST') return reply(res, 200, await telegramFind());
    return false;
  }

  return { NOTIFY_TYPES, notifyConfig, mailConfig, notify, clearNotify, checkPriceAlerts, stockTick, notifyRoutes, startDailyReminders, lastError, flushQuiet,
    withdraw: (/** @type {string} */ key) => { clearNotify(key); dropKeyed(db, key); } };
}
