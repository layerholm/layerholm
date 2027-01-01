// What goes into the packages: one positive list for all three (check run 7, A2-711). Before, the Windows package packed everything except
// a block list (`data`, `daten`, `.claude`, `.git`, top level only): a .env, loose *.db/*.db-wal files or a test folder with another name would have gone along.
// Now only the files and folders named here go in, and in the folders never NEVER_PATTERN.
// The gateway (layerholm/gateway/) goes into every package: packageCopy puts it under <target>/gateway/ (build-packages.mjs does the same for main).
//   main           layerholm.tar.gz (install.sh, Docker, NAS; also unpacks the older Windows variant start-windows.cmd)
//   homeassistant  program part of the Home Assistant add-on (app/)
//   windows        program part of the Windows setup (app/), built by tools/windows/build.ps1
// Used by tools/build-packages.mjs (import) and build.ps1 (called with the node.exe that comes along):
//   node tools/package-contents.mjs list <target>              files relative to layerholm/, one per line
//   node tools/package-contents.mjs copy <target> <folder>     copy these files to <folder>
//   node tools/package-contents.mjs legal                      renew layerholm/THIRD-PARTY.md from docs/legal/THIRD-PARTY.md
// The scale files (scale/, fixed list in layerholm/lib/scale/scale-kit.js) go into every package under scale-kit/ (scaleKitFiles).
// Maintained only here. install.sh, Dockerfile and the add-on copy the same program parts (APP_FILES, APP_FOLDER).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIT_ITEMS, KIT_FOLDER } from '../layerholm/lib/scale/scale-kit.js';

export const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'layerholm');
/** Guest gateway (M5): a second, isolated program; sits at the same place in the repository and in the package: layerholm/gateway/ */
export const GATEWAY = path.join(APP, 'gateway');
/** Source of THIRD-PARTY.md: only it is maintained; layerholm/THIRD-PARTY.md is a copy that clone and Docker build need */
export const LEGAL_SOURCE = path.join(APP, '..', 'docs', 'legal', 'THIRD-PARTY.md');
export const LEGAL_COPY = path.join(APP, 'THIRD-PARTY.md');
/** Source of the scale files: the folder scale/ in the repository (one source, nothing kept twice) */
export const SCALE_SOURCE = path.join(APP, '..', 'scale');
/** Files and folders of the gateway (never its data folder "data") */
export const GATEWAY_FILES = ['server.js', 'package.json', 'layerholm-gateway.service', 'HTTPS-GUIDE.md', 'gateway-https.sh'];
export const GATEWAY_FOLDER = ['lib', 'public', 'legacy'];
/** The program itself: in every package */
export const APP_FILES = ['server.js', 'package.json', 'LICENSE', 'NOTICE', 'THIRD-PARTY.md', 'CHANGELOG.md', 'VERSION'];
export const APP_FOLDER = ['public', 'lib', 'ai', 'shared', 'legacy'];
/** What each package adds (top level files only) */
export const EXTRA = {
  main: ['INSTALLATION.md', 'OPERATION.md', 'LEGACY-NAMES.md',
    'install.sh', 'Dockerfile', 'docker-compose.yml', 'docker-entrypoint.sh', 'docker-licenses.sh', '.dockerignore', 'docker-compose.https.yml',
    'Caddyfile.example', 'unraid-template.xml', 'https-setup.sh',
    'https-ddnss.sh', 'start-windows.cmd', 'start-windows.ps1', 'uninstall-windows.cmd', 'uninstall-windows.ps1'],
  homeassistant: ['docker-entrypoint.sh'],
  windows: ['INSTALLATION.md', 'OPERATION.md', 'LEGACY-NAMES.md'],
};
/** What a package adds as whole folders: the update helper only where install.sh can set it up; the license texts only where the Dockerfile is */
export const EXTRA_FOLDER = { main: ['helper', 'licenses'], homeassistant: [], windows: [] };
/** may be missing (build-packages.mjs writes VERSION later) */
const OPTIONAL = new Set(['VERSION']);
/** never pack, even deep in the folders: databases with their journal, environment files with secrets, Python leftovers */
export const NEVER_PATTERN = [/\.db$/i, /\.db-(wal|shm|journal)$/i, /\.sqlite3?$/i, /^\.env(\..*)?$/i, /^__pycache__$/i, /\.py[co]$/i,
  /^\.git$/i, /^node_modules$/i, /^\.DS_Store$/];

