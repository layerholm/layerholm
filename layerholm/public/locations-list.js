'use strict';
/* Layerholm – settings › storage locations: the list, sorting by hand, copy, and the slots of the multi-color units.
   Depends on: basics.js (api, esc, toast, fail, ICON, $, $$, sortAZ), stock-basics.js (locTree, locUsage, locById), stock.js (stockSpoolTitle);
   at runtime locations.js (locationsEdit, locationsCopyOf, locationsCapBar, locationsRuleText), settings.js (renderSettings).
   Provides: locationsListHtml, locationsListWire.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: locations – global names in this file are called locations… or LOCATIONS_… (tools/global-names.mjs checks this)

/** Is the list in "change the order" mode, and what was drawn last (kept for redrawing without loading the page again) */
const locationsListState = { sorting: false, kind: '', data: /** @type {{ qrCodes: LabelCode[], parts?: WbPart[], hotends?: AppHotend[] }|null} */ (null) };
window.addEventListener('hashchange', () => { locationsListState.sorting = false; });

/** Parent of a place in the tree (a parent that no longer exists counts as none). @param {StorageLocation} l @returns {number|null} */
const locationsParentOf = (l) => (l.parent_id && locById(l.parent_id) ? l.parent_id : null);

/**
 * The whole section: heading, explanation, list, button, slots of the multi-color units.
 * @param {{ qrCodes: LabelCode[], parts?: WbPart[], hotends?: AppHotend[] }} data
 * @returns {string} HTML
 */
function locationsListHtml(data) {
  locationsListState.data = data;
  return `<div class="section-title"><span>Lagerorte</span><span>${locEverything().length}</span></div>
    <p class="muted small" data-css="margin:0 2px 6px">„trocken“ = Trockenschrank, dort gibt es keinen Trocknen-Hinweis. Über ✎ legst du fest, wie viele Rollen
      hineinpassen, ob der Ort in einem anderen liegt (z. B. Probenfach im Filamentregal) und welche QR-Etiketten (z. B. K-2) zu ihm führen.
      Die Art „Zubehör und Ersatzteile“ (z. B. Schublade der Panda-Station)
      nimmt kein Filament auf; dort lagern Düsen und Kleinteile.${feat('product_stock') ? ' Im „Produktlager“ liegen fertige Teile.' : ''}</p>
    <div class="card" id="loc-list">${locationsListRowsHtml()}</div>
    ${feat('ams') ? `<p class="small" id="loc-unit-hint" data-css="margin:8px 2px">${locationsUnitText()}</p>` : ''}
    <button class="btn block" id="loc-add">+ Lagerort anlegen</button>
    ${locationsSlotsHtml()}`;
}

/** The filter by kind, only while a place for finished parts exists. @param {boolean} sorting @returns {string} HTML */
function locationsFilterHtml(sorting) {
  if (sorting || !prodlTargets().length) return '';
  const chips = [['', 'Alle'], ['filament', 'Filament'], ['products', 'Fertige Teile']].map(([value, word]) => {
    const on = locationsListState.kind === value;
    return `<button type="button" class="chip${on ? ' on' : ''}" data-lkind="${value}" aria-pressed="${on}">${word}</button>`;
  });
  return `<div class="item chips wrap">${chips.join('')}</div>`;
}

/** Does the place belong to the chosen filter? @param {StorageLocation} l @returns {boolean} */
function locationsInFilter(l) {
  const { kind } = locationsListState;
  if (!kind || !prodlTargets().length) return true;
  return kind === 'products' ? !!l.product_store : !l.only_accessories && l.product_store !== 1;
}

/** Toolbar and rows of the list. @returns {string} HTML */
function locationsListRowsHtml() {
  const rows = locTree('all'), sorting = locationsListState.sorting;
  const tools = rows.length < 2 ? '' : `<div class="item loc-tools">
    ${sorting && rows.some(({ l }) => l.position != null) ? '<button type="button" class="btn sm" id="loc-by-name">Nach Name sortieren</button>' : ''}
    <button type="button" class="btn sm${sorting ? ' primary' : ''}" id="loc-sort">${sorting ? 'Fertig' : 'Reihenfolge ändern'}</button></div>`;
  const draw = sorting ? locationsSortRowHtml : ({ l, depth }) => locationsRowHtml(l, depth, locationsListState.data);
  return tools + locationsFilterHtml(sorting) + rows.filter((row) => sorting || locationsInFilter(row.l)).map((row) => draw(row)).join('');
}

