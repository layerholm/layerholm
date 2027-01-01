'use strict';
/*
 * Layerholm – "nozzles" page (hotends and nozzles): list by state, install/remove and edit.
 */
// Prefix: nozzles – global names in this file are called nozzles… or NOZZLES_… (tools/global-names.mjs checks this)

/* ---------- View: nozzles ---------- */
const nozzlesUi = store.get('nozzlesUi', { showOld: false, open: {}, filter: '', by: 'name' });
nozzlesUi.filter = legacyValue('nozzleFilter', nozzlesUi.filter);
/** hotends reported by the printer per serial number (printer/hotends, function „hotend_detect“): runtime, printer */
let nozzlesReported = new Map();
/** Serial number as in hotends.serial (upper case, without spaces/hyphens). @type {(sn: unknown) => string} */
const nozzlesSeriesNorm = (sn) => String(sn || '').toUpperCase().replace(/[\s-]/g, '');

/* ---------- Question "hotend … is no longer in the printer – where should it go?" (hotend detection, lib/printers/hotend-detection.js) ---------- */
/** Answers: keys for the printer/hotends whereabouts answer → label and confirmation */
const NOZZLES_DISPOSAL = { stock: ['Ins Lager', 'Ins Lager gelegt'], defective: ['Defekt', 'Als defekt eingetragen'], discarded: ['Entsorgt', 'Als ausgemustert eingetragen'] };
/** Answers when the printer still reports a hotend that was changed by hand: key → label and confirmation */
const NOZZLES_STILL = { inside: ['Ja, es steckt drin', 'Wieder als verbaut eingetragen'], kept: ['Nein, mein Eintrag stimmt', 'Dein Eintrag bleibt'] };
/** May the user answer the question? (feature on, not view-only) @returns {boolean} */
const nozzlesMayAsk = () => feat('hotend_detect') && !viewerOnly();
/**
 * Box with the question about a hotend that the printer no longer reports (another one sits in its place).
 * @param {{ id: number, name: string, size?: number|null, serial?: string|null, missing?: string|null }} h
 * @returns {string} HTML (empty without permission)
 */
function nozzlesQuestionHtml(h) {
  if (!nozzlesMayAsk()) return '';
  const name = [h.name, h.size ? `${fmtNum(h.size, 2)} mm` : '', h.serial ? `SN ${h.serial}` : ''].filter(Boolean).join(' · ');
  if (h.missing === 'reported') return nozzlesStillHtml(h, name);
  const buttons = nozzlesAnswerButtons(h, NOZZLES_DISPOSAL);
  // "Later" only while the question is not yet postponed (afterwards it appears only here in the list)
  const later = h.missing === 'later' ? '' : `<button type="button" class="btn sm" data-hdisposal="${h.id}" data-answer="later">Später</button>`;
  return `<div class="notice warn" data-css="cursor:default;display:block;margin:8px 0"><b>Hotend „${esc(name)}“ ist nicht mehr im Drucker. Wohin damit?</b>
    <div class="small muted">Der Drucker meldet an seinem Platz ein anderes Hotend.</div>
    <div class="btn-row" data-css="margin-top:6px">${buttons}${later}</div></div>`;
}
/** One button per answer of a question. @param {{ id: number }} h @param {Record<string, string[]>} answers @returns {string} HTML */
function nozzlesAnswerButtons(h, answers) {
  return Object.entries(answers).map(([k, [l]]) => `<button type="button" class="btn sm" data-hdisposal="${h.id}" data-answer="${k}">${l}</button>`).join('');
}
/** The printer still reports a hotend that was taken out by hand. @param {{ id: number }} h @param {string} name @returns {string} HTML */
function nozzlesStillHtml(h, name) {
  return `<div class="notice warn" data-css="cursor:default;display:block;margin:8px 0"><b>Der Drucker meldet noch Hotend „${esc(name)}“. Steckt es drin?</b>
    <div class="small muted">Du hast es hier anders eingetragen, dein Eintrag bleibt. Bei „Ja“ kommt das Hotend, das die App dort führt, ins Lager.</div>
    <div class="btn-row" data-css="margin-top:6px">${nozzlesAnswerButtons(h, NOZZLES_STILL)}</div></div>`;
}
/**
 * Wire up the buttons of the questions in a section.
 * @param {ParentNode} root
 * @param {function(): any} after redraw afterwards
 * @returns {void}
 */
function nozzlesWireAsk(root, after) {
  $$('[data-hdisposal]', root).forEach((b) => {
    b.onclick = lockedClick((ev) => { ev.stopPropagation(); return nozzlesDisposal(Number(b.dataset.hdisposal), b.dataset.answer, after); });
  });
}
/**
 * Send the answer; for "defective" additionally offer a repair ticket (only offer, do not create).
 * @param {number} id Hotend
 * @param {string} answer stock | defective | discarded | later | inside | kept
 * @param {function(): any} after redraw afterwards
 * @returns {Promise<void>}
 */
async function nozzlesDisposal(id, answer, after) {
  try {
    const h = await api('POST', 'printer/hotends/remaining', { id, answer });
    await after();
    const known = NOZZLES_DISPOSAL[answer] || NOZZLES_STILL[answer];
    const text = known ? known[1] : 'Frage verschoben, sie bleibt in der Hotend-Liste';
    if (answer === 'defective' && repMayReport()) toastWithButton(text, 'Reparatur melden …', () => nozzlesRepairOffer(h));
    else toast(text);
  } catch (e) { fail(e); }
}
/** Open the repairs' "report defect" dialog, prefilled with the printer and a title for the hotend. @param {AppHotend} h @returns {Promise<void>} */
async function nozzlesRepairOffer(h) {
  try {
    repNewDialog(await api('GET', 'repairs'), h.printer_id ? `printer:${h.printer_id}` : null, () => {});
    const title = /** @type {HTMLInputElement|null} */ ($('#modal [name="title"]'));
    if (title) title.value = `Hotend ${h.name}${h.serial ? ` (SN ${h.serial})` : ''} defekt`;
  } catch (e) { fail(e); }
}
/**
 * Open questions of the hotend list (also those postponed with "later").
 * @returns {string} HTML
 */
