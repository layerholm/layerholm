import { monoMs } from './clock.js';
import { KEY_IN_TEXT } from './api-key-format.js';
import { MS_PER_DAY as DAY_MS } from './time-units.js';
import { shortenAddress } from '../../shared/ip-shorten.js';
import { cutText } from '../../shared/cut-text.js';
import { plainError } from './plain-error.js';
// Log: what happened? Messages of the program (errors, warnings, notices) and changes made by users
// (who changed what and when – no contents, only kind and target). Lives in the database (table app_log),
// is included in backups and thinned out after 90 days or from 20 000 entries.
const LEVELS = ['error', 'warn', 'info', 'change'];
const KEEP_DAYS = 90;
const MAX_PROGRAM_ENTRIES = 20000;
const MAX_CHANGE_ENTRIES = 100000;
/** a2cd2-04: a single account (also the scale's) can hold at most this many changes before its own oldest ones go first */
const MAX_CHANGE_PER_USER = MAX_CHANGE_ENTRIES / 4;
const MAX_TEXT = 2000;
const MAX_LABEL = 40;           // area and user name
const REPEAT_WINDOW_MS = 60000; // the same program message at most once per minute
const PRUNE_EVERY = 500;        // thin out after this many new entries
const MAX_QUERY = 80;           // search text is cut to this many characters
const DEFAULT_LIST_LIMIT = 200; // entries per page if nothing is given
const MAX_LIST_LIMIT = 1000;    // at most this many entries at once

/**
 * One argument of a console output as text (error → message, objects → JSON).
 * @param {unknown} x argument
 * @returns {string} text
 */
function asText(x) {
  if (x instanceof Error) return x.message;
  if (typeof x !== 'object') return String(x);
  try { return JSON.stringify(x); } catch { return String(x); /* e.g. circular reference */ }
}

/** Login lines: "… from <address> …" (the address follows the "from" marker, IPv4 or IPv6) */
const ADDRESS_IN_LINE = /(Anmeldung: .* von )((?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]*:[0-9a-f:.]+)/i;

/**
 * Shorten full internet addresses in older login lines (otherwise they would stay readable for up to 90 days). Runs at every start, does nothing afterwards.
 * @param {import('../core/types.js').Db} db
 * @returns {number} changed rows
 */
export function addressesShorten(db) {
  let n = 0;
  try {
    const lines = /** @type {Array<{ id: number, text: string }>} */ (db.prepare("SELECT id, text FROM app_log WHERE text LIKE 'Anmeldung: % von %'").all());
    const fresh = lines.map((z) => ({ id: z.id, alt: z.text, text: z.text.replace(ADDRESS_IN_LINE, (_g, front, address) => front + shortenAddress(address)) }));
    for (const z of fresh.filter((e) => e.text !== e.alt)) { db.prepare('UPDATE app_log SET text = ? WHERE id = ?').run(z.text, z.id); n += 1; }
  } catch { /* the log must never disturb startup */ }
  return n;
}

/**
 * Log in the database.
 * @param {{ db: import('../core/types.js').Db }} deps
 * @returns {{ event: Function, list: Function, prune: Function, hookConsole: Function }}
 */
