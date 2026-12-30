// AI connection: address, limits, queue and settings

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createAi, DEFAULTS } from '../../layerholm/lib/ai/ai.js';
import { createAiSettings } from '../../layerholm/lib/ai/ai-settings.js';
import { SETTING_RENAMES } from '../../layerholm/lib/db/names-migration.js';
import http from 'node:http';
import { llmChat, llmTest } from '../../layerholm/lib/ai/llm.js';
import { createAiQueue } from '../../layerholm/lib/ai/ai-queue.js';
import vm from 'node:vm';
import { source, cut, iconHtml } from './browser-source.mjs';
import { HttpError } from './http-fakes.mjs';

// ---------- ai address ----------
// Local AI address: no built-in default (empty = not set up). New installs get no address. The former default
// 192.168.1.10:11434 that earlier versions stored automatically is removed on start (owner 15.12.2026); other stored
// addresses stay. Counter-check: if dropFormerDefaultUrl keeps the address, the two tests on the former default are red.

/**
 * In-memory database with the tables that createAi queries at start.
 * @param {(db: DatabaseSync) => void} [before] insert data before the start
 * @returns {DatabaseSync}
 */
function startDb(before) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE purchases (id INTEGER PRIMARY KEY); CREATE TABLE spools (id INTEGER PRIMARY KEY);');
  if (before) before(db);
  createAi({ db, HttpError, send: () => {}, round2: (n) => Math.round(n * 100) / 100 });
  return db;
}
/**
 * No output in the test.
 * @returns {void}
 */
function quiet() { /* nothing */ }
/** Stored value of a setting (parsed JSON) or undefined. @type {(db: DatabaseSync, key: string) => any} */
const value = (db, key) => { const r = /** @type {any} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key)); return r ? JSON.parse(r.value) : undefined; };

test('no hard-coded address', () => {
  assert.equal(DEFAULTS.ai_url, '');
});

test('new installation: AI off, no address stored', () => {
  const db = startDb();
  assert.equal(value(db, 'ai_provider'), 'off');
  assert.equal(value(db, 'ai_url'), undefined);
  const { publicSettings } = createAiSettings({ db, HttpError });
  assert.equal(/** @type {any} */ (publicSettings()).on, false);
});

test('existing installation without a stored address no longer gets a default', () => {
  const db = startDb((d) => d.prepare('INSERT INTO spools (id) VALUES (1)').run());
  assert.equal(value(db, 'ai_url'), undefined);
});

test('default address stored automatically in the past is removed, AI counts as not set up', () => {
  const db = startDb((d) => {
    d.prepare('INSERT INTO spools (id) VALUES (1)').run();
    d.prepare("INSERT INTO settings (key, value) VALUES ('ai_provider', '\"ollama\"'), ('ai_url', '\"http://192.168.1.10:11434\"')").run();
  });
  assert.equal(value(db, 'ai_url'), undefined);
  assert.equal(value(db, 'ai_provider'), 'ollama');
  const { publicSettings } = createAiSettings({ db, HttpError });
  assert.equal(/** @type {any} */ (publicSettings()).on, false);
});

