// k13b-01: freshclam fetches signatures only when somebody needs the scanner. install.sh runs its virus scanner section with stubs;
// apt-get behaves like the Debian package (it starts the service by itself unless the unit is masked). The notes of the app come from
// lib/backup/virus-scan.js on a simulated Debian (platform, files and programs replaced).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import '../legacy/alias-file.mjs';
import { SCRIPT, slash, environment, run, SKIP } from './install-gateway.helpers.mjs';

const C0 = SCRIPT.indexOf('# ---- Virus scanner --');
const C1 = SCRIPT.indexOf('# ---- End virus scanner');
const SECTION = SCRIPT.slice(C0, C1 < 0 ? C0 : C1);

/**
 * Run the virus scanner step of install.sh.
 * @param {{ env?: Record<string, string>, present?: boolean, gatewayEnv?: string, running?: boolean }} o present: package installed before
 * @returns {{ active: boolean, enabled: boolean, started: boolean, out: string }} state of clamav-freshclam afterwards
 */
function install({ env = {}, present = false, gatewayEnv, running = false } = {}) {
  const u = environment();
  /** Path of a marker file the simulated commands leave. @param {string} name @returns {string} */
  const flag = (name) => slash(path.join(u.w, name));
  if (gatewayEnv) { fs.mkdirSync(u.pdir, { recursive: true }); fs.writeFileSync(path.join(u.pdir, 'gateway.env'), gatewayEnv); }
  if (running) for (const f of ['active', 'enabled']) fs.writeFileSync(path.join(u.w, f), '');
  const stubs = `W='${slash(u.w)}'
command() { if [ "\${2:-}" = freshclam ]; then return ${present ? 0 : 1}; fi; builtin command "$@"; }
systemctl() { case "$1" in
  mask) case "$3" in *once.timer) : > "$W/timer-masked" ;; *) : > "$W/masked" ;; esac ;;
  unmask) case "$3" in *once.timer) rm -f "$W/timer-masked" ;; *) rm -f "$W/masked" ;; esac ;;
  enable) [ ! -f "$W/masked" ] || return 1; : > "$W/enabled"; : > "$W/active" ;;
  disable) case "$3" in *once.timer) rm -f "$W/timer" ;; *) rm -f "$W/enabled" "$W/active" ;; esac ;;
esac; }
apt-get() { ${present ? ':' : '[ -f "$W/masked" ] || { : > "$W/enabled"; : > "$W/active"; : > "$W/started"; }; '
  + ': > "$W/timer"; [ -f "$W/timer-masked" ] || : > "$W/started"'}; }
`;
  const r = run(u, `${stubs}${SECTION}\nclamav_install`, env);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(flag('masked')) && !fs.existsSync(flag('timer-masked')), 'no unit stays masked');
  return { timer: fs.existsSync(flag('timer')), active: fs.existsSync(flag('active')), enabled: fs.existsSync(flag('enabled')),
    started: fs.existsSync(flag('started')), out: r.stdout };
}

test('new installation without gateway: freshclam never runs, not even through the package, and stays disabled', SKIP, () => {
  const r = install();
  assert.deepEqual([r.started, r.active, r.enabled, r.timer], [false, false, false, false], 'neither the service nor the daily timer of Debian 13');
  assert.match(r.out, /systemctl enable --now clamav-freshclam/);
});

test('WITH_GATEWAY=1, WITH_CLAMD=1 and a gateway that is on: freshclam runs', SKIP, () => {
  for (const o of [{ env: { WITH_GATEWAY: '1' } }, { env: { WITH_CLAMD: '1' } }, { gatewayEnv: 'GATEWAY_ENABLED=1\n', present: true }]) {
    const r = install(o);
    assert.deepEqual([r.active, r.enabled], [true, true], JSON.stringify(o));
  }
});

test('a gateway that is off or skipped does not start it', SKIP, () => {
  for (const o of [{ gatewayEnv: 'GATEWAY_ENABLED=0\n' }, { env: { WITH_GATEWAY: '1', NO_GATEWAY: '1' } }]) assert.equal(install(o).active, false);
});

test('a package that was there before is neither switched off nor switched on', SKIP, () => {
  assert.equal(install({ present: true, running: true }).active, true);
  assert.equal(install({ present: true }).active, false);
});

// source guard: a systemd unit file, systemd itself does not run here
test('switching the gateway on later starts freshclam: the service file wants it', () => {
  const unit = fs.readFileSync(new URL('../../layerholm/gateway/layerholm-gateway.service', import.meta.url), 'utf8');
  assert.match(unit, /^\[Unit\][^[]*^Wants=clamav-freshclam\.service\r?$/m);
});

/** A process that answers like systemctl and clamscan on the simulated Debian. @param {string} active state of the service */
const fakeSpawn = (active) => (cmd, args) => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(), stderr: new EventEmitter(),
    /** The scan ends on its own, nothing to stop. */
    kill() {},
  });
  const out = cmd === 'systemctl' ? `${active}\n` : args.includes('clamdscan') ? '' : 'ClamAV 1.0.7';
  setImmediate(() => { child.stdout.emit('data', out); child.emit('close', args.includes('clamdscan') ? 1 : 0); });
  return child;
};

/**
 * Note of the status line and of a scan on a Debian without signatures.
 * @param {string} active state of clamav-freshclam
 */
async function notesWithoutSignatures(active) {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'linux' });
  mock.method(childProcess, 'spawn', fakeSpawn(active));
  mock.method(fs, 'existsSync', (p) => /clamav/.test(String(p)));
  mock.method(fs, 'readdirSync', () => []);
  syncBuiltinESMExports();
  try {
    const { createVirusScan } = await import('../../layerholm/lib/backup/virus-scan.js');
    const scanner = createVirusScan({ DATA_DIR: 'data' });
    const detail = (await scanner.scan('file.stl')).detail;
    while (!scanner.info().engine) await new Promise((r) => { setImmediate(r); });
    return { detail, note: String(scanner.info().note) };
  } finally { mock.restoreAll(); syncBuiltinESMExports(); Object.defineProperty(process, 'platform', platform); }
}

test('app without signatures on Linux: a stopped service is named with its command, a running one is still loading', async () => {
  const off = await notesWithoutSignatures('inactive');
  for (const text of [off.note, off.detail]) assert.match(text, /sudo systemctl enable --now clamav-freshclam/);
  const on = await notesWithoutSignatures('active');
  assert.equal(on.note, 'freshclam lädt die Signaturen noch …');
  assert.doesNotMatch(on.detail, /systemctl/);
});