function nozzlesAskHtml() {
  return state.hotends.filter((h) => h.missing && (h.missing === 'reported' || h.status === 'installed')).map(nozzlesQuestionHtml).join('');
}

/* ---------- Changing a nozzle ("Düse wechseln") and occupied slots (server: lib/printers/hotend-place.js) ---------- */
/** slots the app has more than one nozzle on: ids per slot (GET hotends/doubles) */
let nozzlesDoubles = [];
/** Size, material and flow of a nozzle. @type {(h: AppHotend) => string} */
const nozzlesSpec = (h) => [h.size ? `${fmtNum(h.size, 2)} mm` : 'ohne Größe', h.nozzle_type, h.flow].filter(Boolean).join(' · ');
/** Printer and slot of a nozzle. @type {(h: AppHotend) => string} */
const nozzlesPlaceText = (h) => [nozzlesPrinterOf(h)?.name, nozzlesHotendSlot(h) || 'kein fester Platz'].filter(Boolean).join(' · ');
/** "Wechseln" button of an installed nozzle (not for view-only). @type {(h: AppHotend) => string} */
const nozzlesSwapButtonHtml = (h) => (h.status === 'installed' && !viewerOnly()
  ? `<div data-css="margin-top:4px"><button type="button" class="btn sm" data-hswap="${h.id}" data-jump="nozzle-swap">Wechseln</button></div>` : '');
/** Wire up the "Wechseln" buttons. @param {ParentNode} root @param {() => any} after redraw @returns {void} */
function nozzlesWireSwap(root, after) {
  $$('[data-hswap]', root).forEach((b) => { b.onclick = lockedClick(() => nozzlesSwapOpen(Number(b.dataset.hswap), after)); });
}
/**
 * Tile below the printer card: the nozzle(s) entered as installed in this printer, each with "Wechseln". Only what the user entered.
 * @param {PrinterListItem|undefined} printer
 * @param {number} printers how many printers there are (an entry without printer belongs to a single one)
 * @returns {string} HTML, empty without an installed entry
 */
function nozzlesTileHtml(printer, printers) {
  const mine = (state.hotends || []).filter((h) => h.status === 'installed' && printer && (h.printer_id ? h.printer_id === printer.id : printers === 1));
  if (!mine.length) return '';
  const rows = mine.map((h) => `<div data-css="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px"><span><b>${esc(nozzlesSpec(h))}</b>${
    nozzlesHotendSlot(h) ? ` <span class="muted small">${esc(nozzlesHotendSlot(h))}</span>` : ''}</span>${nozzlesSwapButtonHtml(h)}</div>`).join('');
  return `<div class="card card-pad nozzle-tile" data-css="margin-top:12px"><div><b>Düse</b> <span class="muted small">von dir eingetragen</span></div>${rows}</div>`;
}
/** Those of this printer first; then same name, same size, the rest. @type {(old: AppHotend, h: AppHotend) => number} */
const nozzlesSwapRank = (old, h) => (h.printer_id && h.printer_id === nozzlesPrinterOf(old)?.id ? 0 : 3) + (h.name === old.name ? 0 : h.size === old.size ? 1 : 2);
/**
 * Nozzles in stock for the window: sorted, identical ones without serial number and note as one choice.
 * @param {AppHotend} old nozzle in the printer
 * @param {AppHotend[]} all
 * @returns {{ h: AppHotend, count: number }[]}
 */
