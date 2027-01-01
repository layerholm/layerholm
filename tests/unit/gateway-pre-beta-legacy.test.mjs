// german-all: allow legacy names (stored German words and file names of a gateway from before the beta)
// Each sign of gateway data from before the beta is recognised on its own, today's data are not, and openDb writes nothing into such a file.
// The same against real old gateways: tests/gateway-pre-beta-real-old-legacy-test.mjs.
// Run: node --test tests/unit/gateway-pre-beta-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { PRE_BETA_TEXT, databaseBeforeBeta, preBetaRefuse } from '../../layerholm/gateway/legacy/pre-beta.js';
import { PRE_BETA_TEXT as APP_TEXT } from '../../layerholm/lib/core/legacy/pre-beta.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * A gateway database of this version with one account and wish, then changed.
 * @param {string} [change] SQL
 * @returns {string} file
 */
function databaseWith(change = '') {
  const file = path.join(tempDir('gw-prebeta-'), 'gateway.db');
  const db = openDb(file);
  db.exec("INSERT INTO accounts (id, name, name_lower, pass_hash, created_at) VALUES ('k1', 'Anna', 'anna', 'h', 1)");
  db.exec("INSERT INTO wishes (ref, account_id, title, created_at, updated_at) VALUES ('w1', 'k1', 'fragen', 1, 1)");
  db.exec("INSERT INTO settings (key, value) VALUES ('protection', 'password')");
  if (change) db.exec(change);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  return file;
}

const SIGNS = {
  'a schema number below 6': 'PRAGMA user_version = 5',
  'a hint counter under a German key': "INSERT INTO quota (kind, key, day, value) VALUES ('hint', 'bremse', 'd', 1)",
  'a catalog with German keys': `INSERT INTO settings (key, value) VALUES ('catalog', '{"version":3,"fragen":[]}')`,
  'an offer with German keys': `INSERT INTO settings (key, value) VALUES ('offer', '{"materialien":["PLA"]}')`,
  'a suggestion with German keys': `UPDATE wishes SET proposal = '{"vorschlag":"PETG"}'`,
  'an event with German keys': `INSERT INTO events (kind, payload, created_at) VALUES ('account_created', '{"konto_id":"k1"}', 1)`,
  'a German level of protection': "UPDATE settings SET value = 'keine' WHERE key = 'protection'",
};

for (const [sign, change] of Object.entries(SIGNS)) {
  test(`refused: ${sign}; the file stays byte for byte`, () => {
    const file = databaseWith(change);
    const before = fs.readFileSync(file);
    assert.equal(databaseBeforeBeta(file), true);
    assert.throws(() => openDb(file), (e) => /** @type {Error} */ (e).message === PRE_BETA_TEXT);
    assert.ok(before.equals(fs.readFileSync(file)));
  });
}

test('counter-check: the data of today, a fresh file, no file and a broken file are not refused; the notice is the one of the app', () => {
  assert.equal(PRE_BETA_TEXT, APP_TEXT);
  const file = databaseWith(`INSERT INTO settings (key, value) VALUES ('catalog', '{"version":3,"questions":[]}')`);
  assert.equal(databaseBeforeBeta(file), false);
  assert.doesNotThrow(() => preBetaRefuse(path.dirname(file), file));
  const folder = tempDir('gw-prebeta-');
  const none = path.join(folder, 'gateway.db');
  assert.equal(databaseBeforeBeta(none), false);
  new DatabaseSync(none).close();
  assert.equal(databaseBeforeBeta(none), false, 'no tables yet');
  fs.writeFileSync(none, 'kein SQLite');
  assert.equal(databaseBeforeBeta(none), false, 'the normal start sets it aside');
  fs.writeFileSync(path.join(folder, 'pforte.db'), 'alt');
  assert.doesNotThrow(() => preBetaRefuse(folder, none), 'with a gateway.db the old file is a leftover');
});

/**
 * Start the gateway on a data folder from before the beta and watch it for a while.
 * @param {string[]} args switches of the start
 * @returns {Promise<{ folder: string, running: boolean, code: number|null, out: string }>}
 */
async function started(args) {
  const folder = tempDir('gw-prebeta-run-');
  fs.writeFileSync(path.join(folder, 'pforte.db'), 'alt');
  const server = fileURLToPath(new URL('../../layerholm/gateway/server.js', import.meta.url));
  const child = spawn(process.execPath, [server, ...args], { env: { ...process.env, GATEWAY_ENABLED: '1', GATEWAY_DATA_DIR: folder, GATEWAY_PORT: '0', GATEWAY_SYNC_PORT: '0' } });
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { out += d; });
  const ended = new Promise((resolve) => child.once('exit', resolve));
  const running = await Promise.race([ended.then(() => false), sleep(4000).then(() => true)]); // four seconds: ending by itself takes well under one
  child.kill();
  await ended;
  return { folder, running, code: child.exitCode, out };
}

test('the service keeps running on such data, so it is not restarted again and again; it says why and writes nothing', async () => {
  const r = await started([]);
  assert.equal(r.running, true, r.out);
  assert.match(r.out, /Der Gast-Zugang bleibt aus\. .*v2026\.12\.29/);
  assert.equal(r.out.match(/26\.12\.2026/g)?.length, 1, 'said once');
  assert.doesNotMatch(r.out, /Gast-Zugang läuft/);
  assert.deepEqual(fs.readdirSync(r.folder), ['pforte.db']);
});

test('counter-check: a helper command on such data still ends with an error', async () => {
  const r = await started(['--create-key']);
  assert.equal(r.running, false, r.out);
  assert.equal(r.code, 1, r.out);
});
