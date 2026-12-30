// The app side of the update helper (lib/core/update-helper.js): when a click may start a run, the request file, what the status
// of the helper means, the question of the helper, the hints, and that every failure code of the script has a German text.
// Run: node --test tests/unit/update-helper-app.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tempDir } from '../../tools/temp-run.mjs';
import { createUpdateHelper, runState, helperWay, helperHint, followSetup, HELPER_REASONS, REACTION_MS, RUN_MS } from '../../layerholm/lib/core/update-helper.js';
import { createUpdatePrompt, linuxCommand } from '../../layerholm/lib/core/update-prompt.js';
import { releaseRead } from '../../layerholm/lib/core/update-release.js';
import { allowed } from '../../layerholm/lib/auth/auth.js';
import { isOn, uiWithFeature } from '../../layerholm/lib/core/features.js';

const REPO = 'https://github.com/layerholm/layerholm';
const RELEASE = { tag: 'v2026.12.24', signed: true, package: true, sha256: 'ab'.repeat(32) };
const NOW = Date.UTC(2026, 11, 23, 12);

/** A helper with stand-ins; `state` is its folder, `data` the data folder. */
function make({ on = true, printing = false, kind = 'linux', backup = async () => {}, key = true, helper = true } = {}) {
  const root = tempDir('lh-ua-');
  const [data, state] = [path.join(root, 'data'), path.join(root, 'state')];
  fs.mkdirSync(data); fs.mkdirSync(state);
  if (helper) fs.writeFileSync(path.join(state, 'helper.json'), JSON.stringify({ protocol: 1, key }));
  const box = { saved: null, logged: [], now: NOW, on, printing };
  const stateDir = kind === 'linux' ? state : '';
  const app = createUpdateHelper({ dataDir: data, stateDir, backup, ...fakes(box, kind) });
  return { app, data, state, box };
}
/** What the app hands the module, answered from `box`. @param {any} box @param {string} kind */
function fakes(box, kind) {
  return {
    /** Feature switch. */
    on: () => box.on,
    /** Is a print running? */
    printing: () => box.printing,
    /** Kind of installation. */
    platform: () => ({ kind }),
    /** Log of the app. */
    logEvent: (...a) => box.logged.push(a),
    /** Stored request. */
    load: () => box.saved,
    /** Store the request. */
    save: (v) => { box.saved = v; },
    /** Clock of the case. */
    now: () => box.now,
  };
}
/** „Update starten“ with the usual values. */
const start = (w, over = {}) => w.app.start({ release: RELEASE, tag: RELEASE.tag, from: '2026-12-10 (x)', by: 'chef', ...over });
/** The request file. */
const request = (w) => path.join(w.data, 'update-request');

test('ab Werk aus', () => assert.equal(isOn({}, 'self_update'), false));

test('Einrichtung: was geht wo', () => {
  assert.equal(make().app.setup(), 'ready');
  assert.equal(make({ on: false }).app.setup(), 'off');
  assert.equal(make({ helper: false }).app.setup(), 'no_helper');
  assert.equal(make({ key: false }).app.setup(), 'no_key');
  for (const kind of ['docker', 'ha', 'windows']) assert.equal(make({ kind }).app.setup(), 'unsupported', kind);
});

/** A backup that fails. */
async function failingBackup() { throw new Error('Platte voll'); }

test('Auftrag: nur das angebotene, signierte Release, nur ohne Druck; die Datei enthält nur den Namen', async () => {
  for (const [name, w, over] of [
    ['off', make({ on: false }), {}], ['ohne Schlüssel', make({ key: false }), {}], ['falscher Name', make(), { tag: 'v2026.12.20' }],
    ['kein Release', make(), { release: null }], ['ohne Signatur', make(), { release: { ...RELEASE, signed: false } }], ['Druck läuft', make({ printing: true }), {}],
    ['Sicherung scheitert', make({ backup: failingBackup }), {}],
  ]) {
    await assert.rejects(() => start(w, over), (e) => e.status === 409, name);
    assert.ok(!fs.existsSync(request(w)), name);
  }
  const w = make();
  let backups = 0;
  /** Counts, and the request must not be there yet. */
  const countBackup = async () => { backups += 1; assert.ok(!fs.existsSync(request(counted)), 'erst sichern, dann Auftrag'); };
  const counted = make({ backup: countBackup });
  await start(counted);
  assert.equal(backups, 1);
  await start(w);
  assert.equal(fs.readFileSync(request(w), 'utf8'), 'v2026.12.24\n');
  assert.deepEqual(fs.readdirSync(w.data), ['update-request'], 'keine Reste');
  await assert.rejects(() => start(w), /läuft schon/);
});

