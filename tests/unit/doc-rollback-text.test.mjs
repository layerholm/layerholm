// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// The rollback is described the same way everywhere (f12d2-1, f12d2-2, bt12d2-1, l12d2-6, m12d2-2, f12d2-4).
// The documented Docker commands are executed here; what is only prose is checked as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { rollbackWarning } from '../../layerholm/lib/db/names-rollback.js';
import { APP_SRC, dataAfterUpdate, look, versionFolders, words } from './rollback-fixture.mjs';
import { createMigration } from '../../layerholm/lib/backup/migration.js';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Text of a project file. @param {string} rel @returns {string} */
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
/** @param {string} text @param {string} from heading line start @returns {string} text from the heading up to the next heading of the same or a higher level */
const section = (text, from) => {
  const start = text.indexOf(from);
  assert.ok(start >= 0, from);
  const level = /^#+/.exec(from)?.[0].length ?? 1;
  const rest = text.slice(start + from.length);
  const next = new RegExp(`\\n#{1,${level}} `).exec(rest);
  return next ? rest.slice(0, next.index) : rest;
};

// source guard: the booklets and the README are the instructions themselves; the switches they name run in install-rollback and install-remove
test('f12d2-1, l12d2-6: the booklets and the README name the real rollback, not "install the old version, then restore the state"', () => {
  for (const rel of ['docs/setup.md', 'docs/handbook.md']) {
    const text = read(rel);
    assert.doesNotMatch(text, /die vorige Fassung einspielen und dann diesen Stand/, rel);
    assert.match(text, /install\.sh --rollback --yes/, rel);
    assert.match(text, /Vorige Fassung wiederherstellen/, rel);
  }
  const readme = read('README.md');
  assert.match(readme, /install\.sh --rollback/);
  assert.match(readme, /install\.sh --remove/);
  assert.match(readme, /Vorige Fassung wiederherstellen/);
  assert.match(read('tools/windows/layerholm.iss'), /Name: "\{autoprograms\}\\Layerholm Vorige Fassung wiederherstellen"/, 'the docs name the start menu entry the setup creates');
});

/** The Docker part of "back to the previous version" in the guide. @returns {string} */
const dockerWayBack = () => section(read('layerholm/INSTALLATION.md'), '### Zurück zur vorigen Fassung – Docker');

/** Update steps of the Docker way: the previous version is tagged there. @returns {string} */
const dockerUpdate = () => section(read('layerholm/INSTALLATION.md'), '### Aktualisieren (Docker)');

const OLD_HEADING = '#### Stände vor dem 15.12.2026';
/** The normal way back (previous version from 15.12.2026 on). @returns {string} */
const normalWay = () => dockerWayBack();
/** The way back to a version from before 15.12.2026. @returns {string} */
const oldWay = () => section(read('layerholm/LEGACY-NAMES.md'), OLD_HEADING);

/**
 * Run a documented `docker compose run … node /app/<script> <args>` line without Docker: /app is the program folder, /data the data folder,
 * /tmp an empty folder and /previous the program of the previous version. Environment variables of `-e` are passed on.
 * @param {string} line command as written in the guide
 * @param {string} data data folder
 * @param {string} [program] what /previous holds (default: the program of this version)
 * @returns {{ code: number|null, out: string }}
 */
