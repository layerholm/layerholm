// german-all: allow legacy names (rollback to a previous version that knows the old German names: folders, settings files, database values)
// Return path in install.sh (bt12-1, bt12-3, bt12-7, f12-2, a12b-2): --rollback goes to a previous version that does not know the new names.
// Without --yes it changes nothing and warns with a timestamp. With --yes the state from before the update is back afterwards (backup encryption on,
// gateway guests present), the folders are named druckdateien/kaufbelege again, the settings files carry PFORTE_*, the running state is set aside.
// Rolling back after a failed update (roll_back) does the same without a confirmation; without a password for an encrypted copy
// the previous version does not start. Counter-check: a previous version that knows the names gets no data state restored.
// The test needs bash and node; run: node --test tests/unit/install-rollback.test.mjs
import { OLD_FOLDER_SUFFIXES } from '../legacy/german-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { APP_SRC, PASSWORD, dataAfterUpdate, versionFolders, look, addEnglishRows, words } from './rollback-fixture.mjs';
import { NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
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
 * State after the update: new version (real lib), data folder after the switch, previous version without names or with them.
 * @param {{ encrypted?: boolean, previousKnows?: boolean }} opt
 * @returns {Promise<{ tmp: string, app: string, data: string, env: string, gatewayEnvFile: string, live: string }>}
 */
async function setup({ encrypted = false, previousKnows = /** @type {boolean|number} */ (false) } = {}) {
  const tmp = tempDir('lh-iw-');
  const [app, data] = [path.join(tmp, 'app'), path.join(tmp, 'data')];
  fs.mkdirSync(data); fs.mkdirSync(app);
  const previous = `${app}.previous`;
  versionFolders(app, previous, previousKnows);
  const live = await dataAfterUpdate(data, encrypted);
  const [env, gatewayEnvFile] = [path.join(tmp, 'env'), path.join(tmp, 'pforte.env')];
  fs.writeFileSync(env, `PORT=3000\nPRINTFILES_DIR=${slash(data)}/printfiles\nGATEWAY_ENABLED=1\n`);
  fs.writeFileSync(gatewayEnvFile, 'GATEWAY_ENABLED=1\nGATEWAY_PORT=3100\n');
  return { tmp, app, data, env, gatewayEnvFile, live };
}

/**
 * Run a function of the start check in bash (stubs for systemctl and the health check).
 * @param {Awaited<ReturnType<typeof setup>>} s State
 * @param {string} call Call, e.g. "restore_previous 3000 1"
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

test('--rollback ohne --yes: warnt mit Zeitpunkt, ändert nichts, Dienst bleibt unberührt', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup();
  const before = fs.readFileSync(s.live);
  const r = bash(s, 'restore_previous 3000 0');
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /ACHTUNG: .*gesichert am \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}\)/);
  assert.match(r.out, /geht dabei verloren/);
  assert.match(r.out, /--rollback --yes/);
  assert.ok(before.equals(fs.readFileSync(s.live)));
  assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'neu', 'Programm nicht getauscht');
  assert.ok(!fs.existsSync(path.join(s.tmp, 'systemctl.log')), 'Dienst nicht angehalten');
});

test('--rollback --yes: alter Datenstand, alte Ordner, alte Namen in den Einstellungsdateien, Pforten-Gäste da', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ encrypted: true });
  fs.writeFileSync(path.join(s.tmp, 'smb.conf'), `[druckdateien]\n   path = ${slash(s.data)}/printfiles\n`);
  const r = bash(s, 'restore_previous 3000 1', { LAYERHOLM_BACKUP_PASSWORD: PASSWORD });
  assert.equal(r.status, 0, r.out);
  const db = look(s.live);
  assert.deepEqual(db, { version: 0, guests: true, encryptionKey: true }, 'Stand vor dem Update, Verschlüsselung an, Pforten-Gäste in pforte_gaeste');
  assert.ok(fs.existsSync(path.join(s.data, 'druckdateien', 'x.txt')) && !fs.existsSync(path.join(s.data, 'printfiles')));
  assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'alt');
  assert.equal(fs.readFileSync(path.join(s.app + OLD_FOLDER_SUFFIXES['.previous'], 'VERSION'), 'utf8'), 'neu');
  assert.match(fs.readFileSync(s.gatewayEnvFile, 'utf8'), /^PFORTE_AKTIV=1$/m, 'pforte.env: alter Name (bt12-7)');
  assert.doesNotMatch(fs.readFileSync(s.gatewayEnvFile, 'utf8'), /GATEWAY_ENABLED/);
  const env = fs.readFileSync(s.env, 'utf8');
  assert.match(env, /^PFORTE_AKTIV=1$/m);
  assert.match(env, new RegExp(`^PRINTFILES_DIR=${slash(s.data)}/druckdateien$`, 'm'));
  assert.match(fs.readFileSync(path.join(s.tmp, 'smb.conf'), 'utf8'), /path = .*\/druckdateien/);
  assert.ok(fs.existsSync(`${s.env}.before-rollback`), 'Kopie der Einstellungsdatei');
  assert.ok(fs.readdirSync(path.join(s.data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'laufender Stand liegt beiseite');
  assert.match(r.out, /vorher-rueckweg-….db/);
});

test('--rollback --yes mit verschlüsselter Kopie, aber ohne Passwort: nichts geändert, neue Fassung läuft wieder', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ encrypted: true });
  const before = fs.readFileSync(s.live);
  const r = bash(s, 'restore_previous 3000 1');
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /nichts geändert/);
  assert.ok(before.equals(fs.readFileSync(s.live)));
  assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'neu');
  assert.match(fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8'), /stop layerholm\nstart layerholm/);
});

test('Gegenprobe: vorige Fassung kennt die Namen: kein Zurückspielen, kein --yes nötig', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ previousKnows: true });
  const r = bash(s, 'restore_previous 3000 0');
  assert.equal(r.status, 0, r.out);
  assert.equal(look(s.live).version, NAMES_VERSION, 'Datenbank unberührt');
  assert.ok(fs.existsSync(path.join(s.data, 'printfiles')));
  assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'alt');
  assert.match(fs.readFileSync(s.env, 'utf8'), /^GATEWAY_ENABLED=1$/m, 'neue Variablennamen bleiben, die vorige Fassung kennt sie');
  assert.match(fs.readFileSync(s.gatewayEnvFile, 'utf8'), /^GATEWAY_PORT=3100$/m);
});

test('Rückrollen nach fehlgeschlagenem Update: spielt ohne Rückfrage zurück; verschlüsselt ohne Passwort bleibt die neue Fassung', { skip: !BASH && 'kein bash' }, async () => {
  const plain = await setup();
  fs.cpSync(`${plain.app}.previous`, `${plain.app}.old`, { recursive: true });
  const r = bash(plain, `${ROLLBACK_VARS}; roll_back`);
  assert.equal(r.status, 0, r.out);
  assert.equal(look(plain.live).version, 0);
  const enc = await setup({ encrypted: true });
  fs.cpSync(`${enc.app}.previous`, `${enc.app}.old`, { recursive: true });
  const e = bash(enc, `${ROLLBACK_VARS}; UPDATE_RUNNING=1; roll_back`);
  assert.equal(e.status, 1, e.out);
  assert.match(e.out, /vorige Fassung wird NICHT gestartet/);
  assert.equal(look(enc.live).version, NAMES_VERSION, 'Datenbank unberührt');
  assert.equal(fs.readFileSync(path.join(enc.app, 'VERSION'), 'utf8'), 'neu', 'Programm nicht getauscht');
});

test('bt12d3-3: Rückrollen stellt Einstellungsdateien und Pfade auf die alten Namen zurück (wie --rollback)', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup();
  fs.cpSync(`${s.app}.previous`, `${s.app}.old`, { recursive: true });
  fs.writeFileSync(path.join(s.tmp, 'smb.conf'), `[druckdateien]\n   path = ${slash(s.data)}/printfiles\n`);
  const r = bash(s, `${ROLLBACK_VARS}; roll_back`);
  assert.equal(r.status, 0, r.out);
  assert.match(fs.readFileSync(s.env, 'utf8'), /^PFORTE_AKTIV=1$/m, 'Einstellungsdatei: alter Name');
  assert.doesNotMatch(fs.readFileSync(s.env, 'utf8'), /GATEWAY_ENABLED/);
  assert.match(fs.readFileSync(s.gatewayEnvFile, 'utf8'), /^PFORTE_AKTIV=1$/m, 'pforte.env: alter Name');
  assert.match(fs.readFileSync(s.env, 'utf8'), new RegExp(`^PRINTFILES_DIR=${slash(s.data)}/druckdateien$`, 'm'));
  assert.match(fs.readFileSync(path.join(s.tmp, 'smb.conf'), 'utf8'), /path = .*\/druckdateien/, 'Samba-Pfad');
});

test('bt12d3-3 (Gegenprobe): kennt die vorige Fassung die neuen Namen, bleiben die Einstellungen beim Rückrollen unberührt', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ previousKnows: true });
  fs.cpSync(`${s.app}.previous`, `${s.app}.old`, { recursive: true });
  const r = bash(s, `${ROLLBACK_VARS}; roll_back`);
  assert.equal(r.status, 0, r.out);
  assert.match(fs.readFileSync(s.env, 'utf8'), /^GATEWAY_ENABLED=1$/m);
  assert.match(fs.readFileSync(s.gatewayEnvFile, 'utf8'), /^GATEWAY_PORT=3100$/m);
});

test('bt12d3-4: ohne Passwort nennt die Meldung den Befehl für den Rückweg mit Passwort', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ encrypted: true });
  fs.cpSync(`${s.app}.previous`, `${s.app}.old`, { recursive: true });
  const r = bash(s, `${ROLLBACK_VARS}; UPDATE_RUNNING=1; roll_back`);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /LAYERHOLM_BACKUP_PASSWORD=\S+ bash layerholm\/install\.sh --rollback --yes/);
});

/** Database with old names (update aborted before the switch), folder already renamed (printfiles with file) */
async function setupFoldersOnly() {
  const s = await setup();
  fs.copyFileSync(path.join(APP_SRC, '..', 'tests', 'fixtures', 'old-state', 'names-old.db'), s.live);
  assert.equal(look(s.live).version, 0);
  return s;
}

test('f12d3-1: Rückrollen mit alter Datenbank, aber schon umbenannten Ordnern: Ordner heißen wieder druckdateien', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupFoldersOnly();
  fs.cpSync(`${s.app}.previous`, `${s.app}.old`, { recursive: true });
  const r = bash(s, `${ROLLBACK_VARS}; roll_back`);
  assert.equal(r.status, 0, r.out);
  assert.ok(fs.existsSync(path.join(s.data, 'druckdateien', 'x.txt')) && !fs.existsSync(path.join(s.data, 'printfiles')), r.out);
  assert.equal(look(s.live).version, 0, 'Datenbank unberührt');
});

