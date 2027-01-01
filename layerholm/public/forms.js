'use strict';
/*
 * Layerholm – form building blocks and the input window (modal).
 * Contents: quick weight choice, input fields from FIELDS (list in stock-basics.js; formInputHtml, formFieldHtml), color fields, formOpenModal() for all
 * dialogs of the app and formEditRecord() – the shared form for spools, hotends/nozzles and costs.
 */
// Prefix: form – global names in this file are called form… or FORM_… (tools/global-names.mjs checks this)

// Quick choice for the spool weight (50 g sample, 0.25 / 0.5 / 0.75 / 1 / 2 / 3 / 5 kg) – sets the number field next to it
const FORM_WEIGHT_CHOICES = [50, 250, 500, 750, 1000, 2000, 3000, 5000];
/** Below this weight a quick pick is named in grams, not in kilograms. */
const FORM_GRAM_CHIP_BELOW = 100;
/**
 * Quick choice for the spool weight (0.25 to 5 kg); sets the number field next to it on click.
 * @param {number|string|null} cur current weight in g
 * @returns {string} HTML
 */
const formWeightChips = (cur) => `<span class="wchips">${FORM_WEIGHT_CHOICES.map((g) => `<button type="button" class="chip${Number(cur) === g ? ' on' : ''}" data-wset="${
  g}">${g < FORM_GRAM_CHIP_BELOW ? `${g} g` : `${String(g / 1000).replace('.', ',')} kg`}</button>`).join('')}</span>`;
document.addEventListener('click', (e) => {
  /** @type {HTMLElement} */
  const b = /** @type {HTMLElement} */ (e.target).closest('[data-wset]');
  if (!b) return;
  e.preventDefault();
  const inp = b.closest('.field') && b.closest('.field').querySelector('input');
  if (!inp) return;
  inp.value = b.dataset.wset;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  b.parentElement.querySelectorAll('[data-wset]').forEach((x) => x.classList.toggle('on', x === b));
});
/**
 * A roll up to 50 g counts as a sample: entering such a weight ticks "Probe"; going from such a weight to a bigger one unticks it again.
 * Works in the spool form (checkbox is_sample) and in a goods receipt line (checkbox of the same line).
 * @param {HTMLInputElement} weight weight field
 * @returns {void}
 */
function formSampleSync(weight) {
  const line = weight.dataset.i;
  const box = /** @type {HTMLInputElement|null} */ (line === undefined ? weight.closest('form')?.querySelector('[name="is_sample"]')
    : document.querySelector(`[data-chk="is_sample"][data-i="${line}"]`));
  const sample = isSampleSize(parseNum(weight.value)), was = isSampleSize(parseNum(weight.dataset.prev ?? weight.defaultValue));
  weight.dataset.prev = weight.value;
  if (!box || box.checked === sample || (!sample && !was)) return;
  box.checked = sample;
  box.dispatchEvent(new Event('change', { bubbles: true }));
}
document.addEventListener('change', (e) => {
  const field = /** @type {HTMLInputElement} */ (e.target);
  if (field.matches?.('input[name="weight_g"], input[data-k="weight_g"]')) formSampleSync(field);
});
// usual nozzle sizes (Bambu: 0.2/0.4/0.6/0.8; others also 0.25 … 1.2)
const FORM_NOZZLE_SIZES = ['0.2', '0.25', '0.3', '0.4', '0.5', '0.6', '0.8', '1.0', '1.2'];
/**
 * the "required" attribute (with a leading space) if the field is mandatory.
 * @param {{ req?: boolean }} f field definition
 * @returns {string}
 */
const formInputReqAttr = (f) => (f.req ? ' required' : '');
/**
 * list attribute for the field's suggestion list (dl-…).
 * @param {{ list?: string }} f field definition
 * @returns {string}
 */
const formInputListAttr = (f) => (f.list ? ` list="dl-${f.list}"` : '');
/**
 * A stored value the list no longer offers (deleted, retired, emptied) stays selected under its own entry. Without it the browser
 * shows the first entry, and saving could write that one instead.
 * @param {unknown} value stored value ('' and null = nothing stored)
 * @param {unknown[]} offered values of the options in the list
 * @param {string} label plain text of the kept entry
 * @returns {string} option HTML, empty if the list offers the value
 */
const formKeptOption = (value, offered, label) => (value === null || value === undefined || value === '' || offered.some((o) => String(o) === String(value))
  ? '' : `<option value="${esc(String(value))}" selected>${esc(label)}</option>`);
/** The list only offers printers in use: the stored one stays selected, else saving would remove it. @param {unknown} v @returns {string} */
const formPrinterKept = (v) => formKeptOption(v || '', (state.printers || []).map((p) => p.id), 'Drucker außer Betrieb');
/**
 * Nozzle size: fixed choice (nothing wrong to type in); a deviating old value stays selectable
 * @param {AppField} f
 * @param {string|number} v current value ('' = none)
 * @param {string} name name attribute
 * @returns {string} HTML
 */
