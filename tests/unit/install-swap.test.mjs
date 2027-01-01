// Unit test: install.sh only swaps the program files once the new version has been copied completely (audit run 9, BT9d-06),
// and rolls back if the new version does not run after startup (audit run 10, BT10-01, BT10-03, BT10-05).
// The blocks are read from install.sh and run with stubs (systemctl, mv) in a temp folder. In the rollback tests the health
// check is replaced by a real start of the version (node server.js, /health), so the case
// "version without required module" (test container, 08.12.: lib/auth/encryption.js was missing, 120 restarts, nothing rolled back) really plays out.
// Counter-check BT9d-06 (864c4da): incomplete source -> lib is missing afterwards, service stays stopped.
// Counter-check BT10-01 (1fa2b65): INSTALL_SH=<old install.sh> -> this test is red (start check missing); the test
// "alter Stand" below shows the same picture reproduced: restart, .alt gone, broken version stays in place.
// Round 2 (D2): running the same version twice leaves .vorige in place (bt2d2-01), a crash only after some seconds is noticed (bt2d2-02, counter-check:
// healthy() with "twice 3 s apart" -> test "stirbt nach 5 s" red), a discarded version stays as .fehlgeschlagen and the old
// service file comes back (j2d2-9), --rollback reads HOST (j2d2-10), the remains of an aborted update are never deleted and an
// abort signal rolls back (a2bd2-8).
// Usage: node --test tests/unit/   (skipped without bash)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import '../legacy/alias-file.mjs';

import { SCRIPT, BLOCK, REGION, BASH, CURL, bashText, startServer, slash, serverJs, versionCreate, run, bashRun, content, versionFrom } from './install-swap.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

test('BT9d-06: normaler Lauf tauscht alles gegen die neue Fassung, keine Reste', { skip: !BASH && 'kein bash' }, () => {
  const r = run({});
  assert.equal(r.status, 0, r.outText);
  for (const t of ['server.js', 'lib', 'public', 'ai', 'shared', 'legacy', 'VERSION']) assert.equal(content(r.app, t), 'new', t);
  assert.ok(!fs.existsSync(`${r.app}.new`), 'keine .neu-Reste');
  assert.ok(fs.existsSync(`${r.app}.old`), 'vorige Fassung bleibt bis nach dem Start (BT9e-01)');
  assert.match(r.log, /stop layerholm/);
});

test('BT9d-06: Quelle unvollständig → Abbruch vor dem Anhalten, alte Fassung bleibt ganz', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ lacksIt: 'lib' });
  assert.notEqual(r.status, 0);
  for (const t of ['server.js', 'lib', 'public', 'ai', 'shared', 'legacy']) assert.equal(content(r.app, t), 'old', t);
  assert.equal(r.log, '', 'Dienst nicht angehalten');
  assert.match(r.outText, /fehlt\. Update abgebrochen/);
});

test('AGPL: Paket ohne NOTICE wird nicht eingespielt, die alte Fassung bleibt', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ lacksIt: 'NOTICE' });
  assert.equal(r.status, 1, r.outText);
  assert.match(r.outText, /NOTICE fehlt/);
  assert.equal(content(r.app, 'server.js'), 'old');
  assert.ok(!/stop layerholm/.test(r.log), 'der Dienst wurde nicht angehalten');
});

test('AGPL: Update von einer Fassung ohne NOTICE (bis v2026.12.29) und Rückroll nach einem Fehler', { skip: !BASH && 'kein bash' }, () => {
  const tmp = tempDir('lh-notice-swap-');
  const src = path.join(tmp, 'src'), app = path.join(tmp, 'app');
  versionCreate(src, 'new', false, false);
  versionCreate(app, 'old', false, false);
  fs.rmSync(path.join(app, 'NOTICE'));
  const updated = bashRun({}, tmp, src, app);
  assert.equal(updated.status, 0, updated.outText);
  assert.equal(content(app, 'NOTICE'), 'new');
  assert.equal(content(app, 'server.js'), 'new');
  assert.ok(!fs.existsSync(path.join(`${app}.old`, 'NOTICE')), 'die alte Fassung hatte keine');
});

test('BT9d-06: Tausch scheitert → alte Fassung zurück und Dienst gestartet', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ swapFails: true });
  assert.notEqual(r.status, 0);
  for (const t of ['server.js', 'lib', 'public', 'ai', 'shared', 'legacy']) assert.equal(content(r.app, t), 'old', t);
  assert.match(r.log, /stop layerholm\nstart layerholm/);
});

test('BT9e-01 / bt3d3-03: Fehler nach dem Tausch (Samba, apt) → Start-Prüfung läuft trotzdem; gesunde Fassung bleibt, rc ≠ 0', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ real: true, errorAfter: true });
  assert.notEqual(r.status, 0, 'das Skript meldet seinen Fehler weiter');
  assert.equal(versionFrom(r.app), 'new');
  assert.match(r.log, /stop layerholm\n(?:.*\n)*restart layerholm/, 'Dienst wird gestartet');
  assert.ok(!fs.existsSync(`${r.app}.old`), '.alt ist nach bestandener Prüfung aufgeräumt');
  assert.equal(versionFrom(`${r.app}.previous`), 'old', '.vorige zeigt auf die bisherige Fassung (--rollback springt nicht zwei Fassungen)');
  assert.match(r.outText, /Skript brach ab/);
});

