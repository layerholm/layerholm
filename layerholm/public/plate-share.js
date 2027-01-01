'use strict';
/* Layerholm – one build plate for several printers: which printers it fits, "Passt auch in …" in the plate window, choosing a
   plate at a printer (it moves there) with "Rückgängig". The server side is lib/printing/plate-printers.js.
   Provides: plateShareIds, plateShareFits, plateShareHere, plateShareAway, plateShareRowText, plateShareFormHtml, plateShareWire,
   plateShareRead, plateShareAsking, plateShareChoose.
   Depends on: basics.js (esc, $, $$, api, toast, fail, feat, actionToast, state), stock-basics.js (printersReal, printersShown).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: plateShare – global names in this file start with plateShare… or PLATE_SHARE_… (tools/global-names.mjs checks this)

/** With more printers than this the list in the plate window gets a search field */
const PLATE_SHARE_SEARCH_FROM = 8;
/** So many printers are named in the plate list, the rest is counted */
const PLATE_SHARE_NAMED = 3;

/** Further printers of a plate (stored as a JSON list). @param {Partial<BuildPlate>} p @returns {number[]} */
function plateShareOthers(p) {
  try { const list = JSON.parse(p.other_printers || '[]'); return Array.isArray(list) ? list.map(Number) : []; } catch { return []; } // else not shared
}
/** All printers the plate fits. @param {Partial<BuildPlate>} p @returns {number[]} */
const plateShareIds = (p) => (p.printer_id ? [p.printer_id, ...plateShareOthers(p)] : []);
/** Does the plate fit this printer? Without a printer it counts for none in particular. @param {Partial<BuildPlate>} p @param {number} pid @returns {boolean} */
const plateShareFits = (p, pid) => plateShareIds(p).includes(pid);
/** Does the plate lie in this printer? With only one printer every plate marked so counts. @param {BuildPlate} x @param {number|null|undefined} pid */
const plateShareHere = (x, pid) => !!x.is_default && (!pid || !x.printer_id || x.printer_id === pid || printersReal(state.printers).length < 2);
/** Name of a printer; a deactivated one is not in the list. @param {number} id @returns {string} */
const plateShareName = (id) => (state.printers || []).find((x) => x.id === id)?.name || 'einem anderen Drucker';
/** " · liegt in X" for a shared plate that lies in another printer than this one. @param {BuildPlate} p @param {number|null|undefined} pid @returns {string} */
const plateShareAway = (p, pid) => (pid && p.is_default && p.printer_id !== pid && plateShareFits(p, pid) && printersReal(state.printers).length > 1
  ? ` · liegt in ${plateShareName(p.printer_id)}` : '');
/** Printers of a shared plate for the plate list: "P1S, P3C · liegt in P1S"; '' = not shared. @param {BuildPlate} p @returns {string} */
function plateShareRowText(p) {
  if (!plateShareOthers(p).length || printersReal(state.printers).length < 2) return '';
  const names = plateShareIds(p).map((id) => (state.printers || []).find((x) => x.id === id)?.name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));
  const rest = names.length - PLATE_SHARE_NAMED;
  const list = rest > 1 ? `${names.slice(0, PLATE_SHARE_NAMED).join(', ')} + ${rest} weitere` : names.join(', ');
  return p.is_default ? `${list} · liegt in ${plateShareName(p.printer_id)}` : list;
}
/**
 * "Passt auch in …" of the plate window; nothing with only one printer. Stored printers that are deactivated stay ticked unseen.
 * @param {Partial<BuildPlate>} p
 * @returns {string} HTML
 */
