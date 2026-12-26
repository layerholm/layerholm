// Switches and choices of install.sh and the Proxmox installer, as documented

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';
import { rightsEntries } from '../../layerholm/lib/core/operating-hints.js';
import { DOC_YES, DOC_NO } from '../legacy/german-data.mjs';
import { fileURLToPath } from 'node:url';
import { API_ALIASES } from '../../layerholm/lib/http/api-aliases.js';
import { SETTING_RENAMES, TABLE_RENAMES, COLUMN_RENAMES } from '../../layerholm/lib/db/names-migration.js';
import { BASH } from './shell-probe.helpers.mjs';

// ---------- install table ----------
// Unit test R30 and R31: The table of what install.sh changes on the machine is the same in SECURITY.md and
// layerholm/INSTALLATION.md, and every
// path in it appears in install.sh. The permissions table in SECURITY.md matches lib/core/operating-hints.js (path and highest mode).
// Control check: a made-up path in the table is reported as missing.

/** Read a text file of the project (line endings unified). @param {string} p path from the project root @returns {string} */
const read = (/** @type {string} */ p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const INSTALL = read('layerholm/install.sh');
const SECURITY = read('SECURITY.md');
const GUIDE = read('layerholm/INSTALLATION.md');

/**
 * Rows of the first table under a heading.
 * @param {string} text document
 * @param {string} heading Start of the heading (after "## ")
 * @returns {string[][]} cells per row without the header
 */
function table(text, heading) {
  const from = text.indexOf(`## ${heading}`);
  assert.ok(from >= 0, `Überschrift fehlt: ${heading}`);
  const ab = text.slice(from).split('\n').slice(1);
  const start = ab.findIndex((z) => z.startsWith('|'));
  const lines = ab.slice(start).filter((z, i, all) => all.slice(0, i + 1).every((x) => x.startsWith('|')));
  return lines.slice(2).map((z) => z.split('|').slice(1, -1).map((c) => c.trim()));
}
/** Path with forward slashes. @param {string} p @returns {string} */
const slash = (/** @type {string} */ p) => p.replace(/\\/g, '/');
/** First path in backticks of a table cell (empty if none). @param {string} cell @returns {string} */
const firstPath = (/** @type {string} */ cell) => (cell.match(/`(\/[^`]+)`/) || [])[1] || '';

/**
 * Paths that do not appear in install.sh (there folders and service names are variables: $APP_DIR, $DATA_DIR, $GATEWAY_DIR, $NAME, $GATEWAY_NAME).
 * @param {string[]} paths
 * @param {string} script
 * @returns {string[]}
 */
function missingPaths(paths, script) {
  return paths.filter((p) => {
    const without = p.slice(1);
    const service = without.replace(/layerholm-gateway\.service$/, '$GATEWAY_SERVICE.service').replace(/layerholm\.service$/, '$NAME.service');
    const folder = without.replace(/^opt\/layerholm/, '$APP_DIR').replace(/^var\/lib\/layerholm-gateway/, '$GATEWAY_DIR').replace(/^var\/lib\/layerholm/, '$DATA_DIR');
    const variants = [without, service, folder];
    return !variants.some((v) => script.includes(v));
  });
}

// source guard: two documented tables and every path in them against install.sh; the script installs a whole machine and cannot run here
test('R30: gleiche Tabelle in SECURITY.md und INSTALLATION.md, jeder Pfad kommt in install.sh vor', () => {
  const a = table(SECURITY, 'Was install.sh auf dem Rechner ändert');
  const b = table(GUIDE, 'Was install.sh auf dem Rechner ändert');
  assert.ok(a.length >= 10, `zu wenige Zeilen (${a.length})`);
  assert.deepEqual(a, b, 'beide Tabellen sind gleich');
  for (const z of a) assert.equal(z.length, 4, `vier Spalten: ${z[0]}`);
  const paths = a.map((z) => firstPath(z[0]));
  assert.ok(paths.every(Boolean), 'jede Zeile nennt einen Pfad');
  const important = ['/etc/samba/smb.conf', '/etc/caddy/Caddyfile', '/etc/default/layerholm', '/etc/systemd/system/layerholm.service'];
  for (const item of important) assert.ok(paths.includes(item), item);
  assert.deepEqual(missingPaths(paths, INSTALL), []);
});

// source guard: the table has to name what the script and the NodeSource script write (k13b-09)
test('k13b-09: the table lists the NodeSource files and both install logs', () => {
  const paths = table(SECURITY, 'Was install.sh auf dem Rechner ändert').map((z) => z[0]).join(' ');
  const failureLog = INSTALL.match(/layerholm-update-[a-z]+\.log/)?.[0] ?? 'no update log in install.sh';
  for (const file of ['nodesource.sources', 'preferences.d/nodejs', 'nsolid', 'nodesource.gpg', failureLog, 'layerholm-install.log']) {
    assert.ok(paths.includes(file), file);
    assert.ok(INSTALL.includes(file), `install.sh: ${file}`);
  }
});

// source guard: counter-check of the path search above
test('R30 Gegenprobe: ein Pfad, den install.sh nicht kennt, fällt auf', () => {
  assert.deepEqual(missingPaths(['/etc/does-not-exist/invented.conf', '/etc/samba/smb.conf'], INSTALL), ['/etc/does-not-exist/invented.conf']);
});

test('R31: Rechte-Tabelle in SECURITY.md stimmt mit der Prüfung in der App überein', () => {
  const lines = table(SECURITY, 'Was liegt wo, mit welchen Rechten, wer liest mit');
  const expected = rightsEntries('/var/lib/layerholm', { LAYERHOLM_ENV_FILE: '/etc/default/layerholm' });
  for (const e of expected) {
    const z = lines.find((r) => firstPath(r[1]) === slash(e.file));
    assert.ok(z, `Zeile fehlt: ${slash(e.file)}`);
    assert.ok(z[2].includes(`0${e.max.toString(8)}`), `${e.file}: Tabelle nennt ${z[2]}, Prüfung erlaubt 0${e.max.toString(8)}`);
    assert.match(z[4], /Status warnt/, `${e.file}: Spalte „Prüfung“ nennt die Warnung`);
  }
  assert.ok(lines.some((r) => /sync-key\.json/.test(r[1]) && r[2].startsWith('0600')));
  assert.ok(lines.some((r) => /account\.conf/.test(r[1])));
});

test('R31: install.sh zieht die Einstellungsdatei auf höchstens 0640 zu und legt sie mit 0600 an', { skip: !BASH && 'kein bash' }, () => {
  const from = INSTALL.indexOf('if [ ! -f "$ENV_FILE" ]; then\n  cat > "$ENV_FILE"');
  const part = INSTALL.slice(from, INSTALL.indexOf('env_file_rewrite "$ENV_FILE"', from));
  assert.ok(from > 0 && part, 'the settings file part of install.sh was not found'); // source guard: the run below needs this part of the script
  const env = slash(path.join(tempDir('lh-env-'), 'env'));
  /** Run the settings file part with a chmod that only says what it was asked for. */
  const run = () => spawnSync('bash', ['-c', `set -eu\nENV_FILE='${env}'; DATA_DIR=/x\nchmod() { echo "$1"; }\n${part}`], { encoding: 'utf8', timeout: 300000 });
  assert.deepEqual(run().stdout.split('\n').filter(Boolean), ['600', 'g-w,o-rwx'], 'a new file');
  assert.match(fs.readFileSync(env, 'utf8'), /^PORT=3000$/m);
  assert.deepEqual(run().stdout.split('\n').filter(Boolean), ['g-w,o-rwx'], 'an existing file is only narrowed');
});

// ---------- installation tables ----------
// Audit run 12 (m12-3, f12-5): The switch tables in layerholm/INSTALLATION.md (API paths, setting keys, tables, columns,
// environment variables) are hand copies. This test compares each with its source in the code and reports what is missing or extra.
// Control check: a changed row and a missing row are noticed.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DOC = fs.readFileSync(`${ROOT}layerholm/INSTALLATION.md`, 'utf8').replace(/\r\n/g, '\n');

/**
 * Rows of a Markdown table whose header row starts with `header`, as cells without backticks.
 * @param {string} text document
 * @param {string} header Start of the header row, e.g. the old-key column header
 * @returns {string[][]} the cells per row
 */
export function tableRows(text, header) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(header));
  if (start < 0) return [];
  const rows = [];
  for (let i = start + 2; i < lines.length && lines[i].startsWith('|'); i++) {
    rows.push(lines[i].split('|').slice(1, -1).map((c) => c.trim().replace(/`/g, '')));
  }
  return rows;
}