function formNozzleSelectHtml(f, v, name) {
  const cur = v === '' ? '' : String(v).replace(',', '.');
  const opts = FORM_NOZZLE_SIZES.includes(cur) || !cur ? FORM_NOZZLE_SIZES : [...FORM_NOZZLE_SIZES, cur];
  return `<select name="${name}"${formInputReqAttr(f)}><option value="">wählen</option>${opts.map((s) => `<option value="${esc(s)}"${s === cur ? ' selected' :
    ''}>${esc(s.replace('.', ','))} mm</option>`).join('')}</select>`;
}
// input field per field type (see FIELDS); (field, value, name attribute) → HTML. Without type: text field.
const FORM_INPUT_RENDERERS = {
  location: (f, v, name) => locPickWrap(`<select name="${name}">${locationOptions(v, !!f.accessories)}</select>`),
  printer: (f, v, name) => `<select name="${name}"${f.req ? ' required' : ''}><option value="">${f.req ? 'Drucker wählen' : 'Keinem Drucker (allgemein)'}</option>${(
    printersShown(state.printers, Number(v))).map((p) => `<option value="${p.id}"${String(p.id) === String(v) ? ' selected' : ''}>${esc(p.name)}${
    p.locked ? ' 🔒 gesperrt' : ''}</option>`)
    .join('')}${formPrinterKept(v)}</select>`,
  colorhex: (f, v, name) => `<span class="hexrow"><input type="color" data-hexpick value="${esc(pickerValue(v, f.colorName))}" aria-label="Farbe wählen">` +
    `<input type="text" name="${name}" data-hextext aria-label="Farbcode" value="${esc(v)}" placeholder="#RRGGBB" maxlength="9" autocomplete="off" spellcheck="false"></span>` +
    `<label class="check small" data-css="margin-top:6px"><input type="checkbox" data-hexclear${isClearHex(v) ? ' checked' : ''}> klar / durchsichtig</label>` +
    (f.more ? moreColorsHtml(f.moreValue, 'name="more_colors"') : ''),
  select: (f, v, name) => `<select name="${name}">${Object.entries(f.options).map(([k, l]) => `<option value="${k}"${k === String(v) ? ' selected' : ''}>${esc(
    l)}</option>`).join('')}${formKeptOption(v, Object.keys(f.options), `bisher: ${v} (nicht mehr wählbar)`)}</select>`,
  textarea: (f, v, name) => `<textarea name="${name}"${formInputReqAttr(f)}>${esc(v)}</textarea>`,
  date: (f, v, name) => `<input type="date" name="${name}" value="${esc(v)}"${dateAttrs()}${formInputReqAttr(f)}>`,
  number: (f, v, name) => `<input type="text" ${QUANTITY_ATTRS} name="${name}" value="${esc(numberText(v))}"${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` :
    ''}${formInputReqAttr(f)} autocomplete="off">${f.weights ? formWeightChips(v) : ''}`,
  money: (f, v, name) => `<input type="text" inputmode="decimal" name="${name}" value="${esc(v === '' ? '' : String(v).replace('.', ','))}" placeholder="0,00"${
    formInputReqAttr(f)}>`,
  decimal: (f, v, name) => `<input type="text" inputmode="decimal" name="${name}" value="${esc(v)}"${formInputListAttr(f)}${formInputReqAttr(f)} autocomplete="off">`,
  nozzle: formNozzleSelectHtml,
};
/**
 * Input field (without label) for a form field.
 * @param {{k?: string, type?: string, req?: boolean, list?: string}} f  field definition as in FIELDS (k only needed without name)
 * @param {*} value
 * @param {string} [name]  name attribute (default: f.k)
 * @returns {string} HTML
 */
function formInputHtml(f, value, name = f.k) {
  const v = value ?? '';
  const render = FORM_INPUT_RENDERERS[f.type];
  if (render) return render(f, v, name);
  return `<input type="text" name="${name}" value="${esc(v)}"${formInputListAttr(f)}${formInputReqAttr(f)} autocomplete="off">`;
}
/**
 * Form field with label (checkbox, color code or input); printer field only with more than one printer.
 * @param {AppField} f
 * @param {string|number|boolean|null|undefined} value current value
 * @returns {string} HTML
 */
const formFieldHtml = (f, value) => {
  // offer the printer assignment only if there is more than one printer
  if (f.type === 'printer' && printersShown(state.printers).length < 2 && !value) return '';
  if (f.type === 'checkbox') {
    return `<label class="check${f.full ? ' full' : ''}"><input type="checkbox" name="${f.k}"${value ? ' checked' : ''}> ${esc(f.l)}</label>`;
  }
  const tag = f.type === 'colorhex' ? 'div' : 'label'; // div: tapping the text does not open the color picker
  // label, required star and hint in one line (l12-7); „below“ puts the explanation under the field, and so does a label that ends
  // with a bracket: two bracket pairs in a row are hard to read
  const below = f.below || f.l.endsWith(')');
  const hint = f.hint && !below ? ` <small class="muted">(${esc(f.hint)})</small>` : '';
  const under = f.hint && below ? `<small class="muted">${esc(f.hint)}</small>` : '';
  const name = `${esc(f.l)}${f.req ? FORM_REQUIRED_MARK : ''}${hint}`;
  return `<${tag} class="field${f.full || f.weights ? ' full' : ''}"><span class="field-name">${name}</span>${formInputHtml(f, value)}${under}</${tag}>`;
};

// synchronize color picker and hex field with each other
// Translucent = opacity 40 % (suffix 66)
const FORM_CLEAR_ALPHA = '66';
/**
 * Synchronize color picker, hex field and the "clear" checkbox within the scope with each other (transparent = suffix FORM_CLEAR_ALPHA).
 * @param {ParentNode} root
 * @returns {void}
 */
function formWireHexInputs(root) {
  const pick = inputEl('[data-hexpick]', root), text = inputEl('[data-hextext]', root),
    clear = inputEl('[data-hexclear]', root);
  if (!pick || !text) return;
  // picker → hex field (input = while dragging, change = on closing, depending on the phone)
  const fromPick = () => { text.value = pick.value.toLowerCase() + (clear && clear.checked ? FORM_CLEAR_ALPHA : ''); };
  pick.addEventListener('input', fromPick);
  pick.addEventListener('change', fromPick);
  text.addEventListener('input', () => {
    const h = normHex(text.value);
    if (!h) return;
    pick.value = h.slice(0, 7);
    if (clear) clear.checked = h.length === 9;
  });
  if (clear) clear.addEventListener('change', () => {
    const h = normHex(text.value) || pick.value.toLowerCase();
    text.value = clear.checked ? h.slice(0, 7) + FORM_CLEAR_ALPHA : h.slice(0, 7);
  });
}
/**
 * Form values as a plain object (name → value).
 * @param {HTMLFormElement} form
 * @returns {Object<string, FormDataEntryValue>} text, for file fields File
 */
const formData = (form) => Object.fromEntries(new FormData(form).entries());

/* ---------- Prefilled quantities ---------- */
// Tapping into a prefilled quantity marks it, so typing replaces it: „5“ into a field with „1“ means 5, not 15. A second tap places the cursor.
const FORM_QTY_FIELDS = 'input[type=number], input[inputmode=numeric], input[data-ppq], input.bom-q, input[name=part_qty]';
/** Fields already tapped since they got the focus. */
const formQtyTapped = new WeakSet();
document.addEventListener('click', (ev) => {
  const el = ev.target;
  if (!(el instanceof HTMLInputElement) || !el.matches(FORM_QTY_FIELDS) || formQtyTapped.has(el)) return;
  formQtyTapped.add(el);
  el.select();
}, true);
document.addEventListener('focusout', (ev) => { if (ev.target instanceof HTMLInputElement) formQtyTapped.delete(ev.target); });
/* ---------- Modal ---------- */
const formModal = /** @type {HTMLDialogElement} */ ($('#modal'));
/**
 * Open a dialog window (the one <dialog id="modal">) with a form.
 * @param {object} opt
 * @param {string} opt.title
 * @param {string} opt.body  HTML of the content
 * @param {(data: object, form: HTMLFormElement) => any} opt.onSubmit  returning false = window stays open
 * @param {() => Promise<boolean>} [opt.onDelete]  shows the delete button; true = close window
 * @param {string} [opt.submitLabel]
 * @param {string} [opt.cancelLabel] label of the cancel button; empty = no second button (window with only one action)
 * @param {boolean} [opt.wide] wider and two-column on wide screens (e.g. project window)
 * @param {boolean} [opt.saves] the submit button only stores what was typed: a button that leaves the window saves first (default: „Speichern“ windows);
 *   otherwise it asks before the input is lost
 * @returns {void}
 */
function formOpenModal({ title, body, onSubmit, onDelete, submitLabel = 'Speichern', cancelLabel = 'Abbrechen', wide = false, saves = submitLabel === 'Speichern' }) {
  formModal.classList.toggle('wide', wide);
  formModal.removeAttribute('style'); // the window before may have been pinned
  formModal.innerHTML = formAppModalHtml(title, body, !!onDelete, submitLabel, cancelLabel);
  const form = formEl('form', formModal);
  $$('[data-close]', formModal).forEach((b) => b.addEventListener('click', () => formModal.close()));
  if (onDelete) $('[data-delete]', formModal).addEventListener('click', lockedClick(async () => {
    const close = formOwnWindow();
    try { if (await onDelete()) close(); } catch (e) { fail(e); }
  }));
  formSubmitWire(form, onSubmit);
  formGuardWire(form, onSubmit, saves);
  form.addEventListener('invalid', formRequiredMessage, true);
  formHintWire(form);
  formWireHexInputs(formModal);
  // a link in the window (e.g. to the settings) closes it – otherwise it stays on top of the new page (l10-13)
  $$('a[href^="#"]', formModal).forEach((a) => a.addEventListener('click', () => formModal.close()));
  testModeWindow(formModal, title);
  formModal.showModal();
}
/** Free space below a pinned window and below its form, to the lower edge of the screen */
const PIN_GAP_PX = 12, PIN_FORM_GAP_PX = 16;
/**
 * Keep the open window where it stands while content still arrives below its buttons. A window stands in the middle of the screen: when it grows, its
 * upper half moves up, buttons included. Pinned at the top it only grows downwards.
 * @returns {void}
 */
function formPinTop() {
  const top = Math.round(formModal.getBoundingClientRect().top);
  Object.assign(formModal.style, { marginTop: `${top}px`, marginBottom: 'auto', maxHeight: `calc(100dvh - ${top + PIN_GAP_PX}px)` });
  formEl('form', formModal).style.maxHeight = `calc(100dvh - ${top + PIN_FORM_GAP_PX}px)`;
  // a scrollbar that appears with the late content would narrow the window and wrap the button rows anew
  $('.m-body', formModal).style.scrollbarGutter = 'stable';
}
/**
 * After several uploads: what was not accepted, in a window that stays until closed (a toast is overwritten by the next one).
 * @param {string[]} lines "file name: reason"
 * @returns {void}
 */
function formShowRejected(lines) {
  if (!lines.length) return;
  formOpenModal({ title: lines.length === 1 ? 'Eine Datei nicht angenommen' : `${lines.length} Dateien nicht angenommen`, submitLabel: 'Schließen', cancelLabel: '',
    body: `<ul id="rejected-files">${lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`, /** Nothing to save: the window only tells. */
    onSubmit() {} });
}
/**
 * What happened when a file was put into the share (answer of copyIntoShare on the server).
 * @param {{ file: string, present: boolean, renamed: boolean }} r
 * @returns {string}
 */
function formShareText(r) {
  if (r.present) return `Liegt schon im Druckordner: ${r.file}`;
  return `Liegt im Druckordner: ${r.file}${r.renamed ? '. Den Namen ohne Zahl hat dort schon eine andere Datei' : ''}`;
}
/* ---------- Back key, mouse button, swipe back ---------- */
// The page behind an open window must not change under it (f13n-5): going back closes the windows first.
const FORM_DISCARD_QUESTION = 'Fenster schließen? Was du eingegeben hast, geht dann verloren.';
/** A search field holds nothing to lose, and the fields of GATE_WRITE are stored as soon as they change. */
const formBackCounts = (/** @type {Element} */ el) => !el.matches(`[type=search], ${GATE_WRITE}`);
/** Current value of every field of a window. @param {Element} dlg @returns {string} */
const formBackValues = (dlg) => JSON.stringify([...dlg.querySelectorAll('input, textarea, select')].filter(formBackCounts).map((el) => {
  const f = /** @type {HTMLInputElement} */ (el);
  if (f.type === 'file') return f.files.length;
  return f.type === 'checkbox' || f.type === 'radio' ? f.checked : f.value;
}));
// the values before the first touch: whatever the app filled in by itself until then does not count as typed
/** Remember the values of a window when somebody touches it for the first time. @param {Event} ev @returns {void} */
function formBackRemember(ev) {
  const dlg = /** @type {any} */ (ev.target instanceof Element ? ev.target.closest('dialog') : null);
  if (!dlg || dlg.formBaseOf === dlg.firstElementChild) return;
  dlg.formBaseOf = dlg.firstElementChild;
  dlg.formBase = formBackValues(dlg);
  formChangesRemember(dlg);
}
/** Has something been entered that closing would lose? @param {any} dlg @returns {boolean} */
const formBackUnsaved = (dlg) => !!dlg.querySelector('form[data-dirty="other"]')
  || (dlg.formBaseOf === dlg.firstElementChild && dlg.formBase !== formBackValues(dlg));
/**
 * The address changed while windows are open: close them. Entered values are asked about first, and a window that must not be closed
 * (data-keep) stays. A window that is just saving is left to the save.
 * @param {HashChangeEvent} ev
 * @returns {void}
 */
function formBackClose(ev) {
  const open = /** @type {any[]} */ ([...document.querySelectorAll('dialog[open]')]).filter((d) => d.formHash !== location.hash && !d.querySelector('form[data-busy]'));
  if (!open.length) return;
  if (open.some((d) => d.dataset.keep) || (open.some(formBackUnsaved) && !confirm(FORM_DISCARD_QUESTION))) {
    ev.stopImmediatePropagation(); // the page behind stays as it was
    history.pushState(null, '', ev.oldURL); // puts the entry back the back key just left
    for (const d of open) d.formHash = location.hash;
    return;
  }
  for (const d of open.reverse()) d.close();
}
/** Does closing this window throw input away without a rule of its own? @param {any} dlg @returns {boolean} */
const formAsksToClose = (dlg) => !!dlg && !dlg.dataset.keep && !dlg.querySelector('form[data-own-close], form[data-busy]') && formBackUnsaved(dlg);
/** The X at the top is hit by mistake as easily as Escape: it asks too. „Abbrechen“ says what it does and closes at once. @param {Event} ev @returns {void} */
function formCrossAsk(ev) {
  const cross = ev.target instanceof Element ? ev.target.closest('.m-head [data-close]') : null;
  if (!cross || !formAsksToClose(cross.closest('dialog')) || confirm(FORM_DISCARD_QUESTION)) return;
  ev.preventDefault();
  ev.stopImmediatePropagation();
}
document.addEventListener('click', formCrossAsk, true);
/**
 * Escape and the back gesture of the phone ask before they throw input away. A window with a rule of its own keeps it: data-keep (code shown once)
 * and data-own-close on the form (setup wizard, report).
 * @param {any} dlg the window on top
 * @param {Event} ev Escape key or cancel event
 * @returns {void}
 */
function formEscapeAsk(dlg, ev) {
  if (ev.defaultPrevented || !formAsksToClose(dlg)) return;
  ev.preventDefault();
  if (confirm(FORM_DISCARD_QUESTION)) dlg.close();
}
/** The window opened last, the one Escape is meant for. @returns {any} */
const formTopWindow = () => [...document.querySelectorAll('dialog[open]')].sort((a, b) => /** @type {any} */ (b).formOpened - /** @type {any} */ (a).formOpened)[0];
// preventing the key stops the close request; a second Escape would otherwise close the window without asking again
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !ev.repeat) formEscapeAsk(formTopWindow(), ev); });
// cancel does not bubble; file inputs fire a cancel of their own, which is not meant here
document.addEventListener('cancel', (ev) => { if (ev.target instanceof HTMLDialogElement) formEscapeAsk(ev.target, ev); }, true);
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, formBackRemember, true);
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, (ev) => toastUserActed(ev), true); // basics.js loads first
let formOpenedCount = 0;
/** A window has opened: note its address and order, the notice (basics.js) may belong to it. @param {any} dlg @returns {void} */
function formWindowOpened(dlg) {
  dlg.formHash = location.hash;
  dlg.formOpened = ++formOpenedCount;
  toastWindowOpened(dlg);
}
// every window notes the address it was opened on; the observer also covers windows other files create themselves
new MutationObserver((changes) => {
  for (const c of changes) if (c.attributeName === 'open' && c.target instanceof HTMLDialogElement && c.target.open) formWindowOpened(c.target);
  toastWindowsChanged();
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
window.addEventListener('hashchange', formBackClose, true); // before the router draws the new page
// reloading and closing ask as well while a window holds input that is not saved, or something that is shown only once
window.addEventListener('beforeunload', (ev) => {
  const open = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('dialog[open]')]);
  if (open.some((d) => d.dataset.once || (!d.querySelector('form[data-busy]') && formBackUnsaved(d)))) ev.preventDefault();
});
/**
 * Keep a window open that shows a code or secret only once: Escape, back and reload do not take it away. The window's own button still closes it.
 * @param {any} dlg
 * @returns {() => void} release, to be called before the own button closes the window
 */
function formHoldOpen(dlg) {
  /** Refuse the close request. @param {any} ev */
  const stay = (ev) => { if (ev.type === 'cancel' || ev.key === 'Escape') ev.preventDefault(); };
  dlg.dataset.keep = dlg.dataset.once = '1';
  dlg.setAttribute('closedby', 'none');
  for (const type of ['cancel', 'keydown']) dlg.addEventListener(type, stay);
  return () => {
    delete dlg.dataset.keep;
    delete dlg.dataset.once;
    dlg.removeAttribute('closedby');
    for (const type of ['cancel', 'keydown']) dlg.removeEventListener(type, stay);
  };
}
/**
 * Call back once when the window that is open now has been closed. The browser reports a close late: on a busy device the report of the
 * window before arrives while this one is already open. Such a late report does not count (it skipped the question after opening a sample).
 * Without an open window it waits for the next close.
 * @param {() => void} then
 * @returns {void}
 */
function formAfterClose(then) {
  const mine = formModal.open ? formModal.firstElementChild : null;
  /** Late report of an earlier window: this one is still open. @returns {void} */
  const closed = () => {
    if (formModal.open && (!mine || formModal.firstElementChild === mine)) return;
    formModal.removeEventListener('close', closed);
    then();
  };
  formModal.addEventListener('close', closed);
}
/**
 * Remember the window that is open now. The returned call closes it only if it is still the one on screen and says so with true: an answer
 * of the server may come after „Abbrechen“, when nothing or another window is open. Call it before the await.
 * @returns {() => boolean}
 */
function formOwnWindow() {
  /** The window on screen, null without one. */
  const shown = () => (formModal.open ? formModal.firstElementChild : null);
  const mine = shown();
  return () => {
    if (shown() !== mine) return false;
    formModal.close();
    return true;
  };
}
/** Open the window that follows a saved one, once that is closed – not over a window somebody has opened meanwhile. @param {() => void} next @returns {void} */
function formNext(next) {
  setTimeout(() => { if (!formModal.open) next(); }, 0);
}
/**
 * Submitting a window: call onSubmit; returning false = window stays open, otherwise it is closed AFTER the await
 * (so open a new window from onSubmit only via formNext). While the request runs, a second
 * submit (double-click, Enter twice) does not count – otherwise e.g. two credit notes were created (audit run 8, F8-4).
 * @param {HTMLFormElement} form
 * @param {(d: Object<string, any>, form: HTMLFormElement) => any} onSubmit
 * @returns {void}
 */
function formSubmitWire(form, onSubmit) {
  let running = false;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (running) return;
    running = true;
    form.dataset.busy = '1';
    const buttonEl = /** @type {HTMLButtonElement|null} */ (form.querySelector('button[type=submit]'));
    if (buttonEl) buttonEl.disabled = true;
    const close = formOwnWindow();
    try { if ((await onSubmit(formData(form), form)) !== false) close(); } catch (e) {
      fail(e);
      if (e.queued) close();
    } finally { running = false; delete form.dataset.busy; if (buttonEl) buttonEl.disabled = false; }
  });
}
// Typed input never gets lost because a button of the same window does something else (L13-1). Such a button carries data-leave; links to a page
// of the app count as well. „Abbrechen“, „Schließen“ and ✕ throw the input away on purpose.
const FORM_LEAVES = '[data-leave], a[href^="#"]';
const FORM_LEAVE_QUESTION = 'Du hast etwas eingetragen, das noch nicht gespeichert ist. Ohne Speichern weiter?';
/**
 * Remember that something was typed into the window and hold back a leaving button until the input is safe.
 * @param {HTMLFormElement} form
 * @param {(d: Object<string, any>, form: HTMLFormElement) => any} onSubmit
 * @param {boolean} saves onSubmit only stores the input
 * @returns {void}
 */
function formGuardWire(form, onSubmit, saves) {
  /** Every field counts, also one the window reads by itself; only a search field holds nothing to lose. @param {Event} ev */
  const touched = (ev) => { if (/** @type {HTMLInputElement} */ (ev.target).type !== 'search') form.dataset.dirty ||= 'field'; };
  form.addEventListener('input', touched);
  form.addEventListener('change', touched);
  form.addEventListener('click', (ev) => {
    const leaving = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (ev.target).closest(FORM_LEAVES));
    if (!leaving || !form.dataset.dirty) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (form.dataset.saving) return; // a double tap: the first one is still saving
    form.dataset.saving = '1';
    formKeepInput(form, onSubmit, saves && leaving.dataset.leave !== 'ask').then((safe) => {
      delete form.dataset.saving;
      if (!safe) return;
      const dlg = /** @type {any} */ (form.closest('dialog'));
      if (!leaving.isConnected || (dlg && !dlg.open)) return; // cancelled while saving: that window is gone
      delete form.dataset.dirty;
      if (dlg) dlg.formBase = formBackValues(dlg); // stored now: going back has nothing left to ask about
      leaving.click();
    });
  }, true);
}
/**
 * Make the input safe before the window is left: save it, or ask where saving would do something else (issue, book).
 * @param {HTMLFormElement} form
 * @param {(d: Object<string, any>, form: HTMLFormElement) => any} onSubmit
 * @param {boolean} save
 * @returns {Promise<boolean>} false = stay in the window
 */
async function formKeepInput(form, onSubmit, save) {
  if (!save) return confirm(FORM_LEAVE_QUESTION);
  if (!form.reportValidity()) return false;
  try {
    return (await onSubmit(formData(form), form)) !== false;
  } catch (e) {
    fail(e);
    if (e.queued) return true; // offline: kept in the queue
    formRequiredHint(form, `Nicht gespeichert: ${e.message}`); // the toast lies behind the window
    return false;
  }
}
/** Input that does not come from a field (e.g. a toggle chip) was changed in the open window. @returns {void} */
function formTouched() { const form = formEl('form', formModal); if (form) form.dataset.dirty = 'other'; }
/** Message "please fill in" only once per save attempt (invalid fires per empty field) */
let formRequiredReported = false;
/**
 * Sentence for a field the form refuses: empty, not a number, or otherwise wrong.
 * @param {HTMLInputElement} el refused field
 * @returns {string}
 */
function formInvalidText(el) {
  const name = (el.closest('label')?.firstChild?.textContent || '').trim();
  const { valueMissing, badInput } = el.validity;
  if (valueMissing && !badInput) return name ? `Pflichtfeld ausfüllen: ${name}` : 'Markierte Pflichtfelder ausfüllen';
  if (el.type === 'email' && /[^\x00-\x7f].*@/.test(el.value)) return `${name || 'E-Mail'}: Vor dem @ sind keine Umlaute erlaubt`;
  if (el.type === 'url' && el.value && !el.value.includes('://')) return `${name || 'Adresse'}: Schreib http:// oder https:// davor`;
  const number = el.type === 'number' || /^(numeric|decimal)$/.test(el.inputMode);
  if (!name) return 'Bitte prüfe die markierten Felder';
  return number ? `Bitte prüfen: ${name} ist keine gültige Zahl` : `Bitte prüfen: ${name}`;
}
/**
 * Refused field on saving: say clearly which one, instead of just jumping into the field (audit run 5, Lb-6).
 * @param {Event} ev invalid event of a field
 * @returns {void}
 */
