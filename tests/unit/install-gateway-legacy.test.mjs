// german-all: allow legacy names (update and rollback between the old names 'layerholm-pforte', 'pforte.env', 'pforte.db' and the new gateway names)
// M5: install.sh also sets up the guest gateway (user, folder, key, pforte.env, service file, clamd) and swaps it during an update.
// The functions are read from install.sh and run with stubs (systemctl, useradd, usermod, runuser, install ...) in a practice folder;
// key and self-test run for real (node gateway/server.js). Counter-checks:
// gateway_config with ">" instead of creating the file only if missing -> the never-overwrite test red;
// clamd_set without "at least" -> test "clamd" red; SWAP_ITEMS without the trimming when the gateway is missing -> test "Paket ohne Pforte" red.
// Usage: node --test tests/unit/   (skipped without bash)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import '../legacy/alias-file.mjs';
import { slash, environment, run, read, SKIP } from './install-gateway.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

/** Path of a service file in the practice folder. @param {ReturnType<typeof environment>} u @param {string} name @returns {string} */
const unitPath = (u, name) => path.join(u.w, 'etc', 'systemd', 'system', name);
/** Create a file in the gateway folder. @param {ReturnType<typeof environment>} u @param {string} name @param {string} text */
function gatewayFile(u, name, text) { fs.mkdirSync(u.pdir, { recursive: true }); fs.writeFileSync(path.join(u.pdir, name), text); }
/** A run must end with return value 0. @param {ReturnType<typeof run>} r @returns {ReturnType<typeof run>} */
function good(r) { assert.equal(r.status, 0, r.stdout + r.stderr); return r; }
/**
 * State after an update: new program (gateway/), but still the old service 'layerholm-pforte' and 'pforte.env'.
 * @param {boolean} enabled
 * @returns {ReturnType<typeof environment>}
 */
function oldNameInstallation(enabled) {
  const u = environment();
  gatewayFile(u, 'pforte.env', `GATEWAY_ENABLED=${enabled ? 1 : 0}\nGATEWAY_PORT=4100\n`);
  fs.writeFileSync(unitPath(u, 'layerholm-pforte.service'), '[Service]\nExecStart=/opt/layerholm/pforte/server.js\n');
  return u;
}

test('E1a: Update aus einer Installation mit dem alten Dienstnamen: alter Dienst weg (mit Kopie), pforte.env heißt gateway.env (mit Kopie), neuer Dienst läuft', SKIP, () => {
  const u = oldNameInstallation(true);
  good(run(u, 'gateway_healthy() { return 0; }; gateway_setup'));
  assert.ok(!fs.existsSync(unitPath(u, 'layerholm-pforte.service')), 'alte Dienstdatei ist weg');
  assert.ok(fs.existsSync(unitPath(u, 'layerholm-pforte.service.before-rename')), 'Kopie der alten Dienstdatei liegt daneben');
  assert.ok(fs.existsSync(unitPath(u, 'layerholm-gateway.service')), 'neue Dienstdatei liegt da');
  assert.ok(!fs.existsSync(path.join(u.pdir, 'pforte.env')) && fs.existsSync(path.join(u.pdir, 'pforte.env.before-rename')), 'pforte.env ist umbenannt, Kopie bleibt');
  assert.match(read(path.join(u.pdir, 'gateway.env')), /^GATEWAY_PORT=4100$/m, 'Werte gehen mit');
  const log = read(u.log);
  assert.match(log, /systemctl stop layerholm-pforte[\s\S]*systemctl disable layerholm-pforte/);
  assert.match(log, /systemctl enable layerholm-gateway[\s\S]*systemctl restart layerholm-gateway/, 'neuer Dienst startet, weil die Pforte an war');
  assert.doesNotMatch(log, /restart layerholm-pforte/);
  const noted = fs.existsSync(path.join(u.data, 'legacy-names.tsv')) ? read(path.join(u.data, 'legacy-names.tsv')) : '';
  assert.match(noted, /\tpforte\.env\tgateway\.env\n/, 'Vermerk für Mehr › Status');
  assert.match(noted, /\tlayerholm-pforte\tlayerholm-gateway\n/);
});