/**
 * Differences between two mappings as a readable list (empty = equal).
 * @param {Map<string, string>} doc Value from the docs
 * @param {Map<string, string>} code Value from the code
 * @returns {string[]}
 */
export function mapDiff(doc, code) {
  const out = [];
  for (const [k, v] of code) if (!doc.has(k)) out.push(`fehlt in der Doku: ${k} → ${v}`); else if (doc.get(k) !== v) out.push(`${k}: Doku ${doc.get(k)}, Code ${v}`);
  for (const k of doc.keys()) if (!code.has(k)) out.push(`nur in der Doku: ${k}`);
  return out;
}

/** Two columns of a table as a mapping. @param {string} header header row @returns {Map<string, string>} */
const pairs = (header) => new Map(tableRows(DOC, header).map((r) => [r[0], r[1]]));

/** Table under a bold heading such as "**Tabellen.**". @param {string} title @returns {Map<string, string>} */
function tableOf(title) {
  const at = DOC.indexOf(`**${title}**`);
  return new Map(tableRows(DOC.slice(at), '| Alter Name').map((r) => [r[0], r[1]]));
}

// source guard: the table in INSTALLATION.md is a hand copy of the migration list
test('Einstellungsschlüssel: die Tabelle nennt alle alten Schlüssel der Migration (f12-5)', () => {
  assert.deepEqual(mapDiff(pairs('| Alter Schlüssel'), new Map(Object.entries(SETTING_RENAMES))), []);
});