function runDocumented(line, data, program = APP_SRC) {
  const [, envs, script, args] = /compose run([^\n]*?) (?:layerholm|guest-gateway) node \/app\/(\S+)([^\n`]*)/.exec(line) || [];
  assert.ok(script, `a documented command: ${line}`);
  const previous = tempDir('lh-doc-previous-');
  /** @param {string} v word of the guide @returns {string} */
  const local = (v) => v.replace(/^\/data/, () => data).replace(/^\/tmp$/, () => previous).replace(/^\/previous/, () => program);
  const env = { ...process.env, LAYERHOLM_NO_PROMPT: '1' };
  for (const [, name, value] of envs.matchAll(/-e (\w+)=(\S+)/g)) env[name] = local(value);
  const argv = ['--disable-warning=ExperimentalWarning', path.join(APP_SRC, script), ...args.trim().split(/\s+/).map(local)];
  const r = spawnSync(process.execPath, argv, { env, encoding: 'utf8', timeout: 60000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/** The docker compose commands the guide tells the operator to type. @param {string} [part] @returns {string[]} */
const documentedCommands = (part = oldWay()) => part.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('docker compose run '));

test('bt12d2-1: the documented database commands of the Docker rollback check without changing, then restore the old state and folders', async () => {
  const [check, yes] = documentedCommands().filter((l) => l.includes('names-rollback.js'));
  // source guard: the commands are picked out of the guide by text, then executed below
  assert.ok(check.endsWith('--check') && yes.endsWith('--yes'), `${check} | ${yes}`);
  const data = tempDir('lh-doc-data-');
  const live = await dataAfterUpdate(data, false);
  const before = look(live);
  const checked = runDocumented(check, data);
  assert.equal(checked.code, 0, checked.out);
  assert.deepEqual(look(live), before, '--check changes nothing');
  assert.ok(fs.existsSync(path.join(data, 'printfiles')), '--check renames no folder');
  const done = runDocumented(yes, data);
  assert.equal(done.code, 0, done.out);
  assert.equal(look(live).guests, true, 'the database from before the update is back');
  assert.ok(fs.existsSync(path.join(data, 'druckdateien', 'x.txt')), 'the folders have their old names');
});

/**
 * The data after an update, plus one user with a word that only the new version knows, and a previous version that does not know it.
 * @returns {Promise<{ data: string, live: string, previous: string }>}
 */
async function updatedWithPrevious() {
  const data = tempDir('lh-doc-data-'), live = await dataAfterUpdate(data, false);
  const db = new DatabaseSync(live);
  db.exec("INSERT INTO users (name, pass, role) VALUES ('Doc Anna', 'x', 'view')");
  db.close();
  const previous = tempDir('lh-doc-old-program-');
  versionFolders(tempDir('lh-doc-new-program-'), previous, 1);
  return { data, live, previous };
}

test('m1: the documented normal way back runs as written, without a number to look up, and keeps the data', async () => {
  const commands = documentedCommands(normalWay()).filter((l) => l.includes('names-rollback.js'));
  // source guard: the commands are picked out of the guide by text, then executed below
  assert.equal(commands.length, 2, commands.join(' | '));
  const [check, back] = commands;
  // source guard: the commands of the guide, run below
  assert.ok(check.endsWith('--check') && back === check.slice(0, -' --check'.length), `${check} | ${back}`);
  // source guard: the normal way needs no number and renames no folder by hand
  assert.doesNotMatch(normalWay(), /--names-version|mv data\/gateway/);
  const { data, live, previous } = await updatedWithPrevious();
  const before = words(live);
  const checked = runDocumented(check, data, previous);
  assert.equal(checked.code, 0, checked.out);
  assert.match(checked.out, /Werte: zurücksetzen nötig/);
  assert.deepEqual(words(live), before, '--check changes nothing');
  const done = runDocumented(back, data, previous);
  assert.equal(done.code, 0, done.out);
  assert.ok(!words(live).roles.includes('view'), `the stored word is the old one again: ${words(live).roles}`);
  assert.equal(words(live).roles.length, before.roles.length, 'nobody is lost');
});

/**
 * Run a documented gateway command on a gateway folder with the file names of this version.
 * @param {string} command command as written in the guide
 * @returns {{ names: string[], code: number|null, out: string }} files of the folder afterwards
 */
function onGatewayFolder(command) {
  const data = tempDir('lh-doc-gateway-'), gateway = path.join(data, 'gateway');
  fs.mkdirSync(path.join(gateway, 'files'), { recursive: true });
  fs.writeFileSync(path.join(gateway, 'sync-key.json'), '{"key":"ab"}\n');
  const r = runDocumented(command, data);
  return { names: fs.readdirSync(gateway).sort(), ...r };
}

test('m1: the documented gateway commands of the normal way keep the folder of a previous version that knows its names', () => {
  const commands = documentedCommands(normalWay()).filter((l) => l.includes('--names-back-for'));
  // source guard: both compose layouts must be described; the commands run below
  assert.equal(commands.length, 2);
  for (const command of commands) {
    const r = onGatewayFolder(command);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.names, ['files', 'sync-key.json'], r.out);
  }
});

// source guard: the shell commands around the tool (copy the old program out of its image, tag, start) are for the reader
test('m1: the normal way takes the old program out of its image before the tool reads it', () => {
  const way = normalWay();
  const order = ['docker compose stop', 'docker create --name layerholm-vorige layerholm:vorige', 'docker cp layerholm-vorige:/app/. vorige-app',
    '--check', '--names-back-for /previous/gateway', 'docker tag layerholm:vorige ghcr.io', 'rm -rf vorige-app\n   ```\n'];
  const at = order.map((needle) => way.lastIndexOf(needle));
  assert.ok(at.every((place, i) => place >= 0 && (!i || place > at[i - 1])), `order: ${at}`);
});

test('m1: the tool refuses an empty folder and a version from before 15.12.2026, and names no Proxmox backup in a container', async () => {
  const { data, live } = await updatedWithPrevious();
  const older = tempDir('lh-doc-older-program-');
  fs.mkdirSync(path.join(older, 'lib', 'db'), { recursive: true });
  const before = words(live);
  const tool = path.join(APP_SRC, 'lib', 'db', 'names-rollback.js');
  /** @param {string} previous folder @returns {{ status: number|null, stderr: string }} */
  const run = (previous) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', tool, '--data', data, '--values-back', '--previous', previous],
    { encoding: 'utf8', timeout: 60000 });
  for (const [previous, why] of [[tempDir('lh-doc-empty-'), /kein Programm der vorigen Fassung/], [older, /älter als der 15\.12\.2026/]]) {
    const r = run(String(previous));
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /** @type {RegExp} */ (why));
  }
  assert.deepEqual(words(live), before, 'nothing changed');
});