function formRequiredMessage(ev) {
  const fieldEl = /** @type {HTMLElement} */ (ev.target);
  fieldEl.closest('details')?.setAttribute('open', ''); // a refused field must be seen
  fieldEl.classList.add('field-missing');
  fieldEl.addEventListener('input', () => fieldEl.classList.remove('field-missing'), { once: true });
  if (formRequiredReported) return;
  formRequiredReported = true;
  setTimeout(() => { formRequiredReported = false; }, 0);
  formRequiredHint(fieldEl, formInvalidText(/** @type {HTMLInputElement} */ (fieldEl)));
}
/** The note of an earlier attempt goes as soon as somebody types or saves again. @param {HTMLFormElement} form @returns {void} */
function formHintWire(form) {
  for (const type of ['input', 'submit']) form.addEventListener(type, () => form.querySelector('.form-required-hint')?.remove(), true);
}
/**
 * Note in the window itself above the buttons – a toast would lie behind the open window (audit run 6, D-601: invisible).
 * @param {HTMLElement} fieldEl empty required field
 * @param {string} text
 * @returns {void}
 */
function formRequiredHint(fieldEl, text) {
  const footer = fieldEl.closest('form')?.querySelector('.m-foot'); // also takes the form itself
  if (!footer) { toast(text); return; }
  let hint = /** @type {HTMLElement|null} */ (footer.parentElement.querySelector('.form-required-hint'));
  if (!hint) {
    hint = document.createElement('p');
    hint.className = 'form-required-hint bad-txt small';
    hint.setAttribute('role', 'alert');
    footer.before(hint);
  }
  hint.textContent = `⚠ ${text}`;
}
/**
 * Skeleton of the dialog: header with title, content, footer with delete/cancel/save.
 * @param {string} title
 * @param {string} body  HTML
 * @param {boolean} withDelete
 * @param {string} submitLabel
 * @param {string} cancelLabel
 * @returns {string} HTML
 */