function nozzlesSwapChoices(old, all) {
  const stock = all.filter((h) => h.status === 'stock').sort((a, b) => nozzlesSwapRank(old, a) - nozzlesSwapRank(old, b)
    || (a.size || 0) - (b.size || 0) || String(a.name).localeCompare(String(b.name)) || a.id - b.id);
  const groups = new Map();
  for (const h of stock) {
    const key = h.serial || h.notes ? `#${h.id}` : [h.name, h.manufacturer, h.size, h.nozzle_type, h.flow, h.location, h.printer_id].join('\u0001');
    if (groups.has(key)) groups.get(key).count++; else groups.set(key, { h, count: 1 });
  }
  return [...groups.values()];
}
/** One nozzle from stock as a choice. @param {AppHotend} old @param {{ h: AppHotend, count: number }} c @returns {string} HTML */
function nozzlesSwapChoiceHtml(old, { h, count }) {
  const where = [h.location || 'ohne Lagerort', nozzlesAssignedText(h), h.serial ? `SN ${h.serial}` : '', h.notes || ''].filter(Boolean).join(' · ');
  const other = h.name === old.name ? '' : `<br><span class="small warn-txt">Andere Bezeichnung: ${esc(h.name)}</span>`;
  return `<label class="check radio-row full"><input type="radio" name="with" value="${h.id}" required> <span><b>${esc(nozzlesSpec(h))}</b>${count > 1 ? ` · ${count} Stück` : ''}
    <br><span class="small muted">${esc(where)}</span>${other}</span></label>`;
}
/** The choices from stock, or the way to create one. @param {AppHotend} old @param {{ h: AppHotend, count: number }[]} choices @returns {string} HTML */
function nozzlesSwapStockHtml(old, choices) {
  if (choices.length) return `<div class="section-title"><span>Neue Düse aus dem Lager</span></div>${choices.map((c) => nozzlesSwapChoiceHtml(old, c)).join('')}`;
  return `<div class="notice info"><p data-css="margin:0 0 6px">Im Lager liegt keine Düse. Du kannst die alte trotzdem herausnehmen. Der Platz bleibt dann leer.</p>
    <button type="button" class="btn sm" data-swapnew data-leave="ask">Neue Düse anlegen</button></div>`;
}
/** Question where the old nozzle goes: the same three answers as for a replaced one. @param {AppHotend} old @returns {string} HTML */
function nozzlesSwapOldHtml(old) {
  const answers = Object.entries(NOZZLES_DISPOSAL).map(([k, [l]]) => `<label class="check"><input type="radio" name="old_to" value="${k}"${
    k === 'stock' ? ' checked' : ''}> ${l}</label>`).join('');
  const repair = repMayReport() ? '<label class="check full" data-swaprepair hidden><input type="checkbox" name="repair"> Danach eine Reparatur melden</label>' : '';
  return `<div class="section-title"><span>Wohin mit der alten?</span></div><div class="btn-row">${answers}</div>
    <div data-swaplocation>${formFieldHtml({ k: 'location', l: 'Lagerort der alten', type: 'location', accessories: true }, old.location)}</div>${repair}`;
}
/** Is a print running on this printer according to the app? No answer counts as no. @param {Record<string, any>|null} p @returns {Promise<boolean>} */
async function nozzlesPrinting(p) {
  const live = p ? await api('GET', `printer/live?id=${p.id}`).catch(() => null) : null; // printer not reachable: no notice
  return !!printerIsPrintBusy(live?.print);
}
/** Content of the window. @param {AppHotend} old @param {{ h: AppHotend, count: number }[]} choices @param {boolean} printing @returns {string} HTML */
function nozzlesSwapBodyHtml(old, choices, printing) {
  const busy = printing ? '<div class="notice warn">Auf diesem Drucker läuft laut App gerade ein Druck. An die Düse gehst du besser erst danach.</div>' : '';
  return `${busy}<p><span class="muted small">Jetzt verbaut: ${esc(nozzlesPlaceText(old))}</span><br><b>${esc(old.name)}</b> · ${esc(nozzlesSpec(old))}${
    old.serial ? ` · SN ${esc(old.serial)}` : ''}</p>${nozzlesSwapStockHtml(old, choices)}${nozzlesSwapOldHtml(old)}`;
}
/** Show storage place and repair tick only for the matching answer; "new nozzle" creates one and comes back. @param {AppHotend} old @param {() => any} after @returns {void} */
function nozzlesSwapWire(old, after) {
  const root = /** @type {HTMLElement} */ ($('#modal'));
  root.addEventListener('change', (ev) => {
    const t = /** @type {HTMLInputElement} */ (ev.target);
    if (t.name !== 'old_to') return;
    /** @type {HTMLElement} */ ($('[data-swaplocation]', root)).hidden = t.value !== 'stock';
    const repair = /** @type {HTMLElement|null} */ ($('[data-swaprepair]', root));
    if (repair) repair.hidden = t.value !== 'defective';
  });
  $('[data-swapnew]', root)?.addEventListener('click', lockedClick(() => nozzlesSwapNew(old, after)));
}
/** Close the window, create a nozzle like the old one, then come back to changing. @param {AppHotend} old @param {() => any} after @returns {void} */
function nozzlesSwapNew(old, after) {
  formModal.close();
  const fresh = { status: 'stock', name: old.name, manufacturer: old.manufacturer, size: old.size, purchase_date: today() };
  setTimeout(() => formEditRecord('hotends', fresh, async () => { await loadSuggest(); setTimeout(() => nozzlesSwapOpen(old.id, after), 0); }), 0);
}
/**
 * Open the window "Düse wechseln" for an installed nozzle (read anew, the printers with their state).
 * @param {number} id nozzle in the printer
 * @param {() => any} after redraw the page behind
 * @returns {Promise<void>}
 */
async function nozzlesSwapOpen(id, after) {
  const page = location.hash, redraw = () => (location.hash === page ? after() : null);
  try {
    const [all, printers] = await Promise.all([api('GET', 'hotends'), api('GET', 'printer/list').catch(() => state.printers || [])]);
    state.printers = printers;
    const old = all.find((/** @type {AppHotend} */ h) => h.id === id);
    if (!old || old.status !== 'installed') { await redraw(); toast('Diese Düse ist nicht mehr verbaut'); return; }
    const printing = await nozzlesPrinting(nozzlesPrinterOf(old));
    const choices = nozzlesSwapChoices(old, all);
    formOpenModal({ title: 'Düse wechseln', submitLabel: choices.length ? 'Wechseln' : 'Herausnehmen', body: nozzlesSwapBodyHtml(old, choices, printing),
      onSubmit: (data) => nozzlesSwapSend(old, data, redraw) });
    nozzlesSwapWire(old, after);
  } catch (e) { fail(e); }
}
/** What the server needs to know about the old nozzle. @type {(h: AppHotend) => Object<string, any>} */
const nozzlesExpect = (h) => ({ printer_id: h.printer_id, tool_slot: h.tool_slot, changer: h.changer, slot_compartment: h.slot_compartment });
/**
 * Send the change; on a change from another device say so and show the new state.
 * @param {AppHotend} old
 * @param {Object<string, any>} data form values (with, old_to, location, repair)
 * @param {() => any} after
 * @returns {Promise<void>}
 */
async function nozzlesSwapSend(old, data, after) {
  const body = { with: data.with ? Number(data.with) : null, old_to: data.old_to, expect: nozzlesExpect(old),
    ...(data.old_to === 'stock' && data.location !== undefined ? { old_location: data.location } : {}) };
  try {
    const done = await api('POST', `hotends/${old.id}/swap`, body);
    await after();
    nozzlesUndoToast(body.with ? 'Düse gewechselt' : 'Düse herausgenommen', old.id, done.token, after);
    if (data.repair === 'on') setTimeout(() => nozzlesRepairOffer(done.old), 0);
  } catch (e) {
    if (e.status !== 409) throw e;
    await after();
    fail(e);
  }
}
/** Notice with "Rückgängig" after a change. @param {string} text @param {number} id @param {string} token @param {() => any} after @returns {void} */
function nozzlesUndoToast(text, id, token, after) {
  toastWithButton(text, 'Rückgängig', async () => {
    try {
      await api('POST', `hotends/${id}/swap-undo`, { token });
      await after();
      toast('Rückgängig gemacht');
      return true;
    } catch (e) { fail(e); await after(); return false; }
  });
}
/** Offer a repair for a nozzle put away as defective. @param {string} answer @param {AppHotend} h @returns {void} */
function nozzlesOfferAfter(answer, h) {
  if (answer === 'defective' && repMayReport()) setTimeout(() => toastWithButton(NOZZLES_DISPOSAL.defective[1], 'Reparatur melden …', () => nozzlesRepairOffer(h)), 0);
}
/**
 * The slot is taken: ask where the nozzle there goes.
 * @param {{ name: string, size?: number|null, serial?: string|null }[]} list nozzles on the slot
 * @returns {Promise<string>} stock | defective | discarded, '' = cancelled
 */
