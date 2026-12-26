'use strict';
/* Layerholm – Settings › Printer: printer cards collapsed from two printers on (name, type, connection status; state
   remembered as with the groups), in each card the AMS/mounts of this printer with serial number, purchase receipt and
   “Report defect”. AMS units that belong to no displayed printer appear below the cards.
   Provides: prnSetCardsHtml, prnSetWire, prnSetRememberOpen, prnSetOpenSection,
   prnSetAmsListHtml, prnSetEditAmsUnit, prnSetTestCamera (settings-events.js); per printer also the “installed hotends” section
   Depends on: basics.js (store, esc, $$), purchase-receipt.js (purchaseReceiptSerialHtml, purchaseReceiptSummaryHtml), repair.js (repButtonHtml),
   printer-drawings.js (DRAWING_MODELS, DRAWING_IFACES); at runtime settings.js (settingsPrinterCardHtml, settingsAmsUnitFormHtml),
   form-changes.js (formChangesCheck).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: prnSet (printers in the settings) – global names in this file are named prnSet… or PRN_SET_… (checked by tools/global-names.mjs)

/** expanded printer cards (printer ID → open), remembered on this device @type {Object<string, boolean>} */
const prnSetOpen = store.get('setPrnOpen', {});
const PRN_SET_FOLD_FROM = 2; // from this many printers on, the cards are shown collapsed

/** Printers that get a card (in operation or with an address). @param {PrinterConfig[]} printers @returns {PrinterConfig[]} */
const prnSetShown = (printers) => printers.filter((p) => p.active || p.ip);
/**
 * Main printer as on the server (lib/printers/printer-connections.js mainPrinterId): first active one with an address, otherwise the first active one.
 * @param {PrinterConfig[]} printers
 * @returns {number|null}
 */
function prnSetMainId(printers) {
  const sorted = [...printers].sort((a, b) => a.id - b.id);
  const p = sorted.find((x) => x.active && x.ip) || sorted.find((x) => x.active) || sorted[0];
  return p ? p.id : null;
}
/**
 * Which printer does a unit belong to? Without assignment to the main printer (like the AMS page).
 * @param {AmsUnit} u
 * @param {number|null} mainId
 * @returns {number|null}
 */
const prnSetUnitPrinter = (u, mainId) => u.printer_id ?? mainId;
/**
 * Model of a printer: the entered one, the default of the interface once an address or serial number is there,
 * otherwise none. A printer nobody has set up must not pose as an H2C.
 * @param {PrinterConfig} p
 * @returns {string} model ID or ''
 */
function prnSetModelOf(p) {
  if (p.model) return p.model;
  if (!p.ip && !p.serial) return '';
  return (p.iface || 'bambu') === 'bambu' ? 'H2C' : 'COREXY';
}
/**
 * Short line “model · interface” for the head of a collapsed card.
 * @param {PrinterConfig} p
 * @returns {string} Text
 */
function prnSetTypeText(p) {
  const id = prnSetModelOf(p);
  if (!id) return 'noch nicht eingerichtet';
  const model = DRAWING_MODELS.find((m) => m.id === id);
  const iface = DRAWING_IFACES.find((x) => x.id === (p.iface || 'bambu'));
  return [model && model.name, iface && iface.name].filter(Boolean).join(' · ');
}
/**
 * Row of an AMS unit: name, type, slots, serial number, purchase receipt, report defect, edit.
 * @param {AmsUnit} u
 * @returns {string} HTML
 */
function prnSetAmsRowHtml(u) {
  const rep = repButtonHtml('ams', u.id);
  return `<div class="item" data-jump="ams-${u.id}"><span class="grow"><b>${esc(u.name)}</b><div class="line2">${esc(u.type)} · ${u.slots} ${u.slots === 1 ? 'Fach'
    : 'Fächer'} ${purchaseReceiptSerialHtml(u.serial)}</div>${purchaseReceiptSummaryHtml('ams', u.id, true)}${rep ? `<div data-css="margin-top:4px">${rep}</div>` : ''}</span>
    <button type="button" class="icon-btn" data-uedit="${u.id}" aria-label="Bearbeiten">${ICON.edit}</button></div>`;
}
/**
 * List of AMS units with a “create” button (for a printer or without a printer).
 * @param {AmsUnit[]} units
 * @param {number|null} printerId Printer that a new unit belongs to (null = choice in the dialog)
 * @param {string} title Heading
 * @returns {string} HTML
 */
