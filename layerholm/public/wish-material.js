'use strict';
/* Layerholm – parts list of an accepted print wish: the "change parts" button on the wish card (server: lib/guests/wish-material.js), the list on the card
   and "printed" per row. Same choice as in the wish dialog (material and color from stock, "other …" as free text);
   the guest sees the change on their wish page. */
// Prefix: wm – global names in this file are called wm… or WM_… (checked by tools/global-names.mjs)

/** Longest note for the guest (server: NOTE_MAX in lib/guests/wish-material.js) */
const WM_NOTE_MAX = 500;
/** Longest material text (server: MAX_MATERIAL in lib/guests/wish-guest.js) */
const WM_MATERIAL_MAX = 30;
/** Most rows and largest total (server: PARTS_MAX and TOTAL_MAX in lib/guests/wish-parts.js) */
const WM_ROWS_MAX = 10;
const WM_TOTAL_MAX = 99;

/**
 * "Change parts" button: for an accepted or printed wish (before that the guest edits it themselves, after pickup it is over).
 * @param {WbWish} w
 * @returns {string} HTML
 */
const wmButtonHtml = (w) => (w.status === 'accepted' || w.status === 'printed' ? `<button type="button" class="btn sm" data-wmat="${w.id}">Teile ändern</button>` : '');

/**
 * One row as a sentence: "2× PLA Red".
 * @param {{ qty: number, material: string|null, color: string|null }} r
 * @returns {string}
 */
const wmRowText = (r) => `${r.qty}× ${[r.material, r.color].filter(Boolean).join(' ') || 'nicht festgelegt'}`;

/**
 * State of a row in words.
 * @param {{ qty: number, done_qty: number, given_up?: number }} r
 * @returns {string}
 */
function wmRowState(r) {
  if (r.given_up) return `${r.done_qty} von ${r.qty} gedruckt, ${r.given_up} nicht nachgedruckt`;
  if (r.done_qty >= r.qty) return 'gedruckt';
  return r.done_qty > 0 ? `${r.done_qty} von ${r.qty} gedruckt` : 'offen';
}

/** Accepted, but nothing is printed: every piece was given up. @param {WbWish} w @returns {boolean} */
const wmNothingPrinted = (w) => w.status === 'accepted' && (w.parts || []).some((r) => r.given_up) && (w.parts || []).every((r) => r.done_qty <= 0);

/**
 * Parts list on the card (from two rows, or one with pieces nobody prints again): per row quantity, material, color, status;
 * the workshop ticks off open rows with "printed" (only when accepted).
 * Above it the workshop reads that the guest cannot read anything right now.
 * @param {WbWish} w
 * @param {boolean} admin
 * @returns {string} HTML
 */
function wmListHtml(w, admin) {
  const parts = w.parts || [];
  const blocked = admin && w.guest_access && !wishGuestRemove(w) ? `<div class="notice warn small">${WM_ACCESS_TEXT[w.guest_access]}</div>` : '';
  const nothingToList = parts.length < 2 && !parts.some((r) => r.given_up);
  if (nothingToList || !['accepted', 'printed', 'collected'].includes(w.status)) return blocked;
  const lines = parts.map((r) => {
    const mark = admin && w.status === 'accepted' && r.done_qty < r.qty && r.id !== null
      ? ` <button type="button" class="btn sm" data-wmark="${w.id}" data-wmrow="${r.id}" data-parts="${esc(w.parts_mark)}">Gedruckt</button>` : '';
    const swatch = r.color_hex ? `${dot('', 'sm', r.color_hex)} ` : '';
    const later = r.reprint ? ' <span class="small muted">(Nachdruck)</span>' : '';
    return `<li class="${r.done_qty >= r.qty ? 'wm-done' : ''}">${swatch}${esc(wmRowText(r))} · <b>${esc(wmRowState(r))}</b>${later}${mark}</li>`;
  }).join('');
  const empty = wmNothingPrinted(w) ? `<div class="notice warn small">Nichts ist gedruckt.${admin ? ' Plane den Wunsch neu ein oder lehne ihn ab.' : ''}</div>` : '';
  return blocked + empty + `<div class="line2 wm-parts"><b>Teile</b><ul>${lines}</ul></div>`;
}

