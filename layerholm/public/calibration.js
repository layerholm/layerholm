'use strict';
/* Layerholm – calibration values (calibration page): K value, flow, temperatures per spool or filament type and nozzle.
   Above: the data types and small helpers (prefix wb… = workbench pages) for calibration.js, small-parts.js,
   humidity.js, labels.js, print-wishes.js and sort-page.js. */
// Prefix: calib (calibration) – global names of this file are called calib… or CALIB_… (tools/global-names.mjs checks this)

/**
 * A calibration entry (per spool or filament type, per nozzle) from GET calib.
 * @typedef {object} WbCalibEntry
 * @property {number} [id]
 * @property {string} [nozzle]  e.g. a 0.4 hardened nozzle, empty = all nozzles
 * @property {number|null} [k]
 * @property {number|null} [flow]
 * @property {number|null} [temp]
 * @property {number|null} [bed]
 * @property {number|null} [speed]
 * @property {string} [note]
 * @property {string} [updated_at]
 * @property {string} [scope]  only in the dialog: 'this spool' / 'variety'
 * @property {'spool'|'variety'} [kind]  only in the overview
 * @property {string} [label]  only in the overview: variety
 * @property {number} [cap_no]
 * @property {number} [spool_id]
 */
/**
 * Response of GET calib?spool=… for the calibration dialog.
 * @typedef {object} WbCalibInfo
 * @property {string} label
 * @property {WbCalibEntry[]} spool
 * @property {WbCalibEntry[]} variety
 * @property {{ k?: number, flow?: number, temp?: number, bed?: number, raw?: { k?: string, flow?: string, temp?: string, bed?: string } }} [sheet]
 * @property {{ printer: string, unit: string, slot: number, k: number, cali_idx?: number }|null} [live]  K value the printer currently reports
 */
/**
 * Small part from GET parts.
 * @typedef {object} WbPart
 * @property {number} id
 * @property {string} name
 * @property {string} [category]
 * @property {string} [location]
 * @property {string} [note]
 * @property {string} unit
 * @property {number} stock
 * @property {number|null} [min]
 * @property {number|null} [price]
 * @property {string} [url]
 * @property {boolean} [low]  below the minimum quantity
 */
/**
 * Cost item of the small-parts category that can be taken into the stock.
 * @typedef {{ id: number, description?: string, date: string, shop?: string, price: number, part_name?: string }} WbExpense
 */
/**
 * Response of GET parts.
 * @typedef {{ items: WbPart[], categories: string[], bought?: WbExpense[] }} WbPartsData
 */
/**
 * Row of the parts list of a model.
 * @typedef {{ part_id: number|string, qty: number, name?: string, stock?: number, unit?: string }} WbBomItem
 */
/**
 * Hygrometer from GET humidity.
 * @typedef {object} WbHumiditySensor
 * @property {string} location
 * @property {string} entity
 * @property {number|null} rh
 * @property {number|null} [temp]
 * @property {number|null} [max_rh]
 * @property {string} [at]
 * @property {string} [error]
 * @property {Array<{ day: string, rh: number, max: number }>} [week]
 */
/**
 * Printable entry of the labels page (spool, slot or small part).
 * @typedef {{ id: number|string, title: string, sub: string, color?: string, spool?: Spool,
 *   place?: { location?: string, ams_unit_id?: number } }} WbLabelItem
 */
/**
 * Printed QR lid (GET caps/info).
 * @typedef {{ no: number, heat?: boolean, spool?: string }} WbPrintedCap
 */
/**
 * Printed compartment sign (GET labels/printed), mount = readable mount type.
 * @typedef {{ code: string, mount: string, location?: string, printed_at: string }} WbPrintedCompartment
 */
/**
 * Model of the library (only the fields used here).
 * @typedef {{ id: number, name: string, thumb?: boolean, folder?: string }} WbLibModel
 */
