// Update check (feature „update_check“, on by default since the wish of the owner, 23.12.2026): asks the GitHub releases of the
// project page twice a day whether a newer version exists. Nothing is transmitted except the request itself (no account, no version,
// no data; identifier 'Layerholm-Update-Pruefung'), so GitHub sees the internet address. The result appears as a window for admins
// (lib/core/update-prompt.js), under 'Mehr › Status › Updates' and once per version as a message. Nothing installs by itself.
// The only source is the project page (https://github.com/<owner>/<name>); links from the answer count only if they lie there.
// For tests: LAYERHOLM_UPDATE_URL replaces the address of the query (e.g. a dummy on 127.0.0.1).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { environment } from './environment.js';
import { MS_PER_MINUTE, MS_PER_HOUR, MS_PER_DAY } from '../util/time-units.js';
import { settingSet } from './setting-save.js';
import { quietReport, errorText, germanDay } from '../util/util.js';
import { releaseRead, isNew, versionsDate } from './update-release.js';
import { cutText } from '../../shared/cut-text.js';
import { plainError } from '../util/plain-error.js';

export { releaseRead, isNew, versionsDate };
/** Minimum gap between two automatic queries (twice a day) */
export const UPDATE_GAP_MS = 12 * MS_PER_HOUR;
/** Random extra gap, so that installations do not all ask at the same moment */
export const UPDATE_SPREAD_MS = MS_PER_HOUR;
/** Longest pause that GitHub can ask for (Retry-After, rate limit) */
const BLOCK_MAX_MS = 7 * MS_PER_DAY;
const ANSWER_MAX_BYTES = 512 * 1024;
const TIME_LIMIT_MS = 10000;
const START_MIN_MS = MS_PER_MINUTE, START_SPREAD_MS = 5 * MS_PER_MINUTE;
const TICK_MS = 10 * MS_PER_MINUTE;
const ERROR_MAX = 200;
const DATE_CHARS = 10;
const MS_PER_S = 1000;
const RATE_STATUS = [403, 429];
const REPO_PATTERN = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/;
/** Key in settings: last query with its result */
export const UPDATE_STATE = 'update_state';
/** Key in settings: when the first account was created, while the setup wizard is neither finished nor skipped */
export const WIZARD_OPEN = 'wizard_open_since';
/** Longest time the search waits for the wizard; after that it runs anyway */
export const WIZARD_HOLD_MS = MS_PER_DAY;

/**
 * Project page from the environment or package.json („repository“).
 * @param {string|undefined} env LAYERHOLM_REPO
 * @param {string} packageText content of package.json ('' if not readable)
 * @returns {string|null} https://github.com/<owner>/<name> without a slash at the end
 */
export function repoAddress(env, packageText) {
  if (env && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(env)) return env.replace(/\/$/, '');
  try {
    const r = JSON.parse(packageText).repository;
    const u = String((r && r.url) || r || '').replace(/^git\+/, '').replace(/\.git$/, '');
    return REPO_PATTERN.test(u) ? u : null;
  } catch { return null; /* package.json without a readable „repository“: no project page */ }
}

/**
 * How long GitHub asks to wait after a refusal (Retry-After in seconds or as a date, else the reset of the rate limit).
 * @param {{ get: (name: string) => string|null }} headers
 * @param {number} now
 * @returns {number} milliseconds, at least one hour
 */
export function retryAfterMs(headers, now) {
  const after = headers.get('retry-after') || '';
  const reset = headers.get('x-ratelimit-remaining') === '0' ? Number(headers.get('x-ratelimit-reset')) * MS_PER_S - now : 0;
  const asked = /^\d+$/.test(after) ? Number(after) * MS_PER_S : after ? Date.parse(after) - now : reset;
  return Math.min(BLOCK_MAX_MS, Math.max(MS_PER_HOUR, asked || 0));
}

/**
 * Body of an answer as text, stopped as soon as it gets too large.
 * @param {Response} r
 * @returns {Promise<string>}
 */