test('f12d3-1: --rollback --yes mit alter Datenbank und umbenannten Ordnern stellt die Ordner zurück', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupFoldersOnly();
  const r = bash(s, 'restore_previous 3000 1');
  assert.equal(r.status, 0, r.out);
  assert.ok(fs.existsSync(path.join(s.data, 'druckdateien', 'x.txt')) && !fs.existsSync(path.join(s.data, 'printfiles')), r.out);
});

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

/** Installed gateway on top of setup(): new package (GATEWAY_DATA_DIR in its service file), previous package with PFORTE_DATA_DIR, copy in .alt. */
async function setupGateway() {
  const s = await setup();
  /** @param {string} v variable name @returns {string} service file text */
  function unit(v) { return `[Service]\nEnvironment=${v}=/var/lib/layerholm-pforte\n`; }
  fs.mkdirSync(path.join(s.app, 'gateway'), { recursive: true });
  fs.writeFileSync(path.join(s.app, 'gateway', 'layerholm-gateway.service'), unit('GATEWAY_DATA_DIR'));
  fs.mkdirSync(path.join(`${s.app}.previous`, 'pforte'), { recursive: true });
  fs.writeFileSync(path.join(`${s.app}.previous`, 'pforte', 'layerholm-pforte.service'), unit('PFORTE_DATA_DIR'));
  fs.cpSync(`${s.app}.previous`, `${s.app}.old`, { recursive: true });
  const unitFile = path.join(s.tmp, 'layerholm-gateway.service'); // running program: new names; the previous one ('pforte/') comes back as layerholm-pforte.service next to it
  fs.writeFileSync(unitFile, unit('GATEWAY_DATA_DIR').replace('/var/lib/layerholm-pforte', `${slash(s.tmp)}/pforte-daten`));
  // the running program is new: its settings file is gateway.env (roll_back turns it back into pforte.env for the previous version)
  const gatewayEnv = path.join(s.tmp, 'gateway.env');
  fs.renameSync(s.gatewayEnvFile, gatewayEnv);
  return { ...s, unitFile, gatewayEnv };
}
/** @param {Awaited<ReturnType<typeof setupGateway>>} s state @param {string} call call @returns {{ status: number|null, out: string }} */
function gatewayBash(s, call) {
  const vars = [ROLLBACK_VARS, 'SWAP_ITEMS="server.js lib VERSION pforte gateway"',
    'GATEWAY_NAME=layerholm-pforte; GW_NAME_NEW=layerholm-gateway',
    'GW_NAME_OLD=layerholm-pforte; GW_SERVICE_OLD=layerholm-pforte; GATEWAY_SERVICE=layerholm-gateway', `GATEWAY_DIR='${slash(s.tmp)}/pforte-daten'`,
    `GATEWAY_UNIT='${slash(s.unitFile)}'`, `GATEWAY_ENV_FILE='${slash(s.gatewayEnv)}'`, `LEGACY_TSV='${slash(APP_SRC)}/shared/legacy-env.tsv'`].join('; ');
  return bash(s, `${vars}\n${GATEWAY_FUNCS}\n${call}`);
}

