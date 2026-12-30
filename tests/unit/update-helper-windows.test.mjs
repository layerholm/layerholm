// The Windows update helper (tools/windows/update-helper): one successful run, every reason to refuse with an untouched installation, the way back after
// a setup that broke off, and that every code has a German text. Setup, services and scheduled task for real: tools/windows/setup-check.ps1.
// Run: node --test tests/unit/update-helper-windows.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';
import { INSTALLED, TAG, testKey } from '../update-helper-world.mjs';
import { setupBytes, windowsWorld } from '../update-helper-windows-world.mjs';
import { SKIP } from '../update-helper-refused.mjs';
import { HELPER_REASONS } from '../../layerholm/lib/core/update-helper.js';
import { manifestText } from '../../tools/release-keys.mjs';
import { endAfter, foldersBack, healthy, previousRuns, setupArguments, setupRun } from '../../tools/windows/update-helper/install.mjs';

/** Run one case in a fresh installation. @param {string} name @param {(w: any) => Promise<void>} body */
const within = (name, body) => test(name, SKIP, async () => {
  const w = await windowsWorld();
  try { await body(w); } finally { await w.close(); }
});

within('Update gelingt: geprüftes Setup, alte Auswahl bleibt, Stand für die App', async (w) => {
  w.request();
  assert.equal(await w.run(), 0, w.log());
  const s = w.status();
  assert.deepEqual([s.state, s.step, s.code, s.tag, s.from, s.to, s.rolled_back], ['ok', 'done', '', TAG, INSTALLED, '2026-12-24 (def5678)', false]);
  assert.ok(s.finished >= s.started && s.started > 1e9);
  assert.equal(w.started.length, 1);
  assert.equal(w.started[0].root, w.root);
  const words = setupArguments(w.root, 'x');
  assert.ok(words.includes(`/DIR=${w.root}`) && words.includes('/MERGETASKS=updatehelper'), 'in den eigenen Ordner, der Helfer bleibt');
  assert.ok(w.started[0].bytes.equals(w.serve.setup), 'genau die geprüfte Datei');
  assert.ok(w.started[0].setup.startsWith(path.join(w.root, 'update-state')), 'liegt dort, wo nur Administratoren schreiben');
  assert.deepEqual(fs.readdirSync(w.data), ['keep.txt'], 'Auftrag weggeräumt');
  assert.deepEqual(fs.readdirSync(path.join(w.root, 'update-state')).sort(), ['status.json', 'update.log'], 'nichts bleibt liegen');
});

within('a program keeps the state file open for a moment: the update goes on', async (w) => {
  w.request();
  const file = path.join(w.root, 'update-state', 'status.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{}');
  // another process, as the app reading the file: this one cannot let go while the helper waits
  const code = `const fd = require('fs').openSync(${JSON.stringify(file)}, 'r'); console.log('open');
    setTimeout(() => process.exit(fd < 0), 1500)`; // the time itself matters: longer than one try, shorter than all
  const reader = spawn(process.execPath, ['-e', code]);
  await new Promise((open) => { reader.stdout.once('data', open); });
  assert.equal(await w.run(), 0, w.log());
  assert.equal(w.status().state, 'ok');
  assert.doesNotMatch(w.log(), /Stand nicht geschrieben/);
});

within('ohne Auftrag passiert nichts, ein zweiter Auftrag für dieselbe Version behält den Erfolg', async (w) => {
  assert.equal(await w.run(), 0);
  assert.equal(w.status(), null);
  w.request();
  await w.run();
  w.request();
  assert.equal(await w.run(), 0, w.log());
  assert.equal(w.status().state, 'ok');
  assert.equal(w.started.length, 1);
});

/**
 * One case: change the world, run the helper once, expect this code and an untouched installation.
 * @param {string} name
 * @param {(w: any) => void} arrange
 * @param {string} code
 */
const refused = (name, arrange, code) => within(`abgelehnt: ${name}`, async (w) => {
  w.request();
  arrange(w);
  assert.equal(await w.run(), 1, w.log());
  assert.deepEqual([w.status().state, w.status().code], ['failed', code], w.log());
  assert.equal(w.started.length, 0, 'Setup nicht gestartet');
  assert.equal(w.installed(), INSTALLED);
  assert.ok(!w.read('data/update-request'), 'Auftrag weggeräumt');
  assert.ok(!fs.readdirSync(path.join(w.root, 'update-state')).some((n) => n.startsWith('work-') || n === 'ask-nonce'), 'nichts bleibt liegen');
});