test('Auftrag ersetzt eine Verknüpfung an dieser Stelle, statt ihr zu folgen', async () => {
  const w = make();
  const target = path.join(w.state, 'target');
  fs.writeFileSync(target, 'keep');
  fs.symlinkSync(target, request(w), 'file');
  await start(w);
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
  assert.ok(!fs.lstatSync(request(w)).isSymbolicLink());
});

test('Stand des Laufs: ein früherer Lauf gilt nicht als Antwort, Unterbrechung und Schweigen werden erkannt', () => {
  const at = NOW;
  /** A status file of the helper. @param {string} state @param {Record<string, any>} [over] */
  const s = (state, over = {}) => ({ state, step: 'install', code: '', tag: 'v2026.12.24', from: 'a', to: 'b', started: at / 1000,
    finished: at / 1000 + 5, rolled_back: false, ...over });
  const req = { tag: 'v2026.12.24', at };
  /** runState for the request of this case. */
  const of = (status, o = {}) => runState({ status, request: req, pending: false, now: at + 1000, ...o });
  assert.equal(of(s('running'))?.state, 'running');
  assert.equal(of(s('running'), { now: at + RUN_MS + 1000 })?.code, 'interrupted');
  // the computer started again in the middle of the run
  assert.equal(of(s('running'), { booted: at + 500 })?.code, 'interrupted');
  assert.equal(of(s('running'), { booted: at - 500 })?.state, 'running');
  assert.equal(of(s('ok'), { booted: at + 500 })?.state, 'ok', 'a finished run stays what it was');
  assert.equal(of(s('ok'))?.state, 'ok');
  assert.equal(of(s('failed', { code: 'signature' }))?.reason, HELPER_REASONS.signature);
  assert.equal(of(s('failed', { code: 'unknown-code' }))?.reason, HELPER_REASONS.internal);
  assert.equal(of(s('failed', { code: 'bad-request', tag: '' }))?.code, 'bad-request');
  // an older run of the same release, and the helper has not begun yet
  const old = s('failed', { code: 'download', started: at / 1000 - 300, finished: at / 1000 - 290 });
  assert.equal(of(old)?.state, 'waiting');
  assert.equal(of(s('failed', { code: 'download' }), { pending: true })?.state, 'waiting');
  assert.equal(of(old, { pending: true, now: at + REACTION_MS + 1 })?.code, 'no-reaction');
  assert.equal(runState({ status: null, request: null, pending: false, now: at }), null);
});

test('Ergebnis wird einmal protokolliert und nach einer Woche nicht mehr gezeigt', async () => {
  const w = make();
  await start(w);
  fs.rmSync(request(w));
  const done = { state: 'failed', step: 'download', code: 'download', tag: RELEASE.tag, started: NOW / 1000, finished: NOW / 1000 + 9 };
  fs.writeFileSync(path.join(w.state, 'status.json'), JSON.stringify(done));
  w.box.now = NOW + 20000;
  assert.equal(w.app.run()?.state, 'failed');
  w.app.run();
  assert.deepEqual(w.box.logged.map((a) => [a[0], a[2].slice(0, 30), a[3]]),
    [['warn', 'Update auf v2026.12.24 angesto', 'chef'], ['warn', 'Update auf v2026.12.24 fehlges', 'chef']]);
  w.box.now = NOW + 8 * 86400000;
  assert.equal(w.app.run(), null);
});

test('Frage des Helfers: nur mit der Zahl aus seinem Ordner', () => {
  const w = make({ printing: true });
  assert.equal(w.app.ready('00'.repeat(16)), null, 'ohne Lauf');
  fs.writeFileSync(path.join(w.state, 'ask-nonce'), `${'ab'.repeat(16)}`);
  for (const bad of [undefined, '', 'ab', 'cd'.repeat(16), ['ab'.repeat(16), 'x']]) assert.equal(w.app.ready(bad), null, String(bad));
  assert.deepEqual(w.app.ready('ab'.repeat(16)), { printing: true });
  w.box.printing = false;
  assert.deepEqual(w.app.ready('ab'.repeat(16)), { printing: false });
});

