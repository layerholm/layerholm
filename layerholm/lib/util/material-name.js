// Is a material the trade name of a kind of plastic? „PolyTerra PLA“, „Hyper PLA“ and „HF PETG“ carry the kind at the end, so a comparison
// of the beginning of the name alone calls them a different material.

/** Support material names the plastic it is made for, not the one it consists of */
const SUPPORT_RE = /support|stütz|stuetz|\bfür\b|\bfor\b/;
/** Fibre behind the kind makes another material: „Hyper PLA-CF“ is no PLA */
const FIBRE_BEHIND = '(?!\\s*-?\\s*(?:cf|gf)\\d*\\b)';

/**
 * Does a brand name stand in front of the kind („PolyTerra PLA“ is PLA)? Names that begin with the kind are up to the caller.
 * @param {unknown} material material of a spool
 * @param {unknown} kind kind of plastic, e.g. the type from a print file
 * @returns {boolean}
 */
export function brandOfKind(material, kind) {
  const name = String(material ?? '').trim().toLowerCase(), wanted = String(kind ?? '').trim().toLowerCase();
  if (!name || !wanted || SUPPORT_RE.test(name)) return false;
  const literal = wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`[^a-z0-9]${literal}(?![a-z0-9])${FIBRE_BEHIND}`).test(name);
}