refused('Inhalt nach dem Signieren geändert', (w) => { w.serve.manifest = w.serve.manifest.replace(/size=\d+/, 'size=5'); }, 'signature');
refused('Signatur fehlt', (w) => { w.serve.sig = null; }, 'download');
refused('Signatur kaputt', (w) => { w.serve.sig = Buffer.from('-----BEGIN SSH SIGNATURE-----\nAAAA\n-----END SSH SIGNATURE-----\n'); }, 'signature');
refused('fremder Schlüssel', (w) => w.sign(TAG, testKey(w.root, 'other').file), 'signature');
refused('alte Signatur unter neuem Namen', (w) => w.sign('v2026.12.20'), 'manifest');
refused('gleich großes, verändertes Setup', (w) => { const other = Buffer.from(w.serve.setup); other[4] ^= 1; w.serve.setup = other; }, 'checksum');
refused('kleineres Setup als signiert', (w) => { w.serve.setup = w.serve.setup.subarray(0, -1); }, 'checksum');
refused('größeres Setup als signiert', (w) => { w.serve.setup = Buffer.concat([w.serve.setup, Buffer.alloc(1)]); }, 'download');
refused('signiertes Setup mit anderer Version', (w) => { w.serve.setup = setupBytes('2026-12-01 (old0000)'); w.sign(); }, 'package');
refused('signiertes Setup ohne Version', (w) => { w.serve.setup = Buffer.alloc(3000); w.sign(); }, 'package');
refused('Download bricht ab', (w) => { w.serve.truncate = true; }, 'download');
refused('Weiterleitung auf ein anderes Protokoll', (w) => { w.serve.redirect = 'https://127.0.0.1:1/x'; }, 'download');
refused('endlose Weiterleitung', (w) => { w.serve.redirect = `/repo/releases/download/${TAG}/Layerholm-Setup.exe`; }, 'download');
refused('Vorabversion', (w) => { w.serve.release.prerelease = true; }, 'not-public');
refused('Entwurf', (w) => { w.serve.release.draft = true; }, 'not-public');
refused('anderer Name in der Antwort', (w) => { w.serve.release.tag_name = 'v2026.12.25'; }, 'not-public');
refused('Platte voll', (w) => { w.free = 1000; }, 'disk');
refused('kein Schlüssel im Helfer', (w) => w.put('update-helper/release-signers', '# keiner\n'), 'no-key');
refused('Druck läuft', (w) => { w.serve.printing = true; }, 'printing');
refused('App antwortet nicht', (w) => { w.serve.answer = false; }, 'no-answer');
refused('gleiche Version ohne früheren Erfolg', (w) => w.request('v2026.12.10\n'), 'not-newer');
refused('ältere Version', (w) => w.request('v2026.12.1\n'), 'not-newer');
refused('kein Release-Name', (w) => w.request('v2026.12.24 & calc\n'), 'bad-request');
refused('Pfad im Namen', (w) => w.request('../../v2026.12.24\n'), 'bad-request');
refused('zu großer Auftrag', (w) => w.request(`${TAG}\n${' '.repeat(100)}`), 'bad-request');
refused('alter Auftrag', (w) => { const t = Date.now() / 1000 - 3600; fs.utimesSync(path.join(w.data, 'update-request'), t, t); }, 'old-request');
refused('Auftrag aus der Zukunft', (w) => { const t = Date.now() / 1000 + 3600; fs.utimesSync(path.join(w.data, 'update-request'), t, t); }, 'old-request');
refused('Auftrag ist ein Ordner', (w) => { fs.rmSync(path.join(w.data, 'update-request')); fs.mkdirSync(path.join(w.data, 'update-request')); }, 'bad-request');

within('Auftrag ist eine Verknüpfung: nur sie geht weg, das Ziel bleibt', async (w) => {
  const target = path.join(w.root, 'target');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'x'), 'x');
  fs.symlinkSync(target, path.join(w.data, 'update-request'), 'junction');
  assert.equal(await w.run(), 1);
  assert.equal(w.status().code, 'bad-request');
  assert.deepEqual([fs.existsSync(path.join(target, 'x')), fs.readdirSync(w.data)], [true, ['keep.txt']]);
});

within('die Signatur des Linux-Pakets gilt nicht für das Setup', async (w) => {
  const setup = /sha256=(\w+)\nsize=(\d+)/.exec(w.serve.manifest);
  const linux = manifestText(TAG, setup[1], Number(setup[2]));
  const { signature } = await import('../update-helper-world.mjs');
  Object.assign(w.serve, { manifest: linux, sig: signature(w.key.file, w.root, linux) });
  w.request();
  await w.run();
  assert.equal(w.status().code, 'manifest');
});

within('Setup scheitert: Stand sagt, ob die alte Version läuft', async (w) => {
  for (const before of [true, false]) {
    w.result = { code: before ? 10 : 11, blocked: false, before, version: '' };
    w.request();
    assert.equal(await w.run(), 1);
    assert.deepEqual([w.status().code, w.status().rolled_back, w.status().step], ['install', before, 'install']);
  }
  assert.deepEqual([w.checked[0].from, w.checked[0].port, w.checked[0].code], [INSTALLED, w.port, 10]);
});

within('Windows lässt das Setup nicht starten: eigener Grund, nichts geändert', async (w) => {
  w.result = { code: null, blocked: true, before: true, version: '' };
  w.request();
  await w.run();
  assert.deepEqual([w.status().code, w.checked.length, w.installed()], ['blocked', 0, INSTALLED]);
});

