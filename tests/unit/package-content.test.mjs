// What goes into the packages, links in them and release signing

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP, APP_FILES, APP_FOLDER, GATEWAY, EXTRA, EXTRA_FOLDER, allowed, packageFiles, packageCopy, gatewayFiles } from '../../tools/package-contents.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH, bashRun, run, versionCreate, content } from './install-swap.helpers.mjs';
import { checkPackageLinks } from '../../tools/doc-links.mjs';
import { headings } from '../../tools/markdown.mjs';
import { NIGHT_FOLDER, NIGHT_MEDIA_FOLDER, COMPLETE_FOLDER, MIGRATION_FOLDER } from '../../layerholm/lib/core/package-info.js';
import { spawnSync } from 'node:child_process';
import { KEYGEN, ROOT, keyLines, packageEntry } from '../../tools/release-keys.mjs';
import { BASH as BASH_RELEASE_SIGN, packageBytes } from '../update-helper-world.mjs';

// ---------- package content ----------
// Package content from an allow list (tools/package-contents.mjs, audit run 7, A2-711): Linux package, add-on and Windows setup
// pack only named files and folders, never databases, .env or __pycache__ in them. Counter-check in the real layerholm/.
// Usage: node --test tests/unit/

const TOOLS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools');
const TARGETS = /** @type {(keyof typeof EXTRA)[]} */ (Object.keys(EXTRA));

/**
 * Is the file at an allowed place (named file or in a named folder) and no part blocked?
 * @param {string} f path relative to layerholm/
 * @param {keyof typeof EXTRA} target package
 * @returns {boolean}
 */
const anAllowedPlace = (f, target) => {
  const parts = f.split('/');
  const place = parts.length === 1 ? [...APP_FILES, ...EXTRA[target]].includes(f) : [...APP_FOLDER, ...EXTRA_FOLDER[target]].includes(parts[0]);
  return place && parts.every(allowed);
};

test('jede Datei jedes Pakets liegt in der Positivliste, nichts Gesperrtes', () => {
  for (const target of TARGETS) {
    const files = packageFiles(target);
    assert.ok(files.includes('server.js') && files.some((f) => f.startsWith('lib/')), target);
    for (const f of files) assert.ok(anAllowedPlace(f, target), `${target}: ${f}`);
  }
});

test('Windows und Add-on ohne Linux-Skripte, Hauptpaket mit install.sh und der älteren Windows-Variante', () => {
  for (const target of /** @type {const} */ (['windows', 'homeassistant'])) {
    assert.ok(!packageFiles(target).some((f) => /^(install\.sh|Dockerfile|start-windows\.)/.test(f)), target);
  }
  const main = packageFiles('main');
  for (const f of ['install.sh', 'Dockerfile', 'start-windows.cmd']) assert.ok(main.includes(f), f);
});

test('counter-check in a copy of the real folder: .env, databases, __pycache__ and foreign folders stay out', () => {
  const id = `gegenprobe-${process.pid}`;
  const probes = ['.env', `lib/${id}.db`, `lib/${id}.db-wal`, `public/${id}.db-shm`, `ai/__pycache__/${id}.pyc`,
    `lib/.env.${id}`, `${id}/data.json`, `${id}.db`];
  // A copy of the real folder: the probes never appear in the sources that other tests read at the same time
  const root = tempDir('package-probe-');
  fs.cpSync(APP, root, { recursive: true, filter: (src) => !/[\\/](data|node_modules)$/.test(src) });
  probes.forEach((p) => create(root, p));
  for (const target of TARGETS) noProbe(target, probes, root);
});

/**
 * None of the sample files may be in the package.
 * @param {keyof typeof EXTRA} target package
 * @param {string[]} probes paths relative to layerholm/
 * @param {string} root copy of layerholm/
 * @returns {void}
 */
function noProbe(target, probes, root) {
  const files = packageFiles(target, root);
  for (const p of probes) assert.ok(!files.includes(p), `${target} enthielte ${p}`);
}

/**
 * Create a sample file in a copy of layerholm/.
 * @param {string} root the copy
 * @param {string} p path relative to layerholm/
 * @returns {void}
 */