// source guard: the tables in INSTALLATION.md are hand copies of the migration lists
test('Tabellen und Spalten der Datenbank: die Tabellen stimmen mit der Migration überein', () => {
  assert.deepEqual(mapDiff(tableOf('Tabellen.'), new Map(Object.entries(TABLE_RENAMES))), []);
  const columns = new Map(Object.entries(COLUMN_RENAMES).flatMap(([t, cols]) => Object.entries(cols).map(([o, n]) => [`${t}.${o}`, `${t}.${n}`])));
  assert.deepEqual(mapDiff(pairs('| Alte Spalte'), columns), []);
});

// source guard: the table in INSTALLATION.md is a hand copy of legacy-env.tsv
test('Umgebungsvariablen: die Tabelle stimmt mit legacy-env.tsv überein', () => {
  const tsv = fs.readFileSync(`${ROOT}layerholm/shared/legacy-env.tsv`, 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  const code = new Map(tsv.map((l) => l.split('\t')).map(([old, now]) => [old, now]));
  assert.deepEqual(mapDiff(pairs('| Alter Name | Neuer Name | Gilt für'), code), []);
});

/** Path without /api/. @param {string} path @returns {string} */
const bare = (path) => path.replace('/api/', '');
/** Subpaths as "old → new, …". @param {Map<string, string>} m @returns {string} */
const words = (m) => [...m].map(([a, b]) => `${a} → ${b}`).join(', ');

// source guard: the table in INSTALLATION.md is a hand copy of the API aliases
test('API-Pfade: die Tabelle stimmt mit api-aliases.tsv überein, auch Unterpfade und „Dauerhaft“ (m12-3)', () => {
  const doc = new Map(tableRows(DOC, '| Alter Bereich')
    .map(([old, area, words, lasting]) => [bare(old), `${bare(area)}|${words === '–' ? '' : words}|${lasting}`]));
  const code = new Map([...API_ALIASES].map(([old, r]) => [old, `${r.area}|${words(r.words)}|${r.lasting ? DOC_YES : DOC_NO}`]));
  assert.deepEqual(mapDiff(doc, code), []);
});

test('Gegenprobe: eine geänderte und eine fehlende Zeile fallen auf', () => {
  const rows = tableRows('| Alter Schlüssel | Neuer Schlüssel |\n|---|---|\n| `a` | `b` |\n| `c` | `x` |\n\nText', '| Alter Schlüssel');
  assert.deepEqual(rows, [['a', 'b'], ['c', 'x']]);
  const diff = mapDiff(new Map(rows.map((r) => [r[0], r[1]])), new Map([['a', 'b'], ['c', 'd'], ['e', 'f']]));
  assert.deepEqual(diff, ['c: Doku x, Code d', 'fehlt in der Doku: e → f']);
});

// ---------- proxmox switches ----------
// proxmox-install.sh passes the install.sh switches of the documentation into the container: only names from a fixed list, only 0 or 1.

const SCRIPT = fs.readFileSync(new URL('../../tools/proxmox/proxmox-install.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const BLOCK = SCRIPT.slice(SCRIPT.indexOf('PASSED_SWITCHES='), SCRIPT.indexOf('HERE="$(cd'));
const SKIP = { skip: spawnSync('bash', ['-c', 'echo ok'], { timeout: 300000, encoding: 'utf8' }).stdout?.trim() !== 'ok' && 'kein bash' };

/** Runs the block with an environment and shows what would be handed to install.sh by the real "env" call. */
function handedOn(extra) {
  const text = `set -euo pipefail\ndie() { echo "DIE $*"; exit 1; }\n${BLOCK}\nenv -i A=1 "\${SWITCH_ARGS[@]}" "$(command -v env)"\n`;
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(NO_|WITH_|SMB_)/.test(k)));
  return spawnSync('bash', ['-c', text], { timeout: 300000, encoding: 'utf8', env: { ...clean, ...extra } });
}

// that the block's result reaches install.sh inside the container is run in tests/unit/installer-tables.test.mjs
test('every documented switch of a new installation reaches install.sh, nothing else', SKIP, () => {
  const all = { NO_SAMBA: '1', SMB_FORCE: '1', NO_CLAMAV: '1', NO_OCR: '0', WITH_GATEWAY: '1', NO_GATEWAY: '0' };
  const r = handedOn({ ...all, SMB_PASSWORD: 'x', APP_PASSWORD: 'x', NO_PROXY: 'localhost' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const [k, v] of Object.entries(all)) assert.match(r.stdout, new RegExp(`^${k}=${v}$`, 'm'), k);
  assert.doesNotMatch(r.stdout, /PASSWORD|NO_PROXY/);
});

test('no switch set: nothing is added; other values are refused', SKIP, () => {
  const none = handedOn({});
  assert.equal(none.status, 0, none.stderr);
  assert.doesNotMatch(none.stdout, /NO_|WITH_|SMB_/);
  for (const bad of ['yes', '1; rm -rf /', '$(id)', '2']) {
    const r = handedOn({ NO_SAMBA: bad });
    assert.equal(r.status, 1, bad);
    assert.match(r.stdout, /DIE NO_SAMBA kann nur 0 oder 1 sein\./);
  }
});

// source guard: texts and contract. INSTALLATION.md names exactly the switches the Proxmox script passes on, and install.sh reads each of them
test('the documentation names exactly the passed switches, and install.sh reads each of them', () => {
  const names = SCRIPT.match(/^PASSED_SWITCHES="([^"]+)"/m)[1].split(' ');
  const doc = fs.readFileSync(new URL('../../layerholm/INSTALLATION.md', import.meta.url), 'utf8');
  const line = doc.split('\n').find((l) => l.includes('(jeweils 0 oder 1) an `install.sh` weiter'));
  const install = fs.readFileSync(new URL('../../layerholm/install.sh', import.meta.url), 'utf8');
  for (const n of names) {
    assert.ok(line.includes(`\`${n}\``), `INSTALLATION.md names ${n}`);
    assert.ok(install.includes(`\${${n}:-0}`), `install.sh reads ${n}`);
  }
});

// ---------- proxmox storage ----------
// bt11-6: The Proxmox installer picks the RAM according to the virus scanner (app and gate about 170 MB, clamd up to 1.9 GB) and passes WITH_CLAMD on to install.sh.
// The whole script runs in bash against stand-ins for pct, pveam, pvesh, pvesm, qm, ip and id that write down every call: what reaches the container
// (memory, swap, environment of install.sh, address shown at the end) is what the script really did.

const ROOT_PROXMOX_STORAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT_PROXMOX_STORAGE = fs.readFileSync(path.join(ROOT_PROXMOX_STORAGE, 'tools', 'proxmox', 'proxmox-install.sh'), 'utf8').replace(/\r\n/g, '\n');
const SKIP_PROXMOX_STORAGE = { skip: spawnSync('bash', ['-c', 'echo ok'], { timeout: 300000, encoding: 'utf8' }).stdout?.trim() !== 'ok' && 'kein bash' };

const STUBS = {
  id: 'echo 0',
  pvesh: 'echo 105',
  pvesm: 'printf "Name Type Status\\nlocal dir active\\n"',
  ip: 'echo "2: vmbr0: <UP>"',
  qm: 'exit 2',
  pveam: 'case "$1" in list) echo "local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst 1MB";; esac',
  // every call of pct goes into calls.log, one line per call; the container has an IPv6 address first
  pct: 'printf "%s|" "$@" >> "$LOG"; echo >> "$LOG"\ncase "$1" in status) exit 2;; exec) case "$*" in *"hostname -I"*) echo "$ADDRESSES";; '
    + '*install.sh*) echo "installiert";; esac;; esac',
};

/**
 * Run the whole installer without a Proxmox host.
 * @param {Record<string, string>} env answers of the questions and switches (no terminal: the environment answers)
 * @param {string} [addresses] what hostname -I in the container says
 * @returns {{ status: number|null, out: string, calls: string[][] }}
 */
function install(env, addresses = 'fd00:1:2:0:3:4ff:fe5:6 192.0.2.218 2001:db8::1') {
  const dir = tempDir('lh-pve-'), bin = path.join(dir, 'bin');
  fs.mkdirSync(path.join(dir, 'layerholm'), { recursive: true });
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(dir, 'layerholm', 'install.sh'), '#!/bin/sh\n');
  for (const [name, body] of Object.entries(STUBS)) fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'proxmox-install.sh'), SCRIPT_PROXMOX_STORAGE);
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(NO_|WITH_|SMB_|YES$|RAM$|PACKAGE$|CT)/.test(k)));
  const start = 'tar -czf layerholm.tar.gz layerholm && export PATH="$PWD/bin:$PATH" LOG="$PWD/calls.log" && bash proxmox-install.sh';
  const r = spawnSync('bash', ['-c', start], { cwd: dir, timeout: 120000, encoding: 'utf8', input: '', env: { ...clean, ADDRESSES: addresses, ...env } });
  const log = path.join(dir, 'calls.log');
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split('|').slice(0, -1)) : [];
  return { status: r.status, out: `${r.stdout}${r.stderr}`, calls };
}