/**
 * Print wish from GET wishes.
 * @typedef {object} WbWish
 * @property {number} id
 * @property {number} [user_id] account that created the wish
 * @property {string|null} [color_hex] color code of the wished color
 * @property {string|null} [wanted_by] date wished by the guest (ISO date)
 * @property {string|null} [appointment_by] who proposed the pickup date
 * @property {string|null} [appointment_state] proposed or confirmed
 * @property {Array<{ color: string|null, hex: string|null }>} [more_colors] more colors (multicolor printing)
 * @property {{ in_stock: boolean, suggestions: Array<{ maker: string, name: string, material: string, hex: string }> }|null} [color_suggestion] workshop only
 * @property {string} title
 * @property {number} qty
 * @property {string} status
 * @property {string} status_label
 * @property {string} created_at
 * @property {string} [user_name]
 * @property {string} [material]
 * @property {string} [color]
 * @property {string} [link]
 * @property {string} [note]
 * @property {string} [answer]
 * @property {number} [model_id]
 * @property {WbLibModel} [model]
 * @property {string} [file_name]
 * @property {number} [file_size]
 * @property {string} [file_state]  checking, clean, found, error, unchecked (old data: the German words)
 * @property {string} [file_note]
 * @property {number|null} [link_id] came in through the former wish link without an account
 * @property {number|null} [user_id] account of the wisher (null = deleted guest or old wish link)
 * @property {string|null} [photo] photo for the wish (without EXIF)
 * @property {number|null} [project_id] accepted as a project
 * @property {number|null} [planned_id] entry in the queue (after "accept")
 * @property {{ text: string, due_date: string|null, reprint_open?: boolean }|null} [state] state of the project
 * @property {{ prints: number, amount: number }|null} [costs] prints and costs in the wish's project (workshop only)
 * @property {string|null} [purpose] intended use (lib/inventory/material-help.js)
 * @property {string|null} [purpose_text] intended use as text
 * @property {string|null} [guest_reply] the guest's answer to the follow-up question (answer)
 * @property {number|null} [seen] 1 = changed wish already seen (does not count in the red number)
 * @property {WbWishMessage[]} [messages] history (lib/guests/wish-history.js)
 * @property {number} [unread_messages] unread messages of the guest
 * @property {string|null} [gateway_ref] number of the wish in the guest gateway (empty: not a gateway guest)
 * @property {Array<{ id: number|null, qty: number, material: string|null, color: string|null, color_hex: string|null, done_qty: number,
 *   reprint: boolean, given_up: number }>} [parts] parts list (lib/guests/wish-parts.js)
 * @property {'updated'|'already_printed'|null} [project_material] only in the response to POST wishes/<id>/parts: what happened in the project
 * @property {string} [seen_mark] state the card shows; a decision sends it back (lib/guests/wish-seen.js)
 * @property {string} [parts_mark] the same for the parts list
 * @property {'blocked'|'expired'|null} [guest_access] why the guest cannot read at the moment
 * @property {Array<{ id: number, message_id: number|null, type: string, width: number|null, height: number|null, size: number, status: string, reason: string|null }>} [images]
 * Guests' photos (only with the feature "guest_gateway_photos")
 * @property {string|null} [guest_hint] 'answer', 'changed', 'both' or 'late' (changed too late) – the guest has answered or changed since the last edit
 */
/**
 * Message in the history of a wish; unread = message from the guest that the workshop has not read yet.
 * @typedef {{ id?: number, sender: string, name: string, text: string, created_at: string, unread?: boolean, kind?: string }} WbWishMessage
 */
/**
 * Material selection for wishes from GET wishes/options.
 * @typedef {{ materials: Array<{ material: string, colors: Array<{ color: string, hex?: string|null }>, help?: string|null }>,
 *   purposes?: Array<{ key: string, text: string, materials: string[], fitting?: string[], others?: string[], recommended?: string|null,
 *   none_fitting?: boolean }>, guests?: Array<{ id: number, name: string }> }} WbWishOptions
 */
/**
 * Variety page from GET sorte/<id>.
 * @typedef {{ id: number, label: string, color_hex?: string, spools: Spool[], calib: WbCalibEntry[], on_list?: boolean, url: string }} WbVariety
 */

/**
 * Formatted number; missing value as „–“.
 * @param {number|string|null|undefined} v
 * @param {number} [d=2] decimal places
 * @returns {string}
 */
const calibNum = (v, d = 2) => (v === null || v === undefined || v === '' ? '–' : fmtNum(v, d));

// traffic-light colors, as the other pages also use them
const CALIB_COLOR_BAD = '#e03131';
const CALIB_COLOR_WARN = '#f08c00';
const CALIB_COLOR_GOOD = '#2f9e44';
// Wait until the old modal is closed before the next one opens
const CALIB_MODAL_SWITCH_MS = 50;