test('Rollen: nur Admins, nie ein API-Schlüssel', () => {
  for (const [method, parts] of [['POST', ['update', 'install']], ['GET', ['update', 'install']], ['POST', ['update', 'seen']]]) {
    assert.equal(allowed({ role: 'admin' }, method, parts), true);
    for (const userRole of ['workshop', 'view', 'guest']) assert.equal(allowed({ role: userRole }, method, parts), false, `${userRole} ${method}`);
  }
  assert.equal(allowed({ role: 'admin', api: true }, 'POST', ['update', 'install']), false);
});

test('Release: signiert nur mit beiden Dateien aus dem Projekt', () => {
  /** One file of a release. */
  const file = (name, at = REPO) => ({ name, browser_download_url: `${at}/releases/download/v2026.12.24/${name}` });
  /** Does the release count as signed? */
  const read = (assets) => releaseRead({ tag_name: 'v2026.12.24', assets }, REPO)?.signed;
  const all = [file('layerholm.tar.gz'), file('layerholm-release.txt'), file('layerholm-release.txt.sig')];
  assert.equal(read(all), true);
  assert.equal(read(all.slice(0, 2)), false);
  assert.equal(read([all[0], all[1], file('layerholm-release.txt.sig', 'https://evil.example/x')]), false);
});

const INFO = { kind: 'linux', mode: 'manual', command: 'c', checksum: true, setup_url: '', host: 'lxc' };

test('Fenster: mit Helfer anderer Weg, ohne Helfer der Befehl zum Einrichten', () => {
  /** What the window gets. */
  const way = (w, release = RELEASE) => helperWay(w.app, REPO)(INFO, release);
  assert.equal(way(make()).mode, 'helper');
  assert.equal(way(make({ kind: 'docker' })), null);
  assert.equal(helperWay(make().app, REPO)({ ...INFO, kind: 'linux-manual' }, RELEASE), null, 'von Hand gestartet');
  assert.equal(way(make({ on: false })).helper, 'off');
  const missing = way(make({ helper: false }));
  assert.equal(missing.mode, 'manual');
  assert.match(missing.helper_command, /tar -xzf layerholm\.tar\.gz && WITH_UPDATE_HELPER=1 bash layerholm\/install\.sh$/);
  assert.equal(way(make({ helper: false }), { ...RELEASE, signed: false }).helper_command, '', 'ohne Signatur nichts anbieten');
  assert.match(linuxCommand({ repo: REPO, release: RELEASE, host: 'pi', withHelper: true }), /sudo WITH_UPDATE_HELPER=1 bash/);
  assert.equal(way(make(), { ...RELEASE, signed: false }).mode, 'manual');
});

test('Hinweis unter Status', () => {
  /** What More › Status gets. */
  const hint = (w, release, on = true) => helperHint(w.app, REPO, release, 'linux', on);
  assert.match(hint(make({ helper: false }), null).command, /releases\/latest\/download\/layerholm\.tar\.gz.*sudo WITH_UPDATE_HELPER=1/);
  assert.equal(hint(make({ helper: false }), null, false), null, 'Funktion aus und kein Helfer: nichts sagen');
  assert.equal(hint(make({ on: false }), null, false).state, 'off');
  assert.equal(hint(make({ kind: 'windows' }), null), null);
});

/** No release on offer, Linux, no print; `run` is the last run. @param {any} run */
function promptFakes(run) {
  return {
    check: {
      /** No newer release. */
      release: () => null,
    },
    /** Kind of installation. */
    platform: () => ({ kind: 'linux' }),
    /** No print. */
    printing: () => false,
    /** The last run. */
    runs: () => run,
  };
}

test('Ergebnis eines Laufs zeigt das Fenster je Konto einmal', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const run = { state: 'ok', finished: 100 };
  const prompt = createUpdatePrompt({ db, version: 'x', repo: REPO, appDir: '/opt/layerholm', ...promptFakes(run) });
  assert.equal(prompt.view(1).run_show, true);
  assert.equal(prompt.seen(1).run_show, false);
  assert.equal(prompt.view(2).run_show, true, 'je Konto');
  run.finished = 200;
  assert.equal(prompt.view(1).run_show, true, 'ein neuer Lauf wieder');
});

/**
 * A Windows installation as the setup leaves it, with a stand-in for the scheduled task.
 * @param {{ helper?: boolean, on?: boolean, refuse?: boolean, uptime?: () => number }} [opt]
 */