function create(root, p) {
  fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
  fs.writeFileSync(path.join(root, p), 'x');
}

test('nachgebauter Ordner: tiefe Dateien kopiert, gesperrte nicht; VERSION darf fehlen, server.js nicht', () => {
  const tmp = tempDir('package-content-');
  try {
    for (const f of [...APP_FILES.filter((d) => d !== 'VERSION'), 'INSTALLATION.md', 'OPERATION.md', 'LEGACY-NAMES.md', 'lib/a/b.js', 'lib/a/secret.sqlite', 'public/x.html',
      'ai/bridge.py', 'shared/signature.js', 'legacy/aliases-p1.tsv', 'ai/__pycache__/bridge.cpython-312.pyc', '.env.local', 'import/kunden.csv']) {
      fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
      fs.writeFileSync(path.join(tmp, f), f);
    }
    const to = path.join(tmp, 'out');
    packageCopy('windows', to, tmp);
    assert.equal(fs.readFileSync(path.join(to, 'lib', 'a', 'b.js'), 'utf8'), 'lib/a/b.js');
    for (const f of ['lib/a/secret.sqlite', 'ai/__pycache__', '.env.local', 'import', 'VERSION']) assert.ok(!fs.existsSync(path.join(to, f)), f);
    fs.rmSync(path.join(tmp, 'server.js'));
    assert.throws(() => packageFiles('windows', tmp), /server\.js is missing/);
    assert.throws(() => packageFiles(/** @type {any} */ ('macos'), tmp), /Unknown package/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// source guard: which file list the two build scripts take; building needs the whole check chain, tar, Inno Setup and writes into the repository
test('build.ps1 und build-packages.mjs nehmen die Liste, keine eigene Sperrliste', () => {
  const ps = fs.readFileSync(path.join(TOOLS, 'windows', 'build.ps1'), 'utf8');
  const build = fs.readFileSync(path.join(TOOLS, 'build-packages.mjs'), 'utf8');
  assert.match(ps, /package-contents\.mjs'\) copy windows/);
  assert.doesNotMatch(ps, /Get-ChildItem \$Src/);
  assert.match(build, /packageCopy\('main'/);
  assert.match(build, /packageCopy\('homeassistant'/);
  assert.doesNotMatch(build, /--exclude=/);
});

/**
 * Relative imports (static and import('...')) of a program file, resolved relative to layerholm/.
 * @param {string} f path relative to layerholm/
 * @returns {string[]}
 */
function relativeImports(f) {
  // comments removed: JSDoc types like {import('./types.js').X} are not runtime imports
  const q = fs.readFileSync(path.join(APP, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const targets = [...q.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm)].map((m) => m[1]);
  return targets.map((z) => path.posix.normalize(path.posix.join(path.posix.dirname(f), z)));
}

// source guard: static import graph of the program files against the package list, every import (also lazy ones) must be shipped
test('jeder relative Import im Programm zeigt auf eine Datei, die im selben Paket liegt (8.12.: shared/ fehlte, Dienst startete nicht)', () => {
  for (const target of TARGETS) {
    const files = packageFiles(target);
    const quantity = new Set(files);
    const program = files.filter((f) => /\.m?js$/.test(f) && !f.startsWith('public/'));
    assert.ok(program.length > 20, target);
    const missing = program.flatMap((f) => relativeImports(f).filter((z) => !quantity.has(z)).map((z) => `${f} importiert ${z}`));
    assert.deepEqual(missing, [], `${target}: Importe zeigen auf Dateien außerhalb des Pakets`);
  }
});

// M5: The guest gateway goes into every package (Linux archive, Docker, add-on, Windows setup) - under gateway/ next to the program.
// Counter-check: gatewayFiles without the service file or paketKopieren without the gateway -> these tests are red.
test('Pforte: Dateiliste enthält Programm, Oberfläche, Dienstdatei und Anleitung, nie Datenordner, Datenbanken, Schlüssel oder env', () => {
  const d = gatewayFiles();
  for (const f of ['server.js', 'package.json', 'layerholm-gateway.service', 'HTTPS-GUIDE.md', 'lib/handler.js', 'lib/self-test.js']) assert.ok(d.includes(f), f);
  assert.ok(d.some((f) => f.startsWith('public/')));
  assert.ok(!d.some((f) => /^data\/|\.db|sync-schluessel|pforte\.env|trennung\.json/.test(f)), 'nichts Laufzeitiges');
});

test('Pforte: Gegenprobe in einer Kopie des Ordners – Datenordner, Datenbank, Schlüssel und gateway.env gehen nicht mit', () => {
  const probes = ['data/gateway.db', 'gateway.env', 'lib/x.db-wal', 'lib/.env'];
  const copy = tempDir('package-gateway-copy-');
  try {
    fs.cpSync(GATEWAY, copy, { recursive: true, filter: (q) => path.relative(GATEWAY, q).split(path.sep)[0] !== 'data' });
    for (const p of probes) { fs.mkdirSync(path.dirname(path.join(copy, p)), { recursive: true }); fs.writeFileSync(path.join(copy, p), 'x'); }
    const d = gatewayFiles(copy);
    assert.ok(d.includes('server.js'), 'die Kopie ist vollständig');
    for (const p of probes) assert.ok(!d.includes(p), p);
  } finally { fs.rmSync(copy, { recursive: true, force: true }); }
});

// source guard: static import graph of the gateway, it must not leave its folder and every target must be shipped
test('Pforte: jeder relative Import in gateway/ bleibt in gateway/ (abgeschottet) und liegt im Paket', () => {
  const quantity = new Set(gatewayFiles());
  for (const f of [...quantity].filter((x) => /\.m?js$/.test(x) && !x.startsWith('public/'))) {
    const q = fs.readFileSync(path.join(GATEWAY, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of q.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]));
      assert.ok(quantity.has(target), `${f} importiert ${target}, das nicht in der Pforte-Liste steht`);
    }
  }
});

test('Pforte: paketKopieren legt sie in jedem Paket unter gateway/ ab (Archiv, Add-on, Windows)', () => {
  for (const target of TARGETS) {
    const tmp = tempDir('package-gateway-');
    packageCopy(target, tmp);
    for (const f of ['server.js', 'layerholm-gateway.service', 'lib/handler.js']) assert.ok(fs.existsSync(path.join(tmp, 'gateway', f)), `${target}: gateway/${f}`);
    assert.ok(fs.existsSync(path.join(tmp, 'server.js')), `${target}: die App liegt weiter oben`);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// source guard: no Docker here; install.sh and the Dockerfile copies of the gateway run or are compared in package-lists (R17)
test('Pforte: das Add-on-Dockerfile kopiert app/ samt pforte/', () => {
  const addon = fs.readFileSync(path.join(TOOLS, '..', 'homeassistant', 'layerholm', 'Dockerfile'), 'utf8');
  assert.match(addon, /^COPY app\/ \.\/$/m, 'das Add-on kopiert app/ samt pforte/');
});

// source guard: the shipped copy of the licence list must be the same text as its source
test('R13: layerholm/THIRD-PARTY.md ist die Kopie von docs/legal/THIRD-PARTY.md', async () => {
  const { LEGAL_SOURCE, LEGAL_COPY } = await import('../../tools/package-contents.mjs');
  assert.equal(fs.readFileSync(LEGAL_COPY, 'utf8'), fs.readFileSync(LEGAL_SOURCE, 'utf8'), 'Kopie erneuern: node tools/package-contents.mjs legal');
});

test('R13 Gegenprobe: das Paket bekommt den Inhalt der Quelle, nicht den einer veralteten Kopie', () => {
  const tmp = tempDir('recht-');
  try {
    for (const f of [...APP_FILES.filter((d) => d !== 'VERSION'), 'INSTALLATION.md', 'OPERATION.md', 'LEGACY-NAMES.md']) fs.writeFileSync(path.join(tmp, f), 'veraltete Kopie');
    for (const o of ['public', 'lib', 'ai', 'shared', 'legacy']) fs.mkdirSync(path.join(tmp, o));
    const source = path.join(tmp, 'source.md');
    fs.writeFileSync(source, 'Quelle');
    packageCopy('windows', path.join(tmp, 'out'), tmp, null, source);
    assert.equal(fs.readFileSync(path.join(tmp, 'out', 'THIRD-PARTY.md'), 'utf8'), 'Quelle');
    assert.equal(fs.readFileSync(path.join(tmp, 'out', 'LICENSE'), 'utf8'), 'veraltete Kopie', 'andere Dateien kommen aus dem Programmordner');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ---------- package lists ----------
// R17: The list of what belongs to the program is in tools/package-contents.mjs (APP_FILES, APP_FOLDER) and once more by hand in
// layerholm/install.sh and layerholm/Dockerfile (COPY lines). The installer part runs with the real package (copy and swap of install.sh),
// the Dockerfile is compared with the list because no Docker runs here. Usage: node --test tests/unit/

const ROOT_LISTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOCKERFILE = fs.readFileSync(path.join(ROOT_LISTS, 'layerholm', 'Dockerfile'), 'utf8');
/** Parts that a package still is without them (older packages): install.sh copies them only if present */
const OPTIONAL = ['CHANGELOG.md', 'VERSION'];
/** Target value from package-contents.mjs: program parts of the package (without the gateway, which is always included) */
const EXPECTED = [...APP_FILES, ...APP_FOLDER].sort();

/**
 * Difference of two lists as a readable line (empty = same).
 * @param {string} what Name of the list in the text
 * @param {string[]} actual found names
 * @param {string[]} expected expected names
 * @returns {string}
 */
function difference(what, actual, expected) {
  const missing = expected.filter((n) => !actual.includes(n)), toomuch = actual.filter((n) => !expected.includes(n));
  if (!missing.length && !toomuch.length) return '';
  return `${what}: ${missing.length ? `fehlt ${missing.join(', ')}` : ''}${missing.length && toomuch.length ? '; ' : ''}${toomuch.length ? `zu viel ${toomuch.join(', ')}` : ''}`;
}

/**
 * Program parts that the Dockerfile copies (COPY <name> ...), without the start helper, the license script, the license texts and the gateway, which are checked separately.
 * @param {string} text Content of the Dockerfile
 * @returns {string[]}
 */
function dockerList(text) {
  const names = [...text.matchAll(/^COPY (\S+(?: \S+)*) \S+\s*$/gm)].flatMap((m) => m[1].split(' '));
  const apart = ['docker-entrypoint.sh', 'docker-licenses.sh', 'gateway', 'licenses', 'scale-kit'];
  return names.map((n) => n.replace('*', '')).filter((n) => !apart.includes(n));
}

/**
 * Run the copy and swap block of install.sh with the real main package as source and an older version as target.
 * @returns {{ src: string, app: string, status: number|null, outText: string }}
 */
function installRealPackage() {
  const tmp = tempDir('lh-lists-'), src = path.join(tmp, 'src'), app = path.join(tmp, 'app');
  packageCopy('main', src);
  versionCreate(app, 'old', false, false);
  const r = bashRun({}, tmp, src, app);
  return { src, app, status: r.status, outText: r.outText };
}

test('R17: install.sh installs every program file of the real main package', { skip: !BASH && 'no bash' }, () => {
  const { src, app, status, outText } = installRealPackage();
  assert.equal(status, 0, outText);
  /** Is this path part of the program (single file or below a program folder)? */
  const isProgram = (/** @type {string} */ f) => APP_FILES.includes(f) || APP_FOLDER.includes(f.split('/')[0]);
  const files = [...packageFiles('main').filter(isProgram), ...gatewayFiles().map((f) => `gateway/${f}`)];
  assert.ok(files.length > 100 && fs.existsSync(path.join(src, 'scale-kit')), 'the package is complete');
  const missing = files.filter((f) => !fs.existsSync(path.join(app, f)) || !fs.readFileSync(path.join(app, f)).equals(fs.readFileSync(path.join(src, f))));
  assert.deepEqual(missing, [], 'missing or not replaced');
  assert.deepEqual(fs.readdirSync(path.join(app, 'scale-kit')).sort(), fs.readdirSync(path.join(src, 'scale-kit')).sort());
});

test('R17: without any one required part the update stops before it touches the old version', { skip: !BASH && 'no bash' }, () => {
  for (const part of EXPECTED.filter((n) => !OPTIONAL.includes(n))) {
    const r = run({ lacksIt: part });
    assert.notEqual(r.status, 0, part);
    assert.ok(r.outText.includes(`/${part} fehlt`), `${part}: ${r.outText}`);
    assert.equal(content(r.app, 'public'), 'old', part);
    assert.equal(r.log, '', `${part}: the service was not stopped`);
  }
});

// source guard: no Docker here, so the COPY lines of the Dockerfile are compared with the package list
test('R17: Dockerfile kopiert genau die Programmteile aus package-contents.mjs', () => {
  assert.equal(difference('Dockerfile COPY', dockerList(DOCKERFILE), EXPECTED), '');
  assert.match(DOCKERFILE, /^COPY gateway \.\/gateway\s*$/m, 'die Pforte kommt zusätzlich');
});

// source guard: counter-check of the comparison above on the real Dockerfile
test('R17 Gegenprobe: eine vergessene oder überzählige COPY-Zeile wird mit Namen gemeldet', () => {
  const withoutCopy = DOCKERFILE.replace(/^COPY ai .*\n/m, '');
  assert.match(difference('Dockerfile COPY', dockerList(withoutCopy), EXPECTED), /fehlt ai/);
  const newFolder = DOCKERFILE.replace(/^(COPY lib .*\n)/m, '$1COPY extra ./extra\n');
  assert.match(difference('Dockerfile COPY', dockerList(newFolder), EXPECTED), /zu viel extra/);
});

// ---------- package links ----------
// Links in the Markdown files of a package must work in the package itself: a clone has docs/, an unpacked package does not.

const ROOT_LINKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The package as it is unpacked: main and Windows are a copy of the program, the add-on is its folder with the program in app/. */
function packed(target) {
  const to = tempDir(`lh-pkg-${target}-`);
  if (target !== 'homeassistant') { packageCopy(target, to); return to; }
  fs.cpSync(path.join(ROOT_LINKS, 'homeassistant', 'layerholm'), to, { recursive: true });
  fs.copyFileSync(path.join(ROOT_LINKS, 'layerholm', 'CHANGELOG.md'), path.join(to, 'CHANGELOG.md'));
  packageCopy(target, path.join(to, 'app'));
  return to;
}

/** Every address of this repository on GitHub that a package file names must point to a file that exists. */
function deadRepoLinks(folder) {
  const files = fs.readdirSync(folder, { recursive: true }).map(String).filter((f) => f.endsWith('.md'));
  /** Does the file (and, if named, the heading) exist in the repository? */
  const exists = (file, anchor) => fs.existsSync(path.join(ROOT_LINKS, file))
    && (!anchor || headings(fs.readFileSync(path.join(ROOT_LINKS, file), 'utf8').replace(/\r\n/g, '\n')).some((h) => h.anchor === anchor));
  return files.flatMap((f) => [...fs.readFileSync(path.join(folder, f), 'utf8').matchAll(/github\.com\/layerholm\/layerholm\/blob\/main\/([^)#\s]+)(?:#([^)\s]+))?/g)]
    .filter((m) => !exists(m[1], m[2])).map((m) => `${f}: ${m[1]}#${m[2] || ''}`));
}

// source guard: the Markdown files of each package are data; a link that leads nowhere is a fault of the text
test('every link in a package leads to a file inside it, and every GitHub link to a file of the repository', () => {
  for (const target of ['main', 'windows', 'homeassistant']) {
    const folder = packed(target);
    try {
      assert.deepEqual(checkPackageLinks(folder), [], target);
      assert.deepEqual(deadRepoLinks(folder), [], target);
    } finally { fs.rmSync(folder, { recursive: true, force: true }); }
  }
});

test('counterproof: a link out of the package is found', () => {
  const folder = tempDir('lh-pkg-counter-');
  try {
    fs.writeFileSync(path.join(folder, 'a.md'), '[x](../docs/architecture.md) [y](gone.md) [z](a.md#nope)');
    assert.equal(checkPackageLinks(folder).length, 3);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

// ---------- package folder ----------
// Which folders go into which backup package (lib/core/package-info.js).

test('Modelle der Gäste (quarantine) nicht jede Nacht, aber im Medienpaket, in der Komplettsicherung und beim Umzug', () => {
  assert.ok(!NIGHT_FOLDER.includes('quarantine'), 'nicht in der Nachtsicherung');
  assert.ok(NIGHT_FOLDER.includes('purchase-receipts') && NIGHT_FOLDER.includes('wish-photos'), 'Kaufbelege und Wunsch-Fotos weiter jede Nacht');
  for (const list of [NIGHT_MEDIA_FOLDER, COMPLETE_FOLDER, MIGRATION_FOLDER]) assert.ok(list.includes('quarantine'));
});

// ---------- release sign ----------
// Signing tools (tools/release-key.mjs, tools/release-sign.mjs) with keys made at run time: what they write is what the update
// helper verifies (same namespace and file). The password is answered through SSH_ASKPASS, as there is no terminal here.

const SKIP = { skip: !BASH_RELEASE_SIGN && 'kein bash oder ssh-keygen' };
/**
 * Run a tool; `password` answers ssh-keygen.
 * @param {string} folder
 * @param {string} script
 * @param {string[]} args
 * @param {string} [password]
 */
function tool(folder, script, args, password = 'testpass-123') {
  const ask = path.join(folder, 'ask.sh');
  fs.writeFileSync(ask, `#!/bin/sh\necho '${password}'\n`, { mode: 0o755 });
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', script), ...args], { timeout: 300000, encoding: 'utf8',
    env: { ...process.env, SSH_ASKPASS: ask.replaceAll('\\', '/'), SSH_ASKPASS_REQUIRE: 'force' }, input: '' });
  return { status: r.status, out: r.stdout + r.stderr };
}

test('Schlüssel: nur außerhalb des Repos, nur mit Passwort, nichts überschreiben', SKIP, () => {
  const w = tempDir('lh-rk-');
  const signers = path.join(w, 'signers');
  fs.writeFileSync(signers, '# none\n');
  const inside = tool(w, 'release-key.mjs', [path.join(ROOT, 'tools', 'x'), '--signers', signers]);
  assert.equal(inside.status, 1);
  assert.match(inside.out, /must not be inside the repository/);
  const empty = tool(w, 'release-key.mjs', [path.join(w, 'k0'), '--signers', signers], '');
  assert.equal(empty.status, 1, empty.out);
  assert.ok(!fs.existsSync(path.join(w, 'k0', 'layerholm-release-key')), 'Schlüssel ohne Passwort wird gelöscht');
  const made = tool(w, 'release-key.mjs', [path.join(w, 'k1'), '--signers', signers]);
  assert.equal(made.status, 0, made.out);
  assert.equal(keyLines(fs.readFileSync(signers, 'utf8')).length, 1);
  assert.equal(tool(w, 'release-key.mjs', [path.join(w, 'k2'), '--signers', signers]).status, 1, 'zweiter Schlüssel nur mit --add');
  assert.equal(tool(w, 'release-key.mjs', [path.join(w, 'k2'), '--add', '--signers', signers]).status, 0);
  assert.equal(keyLines(fs.readFileSync(signers, 'utf8')).length, 2);
  assert.equal(tool(w, 'release-key.mjs', [path.join(w, 'k2'), '--add', '--signers', signers]).status, 1, 'nichts überschreiben');
});

test('Signieren: Version muss zum Namen passen; die Signatur prüft gegen die Liste im Paket', SKIP, () => {
  const w = tempDir('lh-rs-');
  const signers = path.join(w, 'signers');
  fs.writeFileSync(signers, '# none\n');
  assert.equal(tool(w, 'release-key.mjs', [w, '--signers', signers]).status, 0);
  const key = path.join(w, 'layerholm-release-key');
  const pkg = path.join(w, 'layerholm.tar.gz');
  /** The package brings the public key along. @param {string} root @returns {string[]} */
  const withSigners = (root) => {
    fs.mkdirSync(path.join(root, 'layerholm', 'helper'));
    fs.copyFileSync(signers, path.join(root, 'layerholm', 'helper', 'release-signers'));
    return ['layerholm'];
  };
  fs.writeFileSync(pkg, packageBytes(w, { extra: withSigners }));
  assert.match(packageEntry(pkg, 'layerholm/VERSION'), /^2026-12-24/);
  const wrong = tool(w, 'release-sign.mjs', ['--key', key, '--release', 'v2026.12.25', '--package', pkg]);
  assert.equal(wrong.status, 1);
  assert.match(wrong.out, /not v2026\.12\.25/);
  const ok = tool(w, 'release-sign.mjs', ['--key', key, '--release', 'v2026.12.24', '--package', pkg, '--without-setup']);
  assert.equal(ok.status, 0, ok.out);
  assert.doesNotMatch(ok.out, /NOT in the package/);
  const manifest = path.join(w, 'layerholm-release.txt');
  assert.match(fs.readFileSync(manifest, 'utf8'), /^layerholm-release 1\nrelease=v2026\.12\.24\nsha256=[0-9a-f]{64}\nsize=\d+\n$/);
  verifiesLikeTheHelper(signers, manifest);
});

/** The same call the helper makes. @param {string} signers @param {string} manifest */
function verifiesLikeTheHelper(signers, manifest) {
  const args = ['-Y', 'verify', '-f', signers, '-I', 'layerholm-release', '-n', 'layerholm-release', '-s', `${manifest}.sig`];
  const verify = spawnSync(KEYGEN, args, { timeout: 300000, input: fs.readFileSync(manifest) });
  assert.equal(verify.status, 0, String(verify.stderr));
}

// source guard: the package build is not run here (it packs a release); it has to warn without a key, and no private key may lie in the repository
test('der Paketbau meldet deutlich, wenn kein Schlüssel im Paket steht', () => {
  const build = fs.readFileSync(path.join(ROOT, 'tools', 'build-packages.mjs'), 'utf8');
  assert.match(build, /NO PUBLIC KEY/);
  // and the repository carries none yet: the owner creates it
  assert.ok(!fs.readdirSync(path.join(ROOT, 'layerholm', 'helper')).some((f) => /key$/.test(f)), 'kein privater Schlüssel im Repo');
});

// ---------- changelog shape ----------
// The "Was ist neu?" dialog renders CHANGELOG.md. A broken insertion on 16.12.2026 cut one bullet into another
// ("The update names the service and - **New names …**") and left its end as a loose line.

const FILE = path.join(import.meta.dirname, '..', '..', 'layerholm', 'CHANGELOG.md');

/**
 * Shape errors: a loose text line right after a bullet (a cut-off bullet end), and a bullet started mid-line.
 * @param {string} text CHANGELOG content
 * @returns {string[]} `line: reason`
 */
export function shapeErrors(text) {
  const errors = [];
  let afterBullet = false;
  text.split('\n').forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) { afterBullet = false; return; }
    if (/\S - \*\*[^*]+\*\*/.test(line)) errors.push(`${i + 1}: bullet starts mid-line`);
    const bullet = /^\s*([-*] |\d+\. )/.test(line);
    if (afterBullet && !bullet) errors.push(`${i + 1}: loose line after a bullet`);
    afterBullet = bullet;
  });
  return errors;
}

// source guard: shape of the committed CHANGELOG, a text the app shows
test('CHANGELOG.md: no loose line after a bullet, no bullet starts mid-line', () => {
  assert.deepEqual(shapeErrors(fs.readFileSync(FILE, 'utf8')), []);
});

test('counter-check: the broken 16.12. insertion is found', () => {
  const broken = '## x\n### Das musst du tun\n- **Nichts.** Das Update benennt Dienst und - **Neue Namen.** Text\n- **B.** b\nEinstellungsdatei selbst um.\n';
  assert.deepEqual(shapeErrors(broken), ['3: bullet starts mid-line', '5: loose line after a bullet']);
});