test('n12d3-1: Rückrollen legt die Dienstdatei der Pforte auf den alten Namen zurück und startet die eingeschaltete Pforte', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupGateway();
  const r = gatewayBash(s, 'roll_back');
  assert.equal(r.status, 0, r.out);
  const unit = fs.readFileSync(path.join(s.tmp, 'layerholm-pforte.service'), 'utf8');
  assert.match(unit, /PFORTE_DATA_DIR=/, 'Dienstdatei der alten Pforte');
  assert.equal(fs.existsSync(s.unitFile), false, 'die neue Dienstdatei ist weg');
  assert.doesNotMatch(unit, /GATEWAY_DATA_DIR/);
  const log = fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8');
  assert.match(log, /^daemon-reload$/m);
  assert.match(log, /^restart layerholm-pforte$/m, 'Pforte gestartet, nicht nur try-restart');
  assert.match(fs.readFileSync(s.gatewayEnvFile, 'utf8'), /^PFORTE_AKTIV=1$/m, 'Einstellungen weiterhin auf den alten Namen');
});

test('n12d3-1 (Gegenprobe): war die Pforte vor dem Update aus, wird sie beim Rückrollen nicht gestartet', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupGateway();
  fs.writeFileSync(s.gatewayEnv, 'GATEWAY_ENABLED=0\nGATEWAY_PORT=3100\n');
  const r = gatewayBash(s, 'roll_back');
  assert.equal(r.status, 0, r.out);
  const log = fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8');
  assert.doesNotMatch(log, /^restart layerholm-pforte$/m);
  assert.match(fs.readFileSync(path.join(s.tmp, 'layerholm-pforte.service'), 'utf8'), /PFORTE_DATA_DIR=/, 'Dienstdatei trotzdem passend zur Fassung');
});