function formAppModalHtml(title, body, withDelete, submitLabel, cancelLabel) {
  return `
    <form method="dialog">
      <div class="m-head"><h2 title="${esc(title)}">${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
      <div class="m-body">${body}</div>
      <div class="m-foot">
        ${withDelete ? '<button type="button" class="btn danger" data-delete>Löschen</button>' : ''}
        <span class="spacer"></span>
        ${cancelLabel && !formBothClose(submitLabel, cancelLabel) ? `<button type="button" class="btn" data-close>${esc(cancelLabel)}</button>` : ''}
        <button type="submit" class="btn primary">${esc(submitLabel)}</button>
      </div>
    </form>`;
}

/** Words that only close a window */
const FORM_CLOSING_WORDS = ['Fertig', 'Schließen', 'OK', 'Abbrechen'];
/** Two buttons that do the same are one too many (the X stays). The second button only closes, "Zurück" too. @param {string} submit @param {string} cancel @returns {boolean} */
const formBothClose = (submit, cancel) => FORM_CLOSING_WORDS.includes(submit) && [...FORM_CLOSING_WORDS, 'Zurück'].includes(cancel);

const FORM_RECORD_TITLES = { spools: 'Rolle', hotends: 'Hotend / Düse', expenses: 'Ausgabe' };
/** Marker of a required field after the name (audit run 5, Lb-6: lay users did not see what is required) */
const FORM_REQUIRED_MARK = ' <b class="bad-txt" title="Pflichtfeld" aria-hidden="true">*</b>';
/**
 * one field in the edit window; spools: color name for the color picker, the manufacturer's empty-spool value as default
 * @param {AppField} f
 * @param {object} rec record
 * @returns {string} HTML
 */
