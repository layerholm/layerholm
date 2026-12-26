// Check of the shared sources: layerholm/shared/<file> (source) against layerholm/gateway/lib/<file> (identical copy).
// Call: node layerholm/shared/sync-check.mjs             shows differences, exit code 1 on deviation
//       node layerholm/shared/sync-check.mjs --write     copies the source over the copy in the gateway
// The gateway must not import anything from the app (sealed program), so every shared file exists twice; this tool and
// the test 'pforte-konten' (byte equality) keep them together.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OLD_FLAGS } from './legacy/old-flags.js';

/** Files that must be equal in shared/ and gateway/lib/. */
export const SHARED_FILES = ['signature.js', 'protocol.js', 'password.js', 'totp.js', 'password-hash.js', 'material-choice.js', 'legacy/json-keys.js', 'ip-shorten.js',
  'legacy-env.js', 'legacy-env.tsv', 'legacy-files.js', 'socket-guard.js', 'data-guard.js', 'port-open.js', 'sync-names.js', 'legacy/wire9.tsv', 'legacy/catalog-ids.js',
  'cut-text.js'];

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATEWAY_LIB = path.resolve(HERE, '..', 'gateway', 'lib');

/**
 * Differences between source and copy.
 * @returns {string[]} names of the deviating or missing files
 */
export function deviations() {
  return SHARED_FILES.filter((n) => {
    const copy = path.join(GATEWAY_LIB, n);
    return !fs.existsSync(copy) || !fs.readFileSync(path.join(HERE, n)).equals(fs.readFileSync(copy));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const oldFlags = process.argv.filter((a) => Object.hasOwn(OLD_FLAGS, a));
  const write = process.argv.includes('--write') || oldFlags.length > 0;
  for (const old of oldFlags) console.error(`Hinweis: ${old} ist veraltet, bitte ${OLD_FLAGS[old]} verwenden (der alte Name gilt vorerst weiter).`);
  const diff = deviations();
  if (write) for (const n of diff) fs.copyFileSync(path.join(HERE, n), path.join(GATEWAY_LIB, n));
  console.log(diff.length ? `${write ? 'Angeglichen' : 'Abweichend'}: ${diff.join(', ')}` : 'Alle gemeinsamen Dateien sind gleich.');
  process.exitCode = diff.length && !write ? 1 : 0;
}