async function limitedText(r) {
  /** @type {Uint8Array[]} */
  const parts = [];
  let size = 0;
  for await (const part of /** @type {any} */ (r.body || [])) {
    size += part.length;
    if (size > ANSWER_MAX_BYTES) throw new Error('Antwort zu groß');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

/**
 * Default query (read only, time limit, size limit). A refusal (403, 429) carries the pause in `retryMs`.
 * @param {string} address
 * @returns {Promise<unknown>} JSON of the answer
 */
async function fetchHttp(address) {
  const r = await fetch(address, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Layerholm-Update-Pruefung' },
    signal: AbortSignal.timeout(TIME_LIMIT_MS), redirect: 'error' }).catch((e) => {
    throw new Error(e.name === 'TimeoutError' ? 'GitHub hat zu lange gebraucht' : 'GitHub nicht erreichbar');
  });
  if (r.ok) return readable(await limitedText(r));
  await r.body?.cancel();
  if (RATE_STATUS.includes(r.status)) {
    throw Object.assign(new Error('GitHub lässt gerade keine Abfrage zu. Layerholm versucht es später.'), { retryMs: retryAfterMs(r.headers, Date.now()) });
  }
  throw new Error(r.status === 404 ? 'Projektseite oder Release nicht gefunden (nicht öffentlich?)' : `Antwort ${r.status}`);
}

/** JSON of an answer. @param {string} text @returns {unknown} @throws {Error} if it is something else, for example a login page */
function readable(text) {
  try { return JSON.parse(text); } catch { throw new Error('Antwort der Projektseite nicht lesbar'); }
}

/** Result fields of a release in the state */
const RELEASE_FIELDS = ['tag', 'url', 'setup', 'setup_signed', 'package', 'signed', 'sha256', 'published', 'notes'];

/**
 * Is an automatic query due? A state of an earlier version has no `next_ms`.
 * @param {Record<string, any>} old last state
 * @param {number} t now
 * @returns {boolean}
 */
function due(old, t) {
  if (!old.checked_ms || old.checked_ms > t + MS_PER_DAY) return true; // never asked, or the clock was set back
  return t >= (old.next_ms || old.checked_ms + UPDATE_GAP_MS);
}

/**
 * Ask once and build the new state. After an error the last known release stays.
 * @param {Record<string, any>} old last state
 * @param {number} t now
 * @param {{ source: string, repo: string, fetchUrl: (a: string) => Promise<unknown> }} from
 * @returns {Promise<Record<string, any>>}
 */
async function queried(old, t, { source, repo, fetchUrl }) {
  /** @type {Record<string, any>} */
  const fresh = { checked_ms: t, checked_at: new Date(t).toISOString(), error: '', tag: '', url: '', setup: '',
    next_ms: t + UPDATE_GAP_MS + crypto.randomInt(UPDATE_SPREAD_MS), blocked_ms: 0 };
  try {
    Object.assign(fresh, releaseRead(await fetchUrl(source), repo));
  } catch (e) {
    const err = /** @type {Error & { retryMs?: number }} */ (e);
    for (const field of RELEASE_FIELDS) if (old[field] !== undefined) fresh[field] = old[field];
    fresh.error = cutText(plainError(err.message || err), ERROR_MAX);
    if (err.retryMs) { fresh.blocked_ms = t + err.retryMs; fresh.next_ms = Math.max(fresh.next_ms, fresh.blocked_ms); }
  }
  return fresh;
}

/** @typedef {{ an: boolean, available: boolean|null, text: string, url?: string, setup_url?: string, tag?: string, checked_at?: string }} UpdateState
 *   display under 'Mehr › Status › Updates' (available: null = unknown) */

/**
 * State for the status page.
 * @param {{ on: boolean, repo: string|null, version: string, s: Record<string, any>|null, withSetup: boolean }} v
 * @returns {UpdateState}
 */
function shownState({ on, repo, version, s, withSetup }) {
  if (!on) return { an: false, available: null, text: 'Die Suche nach neuen Versionen ist aus. Layerholm fragt nichts ab.' };
  if (!repo) return { an: true, available: null, text: 'Keine Projektseite eingetragen. Es gibt nichts zu prüfen.' };
  if (!s || !s.checked_at) return { an: true, available: null, text: 'Noch nicht geprüft. Die erste Prüfung läuft kurz nach dem Start, danach zweimal am Tag.' };
  const when = `Geprüft am ${germanDay(String(s.checked_at).slice(0, DATE_CHARS))}.`;
  const reason = s.error && !/[.!?]$/.test(s.error) ? `${s.error}.` : s.error; // the text is followed by further sentences
  const failed = s.error ? ` Letzte Abfrage ohne Antwort: ${reason}` : '';
  const known = { an: true, checked_at: s.checked_at };
  if (s.tag && isNew(s.tag, version)) {
    return { ...known, available: true, text: `Neue Version ${s.tag} ist da (du hast ${version || '?'}). ${when}${failed}`, url: s.url,
      setup_url: withSetup && s.setup ? s.setup : undefined, tag: s.tag };
  }
  if (s.error) return { ...known, available: null, text: `${when} Keine Antwort von der Projektseite: ${reason}` };
  if (!s.tag) return { ...known, available: null, text: `${when} Kein Release gefunden.` };
  return { ...known, available: false, text: `Du hast die neueste Version. ${when}`, tag: s.tag };
}

/**
 * Create the update check.
 * @param {{ repo: string|null, version: string, an: () => boolean, load: () => Record<string, any>|null, save: (state: Record<string, any>) => void,
 *   report: (tag: string, url: string) => void, fetchUrl?: (address: string) => Promise<unknown>, now?: () => number, address?: string }} deps
 *   an = feature switched on; load/save = last state (settings); fetchUrl and now replaceable for tests only
 * @returns {{ check: (force?: boolean) => Promise<boolean>, state: (withSetup?: boolean) => UpdateState, tick: () => Promise<boolean>,
 *   release: () => (Record<string, any>|null) }} release = the newer release, null if there is none or the check is off
 */
export function createUpdateCheck({ repo, version, an, load, save, report, fetchUrl = fetchHttp, now = Date.now, address }) {
  const source = address || environment('UPDATE_URL') || (repo ? `${repo.replace('https://github.com/', 'https://api.github.com/repos/')}/releases/latest` : '');
  let running = /** @type {Promise<boolean>|null} */ (null);

  /** Query, save and report. @param {Record<string, any>} old @param {number} t @returns {Promise<boolean>} */
  async function query(old, t) {
    const fresh = await queried(old, t, { source, repo: String(repo), fetchUrl });
    save(fresh);
    if (!fresh.error && fresh.tag && isNew(fresh.tag, version)) report(fresh.tag, fresh.url);
    return true;
  }

  /**
   * Ask once (only if switched on, a project page is known and the query is due, or if forced). A pause asked by GitHub always counts.
   * @param {boolean} [force] ignore the gap
   * @returns {Promise<boolean>} true = actually queried
   */
  async function check(force = false) {
    if (!an() || !repo || !source) return false;
    if (running) return running;
    const old = load() || {};
    const t = now();
    if ((old.blocked_ms > t && old.blocked_ms - t <= BLOCK_MAX_MS) || (!force && !due(old, t))) return false;
    running = query(old, t).finally(() => { running = null; });
    return running;
  }

  /** The newer release, or null. @returns {Record<string, any>|null} */
  function release() {
    const s = an() && repo ? load() : null;
    return s && s.tag && isNew(s.tag, version) ? s : null;
  }
  /** State for the status page. @param {boolean} [withSetup] include the link to the setup (useful on Windows only) @returns {UpdateState} */
  const state = (withSetup = true) => shownState({ on: an(), repo, version, s: load(), withSetup });
  return { check, state, release, tick: () => check(false) };
}

/** Content of package.json (for the project page). @returns {string} empty if not readable */
function packageLabel() {
  try { return fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'); } catch { return ''; /* without package.json no project page */ }
}

/**
 * Is the setup wizard of a new installation still open? Then nothing is asked: its last step offers to switch the search off.
 * A clock that is off by more than a day also ends the wait, so it can never last forever.
 * @param {import('./types.js').Db} db
 * @returns {boolean} false for installations without the mark (all existing ones) and after WIZARD_HOLD_MS
 */
export function wizardHolds(db) {
  const row = /** @type {{ value?: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(WIZARD_OPEN));
  return !!row?.value && Math.abs(Date.now() - Number(row.value)) < WIZARD_HOLD_MS;
}

/**
 * Start the timers: first check a few minutes after the start, then a look every ten minutes whether one is due.
 * Without any account (fresh installation) nothing is asked, nor while the setup wizard is open (at most 24 hours).
 * @param {import('./types.js').Db} db
 * @param {() => Promise<boolean>} run the check
 * @returns {void}
 */
export function updateTimers(db, run) {
  /** Trigger the check; errors only to the log. @returns {Promise<void>} */
  async function tick() {
    try {
      if (db.prepare('SELECT 1 FROM users LIMIT 1').get() && !wizardHolds(db)) await run();
    } catch (e) { console.error('Update-Prüfung:', errorText(e)); }
  }
  setTimeout(tick, START_MIN_MS + crypto.randomInt(START_SPREAD_MS)).unref();
  setInterval(tick, TICK_MS).unref();
}

/**
 * Create the update check with storage in the settings and a message, and, except with NO_BOT (tests), start the timers.
 * @param {{ db: import('./types.js').Db, featOn: (k: string) => boolean, version: string,
 *   notify: (type: string, key: string|null, msg: Record<string, any>) => Promise<boolean> }} deps
 * @returns {ReturnType<typeof createUpdateCheck>}
 */
export function updateStart({ db, notify, featOn, version }) {
  const check = createUpdateCheck({
    repo: repoAddress(environment('REPO'), packageLabel()), version, an: () => featOn('update_check'),
    /** Last state from the settings. @returns {Record<string, any>|null} */
    load() {
      const z = db.prepare('SELECT value FROM settings WHERE key = ?').get(UPDATE_STATE);
      try { return z ? JSON.parse(String(z.value)) : null; } catch { return null; /* damaged entry: as if never checked */ }
    },
    save: (state) => settingSet(db, UPDATE_STATE, state),
    report: (tag, url) => quietReport(notify, 'update', `update:${tag}`, { title: '🎉 Neue Version von Layerholm', hash: '#status',
      text: `Version ${tag} ist erschienen. Unter Mehr › Status & Updates steht, wie du sie bekommst. ${url}` }),
  });
  if (!process.env.NO_BOT) updateTimers(db, check.tick);
  return check;
}
