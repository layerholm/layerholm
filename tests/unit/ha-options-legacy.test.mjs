// german-all: allow legacy names (old Home Assistant add-on option names gast_pforte and druckordner_privat)
// Home Assistant add-on: the options gast_pforte and druckordner_privat are gone from the schema (config.yaml). The Supervisor keeps the stored value
// but no longer hands it to the add-on (checked on the Home Assistant test VM, 22.12.2026: update works, log warning only, options.json without the old key).
// lib/ha/options-migration.js reads the stored values through the add-on API and carries them over to guest_gateway and printfiles_private.
// Here a fake Supervisor (local HTTP server) stands in. NOT TESTED on a real Supervisor in this file: that happened on VM 210, see the report.
// Counter-check: without lib/ha/options-migration.js (or without the call in docker-entrypoint.sh) every test here is red.
// Run: node --test tests/unit/ha-options-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { migrateOptions, optionRenames } from '../../layerholm/lib/ha/options-migration.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TABLE_FILE = path.join(ROOT, 'layerholm', 'legacy', 'aliases-p1.tsv');
const TABLE = fs.readFileSync(TABLE_FILE, 'utf8');
const MODULE = path.join(ROOT, 'layerholm', 'lib', 'ha', 'options-migration.js');
const TOKEN = 'test-token';
const SCHEMA_CONFIG = { https: false, guest_gateway: false, printfiles_private: false, certfile: 'fullchain.pem', keyfile: 'privkey.pem' };

/**
 * Answer with a JSON body.
 * @param {import('node:http').ServerResponse} res response
 * @param {number} code HTTP status
 * @param {unknown} body answer
 * @returns {void}
 */
function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/**
 * The two GET routes of the fake add-on API.
 * @param {Record<string, unknown>} stored options as stored (with old names)
 * @returns {Record<string, { name: string, data: unknown }>} routes by "METHOD path"
 */
function readRoutes(stored) {
  return {
    'GET /addons/self/info': { name: 'info', data: { options: stored } },
    'GET /addons/self/options/config': { name: 'config', data: SCHEMA_CONFIG },
  };
}

/**
 * Fake add-on API of the Supervisor.
 * @param {Record<string, unknown>} stored options as stored (with old names)
 * @param {{ failPost?: boolean }} [opt] failPost: answer the POST with an error
 * @returns {Promise<{ url: string, posts: any[], gets: string[], close: () => Promise<void> }>} the server
 */
async function supervisor(stored, { failPost = false } = {}) {
  /** @type {any[]} */ const posts = [];
  /** @type {string[]} */ const gets = [];
  const routes = readRoutes(stored);
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { result: 'error', message: 'Unauthorized' });
    const route = routes[`${req.method} ${req.url}`];
    if (route) {
      gets.push(route.name);
      return send(res, 200, { result: 'ok', data: route.data });
    }
    if (req.method !== 'POST' || req.url !== '/addons/self/options') return send(res, 404, { result: 'error', message: 'unknown route' });
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      posts.push(JSON.parse(body));
      send(res, failPost ? 400 : 200, failPost ? { result: 'error', message: 'invalid' } : { result: 'ok', data: {} });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  return { url, posts, gets, close: () => closeServer(server) };
}

/**
 * Close the fake Supervisor, also open connections.
 * @param {import('node:http').Server} server server
 * @returns {Promise<void>} resolves when closed
 */
function closeServer(server) {
  return new Promise((resolve) => { server.close(() => resolve(undefined)); server.closeAllConnections(); });
}

test('the table names the two renamed add-on options', () => {
  assert.deepEqual(optionRenames(TABLE), [{ old: 'gast_pforte', current: 'guest_gateway' }, { old: 'druckordner_privat', current: 'printfiles_private' }]);
});

