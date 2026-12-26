// Old names of environment variables (R32 stage 2): the table old -> new lives in legacy-env.tsv (one file for app, gateway and scripts).
// This file and the table are identical in shared/ and in gateway/lib/ (shared/sync-check.mjs keeps them equal); the scripts (install.sh,
// docker-entrypoint.sh, gateway-https.sh) read the same table and follow the same rule, and a test runs the same cases through all versions.
// Rule: if the new name is set (even empty), it wins, whatever the source (environment or file); the old one is ignored.
// If the new name is missing, the old one's value counts under the new name. The old name then drops out of the environment (child processes see only the new one).
import fs from 'node:fs';

/** @typedef {{ old: string, name: string, scope: string }} LegacyEnvEntry */

/**
 * Read the table: per line old, new and scope, separated by tab; lines starting with # and empty lines do not count.
 * @param {string} text content of legacy-env.tsv
 * @returns {LegacyEnvEntry[]}
 */
export function legacyEnvParse(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [old, name, scope = 'app'] = line.split('\t').map((part) => part.trim());
    if (old && name) entries.push({ old, name, scope });
  }
  return entries;
}

/** The table old -> new from legacy-env.tsv */
export const LEGACY_ENV = legacyEnvParse(fs.readFileSync(new URL('./legacy-env.tsv', import.meta.url), 'utf8'));

/**
 * Map old names in an environment to the new ones (does not change the environment).
 * @param {Record<string, string|undefined>} env environment or read values (e.g. environment before an env file, already merged)
 * @param {LegacyEnvEntry[]} [table] table old -> new
 * @returns {{ values: Record<string, string|undefined>, used: LegacyEnvEntry[], overridden: LegacyEnvEntry[] }}
 *   values = copy with the new names and without the old ones; used = old names whose value was taken; overridden = old names next to a set new name
 */
export function legacyEnvTranslate(env, table = LEGACY_ENV) {
  const values = { ...env };
  const used = [], overridden = [];
  for (const entry of table) {
    if (!env[entry.old]) continue;
    delete values[entry.old];
    if (env[entry.name] !== undefined) { overridden.push(entry); continue; }
    values[entry.name] = env[entry.old];
    used.push(entry);
  }
  return { values, used, overridden };
}

/**
 * Hint lines for the old names found, one per variable.
 * @param {{ used: LegacyEnvEntry[], overridden: LegacyEnvEntry[] }} found result of legacyEnvTranslate
 * @returns {string[]}
 */
export function legacyEnvLines(found) {
  return [
    ...found.used.map((e) => `Hinweis: Umgebungsvariable ${e.old} ist veraltet, bitte ${e.name} verwenden (der alte Name gilt vorerst weiter).`),
    ...found.overridden.map((e) => `Hinweis: Umgebungsvariable ${e.old} ist veraltet und wird ignoriert, weil ${e.name} gesetzt ist.`),
  ];
}

/**
 * Carry old names in the running environment over to the new ones, remove the old ones and report one line per old variable.
 * Runs at the very start of startup.
 * @param {Record<string, string|undefined>} [env] environment (default: process.env), is amended
 * @param {(line: string) => void} [log] output of the hints
 * @returns {string[]} the old names reported
 */
export function legacyEnvApply(env = process.env, log = console.log) {
  const found = legacyEnvTranslate(env);
  for (const entry of [...found.used, ...found.overridden]) delete env[entry.old];
  for (const entry of found.used) env[entry.name] = found.values[entry.name];
  for (const line of legacyEnvLines(found)) log(line);
  return [...found.used, ...found.overridden].map((e) => e.old);
}