test('bt3d3-03: scheitert nach dem Tausch noch etwas und die neue Fassung startet nicht → Rückroll auf die bisherige', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ real: true, freshWithoutModule: true, errorAfter: true });
  assert.notEqual(r.status, 0);
  assert.equal(versionFrom(r.app), 'old', 'die ungeprüft gestartete neue Fassung bleibt nicht stehen');
  assert.ok(!fs.existsSync(`${r.app}.old`));
  assert.equal(versionFrom(`${r.app}.failed`), 'new');
  assert.match(r.outText, /FEHLER: Die neue Fassung läuft nach \d+ s nicht/);
});

test('bt3d3-03: Abbruchsignal-Rückroll löst die Prüfung im EXIT-Handler nicht ein zweites Mal aus', { skip: !BASH && 'kein bash' }, () => {
  const tmp = tempDir('lh-install-');
  const head = `set -euo pipefail\nAPP_DIR='${slash(tmp)}/app'; OLD_DIR="$APP_DIR.old"; NAME=layerholm\nsystemctl() { :; }\n${REGION}\n`
    + "healthy_target_read() { echo CHECKED-AGAIN; }; after_start() { :; }; HEALTH_PORT=3000\ntrap end_check EXIT\nUPDATE_RUNNING=1\n";
  const env = { ...process.env, UPDATE_LOG: path.join(tmp, 'u.log') };
  assert.match(bashText(`${head}false`, env).stdout, /CHECKED-AGAIN/, 'control: an abort without signal is checked at the end');
  const r = bashText(`${head}abort_rollback`, env);
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stdout, /CHECKED-AGAIN/);
});

test('D2 bt2d2-01/a2bd2-8: Rest einer abgebrochenen Aktualisierung (.alt) wird zurückgeholt statt gelöscht und bleibt die vorige Fassung', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ real: true, oldRest: true, start: 'new' });
  assert.equal(r.status, 0, r.outText);
  assert.equal(versionFrom(r.app), 'new');
  // "rest" was the last good version: it becomes the starting point, after success it is .vorige - not the half-done "old"
  assert.equal(versionFrom(`${r.app}.previous`), 'rest');
  assert.match(r.outText, /Rest eines abgebrochenen Updates/);
});

test('D2 a2bd2-8: Abbruchsignal während der Probe → bisherige Fassung zurück, Rückgabewert 1', { skip: !BASH && 'kein bash' }, () => {
  const signalled = run({ real: true, start: 'new', signal: true });
  assert.equal(signalled.status, 1, `a signal during the start check of the new version\n${signalled.outText}`);
  assert.equal(versionFrom(signalled.app), 'old');
  assert.match(signalled.outText, /ABBRUCH während des Updates/);
  const tmp = tempDir('lh-install-');
  const app = path.join(tmp, 'app');
  versionCreate(app, 'new', true, false); versionCreate(`${app}.old`, 'old', true, false);
  const head = `set -euo pipefail\nAPP_DIR='${slash(app)}'; DATA_DIR='${slash(tmp)}'; NAME=layerholm\nsystemctl() { :; }\n`;
  const v = bashText(`${head}${REGION}\nUPDATE_RUNNING=1\nabort_rollback`, { ...process.env, UPDATE_LOG: path.join(tmp, 'u.log') });
  assert.equal(v.status, 1);
  assert.equal(versionFrom(app), 'old');
  assert.ok(!fs.existsSync(`${app}.old`));
  // without a running update (UPDATE_RUNNING=0) the handler does nothing
  versionCreate(`${app}.old`, 'old', true, false);
  fs.writeFileSync(path.join(app, 'server.js'), serverJs('new2', false));
  bashText(`${head}${REGION}\nabort_rollback`, process.env);
  assert.equal(versionFrom(app), 'new2');
});

/**
 * Reads port and address of the start check (healthy_target_read) from a settings file with the given content.
 * @param {string} content Content of /etc/default/layerholm
 * @returns {string} "Adresse:Port"
 */
function target(contentBuffer) {
  const env = path.join(tempDir('lh-install-'), 'env');
  fs.writeFileSync(env, contentBuffer);
  const head = `set -euo pipefail\nAPP_DIR=/x; NAME=layerholm; DATA_DIR=/x; ENV_FILE='${slash(env)}'`;
  return bashText(`${head}\n${REGION}\nhealthy_target_read\necho "$HEALTH_HOST:$HEALTH_PORT"`).stdout.trim();
}

