// Order mail -> proposal for a goods receipt.
// The recognition itself lives in ai/extract_order.py + ai/parsers.py (unchanged from the AI project).
// Known shops: parsers (milliseconds). Otherwise: AI (local via Ollama or on the internet), as a background job, only one at a time.
// This file creates the tables, assembles the parts and answers the requests under /api/ai/…:
//   ai-settings.js  settings (provider, address, model, timeout)
//   ai-mail-header.js       header lines for pasted mail content
//   ai-queue.js  job queue and call into Python
//   ai-assignment.js      assignment to existing manufacturers/types/colours and learning from corrections
import { createAiSettings, DEFAULTS } from './ai-settings.js';
import { createAiQueue } from './ai-queue.js';
import { createAiMatching } from './ai-assignment.js';

// lib/inventory/purchasing.js (price lookup via AI) reads the factory settings from here
export { DEFAULTS };

// Uploaded mails (PDF with images) can get large; more than 30 MB is no longer an order mail
const MAX_UPLOAD_BYTES = 30_000_000;

/** Create tables or add newer columns. @param {import('../core/types.js').Db} db @returns {void} */
function createTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT NOT NULL, name TEXT, mail TEXT NOT NULL,
      source TEXT, result TEXT, error TEXT, stats TEXT, purchase_id INTEGER, force_llm INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT);
    CREATE TABLE IF NOT EXISTS ai_alias (kind TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL, PRIMARY KEY (kind, src));
  `);
  /** Does ai_jobs already have this column? @type {(col: string) => boolean} */
  const hasCol = (col) => db.prepare('PRAGMA table_info(ai_jobs)').all().some((c) => c.name === col);
  const firstStartWithRetries = !hasCol('attempts');
  // attempts/retry_at: AI server busy (429) or connection lost → job waits and is retried later
  for (const col of ['force_llm', 'no_header', 'attempts']) {
    if (!hasCol(col)) db.exec(`ALTER TABLE ai_jobs ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasCol('retry_at')) db.exec('ALTER TABLE ai_jobs ADD COLUMN retry_at TEXT');
  if (firstStartWithRetries) raiseOldDefaultTimeout(db);
}

/**
 * One-time switch when moving to the version with retries (which creates the column attempts): the former
 * default of 900 s was often too tight for a local AI behind a proxy; the default is now 1500 s. Only once – anyone who
 * deliberately enters 900 s afterwards keeps that value even after a restart.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function raiseOldDefaultTimeout(db) {
  try {
    db.prepare("UPDATE settings SET value = '1500' WHERE key = 'ai_timeout' AND value = '900'").run();
  } catch { /* settings missing (database being set up) – nothing to convert */ }
}

/**
 * New, empty installation: AI off at first, so that nobody sends mails to an AI server unasked.
 * Installations with data stay with Ollama, because they already use the AI that way.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function defaultProviderForFreshInstall(db) {
  try {
    const hasProvider = db.prepare("SELECT 1 FROM settings WHERE key = 'ai_provider'").get();
    const fresh = !db.prepare("SELECT 1 FROM settings WHERE key IN ('ai_url', 'ai_model')").get() && !db.prepare('SELECT 1 FROM ai_jobs LIMIT 1').get()
      && !db.prepare('SELECT 1 FROM purchases LIMIT 1').get() && !db.prepare('SELECT 1 FROM spools LIMIT 1').get();
    if (!hasProvider && fresh) db.prepare("INSERT INTO settings (key, value) VALUES ('ai_provider', '\"off\"')").run();
    else dropFormerDefaultUrl(db);
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '\"1\"')").run(FORMER_URL_DONE);
  } catch { /* tables do not exist yet (database being built) – then there is nothing to decide either */ }
}

// Former built-in default address of the local AI (hard-coded until 27.11.2026, kept on existing installs until 15.12.2026)
const FORMER_DEFAULT_URL = 'http://192.168.1.10:11434';
/** Marker: the former default address has been removed once; after that an address typed in by the user stays, also this one (f12d3-3) */
const FORMER_URL_DONE = 'ai_former_url_dropped';
/**
 * Remove the former default address once, if an earlier start stored it automatically (owner decision 15.12.2026: no AI runs there).
 * An address the user typed in differently stays. Without an address the local AI counts as not set up. Runs only until the marker is set,
 * so the same address typed in later is kept (it is a normal home network address).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function dropFormerDefaultUrl(db) {
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(FORMER_URL_DONE)) return;
  db.prepare("DELETE FROM settings WHERE key = 'ai_url' AND value = ?").run(JSON.stringify(FORMER_DEFAULT_URL));
}

/**
 * Order-mail recognition (goods receipt) with job queue and learning from corrections.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   round2: (n: number) => number } & Record<string, any>} ctx
 * @returns {Record<string, any>} routes and helpers (see the return at the end)
 */
export function createAi(ctx) {
  const { db, HttpError, send, round2 } = ctx;

  createTables(db);
  defaultProviderForFreshInstall(db);
  // After a restart: requeue started jobs (their Python process ended with the server)
  db.prepare("UPDATE ai_jobs SET status = 'queued', started_at = NULL WHERE status = 'running'").run();

  const { settings, publicSettings, saveSettings } = createAiSettings({ db, HttpError });
  const { mapOrder, learn } = createAiMatching({ db, round2 });
  const queue = createAiQueue({ db, HttpError, settings, mapOrder });

  /**
   * Read the request as JSON; allows large uploads (mail as a file), but at most MAX_UPLOAD_BYTES.
   * @param {import('node:http').IncomingMessage} req
   * @returns {Promise<Record<string, any>>}
   */
  async function readBig(req) {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'Datei zu groß (max. 30 MB)'); chunks.push(c); }
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Ungültiges JSON'); }
  }

  /**
   * Answer requests under /api/ai/….
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string[]} parts path parts after /api/
   * @returns {Promise<boolean>} false = not responsible
   */
  async function handle(req, res, parts) {
    const [r, a, b, c] = parts;
    if (r !== 'ai') return false;
    const m = req.method;
    const id = a === 'jobs' && b && /^\d+$/.test(b) ? Number(b) : null;
    if (a === 'settings' && m === 'GET') return send(res, 200, publicSettings()), true;
    if (a === 'settings' && m === 'PUT') return send(res, 200, saveSettings(await readBig(req))), true;
    if (a === 'test' && m === 'GET') return send(res, 200, await queue.test()), true;
    if (a === 'jobs' && !b && m === 'GET') return send(res, 200, queue.listJobs()), true;
    if (a === 'jobs' && !b && m === 'POST') return send(res, 201, await queue.createJob(await readBig(req))), true;
    if (id && !c && m === 'GET') return send(res, 200, queue.jobView(id)), true;
    if (id && !c && m === 'DELETE') return send(res, 200, queue.deleteJob(id)), true;
    if (id && c === 'retry' && m === 'POST') return send(res, 200, queue.retryJob(id, await readBig(req))), true;
    throw new HttpError(404, 'Unbekannte Anfrage');
  }

  setImmediate(queue.work);
  return { handle, learn, createJob: queue.createJob };
}
