'use strict';
/* Layerholm – small parts (page): screws, magnets, inserts … with stock, minimum stock and
   reordering; plus the bill of materials per model in the library's model dialog. */
// Prefix: parts (small parts) – global names in this file are called parts… or PARTS_… (checked by tools/global-names.mjs)

/* ================= Small parts ================= */
const partsUi = { q: '', cat: '' };
// filter chip „⚠ Knapp“ (not a real category)
const PARTS_LOW_FILTER = '__low';
// From this many pieces with set/assortment/kit in the name we suggest splitting it
const PARTS_SET_MIN_STOCK = 200;
const PARTS_SET_NAME = /set|sortiment|kit|\(\d{3,}\s*st/i;

/**
 * Filter chips: all, one per category and the low-stock chip.
 * @param {string[]} categories
 * @param {number} lowCount number of low parts
 * @returns {string} HTML
 */
function partsChipsHtml(categories, lowCount) {
  if (!categories.length) return '';
  const chip = (value, label) => `<button type="button" class="chip${partsUi.cat === value ? ' on' : ''}" data-ptcat="${esc(value)}">${esc(label)}</button>`;
  const lowChip = lowCount ? `<button type="button" class="chip${partsUi.cat === PARTS_LOW_FILTER ? ' on' : ''}" data-ptcat="${PARTS_LOW_FILTER}">${iconHtml('alert')} Knapp ${
    lowCount}</button>` :
    '';
  return `<div class="chips wrap" data-css="margin-bottom:8px"><button type="button" class="chip${partsUi.cat ? '' : ' on'}" data-ptcat="">Alle</button>${categories.map((c) =>
    chip(c, c)).join('')}${lowChip}</div>`;
}

/**
 * Hints about duplicate entries and assortments to split.
 * @param {WbPart[]} items
 * @returns {string} HTML
 */
function partsHintsHtml(items) {
  const seen = new Set();
  const duplicates = [];
  for (const part of items) {
    const key = calibNormName(part.name);
    if (seen.has(key)) duplicates.push(part.name);
    seen.add(key);
  }
  const sets = items.filter((p) => p.stock >= PARTS_SET_MIN_STOCK && PARTS_SET_NAME.test(p.name));
  const duplicateHint = duplicates.length ? `<div class="notice info stack" data-css="cursor:default">⇄ Doppelt: ${duplicates.map(esc).join(
    ', ')}<span>Eintrag antippen › „Zusammenführen …“, dann stimmt der Bestand.</span></div>` : '';
  const setHint = sets.length ? `<div class="notice info stack" data-css="cursor:default">${iconHtml('scissors')} Sortiment: ${sets.map((p) => esc(p.name)).join(
    ', ')}<span>Antippen › „Set aufteilen …“: je Größe ein eigenes Teil, damit die Stückliste genau rechnet.</span></div>` : '';
  return duplicateHint + setHint;
}

/**
 * Purchased row; open ones with a button to move into stock.
 * @param {WbExpense} expense
 * @returns {string} HTML
 */
function partsBoughtRowHtml(expense) {
  const shop = expense.shop ? ` · ${esc(expense.shop)}` : '';
  const target = expense.part_name ? ` · <span class="good-txt">→ ${esc(expense.part_name)}</span>` : '';
  const button = expense.part_name ? '' : `<button type="button" class="btn sm" data-ptexp="${expense.id}">Ins Lager …</button>`;
  return `<div class="item"><span class="grow" data-css="min-width:0"><b>${esc(expense.description || 'ohne Beschreibung')}</b>
        <div class="line2">${fmtDate(expense.date)}${shop}${expense.price === undefined ? '' : ` · ${fmtEur(expense.price)}`}${target}</div></span>
        ${button}</div>`;
}

/**
 * Purchased small parts from the costs that can still go into stock.
 * @param {WbExpense[]} bought
 * @returns {string} HTML
 */
function partsBoughtHtml(bought) {
  if (!bought.length) return '';
  return `<div class="section-title"><span>${iconHtml('invoices')} Gekauft (Ausgaben › Kleinteile)</span><span>${bought.filter((e) => !e.part_name).length} offen</span></div>
      <div class="card">${bought.map(partsBoughtRowHtml).join('')}</div>`;
}

/**
 * Basic skeleton of the small parts page; partsDrawList fills the list.
 * @param {WbPartsData} data
 * @param {number} lowCount number of low parts
 * @returns {string} HTML
 */
function partsPageHtml(data, lowCount) {
  return `<div class="btn-row" data-css="margin-bottom:8px"><button type="button" class="btn primary" id="pt-add">＋ Kleinteil</button>
      ${routeOff('labels') ? '' : '<a class="btn" href="#labels?kind=part">' + iconHtml('labels') + ' Etiketten</a>'}</div>
    <input type="search" class="search" id="pt-q" aria-label="Kleinteile suchen" placeholder="Suchen" value="${esc(partsUi.q)}" data-css="margin-bottom:8px">
    ${partsChipsHtml(data.categories, lowCount)}
    ${partsHintsHtml(data.items)}
    <div class="card" id="pt-list"></div>
    ${partsBoughtHtml(data.bought || [])}`
    + foldHowtoHtml(`Für Einschmelzmuttern, Magnete, Schrauben, Kugellager … Unter der Mindestmenge kommt eine Meldung;
      mit ${iconHtml('purchase')} setzt du das Teil auf den Einkaufszettel. Welche Teile ein Modell braucht, legst du in der Modell-Bibliothek fest (Stückliste). Dort buchst du
      den Verbrauch mit einem Tipp ab.`);
}

/**
 * Does the part match the category chip and search text?
 * @param {WbPart} part
 * @param {string} query search text in lower case
 * @returns {boolean}
 */
function partsMatches(part, query) {
  const category = partsUi.cat;
  const inCategory = !category || (category === PARTS_LOW_FILTER ? part.low : part.category === category);
  if (!inCategory) return false;
  return !query || `${part.name} ${part.category || ''} ${part.location || ''} ${part.note || ''}`.toLowerCase().includes(query);
}

/**
 * Row with stock ±, minimum quantity and, if needed, a shopping list button.
 * @param {WbPart} part
 * @returns {string} HTML
 */
function partsRowHtml(part) {
  const lowPill = part.low ? ' <span class="pill" data-css="background:#e03131;color:#fff">knapp</span>' : '';
  const category = part.category ? `${esc(part.category)} · ` : '';
  const location = part.location ? `${iconHtml('pin')} ${esc(part.location)} · ` : '';
  const minimum = part.min != null ? `min. ${fmtNum(part.min, 2)}` : 'ohne Mindestmenge';
  const shopButton = part.low ? `<button type="button" class="btn sm" data-ptshop="${part.id}" title="Auf den Einkaufszettel"
    aria-label="${esc(part.name)}: auf den Einkaufszettel">${iconHtml('purchase')}</button>`
    : `<span class="btn sm" aria-hidden="true" data-css="visibility:hidden">${iconHtml('purchase')}</span>`; // keeps − stock + in one column
  return `<div class="item"><span class="grow tap-row" data-ptedit="${part.id}" ${PRESSABLE}><span class="grow"><b>${esc(part.name)}</b>${lowPill}
        <div class="line2">${category}${location}${minimum}</div></span><span class="chev-r" aria-hidden="true">›</span></span>
        <button type="button" class="btn sm" data-ptmv="${part.id}" data-d="-1"${part.stock > 0 ? '' : ' disabled'} aria-label="${
          esc(part.name)}: eins weniger">−</button><b data-css="min-width:3.5em;text-align:center">${calibFmtCount(
          part.stock)} <small class="muted">${esc(part.unit)}</small></b><button type="button" class="btn sm" data-ptmv="${part.id}" data-d="1" aria-label="${
            esc(part.name)}: eins mehr">＋</button>
        ${shopButton}</div>`;
}

/**
 * Book stock ±1; with the Shift or Alt key the quantity is asked for.
 * @param {HTMLButtonElement} button carries data-ptmv and data-d
 * @param {MouseEvent} event
 * @param {WbPartsData} data
 * @returns {Promise<void>}
 */
async function partsMoveStock(button, event, data) {
  let delta = Number(button.dataset.d);
  if (event.shiftKey || event.altKey) {
    const amount = prompt('Wie viele?', '10');
    if (!amount) return;
    const count = typedNumber(amount);
    if (!(Number(count) > 0)) { toast('Gib eine Zahl über 0 ein'); return; }
    delta *= Number(count);
  }
  try {
    const part = await api('POST', `parts/${button.dataset.ptmv}/move`, { delta, reason: delta > 0 ? 'added' : 'removed' });
    Object.assign(data.items.find((x) => x.id === part.id), part);
    partsDrawList(data);
  } catch (e) { fail(e); }
}

/** Put a part on the shopping list. @param {number|string} partId @returns {Promise<void>} */
async function partsPutOnShoppingList(partId) {
  try {
    const result = await api('POST', `parts/${partId}/shop`);
    toast(`${result.qty} auf dem Einkaufszettel`);
    purchaseUpdateShopBadge();
  } catch (e) { fail(e); }
}

/** Redraw the list of small parts according to the filter (without reloading the whole page). @param {WbPartsData} data @returns {void} */
function partsDrawList(data) {
  const query = partsUi.q.toLowerCase();
  const visible = data.items.filter((part) => partsMatches(part, query));
  const emptyText = data.items.length ? 'Nichts gefunden.' : 'Noch keine Kleinteile. Tippe oben auf „＋ Kleinteil“.';
  $('#pt-list').innerHTML = visible.length ? visible.map(partsRowHtml).join('') : `<div class="empty">${emptyText}</div>`;
  $$('[data-ptedit]').forEach((el) => el.addEventListener('click', () => partsDialog(calibFindById(data.items, el.dataset.ptedit), data.categories)));
  /** @type {HTMLButtonElement[]} */ ($$('[data-ptmv]')).forEach((button) => button.addEventListener('click', (event) => partsMoveStock(button, event, data)));
  $$('[data-ptshop]').forEach((button) => button.addEventListener('click', lockedClick(() => partsPutOnShoppingList(button.dataset.ptshop))));
}

/** Book the expense into stock; booked on another device meanwhile (409): say so, close and show where it is. @returns {Promise<void>} */
async function partsBookExpense(expense, d) {
  try {
    await api('POST', 'parts/from-expense', { expense_id: expense.id, part_id: d.part_id || null, name: d.name, qty: typedNumber(d.qty) });
    toast('Übernommen');
  } catch (e) {
    if (e.status !== 409) throw e;
    fail(e);
  }
  renderSmallParts();
}
/**
 * Cost item into the small-part stock: create a new part or add to an existing one.
 * @param {WbExpense} expense
 * @param {WbPartsData} data
 * @returns {void}
 */
function partsFromExpenseDialog(expense, data) {
  formOpenModal({ title: 'Ins Kleinteile-Lager', submitLabel: 'Übernehmen',
    body: `<p class="small muted" data-css="margin-top:0">${esc(expense.description || '')} · ${fmtDate(expense.date)} · ${fmtEur(expense.price)}</p><div class="form-grid">
        <label class="field full">Kleinteil<select name="part_id"><option value="">＋ neues Kleinteil anlegen</option>${data.items.map((p) => `<option value="${p.id}">${esc(
          p.name)}</option>`).join('')}</select></label>
        <label class="field full" id="ptx-name">Name<input name="name" value="${esc(expense.description || '')}"></label>
        <label class="field">Menge (zubuchen)<input name="qty" inputmode="decimal" placeholder="z. B. 100"></label></div>`,
    /**
     * Take an expense over as a small part: create a new part or add to an existing one.
     * @param {Object<string, any>} d form values (part_id, name, qty)
     * @returns {Promise<void>}
     */
    onSubmit: (d) => partsBookExpense(expense, d) });
  // name only needed for a new part
  const partSelect = selectionField('#modal [name="part_id"]');
  partSelect.addEventListener('change', () => { $('#ptx-name').hidden = !!partSelect.value; });
}

/** Bind search, chips, „＋ Kleinteil“ and „Ins Lager …“. @param {WbPartsData} data @returns {void} */
function partsWirePage(data) {
  $('#pt-q').addEventListener('input', (e) => {
    partsUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    partsDrawList(data);
  });
  $$('[data-ptcat]').forEach((button) => button.addEventListener('click', () => {
    partsUi.cat = partsUi.cat === button.dataset.ptcat ? '' : button.dataset.ptcat;
    renderSmallParts();
  }));
  $('#pt-add').addEventListener('click', () => partsDialog(null, data.categories));
  $$('[data-ptexp]').forEach((button) => button.addEventListener('click', () => partsFromExpenseDialog(calibFindById(data.bought, button.dataset.ptexp), data)));
}

/** Small parts page; ?id=… opens the part right away. @param {URLSearchParams} [qs] @returns {Promise<void>} */
async function renderSmallParts(qs) {
  routerSetTitle('Kleinteile');
  /** @type {WbPartsData|null} */
  const data = await calibLoadPage(() => api('GET', 'parts'));
  if (!data) return;
  const lowCount = data.items.filter((p) => p.low).length;
  routerSetTopinfo(lowCount ? `${lowCount} knapp` : `${data.items.length} ${plural(data.items.length, 'Teil', 'Teile')}`);
  view.innerHTML = partsPageHtml(data, lowCount);
  partsDrawList(data);
  partsWirePage(data);
  if (!qs || !qs.get('id')) return;
  const part = calibFindById(data.items, qs.get('id'));
  if (part) partsDialog(part, data.categories);
}

/**
 * Form of a small part; existing ones additionally with split/merge.
 * @param {WbPart|null} p
 * @param {string[]} cats
 * @returns {string} HTML
 */
function partsFormHtml(p, cats) {
  return `<div class="form-grid">
      <label class="field full">Name<input name="name" value="${esc(p ? p.name : '')}" required placeholder="z. B. Einschmelzmutter M3 × 5,7"></label>
      <label class="field">Kategorie<input name="category" value="${esc(p ? p.category
        || '' : '')}" list="pt-cats" placeholder="z. B. Muttern"><datalist id="pt-cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
      <label class="field">Einheit<input name="unit" value="${esc(p ? p.unit : 'Stk')}"></label>
      <label class="field">Bestand<input name="stock" inputmode="decimal" value="${String(p ? p.stock : 0).replace('.', ',')}"></label>
      <label class="field">Mindestmenge<input name="min" inputmode="decimal" value="${String(p?.min ?? '').replace('.', ',')}" placeholder="leer = keine"></label>
      <label class="field">Lagerort<input name="location" value="${esc(p ? p.location || '' : '')}"
        list="dl-accessory_location" placeholder="z. B. Kasten 2" autocomplete="off"></label>
      <label class="field">Preis je Einheit (€)<input name="price" inputmode="decimal" value="${numberText(p && vatTyped(p).price)}"></label>
      ${feat('purchase_vat') ? vatFieldHtml(p || {}) : ''}
      <label class="field full">Link zum Nachkaufen<input name="url" value="${esc(p ? p.url || '' : '')}" placeholder="https://…"></label>
      <label class="field full">Notiz<input name="note" value="${esc(p ? p.note || '' : '')}"></label>
      ${p ? '<div class="btn-row field full"><button type="button" class="btn sm" id="pt-split" data-leave="ask" title="Sortiment in einzelne Teile zerlegen">' +
        iconHtml('scissors') + ' Set aufteilen ' +
        '…</button><button type="button" class="btn sm" id="pt-merge" ' +
        'title="Diesen Eintrag in ein anderes Kleinteil übernehmen" data-leave="ask">⇄ Zusammenführen …</button></div>' : ''}</div>`;
}

/** Store a small part: a new one as a whole, a saved one with what was changed. @returns {Promise<boolean>} false = stay in the window */
async function partsSend(p, d, form) {
  if (!p) { await api('POST', 'parts', d); return true; }
  /** The part as the server holds it now. @returns {Promise<any>} */
  const load = () => formChangesRow(api('GET', 'parts').then((r) => r.items), p.id).then(vatTyped);
  const edit = await formChangesCheck(form, { build: (x) => x, seen: vatTyped(p), load });
  if (edit && Object.keys(edit.body).length) await api('PUT', `parts/${p.id}`, formChangesMerged(d, { ...edit, body: vatTogether(edit.body, d) }));
  return !!edit;
}
/**
 * Create (p = null) or edit a small part.
 * @param {WbPart|null} p
 * @param {string[]} cats existing categories as suggestions
 * @returns {void}
 */
function partsDialog(p, cats) {
  /** Delete a small part after confirmation. */
  const deletePart = async () => {
    if (!confirm(`„${p.name}“ löschen? Der Eintrag liegt 30 Tage im Papierkorb.`)) return false;
    undoToast('Gelöscht', await api('DELETE', `parts/${p.id}`), renderSmallParts);
    renderSmallParts();
    return true;
  };
  formOpenModal({ title: p ? p.name : 'Neues Kleinteil', submitLabel: 'Speichern',
    body: partsFormHtml(p, cats),
    onDelete: p ? deletePart : null,
    /**
     * Create or change a small part.
     * @param {Object<string, any>} d form values
     * @returns {Promise<false|void>}
     */
    async onSubmit(d, form) {
      if (!(await partsSend(p, d, form))) return false;
      toast('Gespeichert');
      renderSmallParts();
    } });
  vatShowAll();
  $('#pt-split')?.addEventListener('click', () => partsSwitchDialog(partsSplitDialog, p));
  $('#pt-merge')?.addEventListener('click', () => partsSwitchDialog(partsMergeDialog, p));
}
/**
 * Close the open dialog and shortly afterwards open the other one for the same small part.
 * @param {function(WbPart): Promise<void>} dialog
 * @param {WbPart} p
 * @returns {void}
 */
function partsSwitchDialog(dialog, p) {
  /** @type {HTMLDialogElement} */ ($('#modal')).close();
  setTimeout(() => dialog(p), CALIB_MODAL_SWITCH_MS);
}

/** Base name for the parts of a set: without the quantity in parentheses and without set/assortment/kit. @param {string} name @returns {string} */
const partsSetBaseName = (name) => name.replace(/\s*\(\d+\s*St(ü|ue)ck\)\s*/gi, ' ').replace(/[-\s]*(set|sortiment|kit)\b/gi, '').trim();

/**
 * Sum row: how much of the set is distributed and what happens to the rest.
 * @param {number} sum
 * @param {WbPart} set
 * @returns {string} HTML
 */
function partsSplitSumHtml(sum, set) {
  const unit = esc(set.unit || 'Stk');
  let outcome = ' · zu viel';
  if (sum < set.stock) outcome = ` · Rest ${fmtNum(set.stock - sum, 2)} bleibt im Set`;
  else if (sum === set.stock) outcome = ' · das Set wird danach entfernt (Kauf und Verweise wandern zum ersten Teil)';
  return `Zusammen <b class="${sum > set.stock ? 'bad-txt' : ''}">${fmtNum(sum, 2)}</b> von ${fmtNum(set.stock, 2)} ${unit}${outcome}`;
}

/**
 * Input row (name, count) when splitting.
 * @param {{ name: string, qty: string }} row
 * @param {number} index
 * @returns {string} HTML
 */
const partsSplitRowHtml = (row, index) => `<div class="row" data-css="gap:6px;margin-bottom:6px;align-items:center;flex-wrap:wrap">
      <input data-spn="${index}" aria-label="Name des Teils" value="${esc(row.name)}" placeholder="z. B. M3 × 8 Zylinderkopf" data-css="flex:1 1 14em;min-width:0">
      <input data-spq="${index}" aria-label="Anzahl" inputmode="numeric" value="${esc(numberText(row.qty))}" placeholder="Anzahl" data-css="width:5.5em">
      <button type="button" class="icon-btn" data-spd="${index}" aria-label="Zeile entfernen">${ICON.trash}</button></div>`;

/**
 * Content of the split dialog.
 * @param {WbPart} set
 * @returns {string} HTML
 */
function partsSplitBodyHtml(set) {
  const price = set.price != null ? String(set.price).replace('.', ',') : '';
  return `<p class="small muted" data-css="margin-top:0">Inhalt des Sets: je Sorte eine Zeile mit Anzahl (steht meist auf Deckel oder Packung). Jede Zeile
    wird ein eigenes Kleinteil mit Bestand. Die Stückliste rechnet dann genau und du siehst, was noch da ist.</p>
      <div id="sp-rows"></div>
      <div class="btn-row"><button type="button" class="btn sm" id="sp-add">＋ Zeile</button></div>
      <div class="small" id="sp-sum" data-css="margin:8px 0"></div>
      <div class="form-grid"><label class="field">Preis je Stück (€)<input name="price" inputmode="decimal" value="${price}"></label>
        <label class="field">Kategorie<input name="category" value="${esc(set.category || '')}" placeholder="z. B. Schrauben"></label></div>
      <p class="small muted">Der Stückpreis gilt für alle neuen Teile (Set-Preis ÷ Stückzahl); später je Teil änderbar.</p>`;
}

/**
 * Create rows with name and quantity as new parts; false keeps the dialog open.
 * @param {WbPart} set
 * @param {Array<{ name: string, qty: string }>} rows
 * @param {{ price: string, category: string }} formData
 * @returns {Promise<false|void>}
 */
async function partsSubmitSplit(set, rows, formData) {
  const items = rows
    .map((row) => ({ name: String(row.name).trim(), qty: typedNumber(row.qty), category: formData.category, price: typedNumber(formData.price) }))
    .filter((item) => item.name && item.qty !== null && item.qty !== 0);
  if (!items.length) { toast('Mindestens eine Zeile mit Name und Anzahl'); return false; }
  const result = await api('POST', `parts/${set.id}/split`, { items });
  toast(`${result.ids.length} ${plural(result.ids.length, 'Kleinteil', 'Kleinteile')} angelegt${result.removed ? ', Set entfernt'
      : `, ${fmtNum(result.rest, 2)} ${plural(result.rest, 'bleibt im Set', 'bleiben im Set')}`}`);
  renderSmallParts();
}

/** Split an assortment: enter contents (name + quantity), unit price from the set (editable). @param {WbPart} set @returns {Promise<void>} */
async function partsSplitDialog(set) {
  const baseName = partsSetBaseName(set.name);
  const newRow = () => ({ name: `${baseName} `, qty: '' });
  const rows = [newRow(), newRow()];
  /** Show the sum of the split quantities. */
  const updateSum = () => {
    const sum = rows.reduce((total, row) => total + (parseNum(row.qty) || 0), 0);
    $('#sp-sum').innerHTML = partsSplitSumHtml(sum, set);
  };
  /** Draw and wire the rows of the split. */
  const drawRows = () => {
    $('#sp-rows').innerHTML = rows.map(partsSplitRowHtml).join('');
    updateSum();
    /** @type {HTMLInputElement[]} */ ($$('#modal [data-spn]')).forEach((x) => x.addEventListener('input', () => { rows[Number(x.dataset.spn)].name = x.value; }));
    /** @type {HTMLInputElement[]} */ ($$('#modal [data-spq]')).forEach((x) => x.addEventListener('input', () => { rows[Number(x.dataset.spq)].qty = x.value; updateSum(); }));
    $$('#modal [data-spd]').forEach((x) => x.addEventListener('click', () => { rows.splice(Number(x.dataset.spd), 1); drawRows(); }));
  };
  formOpenModal({ title: `${set.name} aufteilen`, submitLabel: 'Aufteilen', body: partsSplitBodyHtml(set), onSubmit: (d) => partsSubmitSplit(set, rows, d) });
  drawRows();
  $('#sp-add').addEventListener('click', () => {
    rows.push(newRow());
    drawRows();
    $$('#modal [data-spn]').pop()?.focus();
  });
}

/**
 * Without an entry of the same name nothing is preselected: a merge cannot be undone.
 * @param {WbPart[]} others same names first
 * @param {(x: WbPart) => boolean} isSameName
 * @returns {string} options of the merge dialog
 */
function partsMergeOptionsHtml(others, isSameName) {
  return (isSameName(others[0]) ? '' : '<option value="">Kleinteil wählen</option>') +
    others.map((x) => `<option value="${x.id}">${fmtNum(x.stock, 2)} ${esc(x.unit)} · ${esc(x.name)}${isSameName(x) ? ' (gleicher Name)' : ''}</option>`).join('');
}

/** Merge duplicates: take this part over into another one (same names first). @param {WbPart} p @returns {Promise<void>} */
async function partsMergeDialog(p) {
  let others;
  try { others = (await api('GET', 'parts')).items.filter((x) => x.id !== p.id); } catch (e) {
    fail(e);
    return;
  }
  const isSameName = (x) => calibNormName(x.name) === calibNormName(p.name);
  others.sort((a, b) => Number(isSameName(b)) - Number(isSameName(a)) || a.name.localeCompare(b.name, 'de'));
  if (!others.length) { toast('Kein anderes Kleinteil vorhanden'); return; }
  const options = partsMergeOptionsHtml(others, isSameName);
  formOpenModal({ title: `⇄ „${p.name}“ zusammenführen`, submitLabel: 'Zusammenführen',
    body: `<p class="small muted" data-css="margin-top:0">Für doppelte Einträge (z. B. zweimal dasselbe gekauft). Der Bestand addiert sich (${fmtNum(p.stock, 2)} ${esc(
      p.unit)} kommen dazu), den Stückpreis mittelt die App nach Menge. Käufe, Stücklisten und Warteschlange zeigen danach auf das gewählte Teil. „${esc(p.name)}“ verschwindet.
      Das kannst du nicht rückgängig machen.</p>
      <label class="field full">In dieses Kleinteil übernehmen<select name="into">${options}</select></label>`,
    /** Merge into the chosen part. @param {Object<string, any>} d form values (into) @returns {Promise<false|void>} false keeps the window open */
    async onSubmit(d) {
      if (!partsMergeConfirmed(p, others.find((x) => x.id === Number(d.into)))) return false;
      const merged = await formChangesOvertaken(() => api('POST', `parts/${p.id}/merge`, { into: Number(d.into) }), renderSmallParts);
      if (merged) { toast(`Zusammengeführt: ${merged.name} · ${fmtNum(merged.stock, 2)} ${merged.unit}`); renderSmallParts(); } // null: the list is drawn again
    } });
}

/** May p go into the chosen part? Different units are added as bare numbers, so ask. @param {WbPart} p @param {WbPart|undefined} into @returns {boolean} */
function partsMergeConfirmed(p, into) {
  if (!into) { toast('Wähle zuerst ein Kleinteil'); return false; }
  return into.unit === p.unit || confirm(`„${p.name}“ zählt in ${p.unit}, „${into.name}“ in ${into.unit}. Die App rechnet nicht um, sie addiert ${fmtNum(p.stock, 2)} ` +
    `auf ${fmtNum(into.stock, 2)}. Rückgängig machen kannst du das nicht. Trotzdem zusammenführen?`);
}
ROUTES['small-parts'] = renderSmallParts;

/* ---------- Bill of materials in the library's model dialog ---------- */
/**
 * Row of the bill of materials, green/red depending on stock.
 * @param {WbBomItem} x
 * @returns {string} HTML
 */
function partsBomItemHtml(x) {
  const enough = x.stock >= x.qty;
  return `<div class="item"><span class="grow">${calibFmtCount(x.qty)} × <b>${esc(x.name)}</b></span><span class="small ${enough ? 'good-txt' : 'bad-txt'}">${enough
    ? '✓' : '✗'} ${fmtNum(x.stock, 2)} ${esc(x.unit)} da</span></div>`;
}

/**
 * Required-material section in the model dialog.
 * @param {WbBomItem[]} bom
 * @returns {string} HTML
 */
function partsBomSectionHtml(bom) {
  const list = bom.length ? bom.map(partsBomItemHtml).join(
    '') : '<div class="empty small">Noch nichts hinterlegt. Hier stehen z. B. Magnete, Schrauben oder Einschmelzmuttern, die das Modell braucht.</div>';
  return `<div class="section-title" data-css="margin-top:10px"><span>${iconHtml('nozzle')} Benötigtes Material (je Druck)</span></div>
    <div class="card">${list}</div>
    <div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm" id="bom-edit">✎ Material bearbeiten</button>${bom.length
      ? '<button type="button" class="btn sm" id="bom-use">Verbrauch abbuchen …</button>' : ''}</div>
    <p class="small muted" data-css="margin:4px 2px 0">Gilt für jeden Druck dieses Modells, auch in der Warteschlange. Dort siehst du, ob alles da ist oder du etwas
      bestellen musst.</p>`;
}

/**
 * Editor row: part selection and quantity.
 * @param {WbBomItem} row
 * @param {WbPart[]} parts
 * @returns {string} HTML
 */
const partsBomRowHtml = (row, parts) =>
  `<div class="row bom-row" data-css="gap:6px;margin-bottom:6px"><select class="bom-p" aria-label="Teil" data-css="flex:1"><option value="">Teil wählen</option>${parts.map((p) =>
    `<option value="${p.id}"${p.id === row.part_id ? ' selected' : ''}>${esc(p.name)}</option>`).join(
      '')}</select><input class="bom-q" aria-label="Menge je Druck" inputmode="decimal" value="${esc(numberText(row.qty))}" data-css="width:5em"></div>`;

/**
 * Bill-of-materials editor with rows and a field for a new small part.
 * @param {WbBomItem[]} rows
 * @param {WbPart[]} parts
 * @returns {string} HTML
 */
function partsBomEditorHtml(rows, parts) {
  return `<p class="small muted" data-css="margin:0 0 6px">` +
    `Menge je Druck. Fehlt ein Teil in der Liste: „＋ Neues Kleinteil“. Es landet im Kleinteile-Lager (Bestand 0 = fehlt, kann auf den Einkaufszettel).</p>` +
      `<div id="bom-rows">${rows.map((row) => partsBomRowHtml(row, parts)).join('')}</div>
      <div class="row" id="bom-newrow" data-css="gap:6px;margin:6px 0" hidden><input id="bom-nname" aria-label="Name des neuen Teils" placeholder="z. B. Magnet 6 × 3 mm"
        data-css="flex:1">` +
        `<input id="bom-nstock" aria-label="Bestand des neuen Teils" inputmode="decimal" placeholder="Bestand"
        data-css="width:5.5em"><button type="button" class="btn sm primary" id="bom-nok">Anlegen</button></div>
      <div class="btn-row"><button type="button" class="btn sm" id="bom-more">＋ Zeile</button><button type="button" class="btn sm" id="bom-new">＋ Neues Kleinteil</button>` +
        `<button type="button" class="btn sm primary" id="bom-save">Speichern</button></div>`;
}

/** Deduct consumption for n prints and reload the section. @param {HTMLElement} box @param {{ id: number }} model @returns {Promise<void>} */
async function partsBomUse(box, model) {
  const times = prompt('Wie oft gedruckt bzw. zusammengebaut?', '1');
  if (!times) return;
  try {
    const after = await api('POST', `parts/bom/${model.id}`, { times: Number(times) });
    toast(partsBomUsedText(after));
    partsLibBomSection(box, model);
  } catch (e) { fail(e); }
}

/** Notice after booking: what was not there in full. @param {Array<WbBomItem & { missing?: number }>} items @returns {string} */
function partsBomUsedText(items) {
  const short = items.filter((x) => x.missing).map((x) => `${x.name} (${fmtNum(x.missing, 2)} ${x.unit} zu wenig)`);
  return short.length ? `Abgebucht, was da war. Es hat nicht gereicht: ${short.join(', ')}` : 'Abgebucht';
}

/**
 * Create a new small part directly from the bill of materials and select it in a new row.
 * @param {HTMLElement} editor
 * @param {WbPart[]} parts gets extended
 * @returns {Promise<void>}
 */
async function partsBomCreate(editor, parts) {
  const name = inputValue('#bom-nname', editor).trim();
  if (!name) { toast('Name fehlt'); return; }
  try {
    const part = await api('POST', 'parts', { name, stock: parseNum(inputValue('#bom-nstock', editor)) || 0 });
    parts.push(part);
    $$('.bom-p', editor).forEach((select) => select.insertAdjacentHTML('beforeend', `<option value="${part.id}">${esc(part.name)}</option>`));
    $('#bom-rows', editor).insertAdjacentHTML('beforeend', partsBomRowHtml({ part_id: part.id, qty: 1 }, parts));
    $('#bom-newrow', editor).hidden = true;
    inputEl('#bom-nname', editor).value = '';
    inputEl('#bom-nstock', editor).value = '';
  } catch (e) { fail(e); }
}

/** A bill of materials as the editor sends it. @param {Array<{part_id: number, qty: number}>} list @returns {Array<{part_id: number, qty: number}>} */
const partsBomPlain = (list) => list.map((x) => ({ part_id: Number(x.part_id), qty: Number(x.qty) }));
/**
 * Save the bill of materials from the editor rows and reload the section.
 * @param {HTMLElement} editor editor
 * @param {HTMLElement} box section
 * @param {{ id: number }} model
 * @returns {Promise<void>}
 */
async function partsBomSave(editor, box, model) {
  const items = $$('.bom-row', editor)
    .map((row) => ({ part_id: Number(inputValue('.bom-p', row)), qty: typedNumber(inputValue('.bom-q', row)) }))
    .filter((x) => x.part_id && x.qty !== null && x.qty !== 0);
  const drawn = partsBomPlain(/** @type {any} */ (editor).bom);
  /** The list as the server holds it now. */
  const load = async () => partsBomPlain(await api('GET', `parts/bom/${model.id}`));
  try {
    if (!await formChangesList(items, { page: drawn, stored: drawn }, load, 'Die Materialliste')) return;
    await api('PUT', `parts/bom/${model.id}`, { items });
    toast('Material gespeichert');
    partsLibBomSection(box, model);
  } catch (e) { fail(e); }
}

/**
 * Open the editor below the section (only once).
 * @param {HTMLElement} box
 * @param {{ id: number }} model
 * @param {WbBomItem[]} bom
 * @param {WbPart[]} parts
 * @returns {void}
 */
function partsOpenBomEditor(box, model, bom, parts) {
  if ($('#bom-rows', box)) return; // already open
  const rows = bom.length ? bom : [{ part_id: '', qty: 1 }];
  const editor = document.createElement('div');
  editor.className = 'card card-pad'; editor.style.marginTop = '8px';
  editor.innerHTML = partsBomEditorHtml(rows, parts);
  box.appendChild(editor);
  $('#bom-more', editor).addEventListener('click', () => $('#bom-rows', editor).insertAdjacentHTML('beforeend', partsBomRowHtml({ part_id: '', qty: 1 }, parts)));
  $('#bom-new', editor).addEventListener('click', () => {
    $('#bom-newrow', editor).hidden = false;
    $('#bom-nname', editor).focus();
  });
  $('#bom-nok', editor).addEventListener('click', lockedClick(() => partsBomCreate(editor, parts)));
  /** @type {any} */ (editor).bom = bom; // what the server held when the editor was opened
  $('#bom-save', editor).addEventListener('click', lockedClick(() => partsBomSave(editor, box, model)));
}

/** Bill of materials in the library's model dialog. @param {HTMLElement} box @param {{id:number}} model @returns {Promise<void>} */
async function partsLibBomSection(box, model) {
  let bom, parts;
  // The bill of materials is an add-on in the model dialog – without data we simply hide it
  try { [bom, parts] = await Promise.all([api('GET', `parts/bom/${model.id}`), api('GET', 'parts')]); } catch {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = partsBomSectionHtml(bom);
  $('#bom-use', box)?.addEventListener('click', lockedClick(() => partsBomUse(box, model)));
  $('#bom-edit', box).addEventListener('click', () => partsOpenBomEditor(box, model, bom, parts.items));
}