// source guard: the refusal of the installer is a text on the screen of a Linux machine
test('the installer does not take every Linux machine for a Proxmox guest', () => {
  assert.match(read('layerholm/install.sh'), /zurück \(unter Proxmox das Proxmox-Backup\)/);
});

test('m1: without the copy from before the update a container is not told to restore a Proxmox backup', () => {
  const plan = /** @type {any} */ ({ needed: true, reason: 'x', copy: null });
  const was = process.env.LAYERHOLM_CONTAINER;
  try {
    process.env.LAYERHOLM_CONTAINER = '1';
    assert.doesNotMatch(rollbackWarning(plan), /Proxmox/);
    process.env.LAYERHOLM_CONTAINER = '0';
    assert.match(rollbackWarning(plan), /Sicherung des Rechners zurück \(unter Proxmox das Proxmox-Backup\)/);
  } finally {
    if (was === undefined) delete process.env.LAYERHOLM_CONTAINER; else process.env.LAYERHOLM_CONTAINER = was;
  }
});

test('rel-ha: both documented gateway commands give the gateway folder its old names', () => {
  const commands = documentedCommands().filter((l) => l.includes('--names-back-for'));
  // source guard: both compose layouts must be described; the commands run below
  assert.equal(commands.length, 2, 'gateway inside the app container and in its own container');
  for (const command of commands) {
    const r = onGatewayFolder(command);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.names.includes('sync-schluessel.json') && r.names.includes('dateien'), `old names: ${r.names}\n${r.out}`);
  }
});