function prnSetAmsListHtml(units, printerId, title) {
  const hint = !units.length && feat('ams_auto') ? '<p class="muted small" data-css="margin:0 2px 6px">Noch keine. Meldet dein Drucker Fächer, legt die App die Einheit selbst an. '
    + 'Bei Klipper und Creality brauchst du dafür „Mehrere Fächer bei Klipper &amp; Creality“. Sonst legst du die Halterung von Hand an.</p>' : '';
  // collapsed (feedback 28.11.2026: otherwise you scroll endlessly); open without units so that “create” is visible
  return `<details class="prn-ams sub-fold" data-jump="ams${printerId ? `-p${printerId}` : ''}"${units.length ? '' : ' open'}><summary class="section-title"><span>${esc(
    title)}</span><span class="sub-count">${units.length}</span><span class="chev">›</span></summary>${hint}
    ${units.length ? `<div class="card">${units.map(prnSetAmsRowHtml).join('')}</div>` : ''}
    <button type="button" class="btn sm" data-uadd="${printerId || ''}" data-css="margin-bottom:8px">+ ${terms('Mehrfarb-Einheit')} / Halterung anlegen</button></details>`;
}
/**
 * Installed hotends of a printer (without assignment: for the only printer), sorted by tool slot.
 * @param {AppHotend[]} hotends all hotends
 * @param {PrinterConfig} p
 * @param {number} count number of printers shown
 * @returns {AppHotend[]}
 */
function prnSetHotendsOf(hotends, p, count) {
  const slot = (/** @type {AppHotend} */ h) => (h.tool_slot ?? 99) * 100 + (h.slot_compartment || 0);
  return hotends.filter((h) => h.status === 'installed' && (h.printer_id === p.id || (h.printer_id == null && count === 1)))
    .sort((a, b) => slot(a) - slot(b) || a.id - b.id);
}
/**
 * One row “Installed hotends”: slot, name, size/flow/kind, serial number, edit.
 * @param {AppHotend} h
 * @returns {string} HTML
 */
function prnSetHotendRowHtml(h) {
  const kind = [h.size ? `${String(h.size).replace('.', ',')} mm` : '', /high/i.test(h.flow || '') ? 'High Flow' : '', h.nozzle_type || ''].filter(Boolean).join(' · ');
  const slot = nozzlesHotendSlot(h);
  return `<div class="item"><span class="grow">${slot ? `<span class="muted small">${esc(slot)}</span><br>` : ''}<b>${esc(h.name)}</b>
    <div class="line2">${esc(kind)}${h.serial ? ` · SN ${esc(h.serial)}` : ''}</div>${nozzlesSwapButtonHtml(h)}</span>
    <button type="button" class="icon-btn" data-hedit="${h.id}" aria-label="Hotend bearbeiten">${ICON.edit}</button></div>`;
}
/**
 * Section “Installed hotends” of a printer card (collapsed like the AMS); stock and usage are under Stock › Hotends.
 * @param {AppHotend[]} own installed hotends of this printer
 * @returns {string} HTML
 */
function prnSetHotendListHtml(own) {
  const content = own.length ? `<div class="card">${own.map(prnSetHotendRowHtml).join('')}</div>`
    : '<p class="muted small" data-css="margin:0 2px 6px">Noch keins als „verbaut“ bei diesem Drucker eingetragen.</p>';
  return `<details class="prn-ams sub-fold"${own.length ? '' : ' open'}><summary class="section-title"><span>Verbaute Hotends</span><span class="sub-count">${
    own.length}</span><span class="chev">›</span></summary>${content}
    ${routeOff('nozzles') ? '' : '<p class="small" data-css="margin:0 2px 8px"><a data-tap href="#nozzles">Alle Hotends und Düsen unter Lager › Hotends</a></p>'}</details>`;
}
/**
 * Name of the multicolor unit for the printer's model (AMS for Bambu, CFS for the K2, otherwise neutral).
 * @param {PrinterConfig} p
 * @returns {string} Name
 */
function prnSetMulticolorName(p) {
  return termsMulticolorOfModel(prnSetModelOf(p));
}
/**
 * Head of a collapsed printer card: name, type, connection status (settingsEvShowPrinterStatus fills it in later).
 * @param {PrinterConfig} p
 * @param {AmsUnit[]} own AMS of this printer (names are in the head so that they are visible without expanding)
 * @returns {string} HTML
 */
function prnSetFoldHeadHtml(p, own) {
  const mf = prnSetMulticolorName(p); // “AMS”, “CFS” or “multicolor unit” depending on the model
  const none = !prnSetModelOf(p) ? '' : mf === TERMS_NEUTRAL ? ' · keine Mehrfarb-Einheit' : ` · kein ${mf}`;
  const ams = own.length ? ` · ${mf}: ${esc(own.map((u) => u.name).join(', '))}` : none;
  return `<summary><span class="grow"><b>${esc(p.name || `Drucker ${p.id}`)}</b>${p.active ? '' : ' <span class="muted small">(nicht in Betrieb)</span>'}
    <div class="line2">${esc(prnSetTypeText(p))}${ams} · <span id="prn-sum-${p.id}" class="muted">…</span></div></span><span class="chev">›</span></summary>`;
}
/**
 * All printer cards including their AMS; collapsed from two printers on (remembered state), plus AMS without a displayed printer.
 * @param {PrinterConfig[]} printers
 * @param {AmsUnit[]} units
 * @param {AppHotend[]} [hotends] all hotends (only with the “Hotends & nozzles” feature)
 * @returns {string} HTML
 */