function nozzlesAskOccupied(list) {
  const names = list.map((h) => `„${[h.name, h.size ? `${fmtNum(h.size, 2)} mm` : '', h.serial ? `SN ${h.serial}` : ''].filter(Boolean).join(' · ')}“`).join(' und ');
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.id = 'nozzle-occupied';
  dlg.innerHTML = `<form method="dialog"><div class="m-head"><h2>Platz ist belegt</h2></div><div class="m-body"><p><b>Dort sitzt laut App schon ${esc(names)}. Wohin damit?</b></p>
    <div class="btn-row">${Object.entries(NOZZLES_DISPOSAL).map(([k, [l]]) => `<button class="btn" value="${k}">${l}</button>`).join('')}</div></div>
    <div class="m-foot"><span class="spacer"></span><button class="btn" value="">Abbrechen</button></div></form>`;
  document.body.appendChild(dlg);
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => { dlg.remove(); resolve(dlg.returnValue); }, { once: true });
    dlg.showModal();
  });
}
/**
 * Save a nozzle; if its slot is taken, ask where the other one goes and send again.
 * @param {'POST'|'PUT'} method
 * @param {string} url
 * @param {Object<string, any>} body
 * @returns {Promise<any>} saved record, false = cancelled
 */
async function nozzlesSendPlaced(method, url, body) {
  try { return await api(method, url, body); } catch (e) {
    if (!e.occupied) throw e;
    const answer = await nozzlesAskOccupied(e.occupied);
    if (!answer) return false;
    const saved = await api(method, url, { ...body, occupant_to: answer });
    nozzlesOfferAfter(answer, e.occupied[0]);
    return saved;
  }
}
/** Save the status of a nozzle and redraw. @param {number} id @param {Object<string, any>} body @returns {Promise<boolean>} false = cancelled */
async function nozzlesSaveStatus(id, body) {
  const saved = await nozzlesSendPlaced('PUT', `hotends/${id}`, body);
  if (saved) toast('Status geändert');
  await renderNozzles();
  return !!saved;
}
/** Is "Verbaut" still without printer or slot? @type {(h: AppHotend) => boolean} */
const nozzlesPlaceMissing = (h) => printersShown(state.printers).length > 0 && (h.tool_slot == null || (h.printer_id == null && printersShown(state.printers).length > 1));
/** Is the nozzle still where and what the list shows? Asks otherwise. @param {AppHotend} h @returns {Promise<any>} null = write nothing */
function nozzlesStill(h) {
  /** Changed state or place, one line each. */
  const lines = (/** @type {any} */ seen, /** @type {any} */ now) => [
    ...formChangesDiffers(seen, now, ['status']).map(() => `• Stand: jetzt „${HOTEND_STATUS[now.status] || now.status}“`),
    ...formChangesDiffers(seen, now, ['printer_id', 'tool_slot']).slice(0, 1).map(() => '• Platz im Drucker: geändert')];
  return formChangesTap(h, { load: async () => (await api('GET', 'hotends')).find((x) => x.id === h.id), lines, redraw: () => renderNozzles() });
}
/**
 * Status chosen in the list: "Verbaut" without a place takes the only one or asks for printer and slot.
 * @param {AppHotend} h
 * @param {string} status
 * @returns {Promise<any>}
 */
async function nozzlesSetStatus(h, status) {
  if (!await nozzlesStill(h)) return false;
  if (status !== 'installed' || !nozzlesPlaceMissing(h)) return nozzlesSaveStatus(h.id, { status });
  const printers = printersShown(state.printers), printerId = nozzlesPrinterOf(h)?.id ?? printers[0]?.id; // assigned to a printer out of use: offer one in use
  const slots = Object.keys(nozzlesSlotOptions({ printer_id: printerId })).filter((k) => k !== '');
  if (printers.length === 1 && slots.length === 1) return nozzlesSaveStatus(h.id, { status, printer_id: printerId, tool_slot: Number(slots[0]) });
  nozzlesAskPlace({ ...h, printer_id: printerId });
  return Promise.resolve();
}
/** Window "where does it sit?" for a nozzle set to "Verbaut". @param {AppHotend} h @returns {void} */
function nozzlesAskPlace(h) {
  const fields = FIELDS.hotends.filter((f) => ['printer_id', 'tool_slot', 'changer', 'slot_compartment'].includes(f.k));
  let saved = false;
  formOpenModal({ title: 'Wo sitzt die Düse?', body: `<div class="form-grid">${fields.map((f) => formEditRecordFieldHtml(f, h)).join('')}</div>`,
    /** Save printer, slot and status. @param {Object<string, any>} data form values @returns {Promise<false|void>} */
    onSubmit: async (data) => {
      saved = await nozzlesSaveStatus(h.id, { status: 'installed', ...data, changer: data.changer === 'on' });
      return saved ? undefined : false;
    } });
  nozzlesWireHotendDialog(/** @type {HTMLElement} */ ($('#modal')));
  formAfterClose(() => { if (!saved) nozzlesDraw(); });
}
/** Warning for one slot with several nozzles, with the three answers per nozzle. @param {number[]} ids @returns {string} HTML */
function nozzlesDoubleHtml(ids) {
  const list = ids.map((id) => state.hotends.find((h) => h.id === id)).filter((h) => h && h.status === 'installed');
  if (list.length < 2) return '';
  /** Buttons of one nozzle. @type {(h: AppHotend) => string} */
  const buttons = (h) => (viewerOnly() ? '' : `<div class="btn-row">${Object.entries(NOZZLES_DISPOSAL).map(([k, [l]]) =>
    `<button type="button" class="btn sm" data-hfree="${h.id}" data-answer="${k}">${l}</button>`).join('')}</div>`);
  const rows = list.map((h) => `<div data-css="margin-top:6px">${esc(h.name)} · ${esc(nozzlesSpec(h))}${h.serial ? ` · SN ${esc(h.serial)}` : ''}${buttons(h)}</div>`);
  return `<div class="notice warn" data-css="cursor:default;display:block;margin:8px 0"><b>${esc(nozzlesPlaceText(list[0]))}: laut App sind dort mehrere Düsen (${list.length}).</b>
    <div class="small muted">Wohin mit der, die nicht drin ist?</div>${rows.join('')}</div>`;
}
/** Take one nozzle off a doubled slot. @param {number} id @param {string} answer @returns {Promise<void>} */
async function nozzlesFree(id, answer) {
  try {
    const h = state.hotends.find((x) => x.id === id);
    const done = await api('POST', `hotends/${id}/swap`, { old_to: answer, expect: nozzlesExpect(h) });
    await renderNozzles();
    if (answer === 'defective' && repMayReport()) nozzlesOfferAfter(answer, done.old);
    else nozzlesUndoToast(NOZZLES_DISPOSAL[answer][1], id, done.token, renderNozzles);
  } catch (e) { await renderNozzles(); fail(e); }
}