function formEditRecordFieldHtml(f, rec) {
  if (f.type === 'colorhex') f = { ...f, colorName: rec.color, moreValue: rec.more_colors };
  // tool slot of a hotend: selection per printer model (nozzles.js)
  if (f.type === 'toolslot') return formFieldHtml({ ...f, type: 'select', options: nozzlesSlotOptions(rec) }, rec.tool_slot == null ? '' : String(rec.tool_slot));
  if (f.type === 'ownkind') return ownKindsFieldHtml(f, rec); // without any own kind there is no field
  if (f.type === 'bin') return binsFieldHtml(rec);
  if (f.type === 'vat') return vatFieldHtml(rec);
  if (f.k === 'price' && feat('purchase_vat')) f = { ...f, hint: 'Der Betrag, wie du ihn unten wählst.' }; // typed with or without VAT
  if (f.k === 'tare_g') {
    const t = tareOf({ manufacturer: rec.manufacturer, weight_g: rec.weight_g, refill: rec.refill, reel_id: rec.reel_id });
    f = { ...f, placeholder: t ? `${t.g}` : '', hint: t ? `leer = ${fmtNum(t.g)} g wie ${t.src}` : f.hint };
  }
  return formFieldHtml(f, rec[f.k]);
}
/**
 * Content of the edit window; for spools additionally label photo, filament database, variant checkbox and extra fields.
 * @param {'spools'|'hotends'|'expenses'} table
 * @param {object} rec record
 * @param {boolean} isNew new record
 * @returns {string} HTML
 */
