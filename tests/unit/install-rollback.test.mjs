// german-all: allow legacy names (a previous version from before the beta, the old service name of the gateway)
// Way back in install.sh (--rollback and the automatic one): a previous version since v2026.12.26 finds the database, the folders and the settings as they are.
// The gateway database still goes back to the schema of an older gateway, the gateway service file follows the restored version, and a version from
// before the beta is refused.
// The test needs bash and node; run: node --test tests/unit/install-rollback.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { APP_SRC, dataNow, versionFolders } from './rollback-fixture.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const SCRIPT = fs.readFileSync(path.join(APP_SRC, 'install.sh'), 'utf8').replace(/\r\n/g, '\n');
const REGION = SCRIPT.slice(SCRIPT.indexOf('# ---- Start check and rollback'), SCRIPT.indexOf('# ---- End start check'));
/** Variables that roll_back gets from the rest of install.sh */
const ROLLBACK_VARS = 'SWAP_ITEMS="server.js lib VERSION"; FAILED_DIR="$APP_DIR.failed"; OLD_DIR="$APP_DIR.old"; UNIT_OLD="$APP_DIR.service.old"';

/** @param {string} p Path @returns {string} with forward slashes (for bash) */
function slash(p) { return p.replace(/\\/g, '/'); }

/**
 * State after the update: new version (real lib), data folder, previous version.
 * @param {{ since26?: boolean }} [opt] false: a previous version from before the beta
 * @returns {{ tmp: string, app: string, data: string, env: string, gatewayEnvFile: string, live: string }}
 */
function setup({ since26 = true } = {}) {
  const tmp = tempDir('lh-iw-');
  const [app, data] = [path.join(tmp, 'app'), path.join(tmp, 'data')];
  fs.mkdirSync(data); fs.mkdirSync(app);
  versionFolders(app, `${app}.previous`, since26);
  const live = dataNow(data);
  const [env, gatewayEnvFile] = [path.join(tmp, 'env'), path.join(tmp, 'pforte.env')];
  fs.writeFileSync(env, `PORT=3000\nPRINTFILES_DIR=${slash(data)}/printfiles\nGATEWAY_ENABLED=1\n`);
  fs.writeFileSync(gatewayEnvFile, 'GATEWAY_ENABLED=1\nGATEWAY_PORT=3100\n');
  return { tmp, app, data, env, gatewayEnvFile, live };
}

/**
 * Run a function of the start check in bash (stubs for systemctl and the health check).
 * @param {ReturnType<typeof setup>} s State
 * @param {string} call Call, e.g. "restore_previous 3000"
 * @param {Record<string, string>} [extra] additional environment
 * @returns {{ status: number|null, out: string }}
 */
function bash(s, call, extra = {}) {
  const head = ['set -euo pipefail', `APP_DIR='${slash(s.app)}'; DATA_DIR='${slash(s.data)}'; NAME=layerholm; ENV_FILE='${slash(s.env)}'`,
    `GATEWAY_ENV_FILE='${slash(s.gatewayEnvFile)}'; ROOT_DIR='${slash(s.tmp)}'; SMB_CONF='${slash(s.tmp)}/smb.conf'`, 'systemctl() { echo "$*" >> "$ROOT_DIR/systemctl.log"; }',
  ].join('\n');
  const f = path.join(s.tmp, 'lauf.sh');
  fs.writeFileSync(f, `${head}\n${REGION}\nhealthy() { return 0; }\n${call}\n`);
  const env = { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH, PROBE_SECONDS: '2', STABLE_SECONDS: '0', ...extra };
  const r = spawnSync('bash', [slash(f)], { timeout: 300000, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
  return { status: r.status, out: r.stdout + r.stderr };
}

test('--rollback zurück auf diese Version: Programm getauscht, Datenbank, Ordner und Einstellungen unverändert', { skip: !BASH && 'kein bash' }, () => {
  const s = setup();
  const before = fs.readFileSync(s.live);
  const r = bash(s, 'restore_previous 3000');
  assert.equal(r.status, 0, r.out);
  assert.ok(before.equals(fs.readFileSync(s.live)), 'Datenbank unberührt');
  assert.ok(fs.existsSync(path.join(s.data, 'printfiles', 'x.txt')), r.out);
  assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'alt');
  assert.match(r.out, /Jetzt läuft: alt\./, 'says which version runs, also on the way forward again');
  assert.doesNotMatch(r.out, /vorige Fassung läuft/);
  assert.match(fs.readFileSync(s.env, 'utf8'), /^GATEWAY_ENABLED=1$/m);
  assert.match(fs.readFileSync(s.gatewayEnvFile, 'utf8'), /^GATEWAY_PORT=3100$/m);
});

test('Rückrollen nach fehlgeschlagenem Update: Einstellungen, Ordner und Datenbank bleiben', { skip: !BASH && 'kein bash' }, () => {
  const s = setup();
  const before = fs.readFileSync(s.live);
  fs.cpSync(`${s.app}.previous`, `${s.app}.old`, { recursive: true });
  const r = bash(s, `${ROLLBACK_VARS}; roll_back`);
  assert.equal(r.status, 0, r.out);
  assert.match(fs.readFileSync(s.env, 'utf8'), /^GATEWAY_ENABLED=1$/m);
  assert.match(fs.readFileSync(s.gatewayEnvFile, 'utf8'), /^GATEWAY_PORT=3100$/m);
});

const AFTER_FAILED_UPDATE = `cp -r "$APP_DIR.previous" "$APP_DIR.old"; ${ROLLBACK_VARS}; roll_back`;
for (const [what, call] of [['--rollback', 'restore_previous 3000'], ['the rollback after a failed update', AFTER_FAILED_UPDATE]]) {
  test(`${what} refuses a version from before the beta: nothing is swapped, data and settings stay`, { skip: !BASH && 'kein bash' }, () => {
    const s = setup({ since26: false });
    const before = [fs.readFileSync(s.live), fs.readFileSync(s.env, 'utf8')];
    const r = bash(s, call);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /älter als der 26\.12\.2026.*v2026\.12\.29/);
    assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'neu');
    assert.ok(before[0].equals(fs.readFileSync(s.live)));
    assert.equal(fs.readFileSync(s.env, 'utf8'), before[1]);
  });
}

