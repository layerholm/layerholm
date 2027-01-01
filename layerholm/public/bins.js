'use strict';
/* Layerholm – fixed compartments of a storage location: the number a roll lies in, its choice in forms, and the shelf view on the
   stock page. There a roll is moved by dragging (mouse or finger) or by tapping the roll and then the compartment (keyboard too).
   Depends on: basics.js (feat, esc, $, $$, dot, fmtNum, toast, api), stock-basics.js (locByName), stock.js (stockBulkUpdate,
   stockSpoolTitle, stockRemainingInfo, stockUi, stockSelMode).
   Provides: binsOf, binsSuffix, binsFieldHtml, binsAskTaken, binsShelfDraw, binsShow, binsMark.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: bins – global names in this file are called bins… or BINS_… (tools/global-names.mjs checks this)

/** A finger rests this long before the roll comes loose (a swipe scrolls the page) */
const BINS_HOLD_MS = 280;
/** Mouse and pen: this far before a press counts as dragging */
const BINS_DRAG_PX = 6;
/** What the shelf view is doing: the roll picked by tapping, the running drag, the compartment a scanned label showed */
const binsUi = { picked: 0, /** @type {any} */ drag: null, mark: 0, swallow: false };

/** The compartment of a roll, 0 = only at the place (or the number belongs to another place). @param {Spool} s @returns {number} */
function binsOf(s) {
  if (!feat('bins') || !s.bin || s.ams_unit_id) return 0;
  return locByName(s.location)?.id === s.bin_place ? s.bin : 0;
}
/** „ · Fach 3“ behind a place, empty without compartment. @param {Spool} s @returns {string} */
const binsSuffix = (s) => (binsOf(s) ? ` · Fach ${binsOf(s)}` : '');
/** The rolls of a place that lie in the shelf, used-up and loaded ones left out. @param {string} name @returns {Spool[]} */
const binsRollsAt = (name) => (state.spools || []).filter((s) => s.status !== 'empty' && !s.ams_unit_id && s.location === name);

/** Choices „1 … n“ of a place, taken ones say by whom. @param {string} location @param {number} current @param {number} own roll id @returns {string} HTML */
function binsOptionsHtml(location, current, own) {
  const place = locByName(location), rolls = binsRollsAt(location);
  const options = Array.from({ length: place?.bins || 0 }, (_, i) => {
    const other = rolls.find((s) => binsOf(s) === i + 1 && s.id !== own);
    const taken = other ? ` · belegt: ${[other.material, other.color].filter(Boolean).join(' ')}` : '';
    return `<option value="${i + 1}"${current === i + 1 ? ' selected' : ''}>Fach ${i + 1}${esc(taken)}</option>`;
  });
  return `<option value="">ohne Fach</option>${options.join('')}`;
}
/** The field „Fach“ of a roll form; hidden while the chosen place has none. @param {Partial<Spool>} rec @returns {string} HTML */
function binsFieldHtml(rec) {
  if (!feat('bins')) return '';
  const current = rec.id ? binsOf(/** @type {Spool} */ (rec)) : 0;
  return `<label class="field" data-bins-field data-own="${rec.id || 0}"${locByName(rec.location)?.bins ? '' : ' hidden'}>Fach
    <select name="bin">${binsOptionsHtml(rec.location || '', current, rec.id || 0)}</select></label>`;
}
// another place in a form: its own compartments, none chosen
document.addEventListener('change', (ev) => {
  const select = ev.target instanceof HTMLSelectElement && ev.target.name === 'location' ? ev.target : null;
  const field = /** @type {HTMLElement|null} */ (select?.form?.querySelector('[data-bins-field]'));
  if (!field) return;
  field.hidden = !locByName(select.value)?.bins;
  $('select', field).innerHTML = binsOptionsHtml(select.value, 0, Number(field.dataset.own));
});

/**
 * The server says the compartment is taken: ask, and send again with the yes.
 * @param {'GET'|'POST'|'PUT'|'DELETE'} method
 * @param {string} url
 * @param {any} body
 * @param {Error} question
 * @returns {Promise<any>}
 */
