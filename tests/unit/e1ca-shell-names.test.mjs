// R32 E1c-a: English names in the shell scripts. New: environment variable YES (old: 'JA'), PACKAGE (old: 'PAKET', only proxmox-install.sh),
// switch --dry-run (old: '--trocken', gateway-https.sh). The old names still apply, the script names the new one. Counter-check per test:
// without the block (or with the old name alone) the value does not apply. In addition: no more German function and variable names in the scripts.
// Usage: node --test tests/unit/e1ca-shell-names.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPT, INSTALL, NOTE, YES_BLOCK, https, run, source, part } from './e1ca-shell-names.helpers.mjs';

test('install.sh: YES wirkt ohne Hinweis', OPT, () => {
  const r = run(`${NOTE}\n${YES_BLOCK}\necho "[\${YES:-}]"`, { YES: '1' });
  assert.match(r.out, /^\[1\]\n$/);
  assert.equal(r.tsv, '');
});

test('install.sh: --remove nimmt YES statt JA als Antwort (kein Nachfragen)', OPT, () => {
  const block = part(INSTALL, 'if [ "${1:-}" = "--remove" ]; then', '\nfi\n');
  /** What the --remove block hands to remove_app with this environment. */
  const call = (/** @type {Record<string, string>} */ env) => run(`set -- --remove\nremove_app() { echo "keep=$1 yes=$2"; }\n${block}`, env).out;
  assert.match(call({ YES: '1' }), /^keep=0 yes=1$/m);
  assert.match(call({}), /^keep=0 yes=0$/m);
});

test('gateway-https.sh: --dry-run ändert nichts und sagt, was passieren würde', OPT, () => {
  const r = https(['--dry-run']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Trockenlauf/);
  assert.equal(r.env, 'GATEWAY_ENABLED=1\n');
  assert.equal(r.caddy, false);
  assert.doesNotMatch(r.out, /veraltet/);
  assert.equal(r.tsv, '');
});

test('Gegenprobe: ohne Schalter läuft gateway-https.sh wirklich (Einstellungen und Caddyfile entstehen)', OPT, () => {
  const r = https([]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.env, /GATEWAY_PROXY=1/);
  assert.equal(r.caddy, true);
});