// ---- n12d3-1: roll_back puts the gateway service file of the restored version back and starts the gateway ----
/**
 * Shell functions of install.sh outside the region under test (they sit in the gateway part of the script).
 * @param {string[]} names function names
 * @returns {string} their source
 */
function functionsOf(names) {
  // source guard: helper that cuts shell functions out of install.sh for the runs below; it must notice when one is gone
  return names.map((n) => { const m = SCRIPT.match(new RegExp(`^${n}\\(\\) \\{[\\s\\S]*?\\n\\}\\n`, 'm')); assert.ok(m, n); return m[0]; }).join('\n');
}
const GATEWAY_FUNCS = functionsOf(['legacy_old_name', 'gateway_value', 'gateway_on', 'gateway_service_file', 'update_shared_back']);

/** Installed gateway on top of setup(): service file of the running package, previous package with its own, copy in .old. */
function setupGateway() {
  const s = setup();
  /** @param {string} port @returns {string} service file text */
  function unit(port) { return `[Service]\nEnvironment=GATEWAY_DATA_DIR=${slash(s.tmp)}/pforte-daten\nEnvironment=GATEWAY_PORT=${port}\n`; }
  for (const [dir, port] of [[s.app, '3200'], [`${s.app}.previous`, '3100']]) {
    fs.mkdirSync(path.join(dir, 'gateway'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'gateway', 'layerholm-gateway.service'), unit(port));
  }
  fs.cpSync(`${s.app}.previous`, `${s.app}.old`, { recursive: true });
  const unitFile = path.join(s.tmp, 'layerholm-gateway.service');
  fs.writeFileSync(unitFile, unit('3200'));
  const gatewayEnv = path.join(s.tmp, 'gateway.env');
  fs.renameSync(s.gatewayEnvFile, gatewayEnv);
  return { ...s, unitFile, gatewayEnv };
}
/** @param {Awaited<ReturnType<typeof setupGateway>>} s state @param {string} call call @returns {{ status: number|null, out: string }} */
function gatewayBash(s, call) {
  const vars = [ROLLBACK_VARS, 'SWAP_ITEMS="server.js lib VERSION pforte gateway"',
    'GATEWAY_NAME=layerholm-pforte; GW_NAME_NEW=layerholm-gateway',
    'GW_SERVICE_OLD=layerholm-pforte; GATEWAY_SERVICE=layerholm-gateway', `GATEWAY_DIR='${slash(s.tmp)}/pforte-daten'`,
    `GATEWAY_UNIT='${slash(s.unitFile)}'`, `GATEWAY_ENV_FILE='${slash(s.gatewayEnv)}'`, `LEGACY_TSV='${slash(APP_SRC)}/shared/legacy-env.tsv'`].join('; ');
  return bash(s, `${vars}\n${GATEWAY_FUNCS}\n${call}`);
}

test('n12d3-1: Rückrollen legt die Dienstdatei der vorigen Pforte zurück und startet die eingeschaltete Pforte', { skip: !BASH && 'kein bash' }, async () => {
  const s = setupGateway();
  const r = gatewayBash(s, 'roll_back');
  assert.equal(r.status, 0, r.out);
  assert.match(fs.readFileSync(s.unitFile, 'utf8'), /GATEWAY_PORT=3100/, 'Dienstdatei der vorigen Pforte');
  const log = fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8');
  assert.match(log, /^daemon-reload$/m);
  assert.match(log, /^restart layerholm-gateway$/m, 'Pforte gestartet, nicht nur try-restart');
});

