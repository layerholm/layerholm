// german-all: allow legacy names (starts the real previous version, which still reads the old environment variable DRUCKORDNER_PRIVAT)
// Helper for the tests against a REAL previous version: layerholm/ of a git commit, extracted from the repository (not rebuilt by hand).
import fs from 'node:fs';
import path from 'node:path';
import { runTempBegin } from '../../tools/temp-run.mjs';
import { spawnSync } from 'node:child_process';
import { APP, TESTS, ok, skip, startServer, tempDir, client } from '../helpers.mjs';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(TESTS, '..');
const GIT_BUFFER_BYTES = 1024 * 1024 * 1024;
const RENAME_TRIES = 40, RENAME_PAUSE_MS = 250;

/**
 * Move the extracted folder to its shared name. Another script may have been faster; a virus scanner can hold the fresh files for a moment.
 * @param {string} partial own extraction
 * @param {string} dir shared name
 * @returns {void}
 */
function publish(partial, dir) {
  for (let i = 0; i < RENAME_TRIES && !fs.existsSync(dir); i++) {
    try { fs.renameSync(partial, dir); return; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_PAUSE_MS); }
  }
  fs.rmSync(partial, { recursive: true, force: true });
}

/**
 * Folder with layerholm/ of the commit (extracted once per run into the run folder, shared by the scripts that need the same commit).
 * @param {string} commit git commit
 * @param {string[]} probe path below the folder that must exist after extraction (e.g. ['layerholm', 'server.js'])
 * @returns {string|null} folder, null when git, tar or the commit are missing
 */
export function extractCommit(commit, probe) {
  const dir = path.join(runTempBegin(), `layerholm-old-${commit}`);
  if (fs.existsSync(path.join(dir, ...probe))) return dir;
  const archive = spawnSync('git', ['-c', 'safe.directory=*', 'archive', '--format=tar', commit, 'layerholm'], { timeout: 300000, cwd: ROOT, maxBuffer: GIT_BUFFER_BYTES });
  if (archive.status !== 0) return null;
  const partial = `${dir}.partial-${process.pid}`;
  fs.mkdirSync(partial, { recursive: true });
  // cwd instead of -C: the tar of Git for Windows cannot change into a Windows path
  if (spawnSync('tar', ['-x'], { timeout: 300000, cwd: partial, input: archive.stdout, maxBuffer: GIT_BUFFER_BYTES }).status === 0) publish(partial, dir);
  else fs.rmSync(partial, { recursive: true, force: true });
  return fs.existsSync(path.join(dir, ...probe)) ? dir : null;
}

/**
 * Add a row; columns that need a value and have no default get a placeholder.
 * @param {import('node:sqlite').DatabaseSync} db database
 * @param {string} table table
 * @param {Record<string, string|number>} values wanted values
 * @returns {void}
 */
export function put(db, table, values) {
  const row = { ...values };
  for (const c of db.prepare(`PRAGMA table_info("${table}")`).all()) {
    if (c.notnull && c.dflt_value === null && !c.pk && !(c.name in row)) row[c.name] = /INT|REAL|NUM/i.test(String(c.type)) ? 0 : 'x';
  }
  const names = Object.keys(row);
  db.prepare(`INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(',')}) VALUES (${names.map(() => '?').join(',')})`).run(...Object.values(row));
}

/**
 * Run a names-rollback.js against a data folder.
 * @param {string} script path of names-rollback.js
 * @param {string} data data folder
 * @param {string} previous folder of the previous version (its layerholm)
 * @param {string[]} more switches
 * @returns {{ code: number|null, text: string }}
 */
