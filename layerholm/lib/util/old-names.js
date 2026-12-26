// Transition period for names that third parties read (AI tools via MCP, attributes of the Home Assistant sensors): the response carries, next to the
// new English name, the old German one, and input with the old name stays valid. The old names are dropped in the version after next
// (CHANGELOG). The tables are strings (new → old) so that the code itself carries no German field names.

/**
 * Adds the old name next to the new one on every object (nested too, in lists too). An existing key is left untouched.
 * @param {any} value response or part of it (is modified)
 * @param {Record<string, string>} oldOf new name → old name
 * @returns {any} the same value
 */
export function addOldNames(value, oldOf) {
  if (Array.isArray(value)) { for (const item of value) addOldNames(item, oldOf); return value; }
  if (!value || typeof value !== 'object') return value;
  for (const [key, item] of Object.entries(value)) {
    addOldNames(item, oldOf);
    const old = Object.hasOwn(oldOf, key) ? oldOf[key] : null;
    if (old && !(old in value)) value[old] = item;
  }
  return value;
}

/**
 * Bring input with an old name to the new name; if both are present, the new one wins. Every old name is counted.
 * @param {Record<string, any>} args input
 * @param {Record<string, string>} oldOf new name → old name
 * @param {(old: string, now: string) => void} [note] counter for the "More › Status › Old names" page
 * @returns {Record<string, any>} input with new names (copy)
 */
export function takeOldArgs(args, oldOf, note) {
  const out = { ...args };
  for (const [now, old] of Object.entries(oldOf)) {
    if (!(old in out)) continue;
    if (!(now in out)) out[now] = out[old];
    delete out[old];
    if (note) note(old, now);
  }
  return out;
}