test('n12d3-1: Rückrollen nach nicht gesunder Pforte (update_shared_back) endet mit gestarteter alter Pforte', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupGateway();
  const r = gatewayBash(s, 'FAILED_DIR="$APP_DIR.failed"; gateway_healthy() { return 0; }; healthy_target_read() { :; }; HEALTH_PORT=3000; update_shared_back');
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Der vorige Gast-Zugang läuft wieder/, r.out);
  assert.match(fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8'), /^restart layerholm-pforte$/m);
});

// ---- rbfix: the previous version knows the English table names but not the English values (NAMES_VERSION 1, e.g. the state of 15.12.2026) ----
// The way back turns the stored values back in place (no confirmation, nothing is lost), on every path: --rollback, --rollback --yes, the automatic roll back.
// Counter-check: with the old rule ("names-migration.js there = the previous version knows everything") the database keeps the English words (last test).

test('rbfix: --rollback (even without --yes) turns the values back in place; German words again, user_version 1, nothing lost', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ previousKnows: 1 });
  addEnglishRows(s.live);
  const before = words(s.live);
  assert.ok(before.roles.includes('workshop') && before.spools.includes('opened') && before.version === NAMES_VERSION);
  const r = bash(s, 'restore_previous 3000 0');
  assert.equal(r.status, 0, r.out);
  const after = words(s.live);
  const german = ['werkstatt', 'ansicht'].every((w) => after.roles.includes(w)) && !['workshop', 'view'].some((w) => after.roles.includes(w));
  assert.ok(german, `German role words (${after.roles})`);
  assert.deepEqual(after.spools, ['angebrochen']);
  assert.equal(after.version, 1);
  assert.equal(after.roles.length, before.roles.length, 'no row lost');
  assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'alt', 'program swapped');
  assert.ok(fs.existsSync(path.join(s.data, 'printfiles', 'x.txt')), 'the folders keep their new names: the previous version reads them');
  assert.ok(fs.readdirSync(path.join(s.data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'the state before the step lies aside');
  assert.match(r.out, /Werte auf die deutschen Wörter/);
});