test('E1a Gegenprobe: ohne gw_switch bleiben alter Dienst und pforte.env liegen', SKIP, () => {
  const u = oldNameInstallation(true);
  good(run(u, 'gateway_healthy() { return 0; }; gateway_setup', {}, 'gw_switch() { return 0; }'));
  assert.ok(fs.existsSync(unitPath(u, 'layerholm-pforte.service')) && fs.existsSync(path.join(u.pdir, 'pforte.env')));
});

test('E1a: NO_GATEWAY=1 mit altem Dienstnamen: der Dienst zieht trotzdem um und startet unter dem neuen Namen', SKIP, () => {
  const u = oldNameInstallation(true);
  good(run(u, 'gateway_setup', { NO_GATEWAY: '1' }));
  assert.ok(!fs.existsSync(unitPath(u, 'layerholm-pforte.service')) && fs.existsSync(unitPath(u, 'layerholm-gateway.service')));
  assert.match(read(u.log), /systemctl restart layerholm-gateway/);
  assert.ok(fs.existsSync(path.join(u.pdir, 'gateway.env')));
});

test('E1a: gateway.env und pforte.env liegen beide da: gateway.env gilt, pforte.env bleibt unberührt', SKIP, () => {
  const u = oldNameInstallation(false);
  gatewayFile(u, 'gateway.env', 'GATEWAY_ENABLED=0\nGATEWAY_PORT=4200\n');
  good(run(u, 'gateway_setup'));
  assert.match(read(path.join(u.pdir, 'gateway.env')), /^GATEWAY_PORT=4200$/m);
  assert.match(read(path.join(u.pdir, 'pforte.env')), /^GATEWAY_PORT=4100$/m, 'die alte Datei wird nie überschrieben');
});

/**
 * Return path to a version with 'pforte/' (before the rebuild): the new version with service layerholm-gateway is running.
 * @param {string} where 'previous' (--rollback) or 'old' (rollback after a failed update)
 * @returns {ReturnType<typeof environment>}
 */
function backToOldNames(where) {
  const u = environment();
  gatewayFile(u, 'gateway.env', 'GATEWAY_ENABLED=1\nGATEWAY_PORT=4100\n');
  fs.writeFileSync(unitPath(u, 'layerholm-gateway.service'), '[Service]\nNeu=1\n');
  const previous = `${u.app}.${where}`;
  fs.mkdirSync(path.join(previous, 'pforte'), { recursive: true });
  fs.writeFileSync(path.join(previous, 'pforte', 'server.js'), 'alte pforte');
  fs.writeFileSync(path.join(previous, 'pforte', 'layerholm-pforte.service'), '[Service]\nAlt=1\n');
  fs.writeFileSync(path.join(previous, 'server.js'), 'vorige');
  fs.writeFileSync(path.join(u.app, 'server.js'), 'laufende');
  return u;
}
/** Service stub that records every call. @param {ReturnType<typeof environment>} u @returns {string} */
const logStub = (u) => `systemctl() { echo "systemctl $*" >> '${slash(u.log)}'; case "$1" in show) echo 0 ;; esac; }`;
/** Call restore_previous with the return path to the old names. @param {ReturnType<typeof environment>} u @param {string} [extra] @returns {ReturnType<typeof run>} */
const backRun = (u, extra = '') => run(u, 'gateway_healthy() { return 0; }; restore_previous 3000', {}, `${logStub(u)}\n${extra}`);