/** „Zählen“ for a place with finished parts, not for „Nur ansehen“. @param {StorageLocation} l @returns {string} HTML */
const locationsCountButton = (l) => (l.product_store && feat('product_stock') && !viewerOnly()
  ? `<button type="button" class="btn sm" data-lcount="${l.id}">Zählen</button>` : '');
/** Room for the number of finished pieces, filled when the list is wired. @param {StorageLocation} l @returns {string} HTML */
const locationsPiecesHtml = (l) => (l.product_store && feat('product_stock') ? `<div class="line2" data-lpieces="${l.id}"></div>` : '');

/** Row of a place only for finished parts: how many pieces lie there. @param {StorageLocation} l @param {number} depth @returns {string} HTML */
function locationsProductRowHtml(l, depth) {
  const parent = locById(l.parent_id);
  const sub = ['Produktlager, kein Filament', parent ? `liegt in ${parent.name}` : ''].filter(Boolean).join(' · ');
  return `
      <div class="item"${locationsIndent(depth)}>
        <span class="grow"><b>${depth ? '› ' : ''}${esc(l.name)}</b><div class="line2">${esc(sub)}</div>${locationsPiecesHtml(l)}</span>
        ${locationsCountButton(l)}${locationsRowButtons(l)}
      </div>`;
}

/** Write the number of pieces into the rows of the places for finished parts. @returns {Promise<void>} */
async function locationsFillPieces() {
  const rows = $$('#loc-list [data-lpieces]');
  if (!rows.length) return;
  const { products } = await api('GET', 'products');
  const lying = products.flatMap((p) => p.variants).flatMap((v) => v.places || []);
  for (const el of rows) {
    const n = lying.filter((x) => x.id === Number(el.dataset.lpieces)).reduce((sum, x) => sum + x.qty, 0);
    el.textContent = n === 1 ? '1 fertiges Teil' : `${n} Stück fertige Teile`;
  }
}

/** Indentation of a row in the tree as a data-css attribute (empty without depth). @param {number} depth @returns {string} */
const locationsIndent = (depth) => (depth ? ` data-css="padding-left:${12 + depth * PAGES_INDENT_PX_PER_LEVEL}px"` : '');

/** Buttons of a row in the normal list: copy (wide screens), edit, delete. @param {StorageLocation} l @returns {string} HTML */
const locationsRowButtons = (l) => `<button class="icon-btn loc-copy" data-lcopy="${l.id}" aria-label="${esc(l.name)} kopieren">${ICON.copy}</button>
        <button class="icon-btn" data-ren="${l.id}" aria-label="Bearbeiten">${ICON.edit}</button>
        <button class="icon-btn" data-ldel="${l.id}" aria-label="Löschen">${ICON.trash}</button>`;

/** Row in "change the order" mode: name, up, down (only among the places with the same parent). @param {{ l: StorageLocation, depth: number }} row */
function locationsSortRowHtml({ l, depth }) {
  const siblings = locTree('all').filter((x) => locationsParentOf(x.l) === locationsParentOf(l)).map((x) => x.l.id);
  const at = siblings.indexOf(l.id);
  /** One arrow button. @param {number} dir @param {boolean} off @returns {string} */
  const arrow = (dir, off) => `<button type="button" class="icon-btn" data-lmove="${l.id}" data-dir="${dir}" aria-label="${
    dir < 0 ? `${esc(l.name)} nach oben` : `${esc(l.name)} nach unten`}"${off ? ' disabled' : ''}>${dir < 0 ? '↑' : '↓'}</button>`;
  return `<div class="item"${locationsIndent(depth)}><span class="grow"><b>${depth ? '› ' : ''}${esc(l.name)}</b></span>
    ${arrow(-1, at === 0)}${arrow(1, at === siblings.length - 1)}</div>`;
}

