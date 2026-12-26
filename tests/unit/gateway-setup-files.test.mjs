// Guest gateway: configuration, key file, schema steps, version numbers and packaging rules

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ConfigError, loadConfig, readEnvText } from '../../layerholm/gateway/lib/config.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { loadKey, putKeyOn } from '../../layerholm/gateway/lib/keys.js';
import { folder } from './gateway-config.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { oldNameOf } from '../../layerholm/gateway/lib/route-aliases.js';
import { keyFilePath } from '../../layerholm/lib/gateway/gateway-start.js';
import { STRICT, gatewayFilesList, gatewayWithoutStrictPattern } from '../../tools/type-check.mjs';
import { fileURLToPath } from 'node:url';
import { SCHEMA_VERSION } from '../../layerholm/gateway/lib/db-schema.js';
import crypto from 'node:crypto';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { GATEWAY_VERSION, PROTOCOL_LATEST } from '../../layerholm/shared/protocol.js';

// ---------- gateway config ----------
// Configuration, key file and database of the guest gateway.

test('Standard: aus, Ports 3100 und 3101, interner Port nur auf der eigenen Adresse', () => {
  const k = loadConfig({ GATEWAY_DATA_DIR: folder() });
  assert.equal(k.enabled, false);
  assert.deepEqual([k.port, k.syncPort, k.syncHost, k.windowSec], [3100, 3101, '127.0.0.1', 120]);
});

test('an nur mit GATEWAY_ENABLED=1 (oder true), nichts anderes schaltet ein', () => {
  const d = folder();
  for (const w of ['1', 'true']) assert.equal(loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_ENABLED: w }).enabled, true, w);
  for (const w of ['0', '', 'no', 'maybe', '2']) assert.equal(loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_ENABLED: w }).enabled, false, w);
});

test('Ports und Adressen sind änderbar; ungültige Werte und gleiche Ports werden abgelehnt', () => {
  const d = folder();
  const k = loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_PORT: '4100', GATEWAY_SYNC_PORT: '4101', GATEWAY_SYNC_HOST: '::1' });
  assert.deepEqual([k.port, k.syncPort, k.syncHost], [4100, 4101, '::1']);
  for (const env of [{ GATEWAY_PORT: 'abc' }, { GATEWAY_PORT: '70000' }, { GATEWAY_PORT: '-1' }, { GATEWAY_PORT: '31.5' }, { GATEWAY_SYNC_HOST: 'localhost' },
    { GATEWAY_PORT: '3100', GATEWAY_SYNC_PORT: '3100' }, { GATEWAY_WINDOW_SEC: '0' }, { GATEWAY_MAX_BODY: '99999999' }]) {
    assert.throws(() => loadConfig({ GATEWAY_DATA_DIR: d, ...env }), ConfigError, JSON.stringify(env));
  }
});

test('gateway.env im Datenordner wird gelesen, die Umgebung hat Vorrang', () => {
  const d = folder();
  fs.writeFileSync(path.join(d, 'gateway.env'), '# Kommentar\nGATEWAY_ENABLED=1\nGATEWAY_PORT = "4200"\nGATEWAY_SYNC_PORT=4201\n');
  const k = loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_PORT: '4300' });
  assert.deepEqual([k.enabled, k.port, k.syncPort], [true, 4300, 4201]);
  assert.deepEqual(readEnvText('A=1\n\n#B=2\nkleiner=3\n'), { A: '1' });
  assert.deepEqual(k.legacyLines, [], 'keine Hinweiszeile beim neuen Namen');
});

test('Schlüssel: anlegen, laden, nie überschreiben, Rechte 600, kaputte Dateien melden den Grund ohne den Schlüssel', () => {
  const file = path.join(folder(), 'sub', 'sync-key.json');
  assert.throws(() => loadKey(file), /fehlt/);
  putKeyOn(file);
  const s = loadKey(file);
  assert.equal(s.version, 1);
  assert.equal(s.key.length, 32);
  assert.throws(() => putKeyOn(file), /nicht überschrieben/);
  assert.equal(loadKey(file).key.equals(s.key), true);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const secret = 'ab'.repeat(31);
  for (const content of ['kein json', '{"version":0,"schluessel":"' + 'ab'.repeat(32) + '"}', `{"version":1,"schluessel":"${secret}"}`, '{"version":1}']) {
    fs.writeFileSync(file, content);
    assert.throws(() => loadKey(file), (e) => !e.message.includes(secret), content);
  }
});

