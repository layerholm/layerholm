// Update helper (layerholm/helper/update-helper.sh) with a stand-in for GitHub, for the app and for install.sh: the good way, and
// one counter-check per protection (more in update-helper-package, -release and -request.test.mjs, side by side).
// Each case leaves the installed version alone unless it says otherwise.
// Linux behaviour that is only replaced here (setpriv, flock, df, opening without following links on Windows) is noted in tests/update-helper-world.mjs.
// Run: node --test tests/unit/update-helper.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { HELPER, INSTALLED, TAG, helperWorld, posix } from '../update-helper-world.mjs';
import { createUpdateHelper } from '../../layerholm/lib/core/update-helper.js';
import { SKIP } from '../update-helper-refused.mjs';

test('guter Weg: App schreibt den Auftrag, Helfer prüft, installiert, App liest das Ergebnis', SKIP, async () => {
  const w = await helperWorld();
  try {
    const logged = [], app = appFor(w, logged);
    await appAsks(w, app);
    const r = await w.run();
    assert.equal(r.code, 0, `${r.out}\n${w.log()}`);
    assert.equal(w.installed(), '2026-12-24 (def5678)');
    assert.equal(w.serve.asked, 2, 'vor install.sh und vor dem Anhalten gefragt');
    const done = app.run();
    assert.equal(done?.state, 'ok', JSON.stringify(w.status()));
    assert.equal(done.to, '2026-12-24 (def5678)');
    assert.equal(done.from, INSTALLED);
    assert.deepEqual(logged.map((a) => a[2]), [`Update auf ${TAG} angestoßen (bisher ${INSTALLED})`, `Update auf ${TAG} eingespielt`]);
    app.run();
    assert.equal(logged.length, 2, 'Ergebnis nur einmal im Protokoll');
    leftBehind(w);
    // the same request again: success stays in the status
    w.request();
    await w.run();
    assert.equal(w.status().state, 'ok');
  } finally { await w.close(); }
});

/** The app side for this practice installation. @param {any} w @param {any[]} logged */
function appFor(w, logged) {
  const saved = { value: null };
  const fakes = {
    /** Feature switched on. */
    on: () => true,
    /** No print. */
    printing: () => false,
    /** Kind of installation. */
    platform: () => ({ kind: 'linux' }),
    /** Nothing to save here. */
    backup: async () => {},
    /** Log of the app. */
    logEvent: (...a) => logged.push(a),
    /** Stored request. */
    load: () => saved.value,
    /** Store the request. */
    save: (v) => { saved.value = v; },
  };
  return createUpdateHelper({ dataDir: w.data, stateDir: path.join(w.root, 'var/lib/layerholm-update'), ...fakes });
}
/** „Update starten“ in the app. @param {any} w @param {ReturnType<typeof createUpdateHelper>} app */
async function appAsks(w, app) {
  w.put('var/lib/layerholm-update/helper.json', '{"protocol":1,"key":true}\n');
  assert.equal(app.setup(), 'ready');
  const run = await app.start({ release: { tag: TAG, signed: true, package: true }, tag: TAG, from: INSTALLED, by: 'chef' });
  assert.equal(run.state, 'waiting');
  assert.equal(app.run()?.state, 'waiting');
}
/** What a good run leaves behind: settings handed on, a log without secrets, the package, nothing else. @param {any} w */
function leftBehind(w) {
  // settings of the installation go to install.sh, nothing else
  const env = w.read('install-env');
  assert.match(env, /^NO_SAMBA=1$/m);
  assert.match(env, /^WITH_GATEWAY=1$/m);
  assert.doesNotMatch(env, /^(NO_PROBE|UNKNOWN|WITH_PROXY)=/m);
  assert.doesNotMatch(w.log(), /ABCD-1234|geheim123/, 'keine Codes und Passwörter im Protokoll');
  assert.match(w.log(), /Stub install\.sh/);
  assert.ok(fs.existsSync(path.join(w.root, 'var/lib/layerholm-update/package/layerholm/install.sh')), 'Paket bleibt für --rollback');
  assert.ok(!fs.existsSync(path.join(w.root, 'var/lib/layerholm-update/ask-nonce')));
  assert.deepEqual(fs.readdirSync(path.join(w.root, 'var/lib/layerholm-update')).filter((f) => f.startsWith('work.')), [], 'Arbeitsordner weg');
  assert.deepEqual(fs.readdirSync(w.data), [], 'nichts in den Datenordner geschrieben');
}