/**
 * Row of a storage location with occupancy, parent location, QR labels, "dry" and buttons.
 * @param {StorageLocation} l
 * @param {number} depth depth in the tree
 * @param {{ qrCodes: LabelCode[], parts?: WbPart[], hotends?: AppHotend[] }} data labels, small parts and nozzles
 * @returns {string} HTML
 */
function locationsRowHtml(l, depth, data) {
  if (l.only_accessories) return locationsAccessoriesRowHtml(l, depth, data);
  if (l.product_store === 1) return locationsProductRowHtml(l, depth);
  const u = locUsage(l.name);
  const parent = locById(l.parent_id);
  const qr = data.qrCodes.filter((c) => c.location === l.name).map((c) => c.code);
  const slots = locSampleDrawer(l) ? 0 : l.parent_slots ?? 1; // sample drawer counts separately in the parent location
  const sub = [parent ? `liegt in ${parent.name} · belegt ${slots === 0 ? 'keinen Platz' : `${slots} ${slots === 1 ? 'Platz' : 'Plätze'}`}` : '',
    u.cap !== null ? `${u.used} von ${u.cap} belegt` : `${u.direct} ${u.direct === 1 ? 'Rolle' : 'Rollen'}${u.kids ? ` + ${u.kids} Platz für Unterorte` : ''}`,
    locationsSamplesText(u),
    qr.length ? `QR: ${qr.join(', ')}` : '', feat('storage_rules') ? locationsRuleText(l) : ''].filter(Boolean).join(' · ');
  return `
      <div class="item"${locationsIndent(depth)}>
        <span class="grow"><b>${depth ? '› ' : ''}${esc(l.name)}</b><div class="line2">${esc(sub)}</div>${locationsPiecesHtml(l)}${u.cap !== null ? locationsCapBar(u) : ''}</span>
        <label class="check small"><input type="checkbox" data-dry="${l.id}"${locationIsDry(l) ? ' checked' : ''}> trocken</label>
        ${l.bins && feat('bins') ? `<button type="button" class="btn sm" data-lbins="${l.id}">Fächer</button>` : ''}
        ${locationsCountButton(l)}${locationsRowButtons(l)}
      </div>`;
}

/**
 * Row of a storage location only for accessories and spare parts: what is stored there (small parts, nozzles), no filament, no occupancy.
 * @param {StorageLocation} l
 * @param {number} depth depth in the tree
 * @param {{ qrCodes: LabelCode[], parts?: WbPart[], hotends?: AppHotend[] }} data labels, small parts and nozzles
 * @returns {string} HTML
 */
function locationsAccessoriesRowHtml(l, depth, data) {
  const parent = locById(l.parent_id);
  const partList = (data.parts || []).filter((p) => p.location === l.name).length;
  const nozzles = (data.hotends || []).filter((h) => h.location === l.name).length;
  const qr = data.qrCodes.filter((c) => c.location === l.name).map((c) => c.code);
  const sub = ['Zubehör und Ersatzteile, kein Filament', parent ? `liegt in ${parent.name}` : '', `${partList} ${partList === 1 ? 'Kleinteil' : 'Kleinteile'}`,
    `${nozzles} ${nozzles === 1 ? 'Düse' : 'Düsen'}`, qr.length ? `QR: ${qr.join(', ')}` : ''].filter(Boolean).join(' · ');
  return `
      <div class="item"${locationsIndent(depth)}>
        <span class="grow"><b>${depth ? '› ' : ''}${esc(l.name)}</b><div class="line2">${esc(sub)}</div></span>
        ${locationsRowButtons(l)}
      </div>`;
}

/**
 * All places as ids in tree order, with the places of each level sorted by the given comparison.
 * @param {(a: StorageLocation, b: StorageLocation) => number} compare
 * @returns {number[]}
 */
function locationsIds(compare) {
  const all = locTree('all').map((x) => x.l), ids = [];
  /** Places below pid, their sub-places right behind. @param {number|null} pid */
  const walk = (pid) => all.filter((l) => locationsParentOf(l) === pid).sort(compare).forEach((l) => { ids.push(l.id); walk(l.id); });
  walk(null);
  return ids;
}

