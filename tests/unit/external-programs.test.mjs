// External programs and browsers are found and ended

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromeError, chromeSearch } from '../../tools/find-chrome.mjs';
import fs from 'node:fs';
import { programCandidates, PYTHON, TESSERACT } from '../../layerholm/lib/core/programs.js';
import { withBrowser } from '../../tools/pdf-browser.mjs';
import { EDGE } from '../edge-cdp.mjs';
import { legacyEnvApply } from '../../layerholm/shared/legacy-env.js';
import { waitUntil } from '../helpers.mjs';
import { endEdgeNamed, tempDir } from '../../tools/temp-run.mjs';

// ---------- chrome find ----------
// R19: Chrome/Chromium is found by itself on Windows, macOS and Linux; without a hit the message names the candidates and $CHROME.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** File check that knows only exactly these paths. @param {string[]} da existing paths @returns {(p: string) => boolean} */
const onlyThis = (da) => (p) => da.includes(p);

test('R19: Linux findet chromium im Suchpfad, google-chrome geht vor', () => {
  const env = { PATH: ['/usr/local/bin', '/usr/bin'].join(path.delimiter) };
  const only = chromeSearch({ env, platform: 'linux', exists: onlyThis([path.join('/usr/bin', 'chromium')]) });
  assert.equal(only.path, path.join('/usr/bin', 'chromium'));
  const both = chromeSearch({ env, platform: 'linux', exists: onlyThis([path.join('/usr/bin', 'chromium'), path.join('/usr/local/bin', 'google-chrome')]) });
  assert.equal(both.path, path.join('/usr/local/bin', 'google-chrome'));
});

test('R19: macOS und Windows kennen ihre festen Orte', () => {
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  assert.equal(chromeSearch({ env: { PATH: '' }, platform: 'darwin', exists: onlyThis([mac]) }).path, mac);
  const win = path.join('C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe');
  assert.equal(chromeSearch({ env: { 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)' }, platform: 'win32', exists: onlyThis([win]) }).path, win);
});

test('R19: $CHROME gilt genau so, wie es gesetzt ist – auch wenn es fehlt (dann kein stilles Ausweichen)', () => {
  const own = chromeSearch({ env: { CHROME: '/opt/mein-chrome' }, platform: 'linux', exists: onlyThis(['/opt/mein-chrome', '/usr/bin/chromium']) });
  assert.equal(own.path, '/opt/mein-chrome');
  const missing = chromeSearch({ env: { CHROME: '/opt/gone', PATH: '/usr/bin' }, platform: 'linux', exists: onlyThis(['/usr/bin/chromium']) });
  assert.equal(missing.path, null);
});

test('R19 Gegenprobe: ohne Treffer nennt die Meldung die drei Kandidaten und $CHROME, keinen Windows-Pfad als Vorgabe', () => {
  const r = chromeSearch({ env: { PATH: '/usr/bin' }, platform: 'linux', exists: () => false });
  assert.equal(r.path, null);
  const text = chromeError(r.tried, false);
  for (const word of ['chrome.exe', 'google-chrome', 'chromium', '$CHROME']) assert.ok(text.includes(word), `„${word}“ fehlt: ${text}`);
  assert.doesNotMatch(text, /C:\\Program Files/);
  assert.match(chromeError(['$CHROME = /opt/weg'], true), /\/opt\/weg gibt es nicht/);
});

test('R19: guide-images.mjs endet ohne Chrome sofort mit Rückgabe 2 und der Meldung', () => {
  const env = { ...process.env, CHROME: path.join(ROOT, 'does-not-exist', 'chrome') };
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'guide-images.mjs'), 'nothing-of-it'], { encoding: 'utf8', env, timeout: 300000 });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /Chrome nicht gefunden: \$CHROME = .*does-not-exist/);
});

// ---------- programs ----------
// Finding external programs (lib/core/programs.js, audit run 7, A2-710): on Windows only full paths, fixed places first,
// PATH only with absolute folders, never the working folder; on Linux the name unchanged. Platform and file system simulated.

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'lib');
const PF = 'C:\\Program Files', PF86 = 'C:\\Program Files (x86)', LOKAL = 'C:\\Users\\anna\\AppData\\Local';
const ENV = { ProgramFiles: PF, ProgramW6432: PF, 'ProgramFiles(x86)': PF86, LOCALAPPDATA: LOKAL, SystemRoot: 'C:\\Windows',
  Path: '.;bin;\\ohne-laufwerk;C:relativ;"C:\\Werkzeuge";C:\\Leer' };
const FOLDER = { [PF]: ['Common Files', 'Python39', 'Python312', 'Python311', 'Tesseract-OCR'], [PF86]: ['Python310-32'],
  [`${LOKAL}\\Programs\\Python`]: ['Python313', 'Launcher'] };
const DA = new Set([`${PF}\\Python39\\python.exe`, `${PF}\\Python312\\python.exe`, `${PF86}\\Python310-32\\python.exe`,
  `${LOKAL}\\Programs\\Python\\Python313\\python.exe`, 'C:\\Windows\\py.exe', 'C:\\Werkzeuge\\python.exe', `${PF}\\Tesseract-OCR\\tesseract.exe`,
  'C:\\Werkzeuge\\tesseract.exe']);
