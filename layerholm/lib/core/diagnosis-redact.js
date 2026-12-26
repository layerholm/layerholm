// Diagnosis: make secrets and personal details unrecognizable before a recording is shown or saved
// (lib/core/diagnosis.js). Replaced are serial numbers, access codes, API keys/tokens/passwords, IP and MAC addresses,
// Wi-Fi names, device and user names, email addresses and the names of print files (these often contain people's names).
// Replacements are consistent: same value → same placeholder (SERIENNUMMER_1, IP_2, DRUCKDATEI_1.gcode …), so that
// you can still see in the file which messages belong together. The real values exist only in the memory of this factory.
// Detection works in two ways: by key (sn, ip, ssid, access_code …) and by value (IP, MAC and email patterns,
// file extensions, credentials in addresses). Values the app knows itself (from the printer settings) are
// entered beforehand and replaced everywhere they occur, e.g. the serial number in the MQTT topic.

import { KEY_IN_TEXT } from '../util/api-key-format.js';

/** Shorter strings are not replaced as substrings (otherwise a user „pi“ would hit every „pi“). */
const MIN_KNOWN = 4;
/** Longer texts are truncated (Bambu/Creality rarely send more; protects the size of the file). */
const MAX_TEXT = 4000;
/** From this length, a string consisting only of Base64 characters counts as an image/file and is truncated. */
const MIN_BASE64 = 200;
/** No printer reports deeper nesting. Protection against broken data. */
const MAX_DEPTH = 40;
/** Longest string that counts as a file name. */
const MAX_FILE_NAME = 300;

/** Kind of serial numbers; the placeholders in the diagnosis file are `<kind>_<n>` and are read by people. */
export const SERIAL_KIND = 'SERIENNUMMER';

/** Key → kind (first matching rule counts). @type {Array<[RegExp, string]>} */
const KEY_RULES = [
  [/^(sn|serial|serial_?(no|nr|num|number)|seriennummer|dev_?(id|sn)|device_?(id|sn)|printer_?sn|machine_?(id|sn)|chip_?id|sn_?code)$/i, SERIAL_KIND],
  [/^(access_?code|zugangscode|lan_?code|dev_?access_?code|check_?code)$/i, 'ZUGANGSCODE'],
  [/(api_?key|x-api-key)/i, 'API_KEY'],
  [/(token|bearer|secret|cookie|authorization|session_?id|auth_?key)/i, 'TOKEN'],
  [/(passw(or)?d|passwort|^pass$|^pwd$|_pass$|_pwd$)/i, 'PASSWORT'],
  [/(ssid|wifi_?name|wlan_?name|^wifi$|^wlan$|network_?name)/i, 'WLAN'],
  [/(^|_)(mac|mac_?addr(ess)?|bssid|hw_?addr)$/i, 'MAC'],
  [/^(ip|ip_?addr(ess)?|ipv[46]|ip[46]|gateway|gw|dns\d?|addr(ess)?|remote_?addr|local_?ip|lan_?ip|wan_?ip)$/i, 'IP'],
  [/^(host|host_?name|hostname_?alias|dev|device_?name|dev_?name|printer_?name|machine_?name|nick_?name)$/i, 'GERAETENAME'],
  // a1b-8: identifiers of filament labels and slots (unique per spool), free text containing names and places
  [/^(tag_?uid|tray_?uuid|tray_?sn|rfid|tag_?id|uuid)$/i, 'KENNUNG'],
  [/^(title|note|notes|subtask|plate_?name|location|place|standort|city|ort)$/i, 'FREITEXT'],
  [/^(user(_?(id|name))?|login|owner|account(_?(id|name))?|uid|creator|author|designer|benutzer|konto|profile_?id)$/i, 'BENUTZER'],
  [/(e_?mail|mail_?addr)/i, 'EMAIL'],
  [/^(subtask_name|task_name|job_name|gcode_file|file|file_?name|file_?path|path|display|display_name|print_?file_?name|model_?file|project_?name|relative_path|thumbnail)$/i,
    'DRUCKDATEI'],
];
const FILE_SUFFIX = /(\.gcode\.3mf|\.3mf|\.b?gcode|\.gco|\.g|\.stl|\.step|\.stp|\.obj|\.ufp)$/i;
const OTHER_SUFFIX = /\.[A-Za-z0-9]{1,5}$/;
/** Folders of the printer firmware (they tell the developer something, contain no names). They stay. */
const SYSTEM_FOLDER = new Set(['', '.', '..', 'usr', 'data', 'printer_data', 'gcodes', 'cache', 'model', 'sdcard', 'sd', 'usb', 'udisk', 'local', 'mnt', 'tmp',
  'media', 'home', 'metadata', 'timelapse', 'root', 'thumbs', '.thumbs']);