function formEditRecordBodyHtml(table, rec, isNew) {
  const isSpool = table === 'spools';
  const photoBtn = isSpool && isNew && feat('label_photo')
    ? '<button type="button" class="btn block" id="lbl-photo" data-css="margin-bottom:8px">' + iconHtml('camera') + ' Etikett fotografieren, KI füllt aus</button>' : '';
  const fdbSearch = isSpool ? `<details class="fdb"${isNew ? ' open' : ''}><summary class="small">${iconHtml('search')} Aus Filament-Datenbank übernehmen</summary>
        <input type="search" id="fdb-q" aria-label="Filament in der Datenbank suchen" placeholder="z. B. Polymaker ASA schwarz" data-css="width:100%;margin:6px 0">
        <div id="fdb-list" class="card pick-list" data-css="max-height:34vh;overflow:auto"></div>
        <p class="muted small" data-css="margin:4px 0 8px">Füllt Hersteller, Material, Farbe, Farbcode, Gewicht und Leerspule aus. Quelle: SpoolmanDB
          (Gemeinschaftsprojekt). Prüfe die Werte.</p></details>` : '';
  const applyToGroup = isSpool && !isNew
    ? `<label class="check full"><input type="checkbox" name="apply_to_group" checked> Farbcode für alle Rollen dieser Sorte übernehmen</label>` : '';
  const extraFields = isSpool ? xfFormHtml('spool', rec.extra) : '';
  // lid needs a saved spool (the number is assigned to the spool id): when new, only after saving
  const capRow = isSpool && !isNew ? spoolCapRowHtml(rec) : '';
  return photoBtn + fdbSearch + formEditRecordGridHtml(table, rec, isNew, capRow + applyToGroup + extraFields);
}
/** A new spool asks for these first; everything else waits under „Mehr Angaben“. */
const FORM_SPOOL_FIRST = ['manufacturer', 'material', 'color', 'weight_g', 'location', 'remaining_g'];
/**
 * The fields of the window. A new spool starts short, a saved record shows everything.
 * @param {'spools'|'hotends'|'expenses'} table
 * @param {object} rec record
 * @param {boolean} isNew new record
 * @param {string} tail HTML behind the fields (lid, group tick, own fields)
 * @returns {string} HTML
 */
