'use strict';
/* Layerholm – labels & color swatches (labels page): labels for spools and parts, print color swatches and
   manage already printed QR lids and compartment signs (delete), read and write NFC stickers. */
// Prefix: labels – global names in this file are called labels… or LABELS_… (tools/global-names.mjs checks this)

/* ================= Labels & color samples ================= */
/** @type {{ kind: string, format: string, sel: Set<string>, q: string, loc: string }} kind: spool, part or compartment (also from kind query parameter) */
const labelsLabelPageUi = { kind: 'spool', format: store.get('labelFormat', '62x29'), sel: new Set(), q: '', loc: '' };
/** Chosen label layout, a key from the server (labels/layouts) */
const labelsLayout = { key: store.get('labelLayout', 'standard') };
/** keep the NFC section expanded when the page is redrawn */
let labelsNfcOpen = false;
const LABELS_LABEL_KINDS = [['spool', 'Rollen'], ['compartment', 'Fächer'], ['part', 'Kleinteile']];

/**
 * Loads what can be printed on, uniformly as { id, title, sub, color? }.
 * @param {string} kind spool, part or compartment (anything else counts as compartment)
 * @returns {Promise<WbLabelItem[]>}
 */
async function labelsLoadLabelItems(kind) {
  if (kind === 'spool') {
    const spools = (await api('GET', 'spools')).filter((s) => s.status !== 'empty');
    return spools.map((s) => ({ id: s.id, title: [s.manufacturer, s.material, s.color].filter(Boolean).join(' '), sub: [stockSpoolNo(s),
      stockPlaceName(s)].filter(Boolean).join(' · '), color: s.color_hex, spool: s, place: s }));
  }
  if (kind === 'part') return (await api('GET', 'parts')).items.map((p) => ({ id: p.id, title: p.name, sub: [p.category, p.location].filter(Boolean).join(' · '), place: p }));
  const signs = (await api('GET', 'labels/codes')).map((c) => ({ id: c.code, title: `Fach ${c.code}`, sub: c.location || '' }));
  return [...signs, ...labelsBinItems()];
}

/** One label per compartment of a place with compartments (bins.js); its QR code opens the place at it. @returns {WbLabelItem[]} */
const labelsBinItems = () => (feat('bins') ? state.locations.filter((l) => l.bins).flatMap((l) => Array.from({ length: l.bins }, (_, i) =>
  ({ id: `B${l.id}-${i + 1}`, title: `${l.name}: Fach ${i + 1}`, sub: 'QR-Code öffnet dieses Fach' }))) : []);
/** Does the label list need a search: as many entries as give the lists in the settings one. @param {WbLabelItem[]} items @returns {boolean} */
const labelsSearchable = (items) => items.length >= SETTINGS_LIST_SEARCH_FROM;
/**
 * Does the entry match the search and the storage location? Spools are searched as everywhere (spoolPickHit).
 * @param {WbLabelItem} item
 * @param {string} q search in lower case
 * @param {Set<string>|null} places the chosen location with its sub-locations
 * @returns {boolean}
 */