/**
 * May a file or folder name go into the package?
 * @param {string} name single name (no path)
 * @returns {boolean}
 */
export const allowed = (name) => !NEVER_PATTERN.some((m) => m.test(name));

/**
 * All files of a folder (recursive), without NEVER_PATTERN and without symbolic links.
 * @param {string} base layerholm/
 * @param {string} rel folder relative to the base (with "/")
 * @returns {string[]} files relative to the base (with "/")
 */
function folderFiles(base, rel) {
  const entries = fs.readdirSync(path.join(base, rel), { withFileTypes: true }).filter((e) => allowed(e.name));
  return entries.flatMap((e) => {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) return folderFiles(base, r);
    return e.isFile() ? [r] : [];
  });
}

/**
 * Files of a package, relative to layerholm/ and sorted.
 * @param {keyof typeof EXTRA} target main | homeassistant | windows
 * @param {string} [base=APP] program folder (tests: a rebuilt folder)
 * @returns {string[]}
 * @throws {Error} for an unknown target or when a required file is missing
 */
export function packageFiles(target, base = APP) {
  if (!Object.hasOwn(EXTRA, target)) throw new Error(`Unknown package "${target}" (${Object.keys(EXTRA).join(', ')})`);
  const single = [...APP_FILES, ...EXTRA[target]].filter((f) => {
    if (fs.existsSync(path.join(base, f))) return true;
    if (OPTIONAL.has(f)) return false;
    throw new Error(`${f} is missing in ${base}`);
  });
  const folders = [...APP_FOLDER, ...EXTRA_FOLDER[target].filter((o) => fs.existsSync(path.join(base, o)))];
  return [...new Set([...single, ...folders.flatMap((o) => folderFiles(base, o))])].sort();
}

/**
 * Files of the guest gateway, relative to layerholm/gateway/ and sorted (without databases, .env, key file, data folder).
 * @param {string} [base=GATEWAY] folder layerholm/gateway/ (tests: a rebuilt folder)
 * @returns {string[]}
 * @throws {Error} when a required file is missing
 */
export function gatewayFiles(base = GATEWAY) {
  const single = GATEWAY_FILES.map((f) => {
    if (!fs.existsSync(path.join(base, f))) throw new Error(`gateway/${f} is missing in ${base}`);
    return f;
  });
  return [...new Set([...single, ...GATEWAY_FOLDER.flatMap((o) => folderFiles(base, o))])].sort();
}

/**
 * Scale files for the package: exactly the fixed list of the app (lib/scale/scale-kit.js), from scale/ to <target>/scale-kit/. No secrets.yaml, no tests, no rest of the folder.
 * @param {string} [source=SCALE_SOURCE] folder scale/ (tests: a rebuilt folder)
 * @returns {Array<[string, string]>} [source, path relative to the target folder]
 * @throws {Error} when a file of the list is missing
 */
export function scaleKitFiles(source = SCALE_SOURCE) {
  return KIT_ITEMS.map((item) => {
    const from = path.join(source, ...item.file.split('/'));
    if (!fs.existsSync(from)) throw new Error(`scale/${item.file} is missing in ${source}`);
    return [from, `${KIT_FOLDER}/${item.file}`];
  });
}

/**
 * Where a package file comes from: THIRD-PARTY.md from the source in docs/legal/, everything else from the program folder.
 * @param {string} base program folder
 * @param {string} f file relative to the program folder
 * @param {string|null} legalSource source of THIRD-PARTY.md or null
 * @returns {string}
 */