function formEditRecordGridHtml(table, rec, isNew, tail) {
  const fields = FIELDS[table].filter((f) => !f.feat || feat(f.feat));
  /** These fields as HTML. */
  const html = (/** @type {AppField[]} */ list) => list.map((f) => formEditRecordFieldHtml(f, rec)).join('');
  if (table !== 'spools' || !isNew) return `<div class="form-grid">${html(fields)}${tail}</div>`;
  /** Does the short form ask for it? */
  const first = (/** @type {AppField} */ f) => FORM_SPOOL_FIRST.includes(f.k);
  return `<div class="form-grid">${html(fields.filter(first))}</div>
    <details class="form-more" id="form-more"><summary>Mehr Angaben</summary>
    <div class="form-grid">${html(fields.filter((f) => !first(f)))}${tail}</div></details>`;
}
/** Open „Mehr Angaben“: something in it may be what the window refused. @returns {void} */
function formShowMore() { $('#form-more')?.setAttribute('open', ''); }
/**
 * Values from the filament database into the variant's profile (empty fields only)
 * @param {Spool} saved saved spool
 * @param {HTMLInputElement} checkbox checkbox with the values in data-vals
 * @returns {Promise<void>}
 */
async function formFillSortFromFdb(saved, checkbox) {
  try {
    const r = await api('POST', 'sorts/fill', { manufacturer: saved.manufacturer, material: saved.material, color: saved.color || '', ...JSON.parse(checkbox.dataset.vals
      || '{}') });
    if (r.filled.length) state.sorts = await api('GET', 'sorts');
  } catch { /* spool is already saved – missing profile values are not a big deal */ }
}
/**
 * Form values as the server takes them: ticks as true/false, the extra fields as one object.
 * @param {'spools'|'hotends'|'expenses'} table
 * @param {Object<string, any>} data
 * @returns {Object<string, any>}
 */
