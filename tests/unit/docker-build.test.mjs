// Docker build from both sources (round 11/12): fresh clone of the repository and unpacked layerholm.tar.gz.
// Both have the same layout: program, Dockerfile, compose file and guest gateway (gateway/) sit in the folder layerholm/, the build context is this folder.
// (Earlier the gateway sat in the clone next to layerholm/ and a tester failed at "COPY pforte".)
// The test rebuilds both folders and checks every COPY source of the Dockerfile against the build context that the compose file defines for it.
// Without a real Docker it also checks that .dockerignore keeps 'privat/', data folders, databases and .env out of the context.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APP, GATEWAY, packageFiles, gatewayFiles, packageCopy } from '../../tools/package-contents.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { OLD_IGNORE_SAMPLES } from '../legacy/old-file-names.mjs';

/** Read a text file. @param {string} p Path @returns {string} */
const read = (p) => fs.readFileSync(p, 'utf8');

/**
 * Rule pattern of a .dockerignore line as a regular expression (Docker rules: * without slash, ** across folders, ? one character).
 * @param {string} pattern Line without "!"
 * @returns {RegExp}
 */
function ignoreRegex(pattern) {
  const m = pattern.replace(/^\/+|\/+$/g, '');
  const parts = m.split(/(\*\*\/|\*\*|\*|\?)/).map((t) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[t] ?? t.replace(/[.+^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${parts.join('')}$`);
}

/**
 * Is a path outside according to .dockerignore? The last matching pattern counts; a pattern also hits via a parent folder.
 * @param {string} ignoreText Content of the .dockerignore
 * @param {string} filePath Path in the context (with "/")
 * @returns {boolean}
 */
function excluded(ignoreText, filePath) {
  const parts = filePath.split('/');
  const ways = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
  let out = false;
  for (const line of ignoreText.split(/\r?\n/).map((z) => z.trim()).filter((z) => z && !z.startsWith('#'))) {
    const neg = line.startsWith('!');
    if (ways.some((w) => ignoreRegex(neg ? line.slice(1) : line).test(w))) out = !neg;
  }
  return out;
}

/**
 * COPY sources of a Dockerfile (without --from), ARG defaults overridden with the values from the compose file.
 * @param {string} dockerfile Text
 * @param {Record<string,string>} args build.args of the compose file
 * @returns {string[]} sources, placeholders replaced
 */
function copySources(dockerfile, args) {
  const defaults = { ...Object.fromEntries([...dockerfile.matchAll(/^ARG (\w+)=(.*)$/gm)].map((m) => [m[1], m[2]])), ...args };
  const text = dockerfile.replace(/\\\r?\n/g, ' ');
  const sources = [];
  for (const m of text.matchAll(/^COPY (?!--)(.+)$/gm)) {
    const parts = m[1].trim().split(/\s+/);
    parts.pop();
    sources.push(...parts.map((t) => t.replace(/\$\{(\w+)\}/g, (_, n) => defaults[n] ?? '')));
  }
  return sources;
}

/**
 * Build settings from the compose file.
 * @param {string} compose Text
 * @returns {{context:string, dockerfile:string, args:Record<string,string>}}
 */
function composeBuild(compose) {
  const head = compose.match(/^ {4}build:\n((?: {6}.*\n)+)/m)?.[1] || '';
  /** Value of a key in the build block. @param {string} k Key @returns {string|undefined} */
  const value = (k) => head.match(new RegExp(`^ {6}${k}: ([^\\s#]+)`, 'm'))?.[1];
  const argsBlock = head.match(/^ {6}args:\n((?: {8}.*\n)+)/m)?.[1] || '';
  const args = Object.fromEntries([...argsBlock.matchAll(/^ {8}(\w+): ([^\s#]+)/gm)].map((m) => [m[1], m[2]]));
  return { context: value('context') || '.', dockerfile: value('dockerfile') || 'Dockerfile', args };
}

/**
 * Checks a rebuilt folder: does every COPY source exist in the context and does .dockerignore let it through?
 * @param {string} compose Folder with docker-compose.yml, Dockerfile, .dockerignore (context folder is relative to it)
 * @param {string} composeText Compose file
 * @param {string} dockerfileText Dockerfile (not from the folder, so that the counter-check can use the old one)
 * @returns {{problems:string[], buildContext:string}}
 */
function checkBuild(compose, composeText, dockerfileText) {
  const build = composeBuild(composeText);
  const buildContext = path.resolve(compose, build.context);
  const problems = [];
  if (!fs.existsSync(path.join(buildContext, build.dockerfile))) problems.push(`Dockerfile ${build.dockerfile} fehlt im Kontext`);
  const ignore = fs.existsSync(path.join(buildContext, '.dockerignore')) ? read(path.join(buildContext, '.dockerignore')) : '';
  for (const q of copySources(dockerfileText, build.args)) {
    const rel = path.posix.normalize(q);
    const [folder, pattern] = [path.posix.dirname(rel), path.posix.basename(rel)];
    const dir = path.join(buildContext, folder);
    const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    const hit = pattern.includes('*') ? names.filter((n) => new RegExp(`^${pattern.replace(/\*/g, '.*')}$`).test(n)) : names.filter((n) => n === pattern);
    if (!pattern.includes('*') && !hit.length) problems.push(`COPY-Quelle ${q} fehlt im Kontext`);
    for (const n of hit) if (excluded(ignore, path.posix.join(folder, n).replace(/^\.\//, ''))) problems.push(`COPY-Quelle ${q} steht in .dockerignore`);
  }
  return { problems, buildContext };
}

/**
 * Copy the files of a list from one folder to another (subfolders are created).
 * @param {string[]} files Paths relative to from
 * @param {string} from source folder
 * @param {string} to target folder
 * @returns {void}
 */
function copy(files, from, to) {
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true });
    fs.copyFileSync(path.join(from, f), path.join(to, f));
  }
}

/**
 * Rebuild both sources: the clone (files from the repository) and the unpacked package (packageCopy).
 * @returns {{clone:string, packageName:string, cleanup:()=>void}} each the folder layerholm/ with gateway/ in it
 */
function folderBuild() {
  const tmp = tempDir('docker-build-');
  const clone = path.join(tmp, 'clone', 'layerholm'), pkg = path.join(tmp, 'package', 'layerholm');
  copy(packageFiles('main'), APP, clone);
  copy(gatewayFiles().map((f) => `gateway/${f}`), APP, clone);
  packageCopy('main', pkg);
  return { clone, packageName: pkg, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

// source guard: Docker does not run here: the COPY lines, compose build block and .dockerignore are read and checked against the rebuilt folders
test('Docker-Bau: jede COPY-Quelle liegt im Kontext, im frischen Klon und im entpackten Paket', () => {
  const o = folderBuild();
  try {
    const dockerfile = read(path.join(APP, 'Dockerfile')), compose = read(path.join(APP, 'docker-compose.yml'));
    const clone = checkBuild(o.clone, compose, dockerfile);
    const pkg = checkBuild(o.packageName, read(path.join(o.packageName, 'docker-compose.yml')), dockerfile);
    assert.deepEqual(clone.problems, [], 'Klon');
    assert.deepEqual(pkg.problems, [], 'Paket');
    assert.equal(clone.buildContext, o.clone, 'Klon baut im Ordner layerholm');
    assert.equal(pkg.buildContext, o.packageName, 'Paket baut im Ordner layerholm');
    assert.ok(copySources(dockerfile, composeBuild(compose).args).includes('gateway'), 'Test sieht die COPY-Zeile der Pforte');
    assert.equal(read(path.join(o.packageName, 'docker-compose.yml')), compose, 'die Compose-Datei ist in Klon und Paket dieselbe');
  } finally { o.cleanup(); }
});

// source guard: counter-check of that model of the Docker build, on made-up Dockerfiles
test('Docker-Bau Gegenprobe: ein Dockerfile mit dem alten Klon-Aufbau (Kontext Wurzel) oder eine verdeckte Pforte fällt auf', () => {
  const old = 'FROM node:24-alpine\nWORKDIR /app\nCOPY layerholm/server.js ./\nCOPY gateway ./gateway\n';
  const o = folderBuild();
  try {
    const problems = checkBuild(o.clone, 'services:\n  layerholm:\n    build: .\n', old).problems;
    assert.deepEqual(problems, ['COPY-Quelle layerholm/server.js fehlt im Kontext']);
    fs.appendFileSync(path.join(o.clone, '.dockerignore'), 'gateway\n');
    assert.deepEqual(checkBuild(o.clone, 'services:\n  layerholm:\n    build: .\n', 'FROM x\nCOPY gateway ./gateway\n').problems, ['COPY-Quelle gateway steht in .dockerignore']);
  } finally { o.cleanup(); }
});

// source guard: the ignore patterns decide what Docker would send into the image; checked without Docker
test('Docker-Bau: .dockerignore hält Datenordner, Datenbanken, Schlüssel und .env aus dem Kontext, lässt Programm und Pforte durch', () => {
  const ign = read(path.join(APP, '.dockerignore'));
  /** Which paths does .dockerignore let through? @param {string[]} paths Paths @returns {string[]} */
  const outside = (paths) => paths.filter((p) => !excluded(ign, p));
  assert.deepEqual(outside(['data/x', 'daten/LIESMICH.txt', 'data/LIESMICH.txt', '.env', '.env.local', 'lib/x.db', 'lib/x.db-wal', 'lib/x.db-shm', '.claude/x', '__pycache__/x.pyc',
    ...OLD_IGNORE_SAMPLES, 'gateway/gateway.env', 'gateway/node_modules/x', 'x.tar.gz', 'homeassistant/x']), []);
  assert.deepEqual(['server.js', 'lib/a.js', 'public/a.js', 'ai/a.js', 'shared/a.js', 'gateway/server.js', 'gateway/lib/a.js', 'gateway/public/a.js']
    .filter((p) => excluded(ign, p)), [], 'Programm und Pforte kommen durch');
});

// source guard: layout contract between compose file and Dockerfile
test('Docker-Bau: es gibt nur noch einen Aufbau – Kontext „.“, kein APP_DIR, keine .dockerignore an der Wurzel des Repositorys', () => {
  const compose = read(path.join(APP, 'docker-compose.yml')), dockerfile = read(path.join(APP, 'Dockerfile'));
  assert.deepEqual(composeBuild(compose), { context: '.', dockerfile: 'Dockerfile', args: {} });
  assert.doesNotMatch(dockerfile, /APP_DIR/);
  assert.equal(fs.existsSync(path.join(APP, '..', '.dockerignore')), false, 'eine zweite .dockerignore würde nie gelesen');
  assert.match(dockerfile, /^COPY gateway \.\/gateway$/m);
});

// source guard: the data path is a contract between compose file, Dockerfile and their comments
test('Docker-Bau: Daten-Pfad im Container heißt /data, Compose und Dockerfile sagen es', () => {
  const compose = read(path.join(APP, 'docker-compose.yml')), dockerfile = read(path.join(APP, 'Dockerfile'));
  assert.match(compose, /^ +- \.\/data:\/data$/m);
  assert.match(compose, /is always \/data/);
  assert.match(dockerfile, /DATA_DIR=\/data/);
  assert.match(dockerfile, /is always \/data/);
});