function windows({ helper = true, on = true, refuse = false, uptime = () => 1e6 } = {}) {
  const root = tempDir('lh-uw-');
  const [data, state, appDir] = ['data', 'update-state', 'app'].map((n) => path.join(root, n));
  for (const d of [data, state, appDir]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(root, 'layerholm-service.exe'), '');
  if (helper) fs.writeFileSync(path.join(state, 'helper.json'), '{"protocol":1,"key":true}\n');
  const box = { saved: null, logged: [], now: NOW, on, printing: false, tasks: 0 };
  /** A backup that works. */
  const backup = async () => {};
  /** The scheduled task: the request must be there already. */
  const startTask = async () => { box.tasks += 1; assert.ok(fs.existsSync(path.join(data, 'update-request'))); if (refuse) throw new Error('Zugriff verweigert'); };
  const app = createUpdateHelper({ dataDir: data, appDir, backup, startTask, uptime, ...fakes(box, 'windows') });
  return { app, data, state, box };
}
const WINDOWS_RELEASE = { ...RELEASE, signed: false, setup: `${REPO}/releases/download/v2026.12.24/Layerholm-Setup.exe`, setup_signed: true };

test('Windows: der Auftrag startet die Aufgabe; ohne signiertes Setup oder ohne Aufgabe bleibt nichts liegen', async () => {
  const w = windows();
  assert.equal(w.app.setup(), 'ready');
  assert.equal((await start(w, { release: WINDOWS_RELEASE })).system, 'windows');
  assert.deepEqual([w.box.tasks, fs.readFileSync(request(w), 'utf8')], [1, 'v2026.12.24\n']);
  const unsigned = windows();
  await assert.rejects(() => start(unsigned), /fehlt die Signatur/, 'signiertes Linux-Paket reicht nicht');
  const refusing = windows({ refuse: true });
  await assert.rejects(() => start(refusing, { release: WINDOWS_RELEASE }), (e) => e.status === 409 && /Setup noch einmal/.test(e.message));
  assert.deepEqual([unsigned.box.tasks, fs.readdirSync(unsigned.data), fs.readdirSync(refusing.data), refusing.box.saved], [0, [], [], null]);
  await assert.rejects(() => start(make({ kind: 'linux' }), { release: WINDOWS_RELEASE }), /fehlt die Signatur/, 'signiertes Setup reicht unter Linux nicht');
});

test('Windows: Neustart mitten im Update zählt sofort als unterbrochen', () => {
  for (const [seconds, state] of /** @type {const} */ ([[60, 'failed'], [600, 'running']])) {
    const w = windows({ uptime: () => seconds });
    fs.writeFileSync(path.join(w.state, 'status.json'), JSON.stringify({ state: 'running', step: 'install', tag: RELEASE.tag, started: NOW / 1000 - 300 }));
    assert.equal(w.app.run()?.state, state, `Rechner läuft seit ${seconds} s, Update begann vor 300 s`);
  }
});

test('Windows: Stand, Frage des Helfers, Fenster und Hinweis', () => {
  const w = windows();
  fs.writeFileSync(path.join(w.state, 'status.json'), JSON.stringify({ state: 'failed', code: 'blocked', tag: RELEASE.tag, started: NOW / 1000, finished: NOW / 1000 }));
  assert.deepEqual([w.app.run()?.code, w.app.run()?.system, w.app.run()?.reason], ['blocked', 'windows', HELPER_REASONS.blocked]);
  fs.writeFileSync(path.join(w.state, 'ask-nonce'), 'ab'.repeat(16));
  assert.deepEqual(w.app.ready('ab'.repeat(16)), { printing: false });
  /** What the window gets. */
  const way = (x, release = WINDOWS_RELEASE) => helperWay(x.app, REPO)({ ...INFO, kind: 'windows', command: '' }, release);
  assert.equal(way(w).mode, 'helper');
  assert.equal(way(w, RELEASE).mode, 'manual', 'Setup nicht signiert');
  assert.deepEqual([way(windows({ helper: false })).helper, way(windows({ helper: false })).helper_command], ['no_helper', '']);
  assert.equal(way(windows({ on: false })).helper, 'off');
  assert.deepEqual(helperHint(windows({ helper: false }).app, REPO, WINDOWS_RELEASE, undefined, true), { state: 'no_helper', command: '', system: 'windows' });
});

