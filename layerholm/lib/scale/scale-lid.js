// W10: if a roll is chosen on the scale and a chip or cap lies on it that does not belong to any roll yet, the app assigns it to this roll
// (like "assign cap" in the app, with the same checks). If it already belongs to another roll, nothing is moved: the scale shows a hint.
import { short, LINE2_MAX } from './scale-level2.js';

/**
 * Like the UI (stockHotDry): does the material belong to the hot-dried ones that need a heat-resistant cap?
 * @param {unknown} material
 * @param {string} list materials, separated by comma or semicolon
 * @returns {boolean}
 */
function hotDry(material, list) {
  return list.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean)
    .some((h) => String(material || '').toLowerCase().split(/[\s/]+/).some((w) => w === h || w.startsWith(`${h}-`) || w.startsWith(`${h}6`) || w.startsWith(`${h}12`)));
}

/**
 * Cap numbers of the app (from the core): last number normal and heat-resistant, assign, boundary between the two, default of the hot-dried materials.
 * @typedef {{ last: () => number, heatLast: () => number, assign: (no: number, spoolId: number|null) => void, heat0: () => number,
 *   hotDry: () => string }} ScaleCaps
 */

/**
 * Extend the scale's answer with the result of the assignment: `assigned: true` or a hint in `line2`; whether the roll was booked stays visible.
 * @param {any} answer answer for the scale
 * @param {{ assigned?: true, hint?: string, what?: string }} result
 * @returns {object}
 */
export function withLidNote(answer, result) {
  const booked = answer.booked ? ' ✓ gebucht' : '';
  if (result.assigned) return { ...answer, assigned: true, line2: short(`${result.what} zugeordnet${booked}`, LINE2_MAX) };
  return { ...answer, line2: short(`${result.hint}${booked}`, LINE2_MAX) };
}

/**
 * Assignment of chip and cap at the scale.
 * @param {{ getSettings: import('../core/types.js').GetSettingsFn, resolve: (reading: { uid?: string|null, url?: string|null }) => any,
 *   saveTag: (body: { uid: string, kind: string, ref: string|number }) => unknown, spoolLabel: (s: object) => string,
 *   caps?: ScaleCaps, entry: (text: string) => void }} x
 * @returns {{ assign: (spool: any, reading: { uid: string|null, url: string|null }) => { assigned?: true, hint?: string, what?: string }|null }}
 */
export function createScaleLid(x) {
  const { getSettings, resolve, saveTag, spoolLabel, caps, entry } = x;
  /** @param {string} text @returns {{ hint: string }} */
  const hint = (text) => ({ hint: short(text, LINE2_MAX) });

  /**
   * Put the cap with this number on the roll, with the checks of the app (produced, heat-resistant); without a confirmation, "not sure" means: do not assign.
   * @param {number} no cap number
   * @param {any} spool roll
   * @returns {{ assigned?: true, hint?: string, what?: string }}
   */
  function assignCap(no, spool) {
    if (!caps) return {};
    if (spool.cap_no && spool.cap_no !== no) return hint(`Rolle hat schon Deckel ${spool.cap_no}`);
    const heat0 = caps.heat0();
    const printed = no > heat0 ? no <= caps.heatLast() : no >= 1 && no <= caps.last();
    if (!printed) return hint(`Deckel ${no} nicht erzeugt, in der App zuordnen`);
    if (no <= heat0 && hotDry(spool.material, String(getSettings().hot_dry_materials || caps.hotDry()))) return hint(`Deckel ${no} nicht hitzefest, in der App zuordnen`);
    caps.assign(no, spool.id);
    entry(`Waage hat Deckel ${no} der Rolle ${spool.id} zugeordnet`);
    return { assigned: true, what: `Deckel ${no}` };
  }

  /**
   * Assign a chip or cap lying on the scale to the chosen roll if it does not belong to a roll yet.
   * @param {any} spool the roll chosen on the scale
   * @param {{ uid: string|null, url: string|null }} reading what lies on the scale
   * @returns {{ assigned?: true, hint?: string, what?: string }|null} null = nothing to do (nothing placed or already this roll)
   */
  function assign(spool, { uid, url }) {
    if (!caps || (!uid && !url)) return null;
    const tag = resolve({ uid, url });
    if (tag) {
      const own = tag.via === 'link' ? 'Deckel' : 'Chip';
      if (tag.kind === 'loc') return hint(`${own} gehört zu ${tag.label}`);
      if (tag.spool) return tag.spool.id === spool.id ? null : hint(`${own} gehört zu ${spoolLabel(tag.spool)}`);
      if (tag.kind === 'cap') return assignCap(Number(tag.ref), spool);
      if (tag.via !== 'chip') return null; // link …/S/<roll> of an empty or deleted roll: no chip, assign nothing
    }
    if (!uid) return null; // link that matches nothing, and no chip
    saveTag({ uid, kind: 'spool', ref: spool.id });
    entry(`Waage hat einen Chip der Rolle ${spool.id} zugeordnet`);
    return { assigned: true, what: 'Chip' };
  }
  return { assign };
}