/* ---------- Tool slot of a hotend in the printer (lib/printers/hotend-slot.js) ---------- */
// Printer without a known tool count (one head or unknown model): this many tools to choose from (Klipper toolchanger)
const NOZZLES_MAX_TOOLS_UNKNOWN = 8;
/**
 * Tool slots of the printer of a hotend (from printer/list; without assignment: the only printer).
 * @param {{ printer_id?: number|null }} h
 * @returns {{ index: number, name: string, compartments: number }[]}
 */
function nozzlesToolsOf(h) {
  const p = nozzlesPrinterOf(h);
  return (p && p.tools) || [];
}
/**
 * Printer of a hotend (without assignment: the only printer).
 * @param {{ printer_id?: number|null }} h
 * @returns {Record<string, any>|null} null = unknown, or assigned to a printer out of service
 */
function nozzlesPrinterOf(h) {
  const list = state.printers || [];
  if (h.printer_id) return list.find((x) => x.id === h.printer_id) || null;
  const real = list.filter((x) => !x.empty); // the empty record of an old installation is no second printer
  return real.length === 1 ? real[0] : null;
}
/**
 * Slot of a hotend in the printer as text, e.g. "right · changer slot 2" or "tool 3" (empty without a slot).
 * @param {HotendEntry|AppHotend} h
 * @returns {string}
 */
function nozzlesHotendSlot(h) {
  // a printer with two nozzles: an installed one without a side is asked for, never guessed
  if (h.tool_slot === null || h.tool_slot === undefined) return h.status === 'installed' && nozzlesToolsOf(h).some((w) => w.name === 'links') ? 'Seite fehlt' : '';
  const w = nozzlesToolsOf(h).find((x) => x.index === h.tool_slot);
  const name = !w ? `Werkzeug ${h.tool_slot + 1}` : w.name === 'single' ? 'einziger Kopf' : w.name;
  return `${name}${h.changer ? ` · Wechsler${h.slot_compartment ? ` Fach ${h.slot_compartment}` : ''}` : ''}`;
}
/**
 * Choice "slot in the printer" for editing a hotend: slots of the printer with names per model (H2D/H2C left/right,
 * toolchanger tool 1 … n); for an unknown count further tools to set oneself.
 * @param {{ printer_id?: number|null, tool_slot?: number|null }} rec Hotend
 * @returns {Object<string, string>} tool index → label ('' = no fixed slot)
 */
function nozzlesSlotOptions(rec) {
  // printer out of service: its slots are unknown here, the stored one stays
  if (rec.printer_id && !nozzlesPrinterOf(rec)) return { ...(rec.tool_slot == null ? {} : { [rec.tool_slot]: `Werkzeug ${Number(rec.tool_slot) + 1}` }), '': 'kein fester Platz' };
  const slots = nozzlesToolsOf(rec);
  /** @type {Object<string, string>} */
  const opts = {};
  for (const w of slots) opts[String(w.index)] = w.name === 'single' ? 'einziger Druckkopf (Werkzeug 1)' : `${w.name}${w.compartments ? ' (mit Düsenwechsler)' : ''}`;
  // Toolchanger slots to set oneself only without a known printer or with Klipper (audit run 3, D3-10)
  const p = nozzlesPrinterOf(rec), free = !p || p.iface === 'moonraker';
  if (slots.length <= 1 && free) for (let i = slots.length; i < NOZZLES_MAX_TOOLS_UNKNOWN; i++) opts[String(i)] = `Werkzeug ${i + 1}${i ? ' (Toolchanger)' : ''}`;
  opts[''] = 'kein fester Platz';
  return opts;
}

/**
 * Hotend window: refill "slot in the printer" when the printer changes, and show the "changer" tick with its slot only
 * when the chosen slot has a nozzle changer (otherwise clear on save) – audit run 3, D3-10.
 * @param {ParentNode} root window
 * @returns {void}
 */