/** Full Windows path (drive with root) */
const FULL = /^[A-Z]:\\/;

/**
 * Simulated Windows machine. Relative paths "exist" always – like a python3.exe placed in the working folder.
 * @param {Record<string, string>} [env] environment
 * @param {Set<string>} [da] existing files
 * @returns {import('../../layerholm/lib/core/programs.js').RunEnvironment}
 */
const windows = (env = ENV, da = DA) => ({ platformName: 'win32', env, exists: (p) => da.has(p) || !FULL.test(p), listFolder: (o) => FOLDER[o] || [] });

test('Python unter Windows: Programme-Ordner (neueste zuerst), Benutzer-Installation, py-Launcher, dann absoluter PATH', () => {
  assert.deepEqual(programCandidates(PYTHON, windows()), [
    `${PF}\\Python312\\python.exe`, `${PF}\\Python39\\python.exe`, `${PF86}\\Python310-32\\python.exe`,
    `${LOKAL}\\Programs\\Python\\Python313\\python.exe`, 'C:\\Windows\\py.exe', 'C:\\Werkzeuge\\python.exe']);
});

test('Tesseract unter Windows: fester Ort vor PATH; ohne Installation leer statt „tesseract“ aus dem Arbeitsordner', () => {
  assert.deepEqual(programCandidates(TESSERACT, windows()), [`${PF}\\Tesseract-OCR\\tesseract.exe`, 'C:\\Werkzeuge\\tesseract.exe']);
  assert.deepEqual(programCandidates(TESSERACT, windows({ ...ENV, Path: '.;bin' }, new Set())), []);
  assert.deepEqual(programCandidates(PYTHON, windows({ ...ENV, Path: '.;bin' }, new Set())), []);
});

test('the old variable KI_PYTHON still counts, with a hint; a set new name wins', () => {
  const env = { KI_PYTHON: '/opt/old/python' };
  const hints = [];
  assert.deepEqual(legacyEnvApply(env, (line) => hints.push(line)), ['KI_PYTHON']);
  assert.deepEqual(env, { LAYERHOLM_PYTHON: '/opt/old/python' });
  assert.match(hints.join(), /LAYERHOLM_PYTHON/);
  const both = { KI_PYTHON: '/old', LAYERHOLM_PYTHON: '/new' };
  legacyEnvApply(both, () => {});
  assert.deepEqual(both, { LAYERHOLM_PYTHON: '/new' });
});

test('unter Windows nie ein Name ohne Pfad, nie ein relativer PATH-Eintrag', () => {
  for (const kind of [PYTHON, TESSERACT]) {
    for (const k of programCandidates(kind, windows())) assert.match(k, FULL, k);
  }
});

test('Umgebungsvariable hat Vorrang – unter Windows nur als vollständiger, vorhandener Pfad (sonst Arbeitsordner)', () => {
  const withOwn = windows({ ...ENV, LAYERHOLM_PYTHON: 'D:\\py\\python.exe' });
  const da = withOwn.exists;
  assert.equal(programCandidates(PYTHON, { ...withOwn, exists: (p) => p === 'D:\\py\\python.exe' || da(p) })[0], 'D:\\py\\python.exe');
  assert.ok(!programCandidates(PYTHON, withOwn).includes('D:\\py\\python.exe'), 'eigener Pfad, der nicht existiert, zählt nicht');
  assert.ok(!programCandidates(PYTHON, windows({ ...ENV, LAYERHOLM_PYTHON: 'python3.exe' })).includes('python3.exe'), 'relativer eigener Pfad zählt nicht');
  assert.deepEqual(programCandidates(TESSERACT, { platformName: 'linux', env: { LAYERHOLM_TESSERACT: '/opt/t/tesseract' } }), ['/opt/t/tesseract']);
});

/**
 * File access that must not happen.
 * @returns {never}
 */
function never() { throw new Error('unter Linux kein Dateizugriff'); }

test('Linux unverändert: Name über PATH, kein Dateizugriff', () => {
  const linux = { platformName: 'linux', env: { PATH: '/usr/bin' }, exists: never, listFolder: never };
  assert.deepEqual(programCandidates(PYTHON, linux), ['python3']);
  assert.deepEqual(programCandidates(TESSERACT, linux), ['tesseract']);
});

test('ohne Programme-Variable (Dienst ohne Profil) gilt C:\\Program Files', () => {
  assert.deepEqual(programCandidates(TESSERACT, windows({ Path: '' })), [`${PF}\\Tesseract-OCR\\tesseract.exe`]);
});

