// german-all: allow legacy names (the real gateways from before the beta keep German tables, keys and file names)
// Gateway data from before the beta are refused with the notice of the app, and not one byte changes. The data come from REAL old gateways
// (git commits, extracted from the repository): schema 5 with German tables (07d2fcbf), schema 6 with German stored words (ed597c97), and a folder
// with the old file names. The way back to the real v2026.12.29 gateway: --names-back-for changes nothing and that gateway reads the data.
// Usage: node tests/gateway-pre-beta-real-old-legacy-test.mjs
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PRE_BETA_TEXT } from '../layerholm/lib/core/legacy/pre-beta.js';
import { ok, tempDir, waitUntil } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { oldAccount, oldSync } from './legacy/old-gateway.mjs';
import { run, runIn, gatewayProcess, start, sync, environment, guestRequest, accountPerCommand, GATEWAY } from './gateway-helpers.mjs';

/** The last commit whose gateway has the German tables (schema 5), one with schema 6 and German stored words, and the source of v2026.12.29 */
const SCHEMA5 = '07d2fcbf', GERMAN_WORDS = 'ed597c97', V29 = 'b8b5549f5';

/** @param {string} commit @returns {string} program folder of that gateway (ends the test with a note when git or the commit are missing) */
function gatewayOf(commit) {
  const root = extractCommit(commit, ['layerholm', 'gateway', 'server.js']);
  if (!root) { console.log(`Übersprungen: git, tar oder der Commit ${commit} sind nicht da.`); process.exit(0); }
  return path.join(root, 'layerholm', 'gateway');
}

/** Every file of the folder with the hash of its bytes (-shm is only the index of the write-ahead log, lock files hold the process id). @param {string} dir @returns {string} */
function bytes(dir) {
  const files = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !/-shm$|\.lock$/.test(e.name));
  return files.map((e) => path.join(e.parentPath, e.name)).sort()
    .map((f) => `${path.relative(dir, f)} ${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}`).join('\n');
}

/**
 * A data folder as the old gateway leaves it: an account and six failed logins (hint counters, events).
 * @param {string} oldDir
 * @returns {Promise<string>} data folder
 */
async function oldData(oldDir) {
  const data = tempDir('lh-gw-prebeta-');
  runIn(oldDir, data, {}, '--create-key');
  const key = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).schluessel, 'hex');
  const old = await start(data, {}, oldDir);
  ok(old.running, `alte Pforte läuft (${old.log().trim().split('\n').pop()})`);
  const guest = guestRequest(old.G, { legacy: true });
  /** @param {string} kind @param {object} fields @returns {Promise<any>} */
  const command = async (kind, fields) => JSON.parse((await oldSync(old.I, key, '/sync/befehl', {
    httpMethod: 'POST', payload: JSON.stringify({ befehl_id: `b${crypto.randomBytes(8).toString('hex')}`, art: kind, ...fields }) })).text);
  await oldAccount(guest, command, 'Real Alt', 4712);
  for (let i = 0; i < 6; i += 1) await guest('POST', '/api/auth/login', { name: 'Real Alt', passwort: 'falsch-falsch-1' });
  await old.stop();
  return data;
}

/**
 * The new gateway on the folder: notice, no port, it stays idle (a service manager would start it again and again), nothing changed.
 * @param {string} what
 * @param {string} data
 * @returns {Promise<void>}
 */
async function refused(what, data) {
  const before = bytes(data);
  const { p, log } = gatewayProcess(data, GATEWAY, {}, 0, 0);
  await waitUntil(() => log().includes(PRE_BETA_TEXT) || p.exitCode !== null).catch(() => { /* reported below */ });
  const idle = p.exitCode === null && log().includes(PRE_BETA_TEXT) && !log().includes('läuft: ');
  ok(idle, `${what}: Hinweis, kein Port, der Dienst bleibt stehen (${p.exitCode} ${log().trim().split('\n').pop()})`);
  const ended = new Promise((resolve) => p.once('exit', resolve));
  p.kill();
  await ended;
  const helper = run(data, {}, '--create-key');
  ok(helper.code === 1 && helper.text.includes(PRE_BETA_TEXT), `${what}: auch --create-key lehnt ab`);
  ok(bytes(data) === before, `${what}: Daten Byte für Byte gleich`);
}

await refused('Schema 5, deutsche Tabellen', await oldData(gatewayOf(SCHEMA5)));
await refused('Schema 6, deutsche Wörter', await oldData(gatewayOf(GERMAN_WORDS)));
for (const name of ['pforte.db', 'sync-schluessel.json', 'trennung.json']) {
  const data = tempDir('lh-gw-prebeta-');
  fs.writeFileSync(path.join(data, name), 'alt');
  await refused(`nur ${name}`, data);
}

/** The way back as the installers call it: without the permission model, the previous program folder is read. @param {string} dir @param {string} previous */
function namesBack(dir, previous) {
  const args = ['--disable-warning=ExperimentalWarning', path.join(GATEWAY, 'server.js'), '--names-back-for', previous];
  const r = spawnSync(process.execPath, args, { timeout: 300000, env: environment(dir), encoding: 'utf8' });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}

// the way back to v2026.12.29: data written by this version, --names-back-for, then the real previous gateway
const v29 = gatewayOf(V29);
const data = tempDir('lh-gw-prebeta-');
run(data, {}, '--create-key');
const key = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
const now = await start(data);
const guest = guestRequest(now.G);
/** @param {string} kind @param {object} fields @returns {Promise<any>} */
const command = async (kind, fields) => JSON.parse((await sync(now.I, key, '/sync/command', {
  httpMethod: 'POST', payload: JSON.stringify({ command_id: `b${crypto.randomBytes(8).toString('hex')}`, kind, ...fields }) })).text);
const cookie = await accountPerCommand(guest, command, 'Rueck Gast', 4713);
await now.stop();
const checkpoint = new DatabaseSync(path.join(data, 'gateway.db')); // the stopped process leaves its write-ahead log
checkpoint.exec('PRAGMA wal_checkpoint(TRUNCATE)');
checkpoint.close();
const before = bytes(data);
const back = namesBack(data, v29);
ok(back.code === 0 && /kennt Schema 6/.test(back.text) && bytes(data) === before, `Rückweg auf v2026.12.29 ändert nichts (${back.text.trim()})`);
const older = namesBack(data, gatewayOf(SCHEMA5));
ok(older.code === 1 && older.text.includes('v2026.12.29') && bytes(data) === before, `Rückweg auf eine Vor-Beta-Pforte: abgelehnt, nichts geändert (${older.text.trim()})`);
const previous = await start(data, {}, v29);
ok(previous.running, `v2026.12.29 startet auf den Daten (${previous.log().trim().split('\n').pop()})`);
const state = await guestRequest(previous.G)('GET', '/api/auth/state', undefined, cookie);
ok(state.status === 200 && state.data.signed_in === true, 'der Gast ist in v2026.12.29 weiter angemeldet');
await previous.stop();
