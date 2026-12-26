// Accept JSON from devices on the home network (printers, which may be spoofed) in a limited way: texts shortened, parts that are too deep
// left out, lists and total size capped, prototype keys never. Replaces size estimates via JSON.stringify - that
// throws a stack overflow for deeply nested JSON ("[[[[...", 100 000 levels in 195 KB) (audit run 8, A8c-01).
// Recurses only down to depthMax, so it is never too deep itself.

/** Keys that are never accepted (prototype manipulation) */
export const PROTOTYPE_KEY = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * @typedef {{ textMax?: number, depthMax?: number, listMax?: number, keyMax?: number, totalMax?: number }} JsonLimits
 * textMax: longest text (longer is shortened); depthMax: deepest nesting (deeper is left out); listMax: this many
 * list entries; keyMax: longest key; totalMax: approximate character count of the whole (above that: rejected)
 */
const DEFAULT = { textMax: 16 * 1024, depthMax: 16, listMax: 256, keyMax: 256, totalMax: 1024 * 1024 };

/**
 * Copy a value in a limited way, deduct the cost from the budget.
 * @param {unknown} v
 * @param {number} depth
 * @param {Required<JsonLimits>} g
 * @param {{ rest: number }} budget
 * @returns {unknown} undefined = leave out
 */
function copy(v, depth, g, budget) {
  if (typeof v === 'string') { const s = v.length > g.textMax ? v.slice(0, g.textMax) : v; budget.rest -= s.length + 2; return s; }
  if (!v || typeof v !== 'object') { budget.rest -= 8; return v; }
  if (depth >= g.depthMax || budget.rest < 0) return undefined;
  if (Array.isArray(v)) return v.slice(0, g.listMax).map((x) => copy(x, depth + 1, g, budget)).filter((x) => x !== undefined);
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (PROTOTYPE_KEY.has(k) || k.length > g.keyMax) continue;
    budget.rest -= k.length + 4;
    const w = copy(x, depth + 1, g, budget);
    if (w !== undefined) out[k] = w;
    if (budget.rest < 0) break;
  }
  return out;
}

/**
 * Copy parsed JSON in a limited way.
 * @param {unknown} value
 * @param {JsonLimits} [limits]
 * @returns {{ value: unknown, size: number }|null} null = larger than totalMax (reject)
 */
export function jsonLimited(value, limits = {}) {
  const g = { ...DEFAULT, ...limits }, budget = { rest: g.totalMax };
  const w = copy(value, 0, g, budget);
  return budget.rest < 0 ? null : { value: w, size: g.totalMax - budget.rest };
}