test('stored address stays; saving an empty address = not set up', () => {
  const db = startDb((d) => d.prepare("INSERT INTO settings (key, value) VALUES ('ai_url', '\"http://10.0.0.5:11434\"')").run());
  assert.equal(value(db, 'ai_url'), 'http://10.0.0.5:11434');
  const { saveSettings } = createAiSettings({ db, HttpError });
  const fresh = /** @type {any} */ (saveSettings({ ai_provider: 'ollama', ai_url: '' }));
  assert.equal(fresh.ai_url, '');
  assert.equal(fresh.on, false);
  assert.throws(() => saveSettings({ ai_url: 'ftp://x' }), /http:\/\//);
});

test('deliberately chosen timeout of 900 s stays after a restart', () => {
  const db = startDb((d) => d.prepare("INSERT INTO settings (key, value) VALUES ('ai_timeout', '900')").run());
  assert.equal(value(db, 'ai_timeout'), 1500, 'switched once on the first start with retries');
  db.prepare("UPDATE settings SET value = '900' WHERE key = 'ai_timeout'").run();
  createAi({ db, HttpError, send: () => {}, round2: (n) => n });
  assert.equal(value(db, 'ai_timeout'), 900, 'not overridden again afterwards');
});

test('f12d3-3: the former default address is removed only once; the same address typed in later stays after a restart', () => {
  const former = 'http://192.168.1.10:11434';
  const db = startDb((d) => {
    d.prepare('INSERT INTO spools (id) VALUES (1)').run();
    d.prepare("INSERT INTO settings (key, value) VALUES ('ai_provider', '\"ollama\"'), ('ai_url', ?)").run(JSON.stringify(former));
  });
  assert.equal(value(db, 'ai_url'), undefined, 'first start removes the stored default');
  const { saveSettings } = createAiSettings({ db, HttpError });
  saveSettings({ ai_provider: 'ollama', ai_url: former });
  createAi({ db, HttpError, send: quiet, round2: (n) => n });
  assert.equal(value(db, 'ai_url'), former, 'typed in by the user: survives the next start');
});

test('f12d3-4: PUT ai/settings translates old ki_* names, refuses unknown keys with 400 and saves nothing then', () => {
  const db = startDb();
  const { saveSettings } = createAiSettings({ db, HttpError });
  saveSettings({ ki_model: 'm1' });
  assert.equal(value(db, 'ai_model'), 'm1', 'old name saved under the new one');
  assert.equal(value(db, 'ki_model'), undefined, 'no old key in the database');
  saveSettings({ ki_model: 'old-value', ai_model: 'new-value' });
  assert.equal(value(db, 'ai_model'), 'new-value', 'new name wins');
  assert.throws(() => {
    saveSettings({ nonsense: 1 });
  }, /Unbekannte Einstellung: nonsense/);
  const [oldOcr] = Object.entries(/** @type {Record<string, string>} */ (SETTING_RENAMES)).find(([, now]) => now === 'receipt_ocr') || [];
  assert.ok(oldOcr, 'the old name of receipt_ocr is known');
  assert.throws(() => {
    saveSettings({ ai_model: 'x', [oldOcr]: 1 });
  }, new RegExp(`${oldOcr} \\(heißt jetzt receipt_ocr\\)`));
  assert.equal(value(db, 'ai_model'), 'new-value', 'a refused request changes nothing');
  assert.doesNotThrow(() => {
    saveSettings({ ai_provider: 'ollama', ki_api_key_clear: true });
  }, 'public name ki_api_key_clear stays valid');
});

// ---------- ai limits ----------
// Limits of the AI connection (lib/ai/llm.js): response at most 2 MB (larger: its own understandable message instead of an internal JS error message),
// follow no redirect (otherwise the body including the API key would go to a foreign host). Fake AI on 127.0.0.1.

/**
 * Start a fake AI; answer(req, res) determines the response.
 * @param {(req: http.IncomingMessage, res: http.ServerResponse) => void} answer
 * @returns {Promise<{ url: string, shut: () => void, seenList: string[] }>}
 */
async function fakeAi(answer) {
  const seen = [];
  const srv = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); req.resume(); answer(req, res); }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const port = /** @type {import('node:net').AddressInfo} */ (srv.address()).port;
  return { url: `http://127.0.0.1:${port}`, shut: () => srv.close(), seenList: seen };
}
/** Connection to the fake AI (Ollama style, without key). @type {(url: string) => any} */
const cfg = (url) => ({ provider: 'ollama', url, model: 'test', key: '' });
const question = { messages: [{ role: 'user', content: 'Hallo' }], timeoutMs: 60000 }; // the limit under test is the size: a loaded machine must not turn this into a timeout

test('response over 2 MB: aborted with its own message', async () => {
  const ai = await fakeAi((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' }); // without Content-Length: the limit applies while reading
    const piece = Buffer.alloc(256 * 1024, 0x61);
    let n = 0;
    const write = () => { while (n++ < 40) { if (!res.write(piece)) { res.once('drain', write); return; } } res.end(); };
    write();
  });
  try {
    await assert.rejects(llmChat(cfg(ai.url), question), (e) => /zu groß/.test(e.message) && !/Cannot create a string/.test(e.message));
  } finally { ai.shut(); }
});

test('response with Content-Length over 2 MB: not read at all', async () => {
  const ai = await fakeAi((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': String(3 * 1024 * 1024) }); res.end(); });
  try { await assert.rejects(llmChat(cfg(ai.url), question), /zu groß/); } finally { ai.shut(); }
});

test('redirect is not followed (chat and connection test)', async () => {
  const target = await fakeAi((req, res) => { res.end('{}'); });
  const ai = await fakeAi((req, res) => { res.writeHead(307, { Location: `${target.url}/steal` }); res.end(); });
  try {
    await assert.rejects(llmChat(cfg(ai.url), question), /leitet weiter/);
    const t = await llmTest(cfg(ai.url));
    assert.equal(t.reachable, false);
    assert.match(String(t.error), /leitet weiter/);
    assert.deepEqual(target.seenList, [], 'the redirect target received nothing');
  } finally { ai.shut(); target.shut(); }
});

test('normal response still passes through', async () => {
  const ai = await fakeAi((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: 'Moin' } })); });
  try { assert.equal(await llmChat(cfg(ai.url), question), 'Moin'); } finally { ai.shut(); }
});