test('Verknüpfung statt Auftragsdatei: nicht gelesen, das Ziel bleibt', SKIP, async () => {
  const w = await helperWorld();
  try {
    w.put('secret', `${TAG}\n`);
    // a short relative target: the size check must not be what catches it
    fs.symlinkSync('../secret', path.join(w.data, 'update-request'), 'file');
    await w.run();
    assert.equal(w.status().code, 'bad-request', w.log());
    assert.equal(w.read('secret'), `${TAG}\n`);
    assert.deepEqual(fs.readdirSync(w.data), []);
    assert.equal(w.installed(), INSTALLED);
  } finally { await w.close(); }
});

test('älteres und gleiches Release werden abgelehnt', SKIP, async () => {
  for (const [installed, same] of [['2026-12-25 (abc)', false], ['2026-12-24-2 (abc)', false], ['2026-12-24 (abc)', true], ['Entwicklung', false]]) {
    const w = await helperWorld({ installed: String(installed) });
    try {
      w.request();
      await w.run();
      assert.equal(w.status().code, 'not-newer', `${installed}: ${w.log()}`);
      assert.equal(w.installed(), installed);
      assert.equal(same, installed === '2026-12-24 (abc)');
    } finally { await w.close(); }
  }
});

test('Druck beginnt zwischen Prüfung und Anhalten: install.sh hört auf, nichts wird geändert', SKIP, async () => {
  const w = await helperWorld();
  try {
    w.request();
    w.serve.printing = (asked) => asked > 1;
    await w.run();
    assert.equal(w.status().code, 'printing', w.log());
    assert.equal(w.installed(), INSTALLED);
  } finally { await w.close(); }
});

test('neue Version startet nicht: Ergebnis „fehlgeschlagen, alte läuft weiter“', SKIP, async () => {
  const w = await helperWorld();
  try {
    w.request();
    w.put('fail-install', '');
    const r = await w.run();
    assert.equal(r.code, 1);
    const s = w.status();
    assert.equal(s.code, 'install', w.log());
    assert.equal(s.rolled_back, true);
    assert.equal(w.installed(), INSTALLED);
  } finally { await w.close(); }
});

test('der Lauf wird von außen beendet: Ergebnis „unterbrochen“, nicht für immer „läuft“', SKIP, async () => {
  const w = await helperWorld();
  try {
    w.request();
    w.put('stop-helper', '');
    await w.run();
    assert.equal(w.status().state, 'failed', w.log());
    assert.equal(w.status().code, 'interrupted', w.log());
    assert.equal(w.status().rolled_back, true, 'install.sh had put the old version back');
    assert.equal(w.installed(), INSTALLED);
  } finally { await w.close(); }
});

test('doppelter Auftrag: während eines Laufs wird er verworfen', SKIP, async () => {
  const w = await helperWorld();
  try {
    w.request();
    fs.mkdirSync(path.join(w.root, 'var/lib/layerholm-update/test.lock'));
    const r = await w.runRaw([]);
    assert.equal(r.code, 0, r.out);
    assert.equal(w.status(), null, 'der erste Lauf behält seinen Status');
    assert.ok(!fs.existsSync(path.join(w.data, 'update-request')));
  } finally { await w.close(); }
});

test('ohne Auftrag passiert nichts', SKIP, async () => {
  const w = await helperWorld();
  try {
    const r = await w.run();
    assert.equal(r.code, 0, r.out);
    assert.equal(w.status(), null);
  } finally { await w.close(); }
});

test('installierter Helfer (ohne Testhaken) lässt sich nicht umleiten', SKIP, async () => {
  const w = await helperWorld();
  try {
    const installed = fs.readFileSync(HELPER, 'utf8').replace(/^# >>> test hooks$[\s\S]*?^# <<< test hooks$\n/m, '');
    assert.doesNotMatch(installed, /LAYERHOLM_HELPER/);
    w.put('installed-helper.sh', installed);
    w.put('evil.sh', `touch '${posix(path.join(w.root, 'sourced'))}'\n`);
    const r = spawnSync('bash', [posix(path.join(w.root, 'installed-helper.sh')), 'usage'], { timeout: 300000, encoding: 'utf8',
      env: { ...process.env, LAYERHOLM_HELPER_TEST: posix(path.join(w.root, 'evil.sh')) } });
    assert.equal(r.status, 2, r.stderr);
    assert.ok(!fs.existsSync(path.join(w.root, 'sourced')), 'Haken nicht geladen');
    assert.match(installed, /^REPO=https:\/\/github\.com\/layerholm\/layerholm$/m);
    assert.match(installed, /^PROTOCOLS='=https'$/m);
  } finally { await w.close(); }
});