/** The ids with one place moved one step among its siblings (its sub-places go with it). @param {number} id @param {number} dir -1 up, 1 down */
function locationsMovedIds(id, dir) {
  const all = locTree('all').map((x) => x.l), rank = new Map(all.map((l, i) => [l.id, i]));
  const siblings = all.filter((l) => locationsParentOf(l) === locationsParentOf(locById(id))), other = siblings[siblings.findIndex((l) => l.id === id) + dir];
  if (other) { const mine = rank.get(id); rank.set(id, rank.get(other.id)); rank.set(other.id, mine); }
  return locationsIds((a, b) => rank.get(a.id) - rank.get(b.id));
}

/** Store the order, then draw the list again with the new one. @param {{ ids: number[] }|{ by_name: true }} order @returns {Promise<void>} */
async function locationsSaveOrder(order) {
  try { await api('POST', 'locations/order', order); } catch (e) { fail(e); }
  await loadSuggest();
  locationsRedraw();
}

/** Draw the rows again and wire them. @returns {void} */
function locationsRedraw() {
  const box = $('#loc-list');
  if (!box) return;
  box.innerHTML = locationsListRowsHtml();
  locationsListWire();
}

/** Keep the focus on the pressed arrow, at the end of the list on the other one (the pressed one is off then). @param {number} id @param {number} dir */
function locationsFocusArrow(id, dir) {
  /** The arrow of this place in one direction, if it can be pressed. */
  const arrow = (d) => /** @type {HTMLButtonElement|null} */ ($(`#loc-list [data-lmove="${id}"][data-dir="${d}"]:not([disabled])`));
  (arrow(dir) || arrow(-dir))?.focus();
}

/** Move one place and keep the keyboard where it was. @param {number} id @param {number} dir @returns {Promise<void>} */
async function locationsMove(id, dir) {
  await locationsSaveOrder({ ids: locationsMovedIds(id, dir) });
  locationsFocusArrow(id, dir);
}

/** Back to the list by name, new places find their spot by themselves again; asks first, because the own order is lost. @returns {Promise<void>} */
async function locationsSortByName() {
  if (!confirm('Alle Lagerorte nach Name sortieren? Das ersetzt deine eigene Reihenfolge.')) return;
  await locationsSaveOrder({ by_name: true });
  toast('Nach Name sortiert');
}

/** Buttons for changing the order. @returns {void} */
function locationsWireSorting() {
  $('#loc-sort')?.addEventListener('click', () => {
    locationsListState.sorting = !locationsListState.sorting;
    locationsRedraw();
    /** @type {HTMLElement|null} */ ($('#loc-sort'))?.focus();
  });
  $('#loc-by-name')?.addEventListener('click', lockedClick(locationsSortByName));
  $$('#loc-list [data-lmove]').forEach((b) => b.addEventListener('click', lockedClick(() => locationsMove(Number(b.dataset.lmove), Number(b.dataset.dir)))));
}

/** Rolls shown by name in the window before a place is deleted */
const LOCATIONS_DELETE_SHOWN = 6;

/** Free slots of the multi-color units as choices, for a place that is in truth one slot. @returns {string} HTML */
function locationsFreeSlotsHtml() {
  if (!feat('ams')) return '';
  const taken = new Set((state.spools || []).filter((s) => s.ams_unit_id && s.status !== 'empty').map((s) => `${s.ams_unit_id}:${s.ams_slot}`));
  return (state.amsUnits || []).map((u) => {
    const free = Array.from({ length: u.slots }, (_, i) => i + 1).filter((slot) => !taken.has(`${u.id}:${slot}`));
    return free.length ? `<optgroup label="${esc(stockUnitTitle(u))}">${free.map((slot) => `<option value="slot:${u.id}:${slot}">Fach ${slot}</option>`).join('')}</optgroup>` : '';
  }).join('');
}