test('D2 j2d2-10: --rollback liest HOST aus der Einstellungsdatei; 0.0.0.0 und leer → 127.0.0.1', { skip: !BASH && 'kein bash' }, () => {
  const from = SCRIPT.indexOf('if [ "${1:-}" = "--rollback" ]');
  const branch = SCRIPT.slice(from, SCRIPT.indexOf('\nfi\n', from) + 4);
  const stubs = 'healthy_target_read() { HEALTH_PORT=4321; }; restore_previous() { echo "port=$1"; }';
  assert.equal(bashText(`set -- --rollback --yes\n${stubs}\n${branch}`).stdout.trim(), 'port=4321', '--rollback reads the address before it goes back');
  assert.equal(target('PORT=3100\nHOST=192.168.1.5\n'), '192.168.1.5:3100');
  assert.equal(target('PORT=3100\nHOST=0.0.0.0\n'), '127.0.0.1:3100');
  assert.equal(target('PORT=3100\n'), '127.0.0.1:3100');
});

// ---- Run 3 (update/installation) -------------------------------------------------------------------------------------------------

test('bt3d3-02: .alt liegt noch da und die Vorprobe der neuen Fassung scheitert → Dienst läuft danach wieder, Meldung stimmt', { skip: !CURL && 'kein bash/curl' }, () => {
  const r = run({ real: true, freshWithoutModule: true, oldRest: true, probe: true, start: 'new' });
  assert.notEqual(r.status, 0);
  assert.equal(versionFrom(r.app), 'rest', 'die letzte gute Fassung ist zurückgeholt');
  assert.match(r.outText, /Die neue Fassung startet nicht. Update abgebrochen/);
  // The service was stopped for the restore; it must have been started again afterwards
  assert.match(r.log, /stop layerholm\nstart layerholm\n?$/, 'start layerholm steht nach dem stop');
  assert.ok(!fs.existsSync(`${r.app}.new`) && !fs.existsSync(`${r.app}.old`), 'keine Reste');
});

test('bt3d3-04: PORT und HOST werden robust gelesen (Anführungszeichen, CR, IPv6, letzter Eintrag gilt)', { skip: !BASH && 'kein bash' }, () => {
  assert.equal(target('PORT="3917"\n'), '127.0.0.1:3917');
  assert.equal(target("PORT='3917'\nHOST='10.0.0.7'\n"), '10.0.0.7:3917');
  assert.equal(target('PORT=3917\r\nHOST=10.0.0.7\r\n'), '10.0.0.7:3917');
  assert.equal(target('PORT=3000\nPORT=3917\n'), '127.0.0.1:3917', 'systemd nimmt den letzten Eintrag');
  assert.equal(target('  PORT=3917\n# PORT=1\n'), '127.0.0.1:3917');
  assert.equal(target('PORT=3917\nHOST=::1\n'), '[::1]:3917', 'IPv6 steht in eckigen Klammern');
  assert.equal(target('PORT=3917\nHOST="::1"\n'), '[::1]:3917');
  assert.equal(target('PORT=3917\nHOST=::\n'), '127.0.0.1:3917');
  assert.equal(target('PORT=abc\n'), '127.0.0.1:3000', 'unlesbarer Port → Standard');
  assert.equal(target('PORT=\n'), '127.0.0.1:3000');
});

test('bt3d3-04: healthy() erreicht einen Dienst auf [::1] (falls IPv6-Loopback da ist)', { skip: !CURL && 'kein bash/curl' }, async () => {
  const kind = await startServer('::1');
  const port = kind.port;
  try {
    if (port === null) return; // no IPv6 loopback on this machine
    const env = path.join(tempDir('lh-install-'), 'env');
    fs.writeFileSync(env, `PORT=${port}\nHOST=::1\n`);
    const head = `set -euo pipefail\nAPP_DIR=/x; NAME=layerholm; DATA_DIR=/x; ENV_FILE='${slash(env)}'\nsystemctl() { return 0; }`;
    const r = bashText(`${head}\n${REGION}\nhealthy_target_read\nhealthy "$HEALTH_PORT" 8`, { ...process.env, STABLE_SECONDS: '1' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally { kind.kill(); }
});

test('bt3d3-11: Totalausfall nennt den Weg, der ohne laufende App geht (Kopierbefehl), nicht die App-Oberfläche', { skip: !BASH && 'kein bash' }, () => {
  const r = run({ real: true, freshWithoutModule: true, oldBroken: true, start: 'new' });
  assert.match(r.outText, /Auch die bisherige Fassung startet nicht/);
  assert.match(r.outText, /systemctl stop layerholm/);
  assert.match(r.outText, /cp -p .*vorher-update-.*layerholm\.db/);
  assert.match(r.outText, /chown layerholm:layerholm/);
  assert.match(r.outText, /layerholm\.db-wal/, 'alte WAL-Dateien müssen weg, sonst überlagern sie die zurückgespielte Datenbank');
  assert.doesNotMatch(r.outText, /Einstellungen › Datensicherung/, 'die Oberfläche läuft in diesem Fall nicht');
});
