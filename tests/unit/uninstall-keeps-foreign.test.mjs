// Removing Layerholm deletes only what Layerholm created (sec13b-1, -2): lists shared/data-entries.tsv and legacy/data-entries-old.tsv.
// uninstall-windows.ps1 runs for real on a practice folder under the temp folder. Every command that could touch this PC (scheduled
// task, firewall, processes, Start-Process) is a stand-in function that only writes into a log. Counterproof: UNINSTALL_SCRIPT=<old script>.
// Run: node --test tests/unit/uninstall-keeps-foreign.test.mjs   (without PowerShell the script tests are skipped)
// german-all: allow legacy names (old data folder names are part of what is removed)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import { APP_FILES, APP_FOLDER, EXTRA, EXTRA_FOLDER, packageCopy } from '../../tools/package-contents.mjs';
import { KIT_FOLDER } from '../../layerholm/lib/scale/scale-kit.js';
import { PS } from './shell-probe.helpers.mjs';
import { OLD_LIBRARY_FOLDER, OLD_PRINT_FOLDER } from '../legacy/old-folder-names.mjs';

const APP = fileURLToPath(new URL('../../layerholm/', import.meta.url));
const SCRIPT = process.env.UNINSTALL_SCRIPT || path.join(APP, 'uninstall-windows.ps1');
const opts = { skip: !PS && 'no PowerShell' };

/** Rows of a list. @param {string} rel @returns {{ scope: string, type: string, name: string }[]} */
const list = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'))
  .map((l) => { const [scope, type, name] = l.split('\t'); return { scope, type, name }; });
/** Names of one scope. @param {string} rel @param {string} scope @returns {Set<string>} */
const names = (rel, scope) => new Set(list(rel).filter((r) => r.scope === scope).map((r) => r.name));

// source guard: the lists of entries are data that the uninstallers read; this compares them with the package and the rename table
test('the lists name every program part of the package and every data folder name the app renames', () => {
  const program = names('shared/data-entries.tsv', 'program');
  for (const n of [...APP_FILES, ...APP_FOLDER, ...EXTRA.main, ...EXTRA_FOLDER.main, 'gateway', KIT_FOLDER]) assert.ok(program.has(n), `program: ${n}`);
  const known = JSON.parse(fs.readFileSync(path.join(APP, 'lib/core/legacy/data-files.json'), 'utf8'));
  const now = names('shared/data-entries.tsv', 'data'), before = names('legacy/data-entries-old.tsv', 'data');
  for (const [old, name] of Object.entries({ ...known.folders, ...known.files, ...known.e2Files, ...known.keyCopy })) {
    if (name === 'fonts') continue; // the user puts fonts there, the app never creates it
    assert.ok(now.has(name) || now.has(`${name}*`), `new name ${name}`);
    assert.ok(before.has(old), `old name ${old}`);
  }
});

/** Write files into the practice folder. @param {string} root @param {string[]} files */
function plant(root, files) {
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), 'x');
  }
}
/** Is it there? @param {string} root @param {string} rel @returns {boolean} */
const has = (root, rel) => fs.existsSync(path.join(root, rel));

/**
 * PowerShell with stand-ins for everything outside the folder, then the uninstall script.
 * @param {string} app
 * @param {string} log
 * @param {string} processes
 * @returns {string}
 */
function stubs(app, log, processes) {
  return `[Console]::OutputEncoding = [Text.Encoding]::UTF8; function Note($t) { Add-Content -LiteralPath '${log}' -Value $t }
function Get-ScheduledTask { }
function Unregister-ScheduledTask { Note 'unregister' }
function Get-NetFirewallRule { }
function Get-NetTCPConnection { [pscustomobject]@{ OwningProcess = 222 } }
function Get-Process { param($Id, $ErrorAction) [pscustomobject]@{ Id = $Id; ProcessName = 'node' } }
function Stop-Process { param($Id, [switch]$Force, $ErrorAction) Note "stop $Id" }
function Get-CimInstance { param($ClassName, $Filter, $ErrorAction) if ($Filter -like "*node.exe*") { ${processes ? `@(${processes})` : ''} } }
function Start-Process { param($FilePath, $ArgumentList, $WorkingDirectory, $WindowStyle, $Verb, [switch]$Wait)
  if ($FilePath -eq 'cmd.exe') { Note "cmd $ArgumentList" } else { Note "start $FilePath" } }
function Start-Sleep { }
& '${path.join(app, 'uninstall-windows.ps1')}' -Yes
`;
}

