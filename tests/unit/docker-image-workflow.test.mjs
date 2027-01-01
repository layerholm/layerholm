// Workflow for the finished Docker image (.github/workflows/docker-image.yml), checked as text: it never runs locally.
// What is checked is whatever does damage on an error: unpinned actions, too many permissions, push from pull requests,
// wrong build context, missing platform, an image name that does not match the compose file.
// Plus the license list in the image (docker-licenses.sh) and the Home Assistant add-on that pulls the same image.
// The counter-check changes one point at a time in the text and demands exactly the matching finding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import { addonConfig, packageFiles } from '../../tools/package-contents.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Read a file of the repository. @param {string} p Path from the root @returns {string} */
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const WORKFLOW = read('.github/workflows/docker-image.yml');
const COMPOSE = read('layerholm/docker-compose.yml');
const DOCKERFILE = read('layerholm/Dockerfile');

/**
 * Image name without tag from a compose file (entry "image:" of the service).
 * @param {string} compose Text
 * @returns {string|undefined}
 */
const composeImage = (compose) => compose.match(/^ {4}image: ([^\s:#]+)(?::[^\s#]+)?/m)?.[1];

/**
 * Findings about the workflow. An empty list means: all fine.
 * @param {string} w Text of the workflow
 * @param {string} compose Text of the compose file
 * @returns {string[]}
 */
function checkWorkflow(w, compose) {
  const problems = [];
  const uses = [...w.matchAll(/^\s*(?:- )?uses:\s*(\S+)(.*)$/gm)];
  if (!uses.length) problems.push('keine Actions gefunden');
  for (const [, target, rest] of uses) {
    if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(target)) problems.push(`nicht auf SHA gepinnt: ${target}`);
    else if (!/^\s*#\s*v\d/.test(rest)) problems.push(`Versionskommentar fehlt: ${target}`);
  }
  const rights = w.match(/^permissions:\n((?: {2}.+\n)+)/m)?.[1];
  if (rights === undefined) problems.push('permissions fehlt');
  else if (rights.trim().split('\n').map((x) => x.trim()).sort().join('|') !== 'contents: read|packages: write') {
    problems.push('permissions ist nicht contents: read + packages: write');
  }
  if (!/^\s+context: layerholm-paket$/m.test(w)) problems.push('Kontext ist nicht layerholm-paket');
  if (!/^\s+file: layerholm-paket\/Dockerfile$/m.test(w)) problems.push('Dockerfile ist nicht layerholm-paket/Dockerfile');
  if (!/^\s+run: node tools\/package-contents\.mjs copy main layerholm-paket$/m.test(w)) problems.push('Bau-Kontext wird nicht wie das Paket zusammengestellt');
  const platforms = w.match(/^\s+platforms: (\S+)$/m)?.[1]?.split(',') || [];
  if (platforms.sort().join() !== 'linux/amd64,linux/arm64') problems.push('Plattformen sind nicht amd64 und arm64');
  const name = w.match(/^\s+images: (\S+)$/m)?.[1];
  if (name !== 'ghcr.io/layerholm/layerholm') problems.push(`Abbildname im Workflow: ${name}`);
  if (composeImage(compose) !== name) problems.push(`Compose-Abbild ${composeImage(compose)} passt nicht zu ${name}`);
  if (!/^\s+org\.opencontainers\.image\.source=https:\/\/github\.com\/layerholm\/layerholm$/m.test(w)) problems.push('Label org.opencontainers.image.source fehlt');
  return [...problems, ...checkPush(w)];
}

/**
 * Findings about the push: only a tag "v*" pushes, or a manual start on main that names one; never a pull request.
 * @param {string} w Text of the workflow
 * @returns {string[]}
 */
function checkPush(w) {
  const problems = [];
  if (/^ {2}pull_request(_target)?:|^ {2}release:/m.test(w)) problems.push('Pull-Request- oder release-Auslöser');
  if (!/^ {2}push:\n {4}tags: \['v\*'\]$/m.test(w)) problems.push('Auslöser push ist nicht auf Tags v* beschränkt');
  if (!/^ {2}workflow_dispatch:/m.test(w)) problems.push('workflow_dispatch fehlt');
  const push = w.match(/^ {2}PUSH_IMAGE: \$\{\{ (.+) \}\}$/m)?.[1] || '';
  const ok = push === "(github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v'))"
    + " || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && startsWith(inputs.tag, 'v'))";
  if (!ok) problems.push('PUSH_IMAGE verlangt nicht Push-Ereignis und Tag v*');
  if (!/^\s+push: \$\{\{ env\.PUSH_IMAGE == 'true' \}\}$/m.test(w)) problems.push('push hängt nicht an PUSH_IMAGE');
  if (/^\s+push: (true|\$\{\{ true)/m.test(w)) problems.push('push ist fest an');
  const login = w.match(/- name: Bei ghcr\.io anmelden\n\s+if: (.+)\n/)?.[1];
  if (login !== "env.PUSH_IMAGE == 'true'") problems.push('Anmeldung läuft auch ohne Push');
  return problems;
}

// source guard: the call is taken from the workflow (it runs only on GitHub Actions) and then really executed with the tool
test('Workflow: the arguments of tools/package-contents.mjs are current names it accepts without a note', () => {
  const calls = [...WORKFLOW.matchAll(/node tools\/package-contents\.mjs (\S+) (\S+)/g)];
  assert.equal(calls.length, 1);
  for (const [, command, target] of calls) {
    assert.equal(command, 'copy');
    const check = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'package-contents.mjs'), 'list', target], { timeout: 300000, encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
    assert.equal(check.stderr, '', `${target}: an old name, the tool prints a note`);
  }
});

// source guard: the workflow runs only on GitHub Actions; its YAML is the program, so pinning, rights, context and triggers are judged in the text
test('Workflow Docker-Abbild: Actions gepinnt, Rechte minimal, Kontext, Plattformen, Name wie in Compose, kein Pull-Request-Auslöser', () => {
  assert.deepEqual(checkWorkflow(WORKFLOW, COMPOSE), []);
});

// source guard: list of third-party actions that may run with write access to the registry; a new one must be noticed
test('Workflow Docker-Abbild: setzt genau die erwarteten Actions ein', () => {
  const names = [...WORKFLOW.matchAll(/uses: ([\w./-]+)@/g)].map((m) => m[1]).sort();
  assert.deepEqual(names, ['actions/checkout', 'docker/build-push-action', 'docker/login-action', 'docker/metadata-action',
    'docker/setup-buildx-action', 'docker/setup-qemu-action']);
});

// source guard: counter-check of the guard above on changed copies of the workflow text
test('Workflow Docker-Abbild Gegenprobe: jede Verschlechterung ergibt genau ihren Befund', () => {
  /** Findings after a change to the text. @param {string} a Pattern @param {string} b Replacement @param {string} [compose] Compose text @returns {string[]} */
  const withValue = (a, b, compose = COMPOSE) => {
    assert.ok(WORKFLOW.match(a), `Muster nicht im Workflow: ${a}`);
    return checkWorkflow(WORKFLOW.replace(a, b), compose);
  };
  assert.match(withValue(/(docker\/login-action)@[0-9a-f]{40}/, '$1@v4')[0], /nicht auf SHA gepinnt: docker\/login-action@v4/);
  assert.match(withValue(/(docker\/login-action)@[0-9a-f]{39}\w/, '$1@' + 'a'.repeat(39))[0], /nicht auf SHA gepinnt/);
  assert.match(withValue(/(login-action@[0-9a-f]{40}) # v[\d.]+/, '$1')[0], /Versionskommentar fehlt/);
  assert.deepEqual(withValue(/^permissions:\n {2}contents: read\n {2}packages: write\n/m, ''), ['permissions fehlt']);
  assert.deepEqual(withValue(/ {2}packages: write/, '  packages: write\n  contents: write'), ['permissions ist nicht contents: read + packages: write']);
  assert.deepEqual(withValue('context: layerholm-paket', 'context: .'), ['Kontext ist nicht layerholm-paket']);
  assert.deepEqual(withValue('copy main layerholm-paket', 'copy main x'), ['Bau-Kontext wird nicht wie das Paket zusammengestellt']);
  assert.deepEqual(withValue('linux/amd64,linux/arm64', 'linux/amd64'), ['Plattformen sind nicht amd64 und arm64']);
  assert.deepEqual(withValue('linux/amd64,linux/arm64', 'linux/arm64'), ['Plattformen sind nicht amd64 und arm64']);
  assert.deepEqual(withValue('images: ghcr.io/layerholm/layerholm', 'images: ghcr.io/layerholm/anders'), [
    'Abbildname im Workflow: ghcr.io/layerholm/anders', 'Compose-Abbild ghcr.io/layerholm/layerholm passt nicht zu ghcr.io/layerholm/anders']);
  assert.deepEqual(withValue(/org\.opencontainers\.image\.source=\S+\n/, ''), ['Label org.opencontainers.image.source fehlt']);
});

// source guard: counter-check of the push guard on changed copies of the workflow text
test('Workflow Docker-Abbild Gegenprobe: Push aus Pull Requests ist nicht möglich', () => {
  const onlyTag = 'PUSH_IMAGE: ${{ startsWith(github.ref, \'refs/tags/v\') }}';
  assert.deepEqual(checkPush(WORKFLOW.replace(/PUSH_IMAGE: \$\{\{ .+ \}\}/, onlyTag)), ['PUSH_IMAGE verlangt nicht Push-Ereignis und Tag v*']);
  const broken = WORKFLOW.replace(/PUSH_IMAGE: \$\{\{ .+ \}\}/, 'PUSH_IMAGE: ${{ github.event_name == \'push\' }}');
  assert.deepEqual(checkPush(broken), ['PUSH_IMAGE verlangt nicht Push-Ereignis und Tag v*']);
  assert.ok(checkPush(WORKFLOW.replace("push: ${{ env.PUSH_IMAGE == 'true' }}", 'push: true')).includes('push ist fest an'));
  assert.deepEqual(checkPush(WORKFLOW.replace("if: env.PUSH_IMAGE == 'true'\n        uses: docker/login", 'uses: docker/login')), ['Anmeldung läuft auch ohne Push']);
  assert.deepEqual(checkPush(WORKFLOW.replace('on:\n', 'on:\n  pull_request:\n')), ['Pull-Request- oder release-Auslöser']);
  assert.deepEqual(checkPush(WORKFLOW.replace('  push:\n    tags', '  release:\n    types: [published]\n  push:\n    tags')), ['Pull-Request- oder release-Auslöser']);
  assert.deepEqual(checkPush(WORKFLOW.replace("tags: ['v*']", "branches: ['main']")), ['Auslöser push ist nicht auf Tags v* beschränkt']);
});

// source guard: compose file and workflow are two hand-written files that must name one image; no Docker here
test('Docker-Abbild: Compose nennt dasselbe Abbild wie der Workflow (latest) und behält den Bau aus dem Ordner', () => {
  assert.match(COMPOSE, /^ {4}image: ghcr\.io\/layerholm\/layerholm:latest$/m);
  assert.match(COMPOSE, /^ {4}build:\n {6}context: \.\n {6}dockerfile: Dockerfile$/m, 'Weg 2 (selbst bauen) bleibt erhalten');
  assert.equal(composeImage(COMPOSE.replace('image: ghcr.io/layerholm/layerholm:latest', 'image: layerholm:latest')), 'layerholm');
  const old = COMPOSE.replace('image: ghcr.io/layerholm/layerholm:latest', 'image: layerholm:latest');
  assert.deepEqual(checkWorkflow(WORKFLOW, old), ['Compose-Abbild layerholm passt nicht zu ghcr.io/layerholm/layerholm'], 'der alte Name fällt auf');
  assert.ok(fs.existsSync(path.join(ROOT, 'layerholm/Dockerfile')));
});

// source guard: the same repository address is written in Dockerfile, workflow and package.json; no Docker here
test('Docker-Abbild: Dockerfile setzt das Label source (auch für lokale Bauten), gleich wie der Workflow', () => {
  const source = DOCKERFILE.match(/org\.opencontainers\.image\.source="([^"]+)"/)?.[1];
  assert.equal(source, 'https://github.com/layerholm/layerholm');
  assert.ok(WORKFLOW.includes(`org.opencontainers.image.source=${source}`));
  assert.equal(JSON.parse(read('layerholm/package.json')).repository.url, source);
});

// source guard: the comments of the compose file are the instructions its readers follow
test('Docker-Abbild: Compose-Kommentare versprechen keinen Weg, den es nicht gibt', () => {
  assert.match(COMPOSE, /docker compose pull/);
  assert.match(COMPOSE, /docker login ghcr\.io/);
  assert.match(COMPOSE, /read:packages/);
  assert.match(COMPOSE, /public/);
  assert.doesNotMatch(COMPOSE, /image: layerholm:latest/);
});

// ---- Licenses in the image ----
// source guard: build order of the Dockerfile (no Docker here); what the script writes runs below
test('Docker-Abbild: Dockerfile erzeugt nach apk add die Lizenzliste, und das Skript gehört in die Paketliste', () => {
  const add = DOCKERFILE.indexOf('apk add --no-cache');
  const call = DOCKERFILE.indexOf('sh /tmp/docker-licenses.sh > /usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md');
  assert.ok(add > 0 && call > add, 'Lizenzliste entsteht nach apk add');
  assert.match(DOCKERFILE, /^COPY docker-licenses\.sh \/tmp\/docker-licenses\.sh$/m);
  assert.ok(packageFiles('main').includes('docker-licenses.sh'), 'Skript in der Positivliste, sonst fehlt es im Paket und der Bau scheitert');
  assert.ok(DOCKERFILE.indexOf('apk add') < call && !/apk add[^\n]*\n[^\n]*\n[^\n]*\n[^\n]*apk add/.test(DOCKERFILE), 'kein weiteres apk add nach der Liste');
});

const SH = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/sh.exe' : 'sh';

/**
 * Path for the shell (Git Bash on Windows does not know backslashes).
 * @param {string} p path
 * @returns {string}
 */
function toSh(p) {
  return process.platform === 'win32' ? p.replace(/\\/g, '/') : p;
}

/**
 * Creates a rebuilt package database and an apk stub. The stub reports the given lines for "apk list" and nothing for "apk policy".
 * @param {string} dir empty folder
 * @param {string[]} listed Lines of "apk list --installed"
 * @returns {NodeJS.ProcessEnv} Environment for the script
 */
function fakeApk(dir, listed) {
  fs.writeFileSync(path.join(dir, 'installed'), 'P:alpha\nV:1.0-r0\nL:GPL-2.0-only\no:alpha-src\nc:abc123\n\nP:beta\nV:2.0-r1\nL:MIT\no:beta\n\n');
  fs.writeFileSync(path.join(dir, 'release'), '3.99.0\n');
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bin', 'apk'), `#!/bin/sh\nif [ "$1" = list ]; then printf '%s\\n' ${listed.map((l) => `'${l}'`).join(' ')}; fi\n`, { mode: 0o755 });
  return {
    ...process.env, APK_DB: toSh(path.join(dir, 'installed')), ALPINE_RELEASE_FILE: toSh(path.join(dir, 'release')),
    PATH: `${toSh(path.join(dir, 'bin'))}:${process.env.PATH}`,
  };
}

test('Docker-Abbild: das Skript macht aus einer nachgebauten Paketdatenbank eine Zeile je Paket', { skip: !fs.existsSync(SH) && process.platform === 'win32' }, async () => {
  const { execFileSync } = await import('node:child_process');
  const dir = tempDir('license-');
  try {
    const env = fakeApk(dir, ['alpha-1.0-r0 x86_64 {alpha-src} (GPL-2.0-only) [installed]', 'beta-2.0-r1 x86_64 {beta} (MIT) [installed]']);
    const out = execFileSync(SH, [path.join(ROOT, 'layerholm/docker-licenses.sh')], { timeout: 300000, env, encoding: 'utf8' });
    assert.match(out, /# Pakete im Docker-Abbild \(Alpine Linux 3\.99\.0\)/);
    assert.match(out, /^\| alpha \| 1\.0-r0 \| GPL-2\.0-only \| .*abc123.*alpha-src.*\|$/m);
    assert.match(out, /^\| beta \| 2\.0-r1 \| MIT \|/m);
    assert.match(out, /^- alpha 1\.0-r0 \(GPL-2\.0-only\)$/m);
    assert.doesNotMatch(out, /^- beta /m);
    for (const needle of ['aports', 'Schriftliches Angebot', 'github.com/layerholm/layerholm/issues', 'keine Rechtsberatung', 'clamav, samba-client, ffmpeg, wget und BusyBox']) {
      assert.ok(out.includes(needle), needle);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Docker-Abbild Gegenprobe: andere Paketzahl bei apk als in der Datenbank, das Skript bricht ab', { skip: !fs.existsSync(SH) && process.platform === 'win32' }, async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = tempDir('license-');
  try {
    const r = spawnSync(SH, [path.join(ROOT, 'layerholm/docker-licenses.sh')], { timeout: 300000, env: fakeApk(dir, ['a', 'b', 'c']), encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /2 Pakete in der Datenbank, aber 3/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// source guard: the licence documents are read by users; they name the file of the image and the offer of the source code
test('Docker-Abbild: THIRD-PARTY.md und LICENSES.md nennen die Datei im Abbild und das Quelltext-Angebot', () => {
  for (const f of ['docs/legal/THIRD-PARTY.md', 'layerholm/THIRD-PARTY.md', 'docs/legal/LICENSES.md']) {
    const t = read(f);
    assert.match(t, /THIRD-PARTY-IMAGE\.md/, f);
  }
  assert.match(read('docs/legal/THIRD-PARTY.md'), /schriftlich an, den Quelltext/);
  assert.equal(read('layerholm/THIRD-PARTY.md').replace(/\r\n/g, '\n'), read('docs/legal/THIRD-PARTY.md').replace(/\r\n/g, '\n'), 'Kopie im Paket gleich der Quelle');
});

// ---- Home Assistant add-on pulls the same image ----
const ADDON = read('homeassistant/layerholm/config.yaml').replace(/\r\n/g, '\n');

// source guard: configuration read by Home Assistant only; no Home Assistant here
test('Add-on: config.yaml nennt dasselbe Abbild ohne Tag (der Tag ist die Version), beide Plattformen, PRINTFILES_DIR kommt aus environment', () => {
  assert.match(ADDON, /^image: ghcr\.io\/layerholm\/layerholm$/m, 'ohne Tag, ohne {arch}: mehrere Plattformen unter einem Namen');
  assert.equal(ADDON.match(/^image: (\S+)$/m)?.[1], WORKFLOW.match(/^\s+images: (\S+)$/m)?.[1]);
  assert.match(ADDON, /^version: "[^"]+"$/m, 'Version in Anführungszeichen');
  assert.match(ADDON, /^arch:\n {2}- aarch64\n {2}- amd64$/m);
  assert.match(ADDON, /^ {2}PRINTFILES_DIR: \/share\/layerholm$/m);
  assert.match(ADDON, /^ {2}DATA_DIR: \/data$/m);
});

test('Add-on: the package removes the line image from config.yaml and sets the version', () => {
  const made = addonConfig(ADDON, '2026.12.9');
  // source guard: `made` is what the function under test returns for the real config.yaml, not the source text
  assert.doesNotMatch(made, /^image:/m);
  // source guard: output of addonConfig
  assert.match(made, /^version: "2026\.12\.9"$/m);
  // source guard: output of addonConfig compared with its input
  assert.equal(made.split('\n').length, ADDON.split('\n').length - 1, 'nothing else is lost');
  // source guard: build-packages.mjs runs the whole check chain and writes into the repository, so it is only asked whether it calls the function
  assert.match(read('tools/build-packages.mjs'), /writeFileSync\(cfgFile, addonConfig\(/);
});

// source guard: two Dockerfiles must start the shared image the same way; no Docker here
test('Add-on: Docker-Abbild und Add-on-Dockerfile nutzen denselben Einstieg und dieselben Benutzer (sonst läuft das geteilte Abbild anders)', () => {
  const ha = read('homeassistant/layerholm/Dockerfile');
  for (const t of [DOCKERFILE, ha]) {
    assert.match(t, /ENTRYPOINT \["layerholm-start"\]/);
    assert.match(t, /adduser -S -u 10100 -G gateway/);
  }
  assert.match(ADDON, /^init: false$/m);
});

// ---- Name of year and month ----
// source guard: the workflow runs only on GitHub Actions; the line is taken from it and executed, the tag rule is read as text
test('Workflow Docker-Abbild: a second release of one day gets the name of year and month as well', { skip: !fs.existsSync(SH) && process.platform === 'win32' }, () => {
  // the line that works out the name, taken from the workflow and really executed
  const line = WORKFLOW.match(/^ +(echo "YEAR_MONTH=.+ >> "\$GITHUB_ENV")$/m)?.[1];
  assert.ok(line, 'line not found');
  for (const tag of ['v2026.12.24', 'v2026.12.24-2']) {
    const r = spawnSync(SH, ['-c', line.replace('>> "$GITHUB_ENV"', '')], { timeout: 300000, env: { ...process.env, RELEASE_TAG: tag }, encoding: 'utf8' });
    assert.equal(r.stdout.trim(), 'YEAR_MONTH=2026.12', r.stderr);
  }
  // source guard: the rule runs only on GitHub Actions; it must give the name for a second release of a day and only when pushing
  assert.match(WORKFLOW, /type=raw,value=\$\{\{ env\.YEAR_MONTH \}\},enable=\$\{\{ env\.PUSH_IMAGE == 'true' && env\.NEWEST_RELEASE == 'true' \}\}/);
});

const NO_SHELL = !fs.existsSync(SH) && process.platform === 'win32';
// source guard: the workflow runs only on GitHub Actions; its lines are taken from it and really executed here
test('Workflow Docker-Abbild: a January release keeps its zeros, latest belongs to the newest release', { skip: !fs.existsSync(SH) && process.platform === 'win32' }, () => {
  /** Run shell text with a release tag. @param {string} script @param {string} tag */
  const run = (script, tag) => spawnSync(SH, ['-c', script], { timeout: 300000, env: { ...process.env, RELEASE_TAG: tag }, encoding: 'utf8' });
  const rule = WORKFLOW.match(/echo "\$RELEASE_TAG" \| grep -Eq '[^']+'/)[0];
  for (const tag of ['v2027.01.01', 'v2026.12.24-2', 'v2026.12.24']) assert.equal(run(rule, tag).status, 0, tag);
  for (const tag of ['v1', 'main', 'v2027.1.1', 'v2027.01.01;x']) assert.notEqual(run(rule, tag).status, 0, tag);
  const name = WORKFLOW.match(/^ +(echo "IMAGE_NAME=.+) >> "\$GITHUB_ENV"$/m)[1];
  assert.equal(run(name, 'v2027.01.01').stdout.trim(), 'IMAGE_NAME=2027.01.01');
  const newest = WORKFLOW.match(/NEWEST=\$\(git ls-remote [^|]+\| (.+)\)$/m)[1];
  const tags = ['v2026.12.29', 'v2027.01.01', 'v2026.12.27-2', 'v2027.02.01-rc1'].map((t) => `abc\trefs/tags/${t}`).join('\\n');
  assert.equal(run(`printf '${tags}\\n' | ${newest}`, '').stdout.trim(), 'v2027.01.01');
  assert.doesNotMatch(WORKFLOW, /type=semver/); // refuses a leading zero
});