/** Bambu: plate file in the 3MF („Metadata/plate_1.gcode“). Not a person's name. */
const SYSTEM_FILE = /^plate_\d+$/i;
// not directly after letters/digits: „V1.1.2.10“ is a firmware version, not an address
const IPV4 = /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\w.])/g;
const IPV4_GANZ = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6 = /(?<![\w:])(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}(?![\w:])|(?<![\w:])(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5})?(?![\w:])/gi;
const MAC = /(?<![0-9a-f:-])[0-9a-f]{2}(?:([:-])[0-9a-f]{2})(?:\1[0-9a-f]{2}){4}(?![0-9a-f:-])/gi;
// Domain ends in letters („…@192.0.2.17“ in a camera address is credentials + IP, not an email)
const EMAIL = /(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}(?![\w-])/g;
/** File name in the middle of a text (without spaces), e.g. „Datei Teil.gcode fertig“. */
const FILE_IM_TEXT = /(?<![^\s/\\,;:"'()[\]{}])[^\s/\\,;:"'()[\]{}]+\.(?:gcode\.3mf|3mf|b?gcode|gco|stl|ufp)(?![\w.])/gi;
/** Punctuation: such a text is a message, not a file name (even if it ends in .gcode). */
const PUNCTUATION = /[,;!?]|: /;
/** Already replaced value (placeholder). Do not replace again. */
const PLACEHOLDER_RE = /^[A-Z][A-Z_]*_\d+$/;
const URL_SECRET = /([?&](?:token|access_?token|api_?key|apikey|key|access_?code|pass(?:word)?|auth|sig(?:nature)?)=)([^&#\s"']+)/gi;
/** Addresses at dynamic DNS services (they point to the home connection). */
const DYNDNS_SERVICES = ['ddnss.de', 'ddnss.eu', 'ddnss.org', 'duckdns.org', 'dyndns.org', 'dyndns.com', 'dyndns.info', 'dyndns-home.com', 'dyndns-server.com', 'no-ip.org',
  'no-ip.com', 'no-ip.biz', 'no-ip.info', 'myfritz.net', 'selfhost.eu', 'selfhost.de', 'ddns.net', 'dynv6.net', 'hopto.org', 'spdns.de', 'dnshome.de', 'dyn.com',
  'synology.me', 'quickconnect.to', 'myds.me', 'freeddns.org', 'zapto.org'];
const DYNDNS = new RegExp(`(?<![\\w.-])(?:[a-z0-9-]+\\.)+(?:${DYNDNS_SERVICES.map((d) => d.replaceAll('.', '\\.')).join('|')})(?![\\w-])`, 'gi');
/** Serial number in the MQTT topic „device/<Seriennummer>/report“ (even if the app does not know it beforehand). */
const MQTT_TOPIC = /(\bdevice\/)([A-Za-z0-9]{8,24})(?=\/)/g;
const URL_ACCESS = /(\/\/)([^/\s:@]+):([^/\s@]+)@/g;
const BASE64 = /^(data:[\w/+.-]+;base64,)?[A-Za-z0-9+/\r\n]+={0,2}$/;
const SINGLE_LINE = /^[^\n\r]+$/;

/**
 * Replace the serial number in the MQTT topic and addresses at dynamic DNS services.
 * @param {string} s Text
 * @param {(kind: string, w: string) => string} ph placeholder for kind and value
 * @returns {string}
 */
function devicesIds(s, ph) {
  return s.replace(MQTT_TOPIC, (_m, a, sn) => `${a}${ph(SERIAL_KIND, sn)}`).replace(DYNDNS, (m) => ph('GERAETENAME', m));
}
/** Trivial text values: they say nothing about people or devices and must never count as an identifier (otherwise all equal values in the file would be replaced). */
const TRIVIAL_TEXT = /^(|none|null|nil|undefined|nan|true|false|unknown|n\/a|na|-|--)$/i;
/** Short numbers (up to four digits, also negative): counters, states, „-1“. Not an identifier. */
const SHORT_NUMBER = /^-?\d{1,4}$/;
/**
 * Is the value trivial (empty, None, null, true/false, short number)? Such values stay, even under keys like uuid or sn.
 * @param {unknown} v
 * @returns {boolean}
 */
export function isTrivial(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return true;
  if (typeof v === 'number') return !Number.isFinite(v) || SHORT_NUMBER.test(String(v));
  if (typeof v !== 'string') return false;
  const t = v.trim();
  return TRIVIAL_TEXT.test(t) || SHORT_NUMBER.test(t);
}
/** Build a regular expression for a fixed text (special characters escaped). @param {string} s @returns {string} */
const regexText = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Redact values in diagnosis data: determine the kind, replace scalars and nested values.
 * Returns: the value.
 * @param {{ fileText: any, placeholderFor: any, remember: any, text: any }} deps What is needed from the main part
 */
function createRedactValues(deps) {
  const { fileText, placeholderFor, remember, text } = deps;
  /**
   * Kind of a value by its key (or IP if the whole value is an IP address).
   * @param {string} key
   * @param {unknown} v
   * @returns {string|null}
   */
  function kindFor(key, v) {
    if (isTrivial(v)) return null;
    if (typeof v === 'string' && IPV4_GANZ.test(v)) return 'IP';
    return KEY_RULES.find(([re]) => re.test(key))?.[1] ?? null;
  }
  /**
   * Make a single value (text, number, boolean, null) unrecognizable.
   * @param {unknown} v
   * @param {string} key key under which the value stands
   * @returns {unknown}
   */
  function scalarValue(v, key) {
    const kind = kindFor(key, v);
    if (kind === 'DRUCKDATEI') return typeof v === 'string' && v ? fileText(v) : v;
    if (kind && ((typeof v === 'string' && v) || (typeof v === 'number' && v !== 0))) {
      const p = placeholderFor(kind, v);
      if (typeof v === 'string') remember(v, p);
      return p;
    }
    if (typeof v !== 'string') return v;
    if (v.length <= MAX_FILE_NAME && FILE_SUFFIX.test(v) && SINGLE_LINE.test(v) && !PUNCTUATION.test(v)) return fileText(v);
    return text(v);
  }
  /**
   * Make any value unrecognizable (copy; the original stays unchanged).
   * @param {unknown} v
   * @param {string} key
   * @param {number} depth
   * @returns {unknown}
   */
  function redactVal(v, key, depth) {
    if (depth > MAX_DEPTH) return '[zu tief verschachtelt]';
    if (Array.isArray(v)) return v.map((x) => redactVal(x, key, depth + 1));
    if (!v || typeof v !== 'object') return scalarValue(v, key);
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [k, x] of Object.entries(v)) out[text(k)] = redactVal(x, k, depth + 1);
    return out;
  }

  return { redactVal };
}

/**
 * Redactor with its own mapping value → placeholder (one factory per recording).
 * @returns {{ prefill: (kind: string, redactVal: unknown) => void, redact: (data: unknown) => any, text: (s: string) => string,
 *   address: (ip: string) => string, counters: () => Record<string, number> }}
 */
export function createRedactor() {
  /** @type {Map<string, string>} kind + value (lower case) → placeholder */
  const card = new Map();
  /** @type {Map<string, string>} known value (lower case) → placeholder, for replacing in texts */
  const known = new Map();
  /** @type {Record<string, number>} */
  const counterPerKind = {};
  /** @type {RegExp|null} built from „bekannt“; new as soon as a value is added */
  let knownPattern = null;
  /** first pass of redact: learn print files only, preview images only in the second pass */
  let learningRun = false;

  /** Placeholder for a value: the same value always gets the same one. @param {string} kind @param {unknown} value @returns {string} */
  function placeholderFor(kind, value) {
    const k = `${kind}\u0000${String(value).toLowerCase()}`;
    let p = card.get(k);
    if (!p) {
      counterPerKind[kind] = (counterPerKind[kind] || 0) + 1;
      p = `${kind}_${counterPerKind[kind]}`;
      card.set(k, p);
    }
    return p;
  }
  /**
   * Remember a value so that it is also replaced in the middle of other texts.
   * @param {string} value
   * @param {string} p placeholder
   * @returns {void}
   */
  function remember(value, p) {
    const k = String(value).toLowerCase();
    if (k.length < MIN_KNOWN || known.has(k)) return;
    known.set(k, p);
    knownPattern = null;
  }
  /**
   * Enter a known value beforehand (from the printer settings: serial number, access code, user …).
   * @param {string} kind
   * @param {unknown} value empty = nothing
   * @returns {void}
   */
  function prefill(kind, value) {
    const s = String(value ?? '').trim();
    if (s && !isTrivial(s)) remember(s, placeholderFor(kind, s));
  }
  /**
   * Address from the settings („192.0.2.5“, „drucker.local:7125“, „http://…“): replace the host, scheme and port stay.
   * @param {string} ip
   * @returns {string}
   */
  function address(ip) {
    const s = String(ip || '').trim();
    if (!s) return '';
    let host = s;
    try { host = new URL(/^[a-z]+:\/\//i.test(s) ? s : `http://${s}`).hostname; } catch { host = s.split(/[:/]/, 1)[0]; } // then the start up to : or /
    prefill(IPV4_GANZ.test(host) ? 'IP' : 'GERAETENAME', host);
    return text(s);
  }

  /** Pattern of all known values (longest first, only as a whole „word“, not in the middle of longer numbers/names). @returns {RegExp|null} */
  function knownRegex() {
    if (!known.size) return null;
    if (!knownPattern) {
      const parts = [...known.keys()].sort((a, b) => b.length - a.length).map(regexText);
      knownPattern = new RegExp(`(?<![A-Za-z0-9])(?:${parts.join('|')})(?![A-Za-z0-9])`, 'gi');
    }
    return knownPattern;
  }
  /** Replace patterns for IP, MAC, email and credentials in addresses. @param {string} s @returns {string} */
  function patternReplace(s) {
    /** Placeholder, unless the value is already one (e.g. the known access code from before). @type {(kind: string, w: string) => string} */
    const ph = (kind, w) => (PLACEHOLDER_RE.test(w) ? w : placeholderFor(kind, w));
    return devicesIds(s, ph).replace(KEY_IN_TEXT, (m) => placeholderFor('API_KEY', m)).replace(URL_ACCESS, (_m, a, u, pw) => `${a}${ph('BENUTZER', u)}:${ph('PASSWORT', pw)}@`)
      .replace(URL_SECRET, (_m, a, w) => `${a}${ph('TOKEN', w)}`)
      .replace(FILE_IM_TEXT, (m) => fileName(m))
      .replace(EMAIL, (m) => placeholderFor('EMAIL', m))
      .replace(MAC, (m) => placeholderFor('MAC', m))
      .replace(IPV4, (m) => placeholderFor('IP', m))
      .replace(IPV6, (m) => placeholderFor('IP', m));
  }
  /** Redact free text: truncate images, truncate very long texts, replace known values and patterns. @param {string} s @returns {string} */
  function text(s) {
    if (s.length >= MIN_BASE64 && BASE64.test(s)) return `[Base64 gekürzt: ${s.length} Zeichen]`;
    let t = s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)} … [gekürzt, ${s.length} Zeichen]` : s;
    const re = knownRegex();
    if (re) t = t.replace(re, (m) => known.get(m.toLowerCase()) || m);
    return patternReplace(t);
  }
  /** File name without folder: stem → DRUCKDATEI_n, extension stays. @param {string} name @returns {string} */
  function fileName(name) {
    const printSuffix = (name.match(FILE_SUFFIX) || [''])[0];
    const suffix = printSuffix || (name.match(OTHER_SUFFIX) || [''])[0];
    const stem = name.slice(0, name.length - suffix.length);
    if (!stem || SYSTEM_FILE.test(stem) || PLACEHOLDER_RE.test(stem)) return name;
    // Preview images and the like („Teil-300x300.png“): contain the print file's name, replace it, do not count anew
    if (suffix && !printSuffix) {
      if (learningRun) return name;
      const replaced = text(stem);
      if (replaced !== stem) return replaced + suffix;
    }
    const p = placeholderFor('DRUCKDATEI', stem);
    remember(stem, p);
    return p + suffix;
  }
  /** Path of a print file: firmware folders stay, other folders → ORDNER_n, file name → DRUCKDATEI_n.extension. @param {string} value @returns {string} */
  function fileText(value) {
    const parts = value.split('/');
    const name = parts.pop() || '';
    const folder = parts.map((t) => (SYSTEM_FOLDER.has(t.toLowerCase()) ? t : placeholderFor('ORDNER', t)));
    return [...folder, fileName(name)].join('/');
  }
  const { redactVal } = createRedactValues({ fileText, placeholderFor, remember, text });
  /**
   * Redact data. Two passes: the first learns all values (e.g. the file name from gcode_file),
   * so the second also replaces them in fields that come BEFORE them in the message (preview image, job name).
   * @param {unknown} data
   * @returns {any}
   */
  function redact(data) {
    learningRun = true;
    redactVal(data, '', 0);
    learningRun = false;
    return redactVal(data, '', 0);
  }

  return { prefill, redact, text, address, counters: () => ({ ...counterPerKind }) };
}