function nozzlesWireHotendDialog(root) {
  const slot = /** @type {HTMLSelectElement|null} */ ($('[name="tool_slot"]', root)), printer = /** @type {HTMLSelectElement|null} */ ($('[name="printer_id"]', root));
  if (!slot) return;
  const changer = /** @type {HTMLInputElement} */ ($('[name="changer"]', root)), compartment = /** @type {HTMLInputElement} */ ($('[name="slot_compartment"]', root));
  const stored = { slot: slot.value, changer: changer?.checked, compartment: compartment?.value };
  /** Show tick and slot only for a slot with a changer, otherwise clear. With the printer out of service the stored ones stay. @type {() => void} */
  const visible = () => {
    const rec = { printer_id: printer && printer.value ? Number(printer.value) : null };
    const w = nozzlesToolsOf(rec).find((x) => String(x.index) === slot.value);
    const kept = Boolean(rec.printer_id && !nozzlesPrinterOf(rec) && slot.value && slot.value === stored.slot && stored.changer);
    if (kept) { changer.checked = true; if (compartment && !compartment.value) compartment.value = stored.compartment || ''; }
    const on = kept || Boolean(w && w.compartments);
    for (const el of [changer, compartment]) if (el) /** @type {HTMLElement} */ (el.closest('label')).hidden = !on;
    if (!on && changer) changer.checked = false;
    if (!on && compartment) compartment.value = '';
  };
  if (printer) printer.addEventListener('change', () => {
    const alt = slot.value, opts = nozzlesSlotOptions({ printer_id: printer.value ? Number(printer.value) : null, tool_slot: stored.slot === '' ? null : Number(stored.slot) });
    slot.innerHTML = Object.entries(opts).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('');
    slot.value = Object.hasOwn(opts, alt) ? alt : '';
    visible();
  });
  slot.addEventListener('change', visible);
  visible();
}
/** Load hotends, usage and (with hotend detection) the hotends reported by the printer. @returns {Promise<void>} */
async function nozzlesLoad() {
  const [hotends, usage, reported, doubles] = await Promise.all([api('GET', 'hotends'), api('GET', 'usagestats'),
    feat('hotend_detect') ? api('GET', 'printer/hotends').catch(() => []) : [], api('GET', 'hotends/doubles').catch(() => [])]);
  nozzlesDoubles = doubles;
  [state.hotends, state.usage] = [hotends, usage];
  nozzlesReported = new Map(reported.map((/** @type {{ sn: string }} */ g) => [nozzlesSeriesNorm(g.sn), g]));
}
/** Tiles at the top as filters: key, label, check per hotend. Tapping again removes the filter. */
const NOZZLES_FILTER = /** @type {Array<[string, string, (h: AppHotend) => boolean]>} */ ([
  ['stock', 'im Lager', (h) => h.status === 'stock'],
  ['installed', 'verbaut', (h) => h.status === 'installed'],
  ['old', 'defekt / alt', (h) => h.status === 'defective' || h.status === 'retired'],
]);
/**
 * One number tile as a filter button (active highlighted).
 * @param {string} key
 * @param {string} label
 * @param {number} count
 * @returns {string} HTML
 */
function nozzlesFilterTileHtml(key, label, count) {
  const on = nozzlesUi.filter === key;
  return `<button type="button" class="stat${on ? ' on' : ''}" data-dfilter="${key}" aria-pressed="${on}" title="Nur diese zeigen. Erneut tippen zeigt wieder alle.">` +
    `<b>${count}</b><span>${label}</span></button>`;
}
/**
 * Hotends the list shows: with a tile filter only these (with "defective / old" also without the tick), otherwise usable ones and –
 * with the tick – also defective and retired ones.
 * @returns {AppHotend[]}
 */
function nozzlesVisible() {
  const filter = NOZZLES_FILTER.find(([k]) => k === nozzlesUi.filter);
  if (filter) return state.hotends.filter(filter[2]);
  return state.hotends.filter((h) => nozzlesUi.showOld || h.status === 'stock' || h.status === 'installed');
}
/** Wire up the tile filter: tapping filters, tapping the same tile again shows all again (remembered on this device). @returns {void} */
function nozzlesWireFilter() {
  $$('[data-dfilter]', view).forEach((b) => b.addEventListener('click', () => {
    nozzlesUi.filter = nozzlesUi.filter === b.dataset.dfilter ? '' : b.dataset.dfilter; store.set('nozzlesUi', nozzlesUi);
    $$('[data-dfilter]', view).forEach((x) => {
      const on = x.dataset.dfilter === nozzlesUi.filter;
      x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on));
    });
    nozzlesDraw();
  }));
}
/** "Hotends & nozzles" page: numbers, switch for old ones and the structured list. @returns {Promise<void>} */
async function renderNozzles() {
  routerSetTitle('Düsen & Hotends');
  await nozzlesLoad();
  const all = state.hotends;
  const usable = all.filter((h) => h.status === 'stock' || h.status === 'installed');
  routerSetTopinfo(`${usable.length} nutzbar`);
  view.innerHTML = `
    <div class="btn-row" data-css="margin-bottom:10px">
      ${routeOff('goods-receipt') ? '' : '<a class="btn primary" href="#goods-receipt">+ Ware einbuchen</a>'}
      <button class="btn" id="add-hotend-single">Einzelnes Hotend</button>
    </div>
    <div class="stats-row">${NOZZLES_FILTER.map(([k, label, isMatch]) => nozzlesFilterTileHtml(k, label, all.filter(isMatch).length)).join('')}</div>
    <label class="toggle-line" data-css="margin-bottom:10px"><input type="checkbox" id="d-old"${nozzlesUi.showOld ? ' checked' : ''}> Defekte und ausgemusterte anzeigen</label>
    <div id="nozzles-ask">${nozzlesDoubles.map(nozzlesDoubleHtml).join('')}${nozzlesAskHtml()}</div>${nozzlesBySwitchHtml()}<div id="nozzles-list"></div>
    `;
  nozzlesWireFilter();
  nozzlesWireBySwitch();
  $('#d-old').addEventListener('change', (e) => { nozzlesUi.showOld = /** @type {HTMLInputElement} */ (e.target).checked; store.set('nozzlesUi', nozzlesUi); nozzlesDraw(); });
  $('#add-hotend-single').addEventListener('click', () => formEditRecord('hotends', { status: 'stock', manufacturer: 'BambuLab', purchase_date: today() }, async () => {
    await loadSuggest(); renderNozzles(); }));
  nozzlesWireAsk(view, renderNozzles); nozzlesDraw();
  $$('[data-hfree]', view).forEach((b) => { b.onclick = lockedClick(() => nozzlesFree(Number(b.dataset.hfree), b.dataset.answer)); });
}