test('old value "on" is carried over, the clean options are stored without the old names', async () => {
  const s = await supervisor({ ...SCHEMA_CONFIG, gast_pforte: true, druckordner_privat: true });
  try {
    const messages = /** @type {string[]} */ ([]);
    const on = await migrateOptions({ tableText: TABLE, url: s.url, token: TOKEN, log: (m) => messages.push(m) });
    assert.deepEqual(on.sort(), ['guest_gateway', 'printfiles_private']);
    assert.deepEqual(s.posts, [{ options: { ...SCHEMA_CONFIG, guest_gateway: true, printfiles_private: true } }]);
    assert.equal(messages.length, 2);
  } finally { await s.close(); }
});

test('old value "off" changes nothing for the app, but the old name is removed from the stored options', async () => {
  const s = await supervisor({ ...SCHEMA_CONFIG, gast_pforte: false, druckordner_privat: false });
  try {
    const on = await migrateOptions({ tableText: TABLE, url: s.url, token: TOKEN });
    assert.deepEqual(on, []);
    assert.deepEqual(s.posts, [{ options: SCHEMA_CONFIG }]);
  } finally { await s.close(); }
});

test('one old option only: the other new option keeps its value', async () => {
  const s = await supervisor({ ...SCHEMA_CONFIG, printfiles_private: true, gast_pforte: true });
  try {
    const on = await migrateOptions({ tableText: TABLE, url: s.url, token: TOKEN });
    assert.deepEqual(on, ['guest_gateway']);
    // the validated options come from /options/config; the old value turns guest_gateway on, the rest stays as the Supervisor reports it
    assert.deepEqual(s.posts, [{ options: { ...SCHEMA_CONFIG, guest_gateway: true } }]);
  } finally { await s.close(); }
});

test('nothing old stored: no write at all (every start would otherwise write)', async () => {
  const s = await supervisor({ ...SCHEMA_CONFIG, guest_gateway: true });
  try {
    assert.deepEqual(await migrateOptions({ tableText: TABLE, url: s.url, token: TOKEN }), []);
    assert.deepEqual(s.posts, []);
    assert.deepEqual(s.gets, ['info']);
  } finally { await s.close(); }
});

test('the Supervisor refuses the write: the value still counts in this start, no error', async () => {
  const s = await supervisor({ ...SCHEMA_CONFIG, druckordner_privat: true }, { failPost: true });
  try {
    const messages = /** @type {string[]} */ ([]);
    const on = await migrateOptions({ tableText: TABLE, url: s.url, token: TOKEN, log: (m) => messages.push(m) });
    assert.deepEqual(on, ['printfiles_private']);
    assert.ok(messages.some((m) => /nicht speichern/.test(m)), messages.join('|'));
  } finally { await s.close(); }
});

test('no token or no table rows: nothing is asked', async () => {
  const s = await supervisor({ druckordner_privat: true });
  try {
    assert.deepEqual(await migrateOptions({ tableText: TABLE, url: s.url, token: '' }), []);
    assert.deepEqual(await migrateOptions({ tableText: '# empty\n', url: s.url, token: TOKEN }), []);
    assert.deepEqual(s.gets, []);
  } finally { await s.close(); }
});

/**
 * Command line of the module against the fake Supervisor.
 * @param {string} url address of the fake Supervisor
 * @param {NodeJS.ProcessEnv} [extra] more environment
 * @returns {Promise<{ status: number|null, out: string, err: string }>} result
 */
async function cli(url, extra = {}) {
  return await new Promise((resolve) => {
    const child = spawn(process.execPath, [MODULE, TABLE_FILE], { env: { ...process.env, SUPERVISOR_TOKEN: TOKEN, SUPERVISOR_URL: url, ...extra } });
    let out = '', err = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('close', (status) => resolve({ status, out: out.trim(), err }));
  });
}

test('command line: prints the names that are on; an unreachable Supervisor is no error', async () => {
  const s = await supervisor({ ...SCHEMA_CONFIG, gast_pforte: true });
  try {
    const r = await cli(s.url);
    assert.equal(r.status, 0, r.err);
    assert.equal(r.out, 'guest_gateway');
  } finally { await s.close(); }
  const gone = await cli('http://127.0.0.1:9');
  assert.equal(gone.status, 0, gone.err);
  assert.equal(gone.out, '');
  assert.match(gone.err, /prüft die alten Optionen nicht/);
});

