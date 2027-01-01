// The way back to a previous gateway (switch --names-back-for <its program folder>, called by install.sh and rollback-windows.ps1): a previous
// gateway with a lower schema number gets the file at that number (the steps of db-steps.js undone). Versions from before the beta are refused.
import fs from 'node:fs';
import path from 'node:path';
import { BASE_SCHEMA } from './db-schema.js';
import { stepsBack } from './db-steps.js';

/** VALUES_VERSION of every gateway since the beta */
const BETA_VALUES = 3;

/**
 * A number constant from lib/db-schema.js of a gateway program folder, 0 when it cannot be read.
 * @param {string} programDir program folder of a gateway (contains lib/)
 * @param {string} name name of the constant
 * @returns {number}
 */
function constantOf(programDir, name) {
  let source = '';
  try { source = fs.readFileSync(path.join(programDir, 'lib', 'db-schema.js'), 'utf8'); } catch { /* missing: 0 */ }
  return Number(new RegExp(`const ${name}\\s*=\\s*(\\d+)`).exec(source)?.[1] ?? 0);
}

/**
 * Bring the database to the schema the previous gateway knows.
 * @param {string} dir data folder of the gateway
 * @param {string} previousProgramDir program folder of the previous gateway
 * @param {(line: string) => void} [log]
 * @returns {void}
 * @throws {Error} the previous gateway comes from before the beta; nothing is changed
 */
export function gatewayNamesBackFor(dir, previousProgramDir, log = () => {}) {
  const known = constantOf(previousProgramDir, 'SCHEMA_VERSION'), words = constantOf(previousProgramDir, 'VALUES_VERSION');
  if (known < BASE_SCHEMA || words < BETA_VALUES) {
    throw new Error(`Die vorige Fassung unter ${previousProgramDir} ist älter als der 26.12.2026. Gehe zuerst nur bis v2026.12.29 zurück. Nichts wurde geändert.`);
  }
  if (!stepsBack(path.join(dir, 'gateway.db'), known, { log })) log(`Der vorige Gast-Zugang kennt Schema ${known}: Seine Datenbank bleibt, wie sie ist.`);
}