async function binsAskTaken(method, url, body, question) {
  // a request for several rolls is not repeated: its yes would not reach the single ones
  if (!body || body.items) throw question;
  if (!confirm(`${question.message}. Trotzdem in dieses Fach? Die andere Rolle liegt dann ohne Fach am Ort.`)) throw new Error('Nicht gespeichert');
  return api(method, url, { ...body, bin_ok: true });
}

/** One roll as a chip; `why` = it cannot be moved. @param {Spool} s @param {string} [why] @returns {string} HTML */
function binsChipHtml(s, why = '') {
  const rest = stockRemainingInfo(s);
  const name = [s.material, s.color].filter(Boolean).join(' ') || s.manufacturer;
  const label = `${stockSpoolTitle(s)}${binsOf(s) ? `, Fach ${binsOf(s)}` : ''}${why ? `, ${why}` : ''}`;
  return `<button type="button" class="bins-roll${why ? ' fixed' : ''}" ${why ? `data-why="${esc(why)}"` : `data-bins-roll="${s.id}" aria-pressed="${binsUi.picked === s.id}"`}
    title="${esc(label)}" aria-label="${esc(label)}">${spoolDot(s, 'sm')}<span><b>${esc(name)}</b><small>${
    esc(why || (rest ? `${fmtNum(rest.g, 0)} g` : SPOOL_STATUS[s.status]))}</small></span></button>`;
}
/** The rolls by compartment number. @param {Spool[]} rolls @returns {Map<number, Spool[]>} */
function binsByNumber(rolls) {
  const map = new Map();
  for (const s of rolls) map.set(binsOf(s), [...(map.get(binsOf(s)) || []), s]);
  return map;
}
/** The compartments of a place, in rows if the place says how many stand side by side. @param {StorageLocation} place @returns {string} HTML */
function binsGridHtml(place) {
  // grouped once: a place may hold a thousand rolls
  const inBin = binsByNumber(binsRollsAt(place.name)), lent = feat('lent');
  const cells = Array.from({ length: place.bins }, (_, i) => {
    const chips = (inBin.get(i + 1) || []).map((s) => binsChipHtml(s, lent && s.lent_to ? 'ist verliehen' : '')).join('');
    return `<div class="bins-cell${binsUi.mark === i + 1 ? ' mark' : ''}" data-drop="${i + 1}"><span class="bins-no">${i + 1}</span>${
      chips || `<button type="button" class="bins-free" data-target="${i + 1}" aria-label="Fach ${i + 1}, frei">frei</button>`}</div>`;
  });
  const columns = place.bin_columns ? `repeat(${place.bin_columns}, minmax(72px, 1fr))` : 'repeat(auto-fill, minmax(112px, 1fr))';
  return `<div class="bins-grid" data-css="grid-template-columns:${columns}">${cells.join('')}</div>`;
}
/** Rolls of this place that stay where they are, with the reason. @param {string} name @returns {string} HTML */
function binsAwayHtml(name) {
  const all = state.spools || [];
  const loaded = all.filter((s) => s.ams_unit_id && s.status !== 'empty' && s.prev_location === name).map((s) => binsChipHtml(s, `steckt in ${stockPlaceName(s)}`));
  const gone = all.filter((s) => s.missing_at && s.location === name).map((s) => binsChipHtml(s, 'fehlt seit der Inventur'));
  return loaded.length + gone.length ? `<div class="bins-row">${loaded.join('')}${gone.join('')}</div>` : '';
}
/** The whole view of one place. @param {StorageLocation} place @returns {string} HTML */
function binsShelfHtml(place) {
  const picked = (state.spools || []).find((s) => s.id === binsUi.picked);
  const loose = binsRollsAt(place.name).filter((s) => !binsOf(s));
  const bar = picked ? `<span><b>${esc(stockSpoolTitle(picked))}</b> gewählt. Tippe ein Fach an.</span>
      <button type="button" class="btn sm" data-bins="open">Rolle öffnen</button><button type="button" class="btn sm" data-bins="cancel">Abbrechen</button>`
    : `<span class="muted">${viewerOnly() ? '' : 'Rolle ziehen, oder Rolle antippen und dann das Fach.'}</span>`;
  return `<div class="section-title"><span>Fächer in ${esc(place.name)}</span><span>${place.bins}</span></div>
    <div class="bins-bar small" role="status">${bar}</div>${binsGridHtml(place)}
    <div class="bins-loose" data-drop="0"><span class="small muted">Ohne Fach (${loose.length})</span>
      <div class="bins-row">${loose.map((s) => binsChipHtml(s, feat('lent') && s.lent_to ? 'ist verliehen' : '')).join('')}</div>
      ${picked && binsOf(picked) ? '<button type="button" class="btn sm" data-target="0">Aus dem Fach nehmen</button>' : ''}</div>
    ${binsAwayHtml(place.name)}`;
}