// source guard: order of the steps, warnings and shell commands (docker tag, mv) that only the reader carries out; the node commands run above
test('bt12d2-1, rel-ha: the Docker rollback restores the data first, renames the folders back, warns, and names the old images', () => {
  const whole = dockerWayBack(), update = dockerUpdate(), docker = oldWay();
  for (const needle of ['docker compose stop', 'vorher-rueckweg', 'geht dabei verloren']) assert.ok(docker.includes(needle), needle);
  const back = docker.indexOf('--names-back-for');
  const data = docker.indexOf('names-rollback.js --data /data --previous /tmp --yes');
  const rename = docker.indexOf('mv data/gateway data/pforte');
  assert.ok(back > 0 && data > back && rename > data, 'order: names-back-for, then names-rollback --yes, then mv');
  assert.ok(data < docker.indexOf('docker tag layerholm:vorige ghcr.io'), 'data before image');
  assert.match(docker.slice(back - 200, back + 60), /--user 10100/, 'the gateway tool runs as the gateway user, the folder belongs to it');
  assert.match(docker, /kein weiteres `docker compose run` mit dem neuen Abbild/, 'run re-renames the folders at start');
  assert.match(update, /`layerholm:latest`/, 'old compose files name the image layerholm:latest');
  assert.match(update, /docker tag ghcr\.io\/layerholm\/layerholm:latest layerholm:vorige/, 'compose files up to 0eb36edf name the ghcr image');
  for (const part of [whole, update, docker]) assert.equal((part.match(/^\s*```/gm) || []).length % 2, 0, 'every code block is closed');
});

// source guard: run 19, M1. Repeating the update (abort, repair) must not tag the new version as the previous one; only the reader can leave the line out
test('M1: the Docker guides say to tag the previous version only once per new version, before the tag commands', () => {
  const guide = dockerUpdate(), compose = read('layerholm/docker-compose.yml');
  const warning = guide.indexOf('nur einmal je neuer Fassung');
  const tag = guide.indexOf('docker tag ghcr.io/layerholm/layerholm:latest layerholm:vorige');
  assert.ok(warning > 0 && warning < tag && tag < guide.indexOf('docker compose pull'), `${warning} ${tag}`);
  assert.ok(compose.indexOf('only once per new version') > 0 && compose.indexOf('only once per new version') < compose.indexOf('Way 1: docker tag'));
});

// source guard: prose of the guides and one comment in the entrypoint: the old folder name must not be told to anyone
test('f12d2-2: the key renewal names the folder gateway, not pforte, for Docker and the add-on', () => {
  for (const rel of ['layerholm/OPERATION.md', 'docs/handbook.md']) {
    const text = read(rel);
    assert.match(text, /im Ordner `gateway` des Datenordners/, rel);
    assert.doesNotMatch(text, /im Ordner `pforte` des Datenordners/, rel);
  }
  assert.doesNotMatch(read('docs/architecture.md'), /\/data\/pforte/);
  assert.doesNotMatch(read('layerholm/docker-entrypoint.sh'), /eigener Ordner \/data\/pforte/);
});

// source guard: cross reference from one document into the chapters of another
test('m12d2-2: INSTALLATION.md points to chapters 2 (install) and 1 (requirements) of the booklet', () => {
  const booklet = read('docs/setup.md');
  assert.match(booklet, /## 1\. Systemanforderungen/);
  assert.match(booklet, /## 2\. Installieren in 15 Minuten/);
  assert.match(read('layerholm/INSTALLATION.md'), /Kapitel 2; Systemanforderungen in Kapitel 1\)/);
});

/** File name the app delivers for the migration download (database only). @returns {Promise<string>} */
async function migrationFileName() {
  const data = tempDir('lh-doc-export-'), db = new DatabaseSync(path.join(data, 'layerholm.db'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  /** The export sends the file itself; nothing else of the server answers here. */
  const nothing = () => 0;
  const deps = /** @type {any} */ ({ db, DATA_DIR: data, HttpError: Error, send: nothing, userCount: nothing, version: 'x', today: () => '2026-12-23' });
  const res = Object.assign(new PassThrough(), { head: /** @type {Record<string, string>} */ ({}),
    /** Keeps the headers. @param {number} _status @param {Record<string, string>} head */
    writeHead(_status, head) { this.head = head; } });
  res.resume();
  try {
    await createMigration(deps).handle(/** @type {any} */ ({ method: 'GET' }), /** @type {any} */ (res), ['migration', 'export'],
      new URL('http://x/api/migration/export?only=db'), { role: 'admin' });
  } finally { db.close(); }
  return /filename="([^"]+)"/.exec(res.head['Content-Disposition'])?.[1] ?? '';
}

test('f12d2-4: the docs name the file the app really delivers (layerholm-migration)', async () => {
  const name = await migrationFileName();
  assert.equal(name, 'layerholm-migration-2026-12-23-database-only.tar');
  // source guard: the booklet names the delivered file with JJJJ-MM-TT as the date, and no document names the files of the old versions
  assert.ok(read('docs/setup.md').includes(name.replace('2026-12-23-database-only', 'JJJJ-MM-TT')), `the booklet names ${name}`);
  // source guard: no document may name the files of the old versions
  assert.doesNotMatch(read('docs/setup.md'), /layerholm-umzug-JJJJ/);
  // source guard: no document may name the files of the old versions
  assert.doesNotMatch(read('docs/glossary.md'), /layerholm-medien-JJJJ/);
});

// source guard: two developer documents state the same naming rule; how HOST is read runs in server-start.test ("HOST schlägt alles")
test('j12d2-1: one rule for environment variables in both places', () => {
  assert.match(read('docs/checklists.md'), /Every new variable is called `LAYERHOLM_<NAME>`/);
  assert.match(read('docs/tests-and-checks.md'), /New variables are called `LAYERHOLM_<NAME>`/);
});

// source guard: run 19, N3. The add-on container is called addon_<repo>_layerholm or app_<repo>_layerholm, depending on Home Assistant; a command that only
// the reader types has to find it by itself (checked on the Home Assistant test machine: the filter returns app_local_layerholm)
test('N3: no guide names the add-on container, the command finds it', () => {
  for (const rel of ['docs/setup.md', 'layerholm/OPERATION.md', 'layerholm/lib/auth/encryption-off.js']) {
    const text = read(rel);
    assert.doesNotMatch(text, /addon_<Kennung>/, rel);
    assert.match(text, /docker exec -it \$\(docker ps -qf 'name=_layerholm\$'\) node server\.js/, rel);
  }
});
