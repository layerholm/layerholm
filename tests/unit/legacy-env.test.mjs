// german-all: allow legacy names (old environment variable names and old settings file name must keep working)
// R32 stage 2: Old names of the environment variables still apply, with a log line per old variable. The table old -> new is in
// layerholm/shared/legacy-env.tsv (one file); the guest gateway has a mirror that is compared with the table here.
// Counter-checks: legacyEnvApply without takeover -> "alter Name wirkt" red; gateway mirror with one line less -> "Spiegelung" red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LEGACY_ENV, legacyEnvParse, legacyEnvTranslate, legacyEnvApply } from '../../layerholm/shared/legacy-env.js';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { deviations, SHARED_FILES } from '../../layerholm/shared/sync-check.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const APP = fileURLToPath(new URL('../../layerholm', import.meta.url));
const TSV = path.join(APP, 'shared', 'legacy-env.tsv');

test('Tabelle: gut geformt, jeder neue Name englisch und einmalig, kein alter Name zugleich ein neuer', () => {
  assert.ok(LEGACY_ENV.length >= 50, `zu wenige Zeilen: ${LEGACY_ENV.length}`);
  const olds = new Set(LEGACY_ENV.map((e) => e.old)), names = new Set(LEGACY_ENV.map((e) => e.name));
  assert.equal(olds.size, LEGACY_ENV.length, 'alter Name doppelt');
  assert.equal(names.size, LEGACY_ENV.length, 'neuer Name doppelt');
  for (const e of LEGACY_ENV) {
    assert.match(e.old, /^[A-Z][A-Z0-9_]+$/);
    assert.match(e.name, /^[A-Z][A-Z0-9_]+$/);
    assert.ok(!names.has(e.old), `${e.old} ist zugleich ein neuer Name`);
    assert.ok(['app', 'gateway', 'install'].includes(e.scope), `${e.old}: Bereich ${e.scope}`);
  }
  assert.deepEqual(legacyEnvParse('# Kommentar\n\nA_B\tC_D\tapp\r\nE_F\tG_H\n'), [{ old: 'A_B', name: 'C_D', scope: 'app' }, { old: 'E_F', name: 'G_H', scope: 'app' }]);
});

test('Jeder neue Name kommt im Programm oder in den Skripten vor (keine tote Zeile in der Tabelle)', () => {
  const sources = [];
  /** @param {string} dir */
  const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'data') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(js|sh|ps1|md|yml|service)$|Dockerfile$/.test(e.name) && !/legacy-env/.test(e.name)) sources.push(fs.readFileSync(p, 'utf8'));
  } };
  walk(APP);
  const text = sources.join('\n');
  for (const e of LEGACY_ENV) assert.ok(text.includes(e.name) || text.includes(`'${e.name.replace(/^LAYERHOLM_/, '')}'`), `${e.name} (früher ${e.old}) kommt nirgends vor`);
});

test('Übersetzen: alter Name wirkt, neuer Name gewinnt (auch leer), ein leerer alter Name zählt nicht', () => {
  const r = legacyEnvTranslate({ PFORTE_AKTIV: '1', PFORTE_PORT: '4100', GATEWAY_PORT: '4200', DRUCKORDNER_PRIVAT: '' });
  assert.equal(r.values.GATEWAY_ENABLED, '1');
  assert.equal(r.values.GATEWAY_PORT, '4200', 'der neue Name gewinnt');
  assert.equal(r.values.GATEWAY_ENABLED, '1');
  assert.equal(r.values.PRINTFILES_PRIVATE, undefined);
  assert.deepEqual(r.used.map((e) => e.old), ['PFORTE_AKTIV']);
  assert.deepEqual(r.overridden.map((e) => e.old), ['PFORTE_PORT']);
});

test('Anwenden: die Umgebung bekommt die neuen Namen, je alter Variable eine Zeile „veraltet, bitte … verwenden“', () => {
  const env = { KOERPER_LEERLAUF_MS: '5', PFORTE_URL: 'http://127.0.0.1:3101', LAYERHOLM_ENV_DATEI: '/x/env' };
  const lines = [];
  const old = legacyEnvApply(env, (l) => lines.push(l));
  assert.equal(env.BODY_IDLE_MS, '5', 'alter Name wirkt');
  assert.equal(env.GATEWAY_URL, 'http://127.0.0.1:3101');
  assert.equal(env.LAYERHOLM_ENV_FILE, '/x/env');
  assert.equal(lines.length, 3, 'eine Zeile je alter Variable');
  assert.deepEqual(old.sort(), ['KOERPER_LEERLAUF_MS', 'LAYERHOLM_ENV_DATEI', 'PFORTE_URL']);
  for (const l of lines) assert.match(l, /veraltet, bitte [A-Z_]+ verwenden/);
  const none = [];
  legacyEnvApply({ BODY_IDLE_MS: '1' }, (l) => none.push(l));
  assert.deepEqual(none, [], 'ohne alte Namen keine Zeile');
});

