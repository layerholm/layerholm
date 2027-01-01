// Job queue for order-mail recognition and the call into the Python part (ai/bridge.py).
// Python recognises known shops in milliseconds with fixed parsers; everything else goes to the AI as a background job
// – only one at a time, because a local AI on weak hardware would otherwise bring everything to a crawl.
import { suggestVat } from '../inventory/vat-price.js';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mailFileToText } from '../util/mail-file.js';
import { llmConfig, llmOn, llmTest } from './llm.js';
import { DEFAULTS } from './ai-settings.js';
import { synthHeader } from './ai-mail-header.js';
import { TZ, jsonOr, errorText } from '../util/util.js';
import { aiOnHomeNetwork } from '../billing/receipt-redaction.js';
import { programCandidates, PYTHON } from '../core/programs.js';
import { mustExist } from '../http/http-error.js';
import { detectPlatform } from '../library/library-paths.js';
import { cutText } from '../../shared/cut-text.js';
import { plainError } from '../util/plain-error.js';

const AI_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'ai');
// this many finished jobs stay in the list; older ones are deleted when the next new job is created
const MAX_JOBS = 40;
// Timeout of the AI on the internet (seconds) – it answers faster than a local AI on weak hardware
const API_TIMEOUT_S = 300;
// local AI: if a proxy sits in front, it often aborts after 30 min – 1500 s give Python time to report its own timeout error
const DEFAULT_TIMEOUT_S = 1500;
// A proxy in front of the local AI may limit calls (429) or briefly drop the connection: not an error,
// instead the job waits and is retried – with growing intervals, at most this many times
const RETRY_DELAYS_S = [30, 60, 120, 300, 600];
const MAX_RETRIES = 12; // together a good 1.5 hours
const TRANSIENT_ERROR_RE = new RegExp(['HTTP Error 429', 'Too Many Requests', 'RemoteDisconnected', 'Connection reset', 'ConnectionResetError',
  'Connection aborted', 'BrokenPipe', 'IncompleteRead'].join('|'), 'i');
// "Connection refused" usually means: wrong address/port or Ollama is not running – not "busy". Only follow up
// briefly (restart of the AI server), then a clear error instead of an hour and a half of "busy"
const REFUSED_ERROR_RE = /Connection refused|ECONNREFUSED|WinError 10061|Errno 111/i;
const REFUSED_RETRIES = 2;
const REFUSED_DELAY_S = 20;
// Upper limits against many mails at once (write key, script): waiting AI jobs and parser runs waiting for
// their turn. This way Python runs at most twice at the same time: one parser run and one AI job.
const MAX_OPEN_JOBS = 20;
const MAX_PARSE_WAITING = 5;
// extract_order.py uses type hints like dict[str, Any] – older Python fails already on loading
const MIN_PYTHON = [3, 9];
// Python gets a little more time than the AI itself, so that it can still report its own timeout error
const BRIDGE_GRACE_MS = 60000;
// Shorter texts cannot contain an order; very long ones are truncated so the AI does not compute forever
const MIN_MAIL_LENGTH = 30;
const MAX_MAIL_LENGTH = 400000;
// The shop parsers need milliseconds; 30 s only catches a hanging Python start
const PARSE_TIMEOUT_MS = 30000;
// Invisible characters (soft hyphen, zero-width characters, direction marks) that mail programs sprinkle into subjects
const INVISIBLE_CHARS_RE = /[­͏​-‏‪-‮⁠﻿]/g;

/** Current time as an ISO string. @returns {string} */
const now = () => new Date().toISOString();
/** No retry is planned further ahead than this; a later one was planned while the clock was ahead and is due */
const LONGEST_DELAY_MS = 1000 * Math.max(REFUSED_DELAY_S, ...RETRY_DELAYS_S);
/** Wait until the retry at this time, between a second and the longest delay. @param {string} t @returns {number} ms */
const retryWait = (t) => Math.min(Math.max(1000, Date.parse(t) - Date.now()), LONGEST_DELAY_MS);
/** A retry planned for later than this was planned while the clock was ahead. @returns {string} */
const farAhead = () => new Date(Date.now() + LONGEST_DELAY_MS).toISOString();

/**
 * Python program: on Windows a full path (fixed locations first, never the working folder – test run 7, A2-710),
 * on Linux the command python3 as before; LAYERHOLM_PYTHON takes precedence.
 * @returns {string|null} null if no Python was found on Windows
 */