/** With several printers the list can be sorted by designation or by printer. @type {() => boolean} */
const nozzlesSeveralPrinters = () => printersReal(state.printers).length > 1;
/** Switch "by designation / by printer" (only with several printers). @returns {string} HTML */
function nozzlesBySwitchHtml() {
  if (!nozzlesSeveralPrinters()) return '';
  const current = nozzlesUi.by === 'printer' ? 'printer' : 'name';
  return `<div class="seg block-seg" role="group" aria-label="Sortierung" data-css="margin-bottom:10px">${[['name', 'nach Bezeichnung'], ['printer', 'nach Drucker']]
    .map(([k, t]) => `<button type="button" data-dby="${k}" class="${current === k ? 'on' : ''}" aria-pressed="${current === k}">${t}</button>`).join('')}</div>`;
}
/** Wire up the switch (remembered on this device). @returns {void} */
function nozzlesWireBySwitch() {
  $$('[data-dby]', view).forEach((b) => b.addEventListener('click', () => {
    nozzlesUi.by = b.dataset.dby; store.set('nozzlesUi', nozzlesUi);
    $$('[data-dby]', view).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    nozzlesDraw();
  }));
}
/** "für <printer>" for a nozzle assigned to a printer, only with several printers. @type {(h: AppHotend) => string} */
function nozzlesAssignedText(h) {
  if (!h.printer_id || !nozzlesSeveralPrinters()) return '';
  return `für ${nozzlesPrinterOf(h)?.name || 'Drucker außer Betrieb'}`;
}
/**
 * Lists of the view "by printer": one per printer, then the nozzles without a printer; empty ones left out.
 * @param {AppHotend[]} list
 * @returns {[string, AppHotend[]][]} heading → nozzles
 */
function nozzlesPrinterLists(list) {
  const known = new Set(state.printers.map((p) => p.id)), none = list.filter((h) => !h.printer_id);
  const listed = state.printers.filter((p) => !p.empty || list.some((h) => h.printer_id === p.id)); // the empty record only with nozzles
  /** @type {[string, AppHotend[]][]} */
  const parts = listed.map((p) => [p.name, list.filter((h) => h.printer_id === p.id)]);
  parts.push(['Drucker außer Betrieb', list.filter((h) => h.printer_id && !known.has(h.printer_id))],
    ['Im Lager, keinem Drucker zugeordnet', none.filter((h) => h.status === 'stock')], ['Ohne Drucker', none.filter((h) => h.status !== 'stock')]);
  return parts.filter(([, own]) => own.length);
}
/** Section of one printer: its nozzles grouped, ordered by size. @param {string} title @param {AppHotend[]} list @returns {string} HTML */
function nozzlesPrinterSectionHtml(title, list) {
  const groups = [...nozzlesGroupHotends(list)].flatMap(([name, byKey]) => [...byKey].map(([key, items]) => ({ name, key, items })));
  groups.sort((a, b) => (a.items[0].size ?? 99) - (b.items[0].size ?? 99) || String(a.name).localeCompare(String(b.name)) || a.key.localeCompare(b.key));
  return `<div class="section-title"><span>${esc(title)}</span></div>${groups.map((g) =>
    nozzlesHotendGroupHtml(`${title}\u0001${g.name}\u0001${g.key}`, g.items, g.name)).join('')}`;
}
/** Section of one designation. @param {string} name @param {Map<string, AppHotend[]>} groups @returns {string} HTML */
function nozzlesNameSectionHtml(name, groups) {
  return `<div class="section-title"><span>${esc(name)}</span></div>${[...groups].map(([key, items]) =>
    nozzlesHotendGroupHtml(`${name}\u0001${key}`, items)).join('')}`;
}
/**
 * Structure: one section per designation, in it one group per size + nozzle material + flow
 * @param {AppHotend[]} list
 * @returns {Map<string, Map<string, AppHotend[]>>} designation → group key → hotends
 */
function nozzlesGroupHotends(list) {
  const byName = new Map();
  for (const h of list) {
    if (!byName.has(h.name)) byName.set(h.name, new Map());
    const key = `${h.size ?? ''}\u0001${h.nozzle_type || ''}\u0001${h.flow || ''}`;
    const m = byName.get(h.name);
    if (!m.has(key)) m.set(key, []);
    m.get(key).push(h);
  }
  return byName;
}
/**
 * Usage row of a hotend (prints, hours, grams, failed prints).
 * @param {AppHotend} h
 * @returns {string} HTML, empty without usage
 */
function nozzlesHotendUsageHtml(h) {
  const u = (state.usage && state.usage.hotends || {})[h.id];
  return u ? `<div class="line2 small">${usageText(u)}</div>` : '';
}
/**
 * "According to printer" row of a hotend with serial number that a printer is currently reporting (runtime = print time according to the printer).
 * @param {AppHotend} h
 * @returns {string} HTML, empty without message
 */
function nozzlesHotendPrinterHtml(h) {
  const g = h.serial ? nozzlesReported.get(nozzlesSeriesNorm(h.serial)) : null;
  if (!g) return '';
  const printer = ((state.printers || []).find((p) => p.id === g.printer_id) || { name: 'Drucker' }).name;
  const runtimeText = g.runtime_h != null ? `${fmtNum(g.runtime_h, 0)} h Laufzeit` : 'erkannt';
  return `<div class="line2 small">${iconHtml('clock')} laut ${esc(printer)}: ${runtimeText}${g.at_head ? ' · gerade am Kopf' : ''}</div>`;
}
/**
 * Row of a single hotend with status select and edit button.
 * @param {AppHotend} h
 * @returns {string} HTML
 */
