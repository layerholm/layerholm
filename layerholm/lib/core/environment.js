// Environment variables are named LAYERHOLM_<NAME>. An empty variable is returned as "" (not undefined): callers test with `||`, never `??` (j12d3-4).

/**
 * Value of an environment variable.
 * @param {string} name Name without prefix, e.g. 'REPO' (LAYERHOLM_REPO is read)
 * @param {Record<string, string|undefined>} [env] environment (default: process.env)
 * @returns {string|undefined} value or undefined
 */
export function environment(name, env = process.env) {
  return env[`LAYERHOLM_${name}`];
}
