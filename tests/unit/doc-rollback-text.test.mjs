// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// The rollback is described the same way everywhere (f12d2-1, f12d2-2, bt12d2-1, l12d2-6, m12d2-2, f12d2-4).
// What is only prose is checked as text; the Docker way back is the tag and start commands, there is nothing to run here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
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

/** Update steps of the Docker way: the previous version is tagged there. @returns {string} */
const dockerUpdate = () => section(read('layerholm/INSTALLATION.md'), '### Aktualisieren (Docker)');

// source guard: the refusal of the installer is a text on the screen of a Linux machine
test('the installer does not take every Linux machine for a Proxmox guest', () => {
  assert.match(read('layerholm/install.sh'), /zurück \(unter Proxmox das Proxmox-Backup\)/);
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
  for (const rel of ['docs/setup.md', 'layerholm/OPERATION.md']) {
    const text = read(rel);
    assert.doesNotMatch(text, /addon_<Kennung>/, rel);
    assert.match(text, /docker exec -it \$\(docker ps -qf 'name=_layerholm\$'\) node server\.js/, rel);
  }
});