/** Value behind a switch of the "pct create" call. @param {string[][]} calls @param {string} name */
const created = (calls, name) => { const c = calls.find((a) => a[0] === 'create') ?? []; return c[c.indexOf(name) + 1]; };
/** The environment handed to install.sh inside the container. @param {string[][]} calls */
const installEnv = (calls) => (calls.find((a) => a[0] === 'exec' && a.includes('env')) ?? []).filter((a) => /^[A-Z_]+=/.test(a));

test('Proxmox-Installer: Speicher und Swap hängen an clamd, WITH_CLAMD und die Schalter kommen bei install.sh an', SKIP_PROXMOX_STORAGE, () => {
  for (const [clamd, ram, swap] of [['0', '2048', '512'], ['1', '3072', '1024']]) {
    const r = install({ WITH_CLAMD: clamd, NO_SAMBA: '1' });
    assert.equal(r.status, 0, r.out);
    assert.equal(created(r.calls, '--memory'), ram, `memory with WITH_CLAMD=${clamd}`);
    assert.equal(created(r.calls, '--swap'), swap, `swap with WITH_CLAMD=${clamd}`);
    for (const wanted of [`WITH_CLAMD=${clamd}`, 'NO_SAMBA=1']) assert.ok(installEnv(r.calls).includes(wanted), `${wanted}: ${installEnv(r.calls).join(' ')}`);
    assert.doesNotMatch(r.out, /weniger als 3072/);
  }
});

test('Proxmox-Installer: die eigene Speicherzahl gilt, zu wenig mit clamd warnt', SKIP_PROXMOX_STORAGE, () => {
  const r = install({ WITH_CLAMD: '1', RAM: '2500' });
  assert.equal(created(r.calls, '--memory'), '2500', r.out);
  assert.equal(created(r.calls, '--swap'), '1024');
  assert.match(r.out, /Mit clamd sind weniger als 3072 MB knapp/);
});

test('Proxmox-Installer: die Adresse am Ende ist die erste IPv4, auch wenn hostname -I eine IPv6 vorn nennt', SKIP_PROXMOX_STORAGE, () => {
  assert.match(install({}).out, /http:\/\/192\.0\.2\.218:3000/);
  assert.match(install({}, '192.168.1.5 fe80::1').out, /http:\/\/192\.168\.1\.5:3000/);
});