/** Window before a place with rolls is deleted: which rolls lie there and where they go. @param {StorageLocation} l @param {Spool[]} rolls @param {string} finished */
function locationsDeleteBodyHtml(l, rolls, finished) {
  const one = rolls.length === 1, more = rolls.length - LOCATIONS_DELETE_SHOWN;
  const places = locTree().filter(({ l: x }) => x.id !== l.id)
    .map(({ l: x, depth }) => `<option value="${x.id}">${'   '.repeat(depth)}${depth ? '› ' : ''}${esc(x.name)}</option>`).join('');
  return `<p>${one ? 'Hier liegt noch eine Rolle. Sie bleibt' : `Hier liegen noch ${counted(rolls.length, 'Rolle', 'Rollen')}. Sie bleiben`} in der App.</p>
    <div class="card">${rolls.slice(0, LOCATIONS_DELETE_SHOWN).map((s) => `<div class="item">${spoolDot(s)}
      <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(stockSpoolNo(s))}</div></span></div>`).join('')}${more > 0
      ? `<div class="item muted small">und ${more} weitere</div>` : ''}</div>
    <label class="field">${one ? 'Wo liegt sie wirklich?' : 'Wo liegen sie wirklich?'}<select name="to"><option value="">weiß ich noch nicht (ohne Lagerort)</option>
      ${places}${one ? locationsFreeSlotsHtml() : ''}</select></label>
    <p class="muted small">Weißt du es noch nicht, hilft dir später im Lager der Filter „ohne Lagerort“.${!one && feat('ams') && state.amsUnits.length
      ? ` Stecken sie ${terms('in einer Mehrfarb-Einheit')}, trag sie danach unter <a href="#ams">${esc(terms('Mehrfarb-Einheiten'))}</a> ins Fach ein.` : ''}</p>
    <p class="muted small">${finished} Der Lagerort liegt 30 Tage im Papierkorb.</p>`;
}

/** Delete a place on the server and offer the way back. @param {number} id @param {string} [to] id of the place its rolls go to @returns {Promise<void>} */
async function locationsDeleteSend(id, to = '') {
  const r = await api('DELETE', `locations/${id}${to ? `?to=${to}` : ''}`);
  /** Load the changed places and rolls and draw the page. */
  const redraw = async () => { [state.spools] = await Promise.all([api('GET', 'spools'), loadSuggest()]); renderSettings(); };
  await redraw();
  undoToast('Gelöscht', r, redraw);
}

/**
 * What was chosen in the window: another place, a slot, or none. A slot comes first: if that is refused or cancelled, the place stays.
 * @param {StorageLocation} l
 * @param {Spool} roll the one that goes into a slot
 * @param {string} to
 * @returns {Promise<boolean>} false = window stays open
 */
async function locationsDeleteTo(l, roll, to) {
  const [kind, unitId, slot] = to.split(':'), unit = state.amsUnits.find((u) => u.id === Number(unitId));
  const intoSlot = kind === 'slot';
  if (intoSlot && await amsLoadSpool(/** @type {any} */ (unit), Number(slot), roll, null, null) === null) return false;
  await locationsDeleteSend(l.id, intoSlot ? '' : to);
  return true;
}

/** Ask where the rolls of a place go, then delete it. @param {StorageLocation} l @param {Spool[]} rolls @param {string} finished note on finished parts @returns {void} */
function locationsDeleteAsk(l, rolls, finished) {
  formOpenModal({ title: `Lagerort „${l.name}“ löschen`, submitLabel: 'Löschen', body: locationsDeleteBodyHtml(l, rolls, finished),
    onSubmit: (d) => locationsDeleteTo(l, rolls[0], String(d.to || '')) });
}

/** Delete a place (question first, undo afterwards). @param {number} id @returns {Promise<void>} */
async function locationsDelete(id) {
  const l = locById(id);
  const pieces = await locationsPiecesAt(id);
  const several = pieces === 1 ? ' 1 fertiges Teil dort steht' : ` ${pieces} Stück fertige Teile dort stehen`;
  const finished = pieces ? `${several} dann ohne Ort im Bestand.` : '';
  const rolls = (state.spools || []).filter((s) => s.status !== 'empty' && !s.ams_unit_id && s.location === l.name);
  if (rolls.length) { locationsDeleteAsk(l, rolls, finished); return; }
  const { parts = [], hotends = [] } = locationsListState.data || {};
  const small = [...parts, ...hotends].some((x) => x.location === l.name) ? ' Düsen und Kleinteile dort stehen dann ohne Lagerort.' : '';
  if (!confirm(`Lagerort „${l.name}“ löschen?${small}${finished} Er liegt 30 Tage im Papierkorb.`)) return;
  try { await locationsDeleteSend(l.id); } catch (e) { fail(e); }
}