/**
 * Looks up a record by id; the id mostly comes as text from a data attribute.
 * @template {{ id: number }} T
 * @param {T[]} list
 * @param {number|string} id
 * @returns {T|undefined}
 */
const calibFindById = (list, id) => list.find((x) => x.id === Number(id));
/** Quantity without decimals, half pieces (e.g. meters) with one. @param {number} n @returns {string} */
const calibFmtCount = (n) => fmtNum(n, n % 1 ? 1 : 0);
/** Name for the "same part?" comparison: case-insensitive and without double spaces. @param {string|null|undefined} name @returns {string} */
const calibNormName = (name) => String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Loads the data of a page. If that fails, the error message is shown instead of the page.
 * @param {() => Promise<any>} load
 * @returns {Promise<any|null>} the data or null after an error
 */
async function calibLoadPage(load) {
  try { return await load(); } catch (e) {
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return null;
  }
}

/* ================= Calibration values ================= */
/** @type {Object<string, [string, number]>} key → [label, decimal places] */
const CALIB_LABELS = { k: ['K-Wert / Pressure Advance', 3], flow: ['Flow-Ratio', 3], temp: ['Düse °C', 0], bed: ['Bett °C', 0], speed: ['max. Volumen mm³/s', 1] };
// These values do not depend on the nozzle and stay as a suggestion when the nozzle is changed
const CALIB_NOZZLE_INDEPENDENT = ['temp', 'bed'];
// Most common nozzle when nothing is given
const CALIB_DEFAULT_NOZZLE = '0,4';

/**
 * Calibration values as one summary line (K value and flow ratio).
 * @param {WbCalibEntry} calib
 * @returns {string} HTML
 */
const calibLine = (calib) => Object.entries(CALIB_LABELS)
  .filter(([key]) => calib[key] != null)
  .map(([key, [label, decimals]]) => `${label}: <b>${calibNum(calib[key], decimals)}</b>`)
  .join(' · ') || '<span class="muted">keine Werte</span>';

/**
 * Nozzle from its stored text (diameter with decimal comma plus an optional hardened-type word) → { d, t }; 0.4 when nothing is given.
 * @param {string|null|undefined} nozzleText
 * @returns {{ d: string, t: string }}
 */
const calibNoz = (nozzleText) => {
  const match = String(nozzleText || '').trim().match(/^(\d[.,]\d{1,2})\s*(?:mm)?\s*(.*)$/i);
  if (match) return { d: match[1].replace('.', ','), t: match[2] };
  if (nozzleText) return { d: '', t: String(nozzleText) };
  return { d: CALIB_DEFAULT_NOZZLE, t: '' };
};

/**
 * Profile of the filament type: calibration values per nozzle as a short list.
 * @param {{id:number}|null} spool
 * @returns {Promise<string>} HTML
 */
async function calibSortHtml(spool) {
  if (!spool || !spool.id) return '';
  let calib;
  // The profile also works without calibration values – then the area stays empty
  try { calib = await api('GET', `calib?spool=${spool.id}`); } catch { return ''; }
  const entries = calib.variety.slice().sort((a, b) => String(a.nozzle || '').localeCompare(String(b.nozzle || '')));
  if (!entries.length) return '<div class="small muted">Noch keine. Trag je Düse ein, was du im Slicer kalibriert hast.</div>';
  return entries.map((x) => `<div class="small">Düse <b>${esc(x.nozzle || 'alle')}</b>: ${calibLine(x)}</div>`).join('');
}

/**
 * Prefill of the form; priority: spool over variety over data sheet.
 * @param {WbCalibInfo} calib
 * @param {{ kind?: 'variety'|'spool' }} opts
 * @returns {WbCalibEntry}
 */
function calibPrefill(calib, opts) {
  const sheet = calib.sheet || {};
  const hasSheetValues = sheet.k != null || sheet.flow != null || sheet.temp != null;
  const fromSheet = hasSheetValues ? { k: sheet.k, flow: sheet.flow, temp: sheet.temp, bed: sheet.bed } : {};
  const fromSpool = opts.kind === 'variety' ? {} : calib.spool[0] || {};
  return { ...fromSheet, ...(calib.variety[0] || {}), ...fromSpool };
}

/**
 * Note with the K value the printer reports for the slot, including an adopt button.
 * @param {{ printer: string, unit: string, slot: number, k: number, cali_idx?: number }|null|undefined} live
 * @returns {string} HTML
 */