/**
 * Notes below the rows: what the guest sees, what happens in the project, what stays.
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wmHintHtml(w) {
  const lines = [w.gateway_ref && !wishGuestRemove(w) ? 'Der Gast liest auf seiner Wunschseite die Liste und was du geändert hast, mit Datum und Notiz.' : '',
    w.status === 'printed' ? 'Eine neue offene Zeile (Nachdruck) setzt den Wunsch wieder auf „angenommen“.' : '',
    w.project_id ? 'Das Projekt zum Wunsch zieht mit, solange dort noch nichts gedruckt ist.' : '',
    (w.more_colors || []).length ? 'Weitere Farben des Wunschs bleiben, wie sie sind.' : ''].filter(Boolean);
  return lines.map((z) => `<p class="small muted" data-css="margin:6px 0 0">${esc(z)}</p>`).join('');
}

/**
 * One dialog row: quantity, material, color, free field for "other …", "printed" checkbox, "split" and "remove" buttons.
 * @param {{ id: number|null, qty: number, material: string|null, color: string|null, color_hex: string|null, done_qty: number }} r
 * @param {WbWishOptions} options
 * @returns {string} HTML
 */
function wmRowHtml(r, options) {
  const known = options.materials.some((m) => m.material === r.material);
  const choice = r.material ? (known ? r.material : WISH_OTHER_MATERIAL) : '';
  const state = r.done_qty > 0 && r.done_qty < r.qty ? ` (${r.done_qty} von ${r.qty})` : '';
  return `<div class="wm-row" data-wmrow-id="${r.id ?? ''}" data-hex="${esc(r.color_hex || '')}"
     data-color-before="${esc(r.color || '')}" data-material-before="${esc(r.material || '')}">
    <label class="field">Anzahl<input class="wm-qty" inputmode="numeric" maxlength="2" value="${r.qty}"></label>
    <label class="field">Material<select class="wm-mat">${wishMaterialOptionsHtml(options, wishMaterialChoice(options, '', false), choice)}</select></label>
    <label class="field">Farbe<select class="wm-col"><option value="">egal</option></select></label>
    <label class="field wm-other" hidden>Welches Material, welche Farbe?<input class="wm-other-in" maxlength="${WM_MATERIAL_MAX}" placeholder="z. B. TPU rot"></label>
    <label class="check"><input type="checkbox" class="wm-done"${r.done_qty >= r.qty ? ' checked' : ''}> gedruckt${esc(state)}</label>
    <div class="btn-row"><button type="button" class="btn sm" data-wm-split>Aufteilen</button><button type="button" class="btn sm" data-wm-del>Entfernen</button></div></div>`;
}

/**
 * Colors of the chosen material into a row's color select; "other …" shows the free field.
 * @param {HTMLElement} row
 * @param {WbWishOptions} options
 * @param {string} [keep] Color that should stay selected (even if the stock does not carry it)
 * @returns {void}
 */
function wmRowColors(row, options, keep = '') {
  const materialSelect = selectionField('.wm-mat', row), colorSelect = selectionField('.wm-col', row);
  const material = options.materials.find((x) => x.material === materialSelect.value);
  const colors = material ? material.colors.filter((c) => c.color).map((c) => c.color) : [];
  if (keep && !colors.includes(keep) && materialSelect.value !== WISH_OTHER_MATERIAL) colors.unshift(keep);
  colorSelect.replaceChildren(new Option('egal', ''), ...colors.map((c) => new Option(c, c)));
  colorSelect.value = keep && colors.includes(keep) ? keep : '';
  colorSelect.disabled = materialSelect.value === WISH_OTHER_MATERIAL;
  /** @type {HTMLElement} */ ($('.wm-other', row)).hidden = materialSelect.value !== WISH_OTHER_MATERIAL;
}