/**
 * Practice installation and one run of the uninstall script with stand-ins for everything outside the folder.
 * @param {{ data?: string[], library?: string[], libraryName?: string, app?: string[],
 *   processes?: (app: string) => [number, string][], prepare?: (data: string) => void, ship?: (app: string) => void }} opt
 * @returns {{ root: string, app: string, out: string, log: string }}
 */
function uninstall(opt = {}) {
  const root = fs.realpathSync.native(tempDir('lh-uninst-')); // the long name: TEMP may be a short one (ADMINI~1), PowerShell answers with the long one
  const app = path.join(root, 'program', 'layerholm'), data = path.join(root, 'data'), library = path.join(root, opt.libraryName ?? 'models');
  opt.ship?.(app);
  plant(app,['server.js', 'lib/a.js', 'public/b.js', 'start-windows.ps1', 'uninstall-windows.ps1', ...(opt.app ?? [])]);
  fs.copyFileSync(SCRIPT, path.join(app, 'uninstall-windows.ps1'));
  for (const f of ['shared/data-entries.tsv', 'legacy/data-entries-old.tsv', 'legacy/aliases-p1.tsv']) {
    fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true });
    fs.copyFileSync(path.join(APP, f), path.join(app, f));
  }
  fs.writeFileSync(path.join(app, 'installation.json'), JSON.stringify({ data, library, port: 3000 }));
  plant(data, opt.data ?? ['layerholm.db']);
  if (opt.library) plant(library, opt.library);
  opt.prepare?.(data);
  const log = path.join(root, 'calls.log');
  const processes = (opt.processes?.(app) ?? []).map(([id, cmd]) => `[pscustomobject]@{ ProcessId = ${id}; CommandLine = '${cmd}' }`).join(', ');
  const wrapper = stubs(app, log, processes);
  const file = path.join(root, 'run.ps1');
  fs.writeFileSync(file, `﻿${wrapper}`);
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file],
    { encoding: 'utf8', timeout: 300000, env: { ...process.env, LOCALAPPDATA: path.join(root, 'appdata'), TEMP: root } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return { root, app, out: r.stdout, log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}

test('a foreign file in the library and in the data folder survives, the folder stays and is named', opts, () => {
  const r = uninstall({
    data: ['layerholm.db', 'layerholm.db-wal', '.setup-code.txt.tmp', 'photos/1.jpg', 'library/7/a.stl', 'library/mine.stl', 'notes.txt',
      `${OLD_LIBRARY_FOLDER}/3/b.stl`, `${OLD_PRINT_FOLDER}/x.gcode`],
    library: ['12/cube.stl', '12/preview.png', 'holiday/pic.jpg', 'own.stl'], libraryName: 'Layerholm-Library',
  });
  const data = path.join(r.root, 'data'), models = path.join(r.root, 'Layerholm-Library');
  const gone = ['layerholm.db', 'layerholm.db-wal', '.setup-code.txt.tmp', 'photos', 'library/7', OLD_LIBRARY_FOLDER, OLD_PRINT_FOLDER];
  for (const f of gone) assert.equal(has(data, f), false, `${f} deleted`);
  for (const f of ['notes.txt', 'library/mine.stl']) assert.ok(has(data, f), `${f} stays`);
  assert.equal(has(models, '12'), false, 'model folder deleted');
  for (const f of ['holiday/pic.jpg', 'own.stl']) assert.ok(has(models, f), `${f} stays`);
  assert.match(r.out, /Der Ordner bleibt.*Layerholm-Library/);
  assert.match(r.out, /Der Ordner bleibt.*data/);
  assert.doesNotMatch(r.out, /Daten gelöscht/);
});

test('folders that hold only what Layerholm created are removed', opts, () => {
  const r = uninstall({ data: ['layerholm.db', 'backups/a.db', 'library/1/a.stl'], library: ['2/b.stl'], libraryName: 'Layerholm-Library' });
  assert.equal(has(r.root, 'data'), false);
  assert.equal(has(r.root, 'Layerholm-Library'), false);
  assert.match(r.out, /Daten gelöscht/);
});

// sec21c: a picture archive sorted by years looks like a library of models with the numbers 2023 and 2024
test('a library folder with a name of the user keeps its number folders, and the script says so', opts, () => {
  for (const libraryName of ['Photos', 'library']) {
    const r = uninstall({ data: ['layerholm.db'], library: ['2023/a.jpg', '2024/b.jpg'], libraryName });
    for (const f of ['2023/a.jpg', '2024/b.jpg']) assert.ok(has(path.join(r.root, libraryName), f), `${libraryName}/${f} stays\n${r.out}`);
    assert.match(r.out, /Deine Modelle liegen dort weiter in Ordnern mit Nummern/);
    assert.equal(has(r.root, 'data'), false, 'the data still goes');
  }
});

test('a junction in the data folder is removed, what it points to stays', opts, () => {
  const elsewhere = tempDir('lh-junction-');
  plant(elsewhere, ['keep.txt']);
  /** A junction in the data folder that points outside. @param {string} data */
  const prepare = (data) => fs.symlinkSync(elsewhere, path.join(data, 'photos'), 'junction');
  const r = uninstall({ data: ['layerholm.db'], prepare });
  assert.ok(has(elsewhere, 'keep.txt'), r.out);
  assert.equal(has(r.root, 'data'), false, r.out);
});

test('only the node process that runs this server.js is stopped, another one on the same port keeps running', opts, () => {
  const r = uninstall({ processes: (app) => [[111, `node.exe "${path.join(app, 'server.js')}"`], [222, 'node.exe C:\\other\\app.js']] });
  assert.match(r.log, /stop 111/);
  assert.doesNotMatch(r.log, /stop 222/);
});

test('the program folder: package files go, own files stay', opts, () => {
  const r = uninstall({ app: ['my-notes.txt', 'data/layerholm.db', 'ai/x.py'] });
  const line = r.log.split(/\r?\n/).find((l) => l.startsWith('cmd /c')) ?? '';
  assert.ok(line, r.log);
  spawnSync('cmd.exe', [line.slice(4)], { windowsVerbatimArguments: true, encoding: 'utf8', timeout: 300000, env: { ...process.env, TEMP: r.root } });
  for (const f of ['server.js', 'lib', 'public', 'ai', 'installation.json']) assert.equal(has(r.app, f), false, `${f} deleted`);
  for (const f of ['my-notes.txt', 'data/layerholm.db']) assert.ok(has(r.app, f), `${f} stays`);
  assert.match(r.out, /Programmordner bleibt.*my-notes\.txt/);
});

/** Run the delayed delete command the script would start. @param {{ root: string, log: string, out: string }} r */
function runDelete(r) {
  const line = r.log.split(/\r?\n/).find((l) => l.startsWith('cmd /c'));
  assert.ok(line, r.out);
  spawnSync('cmd.exe', [line.slice(4)], { windowsVerbatimArguments: true, encoding: 'utf8', timeout: 300000, env: { ...process.env, TEMP: r.root } });
}

/** The program folder as the release file unpacks it: package files and the data folder with its note (tools/build-packages.mjs). @param {string} app */
function shipRelease(app) {
  packageCopy('main', app);
  fs.mkdirSync(path.join(app, 'data'), { recursive: true });
  // source guard: the note is taken from the package build, so a changed text without the matching hash in the uninstaller fails here
  const build = fs.readFileSync(path.join(APP, '../tools/build-packages.mjs'), 'utf8').replace(/\r\n/g, '\n');
  const note = vm.runInNewContext(build.match(/const DATA_NOTE = ([\s\S]*?);\n/)[1]);
  fs.writeFileSync(path.join(app, 'data', 'README.txt'), note);
}

test('release file: the program folder is gone afterwards, data/README.txt of the package counts as part of it', opts, () => {
  const r = uninstall({ ship: shipRelease });
  runDelete(r);
  assert.equal(fs.existsSync(r.app), false, `${r.out}\n${fs.existsSync(r.app) ? fs.readdirSync(r.app) : ''}`);
});

test('release file: a data folder with anything of the user in it stays', opts, () => {
  /** A file of the user next to the note. @param {string} app */
  const withFile = (app) => { shipRelease(app); plant(app, ['data/mine.txt']); };
  /** The note rewritten by the user. @param {string} app */
  const rewritten = (app) => { shipRelease(app); plant(app, ['data/README.txt']); };
  for (const ship of [withFile, rewritten]) {
    const r = uninstall({ ship });
    runDelete(r);
    assert.ok(has(r.app, 'data/README.txt'), r.out);
    assert.match(r.out, /Programmordner bleibt.*data/);
  }
});

test('clone: in a Git folder the program stays and the script says so', opts, () => {
  /** A .git folder above the program folder, as in a clone. @param {string} app */
  const clone = (app) => fs.mkdirSync(path.join(app, '..', '.git'), { recursive: true });
  const r = uninstall({ ship: clone });
  assert.match(r.out, /Git-Quellordner und wird NICHT gelöscht/);
  assert.ok(has(r.app, 'server.js'));
});

// Folder parameters of start-windows.ps1 get the rule of the setup window: a foreign folder that is not empty gets a subfolder.
test('start-windows.ps1: -Data and -Library on a folder with foreign content use a subfolder, a stored folder stays', opts, () => {
  const source = fs.readFileSync(process.env.START_SCRIPT || path.join(APP, 'start-windows.ps1'), 'utf8').replace(/\r\n/g, '\n');
  const resolve = source.slice(source.indexOf('function Resolve-Target'), source.indexOf('# ---------- setup window'));
  const block = source.slice(source.indexOf('# Values on the command line take precedence'), source.indexOf('if ($Port) { $cfg.port'));
  const root = tempDir('lh-param-');
  plant(root, ['docs/letter.txt', 'mine/model.stl', 'old/1/a.stl', 'old/other.txt']);
  /** @param {string} data @param {string} library @param {string} stored @returns {string} */
  const run = (data, library, stored) => {
    const file = path.join(root, 'r.ps1');
    fs.writeFileSync(file, `﻿function Get-OldName { '' }\n$Data = '${data}'; $Library = '${library}'; $known = $false\n`
      + `$cfg = @{ data = '${path.join(root, 'default')}'; library = '${stored}' }\n${resolve}\n${block}\n"$($cfg.data)|$($cfg.library)"\n`);
    return spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file], { encoding: 'utf8', timeout: 300000 }).stdout.trim();
  };
  /** A path in the practice folder. @param {string} f @returns {string} */
  const d = (f) => path.join(root, f);
  assert.equal(run(d('docs'), d('mine'), ''), `${d('docs\\Layerholm')}|${d('mine\\Layerholm-Library')}`);
  assert.equal(run('', d('old'), d('old')), `${d('default')}|${d('old')}`);
});