function prnSetCardsHtml(printers, units, hotends = []) {
  const shown = prnSetShown(printers), mainId = prnSetMainId(printers);
  const fold = shown.length >= PRN_SET_FOLD_FROM;
  const cards = shown.map((p) => {
    const own = units.filter((u) => prnSetUnitPrinter(u, mainId) === p.id);
    const hot = feat('hotends') ? prnSetHotendListHtml(prnSetHotendsOf(hotends, p, shown.length)) : '';
    const card = settingsPrinterCardHtml(p, prnSetAmsListHtml(own, p.id, `${prnSetMulticolorName(p)} / Halterungen dieses Druckers`) + hot);
    return fold ? `<details class="card prn-fold" data-prnfold="${p.id}"${prnSetOpen[p.id] ? ' open' : ''}>${prnSetFoldHeadHtml(p, own)}${card}</details>` : card;
  }).join('');
  const shownIds = new Set(shown.map((p) => p.id));
  const rest = units.filter((u) => !shownIds.has(prnSetUnitPrinter(u, mainId)));
  return cards + (rest.length || !shown.length ? prnSetAmsListHtml(rest, null, shown.length ? terms('Mehrfarb-Einheiten') + ' / Halterungen ohne Drucker in Betrieb' :
  terms('Mehrfarb-Einheiten') + ' / Halterungen') : '');
}
/**
 * Remembers that a printer card should be open (e.g. just created).
 * @param {number} id Printer ID
 * @returns {void}
 */
function prnSetRememberOpen(id) {
  prnSetOpen[id] = true;
  store.set('setPrnOpen', prnSetOpen);
}
/**
 * Expands the card of a form (if it is shown collapsed).
 * @param {HTMLElement} form Printer card (form[data-prn])
 * @returns {void}
 */
function prnSetOpenSection(form) {
  const d = form.closest('details.prn-fold');
  if (d instanceof HTMLDetailsElement) d.open = true;
}
/**
 * Wires up expand/collapse (remembered), create/edit AMS and “Report defect”.
 * @param {PrinterConfig[]} printers
 * @param {AmsUnit[]} units
 * @returns {void}
 */
function prnSetWire(printers, units) {
  /** @type {HTMLDetailsElement[]} */ ($$('details.prn-fold')).forEach((d) => d.addEventListener('toggle', () => {
    prnSetOpen[d.dataset.prnfold] = d.open; store.set('setPrnOpen', prnSetOpen);
  }));
  const activePrinters = printers.filter((p) => p.active);
  $$('[data-uadd]', view).forEach((b) => b.addEventListener('click', () => prnSetEditAmsUnit(b.dataset.uadd ? { printer_id: Number(b.dataset.uadd) } : {},
    activePrinters)));
  $$('[data-uedit]', view).forEach((b) => b.addEventListener('click', () => prnSetEditAmsUnit(units.find((x) => x.id === Number(b.dataset.uedit)), activePrinters)));
  repWireButtons(view, renderSettings);
  nozzlesWireSwap(view, renderSettings);
  $$('[data-hedit]', view).forEach((b) => b.addEventListener('click', async () => {
    const h = (await api('GET', 'hotends')).find((/** @type {AppHotend} */ x) => x.id === Number(b.dataset.hedit));
    if (h) formEditRecord('hotends', h, renderSettings);
  }));
}
const PRN_SET_UNIT_TYPES = ['AMS 2 Pro', 'AMS HT', 'AMS', 'AMS + Sunlu Heater', 'AMS Lite', 'AMS Lite + Sunlu Heater', 'AMS 3H', 'AMS 3P', 
  'CFS', 'MMU', 'Toolchanger', 'Extern'];
const PRN_SET_UNIT_DEFAULT_SLOTS = 4;
/** Store an AMS or holder: a new one as a whole, a saved one with what was changed. @returns {Promise<boolean>} false = stay in the window */
async function prnSetSendAmsUnit(u, d, form) {
  /** The printer as a number. @param {Object<string, any>} x @returns {Object<string, any>} */
  const build = (x) => (x.printer_id ? { ...x, printer_id: Number(x.printer_id) } : x);
  if (!u.id) { await api('POST', 'ams_units', build(d)); return true; }
  const edit = await formChangesCheck(form, { build, seen: u, load: () => api('GET', `ams_units/${u.id}`) });
  if (edit && Object.keys(edit.body).length) await api('PUT', `ams_units/${u.id}`, edit.body);
  return !!edit;
}
/**
 * Printers a unit can belong to. Its own one stays selectable while out of use, else saving would hand the unit to the first printer.
 * @param {Partial<AmsUnit>} u
 * @param {PrinterConfig[]} activePrinters printers in operation
 * @returns {PrinterConfig[]}
 */
