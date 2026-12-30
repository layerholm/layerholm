// Audit run 12 (m12-12): layerholm/https-setup.sh rewrites the Caddyfile (blocks between markers, runs as root). The test runs the script with
// the provider "files" in a practice folder (LAYERHOLM_TEST=1, own Caddyfile, stubs for caddy and systemctl) and checks:
// foreign content stays, the block with the markers is replaced, a second run changes nothing, earlier addresses with their own certificate
// stay as their own block, and a faulty Caddyfile (caddy validate fails) is reset. Control check: without the
// reset lines the broken file would stay; the test demands the old piece back.
// Run: node --test tests/unit/   (without bash it is skipped)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const SCRIPT = fileURLToPath(new URL('../../layerholm/https-setup.sh', import.meta.url)).replace(/\\/g, '/');
const FOREIGN = 'andere-seite.example.de {\n\treverse_proxy 127.0.0.1:8080\n}\n';

/**
 * Create a practice folder with a Caddyfile and certificate files.
 * @param {string} caddyfile contents of the Caddyfile
 * @returns {{ dir: string, cf: string, crt: string, key: string, certs: string }}
 */
function setup(caddyfile) {
  const dir = tempDir('lh-https-').replace(/\\/g, '/');
  const crt = `${dir}/new.crt`, key = `${dir}/new.key`, cf = `${dir}/Caddyfile`;
  fs.writeFileSync(crt, '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n');
  fs.writeFileSync(key, '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n');
  fs.writeFileSync(cf, caddyfile);
  return { dir, cf, crt, key, certs: `${dir}/certs` };
}

/**
 * Run the script with the address neu.example.de and the provider "files".
 * @param {{ cf: string, crt: string, key: string, certs: string }} ctx Practice folder
 * @param {number} [validateRc] Return value of the stub of "caddy validate"
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
function run(ctx, validateRc = 0) {
  const stubs = `caddy() { return ${validateRc}; }; systemctl() { return 0; }; hostname() { echo 192.168.0.5; }; export -f caddy systemctl hostname; `;
  return spawnSync('bash', ['-c', `${stubs}bash "${SCRIPT}" files`], { timeout: 300000,
    input: `neu.example.de\n${ctx.crt}\n${ctx.key}\n`, encoding: 'utf8',
    cwd: path.dirname(ctx.cf), // old blocks name their certificates relative to it: a Caddyfile line with a space in a path would be broken
    env: { ...process.env, LAYERHOLM_TEST: '1', CADDYFILE: ctx.cf, CERT_DIR: ctx.certs },
  });
}

/** Old block with markers (name, certificate files). @param {string} name @param {string} crt @param {string} key @returns {string} */
const oldBlock = (name, crt, key) => `# layerholm-https-start (alt)\n${name} {\n\ttls ${crt} ${key}\n\treverse_proxy 127.0.0.1:3000\n}\n# layerholm-https-end\n`;
/**
 * Count hits.
 * @param {string} text
 * @param {RegExp} re
 * @returns {number}
 */
function count(text, re) {
  return (text.match(re) || []).length;
}

