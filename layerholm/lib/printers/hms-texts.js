// Printer errors (HMS codes and print_error) in plain text. The texts come from Bambu's public list,
// are cached locally (DATA_DIR/hms-texts.json) and refreshed weekly. Nothing is fetched before a Bambu printer with an address
// is entered: a fresh installation asks Bambu nothing. Users can enter their own
// texts for codes that Bambu does not (yet) know; those take precedence.
import fs from 'node:fs';
import { environment } from '../core/environment.js';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { DAY_MS } from '../bot/assist-shared.js';
import { readWithLimit } from './adapters/common.js';

// Address of the Bambu list; can be redirected to a dummy for tests via an environment variable (only the operator sets it)
const HMS_URL = environment('HMS_URL') || 'https://e.bambulab.com/query.php';
const HMS_MAX_AGE_MS = 7 * DAY_MS;
const HMS_FETCH_TIMEOUT_MS = 30000;
const HMS_MAX_BYTES = 30 * 1024 * 1024; // one language is a few MB at most; only a wrong answer is far bigger
// first check shortly after the start so that the server start does not wait for Bambu; then a look every minute,
// so that the texts arrive soon after the first Bambu printer is entered (a failed attempt is repeated after a day)
const HMS_FIRST_CHECK_MS = 20000;
const HMS_TICK_MS = 60000;
const HMS_RETRY_GAP_MS = DAY_MS;
// a Bambu printer the app can talk to (the empty default entry of a fresh installation has no address)
const HMS_BAMBU_SQL = "SELECT 1 FROM printers WHERE COALESCE(iface, 'bambu') = 'bambu' AND COALESCE(ip, '') <> '' LIMIT 1";
// Unknown code: reload the list if it is older than one day, at most one attempt per day (do not flood Bambu)
const HMS_UNKNOWN_REFRESH_AGE_MS = DAY_MS;
const HMS_UNKNOWN_RETRY_GAP_MS = DAY_MS;
// Users' own texts (setting hms_own_texts, code → text): keep short, limit the count
const HMS_OWN_KEY = 'hms_own_texts';
const HMS_OWN_TEXT_MAX = 200;
const HMS_OWN_MAX_ENTRIES = 300;
/**
 * Help page of Bambu Lab for a printer message: the one place that builds this address. An HMS code goes to e.bambulab.com, which
 * leads to the wiki page of the code or to the overview (checked 29.12.2026). A print_error number has no page of its own: it goes
 * to the list of error codes. Only the code is in the address, never a serial number.
 * @param {unknown} code HMS code or print_error number, with or without underscores
 * @returns {string|null} null = not a code
 */
export function hmsHelpUrl(code) {
  const digits = String(code ?? '').replace(/^HMS_/, '').replace(/[_-]/g, '').toUpperCase();
  if (/^[0-9A-F]{16}$/.test(digits)) return `https://e.bambulab.com/index.php?e=${digits}&s=device_hms&lang=en`;
  return /^[0-9A-F]{8}$/.test(digits) ? 'https://wiki.bambulab.com/en/hms/error-code' : null;
}

// HMS code (16 hex digits) or print_error (8 hex digits), without underscores
const HMS_KEY_RE = /^(?:[0-9A-F]{8}|[0-9A-F]{16})$/;
// Codes that are (still) missing in Bambu's list. Source: read from the printer display, H2C, 25.11.2026.
// Bambu's own text takes precedence (if it is added later, it is usually more detailed); a user's own text above all.
const HMS_SUPPLEMENT = new Map([
  ['0500809C', 'Positionierung der Druckplatte prüfen'],
  ['0300960000030001', 'Positionierung der Druckplatte prüfen'],
]);

/**
 * Bring a code into the spelling of the list: "0300_9600_0003_0001", "HMS_0300…", "0500_809c" → upper case without "_".
 * @param {unknown} code
 * @returns {string|null} null = not a valid code
 */
export function hmsKey(code) {
  const key = String(code ?? '').trim().toUpperCase().replace(/^HMS_/, '').replace(/[_\s-]/g, '');
  return HMS_KEY_RE.test(key) ? key : null;
}

/**
 * Load one language of the Bambu list.
 * @param {string} long de | en
 * @returns {Promise<Array<[string, string]>>} [Code, Text]
 */