// Node throws for a program Windows refuses (error UNKNOWN) instead of sending the event "error"; the reason must reach the app all the same
test('Setup lässt sich nicht starten: gesperrt, kein Fehler des Helfers', async () => {
  const folder = tempDir('lh-helper-blocked-');
  const setup = path.join(folder, 'Layerholm-Setup.exe');
  fs.writeFileSync(setup, 'no program');
  assert.deepEqual(await setupRun({ root: folder, setup, log: path.join(folder, 'setup.log'), temp: folder }), { code: null, blocked: true });
  assert.deepEqual(await setupRun({ root: folder, setup: path.join(folder, 'missing.exe'), log: '', temp: folder }), { code: null, blocked: true });
});

// detached: without it Windows ends the inner program together with a Node program anyway, a real setup has no such bond
test('Setup hängt: auch das Programm endet, das es gestartet hat', { skip: process.platform !== 'win32' && 'nur Windows' }, async () => {
  const inner = 'setInterval(() => {}, 1000)';
  const start = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(inner)}], { detached: true, stdio: 'ignore', windowsHide: true })`;
  const outer = `const c = ${start}; console.log(c.pid); ${inner}`;
  const child = spawn(process.execPath, ['-e', outer], { stdio: ['ignore', 'pipe', 'ignore'] });
  const pid = await new Promise((r) => { child.stdout.once('data', (d) => r(Number(d))); });
  process.kill(pid, 0); // throws if it does not run
  try {
    endAfter(child, 1);
    await new Promise((r) => { child.on('close', r); });
    assert.throws(() => process.kill(pid, 0), 'das zweite Programm läuft noch');
  } finally { try { process.kill(pid); } catch { /* already ended, as it should be */ } }
});

within('die App leitet um oder antwortet viel zu viel: der Helfer folgt nicht und hält nichts an', async (w) => {
  for (const wrong of ['elsewhere', 'long']) {
    Object.assign(w.serve, { elsewhere: false, long: false, [wrong]: true });
    w.request();
    await w.run();
    assert.deepEqual([w.status().code, w.started.length, w.led], ['no-answer', 0, 0], wrong);
  }
  Object.assign(w.serve, { elsewhere: true, long: false });
  assert.deepEqual([await healthy(w.port, 1), w.led], [false, 0]);
});

within('Setup meldet Erfolg, aber die Version ist nicht die neue', async (w) => {
  w.result.version = '2026-12-12 (x)';
  w.request();
  await w.run();
  assert.equal(w.status().code, 'install');
});

within('abgebrochenes Setup: der halbe Ordner geht, die gute Fassung kommt zurück und startet', async (w) => {
  w.put('app/.setup-running', 'x');
  w.put('app/VERSION', '2026-12-24 (def5678)\n');
  w.put('app.old/server.js', 'old');
  w.put('app.old/VERSION', `${INSTALLED}\n`);
  w.put('app.older/server.js', 'older');
  w.put('is-5JYVRM5I3D.tmp', 'half');
  w.put('is-mine.txt', 'keep');
  let repaired = 0;
  /** Counts instead of starting services. */
  const repair = () => { repaired += 1; };
  assert.equal(await previousRuns({ root: w.root, port: w.port, from: INSTALLED, code: 1, repair, tries: 4 }), true);
  assert.deepEqual([w.read('app/server.js'), w.read('app.old/server.js'), fs.existsSync(path.join(w.root, 'app.older')), repaired], ['old', 'older', false, 1]);
  assert.deepEqual([fs.existsSync(path.join(w.root, 'is-5JYVRM5I3D.tmp')), w.read('is-mine.txt')], [false, 'keep'], 'nur die Zwischendatei des Setups');
});

within('läuft die alte Fassung noch, wird nichts angefasst', async (w) => {
  /** Must not be called. */
  const unwanted = () => assert.fail('nicht nötig');
  /** Services that do not start. */
  const useless = () => {};
  w.put('app/server.js', 'running');
  w.put('app.old/server.js', 'older');
  assert.equal(await previousRuns({ root: w.root, port: w.port, from: INSTALLED, code: 8, repair: unwanted, tries: 4 }), true);
  foldersBack(w.root);
  assert.equal(w.read('app/server.js'), 'running');
  w.serve.health = false;
  assert.equal(await previousRuns({ root: w.root, port: w.port, from: INSTALLED, code: 1, repair: useless, tries: 2 }), false, 'antwortet nichts: nicht als gelungen melden');
});

// source guard: contract between producer and reader. Every code the helper can report has to have a text in the app
test('jeder Grund des Helfers hat einen deutschen Text', () => {
  const folder = path.resolve(import.meta.dirname, '../../tools/windows/update-helper');
  const source = fs.readdirSync(folder).filter((f) => f.endsWith('.mjs')).map((f) => fs.readFileSync(path.join(folder, f), 'utf8')).join('\n');
  const codes = new Set([...source.matchAll(/new Refused\('([\w-]+)'/g)].map((m) => m[1]));
  assert.ok(codes.size > 12);
  for (const code of [...codes, 'internal']) assert.ok(HELPER_REASONS[code], code);
});