function calibLiveHtml(live) {
  if (!live) return '';
  const source = live.cali_idx != null && live.cali_idx >= 0 ? ' (gespeicherte Kalibrierung)' : ' (Standardwert)';
  return `<div class="info-box small" data-css="display:flex;gap:8px;align-items:center;margin-bottom:8px"><span class="grow">${iconHtml('printer')} <b>${
    esc(live.printer)}</b> meldet für ${esc(
    live.unit)} Fach ${live.slot}: <b>K = ${calibNum(live.k, 3)}</b>${source}</span><button type="button" class="btn sm" id="cal-live">Übernehmen</button></div>`;
}

/**
 * Note on values from the profile of the filament type.
 * @param {{ raw?: { k?: string, flow?: string, temp?: string, bed?: string } }} sheet
 * @returns {string} HTML
 */
function calibSheetHintHtml(sheet) {
  const raw = sheet.raw;
  if (!raw || !(raw.k || raw.flow || raw.temp || raw.bed)) return '';
  const values = [raw.k && `K ${esc(varietyDecimalDe(raw.k))}`, raw.flow && `Flow ${esc(varietyDecimalDe(raw.flow))}`,
    raw.temp && `Düse ${esc(raw.temp)}`, raw.bed && `Bett ${esc(raw.bed)}`].filter(Boolean).join(' · ');
  return `<p class="small muted" data-css="margin:0 0 8px">Aus dem Steckbrief der Sorte: ${values}. „Alle Rollen dieser Sorte“ ohne Düse speichert auch dorthin.</p>`;
}

/**
 * Existing entry in the dialog, with a delete button.
 * @param {WbCalibEntry} entry
 * @returns {string} HTML
 */
function calibEntryHtml(entry) {
  const nozzle = entry.nozzle ? ` · Düse ${esc(entry.nozzle)}` : '';
  const note = entry.note ? `<br>${esc(entry.note)}` : '';
  return `<div class="item"><span class="grow"><b>${esc(entry.scope)}${nozzle}</b><div class="line2">${calibLine(entry)}${note}</div><div class="line2 muted">${fmtDate(
    entry.updated_at.slice(0, 10))}</div></span><button type="button" class="icon-btn" data-caldel="${entry.id}" aria-label="Löschen">${ICON.trash}</button></div>`;
}

/**
 * Existing entries or a hint what to enter.
 * @param {WbCalibEntry[]} entries
 * @returns {string} HTML
 */
function calibEntriesHtml(entries) {
  if (!entries.length) return `<p class="muted small" data-css="margin-top:0">Noch keine Werte. Trag ein, was du im Slicer kalibriert hast (z. B. Flow Dynamics /
    Pressure Advance, Flow-Ratio). Beim nächsten Mal steht es hier, auch bei jeder neuen Rolle derselben Sorte.</p>`;
  return `<div class="card" data-css="margin-bottom:10px">${entries.map(calibEntryHtml).join('')}</div>`;
}

/**
 * Form: scope, nozzle and values, prefilled.
 * @param {WbCalibInfo} calib
 * @param {WbCalibEntry} pre prefill
 * @param {{ kind?: 'variety'|'spool' }} opts
 * @returns {string} HTML
 */
function calibFormHtml(calib, pre, opts) {
  const nozzle = calibNoz(pre.nozzle);
  const spoolSelected = calib.spool.length && opts.kind !== 'variety' ? ' selected' : '';
  const sizeOptions = [...FORM_NOZZLE_SIZES.map((x) => x.replace('.', ',')), '']
    .map((v) => `<option value="${v}"${nozzle.d === v ? ' selected' : ''}>${v ? `${v} mm` : 'alle / egal'}</option>`).join('')
    + formKeptOption(nozzle.d, [...FORM_NOZZLE_SIZES.map((x) => x.replace('.', ',')), ''], `${nozzle.d} mm`);
  const valueFields = Object.entries(CALIB_LABELS).map(([key, [label]]) => `<label class="field">${label}<input name="${key}" inputmode="decimal"
    value="${varietyDecimalDe(pre[key])}"></label>`).join('');
  return `<div class="form-grid">
        <label class="field">Gilt für<select name="kind"><option value="variety">alle Rollen dieser Sorte</option><option value="spool"${spoolSelected}>nur diese ` +
          `Rolle</option></select></label>
        <label class="field">Düse<select name="nozzle_d">${sizeOptions}</select></label>
        <label class="field">Art <small class="muted">(optional)</small><input name="nozzle_t" value="${esc(
          nozzle.t)}" placeholder="z. B. gehärtet, High-Flow" list="cal-noz-t"><datalist id="cal-noz-t"><option value="gehärtet"><option value="High-Flow">` +
            `<option value="Edelstahl"></datalist></label>
        <input type="hidden" name="nozzle" value="${esc(pre.nozzle || '')}">
        ${valueFields}
        <label class="field full">Notiz<input name="note" value="${esc(pre.note || '')}" placeholder="z. B. Textured PEI, 0,2 mm Schicht"></label>
      </div>`;
}