export function createLog({ db }) {
  db.exec(`CREATE TABLE IF NOT EXISTS app_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, level TEXT NOT NULL,
    area TEXT, text TEXT NOT NULL, user TEXT)`);
  db.exec('CREATE INDEX IF NOT EXISTS app_log_ts ON app_log (ts)');
  const insertEntry = db.prepare('INSERT INTO app_log (ts, level, area, text, user) VALUES (?, ?, ?, ?, ?)');
  let n = 0, last = { text: '', at: 0, count: 0 };
  /**
   * Never put secrets into the log (in case a message contains a link with a key); control characters
   * (e.g. line breaks from input) become spaces – otherwise forged lines in the text export.
   * @param {unknown} s message
   * @returns {string} cleaned text
   */
  const scrub = (s) => String(s)
    .replace(/(token|key|pass(?:word)?|secret|code|auth_key)=([^&\s]+)/gi, '$1=***')
    .replace(/"(\w*(?:token|pass(?:word)?|secret|code|_key))"\s*:\s*"[^"]*"/gi, '"$1":"***"')
    .replace(/(\/\/[^/@\s:]+:)[^/@\s]+@/g, '$1***@')
    .replace(/bot\d+:[\w-]+/g, 'bot***')
    .replace(KEY_IN_TEXT, '$1***')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ');
  /**
   * Write an entry; unknown levels are stored as info.
   * @param {string} level error|warn|info|change
   * @param {string|null} area area (e.g. "printer")
   * @param {unknown} text message
   * @param {string|null} [user] user for changes
   * @returns {void}
   */
  function event(level, area, text, user = null) {
    try {
      const cleanText = cutText(scrub(level === 'change' ? text : plainError(text)), MAX_TEXT);
      // the same program message in quick succession (e.g. printer unreachable) only once per minute –
      // changes by users always (otherwise the second identical change by another user would be missing)
      const key = `${level}|${area}|${user}|${cleanText}`;
      if (level !== 'change' && key === last.text && monoMs() - last.at < REPEAT_WINDOW_MS) { last.count++; return; }
      last = { text: key, at: monoMs(), count: 0 };
      insertEntry.run(new Date().toISOString(), LEVELS.includes(level) ? level : 'info',
        area ? cutText(scrub(area), MAX_LABEL) : null, cleanText, user ? cutText(scrub(user), MAX_LABEL) : null);
      if (++n % PRUNE_EVERY === 0) prune();
    } catch { /* the log must never disturb operation */ }
  }
  /**
   * First delete the oldest changes of the accounts that hold more than their share – so none displaces the traces of the others (a2cd2-04).
   * @param {number} excess this many entries must go in total
   * @returns {number} this many were deleted
   */
  function trimHeavyWriter(excess) {
    let way = 0;
    const many = db.prepare("SELECT user, COUNT(*) AS n FROM app_log WHERE level = 'change' GROUP BY user HAVING n > ? ORDER BY n DESC").all(MAX_CHANGE_PER_USER);
    for (const u of many) {
      const n = Math.min(excess - way, u.n - MAX_CHANGE_PER_USER);
      if (n <= 0) break;
      db.prepare("DELETE FROM app_log WHERE id IN (SELECT id FROM app_log WHERE level = 'change' AND user IS ? ORDER BY id LIMIT ?)").run(u.user, n);
      way += n;
    }
    return way;
  }
  /**
   * Delete the oldest entries of one kind until at most max are left.
   * @param {boolean} isChange true = changes by users, false = program messages
   * @param {number} max at most this many entries stay
   * @returns {void}
   */
  function trimLevel(isChange, max) {
    const condition = isChange ? "level = 'change'" : "level <> 'change'";
    const count = db.prepare(`SELECT COUNT(*) AS n FROM app_log WHERE ${condition}`).get().n;
    let excess = count - max;
    if (excess <= 0) return;
    if (isChange) excess -= trimHeavyWriter(excess);
    if (excess > 0) db.prepare(`DELETE FROM app_log WHERE id IN (SELECT id FROM app_log WHERE ${condition} ORDER BY id LIMIT ?)`).run(excess);
  }
  /** Delete old entries and cut both kinds to their maximum count; errors are ignored. @returns {void} */
  function prune() {
    try {
      db.prepare('DELETE FROM app_log WHERE ts < ?').run(new Date(Date.now() - KEEP_DAYS * DAY_MS).toISOString());
      // program messages at most 20 000; changes by users stay up to 100 000 (the full 90 days) –
      // so nobody can displace the traces of changes with many messages
      trimLevel(false, MAX_PROGRAM_ENTRIES);
      trimLevel(true, MAX_CHANGE_ENTRIES);
    } catch { /* never mind: thinning out works next time */ }
  }
  prune();
  addressesShorten(db);
  /**
   * Entries for the log page, newest first, plus the count per level for the last 24 hours.
   * @param {{ level?: string, q?: string, before?: number|string, limit?: number|string }} [options]
   *   level = error|warn|info|change (several with a comma), q = search, before = older than this id, limit = count
   * @returns {{ items: any[], counts_24h: Record<string, number> }} entries and count
   */
  function list({ level = '', q = '', before = 0, limit = DEFAULT_LIST_LIMIT } = {}) {
    const where = [], args = [];
    const levels = String(level).split(',').filter((x) => LEVELS.includes(x));
    if (levels.length) { where.push(`level IN (${levels.map(() => '?').join(',')})`); args.push(...levels); }
    if (q) {
      where.push('(text LIKE ? OR area LIKE ? OR user LIKE ?)');
      const pattern = `%${cutText(String(q), MAX_QUERY)}%`;
      args.push(pattern, pattern, pattern);
    }
    if (Number(before) > 0) { where.push('id < ?'); args.push(Number(before)); }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rowLimit = Math.min(MAX_LIST_LIMIT, Math.max(1, Number(limit) || DEFAULT_LIST_LIMIT));
    const rows = db.prepare(`SELECT * FROM app_log ${whereSql} ORDER BY id DESC LIMIT ?`).all(...args, rowLimit);
    const since = new Date(Date.now() - DAY_MS).toISOString();
    const countRows = db.prepare("SELECT level, COUNT(*) AS n FROM app_log WHERE ts > ? GROUP BY level").all(since);
    const counts = Object.fromEntries(countRows.map((r) => [r.level, r.n]));
    return { items: rows, counts_24h: counts };
  }
  /** Mirror console output: console.log/info/warn/error pass on normally and additionally write to the log. @returns {void} */
  function hookConsole() {
    // marker on the console object: hook in only once, even if the module is loaded several times
    const con = /** @type {Console & { __layerholm?: boolean }} */ (console);
    if (con.__layerholm) return;
    con.__layerholm = true;
    /**
     * Wrap a console function: output normally first, then log. A prefix "Area: " becomes the area.
     * @param {(...args: any[]) => void} fn original console function
     * @param {string} level log level
     * @returns {(...args: any[]) => void} replacement function
     */
    const wrap = (fn, level) => (...args) => {
      fn(...args);
      const text = args.map(asText).join(' ');
      if (/ExperimentalWarning|--trace-warnings/.test(text)) return; // Node notice (SQLite experimental notice) – not an error
      const m = /^([\wÄÖÜäöüß -]{2,30}):\s/.exec(text);
      event(level, m ? m[1] : 'System', m ? text.slice(m[0].length) : text);
    };
    console.log = wrap(console.log.bind(console), 'info');
    console.info = wrap(console.info.bind(console), 'info');
    console.warn = wrap(console.warn.bind(console), 'warn');
    console.error = wrap(console.error.bind(console), 'error');
  }
  return { event, list, prune, hookConsole };
}

/**
 * Messages of one part of the app: one line on the console (journal) and one in the event log. Through console.log there would be a second log line
 * (hookConsole writes every console line into the log).
 * @param {(level: string, area: string, text: string) => void} logEvent
 * @param {string} area shown as area; a leading "area: " of the message is dropped there
 * @param {(line: string) => void} [write] (for tests)
 * @returns {(level: string, message: string) => void}
 */
export function oneLineFor(logEvent, area, write = (line) => { process.stdout.write(`${line}\n`); }) {
  return (level, message) => {
    write(message);
    try { logEvent(level, area, message.startsWith(`${area}: `) ? message.slice(area.length + 2) : message); } catch { /* log itself broken */ }
  };
}
