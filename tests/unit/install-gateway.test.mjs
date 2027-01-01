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
import '../legacy/alias-file.mjs';
import { SCRIPT, FEATURES, slash, bashText, environment, run, read, markSinceBeta, SKIP } from './install-gateway.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

test('Erstinstallation: Ordner, pforte.env (aus), Schlüssel, Kopie für die App, Einträge der App, Dienstdatei mit umgeschriebenen Pfaden', SKIP, () => {
  const u = environment();
  const r = run(u, 'gateway_setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const env = read(path.join(u.pdir, 'gateway.env'));
  assert.match(env, /^GATEWAY_ENABLED=0$/m, 'ab Werk aus');
  assert.ok(env.includes(`GATEWAY_APP_DATA=${slash(u.data)}`), 'Datenordner der App für den Selbsttest');
  const key = read(path.join(u.pdir, 'sync-key.json'));
  assert.match(JSON.parse(key).key, /^[0-9a-f]{64}$/);
  assert.equal(read(path.join(u.data, 'gateway-key.json')), key, 'die App bekommt eine Kopie');
  const appEnv = read(u.env);
  assert.match(appEnv, /^GATEWAY_URL=http:\/\/127\.0\.0\.1:3101$/m);
  assert.match(appEnv, /^GATEWAY_KEY_FILE=.*gateway-key\.json$/m);
  const service = read(path.join(u.w, 'etc', 'systemd', 'system', 'layerholm-gateway.service'));
  assert.ok(service.includes(`ReadWritePaths=${slash(u.pdir)}`)
    && service.includes(`InaccessiblePaths=${slash(u.data)}`)
    && service.includes(slash(path.join(u.app, 'gateway', 'server.js'))));
  assert.match(read(u.log), /systemctl disable --now layerholm-gateway/, 'aus: Dienst nicht gestartet');
  assert.match(r.stdout, /Trennung von der App/, 'der Selbsttest lief');
});

test('Zweiter Lauf (Update): pforte.env, Schlüssel und Einträge der App werden nie überschrieben; fehlende Einträge kommen dazu', SKIP, () => {
  const u = environment();
  assert.equal(run(u, 'gateway_setup').status, 0);
  const pe = path.join(u.pdir, 'gateway.env');
  fs.writeFileSync(pe, 'GATEWAY_ENABLED=1\nGATEWAY_PORT=4100\n# eigene Zeile\n');
  fs.writeFileSync(u.env, 'PORT=3000\nGATEWAY_URL=https://meine-pforte.example\n');
  const key = read(path.join(u.pdir, 'sync-key.json'));
  const r = run(u, 'gateway_setup', { WITH_GATEWAY: '0' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const env = read(pe);
  assert.match(env, /^GATEWAY_ENABLED=1$/m);
  assert.match(env, /^GATEWAY_PORT=4100$/m);
  assert.match(env, /^# eigene Zeile$/m);
  assert.equal(env.match(/^GATEWAY_ENABLED=/gm)?.length, 1, 'kein zweiter Eintrag');
  assert.match(env, /^GATEWAY_APP_DATA=/m, 'fehlender Eintrag ergänzt');
  assert.equal(read(path.join(u.pdir, 'sync-key.json')), key, 'Schlüssel bleibt');
  const appEnv = read(u.env);
  assert.match(appEnv, /^GATEWAY_URL=https:\/\/meine-pforte\.example$/m, 'vorhandene GATEWAY_URL bleibt');
  assert.equal(appEnv.match(/^GATEWAY_URL=/gm)?.length, 1);
  assert.match(read(u.log), /systemctl enable layerholm-gateway[\s\S]*systemctl restart layerholm-gateway/, 'an: Dienst gestartet');
});

test('WITH_GATEWAY=1 schaltet nur bei der ersten Einrichtung ein, später nie', SKIP, () => {
  const u = environment();
  assert.equal(run(u, 'gateway_setup', { WITH_GATEWAY: '1' }).status, 0);
  const pe = path.join(u.pdir, 'gateway.env');
  assert.match(read(pe), /^GATEWAY_ENABLED=1$/m);
  fs.writeFileSync(pe, 'GATEWAY_ENABLED=0\n');
  assert.equal(run(u, 'gateway_setup', { WITH_GATEWAY: '1' }).status, 0);
  assert.match(read(pe), /^GATEWAY_ENABLED=0$/m, 'der Betreiber hat sie ausgeschaltet – bleibt so');
});

test('Schlüssel der App weicht ab (z. B. zurückgespielt): die Kopie wird an den Schlüssel der Pforte angeglichen', SKIP, () => {
  const u = environment();
  assert.equal(run(u, 'gateway_setup').status, 0);
  fs.writeFileSync(path.join(u.data, 'gateway-key.json'), '{"key":"old"}');
  assert.equal(run(u, 'gateway_setup').status, 0);
  assert.equal(read(path.join(u.data, 'gateway-key.json')), read(path.join(u.pdir, 'sync-key.json')));
});

test('NO_GATEWAY=1 bei eingerichteter Pforte: das Update startet sie wieder (Testsysteme 10.12.)', SKIP, () => {
  const u = environment();
  assert.equal(run(u, 'gateway_setup').status, 0);
  fs.rmSync(u.log, { force: true });
  const r = run(u, 'gateway_setup', { NO_GATEWAY: '1' });
  assert.equal(r.status, 0);
  assert.match(read(u.log), /systemctl restart layerholm-gateway/, 'Pforte wieder gestartet');
});

test('NO_GATEWAY=1 und Paket ohne Pforte: nichts wird eingerichtet', SKIP, () => {
  const u = environment();
  const r = run(u, 'gateway_setup', { NO_GATEWAY: '1' });
  assert.equal(r.status, 0);
  assert.ok(!fs.existsSync(u.pdir) && !fs.existsSync(u.log), 'kein Ordner, kein Dienst');
  fs.rmSync(path.join(u.app, 'gateway'), { recursive: true });
  const r2 = run(u, 'gateway_setup');
  assert.equal(r2.status, 0);
  assert.match(r2.stdout, /nicht im Paket/);
  assert.ok(!fs.existsSync(u.pdir));
});

test('clamd: Socket 0660, StreamMaxLength und MaxFileSize mindestens 60M (höhere Werte bleiben), Gruppe clamav, GATEWAY_CLAMD nur wenn nicht gesetzt', SKIP, () => {
  const u = environment();
  const conf = path.join(u.w, 'etc', 'clamav', 'clamd.conf');
  fs.mkdirSync(path.dirname(conf), { recursive: true });
  fs.writeFileSync(conf, 'LocalSocket /run/clamav/clamd.ctl\nLocalSocketGroup clamav\nLocalSocketMode 666\nStreamMaxLength 25M\nMaxFileSize 100M\n');
  const r = run(u, 'gateway_setup', {}, 'clamd() { :; }');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const c = read(conf);
  assert.match(c, /^LocalSocketMode 660$/m);
  assert.match(c, /^StreamMaxLength 60M$/m);
  assert.match(c, /^MaxFileSize 100M$/m, 'ein höherer Wert wird nicht gesenkt');
  assert.match(c, /^AlertExceedsMax yes$/m, 'bk2-3: Archive über dem Scan-Limit gelten als Fund, nicht als sauber');
  assert.match(read(path.join(u.pdir, 'gateway.env')), /^GATEWAY_CLAMD=unix:\/run\/clamav\/clamd\.ctl$/m);
  const log = read(u.log);
  assert.match(log, /usermod -aG clamav layerholm-gateway/);
  assert.match(log, /usermod -aG clamav layerholm\b/);
  assert.match(log, /systemctl try-restart --no-block clamav-daemon/);
  // Operator deliberately turned off the instant scan (empty value): stays that way
  fs.writeFileSync(path.join(u.pdir, 'gateway.env'), 'GATEWAY_ENABLED=0\nGATEWAY_CLAMD=\n');
  assert.equal(run(u, 'gateway_setup', {}, 'clamd() { :; }').status, 0);
  assert.match(read(path.join(u.pdir, 'gateway.env')), /^GATEWAY_CLAMD=$/m);
});

test('ohne clamd läuft die Pforte trotzdem (E6): kein GATEWAY_CLAMD, Hinweis, Rückgabewert 0', SKIP, () => {
  const u = environment();
  const r = run(u, 'gateway_setup', {}, 'getent() { return 2; }');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!/^GATEWAY_CLAMD=/m.test(read(path.join(u.pdir, 'gateway.env'))));
  assert.match(r.stdout, /Kein clamd/);
});

test('bt11-3: Start der neuen Pforte scheitert: App UND Pforte gehen gemeinsam auf die vorige Fassung zurück, Rückgabewert 1', SKIP, () => {
  const u = environment();
  fs.mkdirSync(path.join(u.pdir), { recursive: true });
  fs.writeFileSync(path.join(u.pdir, 'gateway.env'), 'GATEWAY_ENABLED=1\n');
  const old = `${u.app}.old`;
  fs.cpSync(path.join(u.app, 'gateway'), path.join(old, 'gateway'), { recursive: true });
  fs.writeFileSync(path.join(old, 'gateway', 'PREVIOUS_DIR.txt'), 'previous');
  fs.mkdirSync(path.join(old, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(old, 'lib', 'app.js'), 'alte-app');
  markSinceBeta(old);
  fs.mkdirSync(path.join(u.app, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(u.app, 'lib', 'app.js'), 'new-app');
  fs.writeFileSync(path.join(u.app, 'gateway', 'NEW.txt'), 'new');
  const r = run(u, 'gateway_healthy() { return 1; }; gateway_setup; echo "NICHT ERREICHT"');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(!r.stdout.includes('NICHT ERREICHT'), 'das Skript endet an der Stelle');
  assert.match(r.stdout, /WARNUNG: Der Gast-Zugang läuft nach/);
  assert.match(r.stdout, /App und Gast-Zugang gehen gemeinsam/);
  assert.ok(fs.existsSync(path.join(u.app, 'gateway', 'PREVIOUS_DIR.txt')) && !fs.existsSync(path.join(u.app, 'gateway', 'NEW.txt')), 'vorige Pforte liegt wieder da');
  assert.equal(read(path.join(u.app, 'lib', 'app.js')), 'alte-app', 'auch die App ist wieder die vorige');
  assert.ok(fs.existsSync(path.join(`${u.app}.failed`, 'lib', 'app.js')), 'verworfene Fassung zur Fehlersuche');
  assert.match(read(u.log), /systemctl restart layerholm\n[\s\S]*systemctl restart layerholm-gateway/, 'beide neu gestartet');
});

test('bt11-3: ohne vorige Pforte (erste Einrichtung) bleibt nur die Pforte aus, die App wird weiter aktualisiert (Rückgabewert 0)', SKIP, () => {
  const u = environment();
  fs.mkdirSync(u.pdir, { recursive: true });
  fs.writeFileSync(path.join(u.pdir, 'gateway.env'), 'GATEWAY_ENABLED=1\n');
  const r = run(u, 'gateway_healthy() { return 1; }; gateway_setup; echo "WEITER=$GATEWAY_ROLLED_BACK"');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /keinen vorigen Gast-Zugang/);
  assert.match(r.stdout, /WEITER=1/);
});

test('bt11-6: clamd lädt bei wenig Arbeitsspeicher nacheinander nach (ConcurrentDatabaseReload no), bei viel bleibt die Vorgabe', SKIP, () => {
  const u = environment();
  const conf = path.join(u.w, 'etc', 'clamav', 'clamd.conf');
  fs.mkdirSync(path.dirname(conf), { recursive: true });
  fs.writeFileSync(conf, 'LocalSocket /run/clamav/clamd.ctl\nConcurrentDatabaseReload yes\n');
  assert.equal(run(u, 'gateway_setup', { LAYERHOLM_MEM_KB: String(2048 * 1024) }, 'clamd() { :; }').status, 0);
  assert.match(read(conf), /^ConcurrentDatabaseReload no$/m, 'bei 2 GB nacheinander');
  assert.ok(!/^ConcurrentDatabaseReload yes$/m.test(read(conf)));
  fs.writeFileSync(conf, 'LocalSocket /run/clamav/clamd.ctl\n');
  assert.equal(run(u, 'gateway_setup', { LAYERHOLM_MEM_KB: String(8192 * 1024) }, 'clamd() { :; }').status, 0);
  assert.ok(!/ConcurrentDatabaseReload/.test(read(conf)), 'bei 8 GB bleibt clamd unverändert');
});
test('Hilfsfunktionen: Werte lesen (Anführungszeichen, letzter Eintrag), mb_of, gateway_on', SKIP, () => {
  const u = environment();
  fs.mkdirSync(u.pdir, { recursive: true });
  fs.writeFileSync(path.join(u.pdir, 'gateway.env'), 'GATEWAY_PORT=1\nGATEWAY_PORT = "4100" \r\nGATEWAY_HOST=\'::1\'\n');
  const r = run(u, 'echo "p=$(gateway_value GATEWAY_PORT) h=$(gateway_value GATEWAY_HOST) x=$(gateway_value FEHLT)|"; ' +
    'echo "m=$(mb_of 60M),$(mb_of 1G),$(mb_of 2048K),$(mb_of 62914560),$(mb_of abc)"; gateway_on Ja && echo an; gateway_on 0 || echo aus');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /p=4100 h=::1 x=\|/);
  assert.match(r.stdout, /m=60,1024,2,60,0/);
  assert.match(r.stdout, /an\naus/);
});

/**
 * Update swap: run BLOCK from install.sh with old and new version (files only, systemctl stub).
 * @param {{ srcWithGateway: boolean, appWithGateway: boolean }} f
 * @returns {{ app: string, status: number|null, outText: string }}
 */
function swap(f) {
  const start = SCRIPT.indexOf('if [ "$SRC_DIR" != "$APP_DIR" ]; then');
  const block = SCRIPT.slice(start, SCRIPT.indexOf('\nfi\n', start) + '\nfi\n'.length);
  const r0 = SCRIPT.indexOf('# ---- Start check and rollback');
  const region = SCRIPT.slice(r0, SCRIPT.indexOf('# ---- End start check'));
  const dirs = SCRIPT.slice(SCRIPT.indexOf('data_dirs_prepare() {'), SCRIPT.indexOf('# ---- End data folders')); // data folders after the swap
  const tmp = tempDir('lh-iswap-');
  const src = path.join(tmp, 'src'), app = path.join(tmp, 'app');
  for (const [dir, marker, withValue] of [[src, 'new', f.srcWithGateway], [app, 'old', f.appWithGateway]]) {
    for (const d of ['public', 'lib', 'ai', 'shared', 'legacy']) { fs.mkdirSync(path.join(dir, d), { recursive: true }); fs.writeFileSync(path.join(dir, d, 'a.js'), marker); }
    for (const t of ['server.js', 'package.json', 'LICENSE', 'NOTICE', 'THIRD-PARTY.md', 'VERSION']) fs.writeFileSync(path.join(dir, t), marker);
    if (withValue) { fs.mkdirSync(path.join(dir, 'gateway', 'lib'), { recursive: true }); fs.writeFileSync(path.join(dir, 'gateway', 'server.js'), marker); }
  }
  const head = `set -euo pipefail
ROOT_DIR=''; GATEWAY_NAME=layerholm-gateway; GW_NAME_NEW=layerholm-gateway; GW_NAME_OLD=layerholm-pforte; GW_SERVICE_OLD=layerholm-pforte;
GATEWAY_SERVICE=layerholm-gateway; GATEWAY_DIR=/nonexistent/pforte; GATEWAY_UNIT=/nonexistent/p.service;
SRC_DIR='${slash(src)}'; APP_DIR='${slash(app)}'; DATA_DIR='${slash(tmp)}/data'; NAME=layerholm; ENV_FILE='${slash(tmp)}/env'; NO_PROBE=1
systemctl() { echo "systemctl $*" >> '${slash(tmp)}/log'; }`;
  const r = bashText([head, region, FEATURES, dirs, block, 'UPDATE_RUNNING=0', 'echo "SWAP_ITEMS=$SWAP_ITEMS"'].join('\n'),
    { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH, UPDATE_LOG: path.join(tmp, 'u.log'), UNIT_FILE: path.join(tmp, 'd.service') });
  return { app, status: r.status, outText: r.stdout + r.stderr };
}

test('Update-Tausch: Paket mit Pforte tauscht sie mit (alte nach .alt); Paket ohne Pforte lässt die vorhandene Pforte unberührt', SKIP, () => {
  const withValue = swap({ srcWithGateway: true, appWithGateway: true });
  assert.equal(withValue.status, 0, withValue.outText);
  assert.equal(read(path.join(withValue.app, 'gateway', 'server.js')), 'new');
  assert.equal(read(path.join(`${withValue.app}.old`, 'gateway', 'server.js')), 'old', 'die alte Pforte wartet in .alt auf den Rückroll');
  const without = swap({ srcWithGateway: false, appWithGateway: true });
  assert.equal(without.status, 0, without.outText);
  assert.equal(read(path.join(without.app, 'gateway', 'server.js')), 'old', 'eine bestehende Pforte wird nicht entfernt');
  assert.equal(read(path.join(without.app, 'server.js')), 'new', 'die App wird trotzdem getauscht');
  assert.match(without.outText, /SWAP_ITEMS=.*VERSION scale-kit$/m, 'pforte ist aus der Tauschliste genommen');
});

test('gateway-https.sh: setzt Proxy-Werte und Caddy-Block, zweiter Lauf ändert nichts, schlechte Domain wird abgelehnt', SKIP, () => {
  const tmp = tempDir('lh-ihttps-');
  const envFile = path.join(tmp, 'gateway.env');
  const caddy = path.join(tmp, 'Caddyfile');
  fs.writeFileSync(envFile, 'GATEWAY_ENABLED=1\nGATEWAY_PROXY = 0\n');
  const script = slash(fileURLToPath(new URL('../../layerholm/gateway/gateway-https.sh', import.meta.url)));
  const env = { ...process.env, GATEWAY_ENV: slash(envFile), CADDYFILE: slash(caddy), LAYERHOLM_ROOT: slash(tmp) };
  /**
   * Call gateway-https.sh with a domain.
   * @param {string} d
   * @returns {any}
   */
  function runHttps(d) { return spawnSync('bash', [script, d], { timeout: 300000, encoding: 'utf8', env }); }
  assert.equal(runHttps('guests.example.de').status, 0);
  const first = [read(envFile), read(caddy)];
  assert.equal(runHttps('guests.example.de').status, 0);
  assert.deepEqual([read(envFile), read(caddy)], first, 'zweiter Lauf ändert nichts');
  assert.match(first[0], /^GATEWAY_PROXY=1$/m);
  assert.match(first[0], /^GATEWAY_COOKIE_SECURE=1$/m);
  assert.match(first[0], /^GATEWAY_HOST=127\.0\.0\.1$/m);
  assert.match(first[0], /^GATEWAY_ENABLED=1$/m, 'fremde Zeilen bleiben');
  assert.match(first[1], /reverse_proxy 127\.0\.0\.1:3100 \{\s+header_up X-Forwarded-For \{remote_host\}\s+\}/, 'Caddy überschreibt X-Forwarded-For');
  const other = runHttps('new.example.de'); // the Caddyfile keeps the first address, so this is no success
  assert.deepEqual([other.status, read(caddy), /Fertig\./.test(other.stdout), runHttps('a;b.de').status === 0], [1, first[1], false, false]);
});

test('gateway-https.sh: ein vorhandener Caddy-Block ohne header_up bleibt unverändert, das Skript warnt (Gegenprobe: mit header_up keine Warnung)', SKIP, () => {
  const tmp = tempDir('lh-ihttps2-');
  const envFile = path.join(tmp, 'gateway.env');
  const caddy = path.join(tmp, 'Caddyfile');
  fs.writeFileSync(envFile, 'GATEWAY_ENABLED=1\n');
  const script = slash(fileURLToPath(new URL('../../layerholm/gateway/gateway-https.sh', import.meta.url)));
  const env = { ...process.env, GATEWAY_ENV: slash(envFile), CADDYFILE: slash(caddy), LAYERHOLM_ROOT: slash(tmp) };
  const old = 'alt.example.de {\n    reverse_proxy 127.0.0.1:3100\n}\n';
  fs.writeFileSync(caddy, old);
  const r = spawnSync('bash', [script, 'alt.example.de'], { timeout: 300000, encoding: 'utf8', env });
  assert.equal(r.status, 0);
  assert.equal(read(caddy), old, 'bestehender Block bleibt');
  assert.match(r.stderr, /header_up X-Forwarded-For/, 'Warnung für den alten Block');
  fs.writeFileSync(caddy, 'new.example.de {\n    reverse_proxy 127.0.0.1:3100 {\n        header_up X-Forwarded-For {remote_host}\n    }\n}\n');
  assert.doesNotMatch(spawnSync('bash', [script, 'new.example.de'], { timeout: 300000, encoding: 'utf8', env }).stderr, /WARNUNG: Im vorhandenen Caddy-Block/);
});

// Security: The gateway folder belongs to the gateway user. A link inside it (pforte.env, key) must never lead root to foreign files.
// Counter-check: without gateway_folder_backup, without noclobber in gateway_config or without the link check in gateway_key the target file changes -> red.
test('Links im Ordner der Pforte: root schreibt nie durch einen Link, die Links werden entfernt, die Pforte wird eingerichtet', SKIP, (t) => {
  const u = environment();
  fs.mkdirSync(u.pdir, { recursive: true });
  const target = path.join(u.w, 'foreign.txt');
  fs.writeFileSync(target, 'root:x:0:0\n');
  try {
    fs.symlinkSync(target, path.join(u.pdir, 'gateway.env'), 'file');
    fs.symlinkSync(target, path.join(u.pdir, 'sync-key.json'), 'file');
  } catch (e) { t.skip(`keine Links möglich: ${/** @type {any} */ (e).code}`); return; }
  const r = run(u, 'gateway_setup');
  assert.equal(read(target), 'root:x:0:0\n', `Zieldatei verändert\n${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /Links\. Sie werden entfernt/);
  assert.ok(!fs.lstatSync(path.join(u.pdir, 'gateway.env')).isSymbolicLink(), 'pforte.env ist wieder eine gewöhnliche Datei');
  assert.match(read(path.join(u.pdir, 'gateway.env')), /^GATEWAY_ENABLED=0$/m);
  assert.ok(!fs.lstatSync(path.join(u.pdir, 'sync-key.json')).isSymbolicLink(), 'der Schlüssel wurde neu erzeugt');
});

test('Link-Schutz einzeln: gateway_append und gateway_key lehnen Links ab; Vorprobe nur bei eingeschalteter Pforte', SKIP, (t) => {
  const u = environment();
  fs.mkdirSync(u.pdir, { recursive: true });
  const target = path.join(u.w, 'foreign.txt');
  fs.writeFileSync(target, 'root:x:0:0\n');
  const link = path.join(u.w, 'link.env');
  try { fs.symlinkSync(target, link, 'file'); } catch (e) { t.skip(`keine Links möglich: ${/** @type {any} */ (e).code}`); return; }
  run(u, `gateway_append '${slash(link)}' PFORTE_X 1`);
  assert.equal(read(target), 'root:x:0:0\n', 'nichts durch den Link angehängt');
  // the pre-check condition of the update, with a gateway whose own pre-check fails
  const condition = SCRIPT.split('\n').find((l) => l.trim().startsWith('if ! preflight "$NEW_DIR"')) ?? '';
  /** @param {string} value GATEWAY_ENABLED @param {string} none NO_GATEWAY */
  const update = (value, none) => run(u, `NEW_DIR="$APP_DIR"; preflight() { :; }; gateway_preflight() { return 1; }
gateway_value() { echo '${value}'; }
${condition} echo ABORT; else echo GO-ON; fi`, { NO_GATEWAY: none }).stdout.trim();
  fs.mkdirSync(path.join(u.app, 'gateway'), { recursive: true });
  assert.equal(update('1', '0'), 'ABORT', 'gateway on and broken: the update stops');
  assert.equal(update('0', '0'), 'GO-ON', 'ohne eingeschaltete Pforte hält ihre Vorprobe das Update nicht an');
  assert.equal(update('1', '1'), 'GO-ON', 'NO_GATEWAY=1');
});

/**
 * Environment for --rollback: gateway switched on, running version and a previous version to restore.
 * @returns {ReturnType<typeof environment>}
 */
function backEnvironment() {
  const u = environment();
  fs.mkdirSync(u.pdir, { recursive: true });
  fs.writeFileSync(path.join(u.pdir, 'gateway.env'), 'GATEWAY_ENABLED=1\n');
  const previous = `${u.app}.previous`;
  fs.cpSync(path.join(u.app, 'gateway'), path.join(previous, 'gateway'), { recursive: true });
  fs.writeFileSync(path.join(previous, 'server.js'), 'previous');
  markSinceBeta(previous);
  fs.writeFileSync(path.join(u.app, 'server.js'), 'running');
  return u;
}

test('bt11-9: --rollback prüft die Pforte; lehnt sie ihre Datenbank ab (neueres Schema), nennt die Meldung den Weg', SKIP, () => {
  const u = backEnvironment();
  const r = run(u, 'gateway_healthy() { return 1; }; restore_previous 3000', {}, 'journalctl() { echo "pforte.db hat Schema 6, Bitte die Pforte aktualisieren"; }');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(read(path.join(u.app, 'server.js')), 'previous');
  assert.match(r.stdout, /WARNUNG: Der Gast-Zugang läuft nach dem Rückweg nicht/);
  assert.match(r.stdout, /neueres Schema/);
  assert.match(r.stdout, /Gast-Zugang neu aufbauen/);
});

/**
 * --rollback with a gateway that runs before the return path or not (bk3-A): returns the systemctl calls.
 * @param {boolean} gatewayRan
 * @returns {string}
 */
function backLog(gatewayRan) {
  const u = backEnvironment();
  const stub = `systemctl() { echo "systemctl $*" >> '${slash(u.log)}'; case "$1" in show) echo 0 ;; is-active) return ${gatewayRan ? 0 : 3} ;; esac; }`;
  const r = run(u, 'gateway_healthy() { return 0; }; restore_previous 3000', {}, stub);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return read(u.log);
}

test('bk3-A: --rollback startet die Pforte wieder, wenn sie vorher lief (Gegenprobe: lief sie nicht, bleibt sie aus)', SKIP, () => {
  assert.match(backLog(true), /^systemctl restart layerholm-gateway$/m);
  assert.doesNotMatch(backLog(false), /restart layerholm-gateway/);
});

/**
 * roll_back (abort signal or failed start during the update) with a gateway that is on or off (np-2): returns the systemctl calls.
 * @param {string} active Value of GATEWAY_ENABLED in pforte.env
 * @returns {string}
 */
function rollBackLog(active) {
  const u = environment();
  fs.mkdirSync(u.pdir, { recursive: true });
  fs.writeFileSync(path.join(u.pdir, 'gateway.env'), `GATEWAY_ENABLED=${active}\n`);
  markSinceBeta(`${u.app}.old`);
  const head = `FAILED_DIR='${slash(u.w)}/fehlgeschlagen'; SWAP_ITEMS='server.js'; UNIT_OLD='${slash(u.w)}/keine'; UNIT_FILE='${slash(u.w)}/dienst'
GATEWAY_DIR='${slash(u.pdir)}'; GATEWAY_ENV_FILE='${slash(u.pdir)}/gateway.env'`;
  const r = run(u, 'roll_back', {}, head);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return read(u.log);
}

test('np-2: roll_back startet die Pforte wieder, wenn sie an ist (try-restart startet einen angehaltenen Dienst nicht; Gegenprobe: aus bleibt aus)', SKIP, () => {
  assert.match(rollBackLog('1'), /^systemctl restart layerholm-gateway$/m);
  assert.doesNotMatch(rollBackLog('0'), /^systemctl restart layerholm-gateway$/m);
});