test('n12d3-1 (Gegenprobe): war die Pforte vor dem Update aus, wird sie beim Rückrollen nicht gestartet', { skip: !BASH && 'kein bash' }, async () => {
  const s = setupGateway();
  fs.writeFileSync(s.gatewayEnv, 'GATEWAY_ENABLED=0\nGATEWAY_PORT=3100\n');
  const r = gatewayBash(s, 'roll_back');
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8'), /^restart layerholm-gateway$/m);
  assert.match(fs.readFileSync(s.unitFile, 'utf8'), /GATEWAY_PORT=3100/, 'Dienstdatei trotzdem passend zur Fassung');
});

test('n12d3-1: Rückrollen nach nicht gesunder Pforte (update_shared_back) endet mit gestarteter voriger Pforte', { skip: !BASH && 'kein bash' }, async () => {
  const s = setupGateway();
  const r = gatewayBash(s, 'FAILED_DIR="$APP_DIR.failed"; gateway_healthy() { return 0; }; healthy_target_read() { :; }; HEALTH_PORT=3000; update_shared_back');
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Der vorige Gast-Zugang läuft wieder/, r.out);
  assert.match(fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8'), /^restart layerholm-gateway$/m);
});

// ---- rbfix: a database with a newer schema goes back to the schema of the previous gateway before that one starts ----
/** Gateway data folder with a real database at schema 7 (a later step) and one wish, new gateway program in app/gateway, previous one in '.previous/gateway'. */
async function setupGatewayDb(previousSchema) {
  const s = setup();
  const { openDb } = await import('../../layerholm/gateway/lib/db.js');
  const dir = path.join(s.tmp, 'pforte-daten');
  fs.mkdirSync(dir, { recursive: true });
  const db = openDb(path.join(dir, 'gateway.db'));
  db.exec("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, created_at) VALUES ('k1', 7, 'Anna', 'anna', 'h', 'blocked', 100)");
  db.exec("INSERT INTO wishes (ref, account_id, title, state, created_at, updated_at) VALUES ('w1', 'k1', 'Vase', 'ready_for_pickup', 1, 2)");
  db.exec('PRAGMA user_version = 7; PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  fs.cpSync(path.join(APP_SRC, 'gateway'), path.join(s.app, 'gateway'), { recursive: true });
  const previous = path.join(`${s.app}.previous`, 'gateway');
  fs.mkdirSync(path.join(previous, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(previous, 'server.js'), '// alt\n');
  fs.writeFileSync(path.join(previous, 'lib', 'db-schema.js'), `export const SCHEMA_VERSION = ${previousSchema};\nexport const VALUES_VERSION = 3;\n`);
  return { ...s, dir };
}
/** @param {Awaited<ReturnType<typeof setupGatewayDb>>} s state @param {string} call call @returns {{ status: number|null, out: string }} */
function backGatewayBash(s, call) {
  const stubs = `GATEWAY_DIR='${slash(s.dir)}'; GATEWAY_NAME=layerholm-pforte; as_gateway() { env GATEWAY_DATA_DIR="$GATEWAY_DIR" "$@"; }\n`
    + 'gw_stop() { echo gw_stop >> "$ROOT_DIR/systemctl.log"; }';
  return bash(s, `${stubs}\n${call}`);
}
/** @param {string} dir gateway data folder @returns {number} schema number of the database */
function gatewaySchema(dir) {
  const db = new DatabaseSync(path.join(dir, 'gateway.db'), { readOnly: true });
  try { return Number(db.prepare('PRAGMA user_version').get().user_version); } finally { db.close(); }
}

test('rbfix: gateway_names_back brings the Pforte database to the schema of the previous Pforte with the NEW program', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupGatewayDb(6);
  const r = backGatewayBash(s, 'gateway_names_back "$APP_DIR.previous"');
  assert.equal(r.status, 0, r.out);
  assert.equal(gatewaySchema(s.dir), 6);
  assert.match(fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8'), /gw_stop/, 'the Pforte was stopped first');
});

test('rbfix: gateway_names_back leaves the file alone when the previous Pforte reads its schema, or has no Pforte', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupGatewayDb(7);
  assert.equal(backGatewayBash(s, 'gateway_names_back "$APP_DIR.previous"').status, 0);
  assert.equal(gatewaySchema(s.dir), 7);
  fs.rmSync(path.join(`${s.app}.previous`, 'gateway'), { recursive: true });
  assert.equal(backGatewayBash(s, 'gateway_names_back "$APP_DIR.previous"').status, 0, 'no previous Pforte: nothing to do');
  assert.equal(gatewaySchema(s.dir), 7);
});