function labelsMatch(item, q, places) {
  const { loc } = labelsLabelPageUi, s = item.spool;
  if (loc && !listLocationMatch(/** @type {any} */ (item.place || {}), loc, places)) return false;
  if (!q) return true;
  return s ? spoolPickHit(s, q) : searchMatches(`${item.title} ${item.sub}`, q);
}
/** The entries the search and the location leave. @param {WbLabelItem[]} items @returns {WbLabelItem[]} */
function labelsShown(items) {
  if (!labelsSearchable(items)) return items;
  const { loc } = labelsLabelPageUi, q = labelsLabelPageUi.q.trim().toLowerCase();
  const places = loc && !loc.startsWith('__') && !loc.startsWith('ams:') ? locDescendants(loc) : null;
  return items.filter((item) => labelsMatch(item, q, places));
}
/** Storage locations to choose from: for spools as on the stock page, for parts the places they have. @param {WbLabelItem[]} items @returns {string} HTML */
function labelsLocationHtml(items) {
  if (labelsLabelPageUi.kind === 'compartment') return '';
  const spools = items.map((i) => i.spool).filter(Boolean);
  const places = spools.length ? stockLocationFilterOptions(spools)
    : [...new Set(items.map((i) => i.place?.location).filter(Boolean))].sort(sortAZ).map((v) => ({ v, label: v }));
  const units = spools.length && state.amsUnits.length ? [{ v: '__ams', label: `${terms('In Mehrfarb-Einheiten')} (alle)` },
    ...state.amsUnits.map((u) => ({ v: `ams:${u.id}`, label: stockUnitTitle(u) }))] : [];
  const all = [{ v: '', label: 'Alle Lagerorte' }, ...units, ...places, { v: '__none', label: 'ohne Lagerort' }];
  if (!all.some((o) => o.v === labelsLabelPageUi.loc)) labelsLabelPageUi.loc = '';
  return `<select id="label-loc" aria-label="Lagerort" data-css="flex:1 1 12em">${all.map((o) =>
    `<option value="${esc(o.v)}"${o.v === labelsLabelPageUi.loc ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
}
/** Search field and location above a long list. @param {WbLabelItem[]} items @returns {string} HTML */
const labelsSearchHtml = (items) => (labelsSearchable(items) ? `<div class="row" data-css="gap:8px;margin-bottom:8px;flex-wrap:wrap">
    <input type="search" id="label-q" placeholder="Suchen: Name, Farbe, Material, Nr. …" aria-label="Etiketten suchen" value="${esc(labelsLabelPageUi.q)}"
      data-css="flex:2 1 14em;min-width:0">${labelsLocationHtml(items)}</div>` : '');
/** What the line beside „Alle“ and „Keine“ says: how much is shown, and how many of the chosen ones are not. @param {number} shown @param {WbLabelItem[]} items */
function labelsCountText(shown, items) {
  if (shown === items.length) return '';
  const hidden = labelsLabelPageUi.sel.size - $$('.item:not([hidden]) > [data-labelid]:checked').length;
  return [`${shown} von ${items.length} gezeigt`, hidden ? `${labelsLabelPageUi.sel.size} gewählt, davon ${hidden} nicht gezeigt` : ''].filter(Boolean).join(' · ');
}
/** Hide what does not match, count the chosen ones. @param {WbLabelItem[]} items @returns {void} */
function labelsApply(items) {
  const shown = new Set(labelsShown(items).map((i) => String(i.id)));
  $$('[data-labelid]').forEach((box) => { box.closest('label').hidden = !shown.has(box.dataset.labelid); });
  $('#label-n').textContent = String(labelsLabelPageUi.sel.size);
  $('#label-count').textContent = labelsCountText(shown.size, items);
  $('#label-none-found').hidden = shown.size > 0 || !items.length;
}
/** Search, location, „Alle“ (the shown ones) and „Keine“. @param {WbLabelItem[]} items @returns {void} */
function labelsWireSearch(items) {
  /** Remember what was chosen and show it. */
  const change = (key, value) => { labelsLabelPageUi[key] = value; pagesTypedSet(key === 'q' ? 'labelsQ' : 'labelsLoc', value); labelsApply(items); };
  $('#label-q')?.addEventListener('input', (e) => change('q', /** @type {HTMLInputElement} */ (e.target).value));
  $('#label-loc')?.addEventListener('change', (e) => change('loc', /** @type {HTMLSelectElement} */ (e.target).value));
  /** Tick or untick rows and remember it. */
  const tick = (ids, on) => {
    for (const id of ids) if (on) labelsLabelPageUi.sel.add(id); else labelsLabelPageUi.sel.delete(id);
    $$('[data-labelid]').forEach((box) => { /** @type {HTMLInputElement} */ (box).checked = labelsLabelPageUi.sel.has(box.dataset.labelid); });
    labelsApply(items);
  };
  $('#label-all').addEventListener('click', () => tick(labelsShown(items).map((i) => String(i.id)), true));
  $('#label-none').addEventListener('click', () => tick([...labelsLabelPageUi.sel], false));
}

/**
 * Selection row of a label.
 * @param {WbLabelItem} item
 * @returns {string} HTML
 */
function labelsLabelItemHtml(item) {
  const colorDot = item.color ? `<i data-css="width:14px;height:14px;border-radius:50%;background:${
  colorFill(item.color, item.spool?.more_colors)};border:1px solid var(--dot-ring)"></i>` : '';
  return `<label class="item" data-css="cursor:pointer"><input type="checkbox" data-labelid="${esc(item.id)}"${labelsLabelPageUi.sel.has(String(item.id))
    ? ' checked' : ''}>${colorDot}<span class="grow"><b>${esc(item.title)}</b><div class="line2">${esc(item.sub)}</div></span></label>`;
}

/**
 * Card "For 3D printing": QR lid, slot labels, manage printed ones, colour samples.
 * @param {string} colorSamples colour samples button (HTML, empty without the feature)
 * @returns {string} HTML
 */
function labelsPrint3dHtml(colorSamples) {
  return `<div class="card card-pad" data-css="margin-bottom:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <span class="grow small"><b>${
        iconHtml('printer')} Zum 3D-Drucken:</b> QR-Deckel fürs Nabenloch (mit Nummer, optional NFC) und Fachschilder für Regal, Panda Station oder Kallax als 3MF.</span>
      <button type="button" class="btn" id="label-caps">QR-Deckel & Fachschilder …</button>
      <button type="button" class="btn" id="label-manage" title="Gedruckte Deckel und Schilder ansehen oder löschen">${iconHtml('trash')} Gedruckte verwalten …</button>
      ${colorSamples}</div>`;
}

/** The search of a long list, „Alle“ and „Keine“, and the rows. @param {WbLabelItem[]} items @returns {string} HTML */
function labelsListHtml(items) {
  return `${labelsSearchHtml(items)}
    <div class="row" data-css="gap:8px;margin-bottom:6px;align-items:center;flex-wrap:wrap"><button type="button" class="btn sm" id="label-all">Alle</button>
      <button type="button" class="btn sm" id="label-none">Keine</button><span class="muted small" id="label-count" role="status"></span></div>
    <div class="card">${items.length ? items.map(labelsLabelItemHtml).join('') : '<div class="empty">Nichts vorhanden.</div>'}
      <div class="empty" id="label-none-found" hidden>Nichts gefunden.</div></div>`;
}

/**
 * Labels page: 3D print buttons, kind, format and selection list.
 * @param {Object<string, string>} formats format key → label
 * @param {WbLabelItem[]} items
 * @param {Object<string, string>} layouts layout key → description
 * @returns {string} HTML
 */
function labelsHtml(formats, items, layouts) {
  const colorSamples = feat('labels') ? '<a class="btn" href="#colors">' + iconHtml('colors') + ' Farbmuster …</a>' : '';
  const kinds = LABELS_LABEL_KINDS.filter(([key]) => key !== 'part' || feat('small_parts') || feat('spare_parts')); // parts only if the server offers them
  const kindButtons = kinds.map(([key, label]) => `<button type="button" data-labelkind="${key}" class="${labelsLabelPageUi.kind === key ? 'on' : ''}">${
    label}</button>`).join('');
  const formatOptions = Object.entries(formats).map(([key, label]) => `<option value="${key}"${labelsLabelPageUi.format === key ? ' selected' : ''}>${
    esc(label)}</option>`).join('');
  return `${labelsPrint3dHtml(colorSamples)}${labelsNfcHtml()}
    <div class="section-title"><span>Etiketten (Papier)</span></div>
    <span class="seg block-seg" data-css="margin-bottom:10px">${kindButtons}</span>
    <div class="card card-pad" data-css="margin-bottom:10px"><div class="row" data-css="gap:8px;flex-wrap:wrap;align-items:center">
      <label class="small" data-css="display:flex;flex-wrap:wrap;gap:6px;align-items:center;flex:1 1 100%">Format <select id="label-fmt" data-css="flex:1 1 17em">${
        formatOptions}</select></label>
      <label class="small" data-css="display:flex;flex-wrap:wrap;gap:6px;align-items:center;flex:1 1 100%">Aufbau <select id="label-layout" data-css="flex:1 1 17em">${
        labelsLayoutOptions(layouts)}</select></label>
      <button type="button" class="btn primary" id="label-print">${iconHtml('labels')} Etiketten öffnen (<span id="label-n">0</span>)</button>
      <button type="button" class="btn" id="label-image" title="Jedes gewählte Etikett als PNG-Bild (300 dpi)">${iconHtml('image')} Als Bild speichern</button>
      </div>
      <p class="muted small" data-css="margin:6px 0 0">Öffnet die Etiketten in einem neuen Fenster. Dort druckst du mit dem Knopf <b>Drucken</b>` +
        ` auf den Etikettendrucker oder A4-Bogen (Skalierung 100 %, Ränder „Keine“) oder speicherst die Seite als PDF. Der QR-Code öffnet Rolle, Fach bzw. Kleinteil in der ` +
          `App.</p></div>
    ${labelsListHtml(items)}`;
}

/**
 * Select list of the label layouts.
 * @param {Object<string, string>} layouts key → description
 * @returns {string} HTML
 */
function labelsLayoutOptions(layouts) {
  return Object.entries(layouts).map(([key, label]) => `<option value="${esc(key)}"${labelsLayout.key === key ? ' selected' : ''}>${esc(label)}</option>`).join('');
}

/**
 * "NFC stickers" section (only with the "NFC stickers" feature): read a chip, write stickers, assigned chips.
 * @returns {string} HTML (empty if the feature is off)
 */
function labelsNfcHtml() {
  if (!feat('nfc')) return '';
  return `<details class="card card-pad" id="label-nfc" data-css="margin-bottom:10px"${labelsNfcOpen ? ' open' : ''}><summary><b>${
    iconHtml('nfc')} NFC-Aufkleber lesen und beschreiben</b>` +
    `</summary><div data-css="margin-top:8px">${nfcSettingsHtml()}</div></details>`;
}

/** Open the label sheet of the selection in a new window. @returns {void} */
function labelsOpenLabelSheet() {
  if (!labelsLabelPageUi.sel.size) return toast('Wähle etwas aus');
  const ids = [...labelsLabelPageUi.sel].join(',');
  const ui = labelsLabelPageUi, layout = encodeURIComponent(labelsLayout.key);
  /** Open the sheet in a new window. @returns {void} */
  const sheet = () => { window.open(`/api/labels/sheet.html?kind=${ui.kind}&format=${encodeURIComponent(ui.format)}&layout=${layout}&ids=${encodeURIComponent(ids)}`, '_blank'); };
  if (viewerOnly() || !labelPrinterReady()) return sheet(); // a label printer is sent to by writing, which "Nur ansehen" may not
  // with a network label printer: ask where to, as on the spool and part cards
  /** Image address of one label. @param {string} id @returns {string} */
  const one = (id) => `/api/labels/item.svg?kind=${ui.kind}&id=${encodeURIComponent(id)}&format=${encodeURIComponent(ui.format)}&layout=${layout}`;
  void labelPrinterPrintUrls([...ui.sel].map(one), sheet);
}

/** Choose the layout and save labels as images. @returns {void} */
function labelsWireLayout() {
  $('#label-layout').addEventListener('change', (e) => {
    labelsLayout.key = /** @type {HTMLInputElement} */ (e.target).value;
    store.set('labelLayout', labelsLayout.key);
  });
  $('#label-image').addEventListener('click', () => limgSave({ kind: labelsLabelPageUi.kind, format: labelsLabelPageUi.format, layout: labelsLayout.key,
    ids: [...labelsLabelPageUi.sel] }));
}

/** Connect the buttons and selection of the labels page. @param {WbLabelItem[]} items @returns {void} */
function labelsWire(items) {
  const updateCount = () => labelsApply(items);
  labelsWireSearch(items);
  updateCount();
  $$('[data-labelkind]').forEach((button) => button.addEventListener('click',
    () => { labelsLabelPageUi.kind = button.dataset.labelkind; labelsLabelPageUi.sel.clear(); pagesTypedSet('labelsQ', ''); pagesTypedSet('labelsLoc', ''); renderLabels(); }));
  /** @type {HTMLInputElement[]} */ ($$('[data-labelid]')).forEach((checkbox) => checkbox.addEventListener('change', () => {
    const id = String(checkbox.dataset.labelid);
    if (checkbox.checked) labelsLabelPageUi.sel.add(id); else labelsLabelPageUi.sel.delete(id);
    updateCount();
  }));
  $('#label-fmt').addEventListener('change', (e) => {
    labelsLabelPageUi.format = /** @type {HTMLInputElement} */ (e.target).value;
    store.set('labelFormat',
    labelsLabelPageUi.format); });
  $('#label-print').addEventListener('click', labelsOpenLabelSheet);
  $('#label-manage').addEventListener('click', () => labelsManageLabels());
  const nfcBox = /** @type {HTMLDetailsElement|null} */ ($('#label-nfc'));
  if (nfcBox) { nfcWireSettings(); nfcBox.addEventListener('toggle', () => { labelsNfcOpen = nfcBox.open; }); }
  $('#label-caps').addEventListener('click', async () => {
    try { state.spools = await api('GET', 'spools'); } catch { /* lids can also be printed without the spool list */ }
    qrPrintCaps();
  });
}

/** Labels page; the kind=spool|compartment|part chooses the tab. @param {URLSearchParams} [qs] @returns {Promise<void>} */
async function renderLabels(qs) {
  routerSetTitle(labelsPagesTitle());
  if (qs && qs.get('kind')) labelsLabelPageUi.kind = legacyValue('labelKind', qs.get('kind'));
  Object.assign(labelsLabelPageUi, { q: pagesTyped('labelsQ'), loc: pagesTyped('labelsLoc') });
  const data = await calibLoadPage(async () => ({ formats: await api('GET', 'labels/formats'), items: await labelsLoadLabelItems(labelsLabelPageUi.kind),
    layouts: await api('GET', 'labels/layouts') }));
  if (!data) return;
  // restrict the selection to what exists (still)
  const valid = new Set(data.items.map((item) => String(item.id)));
  labelsLabelPageUi.sel = new Set([...labelsLabelPageUi.sel].filter((x) => valid.has(String(x))));
  if (!Object.hasOwn(data.layouts, labelsLayout.key)) labelsLayout.key = 'standard';
  pagesKeepTyping(() => { view.innerHTML = labelsHtml(data.formats, data.items, data.layouts); });
  labelsWire(data.items);
  labelsWireLayout();
}
ROUTES['labels'] = renderLabels;
/** Name of the page and of the tile: with the "NFC stickers" feature NFC is included. @returns {string} */
function labelsPagesTitle() { return feat('nfc') ? 'Etiketten, QR-Deckel & NFC' : 'Etiketten & QR-Deckel'; }

/* ---------- Delete printed QR lids and compartment signs ---------- */
// Kinds of compartment signs and their label
const LABELS_COMPARTMENT_MOUNTS = [['strut', 'Regal'], ['handle', 'Panda'], ['rod', 'Stange'], ['flat', 'Kallax'], ['clip', 'Klemm-Clip'], ['own', 'Eigener Clip']];

/**
 * Selection row of a printed QR lid.
 * @param {WbPrintedCap} cap
 * @param {Set<string>} selected
 * @returns {string} HTML
 */
function labelsCapRowHtml(cap, selected) {
  return `<label class="item" data-css="cursor:pointer"><input type="checkbox" data-mlsel="${cap.no}"${selected.has(String(cap.no)) ? ' checked' : ''}>
        <span class="grow"><b>Deckel ${cap.no}</b>${cap.heat ? ' <small class="muted">hitzefest</small>' : ''}<div class="line2">${cap.spool ? `auf ${esc(
          cap.spool)}` : 'frei'}</div></span></label>`;
}

/**
 * Selection row of a printed compartment sign.
 * @param {WbPrintedCompartment} label
 * @param {Set<string>} selected
 * @returns {string} HTML
 */
function labelsCompartmentRowHtml(label, selected) {
  return `<label class="item" data-css="cursor:pointer"><input type="checkbox" data-mlsel="${esc(label.code)}"${selected.has(label.code) ? ' checked' : ''}>
        <span class="grow"><b>${esc(label.code)}</b> <small class="muted">${esc(label.mount)}</small><div class="line2">${label.location ? `${iconHtml('pin')} ${esc(
          label.location)}` : 'keinem Lagerort zugeordnet'} · gedruckt ${fmtDate(label.printed_at)}</div></span></label>`;
}

/**
 * List of the chosen tab.
 * @param {'lid'|'compartment'} tab
 * @param {WbPrintedCap[]} caps
 * @param {WbPrintedCompartment[]} compartmentLabels
 * @param {Set<string>} selected
 * @returns {string} HTML
 */
function labelsPrintedListHtml(tab, caps, compartmentLabels, selected) {
  if (tab === 'lid') return caps.length ? caps.map((c) => labelsCapRowHtml(c, selected)).join('') : '<div class="empty">Noch keine Deckel gedruckt.</div>';
  return compartmentLabels.length ? compartmentLabels.map((f) => labelsCompartmentRowHtml(f, selected)).join('') : '<div class="empty">Noch keine Fachschilder gedruckt.</div>';
}

/**
 * Content of the window: tabs, note and list.
 * @param {'lid'|'compartment'} tab
 * @param {WbPrintedCap[]} caps
 * @param {WbPrintedCompartment[]} compartmentLabels
 * @param {Set<string>} selected
 * @returns {string} HTML
 */
function labelsManageLabelsBodyHtml(tab, caps, compartmentLabels, selected) {
  return `<span class="seg block-seg" data-css="margin-bottom:8px"><button type="button" data-mlt="lid" class="${tab === 'lid'
    ? 'on' : ''}">QR-Deckel (${caps.length})</button><button type="button" data-mlt="compartment" class="${tab === 'compartment' ? 'on' : ''}">Fachschilder (${
      compartmentLabels.length})</button></span>
      <p class="small muted" data-css="margin:0 0 6px">Bei Fehldruck oder falschen Nummern: auswählen und löschen. Vorher siehst du, welche Zuordnungen dabei verloren gehen.</p>
      <div class="card" id="ml-list" data-css="max-height:52vh;overflow:auto">${labelsPrintedListHtml(tab, caps, compartmentLabels, selected)}</div>`;
}

/**
 * Failed print, wrong numbers: select printed lids/signs and delete them (after confirmation).
 * @param {'lid'|'compartment'} [tab='lid']
 * @returns {Promise<void>}
 */
async function labelsManageLabels(tab = 'lid') {
  let capsInfo, printed;
  try { [capsInfo, printed] = await Promise.all([api('GET', 'caps/info'), api('GET', 'labels/printed')]); } catch (e) {
    fail(e); return;
  }
  const caps = capsInfo.caps;
  const compartmentLabels = LABELS_COMPARTMENT_MOUNTS.flatMap(([key, mount]) => (printed[key] || []).map((x) => ({ ...x, mount })));
  const selected = new Set();
  let currentTab = tab;
  formOpenModal({ title: 'Gedruckte Deckel & Schilder', submitLabel: 'Ausgewählte löschen …', cancelLabel: 'Schließen',
    body: labelsManageLabelsBodyHtml(tab, caps, compartmentLabels, selected),
    /**
     * Delete the selected lids and signs after confirmation.
     * @returns {Promise<false|void>} false = window stays open
     */
    async onSubmit() {
      if (!selected.size) { toast('Wähle etwas aus'); return false; }
      const ids = [...selected];
      setTimeout(() => labelsConfirmDelete(currentTab, ids), CALIB_MODAL_SWITCH_MS);
    } });
  labelsWireManageLabels(selected, (button) => {
    currentTab = /** @type {'lid'|'compartment'} */ (button.dataset.mlt);
    $('#ml-list').innerHTML = labelsPrintedListHtml(currentTab, caps, compartmentLabels, selected);
  });
}
/**
 * Wire up the selection checkboxes and tabs in the window "Printed lids & signs".
 * @param {Set<string>} selected  selected entries (cleared when the tab changes)
 * @param {function(HTMLElement): void} showTab  redraws the list of the clicked tab
 * @returns {void}
 */
function labelsWireManageLabels(selected, showTab) {
  /** Wire up the ticks of the list (remember selected entries). */
  const wireCheckboxes = () => /** @type {HTMLInputElement[]} */ ($$('#modal [data-mlsel]')).forEach((checkbox) => checkbox.addEventListener('change', () => {
    if (checkbox.checked) selected.add(checkbox.dataset.mlsel); else selected.delete(checkbox.dataset.mlsel);
  }));
  wireCheckboxes();
  $$('#modal [data-mlt]').forEach((button) => button.addEventListener('click', () => {
    selected.clear();
    $$('#modal [data-mlt]').forEach((x) => x.classList.toggle('on', x === button));
    showTab(button);
    wireCheckboxes();
  }));
}

/**
 * List item: what is lost when this lid is deleted.
 * @param {{ no: number, spool?: string, history?: number }} x
 * @returns {string} HTML
 */
function labelsCapLossHtml(x) {
  const where = x.spool ? `wird von <b>${esc(x.spool)}</b> abgenommen, die Rolle hat danach keinen Deckel mehr` : 'steckt auf keiner Rolle';
  return `<li><b>Deckel ${x.no}</b>: ${where}${x.history ? ` · ${x.history} leere Rolle(n) verlieren den Vermerk` : ''}</li>`;
}

/**
 * List item: what is lost when this compartment sign is deleted.
 * @param {{ code: string, location?: string }} x
 * @returns {string} HTML
 */
function labelsCompartmentLossHtml(x) {
  const where = x.location ? `Zuordnung zu <b>${esc(x.location)}</b> geht verloren, Scannen öffnet danach keinen Lagerort mehr` : 'keinem Lagerort zugeordnet';
  return `<li><b>${esc(x.code)}</b>: ${where}</li>`;
}

/**
 * Confirmation before deleting: which assignments are lost.
 * @param {'lid'|'compartment'} tab
 * @param {string[]} ids lid numbers or compartment codes
 * @returns {Promise<void>}
 */
async function labelsConfirmDelete(tab, ids) {
  const isCaps = tab === 'lid';
  let info;
  try { info = await api('GET', isCaps ? `caps/delete-info?nos=${ids.join(',')}` : `labels/delete-info?codes=${encodeURIComponent(ids.join(','))}`); } catch (e) { fail(e);
    return; }
  const lost = info.filter((x) => (isCaps ? x.spool : x.location));
  const lines = info.map(isCaps ? labelsCapLossHtml : labelsCompartmentLossHtml).join('');
  const noun = isCaps ? 'Deckel' : ids.length === 1 ? 'Fachschild' : 'Fachschilder';
  const lostHint = lost.length ? `<div class="info-box small" data-css="display:block;margin-bottom:8px">⚠ ${lost.length} ${isCaps
    ? 'Zuordnung(en) zu Rollen' : 'Zuordnung(en) zu Lagerorten'} gehen verloren.</div>` : '';
  const afterText = isCaps
    ? 'Wirf den gedruckten Deckel danach weg oder ordne ihn neu zu. Sind es die höchsten Nummern, vergibt die nächste Druckplatte sie wieder; Nummern mitten drin bleiben ' +
      'gesperrt, damit kein alter Deckel doppelt existiert.' : 'Die Schilder lassen sich jederzeit neu drucken und zuordnen.';
  formOpenModal({ title: `${ids.length} ${noun} löschen?`, submitLabel: 'Endgültig löschen', cancelLabel: 'Abbrechen',
    body: `${lostHint}
      <ul class="small" data-css="padding-left:18px;margin:0 0 8px;max-height:40vh;overflow:auto">${lines}</ul>
      <p class="small muted" data-css="margin:0">${afterText}</p>`,
    /** Delete the chosen labels or lids and reopen the management afterwards. */
    async onSubmit() {
      const result = await api('POST', isCaps ? 'caps/delete' : 'labels/delete', isCaps ? { nos: ids.map(Number) } : { codes: ids });
      toast(`${result.deleted.length} gelöscht`);
      if (/^#?(lager)?(\?|$)/.test(location.hash || '#stock')) stockRefresh(); // refresh the stock page only if it is currently open
      setTimeout(() => labelsManageLabels(tab), CALIB_MODAL_SWITCH_MS);
    } });
}