function plateShareFormHtml(p) {
  const printers = printersShown(state.printers);
  if (printers.length < 2) return '';
  const others = plateShareOthers(p);
  const unseen = others.filter((id) => !printers.some((x) => x.id === id));
  const search = printers.length > PLATE_SHARE_SEARCH_FROM
    ? '<input type="search" id="pl-share-q" placeholder="Drucker suchen …" aria-label="Drucker suchen" data-css="width:100%;margin-bottom:6px">' : '';
  return `<details class="full" id="pl-share"${others.length ? ' open' : ''}><summary>Passt auch in … <small class="muted" id="pl-share-n"></small></summary>
    <p class="muted small">Die Platte liegt immer nur in einem Drucker. Ihr Preis wird gleichmäßig auf alle Drucker verteilt, in die sie passt.</p>
    <input type="hidden" name="op_present" value="1">${unseen.map((id) => `<input type="hidden" name="op_${id}" value="on">`).join('')}${search}
    <div data-css="max-height:40vh;overflow:auto">${printers.map((x) => `<label class="check" data-share="${x.id}"><input type="checkbox" name="op_${x.id}"${
      others.includes(x.id) ? ' checked' : ''}> ${esc(x.name)}</label>`).join('')}</div></details>`;
}
/** Hide the printer the plate belongs to, apply the search and count the ticks. @param {HTMLElement} box @param {number} own @returns {void} */
function plateShareDraw(box, own) {
  const q = /** @type {HTMLInputElement|null} */ ($('#pl-share-q', box))?.value.trim().toLowerCase() || '';
  $$('[data-share]', box).forEach((row) => { row.hidden = Number(row.dataset.share) === own || !row.textContent.trim().toLowerCase().includes(q); });
  const n = $$('[data-share] input:checked', box).filter((c) => Number(c.closest('[data-share]').getAttribute('data-share')) !== own).length;
  $('#pl-share-n', box).textContent = n ? `(${n} ausgewählt)` : '';
}
/** Wire the list in the open plate window. Another owner: if it was ticked, the old one gets the tick (the plate moves). @returns {void} */
function plateShareWire() {
  const box = $('#pl-share');
  const owner = /** @type {HTMLSelectElement|null} */ (box?.closest('form')?.querySelector('[name="printer_id"]'));
  if (!box || !owner) return;
  let before = Number(owner.value);
  /** The box of a printer in the list. */
  const tick = (/** @type {number} */ id) => /** @type {HTMLInputElement|null} */ (box.querySelector(`[data-share="${id}"] input`));
  owner.addEventListener('change', () => {
    const now = Number(owner.value), old = tick(before);
    if (tick(now)?.checked && old) old.checked = true;
    before = now;
    plateShareDraw(box, now);
  });
  box.addEventListener('input', () => plateShareDraw(box, Number(owner.value)));
  box.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && /** @type {HTMLInputElement} */ (ev.target).type === 'search') ev.preventDefault(); });
  plateShareDraw(box, before);
}
/** The ticks of the form as `other_printers`; a window without the list sends nothing. @param {Object<string, any>} d form values @returns {object} body */
function plateShareRead(d) {
  const body = Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith('op_')));
  if (!d.op_present) return body;
  const ids = Object.keys(d).filter((k) => /^op_\d+$/.test(k) && d[k] === 'on').map((k) => Number(k.slice(3))).filter((id) => id !== Number(d.printer_id));
  return { ...body, other_printers: ids.length ? ids.sort((a, b) => a - b) : null };
}
/**
 * Send a change of a plate. If the printer it lies in is printing, the server asks first.
 * @param {(yes: { take_anyway?: boolean }) => Promise<any>} send the request, with what goes along after a yes
 * @returns {Promise<boolean>} false = the person said no
 */
async function plateShareAsking(send) {
  try { await send({}); } catch (e) {
    if (e.reason !== 'plate_busy') throw e;
    if (!confirm(e.message)) return false;
    await send({ take_anyway: true });
  }
  return true;
}
/**
 * Put a moved plate back and lay the one it replaced back into its printer.
 * @param {BuildPlate} plate as it was
 * @param {BuildPlate|undefined} replaced
 * @param {() => any} again
 * @returns {Promise<void>}
 */
async function plateShareUndo(plate, replaced, again) {
  const back = { printer_id: plate.printer_id, other_printers: plateShareOthers(plate), is_default: !!plate.is_default };
  if (!await plateShareAsking((yes) => api('PUT', `plates/${plate.id}`, { ...back, ...yes }))) return;
  if (replaced) await api('PUT', `plates/${replaced.id}`, { is_default: true });
  toast('Rückgängig gemacht');
  again();
}
/**
 * Lay a plate into a printer. A shared plate of another printer moves here; if it lay there, say so and offer to take it back.
 * @param {number} id plate
 * @param {number} pid printer it was chosen at
 * @param {() => any} again draw the page again
 * @returns {Promise<void>}
 */
async function plateShareChoose(id, pid, again) {
  const plates = /** @type {BuildPlate[]} */ (await api('GET', 'plates'));
  const plate = plates.find((x) => x.id === id);
  const moves = !!plate && plate.printer_id !== pid && plateShareFits(plate, pid);
  const body = { is_default: true, ...(moves && { printer_id: pid }) };
  if (!await plateShareAsking((yes) => api('PUT', `plates/${id}`, { ...body, ...yes }))) { again(); return; }
  if (moves && plate.is_default) plateShareMoved(plate, pid, plates.find((x) => x.is_default && x.printer_id === pid && x.id !== id), again);
  else toast('Druckplatte gewechselt');
  again();
}
/** Say where the plate went. @param {BuildPlate} plate as it was @param {number} pid @param {BuildPlate|undefined} replaced @param {() => any} again */
function plateShareMoved(plate, pid, replaced, again) {
  const msg = `„${plate.name}“ liegt jetzt in ${plateShareName(pid)}. In ${plateShareName(plate.printer_id)} ist keine Platte mehr gewählt.`;
  if (feat('undo')) actionToast(msg, 'Rückgängig', () => plateShareUndo(plate, replaced, again));
  else toast(msg);
}