/**
 * Nozzle changed: values of this nozzle (if already entered) into the form.
 * @param {WbCalibEntry[]} entries
 * @param {WbCalibEntry} pre prefill
 * @returns {void}
 */
function calibFillForNozzle(entries, pre) {
  const form = formEl('#modal form');
  if (!form) return;
  const wanted = [form.nozzle_d.value, form.nozzle_t.value.trim()].filter(Boolean).join(' ').toLowerCase();
  const kind = form.kind.value;
  const sameNozzle = (entry) => String(entry.nozzle || '').toLowerCase() === wanted;
  const kindOf = (entry) => (entry.scope === 'Sorte' ? 'variety' : 'spool');
  const hit = entries.find((entry) => kindOf(entry) === kind && sameNozzle(entry)) || entries.find(sameNozzle);
  const show = (v) => (v == null ? '' : String(v).replace('.', ','));
  for (const key of [...Object.keys(CALIB_LABELS), 'note']) {
    if (!form[key]) continue;
    // without an entry for this nozzle: K, flow and volume empty, temperatures stay as a suggestion
    if (hit) form[key].value = show(hit[key]);
    else form[key].value = CALIB_NOZZLE_INDEPENDENT.includes(key) ? show(pre[key]) : '';
  }
}

/** Delete an entry after confirmation and reopen the dialog. @param {{ id: number }} spool @param {number|string} entryId @returns {Promise<void>} */
async function calibDeleteEntry(spool, entryId) {
  if (!confirm('Diesen Eintrag löschen? Das geht nicht rückgängig.')) return;
  const close = formOwnWindow();
  try {
    await api('DELETE', `calib/${entryId}`);
    if (close()) calibDialog(spool);
  } catch (e) { fail(e); }
}

/**
 * Wire up nozzle change, adopt and delete in the calibration dialog.
 * @param {{ id: number }} spool
 * @param {WbCalibInfo} calib
 * @param {WbCalibEntry[]} entries
 * @param {WbCalibEntry} pre
 * @returns {void}
 */
function calibWireDialog(spool, calib, entries, pre) {
  ['nozzle_d', 'nozzle_t', 'kind'].forEach((name) => $(`#modal [name="${name}"]`)?.addEventListener('change', () => calibFillForNozzle(entries, pre)));
  $('#cal-live')?.addEventListener('click', () => {
    const input = inputEl('#modal [name="k"]');
    if (!input) return;
    input.value = String(calib.live.k).replace('.', ',');
    input.focus();
  });
  $$('#modal [data-caldel]').forEach((button) => button.addEventListener('click', lockedClick(() => calibDeleteEntry(spool, button.dataset.caldel))));
}

/** The values saved for this scope and nozzle, as text. @param {any[]} list @param {string} kind @param {string} nozzle @returns {string} */
const calibStored = (list, kind, nozzle) => {
  const e = list.find((x) => x.kind === kind && String(x.nozzle || '').toLowerCase() === nozzle.toLowerCase());
  return JSON.stringify(e ? [e.k, e.flow, e.temp, e.bed, e.speed, e.note] : null);
};
/** Saving replaces the entry of this scope and nozzle: ask if it changed since the window opened. @returns {Promise<boolean>} true = save */
async function calibEntryFree(spool, entries, kind, nozzle) {
  const stored = calibStored(entries, kind, nozzle);
  const now = await api('GET', `calib?spool=${spool.id}`).then((c) => calibStored([...c.spool, ...c.variety], kind, nozzle), () => stored);
  return now === stored || formChangesConfirm(['• Die Kalibrierung für diese Düse']);
}
/**
 * Dialog „Kalibrierung“ of a spool or its variety.
 * @param {{id:number}} spool
 * @param {(() => void)|null} [after] after saving
 * @param {{kind?:'variety'|'spool'}} [opts]
 * @returns {Promise<void>}
 */
