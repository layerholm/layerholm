// What is left of a spool that is gone for good: the label stored with its prints ("maker material colour"). It is split back into the
// three parts, with the materials still known and, for the others, the usual names of the base kinds and their variants.

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {Record<string, any>} Facts a spool: manufacturer, material, color, color_hex */

const BASE = /^(PLA|PETG|PCTG|PET|ABS|ASA|TPU|TPE|PA\d*|PC|PVA|HIPS|PP)([+-].*)?$/i;
/** Words that belong to the material when they follow a base kind ("PLA Matte", "TPU 95A") */
const VARIANT = /^(basic|matte?|silk\+?|pro|hf|tough|cf|gf|plus|wood|glow|marble|translucent|\d{2}a)$/i;

/** Lower case words of a text. @param {unknown} text @returns {string[]} */
const words = (text) => String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

/** Where the material sits among the words of a label: the longest known one, else base kind and variants. @param {string[]} label @param {string[]} known */
function materialAt(label, known) {
  const lower = label.map((w) => w.toLowerCase());
  const hits = known.map(words).filter((m) => m.length).flatMap((m) => lower.flatMap((_, at) => (m.every((w, i) => lower[at + i] === w) ? [{ at, n: m.length }] : [])));
  if (hits.length) return hits.sort((a, b) => b.n - a.n || a.at - b.at)[0];
  const at = label.findIndex((w) => BASE.test(w));
  if (at < 0) return null;
  let n = 1;
  while (VARIANT.test(label[at + n] || '')) n += 1;
  return { at, n };
}

/** Maker, material and colour of a label; null without a material. @param {string} text @param {string[]} known materials @returns {Facts|null} */
function splitLabel(text, known) {
  const label = String(text || '').trim().split(/\s+/), hit = materialAt(label, known);
  if (!hit) return null;
  /** The words from..to as one text, null without any. @param {number} from @param {number} [to] @returns {string|null} */
  const part = (from, to = label.length) => label.slice(from, to).join(' ') || null;
  return { manufacturer: part(0, hit.at), material: part(hit.at, hit.at + hit.n), color: part(hit.at + hit.n) };
}

/** Maker, material and colour as one key. @param {Facts} f */
const variety = (f) => [f.manufacturer, f.material, f.color].map((v) => words(v).join(' ')).join('|');

/**
 * The spools that only the labels of their prints still know.
 * @param {Db} db
 * @param {number[]} ids spools that are neither in the stock nor in the trash
 * @param {Facts[]} others spools still known: their materials and colour codes help
 * @returns {Facts[]} id, manufacturer, material, color, color_hex
 */
export function labelledSpools(db, ids, others) {
  if (!ids.length) return [];
  const all = others.concat(db.prepare('SELECT manufacturer, material, color FROM spools UNION SELECT manufacturer, material, color FROM sorts').all());
  const known = [...new Set(all.map((f) => String(f.material || '')))];
  const hex = new Map(others.concat(db.prepare('SELECT * FROM spools').all()).filter((f) => f.color_hex).map((f) => [variety(f), f.color_hex]));
  const label = db.prepare('SELECT label FROM print_items WHERE spool_id = ? AND label IS NOT NULL ORDER BY id DESC LIMIT 1');
  return ids.flatMap((id) => {
    const parts = splitLabel(String(label.get(id)?.label || ''), known);
    return parts ? [{ ...parts, id, color_hex: hex.get(variety(parts)) || null }] : [];
  });
}
