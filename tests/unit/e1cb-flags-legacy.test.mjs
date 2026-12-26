// german-all: allow legacy names (old German switch names of the server tools still work and say so)
// R32 E1c-b: the German switches of the server tools got English names, the old ones still work and say so:
// names-rollback.js ('--vorige'/'--pruefen'/'--ja'), gateway/server.js ('--schluessel-erzeugen'/'--trennung-pruefen'), shared/sync-check.mjs ('--schreiben').
// Callers that may talk to an OLDER installed version (install.sh names_tool, rollback-windows.ps1 Invoke-Tool) read the tool and send what it knows.
// Counter-check: without legacyFlagsTranslate in main() the old switches are rejected (usage error 1); with the new switches sent to an old tool the same.
// Run: node --test tests/unit/e1cb-flags.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { legacyFlagsTranslate, legacyNameNote } from '../../layerholm/lib/core/legacy-flags.js';
import { main, OLD_FLAGS } from '../../layerholm/lib/db/names-rollback.js';
import { dataAfterUpdate, versionFolders } from './rollback-fixture.mjs';
import { run as gatewayRun } from '../gateway-helpers.mjs';
import { SCRIPT, SKIP as INSTALL_SKIP, environment, run as gatewayInstall } from './install-gateway.helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';
import { BASH } from './shell-probe.helpers.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
/** Temporary folder. @param {string} prefix name prefix @returns {string} */
const tmp = (prefix) => tempDir(prefix);
/** The hint text of a tool. @param {string} old old name @param {string} now new name @returns {string} */
const NOW_HINT = (old, now) => `Hinweis: ${old} ist veraltet, bitte ${now} verwenden (der alte Name gilt vorerst weiter).`;

test('legacyFlagsTranslate: neue Namen, ein Hinweis je Name, Vermerk, Reihenfolge und Fremdes bleiben', () => {
  const dir = tmp('lh-flags-'), said = /** @type {string[]} */ ([]);
  const out = legacyFlagsTranslate(['--data', dir, '--vorige', 'x', '--ja', '--ja', '--no-prompt'], OLD_FLAGS, { dataDir: dir, say: (l) => said.push(l) });
  assert.deepEqual(out, ['--data', dir, '--previous', 'x', '--yes', '--yes', '--no-prompt']);
  assert.deepEqual(said, [NOW_HINT('--vorige', '--previous'), NOW_HINT('--ja', '--yes')]);
  const rows = fs.readFileSync(path.join(dir, 'legacy-names.tsv'), 'utf8').trim().split('\n').map((l) => l.split('\t'));
  assert.deepEqual(rows.map((r) => r.slice(1)), [['--vorige', '--previous'], ['--ja', '--yes']]);
  assert.ok(rows.every((r) => !Number.isNaN(Date.parse(r[0]))));
  assert.deepEqual(legacyFlagsTranslate(['--previous', '--yes'], OLD_FLAGS, { say: () => assert.fail('no hint for the new names') }), ['--previous', '--yes']);
});

/** Run main() with the console captured. @param {string[]} args @returns {Promise<{ rc: number, lines: string[] }>} */
async function capture(args) {
  const lines = /** @type {string[]} */ ([]), log = console.log;
  /** Collect instead of print. @param {...unknown} a arguments @returns {void} */
  console.log = (...a) => { lines.push(a.join(' ')); };
  try { return { rc: await main(args), lines }; } finally { console.log = log; }
}

test('names-rollback.js: alte Schalter geben dasselbe Ergebnis wie die neuen, mit Hinweis und Vermerk', async () => {
  const root = tmp('lh-flags-rb-'), data = path.join(root, 'data'), app = path.join(root, 'app'), alt = path.join(root, 'alt');
  for (const d of [data, app, alt]) fs.mkdirSync(d, { recursive: true });
  versionFolders(app, alt, false);
  await dataAfterUpdate(data, false);
  const modern = await capture(['--data', data, '--previous', alt, '--check']);
  assert.equal(modern.rc, 0);
  assert.ok(!modern.lines.some((l) => l.startsWith('Hinweis:')), 'neue Namen: kein Hinweis');
  assert.ok(!fs.existsSync(path.join(data, 'legacy-names.tsv')));
  const old = await capture(['--data', data, '--vorige', alt, '--pruefen']);
  assert.equal(old.rc, 0, 'alte Namen: derselbe Rückgabewert');
  assert.deepEqual(old.lines.filter((l) => l.startsWith('Hinweis:')), [NOW_HINT('--vorige', '--previous'), NOW_HINT('--pruefen', '--check')]);
  assert.match(fs.readFileSync(path.join(data, 'legacy-names.tsv'), 'utf8'), /\t--vorige\t--previous\n.*\t--pruefen\t--check\n$/);
  assert.equal((await capture(['--data', data, '--vorige', alt])).rc, 2, 'ohne --yes ändert nichts (Rückgabe 2), auch mit dem alten Namen für die Daten');
  assert.match((await capture(['--data', data, '--previous', alt])).lines.join('\n'), /--yes anhängen/);
});