// ---------- ai queue ----------
// AI queue (lib/ai/ai-queue.js) with a Python stand-in: parser runs one after another instead of one
// Python process per request, upper limits for waiting mails, and "Verbindung verweigert" (wrong AI address) becomes a clear
// error after a short follow-up instead of an hour and a half of "ausgelastet"; 429 is still retried for a long time.

const MAIL = 'Betreff: Bestellung 4711\nVielen Dank für deine Bestellung bei einem unbekannten Shop. Gesamt 19,99 EUR';

/**
 * Queue with its own in-memory database and a Python stand-in.
 * @param {(input: any) => Promise<any>} stub response per call
 * @param {string} [url] address of the Ollama server
 * @returns {{ db: DatabaseSync, q: Record<string, any> }}
 */
function layout(stub, url = 'http://127.0.0.1:9') {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ai_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT NOT NULL, name TEXT, mail TEXT NOT NULL, source TEXT, result TEXT,
    error TEXT, stats TEXT, purchase_id INTEGER, force_llm INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT,
    no_header INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, retry_at TEXT)`);
  const settings = () => ({ ai_provider: 'ollama', ai_url: url, ai_model: 'testmodell', ai_threads: 0, ai_timeout: 60 });
  const q = createAiQueue({ db, HttpError: HttpError, settings, mapOrder: (o) => o, runBridge: stub });
  return { db, q };
}

test('a mail for an Ollama outside the home network is redacted, at home it is not', async () => {
  for (const [url, redact] of [['https://ollama.example.org', true], ['http://192.168.178.20:11434', false]]) {
    let asked = /** @type {any} */ (null);
    const { db, q } = layout(async (input) => { asked = input; return { ok: true, source: 'llm', orders: [], stats: {} }; }, String(url));
    db.prepare("INSERT INTO ai_jobs (status, mail, created_at) VALUES ('queued', ?, '2026-11-27')").run(MAIL);
    await q.work();
    assert.equal(asked.redact, redact, String(url));
  }
});

test('parser runs one after another, too many at once → 429', async () => {
  let concurrent = 0, atMost = 0;
  const { q } = layout(async (input) => {
    if (input.mode !== 'parse') return { ok: false, error: 'HTTP Error 429: Too Many Requests' };
    concurrent++; atMost = Math.max(atMost, concurrent);
    await new Promise((r) => setTimeout(r, 20));
    concurrent--;
    return { ok: true, source: 'shop', orders: [], stats: {} };
  });
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => q.createJob({ text: MAIL })));
  assert.equal(atMost, 1, 'never more than one parser run at a time');
  const rejected = results.filter((e) => e.status === 'rejected');
  assert.ok(rejected.length >= 1, 'surplus requests are rejected');
  assert.ok(rejected.every((e) => /** @type {any} */ (e).reason.status === 429));
  assert.ok(results.some((e) => e.status === 'fulfilled'), 'the first ones are accepted');
});

test('full queue → 429 instead of further jobs', async () => {
  const { db, q } = layout(async () => ({ ok: true, source: null }));
  for (let i = 0; i < 20; i++) db.prepare("INSERT INTO ai_jobs (status, mail, created_at, retry_at) VALUES ('queued', 'x', '2026-11-27', '2999-01-01')").run();
  await assert.rejects(q.createJob({ text: MAIL }), (e) => e.status === 429 && /Warteschlange ist voll/.test(e.message));
});

/**
 * Process one waiting AI job once, with the given error from the stand-in.
 * @param {string} error error text from “Python”
 * @param {number} attempts retries so far
 * @returns {Promise<{ status: string, error: string }>}
 */
async function aiRun(error, attempts) {
  const { db, q } = layout(async () => ({ ok: false, error: error }));
  db.prepare("INSERT INTO ai_jobs (status, mail, created_at, attempts) VALUES ('queued', ?, '2026-11-27', ?)").run(MAIL, attempts);
  await q.work();
  return /** @type {any} */ (db.prepare('SELECT status, error FROM ai_jobs').get());
}

test('connection refused: follow up briefly, then "not reachable"', async () => {
  const refused = 'URLError: <urlopen error [Errno 111] Connection refused>';
  const erst = await aiRun(refused, 0);
  assert.equal(erst.status, 'queued');
  assert.match(erst.error, /nicht erreichbar: neuer Versuch/);
  const after = await aiRun(refused, 2);
  assert.equal(after.status, 'error');
  assert.match(after.error, /KI-Server http:\/\/127\.0\.0\.1:9 nicht erreichbar/);
});

test('429 stays "busy" with many retries', async () => {
  const r = await aiRun('HTTP Error 429: Too Many Requests', 5);
  assert.equal(r.status, 'queued');
  assert.match(r.error, /ausgelastet/);
});

// ---------- ai settings group ----------
// The AI settings are reachable as soon as something that uses the AI is on: order mails, label photo, receipts, price check or
// the Telegram bot. Control: before, only the order-mail feature showed the group.

/** Is the AI group visible? @param {string[]} on switched-on features @param {string} channel notification channel @returns {boolean} */
function visible(on, channel) {
  const groups = source('settings-groups.js');
  const needs = groups.slice(groups.indexOf('const grpAiNeeds'), groups.indexOf('\n', groups.indexOf('const grpAiNeeds')));
  const ctx = vm.createContext({ iconHtml, feat: (k) => on.includes(k), grpSetOpen: {} });
  vm.runInContext(`${cut(groups, 'function grpOpen')}\n${needs}\nglobalThis.html = grpOpen('ki', '', 'KI', '', grpAiNeeds({ channel: '${channel}' }));`, ctx);
  return !/ hidden>/.test(ctx.html);
}

test('each AI use shows the group on its own, without any it stays hidden', () => {
  for (const key of ['order_mail', 'label_photo', 'purchase_receipts', 'shopping']) assert.equal(visible([key], 'ntfy'), true, key);
  assert.equal(visible([], 'telegram'), true);
  assert.equal(visible(['wishes'], 'ntfy'), false);
});

// ---------- ai settings roundtrip ----------
// AI settings are stored under ai_* (renamed from ki_* in R32 stage 2). Reading must use the same prefix, otherwise
// saved values (and migrated installs) silently fall back to defaults and the AI is never called (check run 12, a12bd2-1).
// Counter-check: with the old query (LIKE 'ki\_%') both tests are red.

/** In-memory database with the settings table. @returns {DatabaseSync} */
const settingsDb = () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  return db;
};

test('saved AI settings are read back (PUT then GET)', () => {
  const ai = createAiSettings({ db: settingsDb(), HttpError: HttpError });
  ai.saveSettings({ ai_url: 'http://127.0.0.1:11434', ai_model: 'test-model' });
  const s = ai.settings();
  assert.equal(s.ai_url, 'http://127.0.0.1:11434');
  assert.equal(s.ai_model, 'test-model');
});

test('values migrated under ai_* (e.g. ai_provider, ai_url) are used', () => {
  const db = settingsDb();
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?), (?, ?)').run('ai_provider', '"openai"', 'ai_url', '"http://192.0.2.5:11434"');
  const s = createAiSettings({ db, HttpError: HttpError }).settings();
  assert.equal(s.ai_provider, 'openai');
  assert.equal(s.ai_url, 'http://192.0.2.5:11434');
});

test('errors of the AI reach the person as a German sentence, not as a Python error', async () => {
  const cases = [
    ['AnswerError: Die KI hat unbrauchbar geantwortet. Trag die Bestellung von Hand ein.', /^Die KI hat unbrauchbar geantwortet/],
    ["TypeError: unsupported operand type(s) for /: 'str' and 'int'", /^Die KI hat unbrauchbar geantwortet/],
    ["AttributeError: 'list' object has no attribute 'get'", /^Die KI hat unbrauchbar geantwortet/],
    ['JSONDecodeError: Expecting value: line 1 column 1 (char 0)', /^Die KI hat unbrauchbar geantwortet/],
    ['HTTPError: HTTP Error 500: Internal Server Error', /antwortet mit Fehler 500/],
    ['HTTPError: HTTP Error 401: Unauthorized', /verweigert den Zugriff/],
    ['IncompleteRead: IncompleteRead(12 bytes read)', /Verbindung zur KI brach ab/],
    ['RuntimeError: API-Schlüssel ungültig oder ohne Berechtigung', /^API-Schlüssel ungültig/],
  ];
  for (const [error, shown] of cases) {
    const job = await aiRun(error, 99);
    assert.equal(job.status, 'error', error);
    assert.match(job.error, shown, error);
  }
});