// source guard: forbidden pattern. A caller with a fixed program name would not be found on Windows; the search itself is run above
test('Beleg-OCR und KI-Warteschlange suchen über lib/core/programs.js, nicht über einen festen Namen', () => {
  const ocr = fs.readFileSync(path.join(LIB, 'billing', 'receipt-reader', 'ocr.js'), 'utf8');
  const ai = fs.readFileSync(path.join(LIB, 'ai', 'ai-queue.js'), 'utf8');
  assert.match(ocr, /programCandidates\(TESSERACT\)/);
  assert.match(ai, /programCandidates\(PYTHON\)/);
  assert.doesNotMatch(`${ocr}\n${ai}`, /['"](python3?|tesseract)['"]/);
});

// ---------- pdf browser ----------
// The browser of the booklet PDFs (tools/pdf-browser.mjs) ends in every case: after work, after an error, when the process exits
// in the middle (Ctrl+C runs the same way) and when it is killed hard. Uses a real Edge or Chrome, otherwise skipped.

const TOOL = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools', 'pdf-browser.mjs')).href;
/** A browser that exists here: Edge (hands over to a second process) before Chrome. */
const BROWSER = EDGE || chromeSearch().path || ''; // chromePath() would end the process
const skip = BROWSER ? false : 'no Edge and no Chrome';
// Upper limit in half seconds, not a pause: with about 100 node processes beside it the watcher needed 15 to 33 s to end the browser (measured 23.12.)
const WAIT_TRIES = 120;

/** @param {number} ms */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** @returns {number} processes whose command line names the profile folder */
function running(name) {
  const r = process.platform === 'win32'
    ? spawnSync('powershell', ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${name}*' `
      + "-and $_.Name -match 'msedge|chrome' }).Count"], { timeout: 300000, encoding: 'utf8' })
    : spawnSync('sh', ['-c', `pgrep -f '[${name[0]}]${name.slice(1)}' | wc -l`], { timeout: 300000, encoding: 'utf8' });
  return Number(r.stdout.trim() || 0);
}

/** Wait until no process of the profile is left. @returns {Promise<number>} rest */
async function rest(name) {
  await waitUntil(() => !running(name), WAIT_TRIES * 500, 500);
  return running(name);
}

test('the browser ends after an error in the work', { skip, timeout: 60000 }, async () => {
  let name = '', during = 0;
  await assert.rejects(withBrowser(BROWSER, async (cdp) => {
    await cdp('Target.getTargets');
    during = running(name);
    throw new Error('stop');
  }, (profile) => { name = path.basename(profile); }), /stop/);
  assert.ok(during > 0, 'the browser was running during the work');
  assert.equal(await rest(name), 0);
});

/**
 * A second process runs withBrowser and ends in the middle of the work.
 * @param {string} work body of the work function
 * @param {boolean} kill kill the process hard instead of letting it end itself
 */
async function aborted(work, kill) {
  const file = path.join(tempDir('pdf-abort-'), 'run.mjs');
  fs.writeFileSync(file, `import { withBrowser } from ${JSON.stringify(TOOL)};
let name = '';
await withBrowser(${JSON.stringify(BROWSER)}, async (cdp) => { await cdp('Target.getTargets'); console.log(name); ${work} },
  (profile) => { name = profile.split(/[\\\\/]/).pop(); });
`);
  const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const name = await new Promise((ok, fail) => {
    child.stdout.once('data', (d) => ok(String(d).trim()));
    child.once('exit', (code) => fail(new Error(`ended early with ${code}`)));
  });
  assert.match(name, /^lh-pdf-/);
  if (kill) child.kill('SIGKILL'); else await new Promise((r) => child.once('exit', r));
  assert.equal(await rest(name), 0);
}

test('the browser ends when the process exits in the middle of the work', { skip, timeout: 90000 }, async () => {
  await aborted('process.exit(130);', false);
});

test('the browser ends when the process is killed hard', { skip: skip || (process.platform !== 'win32' && 'the watcher is Windows only'), timeout: 90000 }, async () => {
  await aborted('await new Promise((r) => setTimeout(r, 60000));', true); // the child hangs until it is killed
});

// A browser starts further processes while it is being ended (renderer, the second process of Edge). One look at the process list misses those.
// The stand-in is a copy of node named msedge.exe that keeps starting processes of its own kind until it is ended.
test('ending a browser also ends the processes it starts while it is being ended', { skip: process.platform !== 'win32' && 'Windows only', timeout: 300000 }, async () => {
  const dir = tempDir('edge-spawner-');
  const fake = path.join(dir, 'msedge.exe');
  fs.copyFileSync(process.execPath, fake);
  const mark = path.basename(dir);
  fs.writeFileSync(path.join(dir, 'spawner.cjs'), `const { spawn } = require('node:child_process');
let left = 600;
const child = ['-e', 'setTimeout(() => {}, 60000)', ${JSON.stringify(mark)}]; // the fixture only has to stay alive until it is ended
setInterval(() => { if (left-- > 0) spawn(process.execPath, child, { detached: true, stdio: 'ignore' }).unref(); }, 20);
console.log('spawning');`);
  const top = spawn(fake, [path.join(dir, 'spawner.cjs'), mark], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, NODE_OPTIONS: '' } });
  await new Promise((ok) => top.stdout.once('data', ok));
  endEdgeNamed(mark);
  const left = running(mark);
  if (left) endEdgeNamed(mark); // never leave stand-ins behind, also when the assertion fails
  assert.equal(left, 0);
});