test('Release: das Setup gilt nur mit seinen beiden eigenen Dateien als signiert', () => {
  /** One file of a release. */
  const file = (name) => ({ name, browser_download_url: `${REPO}/releases/download/v2026.12.24/${name}` });
  /** Does the setup count as signed? */
  const read = (...names) => releaseRead({ tag_name: 'v2026.12.24', assets: names.map(file) }, REPO)?.setup_signed;
  assert.equal(read('Layerholm-Setup.exe', 'layerholm-setup.txt', 'layerholm-setup.txt.sig'), true);
  assert.equal(read('Layerholm-Setup.exe', 'layerholm-setup.txt'), false);
  assert.equal(read('Layerholm-Setup.exe', 'layerholm-release.txt', 'layerholm-release.txt.sig'), false);
  assert.equal(read('Other-Setup.exe', 'layerholm-setup.txt', 'layerholm-setup.txt.sig'), false);
});

// source guard: contract between producer and reader. Every code and step is collected from the shell script of the helper and has to have a text in app and page
test('jeder Fehlercode des Helfers hat einen deutschen Satz, und jeder Schritt hat Worte im Fenster', () => {
  const script = fs.readFileSync(new URL('../../layerholm/helper/update-helper.sh', import.meta.url), 'utf8');
  const codes = [...script.matchAll(/\bfail ([a-z][a-z-]+)\b/g)].map((m) => m[1]);
  const spoken = [...script.matchAll(/echo (printing|no-answer)/g)].map((m) => m[1]);
  for (const code of new Set([...codes, ...spoken, ...[...script.matchAll(/status failed ([a-z-]+)/g)].map((m) => m[1])])) {
    assert.ok(HELPER_REASONS[code], code);
  }
  assert.ok(codes.length > 10, 'Codes gefunden');
  const browser = fs.readFileSync(new URL('../../layerholm/public/update-prompt.js', import.meta.url), 'utf8');
  const steps = new Set([...script.matchAll(/^\s*step ([a-z]+)$/gm)].map((m) => m[1]));
  assert.ok(steps.size >= 5);
  for (const step of steps) assert.match(browser.slice(browser.indexOf('const UPD_STEP_WORDS')), new RegExp(`\\b${step}:`), step);
});

/** An app installed with the Windows setup: `begin(mark)` starts it after a setup that wrote this mark, `app.on` is the feature. */
function windowsApp() {
  const root = tempDir('lh-uc-'), data = path.join(root, 'data'), state = path.join(root, 'update-state');
  for (const dir of [data, state, path.join(root, 'app')]) fs.mkdirSync(dir);
  fs.writeFileSync(path.join(root, 'layerholm-service.exe'), '');
  const app = { taken: '', on: false };
  const clock = { now: NOW };
  const helper = createUpdateHelper({ dataDir: data, appDir: path.join(root, 'app'), ...fakes(clock, 'windows'),
    /** Not used here. */
    backup: async () => {} });
  /** Start of the app after a setup that wrote this mark. @param {unknown} chosen @returns {boolean} */
  function begin(chosen) {
    fs.writeFileSync(path.join(state, 'helper.json'), JSON.stringify({ protocol: 1, key: true, chosen }));
    return followSetup(helper, { taken: () => app.taken,
      /** Remember the mark. @param {string} mark */
      take: (mark) => { app.taken = mark; },
      /** The feature is on. */
      switchOn: () => { app.on = true; } });
  }
  return { app, begin };
}

test('Windows setup: the tick switches the feature on once; switched off later it stays off until the helper is chosen anew', () => {
  const { app, begin } = windowsApp();
  assert.equal(begin(undefined) || begin('nonsense'), false, 'no or a damaged mark switches nothing');
  assert.equal(begin('a'.repeat(32)) && app.on, true);
  app.on = false;
  assert.equal(begin('a'.repeat(32)) || app.on, false, 'the same choice after an update: stays off');
  assert.equal(begin('b'.repeat(32)) && app.on, true, 'chosen anew');
  assert.deepEqual(uiWithFeature({ theme: 'dark', features: { nfc: false } }, 'self_update'), { theme: 'dark', features: { nfc: false, self_update: true } }, 'the rest stays');
  assert.ok(isOn({ ui: uiWithFeature(null, 'self_update') }, 'self_update'), 'also on a new installation');
  assert.equal(make({ on: false }).app.choice(), '', 'Linux: nothing to follow');
});