test('rbfix: the automatic roll back after a failed update does the same', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ previousKnows: 1 });
  addEnglishRows(s.live);
  fs.cpSync(`${s.app}.previous`, `${s.app}.old`, { recursive: true });
  const r = bash(s, `${ROLLBACK_VARS}; roll_back`);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(words(s.live).spools, ['angebrochen']);
  assert.equal(words(s.live).version, 1);
  assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'alt');
});

test('rbfix: a previous version that knows the values (current NAMES_VERSION) keeps the English words (counter-check)', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ previousKnows: true });
  addEnglishRows(s.live);
  const r = bash(s, 'restore_previous 3000 0');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(words(s.live).spools, ['opened']);
  assert.equal(words(s.live).version, NAMES_VERSION);
});

test('rbfix: a failing value step leaves the database as it was and the new version starts again', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setup({ previousKnows: 1 });
  addEnglishRows(s.live);
  // a trigger that rejects the German word makes the step fail inside its transaction
  const db = new DatabaseSync(s.live);
  db.exec("CREATE TRIGGER no_german BEFORE UPDATE OF status ON spools WHEN NEW.status = 'angebrochen' BEGIN SELECT RAISE(ABORT, 'Abbruch im Test'); END");
  db.close();
  const r = bash(s, 'restore_previous 3000 0');
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Abbruch im Test/);
  assert.match(r.out, /Es wurde nichts geändert; die neue Fassung wird wieder gestartet/);
  assert.deepEqual(words(s.live).spools, ['opened']);
  assert.equal(words(s.live).version, NAMES_VERSION);
  assert.equal(fs.readFileSync(path.join(s.app, 'VERSION'), 'utf8'), 'neu', 'program not swapped');
});

// ---- rbfix: the gateway database (schema 6) goes back to schema 5 before the previous gateway starts ----
/** Gateway data folder with a real English database (schema 6) and one wish, new gateway program in app/gateway, previous one (schema 5) in '.vorige/gateway'. */
async function setupGatewayDb(previousSchema) {
  const s = await setup({ previousKnows: 1 });
  const { openDb } = await import('../../layerholm/gateway/lib/db.js');
  const dir = path.join(s.tmp, 'pforte-daten');
  fs.mkdirSync(dir, { recursive: true });
  const db = openDb(path.join(dir, 'gateway.db'));
  db.exec("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, created_at) VALUES ('k1', 7, 'Anna', 'anna', 'h', 'blocked', 100)");
  db.exec("INSERT INTO wishes (ref, account_id, title, state, created_at, updated_at) VALUES ('w1', 'k1', 'Vase', 'ready_for_pickup', 1, 2)");
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  fs.cpSync(path.join(APP_SRC, 'gateway'), path.join(s.app, 'gateway'), { recursive: true });
  const previous = path.join(`${s.app}.previous`, 'gateway');
  fs.mkdirSync(path.join(previous, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(previous, 'server.js'), '// alt\n');
  fs.writeFileSync(path.join(previous, 'lib', 'db.js'), `const SCHEMA_VERSION = ${previousSchema};\n`);
  return { ...s, dir };
}
/** @param {Awaited<ReturnType<typeof setupGatewayDb>>} s state @param {string} call call @returns {{ status: number|null, out: string }} */
function backGatewayBash(s, call) {
  const stubs = `GATEWAY_DIR='${slash(s.dir)}'; GATEWAY_NAME=layerholm-pforte; as_gateway() { env GATEWAY_DATA_DIR="$GATEWAY_DIR" "$@"; }\n`
    + 'gw_stop() { echo gw_stop >> "$ROOT_DIR/systemctl.log"; }';
  return bash(s, `${stubs}\n${call}`);
}
/** @param {string} dir gateway data folder @returns {{ file: string, schema: number, tables: string[] }} database file found and its schema */
function gatewayDb(dir) {
  const file = ['pforte.db', 'gateway.db'].map((n) => path.join(dir, n)).find((f) => fs.existsSync(f)) ?? '';
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return { file: path.basename(file), schema: Number(db.prepare('PRAGMA user_version').get().user_version),
      tables: db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)) };
  } finally { db.close(); }
}