test('Datenbank: Schema 6 mit den Tabellen der Warteschlange, der Konten, Wünsche, Dateien und Fotos, zweites Öffnen ändert nichts, neuere Version wird abgelehnt', () => {
  const file = path.join(folder(), 'gateway.db');
  const db = openDb(file);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name).sort();
  const expected = ['seen_commands', 'files', 'quota', 'invitations', 'events', 'settings', 'ip_log', 'accounts', 'heartbeat', 'messages', 'nonces',
    'invitation_duration', 'sessions', 'wishes', 'wish_photos', 'wish_requests', 'guest_images', 'reset_links', 'workshop_wishes', 'workshop_images'];
  assert.deepEqual(tables, expected.sort());
  db.prepare("INSERT INTO events (kind, created_at) VALUES ('test', 1)").run();
  db.close();
  const again = openDb(file);
  assert.equal(Number(again.prepare('SELECT COUNT(*) n FROM events').get().n), 1);
  again.exec('PRAGMA user_version=99');
  again.close();
  assert.throws(() => openDb(file), /aktualisieren/);
});

// ---------- gateway d2 config ----------
// Audit run 11, round 2 (s2-1 / bk2-1): GATEWAY_INNER_NETWORKS with a prefix must get through loadConfig.

test('s2-1: Netze mit Präfix gehen durch loadConfig, falsche Präfixe nicht', () => {
  const d = tempDir('lh-d2-config-');
  const k = loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_INNER_NETWORKS: '192.168.178.0/24, 10.0.0.0/8, fd00::/8, 192.168.178.5' });
  assert.equal(k.innerNetworks.length, 4);
  for (const wrong of ['192.168.178.0/33', '192.168.178.0/x', 'fd00::/129', '192.168.178.0/', 'abc/24']) {
    assert.throws(() => loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_INNER_NETWORKS: wrong }), ConfigError, wrong);
  }
});

// ---------- gateway key names ----------
// R32 E1b: key file of the gateway: the field is "key" (files from before say "schluessel"), the copy for the app is gateway-key.json (pforte-schluessel.json before).

/** @returns {string} new temp folder */
const dir = () => tempDir('gw-key-');
const HEX = 'ab'.repeat(32);

test('a new key file carries version 1 and "key", and loads again', () => {
  const d = dir(), f = path.join(d, 'sync-key.json');
  putKeyOn(f);
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(j.version, 1);
  assert.match(j.key, /^[0-9a-f]{64}$/);
  assert.equal(loadKey(f).key.toString('hex'), j.key);
});

test('a key file from before (old field name, alias table) and one with "key" both load', () => {
  const d = dir(), OLD_FIELD = oldNameOf('file-key', 'key');
  assert.notEqual(OLD_FIELD, 'key', 'the alias table names another field');
  fs.writeFileSync(path.join(d, 'a.json'), JSON.stringify({ version: 2, [OLD_FIELD]: HEX }));
  fs.writeFileSync(path.join(d, 'b.json'), JSON.stringify({ version: 3, key: HEX }));
  assert.deepEqual([loadKey(path.join(d, 'a.json')).version, loadKey(path.join(d, 'b.json')).version], [2, 3]);
  assert.equal(loadKey(path.join(d, 'a.json')).key.toString('hex'), HEX);
  fs.writeFileSync(path.join(d, 'c.json'), JSON.stringify({ version: 1, key: 'zz' }));
  assert.throws(() => loadKey(path.join(d, 'c.json')), /„key“ muss/);
});

// ---------- gateway strict ----------
// R2 (move of the gateway to layerholm/gateway/): Every file of the gateway must match a pattern of the strictly checked files in tools/type-check.mjs,
// otherwise noImplicitAny would silently drop out for it. The counter-checks show that the guard turns red on a wrong pattern or location.

test('Jede Datei in layerholm/gateway trifft ein strenges Muster', () => {
  const files = gatewayFilesList();
  assert.ok(files.length >= 40, `zu wenige Pforte-Dateien gefunden: ${files.length}`);
  assert.ok(files.includes('layerholm/gateway/server.js') && files.every((d) => d.startsWith('layerholm/gateway/')), 'Pfade ab dem Repository');
  assert.deepEqual(gatewayWithoutStrictPattern(files), []);
});