/**
 * Wire up a dialog row: changing the material fills the colors, "split" creates a second row with part of the quantity, "remove" drops the row.
 * @param {HTMLElement} row
 * @param {WbWishOptions} options
 * @param {{ color?: string|null, other?: string }} start preset color, free text for „anderes …“
 * @returns {void}
 */
function wmRowWire(row, options, start) {
  wmRowColors(row, options, start.color || '');
  if (start.other) { inputEl('.wm-other-in', row).value = start.other; row.dataset.otherstart = start.other; }
  selectionField('.wm-mat', row).addEventListener('change', () => { row.dataset.hex = ''; wmRowColors(row, options); });
  $('[data-wm-del]', row).addEventListener('click', () => { if ($$('.wm-row').length > 1) { row.remove(); wmTotalShow(); } });
  $('[data-wm-split]', row).addEventListener('click', () => wmSplit(row, options));
  inputEl('.wm-qty', row).addEventListener('input', wmTotalShow);
}

/** Sum of the counts of all rows. @returns {number} */
const wmTotal = () => $$('.wm-qty').reduce((sum, el) => sum + (Number(/** @type {HTMLInputElement} */ (el).value) || 0), 0);

/** Show the total below the rows; above the maximum in the warning color. @returns {void} */
function wmTotalShow() {
  const out = $('#wm-total');
  if (!out) return;
  out.textContent = `Zusammen: ${wmTotal()} ${wmTotal() === 1 ? 'Teil' : 'Teile'}`;
  out.classList.toggle('wm-too-much', wmTotal() > WM_TOTAL_MAX);
}

/**
 * Append a new row at the end and wire it up.
 * @param {WbWishOptions} options
 * @param {{ qty: number, material: string|null, color: string|null, color_hex?: string|null }} r
 * @returns {HTMLElement}
 */
function wmRowAdd(options, r) {
  if ($$('.wm-row').length >= WM_ROWS_MAX) { toast(`Höchstens ${WM_ROWS_MAX} Zeilen`); return /** @type {HTMLElement} */ ($$('.wm-row')[WM_ROWS_MAX - 1]); }
  $('#wm-rows').insertAdjacentHTML('beforeend', wmRowHtml({ id: null, done_qty: 0, color_hex: null, ...r }, options));
  const row = /** @type {HTMLElement} */ ($$('.wm-row').slice(-1)[0]);
  const known = options.materials.some((m) => m.material === r.material);
  wmRowWire(row, options, { color: r.color, other: r.material && !known ? textCut([r.material, r.color].filter(Boolean).join(' '), WM_MATERIAL_MAX) : '' });
  wmTotalShow();
  return row;
}

/**
 * "Split": half of the parts (at least one) move into a new row with the same material and color; there you then change whatever should differ.
 * @param {HTMLElement} row
 * @param {WbWishOptions} options
 * @returns {void}
 */
function wmSplit(row, options) {
  const qtyInput = inputEl('.wm-qty', row), qty = Number(qtyInput.value) || 0;
  if (qty < 2) { toast('Zum Aufteilen braucht die Zeile mindestens 2 Teile'); return; }
  const give = Math.floor(qty / 2);
  qtyInput.value = String(qty - give);
  const material = selectionField('.wm-mat', row).value, color = selectionField('.wm-col', row).value;
  wmRowAdd(options, { qty: give, material: material === WISH_OTHER_MATERIAL ? inputValue('.wm-other-in', row).trim() : material || null, color: color || null });
}

/**
 * Dialog fields: rows, add, note for the guest (only if a guest can read it).
 * @param {WbWish} w
 * @param {WbWishOptions} options
 * @returns {string} HTML
 */