function sourceOf(base, f, legalSource) {
  return legalSource && f === 'THIRD-PARTY.md' ? legalSource : path.join(base, f);
}

/**
 * Copy package files into a folder (subfolders are created).
 * @param {keyof typeof EXTRA} target main | homeassistant | windows
 * @param {string} to target folder
 * @param {string} [base=APP] program folder
 * @param {string|null} [gatewayBase] folder layerholm/gateway/ (default: the real one when base is the real program folder; otherwise no gateway). Lands in <to>/gateway/
 * @param {string|null} [legalSource] source of THIRD-PARTY.md (default: docs/legal/ when base is the real program folder)
 * @param {string|null} [kitSource] folder scale/ for the scale files (default: the real one when base is the real program folder; otherwise none)
 * @returns {number} number of copied files
 */
export function packageCopy(target, to, base = APP, gatewayBase = base === APP ? GATEWAY : null, legalSource = base === APP ? LEGAL_SOURCE : null,
  kitSource = base === APP ? SCALE_SOURCE : null) {
  const pairs = packageFiles(target, base).map((f) => [sourceOf(base, f, legalSource), path.join(to, f)]);
  if (gatewayBase) pairs.push(...gatewayFiles(gatewayBase).map((f) => [path.join(gatewayBase, f), path.join(to, 'gateway', f)]));
  if (kitSource) pairs.push(...scaleKitFiles(kitSource).map(([from, rel]) => [from, path.join(to, rel)]));
  for (const [from, dest] of pairs) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(from, dest);
  }
  return pairs.length;
}

/**
 * config.yaml of the add-on as it goes into the add-on package: the new version number and no line "image" (with it Home Assistant would
 * fetch an image that never exists for this number; without it, it builds from the Dockerfile next to the file).
 * @param {string} config text of homeassistant/layerholm/config.yaml
 * @param {string} version add-on version
 * @returns {string}
 */
export const addonConfig = (config, version) => config.replace(/^version: .*$/m, `version: "${version}"`).replace(/^image: .*\n/m, '');

const OLD_NAMES = JSON.parse(fs.readFileSync(new URL('./legacy/flags.json', import.meta.url), 'utf8'));

/** Old command line commands (before R32 E1c-a) and their new names; the old ones still work (table: tools/legacy/flags.json). */
export const OLD_COMMANDS = OLD_NAMES.commands;

/**
 * Call from the command line (build.ps1): list <target> | copy <target> <folder> | legal. The old command names and the old target name still work
 * (with a hint on stderr).
 * @param {string[]} args arguments
 * @returns {void}
 */
export function commandLine(args) {
  const [oldCommand, oldTarget, to] = args;
  const command = Object.hasOwn(OLD_COMMANDS, oldCommand) ? OLD_COMMANDS[oldCommand] : oldCommand;
  const target = OLD_NAMES.targets[oldTarget] || oldTarget;
  if (command !== oldCommand) console.error(`Note: the command ${oldCommand} is deprecated, please use ${command} (the old name still works for now).`);
  if (target !== oldTarget) console.error(`Note: the package ${oldTarget} is deprecated, please use ${target} (the old name still works for now).`);
  if (command === 'list') { process.stdout.write(`${[...packageFiles(/** @type {any} */ (target)), ...scaleKitFiles().map(([, rel]) => rel)].join('\n')}\n`); return; }
  if (command === 'copy' && to) { console.log(`${packageCopy(/** @type {any} */ (target), path.resolve(to))} files to ${to}`); return; }
  if (command === 'legal') { fs.copyFileSync(LEGAL_SOURCE, LEGAL_COPY); console.log('layerholm/THIRD-PARTY.md renewed'); return; }
  console.error('Usage: node tools/package-contents.mjs list <target> | copy <target> <folder> | legal');
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) commandLine(process.argv.slice(2));
