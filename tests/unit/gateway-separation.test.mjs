// Separation of the guest gateway from the app (folder layerholm/gateway/): no import from the app, no outgoing network access, no child process;
// the systemd file carries the hardening from concept section 4. The checker is counter-checked against sample texts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = path.join(ROOT, 'layerholm');
const GATEWAY = path.join(APP, 'gateway');
/** Target layout of the gateway: below the app folder (package and clone have the same shape) or next to it. The name of the clone folder never decides. */
const EXPECTED_INSIDE = true;

/**
 * Is a path below a folder? Decides by the path, not by folder names.
 * @param {string} folder
 * @param {string} path
 * @returns {boolean}
 */
function liesInside(folder, route) {
  const r = path.relative(folder, route);
  return r !== '' && !r.startsWith('..') && !path.isAbsolute(r);
}

/** Patterns that must not occur in the gateway, with reason. */
const FORBIDDEN = [
  [/\bfetch\s*\(/, 'fetch (ausgehende Anfrage)'], [/\bhttps?\.(request|get)\s*\(/, 'http(s).request/get (ausgehende Anfrage)'],
  [/\bnet\.(connect|createConnection)\s*\(/, 'net.connect (ausgehende Verbindung)'], [/\btls\.connect\s*\(/, 'tls.connect'],
  [/\bdgram\b/, 'dgram (UDP)'], [/\bWebSocket\b/, 'WebSocket'], [/node:child_process|\bchild_process\b/, 'child_process (Kindprozess)'],
  [/node:worker_threads|\bWorker\s*\(/, 'Worker'], [/\bimport\s*\(/, 'dynamischer Import'],
  [/from\s+['"][^'"]*(layerholm\/|\.\.\/layerholm|shared\/)/, 'Import aus der App'], [/\beval\s*\(|new\s+Function\s*\(/, 'eval'],
];

/**
 * Relative imports that lead out of the gateway folder (the gateway sits in layerholm/gateway/, so ../../lib/ would be the app).
 * @param {string} text source text
 * @param {string} file Path of the file (resolves the relative imports)
 * @param {string} [gateway] Gateway folder
 * @returns {string[]}
 */
function importsToOutside(text, file, gateway = GATEWAY) {
  const without = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const targets = [...without.matchAll(/(?:from|import)\s+['"](\.[^'"]*)['"]/g)].map((m) => path.resolve(path.dirname(file), m[1]));
  return targets.filter((z) => z !== gateway && !liesInside(gateway, z)).map((z) => path.relative(gateway, z).split(path.sep).join('/'));
}

/** Only exception (SEC-12): the clamd scanner may connect outbound - only there, only to clamd. */
const CLAMD_FILE = path.join('lib', 'clamd.js');

/**
 * Violations in a source text (comments do not count).
 * @param {string} text
 * @param {boolean} [clamd] is it the clamd scanner (may net.connect)?
 * @returns {string[]}
 */
function violations(text, clamd = false) {
  const without = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return FORBIDDEN.filter(([pattern, reason]) => !(clamd && reason.startsWith('net.connect')) && pattern.test(without)).map(([, reason]) => reason);
}

/**
 * All .js files of the gateway (without the runtime folder data); a folder that disappears while reading is skipped.
 * @param {string} [folder]
 * @returns {string[]}
 */
function files(folder = GATEWAY) {
  /** @type {import('node:fs').Dirent[]} */
  let entries = [];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch (e) { if (/** @type {any} */ (e).code !== 'ENOENT') throw e; }
  return entries.flatMap((e) => {
    const p = path.join(folder, e.name);
    if (e.isDirectory()) return folder === GATEWAY && e.name === 'data' ? [] : files(p);
    return e.name.endsWith('.js') ? [p] : [];
  });
}

test('Prüfer erkennt die verbotenen Muster (Gegenprobe)', () => {
  assert.deepEqual(violations("await fetch('http://x')"), ['fetch (ausgehende Anfrage)']);
  assert.ok(violations("import http from 'node:http'; http.request({})").length === 1);
  assert.ok(violations("import { x } from '../../layerholm/lib/auth/auth.js'").includes('Import aus der App'));
  assert.ok(violations("import x from '../shared/y.js'").includes('Import aus der App'));
  assert.ok(violations("import cp from 'node:child_process'").includes('child_process (Kindprozess)'));
  assert.ok(violations('net.connect(3000)').length === 1);
  assert.deepEqual(violations('net.connect(3000)', true), [], 'clamd-Scanner darf verbinden');
  assert.deepEqual(violations("fetch('x'); net.connect(1)", true), ['fetch (ausgehende Anfrage)'], 'aber sonst nichts');
  assert.deepEqual(violations("// fetch('x') steht nur im Kommentar\n/* net.connect( */ const a = 1;"), []);
});

/** Is the file under gateway/public (browser code of the guests, not a server program)? @param {string} d @returns {boolean} */
const isBrowserCode = (d) => path.relative(GATEWAY, d).split(path.sep)[0] === 'public';

/** Patterns that must not occur in the guests' browser code either: foreign addresses, eval, imports. */
const FORBIDDEN_BROWSER = [[/https?:\/\//, 'fremde Adresse'], [/\beval\s*\(|new\s+Function\s*\(/, 'eval'], [/\bimport\b/, 'Import']];

/** Violations in the browser code (comments do not count). @param {string} text @returns {string[]} */
function browserViolations(text) {
  const without = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return FORBIDDEN_BROWSER.filter(([pattern]) => pattern.test(without)).map(([, reason]) => reason);
}

test('gateway/ (Server) enthält keinen ausgehenden Netzzugriff, keinen Kindprozess und keinen Import aus der App', () => {
  const list = files().filter((d) => !isBrowserCode(d));
  assert.ok(list.length >= 8, `zu wenige Dateien gefunden: ${list.length}`);
  for (const d of list) assert.deepEqual(violations(fs.readFileSync(d, 'utf8'), path.relative(GATEWAY, d) === CLAMD_FILE), [], path.relative(GATEWAY, d));
  for (const d of list) assert.deepEqual(importsToOutside(fs.readFileSync(d, 'utf8'), d), [], `${path.relative(GATEWAY, d)} importiert aus der App`);
});

test('Importe aus dem Pforte-Ordner hinaus werden erkannt, auch ohne „layerholm/“ im Pfad (Gegenprobe)', () => {
  const file = path.join(GATEWAY, 'lib', 'x.js');
  assert.deepEqual(importsToOutside("import { a } from '../../lib/auth/auth.js';", file), ['../lib/auth/auth.js']);
  assert.deepEqual(importsToOutside("import { a } from '../../shared/totp.js'; export * from '../../../x.js';", file), ['../shared/totp.js', '../../x.js']);
  assert.deepEqual(importsToOutside("import { a } from './db.js'; import b from '../server.js'; import c from 'node:fs';", file), []);
  assert.deepEqual(importsToOutside("// import x from '../../lib/a.js'", file), []);
});

test('gateway/public (Browser) ruft nur die eigene Herkunft auf und lädt nichts nach', () => {
  const list = files().filter(isBrowserCode);
  assert.ok(list.length >= 2, `zu wenige Browser-Dateien: ${list.length}`);
  // the one link to the source code (AGPL-3.0 section 13) is followed by a click only, nothing is loaded from it (tests/source-link-edge-test.mjs)
  const sourceLink = /^const GUEST_SOURCE_URL = 'https:\/\/[^'\s]+';$/m;
  for (const d of list) assert.deepEqual(browserViolations(fs.readFileSync(d, 'utf8').replace(sourceLink, '')), [], path.relative(GATEWAY, d));
  assert.deepEqual(browserViolations("fetch('https://fremd.example/x')"), ['fremde Adresse'], 'Gegenprobe');
  assert.deepEqual(browserViolations('eval("1")'), ['eval'], 'Gegenprobe');
});

test('Lage der Pforte: Kriterium nach Pfad, nicht nach dem Namen des Klon-Ordners (Gegenprobe)', () => {
  assert.equal(liesInside('/a/layerholm', '/a/layerholm/gateway'), true);
  assert.equal(liesInside('/a/layerholm', '/a/gateway'), false, 'beside');
  assert.equal(liesInside('/layerholm/xyz', '/layerholm/gateway'), false, 'ein Elternordner namens layerholm macht nichts aus');
  assert.equal(liesInside('/a/xyz', '/a/xyz/gateway'), true, 'der Name des App-Ordners ist egal');
  assert.equal(liesInside('/a/layerholm', '/a/layerholm'), false);
  assert.equal(liesInside('/a/layerholm', '/a/layerholm-x/gateway'), false, 'Namensvetter');
});

test('gateway/ hat keine npm-Abhängigkeiten und liegt dort, wo es die Vorgabe sagt', () => {
  assert.equal(fs.existsSync(path.join(GATEWAY, 'node_modules')), false);
  assert.equal(fs.existsSync(path.join(GATEWAY, 'lib', 'server.js')), false);
  assert.equal(liesInside(APP, GATEWAY), EXPECTED_INSIDE);
});

/** Values of a systemd file as a list of [key, value]. @param {string} text @returns {string[][]} */
const settings = (text) => text.split(/\r?\n/).filter((z) => /^[A-Za-z]+=/.test(z)).map((z) => [z.slice(0, z.indexOf('=')), z.slice(z.indexOf('=') + 1)]);

// source guard: hardening contract of the systemd unit (user, protections, denied addresses, Node permissions); systemd does not run here
test('systemd-Datei: Härtung, eigener Benutzer, Rechtesystem von Node, App-Ordner gesperrt', () => {
  const e = settings(fs.readFileSync(path.join(GATEWAY, 'layerholm-gateway.service'), 'utf8'));
  /** All values for a key. */
  const value = (k) => e.filter(([n]) => n === k).map(([, w]) => w);
  for (const [k, w] of [['ProtectSystem', 'strict'], ['NoNewPrivileges', 'true'], ['PrivateTmp', 'true'], ['ProtectHome', 'true'], ['PrivateDevices', 'true'],
    ['CapabilityBoundingSet', ''], ['ReadWritePaths', '/var/lib/layerholm-gateway'], ['InaccessiblePaths', '/var/lib/layerholm'],
    ['RestrictAddressFamilies', 'AF_INET AF_INET6 AF_UNIX'], ['User', 'layerholm-gateway'], ['LockPersonality', 'true'], ['RestrictNamespaces', 'true']]) {
    assert.deepEqual(value(k), [w], k);
  }
  assert.match(value('IPAddressDeny').join(' '), /169\.254\.0\.0\/16/, 'Cloud-Metadaten-Adressen gesperrt (a1b-6)');
  assert.ok(value('MemoryMax').length === 1 && value('TasksMax').length === 1);
  const start = value('ExecStart')[0];
  assert.match(start, /--permission/);
  assert.match(start, /--allow-fs-write=\/var\/lib\/layerholm-gateway(\s|$)/);
  assert.doesNotMatch(start, /--allow-child-process|--allow-worker|--allow-addons|--allow-wasi/);
  assert.doesNotMatch(start, /--allow-fs-(read|write)=\/(\s|$)|--allow-fs-(read|write)=\*/);
  assert.equal(value('Environment').some((w) => /GATEWAY_ENABLED/.test(w)), false, 'Dienstdatei darf die Pforte nicht selbst einschalten');
});

// source guard: the permission flags of npm start restrict the gateway; the run below proves it starts with them, not what they forbid
test('npm start der Pforte (j10-2): Rechtesystem mit Lese- und Schreibfreigabe, startet ohne Absturz (ohne GATEWAY_ENABLED: „aus“)', async () => {
  const { spawnSync } = await import('node:child_process');
  const scripts = JSON.parse(fs.readFileSync(path.join(GATEWAY, 'package.json'), 'utf8')).scripts;
  assert.match(scripts.start, /--permission/);
  assert.match(scripts.start, /--allow-fs-read=/, 'ohne Lesefreigabe bricht Node schon beim Laden von server.js ab');
  assert.match(scripts.start, /--allow-fs-write=\.\/data/);
  assert.doesNotMatch(scripts.start, /--allow-fs-(read|write)=(\*|\/)(\s|$)/);
  assert.match(scripts.prestart, /mkdirSync\('data'/, 'der Datenordner wird vor dem Start angelegt');
  const args = scripts.start.split(/\s+/).slice(1);
  // Run in a copy: the test never writes to the working folder (otherwise parallel tests disturb each other)
  const copy = tempDir('gateway-separation-');
  fs.cpSync(GATEWAY, copy, { recursive: true, filter: (q) => path.relative(GATEWAY, q).split(path.sep)[0] !== 'data' });
  fs.mkdirSync(path.join(copy, 'data'));
  const env = { ...process.env, NODE_OPTIONS: '', GATEWAY_ENABLED: '', GATEWAY_DATA_DIR: path.join(copy, 'data') };
  const r = spawnSync(process.execPath, args, { cwd: copy, env, encoding: 'utf8', timeout: 300000 });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /Gast-Zugang ist aus/);
  // Counter-check: the old call without permissions crashes
  const old = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--permission', 'server.js'], { cwd: copy, env, encoding: 'utf8', timeout: 300000 });
  assert.notEqual(old.status, 0);
  assert.match(`${old.stdout}${old.stderr}`, /ERR_ACCESS_DENIED|restricted/);
});
