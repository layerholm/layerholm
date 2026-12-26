// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 E1c-a: English switches and environment variables of the tools (tools/legacy-flags.mjs), the old names still work and report the new one.
// package-contents.mjs: list/copy/legal (old 'liste'/'kopieren'/'recht'). Control check: an unknown command fails, a new name reports nothing.
// Run: node --test tests/unit/tool-flags-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalizeArgs, envValue, OLD_FLAGS, OLD_ENV } from '../../tools/legacy-flags.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
/**
 * Start a tool from tools/.
 * @param {string} file file name
 * @param {string[]} args arguments
 * @param {Record<string, string>} [env] additional environment
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
const tool = (file, args, env = {}) => spawnSync(process.execPath, [path.join(ROOT, 'tools', file), ...args], { timeout: 300000,
  encoding: 'utf8', env: { ...process.env, ...env } });

test('normalizeArgs: alte Schalter werden zu den neuen, andere Argumente bleiben', () => {
  assert.deepEqual(normalizeArgs(['--stand-senken', 'x.js', '--json']), ['--lower-state', 'x.js', '--json']);
  assert.deepEqual(normalizeArgs(['--lower-state']), ['--lower-state']);
});

test('envValue: der neue Name gewinnt, sonst gilt der alte; leer ist gesetzt', () => {
  assert.equal(envValue('IMAGES_OUT', { BILDER_ZIEL: 'alt' }), 'alt');
  assert.equal(envValue('IMAGES_OUT', { BILDER_ZIEL: 'alt', IMAGES_OUT: 'neu' }), 'neu');
  assert.equal(envValue('IMAGES_OUT', {}), undefined);
  assert.equal(envValue('LAYERHOLM_NO_TS', { LAYERHOLM_NO_TS: '' , LAYERHOLM_OHNE_TS: '1' }), '');
});

test('keine Tabelle verweist auf sich selbst oder ein deutsches Ziel', () => {
  for (const now of [...Object.values(OLD_FLAGS), ...Object.values(OLD_ENV)]) assert.doesNotMatch(now, /stand|zeigen|liste|zahlen|pruefen|nacheinander|schriften|ZIEL|OHNE/);
});

test('german-all.mjs: --list wie --liste, der alte Schalter mit Hinweis', () => {
  const fresh = tool('german-all.mjs', ['--list', '--file', 'tools/legacy-flags.mjs']), alt = tool('german-all.mjs', ['--liste', '--file', 'tools/legacy-flags.mjs']);
  assert.equal(fresh.status, 0);
  assert.equal(alt.stdout, fresh.stdout);
  assert.doesNotMatch(fresh.stderr, /deprecated/);
  assert.match(alt.stderr, /--liste is deprecated, please use --list/);
});

test('package-contents.mjs: list/copy/legal, alt liste/kopieren/recht mit Hinweis; Gegenprobe unbekannter Befehl', () => {
  const fresh = tool('package-contents.mjs', ['list', 'main']), alt = tool('package-contents.mjs', ['liste', 'haupt']);
  assert.equal(fresh.status, 0);
  assert.equal(alt.stdout, fresh.stdout);
  assert.match(alt.stderr, /command liste is deprecated, please use list/);
  assert.equal(fresh.stderr, '');
  const out = tempDir('lh-pc-');
  const copy = tool('package-contents.mjs', ['kopieren', 'windows', out]);
  assert.equal(copy.status, 0, copy.stderr);
  assert.match(copy.stderr, /kopieren is deprecated, please use copy/);
  assert.ok(fs.readdirSync(out).length > 0);
  assert.equal(tool('package-contents.mjs', ['recht']).status, 0);
  assert.equal(tool('package-contents.mjs', ['legal']).status, 0);
  const bad = tool('package-contents.mjs', ['quatsch']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Usage: .* list <target> \| copy <target> <folder> \| legal/);
});

// source guard: guide-images.mjs starts Edge and writes pictures into the repository, so it is not run here; it has to read the variable through the alias helper
test('guide-images.mjs liest IMAGES_OUT, der alte Name BILDER_ZIEL gilt weiter', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'guide-images.mjs'), 'utf8');
  assert.match(src, /envValue\('IMAGES_OUT'\)/);
  assert.doesNotMatch(src, /process\.env\.BILDER_ZIEL/);
});

test('type-check.mjs: LAYERHOLM_NO_TS=1 und der alte Name LAYERHOLM_OHNE_TS=1 überspringen ausdrücklich; ohne beides nicht', () => {
  const env = { LAYERHOLM_TS: path.join(os.tmpdir(), 'gibt-es-nicht'), HOME: os.tmpdir(), USERPROFILE: os.tmpdir(), LOCALAPPDATA: os.tmpdir() };
  const fresh = tool('type-check.mjs', [], { ...env, LAYERHOLM_NO_TS: '1' });
  const alt = tool('type-check.mjs', [], { ...env, LAYERHOLM_OHNE_TS: '1' });
  const keins = tool('type-check.mjs', [], env);
  assert.match(fresh.stdout, /explicitly skipped \(LAYERHOLM_NO_TS=1\)/);
  assert.match(alt.stdout, /explicitly skipped/);
  assert.match(keins.stdout, /NOT possible/);
});