test('E1a: --rollback auf eine Fassung mit pforte/: Dienst layerholm-pforte kommt zurück, layerholm-gateway geht, gateway.env wird pforte.env', SKIP, () => {
  const u = backToOldNames('previous');
  good(backRun(u));
  assert.ok(fs.existsSync(path.join(u.app, 'pforte', 'server.js')) && !fs.existsSync(path.join(u.app, 'gateway')), 'vorige Pforte liegt wieder da');
  assert.match(read(unitPath(u, 'layerholm-pforte.service')), /Alt=1/, 'alte Dienstdatei aus dem Paket der vorigen Fassung');
  assert.ok(!fs.existsSync(unitPath(u, 'layerholm-gateway.service')), 'neue Dienstdatei ist weg');
  assert.ok(fs.existsSync(unitPath(u, 'layerholm-gateway.service.before-rollback')), 'mit Kopie');
  assert.match(read(path.join(u.pdir, 'pforte.env')), /^PFORTE_PORT=4100$/m, 'Einstellungen heißen für die alte Fassung wieder pforte.env, mit den alten Namen');
  assert.ok(!fs.existsSync(path.join(u.pdir, 'gateway.env')));
  const log = read(u.log);
  assert.match(log, /systemctl disable layerholm-gateway/);
  assert.match(log, /systemctl restart layerholm-pforte/, 'alter Dienst startet, weil die Pforte an war');
  assert.doesNotMatch(log, /restart layerholm-gateway/);
});

test('E1a Gegenprobe: ohne gw_switch bleibt der Rückweg beim neuen Dienst stehen', SKIP, () => {
  const u = backToOldNames('previous');
  backRun(u, 'gw_switch() { return 0; }');
  assert.ok(fs.existsSync(unitPath(u, 'layerholm-gateway.service')), 'Gegenprobe: neuer Dienst bleibt');
  assert.ok(fs.existsSync(path.join(u.pdir, 'gateway.env')) && !fs.existsSync(path.join(u.pdir, 'pforte.env')));
});

test('E1a: roll_back (fehlgeschlagenes Update) auf eine Fassung mit pforte/ stellt Dienst und Datei auf die alten Namen', SKIP, () => {
  const u = backToOldNames('old');
  const head = `FAILED_DIR='${slash(u.w)}/fehlgeschlagen'; SWAP_ITEMS='server.js pforte gateway'; UNIT_OLD='${slash(u.w)}/keine'; UNIT_FILE='${slash(u.w)}/dienst'
GATEWAY_DIR='${slash(u.pdir)}'; GATEWAY_ENV_FILE='${slash(u.pdir)}/gateway.env'`;
  good(run(u, 'roll_back', {}, head));
  assert.match(read(unitPath(u, 'layerholm-pforte.service')), /Alt=1/);
  assert.ok(!fs.existsSync(unitPath(u, 'layerholm-gateway.service')));
  assert.ok(fs.existsSync(path.join(u.pdir, 'pforte.env')) && !fs.existsSync(path.join(u.pdir, 'gateway.env')));
  assert.match(read(u.log), /^systemctl restart layerholm-pforte$/m);
});

// ---- E1a addendum (16.12.2026, found in the test container): additions to the service (<service>.service.d, e.g. from `systemctl edit`)
// stayed at the old name on renaming and no longer applied (there: GATEWAY_FILES=1 silently dropped out).
/** Create a drop-in folder with one file. @param {ReturnType<typeof environment>} u @param {string} service @param {string} text */
function dropIn(u, service, text) {
  const d = unitPath(u, `${service}.service.d`);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'override.conf'), text);
}

test('E1a: Update mit altem Dienstnamen nimmt den Ordner layerholm-pforte.service.d zum neuen Dienst mit', SKIP, () => {
  const u = oldNameInstallation(true);
  dropIn(u, 'layerholm-pforte', '[Service]\nEnvironment=GATEWAY_FILES=1\n');
  good(run(u, 'gateway_healthy() { return 0; }; gateway_setup'));
  assert.match(read(path.join(unitPath(u, 'layerholm-gateway.service.d'), 'override.conf')), /GATEWAY_FILES=1/);
  assert.ok(!fs.existsSync(unitPath(u, 'layerholm-pforte.service.d')), 'kein Rest am alten Namen');
});

test('E1a Gegenprobe: ohne gw_dropins_carry bleibt die Ergänzung am alten Namen liegen', SKIP, () => {
  const u = oldNameInstallation(true);
  dropIn(u, 'layerholm-pforte', '[Service]\nEnvironment=GATEWAY_FILES=1\n');
  good(run(u, 'gateway_healthy() { return 0; }; gateway_setup', {}, 'gw_dropins_carry() { return 0; }'));
  assert.ok(fs.existsSync(unitPath(u, 'layerholm-pforte.service.d')) && !fs.existsSync(unitPath(u, 'layerholm-gateway.service.d')));
});

