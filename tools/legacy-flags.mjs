// English switches and environment variables of the tools. The old German names still work (until the version after next); the tool then names
// the new one (one line on stderr per name and run). One place for all tools in tools/ and tests/all.mjs. The old -> new tables are data:
// tools/legacy/flags.json.
import fs from 'node:fs';

const TABLES = JSON.parse(fs.readFileSync(new URL('./legacy/flags.json', import.meta.url), 'utf8'));

/** Old switch → new switch. */
export const OLD_FLAGS = TABLES.flags;

/** Old environment variable → new one. */
export const OLD_ENV = TABLES.env;

const told = new Set();

/**
 * Hint about the new name, once per name and run.
 * @param {string} old old name
 * @param {string} now new name
 * @returns {void}
 */
function hint(old, now) {
  if (told.has(old)) return;
  told.add(old);
  console.error(`Note: ${old} is deprecated, please use ${now} (the old name still works for now).`);
}

/**
 * Replace old switches by the new ones (with a hint). The order and all other arguments stay.
 * @param {string[]} args arguments without node and script
 * @returns {string[]}
 */
export function normalizeArgs(args) {
  return args.map((a) => {
    const now = Object.hasOwn(OLD_FLAGS, a) ? OLD_FLAGS[a] : null;
    if (!now) return a;
    hint(a, now);
    return now;
  });
}

/**
 * Value of an environment variable: the new name wins (even when empty), otherwise the old one counts (with a hint).
 * @param {string} name new name
 * @param {NodeJS.ProcessEnv} [env] environment (default: process.env)
 * @returns {string|undefined}
 */
export function envValue(name, env = process.env) {
  if (env[name] !== undefined) return env[name];
  const old = Object.keys(OLD_ENV).find((k) => OLD_ENV[k] === name);
  if (old && env[old] !== undefined) { hint(old, name); return env[old]; }
  return undefined;
}
