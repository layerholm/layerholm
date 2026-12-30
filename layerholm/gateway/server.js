// Guest gateway of Layerholm: a small program of its own for guests, with its own port and its own database (gateway.db).
// Start: node --permission --allow-fs-read=<program>,<data> --allow-fs-write=<data> gateway/server.js (see layerholm-gateway.service).
// Off as long as GATEWAY_ENABLED=1 is missing. Helper commands: --create-key (until R32 E1b under its old name) creates sync-key.json (never overwrites);
// --check-separation (until R32 E1b under its old name) checks as the gateway user whether the app's data is readable (self-test, M5; result in separation.json).
// The old names still work and report the new one.
// The gateway never calls the app; the app fetches (port 3101, signed).
import { mkdirSync } from 'node:fs';
import { ConfigError, loadConfig } from './lib/config.js';
import { putKeyOn } from './lib/keys.js';
import { gatewayDataNamesBack, gatewayNamesBackFor, gatewayDataNamesMigrate } from './legacy/data-names.js';
import { checkSeparation, writeSeparation } from './lib/self-test.js';
import { legacyFlags } from './lib/route-aliases.js';
import { startGateway } from './lib/start.js';
import { folderCheck } from './lib/folders.js';
import { lockOrExit, writableOrExit } from './lib/data-guard.js';

const EXIT_ERROR = 1;
const EXIT_READABLE = 3;
/** Old switches of the helper commands and their new names (from gateway/legacy/aliases-p2.tsv).
 * The gateway loads nothing from the app and writes nothing into its data: only the note. */
const OLD_FLAGS = legacyFlags();

/**
 * Is the switch given, under its new name or under an old one?
 * @param {string} name new name of the switch
 * @returns {boolean}
 */
function isFlag(name) {
  return process.argv.includes(name) || Object.entries(OLD_FLAGS).some(([old, current]) => current === name && process.argv.includes(old));
}

/**
 * Helper command of the installers: checks as the gateway user (without --permission) whether the app's data is readable, and stores the result.
 * @param {ReturnType<typeof loadConfig>} config
 * @returns {void}
 */
function separationCheck(config) {
  const erg = checkSeparation(config.appDataDirs);
  writeSeparation(config, erg);
  console.log(`Trennung von der App: ${erg.result}${erg.reason ? ` – ${erg.reason}` : ''}`);
  if (erg.result === 'readable') process.exitCode = EXIT_READABLE;
}

/**
 * The data folder before anything else: it is a folder, only this gateway runs on it, the old names are moved over, the database can be written.
 * The helper commands run next to a running gateway, so they take no lock.
 * @param {ReturnType<typeof loadConfig>} config
 * @returns {void}
 */
function prepareFolder(config) {
  folderCheck(config.dataFolder); // a file in its place must not read as "key file missing"
  if (config.enabled && !isFlag('--create-key') && !isFlag('--check-separation')) {
    mkdirSync(config.dataFolder, { recursive: true });
    lockOrExit(config.dataFolder, { name: 'Der Gast-Zugang' }); // before anything is renamed or cleared away
  }
  gatewayDataNamesMigrate(config.dataFolder, (line) => console.log(line)); // R32 E1b: 'pforte.db', 'sync-schluessel.json', 'trennung.json', 'dateien/' -> new names
  if (config.enabled) writableOrExit(config.dbFile, { name: 'Der Gast-Zugang' });
}

/**
 * Main flow: read the configuration, check the switch, run a helper command or start the service.
 * @returns {Promise<void>}
 */
async function main() {
  const config = loadConfig(process.env);
  for (const line of config.legacyLines) console.log(line); // old names of the environment variables: one line per name
  for (const [old, now] of Object.entries(OLD_FLAGS)) {
    if (process.argv.includes(old)) console.log(`Hinweis: ${old} ist veraltet, bitte ${now} verwenden (der alte Name gilt vorerst weiter).`);
  }
  if (process.argv.includes('--names-back')) { gatewayDataNamesBack(config.dataFolder, (line) => console.log(line)); return; } // way back to the version before R32 E1b
  const backFor = process.argv.indexOf('--names-back-for'); // same, but only if the previous gateway (its program folder follows) does not know the schema
  if (backFor >= 0) { gatewayNamesBackFor(config.dataFolder, process.argv[backFor + 1] ?? '', (line) => console.log(line)); return; }
  prepareFolder(config);
  if (isFlag('--create-key')) {
    putKeyOn(config.keyFile);
    console.log(`Schlüssel angelegt: ${config.keyFile} (nur für die App bestimmt, nicht weitergeben)`);
    return;
  }
  if (isFlag('--check-separation')) return separationCheck(config);
  if (!config.enabled) {
    console.log('Der Gast-Zugang ist aus (GATEWAY_ENABLED=1 zum Einschalten). Es wurde nichts gestartet.');
    return;
  }
  const gateway = await startGateway(config);
  console.log(`Gast-Zugang läuft: Gäste-Port ${gateway.ports.guests}, interner Port ${gateway.ports.internal} (nur für die App)`);
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { gateway.stop().then(() => process.exit(0)); });
}

main().catch((e) => {
  console.error(e instanceof ConfigError ? `Konfiguration: ${e.message}` : `Start fehlgeschlagen: ${e.message}`);
  process.exit(EXIT_ERROR);
});