async function fetchHmsList(long) {
  const response = await fetch(`${HMS_URL}?lang=${long}`, { signal: AbortSignal.timeout(HMS_FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HMS-Liste: HTTP ${response.status}`);
  const bytes = await readWithLimit(response, HMS_MAX_BYTES, 'HMS-Liste: Antwort');
  const body = /** @type {any} foreign JSON response, read carefully below */ (JSON.parse(bytes.toString('utf8')));
  const data = (body && body.data) || {};
  const list = [...((data.device_hms && data.device_hms[long]) || []), ...((data.device_error && data.device_error[long]) || [])];
  return list.filter((e) => e && e.ecode && e.intro).map((e) => [String(e.ecode).toUpperCase(), String(e.intro).trim()]);
}

/**
 * Plain texts for printer errors. On creation loads the saved list and starts the refresh.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {{ hmsInfo: Function, setOwnHmsText: Function, refreshHms: Function }}
 */
export function createHmsTexts(deps, shared) {
  const { db, HttpError, DATA_DIR } = deps;
  const { setSetting } = shared;
  const HMS_FILE = path.join(DATA_DIR, 'hms-texts.json');
  // loaded list per language; loadedAt = time of the download, unknownTryAt = last reload attempt because of an unknown code
  const lists = { german: new Map(), english: new Map(), loadedAt: 0, unknownTryAt: 0, tickTryAt: 0 };

  /** Read the saved list. @returns {void} */
  function loadHms() {
    try {
      const saved = JSON.parse(fs.readFileSync(HMS_FILE, 'utf8'));
      lists.german = new Map(saved.de); lists.english = new Map(saved.en); lists.loadedAt = saved.ts || 0;
    } catch { /* no list yet; codes are then reported without text */ }
  }

  /** Fetch the list from Bambu again and save it. @returns {Promise<void>} */
  async function refreshHms() {
    const fetched = {};
    for (const long of ['de', 'en']) fetched[long] = await fetchHmsList(long);
    if (!fetched.de.length && !fetched.en.length) throw new Error('HMS-Liste leer');
    fs.writeFileSync(HMS_FILE, JSON.stringify({ ...fetched, ts: Date.now() }));
    loadHms();
    console.log(`Druckerfehler-Texte geladen: ${lists.german.size} deutsch, ${lists.english.size} englisch`);
  }

  loadHms();
  /** Is a Bambu printer entered? Without one nothing is asked of Bambu. @returns {boolean} */
  function bambuEntered() {
    try { return !!db.prepare(HMS_BAMBU_SQL).get(); } catch { return false; /* no printer table (yet): nothing to fetch for */ }
  }
  /** Regular check: a Bambu printer is entered and the list is older than one week → reload. @returns {void} */
  function hmsTick() {
    const now = Date.now();
    if (now - lists.loadedAt <= HMS_MAX_AGE_MS || now - lists.tickTryAt < HMS_RETRY_GAP_MS || !bambuEntered()) return;
    lists.tickTryAt = now;
    refreshHms().catch((e) => console.error('HMS-Liste:', errorText(e)));
  }
  setTimeout(hmsTick, HMS_FIRST_CHECK_MS).unref();
  setInterval(hmsTick, HMS_TICK_MS).unref();

  /** New printer, new code: do not wait for the weekly refresh. Only log errors. @returns {void} */
  function refreshForUnknown() {
    const now = Date.now();
    if (now - lists.loadedAt < HMS_UNKNOWN_REFRESH_AGE_MS || now - lists.unknownTryAt < HMS_UNKNOWN_RETRY_GAP_MS || !bambuEntered()) return;
    lists.unknownTryAt = now;
    refreshHms().catch((e) => console.error('HMS-Liste (unbekannter Code):', errorText(e)));
  }

  // directly from the table: asked on every printer message, getSettings() would copy everything each time
  const qOwnHms = db.prepare('SELECT value FROM settings WHERE key = ?');
  /** Own texts per code (spelling of hmsKey). @returns {Record<string, string>} */
  function ownHmsTexts() {
    const row = /** @type {{ value?: string }|undefined} */ (qOwnHms.get(HMS_OWN_KEY));
    try {
      const value = row ? JSON.parse(String(row.value)) : null;
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; /* broken value: act as if there were no own texts */ }
  }

  /**
   * Text for a code: own text > Bambu German > Bambu English > built-in supplement.
   * @param {string} key spelling of hmsKey
   * @returns {{ text: string|null, source: 'own'|'bambu'|'supplement'|null }}
   */
  function hmsLookup(key) {
    const own = ownHmsTexts()[key];
    if (typeof own === 'string' && own) return { text: own, source: 'own' };
    const bambu = lists.german.get(key) || lists.english.get(key);
    if (bambu) return { text: bambu, source: 'bambu' };
    const supplement = HMS_SUPPLEMENT.get(key);
    return supplement ? { text: supplement, source: 'supplement' } : { text: null, source: null };
  }

  /**
   * Plain text for an HMS code or a print_error number (XXXX_XXXX).
   * @param {string} code as from the printer
   * @returns {{ code: string, text: string|null, known: boolean, source: string|null, url: string|null }}
   */
  function hmsInfo(code) {
    const key = hmsKey(code);
    const found = key ? hmsLookup(key) : { text: null, source: null };
    // also reload for a supplement: Bambu's text would be better
    if (key && (found.source === null || found.source === 'supplement')) refreshForUnknown();
    return { code, text: found.text, known: !!found.text, source: found.source, url: hmsHelpUrl(code) };
  }

  /**
   * Save an own text for a code (empty = delete). Right: admin and workshop (route printer/hms/text).
   * @param {unknown} code
   * @param {unknown} text at most HMS_OWN_TEXT_MAX characters; control characters and < > become spaces
   *   (the text ends up in Telegram HTML and mails, so it can never act as markup there)
   * @returns {ReturnType<typeof hmsInfo>} state afterwards
   */
  function setOwnHmsText(code, text) {
    const key = hmsKey(code);
    if (!key) throw new HttpError(400, 'Code wie am Display, z. B. 0300_9600_0003_0001 oder 0500_809C');
    const clean = String(text ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean.length > HMS_OWN_TEXT_MAX) throw new HttpError(400, `Text höchstens ${HMS_OWN_TEXT_MAX} Zeichen`);
    const texts = ownHmsTexts();
    if (clean) texts[key] = clean; else delete texts[key];
    if (Object.keys(texts).length > HMS_OWN_MAX_ENTRIES) throw new HttpError(400, `Höchstens ${HMS_OWN_MAX_ENTRIES} eigene Texte. Lösche alte`);
    setSetting(HMS_OWN_KEY, texts);
    return hmsInfo(String(code));
  }

  return { hmsInfo, setOwnHmsText, refreshHms };
}