test('rbfix: gateway_names_back converts the Pforte database to schema 5 with the NEW program when the previous Pforte knows only 5', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupGatewayDb(5);
  const r = backGatewayBash(s, 'gateway_names_back "$APP_DIR.previous"');
  assert.equal(r.status, 0, r.out);
  const db = gatewayDb(s.dir);
  assert.equal(db.schema, 5);
  assert.ok(db.tables.includes('wuensche') && !db.tables.includes('wishes'), 'German tables');
  assert.match(fs.readFileSync(path.join(s.tmp, 'systemctl.log'), 'utf8'), /gw_stop/, 'the Pforte was stopped first');
  const old = new DatabaseSync(path.join(s.dir, db.file), { readOnly: true });
  assert.equal(old.prepare('SELECT stand FROM wuensche').get().stand, 'abholbereit', 'the value is German again, the row is there');
  old.close();
});

test('rbfix: gateway_names_back leaves the file alone when the previous Pforte reads schema 6, or has no Pforte', { skip: !BASH && 'kein bash' }, async () => {
  const s = await setupGatewayDb(6);
  assert.equal(backGatewayBash(s, 'gateway_names_back "$APP_DIR.previous"').status, 0);
  assert.equal(gatewayDb(s.dir).schema, 6);
  fs.rmSync(path.join(`${s.app}.previous`, 'gateway'), { recursive: true });
  assert.equal(backGatewayBash(s, 'gateway_names_back "$APP_DIR.previous"').status, 0, 'no previous Pforte: nothing to do');
  assert.equal(gatewayDb(s.dir).schema, 6);
});

test('rbfix: every way back of install.sh takes the gateway database and the stored values along', { skip: !BASH && 'kein bash' }, async () => {
  const stubs = 'gateway_names_back() { echo "GATEWAY $1"; }; values_back() { echo "VALUES $1"; }';
  /** Both steps were called for this folder. @param {string} out @param {string} folder */
  const both = (out, folder) => {
    for (const step of ['GATEWAY', 'VALUES']) assert.ok(out.split('\n').includes(`${step} ${folder}`), `${step} ${folder} missing:\n${out}`);
  };
  const manual = await setup({ previousKnows: 1 });
  const r = bash(manual, `${stubs}\nrestore_previous 3000 0`);
  assert.equal(r.status, 0, r.out);
  both(r.out, `${slash(manual.app)}.previous`);
  const auto = await setup({ previousKnows: 1 });
  const a = bash(auto, `${stubs}; names_back_check() { return 1; }; names_folder_back() { :; }\nnames_back_auto "$APP_DIR.previous"`);
  assert.equal(a.status, 0, a.out);
  both(a.out, `${slash(auto.app)}.previous`);
  const update = await setup({ previousKnows: 1 });
  const u = bash(update, `${ROLLBACK_VARS}; names_back_auto() { echo "AUTO $1"; return 1; }\nroll_back`);
  assert.equal(u.status, 1, u.out);
  assert.match(u.out, /^AUTO .*\.old$/m, 'the roll back after a failed update goes through names_back_auto');
});
