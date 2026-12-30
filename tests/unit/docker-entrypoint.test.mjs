// M5: Docker entrypoint starts the guest gateway as a second process (custom user, /data/pforte 700, key for the app).
// The functions from docker-entrypoint.sh run here with stubs (su-exec, chown, chmod, install); the gateway itself really starts under
// node --permission. A real container was NOT tested (there is no Docker on this machine or the Proxmox host).
// Counter-checks: GATEWAY_ENABLED evaluation without the check for server.js -> test "Schalter" red; chmod 700 removed -> test "Ordner" red;
// find without -prune -> test "Start als root" red.
// Usage: node --test tests/unit/   (skipped without bash)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SCRIPT, SKIP, GATEWAY, slash, read, environment, run } from './docker-entrypoint.helpers.mjs';
import { fixedPort } from '../helpers.mjs';

test('Schalter: aus ohne Angabe; an per Umgebung, per Add-on-Option, per GATEWAY_ONLY; aus ohne Pforten-Programm', SKIP, () => {
  const u = environment();
  /**
   * GATEWAY_ENABLED after evaluating the environment.
   * @param {NodeJS.ProcessEnv} env
   * @returns {any}
   */
  function value(env) { return run(u, 'echo "ENABLED=$GATEWAY_ENABLED"', env).stdout.match(/ENABLED=(\d)/)?.[1]; }
  assert.equal(value({ GATEWAY_ENABLED: '' }), '0');
  assert.equal(value({ GATEWAY_ENABLED: '1' }), '1');
  assert.equal(value({ GATEWAY_ENABLED: '0' }), '0');
  assert.equal(value({ GATEWAY_ONLY: '1' }), '1');
  assert.equal(value({ GATEWAY_ENABLED: '1', GATEWAY_PROG: slash(u.tmp) }), '0', 'ohne server.js im Abbild bleibt sie aus');
  fs.writeFileSync(path.join(u.tmp, "options.json"), '{"guest_gateway": true}');
  assert.equal(value({ GATEWAY_ENABLED: "" }), "1", "neue Add-on-Option guest_gateway");
});