test('E1a: Ergänzungen unter beiden Namen: der neue Ordner gilt, der alte bleibt unberührt', SKIP, () => {
  const u = oldNameInstallation(true);
  dropIn(u, 'layerholm-pforte', '[Service]\nEnvironment=ALT=1\n');
  dropIn(u, 'layerholm-gateway', '[Service]\nEnvironment=NEU=1\n');
  const r = good(run(u, 'gateway_healthy() { return 0; }; gateway_setup'));
  assert.match(read(path.join(unitPath(u, 'layerholm-gateway.service.d'), 'override.conf')), /NEU=1/);
  assert.match(read(path.join(unitPath(u, 'layerholm-pforte.service.d'), 'override.conf')), /ALT=1/);
  assert.match(r.stdout, /gibt es beide/);
});

test('E1a: --rollback auf eine Fassung mit pforte/ nimmt layerholm-gateway.service.d zum alten Dienst zurück', SKIP, () => {
  const u = backToOldNames('previous');
  dropIn(u, 'layerholm-gateway', '[Service]\nEnvironment=GATEWAY_FILES=1\n');
  good(backRun(u));
  assert.match(read(path.join(unitPath(u, 'layerholm-pforte.service.d'), 'override.conf')), /GATEWAY_FILES=1/);
  assert.ok(!fs.existsSync(unitPath(u, 'layerholm-gateway.service.d')));
});

// ---- R32 E1b: user and data folder 'layerholm-pforte' -> layerholm-gateway, 'pforte.db' -> gateway.db,
// 'sync-schluessel.json' -> sync-key.json, 'pforte-schluessel.json' -> gateway-key.json ----
// Counter-check for this block: with `gw_names_align() { return 0; }` everything stays as before, the checks are red (test "Gegenprobe").

/** @param {{ w: string }} u @returns {string} Old data folder of the gateway. */
const OLD_GATEWAY_DIR = (u) => path.join(u.w, 'var', 'lib', 'layerholm-pforte');
/** id stub: layerholm and the user named `existing` exist, the other does not. @param {string} existing @returns {string} */
const idStub = (existing) => `FLAG='__LOG__.renamed'
id() { case "$1" in layerholm|${existing}) return 0 ;; *) [ -e "$FLAG" ] ;; esac; }
usermod() { echo "usermod $*" >> '__LOG__'; : > "$FLAG"; }
groupmod() { echo "groupmod $*" >> '__LOG__'; }`;
/**
 * Gateway as a version up to R32 E1b leaves it: folder 'layerholm-pforte' with old file names, copy of the key for the app under the old name,
 * settings file of the app points to it.
 * @returns {ReturnType<typeof environment>}
 */
function preE1bInstallation() {
  const u = environment();
  const old = OLD_GATEWAY_DIR(u);
  fs.mkdirSync(path.join(old, 'dateien'), { recursive: true });
  fs.writeFileSync(path.join(old, 'gateway.env'), 'GATEWAY_ENABLED=1\nGATEWAY_PORT=4100\n');
  fs.writeFileSync(path.join(old, 'pforte.db'), 'DB');
  fs.writeFileSync(path.join(old, 'pforte.db-wal'), 'WAL');
  fs.writeFileSync(path.join(old, 'sync-schluessel.json'), '{"version":1,"schluessel":"' + 'ab'.repeat(32) + '"}');
  fs.writeFileSync(path.join(old, 'trennung.json'), '{"ergebnis":"ok"}');
  fs.writeFileSync(path.join(old, 'dateien', 'x.bin'), 'X');
  fs.copyFileSync(path.join(old, 'sync-schluessel.json'), path.join(u.data, 'pforte-schluessel.json'));
  fs.writeFileSync(u.env, `PORT=3000\nGATEWAY_URL=http://127.0.0.1:3101\nGATEWAY_KEY_FILE=${slash(u.data)}/pforte-schluessel.json\n`);
  fs.writeFileSync(unitPath(u, 'layerholm-gateway.service'), '[Service]\nUser=layerholm-pforte\n');
  return u;
}
/** Files and folders in the gateway folder, sorted. @param {string} d @returns {string[]} */
const listing = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : []);