// Folders with numbers only may belong to the user (photos by year): the setup of the start script does not take them for the model library.
test('start-windows.ps1: a folder with numbered folders only is the library only when it is stored or the data folder has a database', opts, () => {
  const source = fs.readFileSync(path.join(APP, 'start-windows.ps1'), 'utf8').replace(/\r\n/g, '\n');
  const resolve = source.slice(source.indexOf('function Resolve-Target'), source.indexOf('# ---------- setup window'));
  const root = tempDir('lh-years-');
  plant(root, ['Fotos/2023/a.jpg', 'Fotos/2024/b.jpg', 'used/layerholm.db']);
  fs.mkdirSync(path.join(root, 'fresh'));
  /** A path in the practice folder. @param {string} f @returns {string} */
  const d = (f) => path.join(root, f);
  /** @param {string} data @param {string} stored @returns {string} */
  const run = (data, stored) => {
    fs.writeFileSync(d('r.ps1'), `\uFEFFfunction Get-OldName { '' }\n$cfg = @{ data = '${d(data)}'; library = '${stored}' }\n${resolve}\n`
      + `Resolve-Target '${d('Fotos')}' $LibraryFolder $isLibrary\n`);
    return spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', d('r.ps1')], { encoding: 'utf8', timeout: 300000 }).stdout.trim();
  };
  assert.equal(run('fresh', ''), d('Fotos\\Layerholm-Library'));
  assert.equal(run('fresh', d('Fotos')), d('Fotos'), 'the stored library stays');
  assert.equal(run('used', ''), d('Fotos'), 'set up again over existing data');
});