test('gateway/server.js: --schluessel-erzeugen und --trennung-pruefen gelten weiter und nennen den neuen Namen', () => {
  const data = tmp('lh-flags-gw-');
  const old = gatewayRun(data, {}, '--schluessel-erzeugen');
  assert.equal(old.code, 0, old.text);
  assert.ok(old.text.includes(NOW_HINT('--schluessel-erzeugen', '--create-key')), old.text);
  assert.ok(fs.existsSync(path.join(data, 'sync-key.json')));
  const again = gatewayRun(data, {}, '--create-key');
  assert.equal(again.code, 1, 'der Schlüssel wird nie überschrieben');
  assert.ok(!again.text.includes('veraltet'), 'neuer Name: kein Hinweis');
  const check = gatewayRun(data, {}, '--trennung-pruefen');
  assert.ok(check.text.includes(NOW_HINT('--trennung-pruefen', '--check-separation')), check.text);
  assert.match(check.text, /Trennung von der App:/);
});

test('shared/sync-check.mjs: --schreiben gilt weiter mit Hinweis, --write ohne', () => {
  /** @param {string[]} args switches @returns {import('node:child_process').SpawnSyncReturns<string>} result */
  const run = (args) => spawnSync(process.execPath, [path.join(ROOT, 'layerholm', 'shared', 'sync-check.mjs'), ...args], { timeout: 300000, encoding: 'utf8' });
  const old = run(['--schreiben']), now = run(['--write']);
  assert.equal(old.status, 0);
  assert.ok(old.stderr.includes(NOW_HINT('--schreiben', '--write')));
  assert.equal(now.status, 0);
  assert.equal(now.stderr, '');
});

// source guard: the body of names_tool is cut out of install.sh and run below; the old switch names must come from the alias table, not from a second hand-written list
test('install.sh names_tool: ein Werkzeug mit --previous bekommt die neuen Schalter, ein älteres die alten (Rückweg)', { skip: !BASH && 'kein bash' }, () => {
  const sh = fs.readFileSync(path.join(ROOT, 'layerholm', 'install.sh'), 'utf8');
  const start = sh.indexOf('names_tool() {'), body = sh.slice(start, sh.indexOf('\n}\n', start) + 3);
  assert.ok(start > 0 && body.includes('alias_old flag --previous'), 'the old switch names come from the table (kind flag)');
  const aliasBlock = sh.slice(sh.indexOf('# Old names of package 1'), sh.indexOf('\nalias_env\n'));
  /** @param {string} toolText @param {string[]} call @returns {string} what node received */
  const received = (toolText, call) => {
    const app = tmp('lh-flags-sh-');
    fs.mkdirSync(path.join(app, 'lib', 'db'), { recursive: true });
    fs.writeFileSync(path.join(app, 'lib', 'db', 'names-rollback.js'), toolText);
    const script = `node() { printf '%s|' "$@"; }\nAPP_DIR='${app.replace(/\\/g, '/')}'; DATA_DIR=/d\n${aliasBlock}\n${body}\nnames_tool ${call.join(' ')}`;
    return spawnSync('bash', ['-c', script], { timeout: 300000, encoding: 'utf8' }).stdout;
  };
  const NEW = "args.includes('--previous')", OLD = "args.includes('--vorige')";
  assert.match(received(NEW, ['check', '/p']), /\|--data\|\/d\|--previous\|\/p\|--check\|$/);
  assert.match(received(NEW, ['yes', '/p', '--no-warning']), /--previous\|\/p\|--yes\|--no-warning\|$/);
  assert.match(received(NEW, ['auto', '/p', '--no-warning']), /--previous\|\/p\|--auto\|--no-warning\|$/);
  assert.match(received(OLD, ['check', '/p']), /\|--data\|\/d\|--vorige\|\/p\|--pruefen\|$/);
  assert.match(received(OLD, ['yes', '/p', '--no-warning']), /--vorige\|\/p\|--ja\|--no-warning\|$/);
  assert.match(received(OLD, ['auto', '/p', '--no-warning']), /--vorige\|\/p\|--auto\|--no-warning\|$/);
  assert.ok(!received(OLD, ['check', '/p']).includes('--previous'));
});

test('install.sh calls the helper commands of the gateway with the current names', INSTALL_SKIP, () => {
  const u = environment();
  const r = gatewayInstall(u, 'gateway_setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(u.pdir, 'sync-key.json')), 'the key command ran');
  assert.match(r.stdout, /Trennung von der App/, 'the separation check ran');
  assert.ok(!/veraltet/.test(r.stdout + r.stderr), 'no tool complains about an old switch');
  // source guard: the same calls also sit in branches this run does not reach (preflight, rollback)
  assert.doesNotMatch(SCRIPT, /--schluessel-erzeugen|--trennung-pruefen/);
});