/** The place the stock page shows, if it has compartments. @returns {StorageLocation|null} */
function binsShownPlace() {
  const name = stockUi.locs.length === 1 && !stockSelMode ? stockUi.locs[0] : '';
  const place = name && feat('bins') ? locByName(name) : null;
  return place?.bins ? place : null;
}
/** Mark one compartment at the next draw (a scanned label). @param {number} bin @returns {void} */
const binsMark = (bin) => { binsUi.mark = bin; };
/** Show the compartments above the stock list while one such place is chosen. @returns {void} */
function binsShelfDraw() {
  let box = $('#bins-shelf');
  const place = binsShownPlace();
  if (!place) { box?.remove(); binsUi.picked = 0; binsUi.mark = 0; return; }
  if (!box) {
    box = Object.assign(document.createElement('section'), { id: 'bins-shelf' });
    $('#stock-list').before(box);
    box.addEventListener('click', (ev) => binsClick(ev));
    box.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && binsUi.picked) binsPick(0); });
    box.addEventListener('pointerdown', binsPress);
    box.addEventListener('contextmenu', (ev) => { if (binsUi.drag) ev.preventDefault(); });
  }
  box.innerHTML = binsShelfHtml(place);
}
/** The stock page with the compartments of one place; `mark` shows one of them. @param {StorageLocation} place @param {number} [mark] @returns {void} */
function binsShow(place, mark = 0) {
  Object.assign(stockUi, { locs: [place.name], states: [], q: '' });
  binsUi.mark = mark;
  store.set('stockUi', stockUi);
  location.hash = '#stock';
}
/** Pick a roll (0 = none) and keep the keyboard on it. @param {number} id @returns {void} */
function binsPick(id) {
  const before = binsUi.picked;
  binsUi.picked = id;
  binsShelfDraw();
  $(`#bins-shelf [data-bins-roll="${id || before}"]`)?.focus();
}
/** A tap: pick a roll, choose the target, or say why a roll stays. @param {Event} ev @returns {void} */
function binsClick(ev) {
  const el = /** @type {HTMLElement|null} */ (/** @type {Element} */ (ev.target).closest('button'));
  if (!el || binsUi.swallow) return;
  if (el.dataset.why !== undefined) {
    // with a roll picked, its compartment is the target, as when dragging onto it
    const cell = Number(el.closest('[data-drop]')?.getAttribute('data-drop') || 0);
    if (binsUi.picked && cell) binsMove(binsUi.picked, cell).catch(fail);
    else toast(`Diese Rolle ${el.dataset.why} und lässt sich hier nicht verschieben`);
    return;
  }
  if (el.dataset.bins === 'cancel') { binsPick(0); return; }
  if (el.dataset.bins === 'open') { spoolAction(binsUi.picked, 'card'); return; }
  if (viewerOnly()) { if (el.dataset.binsRoll) spoolAction(Number(el.dataset.binsRoll), 'card'); return; }
  if (el.dataset.target !== undefined) { if (binsUi.picked) binsMove(binsUi.picked, Number(el.dataset.target)).catch(fail); return; }
  const id = Number(el.dataset.binsRoll), bin = Number(el.closest('[data-drop]')?.getAttribute('data-drop') || 0);
  // a second roll in a compartment is a target, a loose one is picked instead
  if (binsUi.picked && binsUi.picked !== id && bin) binsMove(binsUi.picked, bin).catch(fail);
  else binsPick(binsUi.picked === id ? 0 : id);
}
/**
 * Put a roll into a compartment (0 = out of it). A taken one asks to swap. Afterwards „Rückgängig“.
 * @param {number} id roll
 * @param {number} bin
 * @returns {Promise<void>}
 */