test('E1b: Update aus einer Installation mit layerholm-pforte: Ordner, Benutzer, Dateien und Schlüsselkopie heißen neu, die Gäste und Daten bleiben', SKIP, () => {
  const u = preE1bInstallation();
  good(run(u, 'gateway_healthy() { return 0; }; gateway_setup', {}, idStub('layerholm-pforte').replaceAll('__LOG__', slash(u.log))));
  assert.ok(!fs.existsSync(OLD_GATEWAY_DIR(u)), 'der alte Ordner ist weg');
  assert.deepEqual(listing(u.pdir).filter((n) => !/\.vor-/.test(n)), ['files', 'gateway.db', 'gateway.db-wal', 'gateway.env', 'separation.json', 'sync-key.json'],
    'Dateien mit neuen Namen');
  assert.equal(read(path.join(u.pdir, 'gateway.db')), 'DB', 'Inhalt bleibt');
  assert.equal(read(path.join(u.pdir, 'files', 'x.bin')), 'X');
  assert.match(read(u.log), /usermod -l layerholm-gateway layerholm-pforte/, 'Benutzer wird umbenannt (gleiche Nummer), nicht neu angelegt');
  assert.match(read(u.log), /groupmod -n layerholm-gateway layerholm-pforte/);
  assert.doesNotMatch(read(u.log), /useradd/, 'kein zweiter Benutzer');
  assert.equal(read(path.join(u.data, 'gateway-key.json')), read(path.join(u.pdir, 'sync-key.json')), 'die App bekommt die Kopie unter dem neuen Namen');
  assert.ok(fs.existsSync(path.join(u.data, 'pforte-schluessel.json')), 'die alte Kopie bleibt für den Rückweg');
  assert.match(read(u.env), /^GATEWAY_KEY_FILE=.*\/gateway-key\.json$/m, 'GATEWAY_KEY_FILE der App zeigt auf die neue Kopie');
  assert.ok(fs.existsSync(`${u.env}.before-rename`), 'Kopie der Einstellungsdatei');
  const noted = read(path.join(u.data, 'legacy-names.tsv'));
  assert.match(noted, /\tpforte\.db\tgateway\.db\n/);
  assert.match(noted, /\tsync-schluessel\.json\tsync-key\.json\n/);
  assert.match(noted, /layerholm-pforte \(Benutzer\)\tlayerholm-gateway\n/);
  // a second run changes nothing
  const before = listing(u.pdir).join();
  good(run(u, 'gateway_healthy() { return 0; }; gateway_setup', {}, idStub('layerholm-gateway').replaceAll('__LOG__', slash(u.log))));
  assert.equal(listing(u.pdir).join(), before, 'zweiter Lauf ändert nichts');
});

test('E1b Gegenprobe: ohne gw_names_align bleibt alles unter den alten Namen', SKIP, () => {
  const u = preE1bInstallation();
  good(run(u, 'gateway_healthy() { return 0; }; gateway_setup', {}, `${idStub('layerholm-pforte').replaceAll('__LOG__', slash(u.log))}\ngw_names_align() { return 0; }`));
  assert.ok(fs.existsSync(OLD_GATEWAY_DIR(u)) && !fs.existsSync(path.join(u.data, 'gateway-key.json')), 'ohne die Umstellung bleibt der alte Stand');
});

test('E1b: Ordner layerholm-pforte und layerholm-gateway liegen beide da: der neue gilt, der alte bleibt unberührt', SKIP, () => {
  const u = preE1bInstallation();
  fs.mkdirSync(u.pdir, { recursive: true });
  fs.writeFileSync(path.join(u.pdir, 'gateway.env'), 'GATEWAY_ENABLED=0\nGATEWAY_PORT=4200\n');
  const r = good(run(u, 'gateway_setup', {}, idStub('layerholm-pforte').replaceAll('__LOG__', slash(u.log))));
  assert.match(r.stdout + r.stderr, /gibt es beide/);
  assert.ok(fs.existsSync(path.join(OLD_GATEWAY_DIR(u), 'pforte.db')), 'der alte Ordner wird nicht angefasst');
  assert.match(read(path.join(u.pdir, 'gateway.env')), /^GATEWAY_PORT=4200$/m);
});

