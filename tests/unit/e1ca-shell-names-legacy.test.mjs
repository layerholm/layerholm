// german-all: allow legacy names (old shell names 'JA', 'PAKET', '--trocken' and the German function names)
// R32 E1c-a: English names in the shell scripts. New: environment variable YES (old: 'JA'), PACKAGE (old: 'PAKET', only proxmox-install.sh),
// switch --dry-run (old: '--trocken', gateway-https.sh). The old names still apply, the script names the new one. Counter-check per test:
// without the block (or with the old name alone) the value does not apply. In addition: no more German function and variable names in the scripts.
// Usage: node --test tests/unit/e1ca-shell-names.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPT, NOTE, YES_BLOCK, https, run as runScript, source, part, INSTALL } from './e1ca-shell-names.helpers.mjs';

/**
 * Run a script part with an environment; the old names 'JA' and 'PAKET' are removed from the inherited one.
 * @param {string} code shell text
 * @param {Record<string, string>} env additional environment variables
 * @returns {{ out: string, tsv: string }}
 */
const run = (code, env) => runScript(code, env, ['JA', 'PAKET']);

test('install.sh: der alte Name JA gilt weiter, mit Hinweis und Vermerk für Mehr › Status', OPT, () => {
  const r = run(`${NOTE}\n${YES_BLOCK}\necho "[\${YES:-}]"`, { JA: '1' });
  assert.match(r.out, /Hinweis: JA ist veraltet, bitte YES verwenden/);
  assert.match(r.out, /\[1\]\n$/);
  assert.match(r.tsv, /\tJA\tYES\n$/);
});

test('install.sh: ist YES gesetzt, wird JA ignoriert (auch YES=0)', OPT, () => {
  const r = run(`${NOTE}\n${YES_BLOCK}\necho "[\${YES:-}]"`, { JA: '1', YES: '0' });
  assert.match(r.out, /JA ist veraltet und wird ignoriert, weil YES gesetzt ist/);
  assert.match(r.out, /\[0\]\n$/);
});

test('Gegenprobe: ohne den Block bleibt YES leer, obwohl JA gesetzt ist', OPT, () => {
  const r = run(`${NOTE}\necho "[\${YES:-}]"`, { JA: '1' });
  assert.match(r.out, /\[\]\n$/);
});

test('gateway-https.sh: der alte Schalter --trocken gilt weiter (Trockenlauf), mit Hinweis und Vermerk', OPT, () => {
  const r = https(['--trocken']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /--trocken ist veraltet, bitte --dry-run verwenden/);
  assert.match(r.out, /Trockenlauf/);
  assert.equal(r.env, 'GATEWAY_ENABLED=1\n');
  assert.equal(r.caddy, false);
  assert.match(r.tsv, /\t--trocken\t--dry-run\n$/);
});

test('install.sh: --remove hört nicht mehr auf den alten Namen JA', OPT, () => {
  const block = part(INSTALL, 'if [ "${1:-}" = "--remove" ]; then', '\nfi\n');
  assert.match(runScript(`set -- --remove\nremove_app() { echo "keep=$1 yes=$2"; }\n${block}`, { JA: '1' }).out, /^keep=0 yes=0$/m);
});

// source guard: the script creates a Proxmox container and cannot run here; the removed names must not return
test('proxmox-install.sh: die alten Namen JA und PAKET gibt es nicht mehr (ein eigenständiges Skript kann keine Tabelle lesen)', () => {
  const text = source('tools/proxmox/proxmox-install.sh');
  assert.doesNotMatch(text, /\bJA\b|\bPAKET\b/);
  assert.match(text, /PACKAGE="\$\{PACKAGE:-\}"/);
});

const SHELL_FILES = ['layerholm/install.sh', 'layerholm/docker-entrypoint.sh', 'layerholm/gateway/gateway-https.sh', 'layerholm/https-setup.sh',
  'tools/proxmox/proxmox-install.sh'];
const OLD_NAMES = new RegExp('\\b(?:gw_umstellen|pforte_einrichten|rueckrollen|zurueck_holen|alte_namen_merken|pforte_wert|abbruch_rollback|pforte_vorbereiten|'
  + 'datenordner_umziehen|'
  + 'datenordner_umbenennen|app_mit_pforte|env_datei_umschreiben|PFORTE_(?:DIENST|DIR|NAME|PROG|SOLL|ZURUECKGEROLLT|PORT_ANZEIGE|SCHLUESSEL_APP)|WURZEL|TAUSCH|VORIGE|TROCKEN|'
  + 'GW_NAME_ALT|GW_NAME_NEU|GW_DIENST_ALT|UPDATE_LAEUFT)\\b');

// source guard: forbidden names over all shell scripts
test('die Skripte tragen keine deutschen Funktions- und Variablennamen aus der Umstellung mehr', () => {
  for (const f of SHELL_FILES) {
    const code = source(f).split('\n').filter((z) => !/^\s*#/.test(z)).join('\n');
    assert.doesNotMatch(code, OLD_NAMES, f);
  }
});

test('Gegenprobe: die Prüfung erkennt einen alten Namen', () => {
  assert.match('gw_umstellen "$1"', OLD_NAMES);
  assert.match('echo "$WURZEL/var"', OLD_NAMES);
  assert.doesNotMatch('gw_switch "$1"; echo "$ROOT_DIR"', OLD_NAMES);
});