test('https-setup.sh: neuer Block mit Marken, fremde Seite bleibt, zweiter Lauf ändert nichts', { skip: !BASH && 'kein bash' }, () => {
  const ctx = setup(FOREIGN);
  const first = run(ctx);
  assert.equal(first.status, 0, first.stderr + first.stdout);
  const text = fs.readFileSync(ctx.cf, 'utf8');
  assert.ok(text.includes(FOREIGN), 'fremder Block bleibt unverändert');
  const block = /# layerholm-https-start[^\n]*\nneu\.example\.de \{\n\ttls [^\n]*layerholm\.crt [^\n]*layerholm\.key\n/;
  assert.match(text, block);
  assert.match(text, /\treverse_proxy 127\.0\.0\.1:3000\n\}\n# layerholm-https-end\n/);
  assert.ok(fs.existsSync(`${ctx.cf}.before-https`), 'Kopie vor der Änderung liegt daneben');
  assert.ok(fs.existsSync(`${ctx.certs}/layerholm.crt`) && fs.existsSync(`${ctx.certs}/layerholm.key`), 'Zertifikat und Schlüssel sind kopiert');
  const second = run(ctx);
  assert.equal(second.status, 0, second.stderr + second.stdout);
  const again = fs.readFileSync(ctx.cf, 'utf8');
  assert.equal(count(again, /# layerholm-https-start/g), 1, 'nach dem zweiten Lauf steht genau ein Block da');
  assert.equal(again, text, 'zweiter Lauf mit denselben Angaben ändert nichts');
});

test('https-setup.sh: der alte Block wird ersetzt, eine frühere Adresse mit eigenem Zertifikat bleibt als eigener Block', { skip: !BASH && 'kein bash' }, () => {
  const ctx = setup('');
  const oldCrt = 'alt.crt', oldKey = 'alt.key';
  fs.writeFileSync(path.join(ctx.dir, oldCrt), 'x'); fs.writeFileSync(path.join(ctx.dir, oldKey), 'x');
  fs.writeFileSync(ctx.cf, FOREIGN + oldBlock('layerholm.alt.example.de', oldCrt, oldKey));
  assert.equal(run(ctx).status, 0);
  const text = fs.readFileSync(ctx.cf, 'utf8');
  assert.equal(count(text, /# layerholm-https-start/g), 1);
  assert.equal(count(text, /^layerholm\.alt\.example\.de \{$/gm), 1, 'frühere Adresse kommt genau einmal vor');
  assert.match(text, /# layerholm-https-former-start[^\n]*\nlayerholm\.alt\.example\.de \{\n\ttls [^\n]*alt\.crt [^\n]*alt\.key\n[^]*# layerholm-https-former-end/);
  assert.ok(text.includes(FOREIGN));
});

test('https-setup.sh: ohne Zertifikat-Dateien der früheren Adresse fällt ihr Block weg', { skip: !BASH && 'kein bash' }, () => {
  const ctx = setup('');
  fs.writeFileSync(ctx.cf, FOREIGN + oldBlock('layerholm.alt.example.de', '/not/there.crt', '/not/there.key'));
  assert.equal(run(ctx).status, 0);
  assert.doesNotMatch(fs.readFileSync(ctx.cf, 'utf8'), /layerholm\.alt\.example\.de/);
});

test('https-setup.sh: Marken der früheren Fassung werden nicht mehr gelesen und bleiben, wie sie sind', { skip: !BASH && 'kein bash' }, () => {
  const ctx = setup('');
  const old = ['dru', 'ckwerk'].join('');
  const legacy = `# ${old}-https-start\nvorfassung.example.de {\n\treverse_proxy 127.0.0.1:3000\n}\n# ${old}-https-end\n`;
  fs.writeFileSync(ctx.cf, legacy);
  assert.equal(run(ctx).status, 0);
  assert.ok(fs.readFileSync(ctx.cf, 'utf8').startsWith(legacy), 'unbekannte Marken fasst das Skript nicht an');
});

test('https-setup.sh: schlägt „caddy validate“ fehl, steht die alte Caddyfile wieder da und das Skript meldet einen Fehler', { skip: !BASH && 'kein bash' }, () => {
  const original = FOREIGN + oldBlock('layerholm.alt.example.de', '/not/there.crt', '/not/there.key');
  const ctx = setup(original);
  const r = run(ctx, 1);
  assert.equal(r.status, 1, r.stderr + r.stdout);
  assert.match(r.stdout, /Caddyfile wäre fehlerhaft/);
  assert.equal(fs.readFileSync(ctx.cf, 'utf8'), original, 'die alte Fassung ist zurück');
});

test('https-setup.sh: blocks of earlier addresses under the former marker are kept and get today\'s marker', { skip: !BASH && 'kein bash' }, () => {
  const ctx = setup('');
  const former = JSON.parse(fs.readFileSync(new URL('../legacy/https-former.json', import.meta.url), 'utf8')).marker;
  fs.writeFileSync(path.join(ctx.dir, 'alt.crt'), 'x'); fs.writeFileSync(path.join(ctx.dir, 'alt.key'), 'x');
  fs.writeFileSync(ctx.cf, `# ${former}-start\nearlier.example.de {\n\ttls alt.crt alt.key\n\treverse_proxy 127.0.0.1:3000\n}\n# ${former}-end\n`);
  assert.equal(run(ctx).status, 0);
  const text = fs.readFileSync(ctx.cf, 'utf8');
  assert.equal(count(text, /^earlier\.example\.de \{$/gm), 1);
  assert.match(text, /# layerholm-https-former-start[^\n]*\nearlier\.example\.de \{/);
  assert.equal(text.includes(former), false);
});

test('https-setup.sh: a renamed address keeps the old one with a copy of its certificate', { skip: !BASH && 'kein bash' }, () => {
  const ctx = setup('');
  ctx.certs = 'certs'; // relative: a path with a space would break the line in the Caddyfile
  const certs = path.join(ctx.dir, 'certs');
  fs.mkdirSync(certs);
  fs.writeFileSync(`${certs}/layerholm.crt`, 'old certificate');
  fs.writeFileSync(`${certs}/layerholm.key`, 'old key');
  fs.writeFileSync(ctx.cf, oldBlock('layerholm.alt.example.de', `${ctx.certs}/layerholm.crt`, `${ctx.certs}/layerholm.key`));
  assert.equal(run(ctx).status, 0);
  const kept = fs.readFileSync(ctx.cf, 'utf8').match(/layerholm\.alt\.example\.de \{\n\ttls (\S+former\S+\.crt) /);
  assert.equal(kept && fs.readFileSync(path.join(ctx.dir, kept[1]), 'utf8'), 'old certificate');
  assert.equal(run(ctx).status, 0);
  assert.equal(fs.readdirSync(certs).filter((f) => f.endsWith('.crt')).length, 2, 'a run without a rename leaves no further copy');
});