/**
 * Return path from the new version (folder layerholm-gateway) to a version up to R32 E1b ('pforte/' with 'User=layerholm-pforte').
 * @returns {ReturnType<typeof environment>}
 */
function backToPreE1b() {
  const u = backToOldNames('previous');
  fs.writeFileSync(path.join(`${u.app}.previous`, 'pforte', 'layerholm-pforte.service'), '[Service]\nUser=layerholm-pforte\n');
  fs.writeFileSync(path.join(u.pdir, 'pforte.env'), 'x'); fs.rmSync(path.join(u.pdir, 'pforte.env'));
  openDb(path.join(u.pdir, 'gateway.db')).close(); // a real database: the way back converts it to schema 5 before the previous gateway starts
  for (const [n, t] of [
    ['sync-key.json', '{"version":1,"key":"' + 'cd'.repeat(32) + '"}'], ['separation.json', '{}']]) fs.writeFileSync(path.join(u.pdir, n), t);
  fs.mkdirSync(path.join(u.pdir, 'files'), { recursive: true });
  fs.writeFileSync(path.join(u.data, 'gateway-key.json'), read(path.join(u.pdir, 'sync-key.json')));
  fs.writeFileSync(u.env, `PORT=3000\nGATEWAY_KEY_FILE=${slash(u.data)}/gateway-key.json\n`);
  return u;
}

test('E1b: --rollback auf eine Fassung bis R32 E1b: Ordner, Benutzer, Dateien und Schlüsselkopie heißen wieder alt', SKIP, () => {
  const u = backToPreE1b();
  good(backRun(u, idStub('layerholm-gateway').replaceAll('__LOG__', slash(u.log))));
  const old = OLD_GATEWAY_DIR(u);
  assert.ok(!fs.existsSync(u.pdir) && fs.existsSync(old), 'Ordner heißt wieder layerholm-pforte');
  assert.deepEqual(listing(old).filter((n) => !/\.(vor|before)-/.test(n)),
    ['dateien', 'pforte.db', 'pforte.env', 'sync-schluessel.json', 'trennung.json'], 'Dateien mit den alten Namen');
  assert.match(read(u.log), /usermod -l layerholm-pforte layerholm-gateway/);
  assert.equal(read(path.join(u.data, 'pforte-schluessel.json')), read(path.join(old, 'sync-schluessel.json')), 'Schlüsselkopie unter dem alten Namen');
  assert.match(read(u.env), /^PFORTE_SCHLUESSEL=.*\/pforte-schluessel\.json$/m, "die Einstellungsdatei der App zeigt wieder auf die alte Kopie (mit dem alten Variablennamen)");
  assert.ok(fs.existsSync(`${u.env}.before-rollback`));
});

test('gateway-https.sh: the old variable PFORTE_ENV still names the settings file', SKIP, () => {
  const tmp = tempDir('lh-ihttps-old-');
  const envFile = path.join(tmp, 'gateway.env');
  fs.writeFileSync(envFile, 'GATEWAY_ENABLED=1\nGATEWAY_PROXY = 0\n');
  const script = slash(fileURLToPath(new URL('../../layerholm/gateway/gateway-https.sh', import.meta.url)));
  const env = { ...process.env, PFORTE_ENV: slash(envFile), CADDYFILE: slash(path.join(tmp, 'Caddyfile')), LAYERHOLM_ROOT: slash(tmp) };
  assert.equal(spawnSync('bash', [script, 'guests.example.de'], { timeout: 300000, encoding: 'utf8', env }).status, 0);
  assert.match(read(envFile), /^GATEWAY_PROXY=1$/m, 'the file named by the old variable is the one that changes');
});