// source guard: contract: the gateway ships byte-equal copies of the shared alias program and table
test('Pforte: Tabelle und Programm der Pforte sind Kopien der Dateien in shared/ (Abgleich wie bei den anderen gemeinsamen Dateien)', () => {
  assert.deepEqual(deviations(), [], 'shared/ und gateway/lib/ weichen ab: node layerholm/shared/sync-check.mjs --write');
  assert.ok(SHARED_FILES.includes('legacy-env.js') && SHARED_FILES.includes('legacy-env.tsv'), 'beide stehen im Abgleich');
  assert.equal(fs.readFileSync(path.join(APP, 'gateway', 'lib', 'legacy-env.tsv'), 'utf8'), fs.readFileSync(TSV, 'utf8'));
});

test('Pforte: Konfiguration liest alte Namen aus der Umgebung und aus pforte.env, meldet sie, der neue Name gewinnt', () => {
  const dir = tempDir('lh-lenv-');
  fs.writeFileSync(path.join(dir, 'pforte.env'), 'PFORTE_AKTIV=1\nPFORTE_SYNC_PORT=4201\nGATEWAY_PORT=4300\n');
  const k = loadConfig({ PFORTE_DATA_DIR: dir, PFORTE_PORT: '4100', GATEWAY_SYNC_HOST: '127.0.0.1' });
  assert.equal(k.enabled, true, 'PFORTE_AKTIV aus der Datei wirkt');
  assert.equal(k.syncPort, 4201, 'PFORTE_SYNC_PORT aus der Datei wirkt');
  assert.equal(k.port, 4300, 'der neue Name (aus der Datei) gewinnt gegen den alten (aus der Umgebung), a12b-3');
  assert.equal(k.dataFolder, path.resolve(dir), 'PFORTE_DATA_DIR wirkt');
  assert.equal(k.legacyLines.length, 5, k.legacyLines.join('\n'));
  assert.ok(k.legacyLines.some((l) => /pforte.env ist veraltet, bitte in gateway.env/.test(l)), 'die alte Dateiname wird gemeldet');
  assert.ok(k.legacyLines.every((l) => /veraltet/.test(l)));
  assert.equal(loadConfig({ GATEWAY_DATA_DIR: dir, GATEWAY_ENABLED: '0' }).enabled, false, 'neuer Name der Umgebung vor der Datei');
});

/** Read the functions of the scripts from a file and run them with an environment. @param {string} text @param {Record<string,string>} env */
function bash(text, env) {
  const f = path.join(tempDir('lh-lsh-'), 'lauf.sh');
  fs.writeFileSync(f, text);
  return spawnSync('bash', [f.replace(/\\/g, '/')], { timeout: 300000, encoding: 'utf8', env: { ...process.env, LEGACY_ENV_FILE: TSV.replace(/\\/g, '/'), ...env } });
}

test('docker-entrypoint.sh: alte Namen werden neu gesetzt, der alte fällt weg, eine Zeile je Name', { skip: !BASH && 'kein bash' }, () => {
  const script = fs.readFileSync(path.join(APP, 'docker-entrypoint.sh'), 'utf8').replace(/\r\n/g, '\n');
  const block = script.slice(script.indexOf('# ---- Old names of the environment variables'), script.indexOf('# ---- End old names'));
  const r = bash(`${block}\necho "NEU=\${GATEWAY_ENABLED:-} ALT=\${PFORTE_AKTIV:-} PORT=\${GATEWAY_PORT:-}"`, { PFORTE_AKTIV: '1', PFORTE_PORT: '4100', GATEWAY_PORT: '4200' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /NEU=1 ALT= PORT=4200/);
  assert.match(r.stdout, /PFORTE_AKTIV ist veraltet, bitte GATEWAY_ENABLED verwenden/);
  assert.match(r.stdout, /PFORTE_PORT ist veraltet und wird ignoriert, weil GATEWAY_PORT gesetzt ist/);
});

test('install.sh: alte Namen der Installation gelten weiter (WITH_GATEWAY aus PFORTE_AN, LAYERHOLM_ROOT aus LAYERHOLM_WURZEL)', { skip: !BASH && 'kein bash' }, () => {
  const script = fs.readFileSync(path.join(APP, 'install.sh'), 'utf8').replace(/\r\n/g, '\n');
  const block = script.slice(script.indexOf('# ---- Old names of the environment variables'), script.indexOf('# ---- End old names'));
  const r = bash(`set -euo pipefail\n${block}\necho "G=\${WITH_GATEWAY:-} R=\${LAYERHOLM_ROOT:-} A=$(legacy_old_name GATEWAY_ENABLED)"`,
    { PFORTE_AN: '1', LAYERHOLM_WURZEL: '/tmp/x' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /G=1 R=\/tmp\/x A=PFORTE_AKTIV/);
  assert.match(r.stdout, /PFORTE_AN ist veraltet, bitte WITH_GATEWAY verwenden/);
});

// source guard: text contract: INSTALLATION.md names every row of the alias table, old and new name
test('INSTALLATION.md nennt jede Zeile der Tabelle (alter und neuer Name)', () => {
  const doc = fs.readFileSync(path.join(APP, 'INSTALLATION.md'), 'utf8');
  for (const e of LEGACY_ENV) assert.ok(doc.includes(`| \`${e.old}\` | \`${e.name}\` |`), `${e.old} fehlt in der Tabelle der INSTALLATION.md`);
});