const pythonCommand = () => programCandidates(PYTHON)[0] || null;

/**
 * Message when Python is missing.
 * @param {string|null} python program searched for (null: nothing found on Windows)
 * @returns {string}
 */
const pythonMissing = (python) => {
  const platform = detectPlatform();
  if (platform === 'windows') return `Python ist nicht installiert. Unter Windows Python ${MIN_PYTHON.join('.')} oder neuer von python.org „für alle Benutzer“ installieren.`;
  return `Python (${python}) ist nicht installiert. ${platform === 'linux' ? 'Führe install.sh noch einmal aus.' : 'Aktualisiere Layerholm, damit der Container neu gebaut wird.'}`;
};

/**
 * Start ai/bridge.py, pass the input as JSON and read the last output line as JSON.
 * Never fails with an exception, but returns { ok: false, error }.
 * @param {Record<string, any>} input request to Python (mode: 'parse' | 'llm')
 * @param {number} timeoutMs after that Python is killed
 * @param {(child: import('node:child_process').ChildProcess) => void} [onStart] receives the started process (for cancelling)
 * @returns {Promise<Record<string, any>>}
 */
function runBridge(input, timeoutMs, onStart) {
  return new Promise((resolve) => {
    let child;
    const python = pythonCommand(), missing = pythonMissing(python);
    if (!python) { resolve({ ok: false, error: missing }); return; }
    try {
      child = spawn(python, ['-I', path.join(AI_DIR, 'bridge.py')], { cwd: AI_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { resolve({ ok: false, error: `Python nicht startbar: ${plainError(e.message)}` }); return; }
    let out = '', err = '', done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish({ ok: false, error: `Zeitlimit überschritten (${Math.round(timeoutMs / 1000)} s)` }); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (/** @type {NodeJS.ErrnoException} */ e) => finish({ ok: false, error: e.code === 'ENOENT' ? missing : plainError(e.message) }));
    child.on('close', (code) => {
      try { finish(JSON.parse(out.trim().split('\n').pop())); } catch {
        finish({ ok: false, error: cutText((err.trim().split('\n').pop() || `Python beendet mit Code ${code}`), 400) });
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
    if (onStart) onStart(child);
  });
}

/** Python version for the connection test; null if Python is missing. @returns {Promise<string|null>} */
function pythonVersion() {
  const python = pythonCommand();
  if (!python) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const c = spawn(python, ['--version']);
      let s = '';
      c.stdout.on('data', (d) => { s += d; }); c.stderr.on('data', (d) => { s += d; });
      c.on('error', () => resolve(null)); c.on('close', () => resolve(s.trim() || null));
    } catch { resolve(null); }
  });
}

/**
 * Is the reported Python version older than MIN_PYTHON?
 * @param {string|null} versionText e.g. "Python 3.11.2"
 * @returns {boolean} false also if the version cannot be read (the test then reports "Python missing")
 */
function pythonTooOld(versionText) {
  const m = /(?<!\d)(\d+)\.(\d+)/.exec(String(versionText || ''));
  if (!m) return false;
  const [major, minor] = [Number(m[1]), Number(m[2])];
  return major < MIN_PYTHON[0] || (major === MIN_PYTHON[0] && minor < MIN_PYTHON[1]);
}

/**
 * Translate a technical AI error message into an understandable sentence.
 * @param {unknown} e error text from Python
 * @param {Record<string, any>} st AI settings (for address and model in the text)
 * @returns {string}
 */
function friendlyError(e, st) {
  const s = String(e || 'Unbekannter Fehler').replace(/^RuntimeError: /, '');
  const own = /^AnswerError: (.*)$/s.exec(s);
  if (own) return own[1];
  if (/API-Schl|429|KI-API/.test(s)) return cutText(s, 300);
  if (REFUSED_ERROR_RE.test(s) || /URLError|Name or service|No route|timed out|getaddrinfo/i.test(s)) return `KI-Server ${st.ai_url} nicht erreichbar (${cutText(s, 160)})`;
  if (/HTTP Error 404/i.test(s)) return `Modell „${st.ai_model}“ auf dem KI-Server nicht gefunden`;
  return httpOrBrokenError(s) || cutText(s, 400);
}

/**
 * HTTP errors, a connection that broke off and a Python error from an odd answer, as a sentence; null = none of these.
 * @param {string} s error text from Python
 * @returns {string|null}
 */
function httpOrBrokenError(s) {
  const status = /HTTP Error (\d{3})/.exec(s)?.[1];
  if (status === '401' || status === '403') return 'Der KI-Server verweigert den Zugriff. Prüfe Adresse und Schlüssel unter Einstellungen › KI.';
  if (status) return `Der KI-Server antwortet mit Fehler ${status}. Versuche es später noch einmal.`;
  if (/RemoteDisconnected|IncompleteRead|Connection reset|ConnectionReset/i.test(s)) return 'Die Verbindung zur KI brach ab. Versuche es noch einmal.';
  const odd = /^(JSONDecodeError|KeyError|TypeError|ValueError|AttributeError|IndexError|OverflowError|RecursionError):/.test(s);
  return odd ? 'Die KI hat unbrauchbar geantwortet. Trag die Bestellung von Hand ein.' : null;
}

/**
 * Display name of a job: subject, otherwise the name sent along, otherwise the first line of text; without invisible characters.
 * @param {string} text mail text (with header)
 * @param {string} name name sent along (file name)
 * @returns {string}
 */
function jobName(text, name) {
  const subj = /^Betreff:\s*(.+)$/m.exec(text);
  if (subj && subj[1].trim()) name = cutText(subj[1].trim(), 120);
  if (!name) name = cutText(text.split('\n').find((l) => l.trim()), 80);
  return cutText(name.replace(INVISIBLE_CHARS_RE, '').replace(/\s+/g, ' ').trim(), 120);
}

/**
 * Read JSON from the database; broken values yield the fallback value.
 * @param {string|null} json stored text
 * @param {string} fallback text that is read when the value is missing
 * @param {any} broken result for invalid JSON
 * @returns {any}
 */
function parseStored(json, fallback, broken) {
  return jsonOr(json || fallback, broken);
}

/** The sentence for a damaged mail file; the program's own message goes to the log. @param {any} HttpError @param {unknown} e @returns {never} */
function unreadableMail(HttpError, e) {
  console.error('Bestellmail nicht lesbar:', errorText(e));
  throw new HttpError(422, 'Datei nicht lesbar. Sie ist beschädigt oder unvollständig. Speichere die Mail noch einmal und lade sie neu hoch.');
}

/**
 * Job queue: create, process, display, delete, retry jobs.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass,
 *   settings: () => Record<string, any>, mapOrder: (order: Record<string, any>, noHeader?: boolean) => object,
 *   runBridge?: typeof runBridge }} ctx runBridge only for tests (Python stand-in)
 * @returns {Record<string, (...args: any[]) => any>}
 */
export function createAiQueue(ctx) {
  const { db, HttpError, settings, mapOrder } = ctx;
  const bridge = ctx.runBridge || runBridge;
  // busy: a job is running; running: which one and – once started – its Python process (for cancelling on delete)
  const state = { busy: false, running: null };

  /**
   * Mark a job as failed.
   * @param {number} id Job
   * @param {string} message error text
   * @returns {void}
   */
  const markJobError = (id, message) => {
    db.prepare("UPDATE ai_jobs SET status = 'error', error = ?, finished_at = ? WHERE id = ?").run(message, now(), id);
  };

  /**
   * AI server busy or briefly unreachable: the job stays in the queue and comes up again after a pause
   * (30 s, 1, 2, 5, then 10 min). Not an error – the mail is not broken, the server is just full.
   * @param {Record<string, any>} job row from ai_jobs
   * @param {boolean} [refused] connection refused: short interval, message 'nicht erreichbar'
   * @returns {void}
   */
  function retryLater(job, refused = false) {
    const attempt = (job.attempts || 0) + 1;
    const delayS = refused ? REFUSED_DELAY_S : RETRY_DELAYS_S[Math.min(attempt, RETRY_DELAYS_S.length) - 1];
    const at = new Date(Date.now() + delayS * 1000);
    const hhmm = at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
    const reason = refused ? 'KI-Server nicht erreichbar' : 'KI-Server gerade ausgelastet';
    db.prepare("UPDATE ai_jobs SET status = 'queued', attempts = ?, retry_at = ?, started_at = NULL, error = ? WHERE id = ?")
      .run(attempt, at.toISOString(), `${reason}: neuer Versuch um ${hhmm} (${attempt}. Wiederholung)`, job.id);
  }

  /**
   * Should a failed AI run be retried later? 429/connection drop: up to MAX_RETRIES; refused
   * connection only REFUSED_RETRIES times, briefly (afterwards friendlyError reports "not reachable").
   * @param {Record<string, any>} result response from Python
   * @param {Record<string, any>} job row from ai_jobs
   * @returns {'' | 'overloaded' | 'refused'} empty = do not retry
   */
  function retryKind(result, job) {
    const error = String(result.error || ''), attempts = job.attempts || 0;
    if (REFUSED_ERROR_RE.test(error)) return attempts < REFUSED_RETRIES ? 'refused' : '';
    return TRANSIENT_ERROR_RE.test(error) && attempts < MAX_RETRIES ? 'overloaded' : '';
  }

  /** Timer until the earliest scheduled retry (only one at a time). @type {NodeJS.Timeout|null} */
  let retryTimer = null;
  /** If there is nothing to do right now but a retry is scheduled: check again at that time. @returns {void} */
  function wakeForNextRetry() {
    const next = db.prepare("SELECT MIN(retry_at) AS t FROM ai_jobs WHERE status = 'queued' AND retry_at IS NOT NULL").get();
    if (!next || !next.t || retryTimer) return;
    retryTimer = setTimeout(() => { retryTimer = null; work(); }, retryWait(next.t));
    retryTimer.unref();
  }

  /**
   * Let the AI evaluate a job and record the result.
   * @param {Record<string, any>} job row from ai_jobs
   * @param {Record<string, any>} st AI settings
   * @param {Record<string, any>} cfg prepared AI configuration (llmConfig)
   * @returns {Promise<void>}
   */
  async function runLlmJob(job, st, cfg) {
    const api = cfg.provider === 'ollama' ? null : { provider: cfg.provider, url: cfg.url, model: cfg.model, key: cfg.key };
    const input = {
      mode: 'llm', force_llm: !!job.force_llm, text: job.mail, url: st.ai_url, model: st.ai_model, threads: st.ai_threads,
      timeout: api ? API_TIMEOUT_S : st.ai_timeout, api, redact: !api && !aiOnHomeNetwork(/** @type {any} */ (cfg)), // Ollama outside; bridge.py redacts for every API
    };
    const onStart = (child) => { state.running = { ...state.running, child }; };
    const result = await bridge(input, (Number(st.ai_timeout) || DEFAULT_TIMEOUT_S) * 1000 + BRIDGE_GRACE_MS, onStart);
    // deleted in the meantime? Then record nothing
    if (!db.prepare('SELECT 1 FROM ai_jobs WHERE id = ?').get(job.id)) return;
    const kind = !result.ok && !api ? retryKind(result, job) : '';
    if (kind) { retryLater(job, kind === 'refused'); return; }
    if (!result.ok) { markJobError(job.id, friendlyError(result.error, st)); return; }
    db.prepare("UPDATE ai_jobs SET status = 'done', source = ?, result = ?, stats = ?, error = NULL, finished_at = ? WHERE id = ?")
      .run(result.source || 'llm', JSON.stringify(result.orders || []), JSON.stringify(result.stats || {}), now(), job.id);
  }

  /** Process the next waiting job (only one at a time), then trigger the next. @returns {Promise<void>} */
  async function work() {
    if (state.busy) return;
    const job = db.prepare("SELECT * FROM ai_jobs WHERE status = 'queued' AND (retry_at IS NULL OR retry_at <= ? OR retry_at > ?) ORDER BY id LIMIT 1").get(now(), farAhead());
    if (!job) { wakeForNextRetry(); return; }
    state.busy = true;
    state.running = { id: job.id, child: null };
    db.prepare("UPDATE ai_jobs SET status = 'running', started_at = ? WHERE id = ?").run(now(), job.id);
    try {
      const st = settings();
      const cfg = llmConfig(st, DEFAULTS);
      if (llmOn(cfg)) await runLlmJob(job, st, cfg);
      else markJobError(job.id, 'Shop nicht bekannt und keine KI eingerichtet (Einstellungen › KI für Bestellmails). Trag die Bestellung von Hand ein.');
    } finally {
      // freed again even on a database error – otherwise the queue would stand still until restart
      state.running = null;
      state.busy = false;
    }
    setImmediate(work);
  }

  // parser runs one after another (one chain): 200 simultaneous requests would otherwise start 200 Python processes
  /** @type {Promise<unknown>} */
  let parseChain = Promise.resolve();
  let parseWaiting = 0;
  /**
   * Run the shop parsers for a mail text – only one at a time; if too many are already waiting, 429.
   * @param {string} text Mailtext
   * @returns {Promise<Record<string, any>>} answer from Python (runBridge never fails with an exception)
   */
  function runParseInTurn(text) {
    if (parseWaiting >= MAX_PARSE_WAITING) throw new HttpError(429, 'Der Server wertet schon mehrere Mails aus. Versuche es gleich noch einmal.');
    parseWaiting++;
    const run = parseChain.then(() => bridge({ mode: 'parse', text }, PARSE_TIMEOUT_MS)).finally(() => { parseWaiting--; });
    parseChain = run.catch(() => { /* the caller gets the error; the chain keeps running */ });
    return run;
  }

  /** No more than MAX_OPEN_JOBS waiting/running AI jobs – otherwise the AI would be busy for days with a pile of mails. @returns {void} */
  function checkQueueRoom() {
    const open = db.prepare("SELECT COUNT(*) AS n FROM ai_jobs WHERE status IN ('queued','running')").get().n;
    if (open >= MAX_OPEN_JOBS) {
      throw new HttpError(429, `Die Warteschlange ist voll (${MAX_OPEN_JOBS} Mails warten auf die KI). Warte, bis sie abgearbeitet sind, oder lösche Einträge.`);
    }
  }

  /**
   * Mail text from the text field or an uploaded file (.eml, .msg, PDF …).
   * @param {Record<string, any>} body request
   * @param {string} fileName file name (determines the format)
   * @returns {string}
   */
  function mailTextOf(body, fileName) {
    if (!body.file_b64) return typeof body.text === 'string' ? body.text : '';
    const buf = Buffer.from(String(body.file_b64), 'base64');
    if (!buf.length) throw new HttpError(400, 'Datei ist leer');
    try { return mailFileToText(fileName, buf); } catch (e) { return unreadableMail(HttpError, e); /* always throws */ }
  }

  /**
   * Record the result of the shop parsers; without a match the AI takes over in the background.
   * @param {number} id Job
   * @param {Record<string, any>} result response from Python
   * @returns {void}
   */
  function storeParseResult(id, result) {
    if (result.ok && result.source) {
      db.prepare("UPDATE ai_jobs SET status = 'done', source = ?, result = ?, stats = ?, started_at = created_at, finished_at = ? WHERE id = ?")
        .run(result.source, JSON.stringify(result.orders), JSON.stringify(result.stats || {}), now(), id);
    } else if (!result.ok && /Python/.test(result.error || '')) {
      markJobError(id, result.error);
    } else {
      setImmediate(work);
    }
  }

  /**
   * Evaluate an order mail: first the shop parsers (fast), otherwise queue it as a job for the AI.
   * @param {{ text?: string, name?: string, file_b64?: string }} body
   * @returns {Promise<object>} the job (jobView)
   */
  async function createJob(body) {
    const fileName = cutText(String(body.name || ''), 200);
    let text = mailTextOf(body, fileName).replace(/\r\n?/g, '\n').trim();
    const synth = synthHeader(text);
    if (synth) text = synth;
    if (text.length < MIN_MAIL_LENGTH) throw new HttpError(400, 'Kein Mailtext');
    if (text.length > MAX_MAIL_LENGTH) text = cutText(text, MAX_MAIL_LENGTH);
    const name = jobName(text, fileName);
    checkQueueRoom();
    const parsed = await runParseInTurn(text);
    const id = Number(db.prepare('INSERT INTO ai_jobs (status, name, mail, created_at, no_header) VALUES (?, ?, ?, ?, ?)')
      .run('queued', name, text, now(), synth ? 1 : 0).lastInsertRowid);
    storeParseResult(id, parsed);
    // clean up old, finished jobs – waiting and running ones always stay
    db.prepare(`DELETE FROM ai_jobs WHERE id NOT IN (SELECT id FROM ai_jobs ORDER BY id DESC LIMIT ${MAX_JOBS}) AND status NOT IN ('queued','running')`).run();
    return jobView(id);
  }

  /**
   * Delete a job; if the AI is currently running for it, it is cancelled.
   * @param {number} id Job
   * @returns {{ ok: true }}
   */
  function deleteJob(id) {
    mustExist(db.prepare('SELECT status FROM ai_jobs WHERE id = ?').get(id), 'Nicht gefunden');
    if (state.running && state.running.id === id && state.running.child) state.running.child.kill('SIGKILL');
    db.prepare('DELETE FROM ai_jobs WHERE id = ?').run(id);
    return { ok: true };
  }

  /**
   * Requeue a finished or failed job, forcing it through the AI on request.
   * @param {number} id Job
   * @param {{ force_llm?: boolean }} [body]
   * @returns {object} the job (jobView)
   */
  function retryJob(id, body = {}) {
    const j = mustExist(db.prepare('SELECT status FROM ai_jobs WHERE id = ?').get(id), 'Nicht gefunden');
    if (j.status === 'queued' || j.status === 'running') throw new HttpError(409, 'Läuft schon');
    db.prepare(`UPDATE ai_jobs SET status = 'queued', error = NULL, result = NULL, source = NULL, started_at = NULL, finished_at = NULL,
      attempts = 0, retry_at = NULL, force_llm = ? WHERE id = ?`).run(body.force_llm ? 1 : 0, id);
    setImmediate(work);
    return jobView(id);
  }

  /**
   * How many jobs are ahead of a waiting job (null if it is not waiting).
   * @param {Record<string, any>} job row from ai_jobs
   * @returns {number|null}
   */
  function queueInfo(job) {
    if (job.status !== 'queued') return null;
    return db.prepare("SELECT COUNT(*) AS n FROM ai_jobs WHERE status IN ('queued','running') AND id < ?").get(job.id).n;
  }

  /**
   * Short summary of a job for the list.
   * @param {Record<string, any>} j row from ai_jobs
   * @returns {object}
   */
  function jobSummary(j) {
    const orders = parseStored(j.result, '[]', []);
    const first = orders[0] || {};
    return {
      id: j.id, status: j.status, name: j.name, source: j.source, error: j.error, purchase_id: j.purchase_id,
      created_at: j.created_at, started_at: j.started_at, finished_at: j.finished_at, ahead: queueInfo(j),
      mail_type: first.mail_type || null, shop: first.shop || null, order_number: first.order_number || null, total: first.total ?? null,
      orders: orders.length, items: orders.reduce((s, x) => s + (x.items || []).length, 0),
    };
  }

  /** The last 20 jobs as a short summary. @returns {object[]} */
  function listJobs() {
    return db.prepare('SELECT id, status, name, source, error, purchase_id, created_at, started_at, finished_at, result FROM ai_jobs ORDER BY id DESC LIMIT 20').all()
      .map(jobSummary);
  }

  /**
   * A job with mail text and the processed orders.
   * @param {number} id Job
   * @returns {object}
   */
  function jobView(id) {
    const j = mustExist(db.prepare('SELECT * FROM ai_jobs WHERE id = ?').get(id), 'Nicht gefunden');
    const orders = parseStored(j.result, '[]', []);
    const stats = parseStored(j.stats, '{}', {});
    return {
      id: j.id, status: j.status, name: j.name, source: j.source, error: j.error, purchase_id: j.purchase_id,
      created_at: j.created_at, started_at: j.started_at, finished_at: j.finished_at, ahead: queueInfo(j), stats,
      mail: j.mail, orders: orders.map((o) => suggestVat(db, mapOrder(o, !!j.no_header), j.mail)),
    };
  }

  /** Connection test: Python version and reachability of the AI. @returns {Promise<object>} */
  async function test() {
    const st = settings();
    const out = { url: st.ai_url, model: st.ai_model, python: null, reachable: false, models: [], model_found: false, error: null };
    out.python = await pythonVersion();
    const t = await llmTest(llmConfig(st, DEFAULTS));
    const tooOld = pythonTooOld(out.python);
    return { ...out, ...t, python: out.python, python_ok: !!out.python && !tooOld,
      ...(tooOld ? { error: `${out.python} ist zu alt: Die Mail-Auswertung braucht Python ${MIN_PYTHON.join('.')} oder neuer` } : {}) };
  }

  return { work, createJob, deleteJob, retryJob, listJobs, jobView, test };
}