function wmBodyHtml(w, options) {
  const note = w.gateway_ref && !wishGuestRemove(w) ? `<label class="field full">Notiz für den Gast <small class="muted">(freiwillig)</small><textarea name="note" rows="2"
    maxlength="${WM_NOTE_MAX}" placeholder="z. B. Das Rot war aus, ich drucke es in Schwarz"></textarea></label>` : '';
  return `<p class="small" data-css="margin:0 0 8px">Teile des Wunschs. Ändern, aufteilen (z. B. 2× PLA weiß und 2× PETG rot) oder hinzufügen.</p>
    <div id="wm-rows"></div>
    <div class="btn-row" data-css="margin:8px 0"><button type="button" class="btn sm" id="wm-add">+ Zeile hinzufügen</button><span class="small muted" id="wm-total"></span></div>
    <div class="form-grid">${note}</div>${wmHintHtml(w)}`;
}

/**
 * Color code for the chosen color: from stock, otherwise the previous one if the color stayed the same.
 * @param {HTMLElement} row
 * @param {WbWishOptions} options
 * @param {string} material
 * @param {string} colour
 * @returns {string}
 */
function wmColorHex(row, options, material, colour) {
  const mat = options.materials.find((m) => m.material === material);
  const hex = mat && mat.colors.find((c) => c.color === colour);
  return (hex && /** @type {any} */ (hex).hex) || (colour && colour === row.dataset.colorBefore ? row.dataset.hex || '' : '');
}

/**
 * "Other …" of a row: the free text; if it stayed as prefilled, the previous material and color apply unchanged.
 * @param {HTMLElement} row
 * @returns {{ material: string, colour: string }}
 */
function wmOtherRead(row) {
  const text = inputValue('.wm-other-in', row).trim();
  if (row.dataset.otherstart !== undefined && text === row.dataset.otherstart) return { material: row.dataset.materialBefore || '', colour: row.dataset.colorBefore || '' };
  return { material: text, colour: '' };
}

/**
 * Dialog rows as a list for the server.
 * @param {WbWishOptions} options
 * @returns {Array<Record<string, any>>}
 */
function wmRowsRead(options) {
  return $$('.wm-row').map((el) => {
    const row = /** @type {HTMLElement} */ (el);
    let material = selectionField('.wm-mat', row).value, colour = selectionField('.wm-col', row).value;
    if (material === WISH_OTHER_MATERIAL) ({ material, colour } = wmOtherRead(row));
    return { id: row.dataset.wmrowId ? Number(row.dataset.wmrowId) : null, qty: Number(inputValue('.wm-qty', row)) || 0, material, color: colour,
      color_hex: wmColorHex(row, options, material, colour), done: inputEl('.wm-done', row).checked };
  });
}

/**
 * Message after saving, with what happened in the project.
 * @param {string|null} project updated, already printed, or null
 * @returns {string}
 */
const wmMessage = (project) => `Teile geändert.${project === 'updated' ? ' Das Projekt ist angepasst.' : ''}${
  project === 'already_printed' ? ' Im Projekt wurde schon gedruckt, dort bleibt alles, wie es ist.' : ''}`;

/**
 * Send the change.
 * @param {WbWish} w
 * @param {WbWishOptions} options
 * @param {Record<string, any>} d Formularwerte
 * @param {() => void} again
 * @returns {Promise<void>}
 */
async function wmSubmit(w, options, d, again) {
  try {
    const reply = await api('POST', `wishes/${w.id}/parts`, { parts: wmRowsRead(options), note: String(d.note || '').trim(), parts_mark: w.parts_mark });
    toast(wmMessage(reply.project_material));
  } catch (e) { if (e.status !== 409) throw e; fail(e); } // an old page: show why, close the window and load anew
  again();
}

/**
 * "Change parts" dialog for an accepted or printed wish.
 * @param {WbWish} w
 * @param {() => void} again
 * @returns {Promise<void>}
 */
