'use strict';
/*
 * Layerholm – choice of a spool from a long list: the spools in this printer first, all others below, with one search field.
 * The <select> stays in the page and holds the value; a button stands in its place and opens the list. The same search words
 * work in every list of spools of the app (spoolPickHit).
 * Depends on: basics.js, search-words.js (searchNorm), forms.js (formAppModalHtml), stock.js (stockSpoolTitle), print-form.js (pfSpoolPlace, pfSpoolWhere).
 * Classic script: all top-level names are global (other scripts use them) – do not rename.
 */
// Prefix: spoolPick – global names in this file are called spoolPick… (tools/global-names.mjs checks this)

/** What a search looks at: maker, material, colour, place (also unit and printer), lid number and number, lower case. @param {Spool} s @returns {string} */
const spoolPickText = (s) => [s.manufacturer, s.material, s.color, stockPlaceName(s), binsOf(s) ? `fach ${binsOf(s)}` : '', pfSpoolPlace(s), s.cap_no ? `deckel ${s.cap_no}` : '',
  'rolle nr.'].join(' ').toLowerCase();
/** A number of up to two digits: part of nearly every date and weight, so it must stand for itself */
const SPOOL_PICK_SHORT = /^\d{1,2}$/;
/**
 * Does a short number of the search stand in the text? Where the word before it has a number in the text, that one counts ("Regal 2" is "Regal 02", but
 * not "Regal 1 / Fach 2"); else exactly this number, anywhere.
 * @param {string} text normalized
 * @param {string} number
 * @param {string} before search word before it, '' = none
 * @returns {boolean}
 */
function spoolPickNumber(text, number, before) {
  const word = before.replace(/[^\p{L}\p{N}]/gu, '');
  if (word && new RegExp(`${word}\\s*\\d`).test(text)) return new RegExp(`${word}\\s*0*${Number(number)}(?!\\d)`).test(text);
  return new RegExp(`(?<!\\d)${number}(?!\\d)`).test(text);
}
/**
 * Does the spool match all search words: maker, material, colour, place (also unit and printer), lid number and number? The spool number
 * counts only as a whole: "03" of "Kiste 03" is not a part of spool 103.
 * @param {Spool} s
 * @param {string} query what was typed, empty = everything
 * @param {...(string|undefined)} also further texts of this list
 * @returns {boolean}
 */
function spoolPickHit(s, query, ...also) {
  const text = searchNorm([spoolPickText(s), ...also].join(' '));
  return searchNorm(query).split(/\s+/).filter(Boolean).every((w, i, all) => w.replace(/^#/, '') === String(s.id)
    || (SPOOL_PICK_SHORT.test(w) ? spoolPickNumber(text, w, all[i - 1] || '') : text.includes(w)));
}
/**
 * The spools that lie in this printer (its units and its external spool holder), by unit and slot.
 * @param {Spool[]} spools
 * @param {number|null|undefined} printerId printer of the print; without one the only printer
 * @returns {Spool[]}
 */
function spoolPickInPrinter(spools, printerId) {
  const printers = printersShown(state.printers, printerId);
  const id = printerId || (printers.length === 1 ? printers[0].id : null);
  if (!id && printers.length) return [];
  const main = (printers.find((p) => p.main) || printers[0])?.id ?? null;
  const units = new Map((state.amsUnits || []).filter((u) => (u.printer_id ?? main) === id).map((u) => [u.id, u]));
  return spools.filter((s) => units.has(s.ams_unit_id))
    .sort((a, b) => sortAZ(units.get(a.ams_unit_id).name, units.get(b.ams_unit_id).name) || (a.ams_slot || 0) - (b.ams_slot || 0));
}
/** One line of the list. @param {string} value @param {Spool|undefined} s @param {string} text @returns {string} HTML */
const spoolPickRowHtml = (value, s, text) => `<button type="button" class="item pick" data-pick-value="${esc(value)}">${s ? `${spoolDot(s, 'sm')}
  <span class="grow"><b>${text.startsWith('★') ? '★ ' : ''}${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(pfSpoolWhere(s))}${s.is_sample ? ' · Probe' : ''}</div></span>`
  : `<span class="grow">${esc(text)}</span>`}</button>`;
/**
 * The list of a select, split: entries that are no spool, spools in this printer, all others; filtered by the search.
 * @param {HTMLSelectElement} select
 * @param {Spool[]} spools
 * @param {number|null} printerId
 * @param {string} query
 * @returns {string} HTML
 */
function spoolPickListHtml(select, spools, printerId, query) {
  const byId = new Map(spools.map((s) => [String(s.id), s]));
  const options = [...select.options].map((o) => ({ value: o.value, text: o.textContent || '', s: byId.get(o.value) }));
  const offered = options.filter((o) => o.s && spoolPickHit(o.s, query));
  const inside = spoolPickInPrinter(offered.map((o) => o.s), printerId).map((s) => offered.find((o) => o.s === s));
  const rest = offered.filter((o) => !inside.includes(o));
  /** Heading and lines of one group. @type {(title: string, list: typeof options) => string} */
  const group = (title, list) => (list.length
    ? `<div class="section-title">${title}</div>${list.map((o) => spoolPickRowHtml(o.value, o.s, o.text)).join('')}` : '');
  const plain = query ? '' : options.filter((o) => !o.s).map((o) => spoolPickRowHtml(o.value, undefined, /^[–\s]*Rolle wählen/.test(o.text) ? 'Keine Rolle' : o.text)).join('');
  const found = plain + group('In diesem Drucker', inside) + group(inside.length ? 'Andere Rollen' : 'Alle Rollen', rest);
  return found || '<div class="empty">Keine passende Rolle</div>';
}
/** Set the value and tell the page as a tap in the select would. @param {HTMLSelectElement} select @param {string} value @returns {void} */
function spoolPickSet(select, value) {
  select.value = value;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
}
/**
 * A window that is only there while open: a list to pick from, also the quick search (quick-search.js). Closing it takes it away.
 * @param {string} id
 * @param {string} title
 * @param {string} body HTML
 * @returns {HTMLDialogElement}
 */
function spoolPickDialog(id, title, body) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.id = id;
  dlg.innerHTML = formAppModalHtml(title, body, false, 'Schließen', 'Abbrechen');
  $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
  dlg.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.appendChild(dlg);
  dlg.showModal();
  return dlg;
}
/**
 * Window with a search field and a list of buttons with data-pick-value; a tap chooses and closes, every way of closing takes the window away.
 * @param {{ id: string, title: string, label: string, hint: string }} texts id: prefix of the window, its search field and its list
 * @param {(query: string) => string} listHtml the list for what stands in the search field
 * @param {(value: string) => void} choose
 * @returns {void}
 */