function formRecordBody(table, data) {
  const body = { ...data };
  if (table === 'spools') {
    body.apply_to_group = body.apply_to_group === 'on';
    const extra = xfCollect(body, 'spool');
    if (extra) body.extra = extra;
  }
  // checkboxes: not ticked = field is missing in the form
  for (const f of FIELDS[table]) if (f.type === 'checkbox') body[f.k] = body[f.k] === 'on';
  return body;
}
/**
 * Send what was changed in the edit window of a saved record.
 * @param {'spools'|'hotends'|'expenses'} table
 * @param {object} rec record the window was opened with
 * @param {HTMLFormElement} form
 * @returns {Promise<any>} the saved record; null = nothing changed; false = stay in the window
 */
async function formSendRecord(table, rec, form) {
  /** The fields of the record, without the tick for the whole group. */
  const build = (/** @type {Object<string, any>} */ d) => { const { apply_to_group, ...body } = formRecordBody(table, d); return body; };
  const edit = await formChangesCheck(form, { build, seen: rec, load: () => api('GET', `${table}/${rec.id}`).then(vatTyped) });
  if (!edit) return false;
  if (!Object.keys(edit.body).length) return null;
  const group = ('color_hex' in edit.body || 'more_colors' in edit.body) && formData(form).apply_to_group === 'on';
  const body = { ...vatTogether(edit.body, formRecordBody(table, formData(form))), ...(group && { apply_to_group: true }), ...(table === 'spools' && { _undo: true }) };
  return formSendRequest(table, 'PUT', `${table}/${rec.id}`, body);
}
/** A nozzle may land on an occupied slot: then the app asks first (nozzles.js). @type {(table: string, method: 'POST'|'PUT', url: string, body: object) => Promise<any>} */
const formSendRequest = (table, method, url, body) => (table === 'hotends' ? nozzlesSendPlaced(method, url, body) : api(method, url, body));
/**
 * Save in the edit window; false = window stays open
 * @param {'spools'|'hotends'|'expenses'} table
 * @param {object} rec previous record
 * @param {boolean} isNew new record
 * @param {Object<string, any>} data Formularwerte
 * @param {Function|undefined} after receives the saved record
 * @param {HTMLFormElement} form the window's form
 * @returns {Promise<false|void>}
 */
async function formSaveEditRecord(table, rec, isNew, data, after, form) {
  if (table === 'spools' && !(formColorOk(data) && remainingFitsForm(rec, isNew, data))) { formShowMore(); return false; }
  const fdbCheckbox = /** @type {HTMLInputElement} */ (table === 'spools' ? $('#modal #fdb-sort-chk') : null);
  const saved = isNew ? await formSendRequest(table, 'POST', table, formRecordBody(table, data)).catch((e) => { formShowMore(); throw e; })
    : await formSendRecord(table, rec, form);
  if (saved === false) return false;
  if (saved === null) return; // nothing changed: nothing is sent
  if (fdbCheckbox && fdbCheckbox.checked && saved) await formFillSortFromFdb(saved, fdbCheckbox);
  if (table === 'spools' && !isNew && rec.status !== 'empty' && saved?.status === 'empty') undoChange('Als verbraucht markiert', saved.undo);
  else toast('Gespeichert');
  after && after(saved);
  if (table === 'spools' && saved) spoolAskReel(saved.id);
}
/** Is the color code readable? Shows the note if not. @param {Object<string, *>} data form values @returns {boolean} */
function formColorOk(data) {
  if ((!data.color_hex || HEX_RE.test(data.color_hex.trim())) && moreColorsValid(data.more_colors)) return true;
  toast('Farbcode als #RRGGBB eingeben (durchsichtig: #RRGGBBAA)');
  return false;
}
/**
 * Ask, then move a spool, hotend or cost entry to the trash (undo in the notice).
 * @param {'spools'|'hotends'|'expenses'} table
 * @param {Record<string, any>} rec
 * @param {Function} [after] redraws the page
 * @returns {Promise<boolean>} false = the answer was no
 */
async function formDeleteRecord(table, rec, after) {
  const name = table === 'spools' ? `Rolle ${rec.id} (${stockSpoolTitle(/** @type {Spool} */ (rec))})` : `„${rec.name || rec.description}“`;
  if (!confirm(`${name} löschen? Der Eintrag liegt 30 Tage im Papierkorb.`)) return false;
  const r = await api('DELETE', `${table}/${rec.id}`);
  undoToast('Gelöscht', r, after);
  after && after();
  return true;
}
/**
 * Window "new"/"edit" for spool, hotend or costs.
 * @param {'spools'|'hotends'|'expenses'} table
 * @param {object} stored  record (without id = new)
 * @param {Function} [after]  after saving/deleting (receives the saved record)
 * @param {(data: Object<string, any>) => Promise<boolean>} [ready]  runs before saving and may adjust the values; false = nothing is saved
 * @returns {void}
 */
function formEditRecord(table, stored, after, ready) {
  const rec = vatTyped(stored), isNew = !rec.id; // the window shows a price as it was typed
  formOpenModal({
    title: (isNew ? 'Neu: ' : '') + FORM_RECORD_TITLES[table],
    body: formEditRecordBodyHtml(table, rec, isNew),
    onSubmit: ready ? async (data, form) => (await ready(data) ? formSaveEditRecord(table, rec, isNew, data, after, form) : false)
      : (data, form) => formSaveEditRecord(table, rec, isNew, data, after, form),
    onDelete: isNew ? null : () => formDeleteRecord(table, rec, after),
  });
  vatShowAll(/** @type {HTMLElement} */ ($('#modal')));
  if (table === 'spools') fdbWire();
  if (table === 'spools' && !isNew) { spoolCapRowWire(rec); stockEditWireWarning(rec); }
  if (table === 'hotends') nozzlesWireHotendDialog(/** @type {HTMLElement} */ ($('#modal')));
  if (table === 'spools') labelPhotoWire();
}