async function wmDialog(w, again) {
  /** @type {WbWishOptions} */
  let options = { materials: [], purposes: [] };
  try { options = await api('GET', 'wishes/options'); } catch { /* then only "other …" and manual input */ }
  formOpenModal({ title: `Teile: ${w.title}`, submitLabel: 'Speichern', body: wmBodyHtml(w, options), wide: true, onSubmit: (d) => wmSubmit(w, options, d, again) });
  for (const r of w.parts || []) wmRowAdd(options, r);
  $('#wm-add').addEventListener('click', () => wmRowAdd(options, { qty: 1, material: null, color: null }));
}

const WM_ACCESS_TEXT = {
  blocked: 'Der Gast ist gesperrt und kann gerade nichts lesen. Freigeben kannst du ihn unter <a href="#guests">Gäste</a>.',
  expired: 'Das Konto des Gasts ist abgelaufen, er kann gerade nichts lesen. Verlängern kannst du es unter <a href="#guests">Gäste</a>.',
};

/** Toast after sending a message; a gateway that does not answer gets it later. @param {{ gateway_connected?: boolean }} view @returns {string} */
const wmSentText = (view) => (view.gateway_connected === false
  ? 'Nachricht gespeichert. Der Gast-Zugang ist gerade nicht erreichbar. Der Gast bekommt sie, sobald er wieder verbunden ist.' : 'Nachricht gesendet');

/** Load the list anew after a refused question and put the typed text back.
 * @param {() => any} again
 * @param {number|string} id
 * @param {string} text
 * @returns {Promise<void>} */
async function wmKeepText(again, id, text) {
  await again();
  const field = /** @type {HTMLTextAreaElement|null} */ ($(`#wish-text-${id}`));
  if (field) field.value = text;
}

/**
 * Mark a row as printed.
 * @param {number} id Wish
 * @param {number} row row
 * @param {string|undefined} seen mark of the list the button belongs to
 * @param {() => void} again
 * @returns {Promise<void>}
 */
async function wmMark(id, row, seen, again) {
  try { await api('POST', `wishes/${id}/parts`, { mark: row, parts_mark: seen }); toast('Als gedruckt markiert.'); again(); } catch (e) { wishFailed(e, again); }
}

/**
 * Wire up the "change parts" and "printed" buttons per row.
 * @param {HTMLElement} root
 * @param {WbWish[]} list
 * @param {() => void} again
 * @returns {void}
 */
function wmWire(root, list, again) {
  $$('[data-wmat]', root).forEach((b) => b.addEventListener('click', () => { const w = calibFindById(list, b.dataset.wmat); if (w) wmDialog(w, again); }));
  $$('[data-wmark]', root).forEach((b) => b.addEventListener('click', lockedClick(() => wmMark(Number(b.dataset.wmark), Number(b.dataset.wmrow), b.dataset.parts, again))));
}

/** Names without repeats (upper and lower case count as one), comma separated. @param {(string|null|undefined)[]} names @returns {string} */
const wishNames = (names) => [...new Map(names.filter(Boolean).map((n) => [String(n).toLowerCase(), n])).values()].join(', ');
/**
 * Material and color in the card head. With a split parts list every material and color of the rows, not only those of the first row.
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wishMaterialHtml(w) {
  if ((w.parts || []).length > 1) {
    const colors = wishNames([...w.parts.map((p) => p.color), ...(w.more_colors || []).map((m) => m.color || m.hex)]);
    return ` · ${esc(wishNames(w.parts.map((p) => p.material)) || 'Material: bitte beraten')}${colors ? ` · ${esc(colors)}` : ''}`;
  }
  return ` · ${w.material ? esc(w.material) : 'Material: bitte beraten'}${w.color ? ` · ${esc(w.color)}` : ''}${
    w.color_hex ? ` ${dot('', 'sm', w.color_hex)} <span class="muted small">${esc(w.color_hex)}</span>` : ''}${wishMoreColorsHtml(w)}`;
}