test('Gegenprobe: das alte Muster (gateway/ an der Wurzel) deckt die Pforte am neuen Ort nicht mehr', () => {
  const files = gatewayFilesList();
  assert.deepEqual(gatewayWithoutStrictPattern(files, [/^pforte\/.*\.js$/]), files, 'alle Dateien fielen heraus');
});

test('Gegenprobe: eine Pforte-Datei an einem anderen Ort und eine fehlende Pforte werden gemeldet', () => {
  assert.deepEqual(gatewayWithoutStrictPattern(['layerholm/gateway/lib/a.js', 'layerholm/gast-pforte/lib/b.js', 'gateway/lib/c.js'], STRICT),
    ['layerholm/gast-pforte/lib/b.js', 'gateway/lib/c.js']);
  const empty = gatewayWithoutStrictPattern(gatewayFilesList('/does/not/exist'));
  assert.equal(empty.length, 1);
  assert.match(empty[0], /no gateway files found/);
});

// ---------- gateway schema steps ----------
// j11-x2: The schema steps of the gateway run in a fixed order (legacy/db-legacy.js, legacyUpgrade). The test pins down order and completeness,
// so that a wrongly inserted or forgotten step is noticed.

const LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'gateway', 'lib');
/** The steps of the old German schema (up to 5) live in db-legacy.js; schema 6 (English names) is created in one piece by db-schema.js. */
const SOURCE = fs.readFileSync(path.join(LIB, '..', 'legacy', 'db-legacy.js'), 'utf8');

