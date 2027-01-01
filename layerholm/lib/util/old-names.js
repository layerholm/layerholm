// Old attribute names of the Home Assistant sensors: the response carries, next to the new English name, the old German one, so automations keep
// working. The tables are strings (new → old) so that the code itself carries no German field names.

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