async function calibDialog(spool, after = null, opts = {}) {
  let calib;
  try { calib = await api('GET', `calib?spool=${spool.id}`); } catch (e) {
    fail(e);
    return;
  }
  const entries = [...calib.spool.map((x) => ({ ...x, scope: 'diese Rolle' })), ...calib.variety.map((x) => ({ ...x, scope: 'Sorte' }))];
  const pre = calibPrefill(calib, opts);
  formOpenModal({ title: `Kalibrierung: ${calib.label}`, submitLabel: 'Speichern',
    body: `${calibLiveHtml(calib.live)}
      ${calibSheetHintHtml(calib.sheet || {})}
      ${calibEntriesHtml(entries)}
      ${calibFormHtml(calib, pre, opts)}`,
    /** Save the spool's calibration values (nozzle composed from diameter and type). @returns {Promise<boolean|void>} */
    async onSubmit(d) {
      const nozzle = [d.nozzle_d, String(d.nozzle_t || '').trim()].filter(Boolean).join(' ');
      delete d.nozzle_d; delete d.nozzle_t;
      if (!await calibEntryFree(spool, entries, d.kind, nozzle)) return false;
      await api('PUT', 'calib', { ...d, nozzle, spool_id: spool.id }); toast('Kalibrierung gespeichert');
      if (typeof after === 'function') after();
    } });
  calibWireDialog(spool, calib, entries, pre);
}

/**
 * Entry of the overview page; for spool values with a button to the spool.
 * @param {WbCalibEntry} c
 * @returns {string} HTML
 */
function calibOverviewEntryHtml(c) {
  const scope = legacyValue('calibKind', c.kind) === 'spool' ? `Rolle${c.cap_no ? ` (Deckel ${esc(c.cap_no)})` : ''}` : 'Sorte';
  const nozzle = c.nozzle ? ` · Düse ${esc(c.nozzle)}` : '';
  const note = c.note ? ` · ${esc(c.note)}` : '';
  const spoolButton = c.spool_id ? `<button type="button" class="btn sm" data-calspool="${c.spool_id}">Rolle</button>` : '';
  return `<div class="item"><span class="grow"><b>${scope}${nozzle}</b><div class="line2">${calibLine(c)}${note}</div></span>${spoolButton}</div>`;
}

/**
 * Overview grouped by filament type.
 * @param {WbCalibEntry[]} items
 * @returns {string} HTML
 */
function calibGroupsHtml(items) {
  const groups = {};
  for (const c of items) (groups[c.label] = groups[c.label] || []).push(c);
  if (!Object.keys(groups).length) return '<div class="empty">Noch keine Kalibrierwerte. Trag sie in der Rollenkarte über Kalibrierung ein.</div>';
  return Object.entries(groups)
    .map(([label, entries]) => `<div class="section-title"><span>${esc(label)}</span></div><div class="card">${entries.map(calibOverviewEntryHtml).join('')}</div>`)
    .join('');
}

/** Calibration values page: all entries by filament type. @returns {Promise<void>} */
async function renderCalibration() {
  routerSetTitle('Kalibrierwerte');
  const data = await calibLoadPage(() => api('GET', 'calib'));
  if (!data) return;
  routerSetTopinfo(`${data.items.length} ${plural(data.items.length, 'Eintrag', 'Einträge')}`);
  view.innerHTML = `<p class="muted small" data-css="margin:0 2px 10px">Kalibrierte Werte je Sorte (gelten für jede Rolle dieser Sorte) oder je Rolle, jeweils je
    Düse. Eintragen über <b>${iconHtml('clipboard')} Steckbrief & Mindestbestand</b> (Lager, Sorte aufklappen) oder in der Rollenkarte über <b>${
      iconHtml('target')} Kalibrierung</b>.</p>
    ${calibGroupsHtml(data.items)}`;
  $$('[data-calspool]').forEach((button) => button.addEventListener('click', async () => {
    try { cardShow(await api('GET', `spools/${button.dataset.calspool}`)); } catch (e) { fail(e); }
  }));
}
ROUTES.calibration = renderCalibration;