function spoolPickWindow({ id, title, label, hint }, listHtml, choose) {
  const dlg = spoolPickDialog(`${id}-dlg`, title, `<input type="search" id="${id}-q" aria-label="${label}" autocomplete="off"
    placeholder="${hint}" data-css="width:100%;margin-bottom:8px"><div class="card pick-list" id="${id}-list"></div>`);
  const list = /** @type {HTMLElement} */ ($(`#${id}-list`, dlg)), search = /** @type {HTMLInputElement} */ ($(`#${id}-q`, dlg));
  /** Redraw for what stands in the search field. */
  const draw = () => { list.innerHTML = listHtml(search.value); };
  search.addEventListener('input', draw);
  list.addEventListener('click', (ev) => {
    const row = /** @type {HTMLElement|null} */ (/** @type {Element} */ (ev.target).closest('[data-pick-value]'));
    if (!row) return;
    dlg.close();
    choose(row.dataset.pickValue || '');
  });
  draw();
}
/** Window with the spools of a select. @param {HTMLSelectElement} select @param {Spool[]} spools @param {number|null} printerId @returns {void} */
function spoolPickOpen(select, spools, printerId) {
  spoolPickWindow({ id: 'spool-pick', title: 'Rolle wählen', label: 'Rollen suchen', hint: 'Marke, Material, Farbe, Ort, Nr. …' },
    (query) => spoolPickListHtml(select, spools, printerId, query), (value) => spoolPickSet(select, value));
}
/** Show on the button what the select holds. @param {HTMLElement} button @param {HTMLSelectElement} select @param {Spool[]} spools @returns {void} */
function spoolPickShow(button, select, spools) {
  const chosen = select.selectedOptions[0], s = spools.find((x) => String(x.id) === select.value);
  button.innerHTML = s ? `${spoolDot(s, 'sm')}<span class="grow"><b>${esc(stockSpoolTitle(s))}</b><span class="line2">${esc(pfSpoolWhere(s))}</span></span>`
    : `<span class="grow">${esc(chosen?.textContent || 'Rolle wählen')}</span>`;
}
/**
 * Put the button in place of each spool select.
 * @param {HTMLElement[]} selects the select elements
 * @param {Spool[]} spools
 * @param {() => number|null} printerOf printer of the print, read when the list opens
 * @returns {void}
 */
function spoolPickWire(selects, spools, printerOf) {
  for (const select of /** @type {HTMLSelectElement[]} */ (selects)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'spool-pick';
    button.setAttribute('aria-label', select.getAttribute('aria-label') || 'Rolle wählen');
    select.hidden = true;
    select.after(button);
    spoolPickShow(button, select, spools);
    select.addEventListener('change', () => spoolPickShow(button, select, spools));
    button.addEventListener('click', (ev) => { ev.preventDefault(); spoolPickOpen(select, spools, printerOf()); });
  }
}