// ---- docker-entrypoint.sh: the carried-over value reaches the switches of this start ----
const SCRIPT = fs.readFileSync(path.join(ROOT, 'layerholm', 'docker-entrypoint.sh'), 'utf8').replace(/\r\n/g, '\n');
const FEATURES = SCRIPT.slice(SCRIPT.indexOf('# ---- Old names of folders'), SCRIPT.indexOf('# ---- End old names'))
  + SCRIPT.slice(SCRIPT.indexOf('# ---- Guest gateway (M5)'), SCRIPT.indexOf('# ---- End guest gateway ----'));
/**
 * Path with forward slashes (for bash).
 * @param {string} p path
 * @returns {string} path
 */
function slash(p) { return p.replace(/\\/g, '/'); }

/**
 * Environment for the switch section: options.json without the old keys, the add-on token and the address of the fake Supervisor.
 * @param {string} tmp work folder
 * @param {string} url address of the fake Supervisor ('' = not in a Home Assistant add-on)
 * @returns {NodeJS.ProcessEnv} environment
 */
function entrypointEnv(tmp, url) {
  return {
    ...process.env,
    DATA_DIR: slash(path.join(tmp, 'data')),
    OPTIONS_JSON: slash(path.join(tmp, 'options.json')),
    GATEWAY_PROG: slash(path.join(ROOT, 'layerholm', 'gateway')),
    HA_OPTIONS_MIGRATION: slash(MODULE),
    LEGACY_ALIAS_FILE: slash(TABLE_FILE),
    GATEWAY_ENABLED: '',
    PRINTFILES_PRIVATE: '',
    SUPERVISOR_TOKEN: url ? TOKEN : '',
    SUPERVISOR_URL: url,
    NODE_OPTIONS: '',
  };
}

/**
 * Run a bash script asynchronously (the fake Supervisor in this process must be able to answer meanwhile).
 * @param {string} file script
 * @param {NodeJS.ProcessEnv} env environment
 * @returns {Promise<string>} stdout and stderr
 */
function bashOutput(file, env) {
  return new Promise((resolve) => {
    const child = spawn('bash', [file], { env });
    let text = '';
    child.stdout.on('data', (c) => { text += c; });
    child.stderr.on('data', (c) => { text += c; });
    child.on('close', () => resolve(text));
  });
}

/**
 * Run the switch section of the entrypoint as it runs in the add-on.
 * @param {string} url address of the fake Supervisor ('' = not in a Home Assistant add-on)
 * @returns {Promise<{ gateway: string, printfiles: string, out: string }>} switches after the section
 */
async function entrypointSwitches(url) {
  const tmp = tempDir('lh-ha-opt-');
  try {
    fs.writeFileSync(path.join(tmp, 'options.json'), JSON.stringify(SCHEMA_CONFIG));
    fs.mkdirSync(path.join(tmp, 'data'));
    const file = path.join(tmp, 'run.sh');
    fs.writeFileSync(file, `set -e\n${FEATURES}\necho "G=$GATEWAY_ENABLED P=\${PRINTFILES_PRIVATE:-}"\n`);
    const out = await bashOutput(file, entrypointEnv(tmp, url));
    const m = /G=(\d) P=(.*)/.exec(out) || [];
    return { gateway: m[1], printfiles: (m[2] || '').trim(), out };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

test('entrypoint: stored old values turn the gateway and the private print folder on in this start', { skip: !BASH && 'no bash' }, async () => {
  const s = await supervisor({ ...SCHEMA_CONFIG, gast_pforte: true, druckordner_privat: true });
  try {
    const withOld = await entrypointSwitches(s.url);
    assert.deepEqual({ g: withOld.gateway, p: withOld.printfiles }, { g: '1', p: '1' }, withOld.out);
    assert.equal(s.posts.length, 1, 'the clean options were stored once');
  } finally { await s.close(); }
  // not in an add-on (no token): both stay off, no network access is tried
  const plain = await entrypointSwitches('');
  assert.deepEqual({ g: plain.gateway, p: plain.printfiles }, { g: '0', p: '' }, plain.out);
});