test('Ordner: /data/gateway wird 700, gehört dem Benutzer pforte, der Schlüssel entsteht einmal und bleibt', SKIP, () => {
  const u = environment();
  const r = run(u, 'gateway_prepare', { GATEWAY_ENABLED: '1' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const log = read(u.log);
  assert.match(log, /chmod 700 .*data\/gateway/);
  assert.match(log, /chown -h gateway:gateway .*data\/gateway/);
  const key = path.join(u.data, 'gateway', 'sync-key.json');
  assert.ok(fs.existsSync(key), 'Schlüssel fehlt');
  const before = read(key);
  assert.equal(run(u, 'gateway_prepare', { GATEWAY_ENABLED: '1' }).status, 0);
  assert.equal(read(key), before, 'ein vorhandener Schlüssel wird nie neu erzeugt');
});

test('App-Seite: Datenordner 751, oberste Ebene ohne Rechte für andere (pforte und Druckdateien ausgenommen), Schlüsselkopie, Adresse', SKIP, () => {
  const u = environment();
  fs.writeFileSync(path.join(u.data, 'layerholm.db'), 'x');
  fs.mkdirSync(path.join(u.data, 'backups'));
  fs.mkdirSync(path.join(u.data, 'printfiles'));
  fs.mkdirSync(path.join(u.data, 'gateway'));
  fs.writeFileSync(path.join(u.data, 'gateway', 'sync-key.json'), '{"version":1}');
  const r = run(u, 'gateway_app_side\necho "URL=$GATEWAY_URL"\necho "SCHL=$GATEWAY_KEY_FILE"', { GATEWAY_ENABLED: '1' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const log = read(u.log);
  assert.match(log, /chmod 751 /);
  assert.match(log, /chmod o-rwx .*layerholm\.db/);
  assert.match(log, /chmod o-rwx .*backups/);
  assert.doesNotMatch(log, /chmod o-rwx [^\n]*data\/gateway(\s|$)/, 'der Ordner der Pforte bleibt 700 und wird hier nicht angefasst');
  assert.doesNotMatch(log, /chmod o-rwx [^\n]*printfiles/, 'der Druckdateien-Ordner bleibt für Samba offen');
  assert.equal(read(path.join(u.data, 'gateway-key.json')), '{"version":1}');
  assert.match(r.stdout, /URL=http:\/\/127\.0\.0\.1:3101/);
  assert.match(r.stdout, /SCHL=.*gateway-key\.json/);
});

/**
 * Practice environment for a whole start as root: id answers for root and the app user, find ignores the owner test (there is no such user here),
 * the gateway process is not started, node records its arguments and environment instead.
 */
function rootEnvironment() {
  const u = environment();
  const record = slash(path.join(u.tmp, 'gateway'));
  const stubs = {
    id: 'case "$*" in -u) echo 0 ;; "-u layerholm"|"-g layerholm") echo 1000 ;; "-gn layerholm") echo layerholm ;; esac',
    find: 'a=()\nwhile [ $# -gt 0 ]; do case "$1" in -user|-group) a+=(-name __nobody__); shift 2 ;; *) a+=("$1"); shift ;; esac; done\nexec /usr/bin/find "${a[@]}"',
    node: `case "$*" in *server.js) printf '%s\\n' "$@" > '${record}.args'; env > '${record}.env'; exit 0 ;; esac\nexec '${slash(process.execPath)}' "$@"`,
  };
  for (const [n, k] of Object.entries(stubs)) fs.writeFileSync(path.join(u.bin, n), `#!/bin/bash\n${k}\n`, { mode: 0o755 });
  const script = path.join(u.tmp, 'entrypoint.sh');
  fs.writeFileSync(script, SCRIPT);
  /**
   * Run the whole entrypoint script.
   * @param {string[]} command what the container would start as the app
   * @param {Record<string, string>} extra environment
   */
  const start = (command, extra) => spawnSync('bash', [script, ...command], { encoding: 'utf8', timeout: 300000, env: { ...process.env,
    PATH: [u.bin, process.env.PATH].join(path.delimiter), DATA_DIR: slash(u.data), PRINTFILES_DIR: `${slash(u.data)}/printfiles`, NODE_OPTIONS: '',
    GATEWAY_PROG: slash(GATEWAY), OPTIONS_JSON: slash(path.join(u.tmp, 'options.json')), PUID: '1000', PGID: '1000', ...extra } });
  return { ...u, start, record };
}

test('Start als root: Besitz geht an die App, der Pforten-Ordner bleibt außen vor, die App startet mit umask 027, die Pforte ohne Geheimnisse', SKIP, () => {
  const u = rootEnvironment();
  for (const f of ['layerholm.db', 'sub/deep/x', 'gateway/secret']) {
    fs.mkdirSync(path.dirname(path.join(u.data, f)), { recursive: true });
    fs.writeFileSync(path.join(u.data, f), 'x');
  }
  const app = `umask > "$DATA_DIR/umask"; i=0; while [ ! -s '${u.record}.env' ] && [ $i -lt 300 ]; do sleep 0.1; i=$((i+1)); done`;
  const r = u.start(['sh', '-c', app], { GATEWAY_ENABLED: '1', APP_PASSWORD: 'secret', SUPERVISOR_TOKEN: 'secret', HA_OPTIONS_MIGRATION: slash(path.join(u.tmp, 'none')) });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const owned = read(u.log).split('\n').filter((l) => l.startsWith('chown -h layerholm:layerholm '));
  assert.ok(owned.some((l) => l.includes('/layerholm.db') && l.includes('/sub/deep/x')), owned.join('\n'));
  assert.ok(!owned.some((l) => l.includes('/gateway/') || /\/data\/gateway( |$)/.test(l)), `the gateway folder stays with its user: ${owned.join('\n')}`);
  assert.equal(read(path.join(u.data, 'umask')).trim(), '0027');
  const args = read(`${u.record}.args`), env = read(`${u.record}.env`);
  const dir = `${slash(u.data)}/gateway`;
  for (const a of ['--permission', `--allow-fs-read=${slash(GATEWAY)}`, `--allow-fs-read=${dir}`, `--allow-fs-write=${dir}`]) {
    assert.ok(args.split('\n').includes(a), `${a} missing in ${args}`);
  }
  assert.doesNotMatch(env, /^(APP_PASSWORD|SUPERVISOR_TOKEN)=/m, 'the secrets of the app do not reach the gateway');
});

test('Start als root mit GATEWAY_ONLY=1: nur die Pforte, die Daten der App werden nicht angefasst', SKIP, () => {
  const u = rootEnvironment();
  fs.writeFileSync(path.join(u.data, 'layerholm.db'), 'x');
  const r = u.start(['sh', '-c', 'echo APP-STARTED'], { GATEWAY_ONLY: '1', APP_PASSWORD: 'secret' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(r.stdout, /APP-STARTED/);
  assert.ok(fs.existsSync(`${u.record}.args`), 'the gateway was started');
  assert.doesNotMatch(read(u.log), /layerholm/, 'no chown or chmod for the app user');
  assert.doesNotMatch(read(`${u.record}.env`), /^APP_PASSWORD=/m);
});

/** Stand-in for the app: ends with code 7 once the gateway listens (a slow start on a busy machine needs no fixed lifetime) */
const APP_STUB = (/** @type {number} */ port) => `const net=require('net');const t=()=>{const s=net.connect(${port},'127.0.0.1',`
  + `()=>{s.end();setTimeout(()=>process.exit(7),1000)});` // the stand-in lives on for a moment after the gateway listens
  + `s.on('error',()=>setTimeout(t,100))};t();setTimeout(()=>process.exit(7),40000)`; // retry pause and upper limit of the stand-in

test('Zweiter Prozess: App und Pforte laufen nebeneinander, die Pforte läuft unter --permission, mit der App endet auch sie', SKIP, async () => {
  const u = environment();
  const [port, syncPort] = [await fixedPort(), await fixedPort()];
  const invoke = `app_with_gateway node -e "${APP_STUB(port)}"`;
  const r = run(u, invoke, { GATEWAY_ENABLED: '1', GATEWAY_PORT: String(port), GATEWAY_SYNC_PORT: String(syncPort), GATEWAY_HOST: '127.0.0.1' });
  assert.equal(r.status, 7, `Rückgabewert der App wird durchgereicht\n${r.stderr}${r.stdout}`);
  assert.match(r.stdout, new RegExp(`Gast-Zugang läuft: Gäste-Port ${port}`), r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(u.data, 'gateway-key.json')), 'die App bekommt ihre Schlüsselkopie');
  assert.ok(fs.existsSync(path.join(u.data, 'gateway', 'separation.json')), 'der Selbsttest der Trennung lief');
});

// source guard: Dockerfiles, add-on config and compose file are read by Docker and Home Assistant, which do not run here
test('Abbild und Add-on: Benutzer gateway, Programm kopiert, Port 3100 aus, Option guest_gateway standardmäßig aus', () => {
  /**
   * Read a file of the project.
   * @param {string} p
   * @returns {any}
   */
  function readFile(p) { return read(fileURLToPath(new URL(`../../${p}`, import.meta.url))).replace(/\r\n/g, '\n'); }
  for (const d of ['layerholm/Dockerfile', 'homeassistant/layerholm/Dockerfile']) {
    assert.match(readFile(d), /adduser -S -u 10100 -G gateway -H -h \/data\/gateway gateway/, `${d}: Benutzer pforte`);
  }
  assert.match(readFile('layerholm/Dockerfile'), /^COPY gateway \.\/gateway$/m);
  const cfg = readFile('homeassistant/layerholm/config.yaml');
  assert.match(cfg, /^ {2}3100\/tcp: null$/m, 'der Gäste-Port ist ab Werk nicht veröffentlicht');
  assert.match(cfg, /^ {2}guest_gateway: false$/m);
  assert.match(cfg, /^ {2}guest_gateway: bool$/m);
  assert.doesNotMatch(cfg, /^ {2}\w+: bool\?$/m, 'old option names are not in the schema; options-migration.js carries their values over (tests/unit/ha-options-legacy.test.mjs)');
  assert.match(readFile('layerholm/docker-compose.yml'), /^ {2}# guest-gateway:$/m, 'zweiter Container als auskommentiertes Beispiel');
  assert.match(readFile('layerholm/docker-compose.yml'), /GATEWAY_ONLY: "1"/);
});

// Security: root reads only ordinary files from the gateway folder; a missing key stops only the gateway, not the app.
// Counter-check: without the link check in gateway_app_side the copy is made from the link; without "return 1" in gateway_prepare the app does not start.
test('Link als Schlüssel: keine Kopie für die App, die Pforte startet nicht (gateway_prepare meldet 1)', SKIP, (t) => {
  const u = environment();
  const p = path.join(u.data, 'gateway');
  fs.mkdirSync(p);
  const target = path.join(u.tmp, 'foreign.json');
  fs.writeFileSync(target, 'GEHEIM');
  try { fs.symlinkSync(target, path.join(p, 'sync-key.json'), 'file'); } catch (e) { t.skip(`keine Links: ${/** @type {any} */ (e).code}`); return; }
  const r = run(u, 'gateway_app_side\nif gateway_prepare; then echo VORB=0; else echo VORB=1; fi', { GATEWAY_ENABLED: '1' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(!fs.existsSync(path.join(u.data, 'gateway-key.json')), 'keine Kopie aus einem Link');
  assert.match(r.stdout, /VORB=1/);
});

test('Schlüssel nicht anlegbar: gateway_prepare meldet 1 statt die App zu stoppen; die App startet ohne Pforte', SKIP, () => {
  const u = environment();
  fs.writeFileSync(path.join(u.bin, 'su-exec'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const r = run(u, 'gateway_prepare || echo ABGEBROCHEN=nur-pforte\necho WEITER', { GATEWAY_ENABLED: '1' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Schlüssel des Gast-Zugangs nicht anlegbar/);
  assert.match(r.stdout, /ABGEBROCHEN=nur-pforte[\s\S]*WEITER/);
  fs.writeFileSync(path.join(u.bin, 'su-exec'), '#!/bin/sh\n[ "$1" = gateway ] && exit 1\nshift\nexec "$@"\n', { mode: 0o755 });
  const whole = run(u, "app_with_gateway sh -c 'echo APP-STARTED'", { GATEWAY_ENABLED: '1' });
  assert.equal(whole.status, 0, whole.stderr + whole.stdout);
  assert.match(whole.stdout, /Der Gast-Zugang startet nicht; die App läuft ohne ihn\.[\s\S]*APP-STARTED/);
});

test('PRINTFILES_PRIVATE=1 locks every print folder, with and without gateway; without it they stay open', SKIP, () => {
  const block = SCRIPT.slice(SCRIPT.indexOf('  MODE_PRINT=777;'), SCRIPT.indexOf('  [ "$GATEWAY_ENABLED" = 1 ] && app_with_gateway'));
  for (const [gateway, locked] of [['0', '1'], ['1', '1'], ['0', ''], ['1', '']]) {
    const u = environment();
    for (const d of ['Drucke', 'Warteschlange', 'Bibliothek']) fs.mkdirSync(path.join(u.data, 'printfiles', d), { recursive: true });
    const r = run(u, block, { GATEWAY_ENABLED: gateway, PRINTFILES_PRIVATE: locked });
    assert.equal(r.status, 0, r.stderr);
    const calls = read(u.log).split('\n').filter((l) => l.startsWith('chmod '));
    const mode = locked ? '770' : '777';
    for (const d of ['Drucke', 'Warteschlange', 'Bibliothek']) {
      assert.ok(calls.some((l) => l.startsWith(`chmod ${mode} `) && l.endsWith(`/${d}`)), `${gateway}${locked} ${d} ${calls}`);
    }
    assert.ok(calls.some((l) => l.startsWith(`chmod ${locked ? '770' : '775'} `) && l.endsWith('/printfiles')), `${gateway}${locked} top`);
  }
});

test('Druckdateien-Ordner: Warnung, wenn der Benutzer pforte dort schreiben kann', SKIP, () => {
  const u = environment();
  fs.mkdirSync(path.join(u.data, 'printfiles', 'Warteschlange'), { recursive: true });
  const r = run(u, 'gateway_printfiles_warning', { GATEWAY_ENABLED: '1' });
  assert.match(r.stdout, /Der Benutzer gateway kann in .*Warteschlange schreiben/);
  fs.writeFileSync(path.join(u.bin, 'su-exec'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.doesNotMatch(run(u, 'gateway_printfiles_warning', { GATEWAY_ENABLED: '1' }).stdout, /Warnung/, 'gesperrt: keine Warnung');
});

test('GATEWAY_ONLY: der Selbsttest prüft nicht /data (dort liegt nur der Ordner der Pforte) – ohne GATEWAY_APP_DATA bleibt die Prüfliste leer', SKIP, () => {
  const u = environment();
  fs.writeFileSync(path.join(u.bin, 'su-exec'), '#!/bin/sh\nshift\necho "ARGS $*"\n', { mode: 0o755 });
  assert.match(run(u, 'gateway_selftest', { GATEWAY_ONLY: '1', GATEWAY_ENABLED: '1' }).stdout, /GATEWAY_APP_DATA= /);
  assert.match(run(u, 'gateway_selftest', { GATEWAY_ENABLED: '1' }).stdout, /GATEWAY_APP_DATA=\S+/);
});

// D7 (a11c-3): the environment cannot be set in the Home Assistant add-on; there the option printfiles_private applies (off by default) and is passed on to the app.
// Counter-check: delete the entrypoint block for the app-only print inbox in the entrypoint -> test "Option" red;
// without "export" -> the app does not see the switch (test "exportiert" red).
test('Add-on-Option printfiles_private: aus ohne Angabe, an per Option, Umgebung geht vor, die App bekommt den Schalter (exportiert)', SKIP, () => {
  const u = environment();
  /**
   * Value of PRINTFILES_PRIVATE in a child process (as the app sees it).
   * @param {NodeJS.ProcessEnv} env
   * @returns {string}
   */
  function inChild(env) { return (run(u, 'sh -c \'echo "P=${PRINTFILES_PRIVATE:-}"\'', env).stdout.match(/P=(.*)/)?.[1] ?? '?').trim(); }
  const out = { PRINTFILES_PRIVATE: '' };
  assert.equal(inChild(out), '', 'ohne Datei und ohne Umgebung: nicht gesetzt (777 bleibt)');
  fs.writeFileSync(path.join(u.tmp, 'options.json'), '{"printfiles_private": false}');
  assert.equal(inChild(out), '');
  fs.writeFileSync(path.join(u.tmp, 'options.json'), '{"printfiles_private": true}');
  assert.equal(inChild(out), '1', 'Option an: die App sieht PRINTFILES_PRIVATE=1');
  assert.equal(inChild({ PRINTFILES_PRIVATE: '0' }), '0', 'eine gesetzte Umgebung geht vor');
  fs.writeFileSync(path.join(u.tmp, 'options.json'), 'broken');
  assert.equal(inChild(out), '', 'kaputte Datei: aus');
});

// source guard: Home Assistant reads the add-on options and schema from config.yaml and does not run here
test('Add-on: Option printfiles_private steht in options und schema, ab Werk aus; die alte Option ist nicht mehr im Schema', () => {
  const cfg = read(fileURLToPath(new URL('../../homeassistant/layerholm/config.yaml', import.meta.url))).replace(/\r\n/g, '\n');
  assert.match(cfg, /^ {2}printfiles_private: false$/m);
  assert.match(cfg, /^ {2}printfiles_private: bool$/m);
  assert.doesNotMatch(cfg, /^ {2}\w+: bool\?$/m, 'no optional old option in the schema (their values are carried over by options-migration.js)');
});

// D4 (a11a-5): Both images (Docker and add-on) tell the gateway that it runs under Docker; there a guest counts as "outside" by default.
test('Abbilder und Entrypoint setzen GATEWAY_DOCKER=1; die Compose-Datei nennt GATEWAY_INNER_NETWORKS', SKIP, () => {
  // source guard: Docker reads the ENV line of both Dockerfiles; no Docker here
  for (const d of ['layerholm/Dockerfile', 'homeassistant/layerholm/Dockerfile']) {
    assert.match(read(fileURLToPath(new URL(`../../${d}`, import.meta.url))).replace(/\r\n/g, '\n'), /^ {4}GATEWAY_DOCKER=1$/m, `${d}: GATEWAY_DOCKER=1 in ENV`);
  }
  // source guard: the compose file names the setting for the operator; Docker does not run here
  assert.match(read(fileURLToPath(new URL('../../layerholm/docker-compose.yml', import.meta.url))), /GATEWAY_INNER_NETWORKS/);
  // the entrypoint sets it itself if it is missing (the gateway cannot read /.dockerenv under --permission); 0 stays 0
  const u = environment();
  /** @param {NodeJS.ProcessEnv} env */
  const value = (env) => run(u, 'echo "D=$GATEWAY_DOCKER"', env).stdout.match(/D=(.*)/)?.[1]?.trim();
  assert.equal(value({ GATEWAY_DOCKER: '' }), '1');
  assert.equal(value({ GATEWAY_DOCKER: '0' }), '0');
});


// rel-ha: an existing key is the normal case on every start; --create-key then ends with an error (file is never overwritten), that does not belong in the log.
// Counter-check: without 2>&1 after >/dev/null in the entrypoint the "start failed: key file already exists" message is in the log, the test is red.
test('Start mit vorhandenem Schlüssel: keine Fehlerzeile „Schlüsseldatei gibt es schon“ im Protokoll', SKIP, () => {
  const u = environment();
  const dir = path.join(u.data, 'gateway');
  fs.mkdirSync(dir, { recursive: true });
  const r1 = run(u, 'gateway_prepare', { GATEWAY_ENABLED: '1' });
  assert.equal(r1.status, 0, r1.stderr + r1.stdout);
  assert.ok(fs.existsSync(path.join(dir, 'sync-key.json')), 'erster Start legt den Schlüssel an');
  const before = read(path.join(dir, 'sync-key.json'));
  const r2 = run(u, 'gateway_prepare', { GATEWAY_ENABLED: '1' });
  assert.equal(r2.status, 0, r2.stderr + r2.stdout);
  assert.doesNotMatch(r2.stderr + r2.stdout, /gibt es schon|Start fehlgeschlagen/);
  assert.equal(read(path.join(dir, 'sync-key.json')), before, 'der Schlüssel bleibt, wie er ist');
});