/** Box "dry" of a row. @param {HTMLInputElement} c @returns {Promise<void>} */
async function locationsSaveDry(c) {
  try {
    await api('PUT', `locations/${c.dataset.dry}`, { is_dry: locationDryValue(c.checked, locById(Number(c.dataset.dry))?.parent_id) });
    toast('Gespeichert');
    await loadSuggest();
  } catch (e) { fail(e); }
}

/** Wire the rows of the list (dry, copy, edit, delete, order). @returns {void} */
function locationsListWire() {
  /** @type {HTMLInputElement[]} */ ($$('#loc-list [data-dry]')).forEach((c) => c.addEventListener('change', () => locationsSaveDry(c)));
  $$('#loc-list [data-ren]').forEach((b) => b.addEventListener('click', () => locationsEdit(locById(Number(b.dataset.ren)))));
  $$('#loc-list [data-lcopy]').forEach((b) => b.addEventListener('click', () => locationsEdit(locationsCopyOf(locById(Number(b.dataset.lcopy))))));
  $$('#loc-list [data-ldel]').forEach((b) => b.addEventListener('click', lockedClick(() => locationsDelete(Number(b.dataset.ldel)))));
  $$('#loc-list [data-lbins]').forEach((b) => b.addEventListener('click', () => binsShow(locById(Number(b.dataset.lbins)))));
  $$('#loc-list [data-lcount]').forEach((b) => b.addEventListener('click', lockedClick(() => prodlCountDialog(Number(b.dataset.lcount), locationsRedraw))));
  $$('#loc-list [data-lkind]').forEach((b) => b.addEventListener('click', () => { locationsListState.kind = b.dataset.lkind; locationsRedraw(); }));
  locationsFillPieces().catch(fail);
  locationsWireSorting();
}

/** The spool in a slot, or "leer". @param {Spool|undefined} s @returns {string} HTML */
const locationsSlotSpool = (s) => (s ? `${spoolDot(s, 'sm')} ${esc(stockSpoolTitle(s))}` : '<span class="muted">leer</span>');

/** One multi-color unit, folded: name, printer, occupancy, then the slots. @param {AmsUnit} unit @returns {string} HTML */
function locationsUnitHtml(unit) {
  const inside = (state.spools || []).filter((s) => s.ams_unit_id === unit.id && s.status !== 'empty');
  const printer = (state.printers || []).find((p) => p.id === unit.printer_id) || (state.printers || []).find((p) => p.main);
  const slots = Array.from({ length: unit.slots }, (_, i) => `<div class="small">Fach ${i + 1}: ${locationsSlotSpool(inside.find((s) => s.ams_slot === i + 1))}</div>`);
  return `<details class="card card-pad loc-unit" data-unit="${unit.id}"><summary><b>${esc(unit.name)}</b>${printer ? ` · ${esc(printer.name)}` : ''} · ${
    inside.length} von ${unit.slots} belegt</summary>${slots.join('')}</details>`;
}

/** Slots of the multi-color units, kept by the app (read only). @returns {string} HTML, empty without units */
function locationsSlotsHtml() {
  if (!feat('ams') || !(state.amsUnits || []).length) return '';
  return `<div class="section-title"><span>Fächer in deinen Druckern</span></div>
    <p class="muted small" data-css="margin:0 2px 6px">Diese Fächer führt die App selbst. Ändern kannst du sie in der
      <a href="#ams">Ansicht ${esc(terms('Mehrfarb-Einheiten'))}</a>.</p>
    ${state.amsUnits.map(locationsUnitHtml).join('')}`;
}