async function binsMove(id, bin) {
  const s = state.spools.find((x) => x.id === id), place = binsShownPlace();
  if (!s || !place || binsOf(s) === bin) { binsPick(0); return; }
  const other = bin ? binsRollsAt(place.name).find((x) => binsOf(x) === bin && x.id !== id) : null;
  if (other) {
    const goes = binsOf(s) ? `Sie kommt dann in Fach ${binsOf(s)}.` : 'Sie liegt dann ohne Fach am Ort.';
    if (!confirm(`In Fach ${bin} liegt „${stockSpoolTitle(other)}“. Tauschen? ${goes}`)) { binsPick(0); return; }
  }
  binsUi.picked = 0;
  const body = { location: place.name, bin: bin || null, ...(other ? { swap_with: other.id, bin_ok: true } : {}) };
  await stockBulkUpdate([s], body, other ? 'Getauscht' : bin ? `In Fach ${bin} gelegt` : 'Aus dem Fach genommen');
  $(`#bins-shelf [data-bins-roll="${id}"]`)?.focus();
}

/** A press on a roll: the start of a drag, at once with the mouse, after a short rest with a finger. @param {PointerEvent} ev @returns {void} */
function binsPress(ev) {
  const chip = /** @type {HTMLElement|null} */ (/** @type {Element} */ (ev.target).closest('[data-bins-roll]'));
  if (!chip || ev.button > 0 || viewerOnly() || binsUi.drag) return;
  const drag = { id: Number(chip.dataset.binsRoll), chip, x: ev.clientX, y: ev.clientY, pointer: ev.pointerId, ghost: null, timer: 0, over: null };
  if (ev.pointerType === 'touch') drag.timer = window.setTimeout(() => binsLift(drag), BINS_HOLD_MS);
  binsUi.drag = drag;
}
/** The roll comes loose and follows the pointer. @param {any} drag @returns {void} */
function binsLift(drag) {
  const ghost = /** @type {HTMLElement} */ (drag.chip.cloneNode(true));
  ghost.classList.add('bins-ghost');
  ghost.removeAttribute('data-bins-roll');
  ghost.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ghost);
  drag.ghost = ghost;
  drag.chip.classList.add('lifted');
  binsFollow(drag, drag.x, drag.y);
}
/** Move the ghost and mark the compartment under it. @param {any} drag @param {number} x @param {number} y @returns {void} */
function binsFollow(drag, x, y) {
  drag.ghost.style.left = `${x}px`;
  drag.ghost.style.top = `${y}px`;
  const over = document.elementFromPoint(x, y)?.closest('#bins-shelf [data-drop]') || null;
  if (over !== drag.over) { drag.over?.classList.remove('drop'); over?.classList.add('drop'); drag.over = over; }
}
/** End of the press or drag. @param {boolean} drop put the roll where the pointer is @returns {void} */
function binsRelease(drop) {
  const drag = binsUi.drag;
  if (!drag) return;
  binsUi.drag = null;
  window.clearTimeout(drag.timer);
  if (!drag.ghost) return;
  drag.ghost.remove();
  drag.chip.classList.remove('lifted');
  drag.over?.classList.remove('drop');
  // the click that follows a drag must not pick the roll again
  binsUi.swallow = true;
  window.setTimeout(() => { binsUi.swallow = false; }, 0);
  if (drop && drag.over) binsMove(drag.id, Number(drag.over.dataset.drop)).catch(fail);
}
document.addEventListener('pointermove', (ev) => {
  const drag = binsUi.drag;
  if (!drag || ev.pointerId !== drag.pointer) return;
  if (drag.ghost) { binsFollow(drag, ev.clientX, ev.clientY); return; }
  if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < BINS_DRAG_PX) return;
  if (ev.pointerType === 'touch') binsRelease(false); // moved before the roll came loose: the finger scrolls
  else binsLift(drag);
});
document.addEventListener('pointerup', (ev) => { if (ev.pointerId === binsUi.drag?.pointer) binsRelease(true); });
document.addEventListener('pointercancel', (ev) => { if (ev.pointerId === binsUi.drag?.pointer) binsRelease(false); });
// while a finger drags a roll the page stands still
document.addEventListener('touchmove', (ev) => { if (binsUi.drag?.ghost) ev.preventDefault(); }, { passive: false });