function prnSetUnitPrinters(u, activePrinters) {
  if (!u.printer_id || activePrinters.some((p) => p.id === u.printer_id)) return activePrinters;
  return [...activePrinters, /** @type {PrinterConfig} */ (/** @type {unknown} */ ({ id: u.printer_id, name: 'Drucker außer Betrieb' }))];
}
/**
 * Dialog to create or edit an AMS unit.
 * @param {Partial<AmsUnit>} u
 * @param {PrinterConfig[]} activePrinters printers in operation
 * @returns {void}
 */
function prnSetEditAmsUnit(u, activePrinters) {
  const isNew = !u.id;
  formOpenModal({ title: isNew ? terms('Neue Mehrfarb-Einheit') + ' / Halterung' : u.name,
    body: settingsAmsUnitFormHtml(u, prnSetUnitPrinters(u, activePrinters), PRN_SET_UNIT_TYPES, PRN_SET_UNIT_DEFAULT_SLOTS),
    /** Create or change an AMS or holder and redraw the settings. @returns {Promise<false|void>} */
    async onSubmit(d, form) {
      if (!(await prnSetSendAmsUnit(u, d, form))) return false;
      toast('Gespeichert'); await loadSuggest(); renderSettings();
    },
    onDelete: isNew ? null : async () => {
      if (!confirm(`„${u.name}“ löschen? Er liegt 30 Tage im Papierkorb.`)) return false;
      await api('DELETE', `ams_units/${u.id}`);
      toast('Gelöscht');
      await loadSuggest();
      renderSettings();
      return true;
    },
  });
  prnSetWireAmsUnitModal(u);
}
/**
 * Listeners in the open unit dialog: a type change updates the unverified hint, the purchase receipt opens its own dialog.
 * @param {Partial<AmsUnit>} u
 * @returns {void}
 */
function prnSetWireAmsUnitModal(u) {
  $('#modal select[name="type"]')?.addEventListener('change', (ev) => {
    const hint = $('#modal [data-typhinweis]');
    if (hint) hint.innerHTML = settingsUnitHintHtml(/** @type {HTMLSelectElement} */ (ev.target).value);
  });
  // the purchase receipt opens its own dialog – close that one first (otherwise it overwrites the open one)
  $('#modal [data-amskb]')?.addEventListener('click', () => {
    formModal.close();
    setTimeout(() => purchaseReceiptDialog('ams', u.id, renderSettings), 0);
  });
}
/**
 * Fetches a camera image from the printer and shows it in the card.
 * @param {number} id printer ID
 * @param {HTMLButtonElement} button disabled meanwhile
 * @returns {Promise<void>}
 */
async function prnSetTestCamera(id, button) {
  const box = $(`#prn-cam-${id}`);
  box.innerHTML = '<div class="small muted" data-css="margin-top:8px">Hole ein Bild …</div>';
  await withBusy(button, async () => { box.innerHTML = await prnSetCameraResultHtml(id); });
}
/**
 * Camera test result as HTML: image, "live video only" hint or error.
 * @param {string|number} id printer ID
 * @returns {Promise<string>} HTML
 */
async function prnSetCameraResultHtml(id) {
  try {
    const r = await fetch(`/api/printer/snapshot?id=${id}&test=1&t=${Date.now()}`);
    if (r.ok) return `<img src="${URL.createObjectURL(await r.blob())}" alt="Kamerabild" data-css="width:100%;border-radius:8px;margin-top:8px">`;
    const err = await r.json().catch(() => ({}));
    if (err.live_only) return prnSetLiveOnlyHtml(err); // hint instead of error
    throw new Error(err.error || `HTTP ${r.status}`);
  } catch (e) { return `<div class="small bad-txt" data-css="margin-top:8px">${esc(e.message)}</div>`; } // error in the section, not as a hint
}
/**
 * Hint that the camera is live video only, with a button to the printer's live page (new tab; only the http address the server reports).
 * @param {{ error?: string, live_url?: string }} info server response
 * @returns {string} HTML
 */
function prnSetLiveOnlyHtml(info) {
  const link = /^http:\/\/[^\s"'<>]+$/.test(info.live_url || '')
    ? `<a class="btn" href="${esc(info.live_url)}" target="_blank" rel="noopener noreferrer">📺 Live-Bild öffnen</a>` : '';
  const row = link ? `<div class="btn-row" data-css="margin-top:6px">${link}</div>` : '';
  return `<div class="notice info stack" data-css="margin-top:8px;cursor:default"><div>${esc(info.error || '')}</div>${row}</div>`;
}