function nozzlesHotendItemHtml(h) {
  return `
            <div class="item">
              <span class="grow">
                <div class="line1">${pill(h.status, HOTEND_STATUS)} <span class="price">${fmtItemPrice(h.price)}</span></div>
                <div class="line2">${esc([...(h.status === 'installed' ? [nozzlesPrinterOf(h)?.name, nozzlesHotendSlot(h)] : [nozzlesAssignedText(h)]),
                  fmtDate(h.purchase_date), h.location, h.shop, h.serial ? `SN ${h.serial}` : '', h.notes].filter(Boolean).join(' · '))}</div>
                ${nozzlesHotendUsageHtml(h)}${nozzlesHotendPrinterHtml(h)}${nozzlesSwapButtonHtml(h)}
              </span>
              <select class="hstatus" aria-label="Stand des Hotends" data-id="${h.id}"
        data-css="width:auto;min-height:34px">${Object.entries(HOTEND_STATUS).map(([k, l]) => `<option value="${k}"${k === h.status
                ? ' selected' : ''}>${l}</option>`).join('')}</select>
              <button class="icon-btn" data-hedit="${h.id}" aria-label="Bearbeiten">${ICON.edit}</button>
            </div>`;
}
/** "2 verbaut: H2D links, P3C" for a group (the side on a printer with two nozzles), empty without installed ones. @param {AppHotend[]} items @returns {string} */
function nozzlesBuiltText(items) {
  const built = items.filter((h) => h.status === 'installed');
  /** Printer and, with several nozzles, where this one sits. @param {AppHotend} h */
  const where = (h) => [nozzlesPrinterOf(h)?.name, nozzlesToolsOf(h).some((w) => w.name === 'links') ? nozzlesHotendSlot(h).split(' · ')[0] : ''].filter(Boolean).join(' ');
  const names = [...new Set(built.map(where).filter(Boolean))];
  return built.length ? `${built.length} verbaut${names.length ? `: ${names.join(', ')}` : ''}` : '';
}
/** A designation and a property compared without case, blanks, hyphens and with a decimal point. @type {(text: unknown) => string} */
const nozzlesPlain = (text) => String(text || '').toLowerCase().replace(/[\s-]/g, '').replace(/,/g, '.');
/**
 * Second line of a group: only what neither the designation (heading of the section) nor the title (the size) already says.
 * @param {AppHotend} f one hotend of the group
 * @param {string} name designation where the line itself has to name it, otherwise ''
 * @param {string} built "2 verbaut: …"
 * @returns {string}
 */
function nozzlesGroupSub(f, name, built) {
  const rest = [f.nozzle_type, f.flow].filter((part) => part && !nozzlesPlain(f.name).includes(nozzlesPlain(part)));
  // the size in the designation repeats the title of the line
  const size = f.size != null ? new RegExp(`\\s*${String(f.size).replace('.', '[.,]')}\\s*mm`, 'i') : null;
  return [size ? name.replace(size, '').trim() : name, ...rest, built].filter(Boolean).join(' · ');
}
/**
 * Expandable group of identical hotends (size, nozzle material, flow).
 * @param {string} gid key under which "open" is remembered
 * @param {AppHotend[]} items
 * @param {string} [name] designation, where the section does not already say it
 * @returns {string} HTML
 */
function nozzlesHotendGroupHtml(gid, items, name = '') {
  const f = items[0];
  const isOpen = !!nozzlesUi.open[gid];
  const inStock = items.filter((h) => h.status === 'stock').length;
  const sub = nozzlesGroupSub(f, name, nozzlesBuiltText(items));
  return `
        <div class="card group">
          <button class="group-head" data-gid="${esc(gid)}">
            <span class="grow"><div class="name">${f.size != null ? esc(fmtNum(f.size, 2)) + ' mm' : 'ohne Größe'}</div><div class="sub">${esc(sub)}</div></span>
            <span class="count${inStock ? '' : ' zero'}">${inStock} im Lager</span>
          </button>
          ${isOpen ? `<div class="items">${items.map(nozzlesHotendItemHtml).join('')}</div>` : ''}
        </div>`;
}
/**
 * Expand/collapse, status change and edit in the hotend list.
 * @param {HTMLElement} box box #nozzles-list
 * @returns {void}
 */
function nozzlesWire(box) {
  $$('.group-head', box).forEach((b) => b.addEventListener('click', () => {
    const g = b.dataset.gid;
    if (nozzlesUi.open[g]) delete nozzlesUi.open[g]; else nozzlesUi.open[g] = true;
    store.set('nozzlesUi', nozzlesUi); nozzlesDraw();
  }));
  /** @type {HTMLInputElement[]} */ ($$('.hstatus', box)).forEach((s) => s.addEventListener('change', async () => {
    try { await nozzlesSetStatus(state.hotends.find((x) => x.id === Number(s.dataset.id)), s.value); } catch (e) { fail(e); nozzlesDraw(); }
  }));
  nozzlesWireSwap(box, renderNozzles);
  $$('[data-hedit]', box).forEach((b) => b.addEventListener('click', () => {
    const h = state.hotends.find((x) => x.id === Number(b.dataset.hedit));
    formEditRecord('hotends', h, async () => {
      await loadSuggest();
      renderNozzles();
    });
  }));
}
/** Redraw the hotend/nozzle list (defective ones only with the "show" tick). @returns {void} */
function nozzlesDraw() {
  const box = $('#nozzles-list');
  const list = nozzlesVisible();
  if (!list.length) { box.innerHTML = `<div class="empty">${state.hotends.length ? 'Nichts anzuzeigen.' : 'Noch keine Hotends erfasst.'}</div>`; return; }
  box.innerHTML = nozzlesUi.by === 'printer' && nozzlesSeveralPrinters()
    ? nozzlesPrinterLists(list).map(([title, own]) => nozzlesPrinterSectionHtml(title, own)).join('')
    : [...nozzlesGroupHotends(list)].map(([name, groups]) => nozzlesNameSectionHtml(name, groups)).join('');
  nozzlesWire(box);
}