export function runRollback(script, data, previous, more) {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', script, '--data', data, '--previous', previous, ...more], { timeout: 300000, encoding: 'utf8' });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}

/**
 * Run a block against a running app on a data folder: start (a test line), log in, run the block, stop; the log of the app goes to `seen`.
 * @param {{ label: string, dir?: string, folder: string, login: { name: string, password: string }, seen: string[],
 *   work: (call: ReturnType<typeof client>, s: Awaited<ReturnType<typeof startServer>>) => Promise<any>, entry?: string }} run what to run;
 *   entry is auth/setup for a new installation
 * @returns {Promise<any>} result of the block
 */
export async function appRun({ label, dir, folder, login, seen, work, entry = 'auth/login' }) {
  const s = await startServer({ data: folder, keepData: true, dir, env: { DRUCKORDNER_PRIVAT: '0' } });
  ok(s.isReady, `${label} startet`);
  const call = client(s.H);
  try {
    await call('POST', entry, login);
    return await work(call, s);
  } finally { await s.stop(); seen.push(s.log()); }
}

/**
 * Start an app on the data folder, stop it again (the data stays).
 * @param {string} data data folder
 * @param {string} [dir] app folder (default: the new app)
 * @returns {Promise<{ ready: boolean, last: string, log: string }>}
 */
export async function bootOnce(data, dir) {
  const server = await startServer({ data, keepData: true, dir, env: { DRUCKORDNER_PRIVAT: '0' } });
  await server.stop();
  return { ready: !!server.isReady, last: server.log().trim().split('\n').pop() ?? '', log: server.log() };
}

/**
 * Set up a test against a real previous version: its app folder, the way-back tool of this version and a fresh data folder (ends the test with a skip note
 * when git or the commit are missing).
 * @param {string} commit git commit of the previous version
 * @param {string} prefix prefix of the temporary data folder
 * @returns {{ oldApp: string, rollbackTool: string, data: string, dbFile: string }}
 */
export function previousSetup(commit, prefix) {
  const prev = extractCommit(commit, ['layerholm', 'server.js']);
  if (!prev) { skip(`git oder Commit ${commit} fehlt: Rückweg-Test gegen die echte alte Fassung übersprungen`); process.exit(0); }
  const data = tempDir(prefix);
  return { oldApp: path.join(prev, 'layerholm'), rollbackTool: path.join(APP, 'lib', 'db', 'names-rollback.js'), data, dbFile: path.join(data, 'layerholm.db') };
}

/**
 * Start an app on a data folder, report whether it came up (a test line) and stop it again.
 * @param {string} label what is started
 * @param {string} folder data folder
 * @param {string} [dir] app folder (default: the new app)
 * @returns {Promise<void>}
 */
export async function startsFine(label, folder, dir) {
  const boot = await bootOnce(folder, dir);
  ok(boot.ready, `${label} startet (${boot.last})`);
}

/**
 * The lines the status page ('Mehr › Status › Daten') shows about names put aside, read from this version's names-hints.js.
 * @param {string} file database file
 * @returns {Promise<string[]>} "state|name|text" per line
 */
export async function statusHintLines(file) {
  const { statusNamesHints } = await import(new URL(`file://${path.join(APP, 'lib', 'db', 'names-hints.js').replace(/\\/g, '/')}`).href);
  const db = new DatabaseSync(file, { readOnly: true });
  /** @type {string[]} */
  const lines = [];
  /** @type {(group: unknown, name: string, state: string, text?: string) => number} */
  const collect = (_group, name, state, text = '') => { lines.push(`${state}|${name}|${text}`); return lines.length; };
  try { statusNamesHints(collect, db); } finally { db.close(); }
  return lines;
}

/**
 * Run the way-back tool of the PREVIOUS version with `--values-back` on a data folder (it does not know the new names and must leave them).
 * @param {string} previous folder of the previous version (its layerholm)
 * @param {string} folder data folder
 * @returns {{ ignores: boolean, said: string }} ignores: it says there is nothing to do; said: its last line
 */
export function previousToolSays(previous, folder) {
  const res = runRollback(path.join(previous, 'lib', 'db', 'names-rollback.js'), folder, previous, ['--values-back']);
  return { ignores: /kennt die neuen Werte|nicht nötig|nichts zurückzusetzen/.test(res.text), said: res.text.trim().split('\n').pop() ?? '' };
}

/** The UTC day as the names step stamps it: YYYYMMDD. @returns {string} */
const stampNow = () => new Date().toISOString().slice(0, 'YYYY-MM-DD'.length).replace(/-/g, '');
const STARTED_ON = stampNow();
/**
 * The day in the names that were put aside. A run just before midnight ends on the next day, so the day of the start and the day of now both count.
 * @param {string[]} names tables or columns
 * @returns {string} YYYYMMDD; the day of now if nothing (or a wrong day) was put aside, so that the check after it fails
 */
export function asideDay(names) {
  const days = new Set(names.map((n) => /_aside_(\d{8})$/.exec(n)?.[1]).filter(Boolean));
  const [day] = days;
  return days.size === 1 && day && [STARTED_ON, stampNow()].includes(day) ? day : stampNow();
}