// source guard: the order of the upgrade lines is the contract (no gap, no step twice); running an upgrade cannot show a line that is skipped
test('Schemastufen: die Zeilen in legacyUpgrade stehen aufsteigend, jede Stufe genau einmal, die letzte ist SCHEMA_VERSION', () => {
  const lines = [...SOURCE.matchAll(/if \(state < (\d+|SCHEMA_V(\d+)_NR)\) db\.exec\(`BEGIN; \$\{SCHEMA_V(\d+)\}/g)];
  const numbers = lines.map((m) => Number(m[3]));
  assert.deepEqual(numbers, numbers.map((_, i) => i + 1), 'Stufen lückenlos 1, 2, 3 … in dieser Reihenfolge');
  const version = Number(/const LEGACY_SCHEMA_VERSION = (\d+);/.exec(SOURCE)?.[1]);
  assert.equal(numbers[numbers.length - 1], version);
  assert.equal(SCHEMA_VERSION, version + 1, 'the English schema is one step after the last German one');
});

test('Schemastufen: eine neue Datenbank steht nach dem Öffnen auf der neuesten Stufe', () => {
  const folder = tempDir('levels-');
  const db = openDb(path.join(folder, 'a.db'));
  assert.equal(Number(db.prepare('PRAGMA user_version').get().user_version), SCHEMA_VERSION);
  db.close();
});

// ---------- gateway m9 commands ----------
// M9: The gateway no longer knows the commands operation_set and sessions_end_all (the app no longer calls them since the migration was dropped).
// Counter-check: an existing command (sessions_end) keeps working.

/** New command ID. @returns {string} */
const id = () => crypto.randomBytes(8).toString('hex');
/** Commands on an empty database. @returns {ReturnType<typeof createCommands>} */
const layout = () => createCommands({ db: openDb(':memory:'), nowSec: () => 1_800_000_000 });

test('operation_set and sessions_end_all: Unbekannter Befehl, Fehler 400', () => {
  const b = layout();
  for (const kind of ['operation_set', 'sessions_end_all']) {
    assert.throws(() => b.runCommand({ command_id: id(), kind, on: false }), (/** @type {any} */ e) => e.status === 400 && /Unbekannter Befehl/.test(e.message), kind);
  }
});

test('Gegenprobe: sessions_end bleibt bekannt', () => {
  const erg = layout().runCommand({ command_id: id(), kind: 'sessions_end', ext_id: 1 });
  assert.equal(erg.ok, true);
});

// ---------- gateway m7 ha ----------
// Guest gateway M7, backup exclusions in the Home Assistant add-on: data folder and key file of the gateway are listed under backup_exclude.
// Counter-check: a list without the gateway lines (state before M7) does not pass the same check.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = 'homeassistant/layerholm/config.yaml';
const GATEWAY_PATTERN = ['*_layerholm/pforte/*', '*_layerholm/gateway/*', '*_layerholm/pforte-schluessel.json'];

/**
 * Read the entries under backup_exclude from the text of a config.yaml.
 * @param {string} text Content of the file
 * @returns {string[]}
 */
function exceptions(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((z) => /^backup_exclude:/.test(z));
  const list = [];
  for (const z of lines.slice(start + 1)) {
    if (/^\s+#/.test(z)) continue;
    const m = /^\s+-\s+"(.+)"\s*$/.exec(z);
    if (!m) break;
    list.push(m[1]);
  }
  return list;
}

/**
 * Does an HA pattern (only * as a wildcard) match a path?
 * @param {string} pattern pattern from backup_exclude
 * @param {string} path Path in the HA backup
 * @returns {boolean}
 */
const fits = (pattern, route) => new RegExp(`^${pattern.split('*').map((t) => t.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(route);

// source guard: contract with the Home Assistant Supervisor: backup exclusions of the add-on, matched as the Supervisor does; it does not run here
test('Add-on: Pforten-Ordner und Schlüsseldatei sind von der HA-Sicherung ausgenommen', () => {
  const list = exceptions(fs.readFileSync(path.join(ROOT, FILE), 'utf8'));
  for (const m of GATEWAY_PATTERN) assert.ok(list.includes(m), `${m} fehlt unter backup_exclude`);
  assert.ok(list.some((m) => fits(m, 'addon_abc_layerholm/pforte/gateway.db')));
  assert.ok(list.some((m) => fits(m, 'addon_abc_layerholm/pforte-schluessel.json')));
  assert.ok(!list.some((m) => fits(m, 'addon_abc_layerholm/gateway-capsules.json')), 'Kapseln bleiben bewusst in der Sicherung (Neuaufbau braucht sie)');
});

test('Gegenprobe: eine Liste im Stand vor M7 (ohne Pforten-Zeilen) fällt durch dieselbe Prüfung', () => {
  const old = ['backup_exclude:', '  - "*_layerholm/backups/*"', '  # Kommentar', '  - "*_layerholm/layerholm.db"', 'environment:'].join(String.fromCharCode(10));
  const list = exceptions(old);
  assert.deepEqual(list, ['*_layerholm/backups/*', '*_layerholm/layerholm.db']);
  assert.ok(GATEWAY_PATTERN.every((m) => !list.includes(m)));
});

// ---------- version numbers ----------
// j11-5h, j11-6: The version numbers of the gateway are in three places and must match: GATEWAY_VERSION (shared/protocol.js),
// gateway/package.json and the table at the end of protocol.js. Counter-check: set gateway/package.json to another number -> test red;
// raise PROTOCOL_LATEST without a new table row -> test red.

const SOURCE_VERSION_NUMBERS = fs.readFileSync(new URL('../../layerholm/shared/protocol.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PACKAGE = JSON.parse(fs.readFileSync(new URL('../../layerholm/gateway/package.json', import.meta.url), 'utf8'));

// source guard: agreement of package.json with the constant of the code
test('gateway/package.json carries the same number as GATEWAY_VERSION', () => {
  assert.equal(PACKAGE.version, GATEWAY_VERSION);
});

// source guard: texts. The version table is a comment in protocol.js and only readable as text
test('the version table in protocol.js has a row for the current state', () => {
  const lines = [...SOURCE_VERSION_NUMBERS.matchAll(/^\/\/ {3}(\d+) +(\d+\.\d+\.\d+) +/gm)].map((m) => [Number(m[1]), m[2]]);
  assert.ok(lines.some(([p, v]) => p === PROTOCOL_LATEST && v === GATEWAY_VERSION), `table without a row "${PROTOCOL_LATEST}  ${GATEWAY_VERSION}"`);
  assert.deepEqual(lines.map(([p]) => p), lines.map((_, i) => i + 1), 'table has no gaps from 1 on');
  assert.ok(!lines.some(([p]) => p === PROTOCOL_LATEST + 1), 'Gegenprobe: no row beyond the newest protocol (a raise without a row of its own would fail the check above)');
});
