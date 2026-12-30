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

/** Delete a place (question first, undo afterwards). @param {number} id @returns {Promise<void>} */
async function locationsDelete(id) {
  const l = locById(id);
  const pieces = await locationsPiecesAt(id);
  const several = pieces === 1 ? ' 1 fertiges Teil dort steht' : ` ${pieces} Stück fertige Teile dort stehen`;
  const finished = pieces ? `${several} dann ohne Ort im Bestand.` : '';
  if (!confirm(`Lagerort „${l.name}“ löschen? Rollen dort behalten den Eintrag, bis du sie umsortierst.${finished} Er liegt 30 Tage im Papierkorb.`)) return;
  try {
    const r = await api('DELETE', `locations/${l.id}`);
    await loadSuggest(); renderSettings();
    undoToast('Gelöscht', r, async () => {
      await loadSuggest();
      renderSettings();
    });
  } catch (e) { fail(e); }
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
  $$('#loc-list [data-lcount]').forEach((b) => b.addEventListener('click', lockedClick(() => prodlCountDialog(Number(b.dataset.lcount), locationsRedraw))));
  $$('#loc-list [data-lkind]').forEach((b) => b.addEventListener('click', () => { locationsListState.kind = b.dataset.lkind; locationsRedraw(); }));
  locationsFillPieces().catch(fail);
  locationsWireSorting();
}

/** The spool in a slot, or "leer". @param {Spool|undefined} s @returns {string} HTML */
const locationsSlotSpool = (s) => (s ? `${dot(s.color, 'sm', s.color_hex)} ${esc(stockSpoolTitle(s))}` : '<span class="muted">leer</span>');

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
