'use strict';
/*
 * Layerholm – edit windows and settings forms send only what the user changed. Without this a window that stayed open wrote its old
 * values back over everything booked meanwhile (roll remainder, storage location …). If a changed field was also changed elsewhere,
 * the app asks before it writes. Loads before forms.js callers; uses formData() and formRequiredHint() from forms.js.
 */
// Prefix: formChanges – global names in this file are called formChanges… or FORM_CHANGES_… (tools/global-names.mjs checks this)

/** HTTP status of a deleted record. */
const FORM_CHANGES_NOT_FOUND = 404;
const FORM_CHANGES_GONE = 'Diesen Eintrag gibt es nicht mehr, jemand hat ihn inzwischen gelöscht. Deine Eingaben stehen noch im Fenster. Schau im Papierkorb nach.';
/** Names for fields the server knows under another name than the window */
const FORM_CHANGES_NAMES = { extra: 'Eigene Felder', duration_s: 'Druckzeit', result: 'Ergebnis', lifetime_hours: 'Lebensdauer', closed: 'Abgeschlossen',
  custom_kinds: 'Eigene Arten', other_printers: 'Passt auch in',
  stage: 'Stand des Projekts', hotend_ids: 'Hotends', is_dry: 'Trockenlager', is_default: 'Eingesetzt', show_board: 'Auf der Tafel zeigen', sale: 'Verkauf' };

/** Value of a field as it can be compared and put back: the tick of a checkbox or choice, otherwise the text. @param {any} el @returns {any} */
const formChangesValue = (el) => (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value);
/** Put a value into a field (a file field cannot be filled). @param {any} el @param {any} value @returns {void} */
function formChangesPut(el, value) {
  if (el.type === 'file') return;
  if (el.type === 'checkbox' || el.type === 'radio') el.checked = value; else el.value = value;
}
/** Remember what the fields hold now: from here on the user changes them. @param {Element} root window or form @returns {void} */
function formChangesRemember(root) {
  for (const el of /** @type {any} */ (root.querySelectorAll('input, textarea, select'))) el.formStart = formChangesValue(el);
}
// forms of a page (settings): remembered at the first touch; windows do the same in forms.js
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, (ev) => {
  const form = /** @type {any} */ (ev.target instanceof Element ? ev.target.closest('form') : null);
  if (!form || form.formChangesTouched || form.closest('dialog')) return;
  form.formChangesTouched = true;
  formChangesRemember(form);
}, true);
/** The form data as it started: as remembered at the first touch, otherwise as drawn. @param {HTMLFormElement} form @returns {Object<string, any>} */
function formChangesStartData(form) {
  const copy = /** @type {HTMLFormElement} */ (form.cloneNode(true));
  copy.reset();
  [...form.elements].forEach((/** @type {any} */ el, i) => { if (el.formStart !== undefined) formChangesPut(copy.elements[i], el.formStart); });
  return formData(copy);
}
/** An object with its keys in one order, so that two of them can be compared. @param {any} x @returns {any} */
const formChangesSorted = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x);
/** A value as text; an empty one and a missing one are the same. @param {any} v @returns {string} */
function formChangesText(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? '1' : '0';
  return typeof v === 'object' ? JSON.stringify(v, (_key, x) => formChangesSorted(x)) : String(v);
}
/** Is it the same value? The server's number 250 and the typed „250“ are. @param {any} a @param {any} b @returns {boolean} */
function formChangesSame(a, b) {
  const number = typeof a === 'number' || typeof b === 'number';
  /** As text, numbers in one spelling. */
  const plain = (/** @type {any} */ v) => (number && formChangesText(v) !== '' ? String(Number(formChangesText(v).replace(',', '.'))) : formChangesText(v));
  return plain(a) === plain(b);
}
/**
 * Of what the form would send, only what the user changed.
 * @param {HTMLFormElement} form
 * @param {(d: Object<string, any>) => Object<string, any>} build form data → body of the request
 * @param {string[]} [force] keys that go along although unchanged (a prefilled suggestion, a rating to confirm)
 * @returns {Object<string, any>}
 */
function formChangesDiff(form, build, force = []) {
  const now = build(formData(form)), before = build(formChangesStartData(form));
  return Object.fromEntries(Object.entries(now).filter(([k, v]) => force.includes(k) || formChangesText(v) !== formChangesText(before[k])));
}
/** Caption of the field behind a key. @param {HTMLFormElement} form @param {string} key @returns {string} */
function formChangesLabel(form, key) {
  if (FORM_CHANGES_NAMES[key]) return FORM_CHANGES_NAMES[key];
  const el = /** @type {any} */ (form.elements.namedItem(key));
  const label = el?.closest?.('label, .field');
  const name = label?.querySelector('.field-name')?.textContent || [...(label?.childNodes || [])].map((n) => n.textContent.trim()).find(Boolean);
  return name ? name.replace('*', '').trim() : 'Ein Feld';
}
/** A value as the user knows it. @param {HTMLFormElement} form @param {string} key @param {any} v @returns {string} */
function formChangesShown(form, key, v) {
  const el = /** @type {any} */ (form.elements.namedItem(key));
  if (el?.type === 'checkbox' || typeof v === 'boolean') return v && v !== '0' ? 'ja' : 'nein';
  if (formChangesText(v) === '') return 'leer';
  if (typeof v === 'object') return 'anders';
  const option = [...(el?.options || [])].find((o) => o.value === String(v));
  if (option) return `„${option.textContent.trim()}“`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmtDate(String(v));
  return typeof v === 'number' ? String(v).replace('.', ',') : `„${formChangesShort(String(v))}“`;
}
/** Characters of a value that the question names: a long note would fill the screen of a phone. */
const FORM_CHANGES_SHOWN_MAX = 60;
/** A long text cut at the end, without line breaks. @param {string} text @returns {string} */
function formChangesShort(text) {
  const chars = [...text.replace(/\s+/g, ' ').trim()];
  return chars.length > FORM_CHANGES_SHOWN_MAX ? `${chars.slice(0, FORM_CHANGES_SHOWN_MAX).join('').trimEnd()} …` : chars.join('');
}
/** The record as the server holds it now; throws if it is gone, null if it cannot be read (offline: saving reports that). */
async function formChangesCurrent(form, load) {
  try {
    const row = await load();
    if (row) return row;
  } catch (e) { if (e.status !== FORM_CHANGES_NOT_FOUND) return null; }
  formRequiredHint(form, FORM_CHANGES_GONE);
  throw new Error(FORM_CHANGES_GONE);
}
/** Ask before a field is overwritten that was changed elsewhere. @returns {boolean} false = stay in the window */
function formChangesAsk(form, body, seen, current) {
  /** A password field: never named in the question. */
  const secret = (/** @type {string} */ k) => /** @type {any} */ (form.elements.namedItem(k))?.type === 'password'; // never shown
  const lines = Object.keys(body).filter((k) => k in current && !secret(k) && !formChangesSame(current[k], seen[k]) && !formChangesSame(current[k], body[k]))
    .map((k) => `• ${formChangesLabel(form, k)}: dort jetzt ${formChangesShown(form, k, current[k])}, bei dir ${formChangesShown(form, k, body[k])}`);
  return !lines.length || formChangesConfirm(lines);
}
/**
 * A request from a window that another device may have overtaken (booked, merged, deleted): say why and let the page behind show the state of now.
 * @param {() => Promise<any>} send
 * @param {() => any} redraw
 * @returns {Promise<any>} the answer, null if the server refused for that reason
 */
async function formChangesOvertaken(send, redraw) {
  try { return await send(); } catch (e) {
    if (e.status !== FORM_CHANGES_NOT_FOUND && e.status !== 409) throw e;
    fail(e);
    redraw();
    return null;
  }
}
/** The question itself. @param {string[]} lines @returns {boolean} */
const formChangesConfirm = (lines) => confirm(`Das hat sich inzwischen anderswo geändert:\n\n${lines.join('\n')}\n\nMit deinen Werten überschreiben?`);
// One-tap buttons write without a window: they read the record again first, because the page may be older than the server.
const FORM_CHANGES_TAP_GONE = 'Diesen Eintrag gibt es hier nicht mehr. Jemand hat ihn inzwischen erledigt oder gelöscht.';
/** Of the watched fields, those that differ now. @param {any} seen @param {any} now @param {string[]} fields @returns {string[]} */
const formChangesDiffers = (seen, now, fields) => fields.filter((k) => !formChangesSame(now[k], seen[k]));
/** The record as the server holds it now. Without a connection the one shown (booking offline must work), null if it is gone. */
async function formChangesTapRead(seen, load) {
  try {
    const now = await load();
    return offlineSince ? seen : now || null;
  } catch (e) { return e.status === FORM_CHANGES_NOT_FOUND ? null : seen; } // deleted: null; no connection: the booking must still be possible
}
/** Does the state of now speak against the tap? Says why or asks. @returns {boolean} true = write nothing */
function formChangesTapStop(seen, now, { lines, done }) {
  if (!now) { toast(FORM_CHANGES_TAP_GONE); return true; }
  if (done?.(now) && !done(seen)) { toast('Das ist inzwischen schon erledigt'); return true; }
  const changed = lines ? lines(seen, now) : [];
  return changed.length > 0 && !confirm(`Das hat sich inzwischen anderswo geändert:\n\n${changed.join('\n')}\n\nTrotzdem weitermachen?`);
}
/**
 * Check before a one-tap button writes. Nothing changed = no question.
 * @param {any} seen the record as the page shows it
 * @param {object} opt
 * @param {() => Promise<any>} opt.load reads that record again
 * @param {(seen: any, now: any) => string[]} [opt.lines] what changed, one line each
 * @param {(x: any) => boolean} [opt.done] is what the tap wants already so?
 * @param {() => any} opt.redraw shows the state of now when nothing is written
 * @returns {Promise<any>} the record as it is now, null = write nothing
 */
async function formChangesTap(seen, { load, lines, done, redraw }) {
  const now = await formChangesTapRead(seen, load);
  if (!formChangesTapStop(seen, now, { lines, done })) return now;
  redraw();
  return null;
}
/**
 * What to send for an edit: the changed fields, checked against the record as it is now.
 * @param {HTMLFormElement} form
 * @param {object} opt
 * @param {(d: Object<string, any>) => Object<string, any>} opt.build form data → body of the request
 * @param {Object<string, any>} [opt.seen] the record the window was opened with (without: what the fields showed)
 * @param {() => Promise<any>} [opt.load] reads that record again (without: no question)
 * @param {string[]} [opt.force] keys that go along although unchanged
 * @returns {Promise<{ body: Object<string, any>, current: any }|null>} null = the user keeps the window; an empty body = nothing to send
 */
async function formChangesCheck(form, { build, seen, load, force }) {
  const body = formChangesDiff(form, build, force);
  if (!load || !Object.keys(body).length) return { body, current: null };
  const current = await formChangesCurrent(form, load);
  return !current || formChangesAsk(form, body, seen || build(formChangesStartData(form)), current) ? { body, current } : null;
}
/**
 * A form that saves settings: send the changed ones only, ask if one was changed elsewhere meanwhile.
 * @param {HTMLFormElement} form
 * @param {(d: Object<string, any>) => Object<string, any>} build form data → settings
 * @param {Object<string, any>} seen settings as the page showed them
 * @returns {Promise<boolean>} true = saved
 */
async function formChangesSettings(form, build, seen) {
  const force = state.settings.unreadable_settings; // an unchanged default replaces the unreadable value too
  const edit = await formChangesCheck(form, { build, seen, load: () => api('GET', 'settings'), force });
  if (!edit) return false;
  if (!Object.keys(edit.body).length) { toast('Nichts geändert'); return false; }
  state.settings = await api('PUT', 'settings', edit.body);
  formChangesRemember(form);
  Object.assign(seen, state.settings);
  return true;
}
/**
 * A list that is saved as a whole (templates, rates, printers): send it only if it was changed, ask if the server's list changed as well.
 * @param {any} now the list as it is in the page
 * @param {{ page: any, stored: any }} seen the list as the page was drawn with it, and as the server held it then
 * @param {() => Promise<any>} load the server's list
 * @returns {Promise<boolean>} true = send it
 */
async function formChangesList(now, seen, load, label = 'Die Liste') {
  if (formChangesText(now) === formChangesText(seen.page)) { toast('Nichts geändert'); return false; }
  const current = await load().catch(() => seen.stored); // unreadable: saving itself reports it
  return formChangesText(current) === formChangesText(seen.stored) || formChangesConfirm([`• ${label}`]);
}
/**
 * A settings form of its own route, compared and sent under the names of its fields. Sends nothing without a change.
 * @param {HTMLFormElement} form
 * @param {object} opt
 * @param {(d: Object<string, any>) => Object<string, any>} opt.build form data → values by field name
 * @param {Object<string, any>} opt.seen the server's values as the form was drawn, by field name
 * @param {() => Promise<Object<string, any>>} opt.load reads them again
 * @param {(values: Object<string, any>) => Promise<Object<string, any>|void>} opt.send stores the whole record; returns what the server holds then
 * @returns {Promise<boolean>} false = the user keeps the form as it is
 */
async function formChangesSave(form, { build, seen, load, send }) {
  const edit = await formChangesCheck(form, { build, seen, load });
  if (!edit) return false;
  if (!Object.keys(edit.body).length) return true;
  const saved = await send(formChangesMerged(build(formData(form)), edit));
  formChangesRemember(form);
  if (saved) Object.assign(seen, saved);
  return true;
}
/**
 * A single value that has no form of its own (an address, a choice): ask if it was changed elsewhere meanwhile.
 * @param {string} label caption in the question
 * @param {{ typed: any, seen: any, load: () => Promise<any>, shown?: (v: any) => string }} opt
 * @returns {Promise<boolean>} true = send it
 */
async function formChangesOne(label, { typed, seen, load, shown = (v) => (formChangesText(v) === '' ? 'leer' : `„${v}“`) }) {
  if (formChangesSame(typed, seen)) { toast('Nichts geändert'); return false; }
  const current = await load().catch(() => seen); // unreadable: saving itself reports it
  if (formChangesSame(current, seen) || formChangesSame(current, typed)) return true;
  return formChangesConfirm([`• ${label}: dort jetzt ${shown(current)}, bei dir ${shown(typed)}`]);
}
/**
 * Fields without a form that write settings: the changed ones only, after asking about those changed elsewhere meanwhile.
 * @param {Object<string, any>} body key → value
 * @param {Object<string, any>} fields key → field
 * @param {Object<string, any>} seen the server's settings as the page was drawn (a field may show an example or a default instead)
 * @param {string[]} [force] keys that go along although unchanged (a shown example that is not stored yet)
 * @returns {Promise<Object<string, any>|null>} null = the user keeps the fields as they are
 */
async function formChangesTexts(body, fields, seen, force = []) {
  const changed = { ...formChangesOnly(body, fields), ...Object.fromEntries(force.map((k) => [k, body[k]])) }, keys = Object.keys(changed);
  if (!keys.length) return changed;
  const current = await api('GET', 'settings').catch(() => ({})); // unreadable: saving itself reports it
  const lines = keys.filter((k) => k in current && !formChangesSame(current[k], seen[k]) && !formChangesSame(current[k], changed[k]))
    .map((k) => `• ${(fields[k].closest('label')?.textContent.trim() || 'Ein Feld').split(/[\n(]/)[0].trim()}: dort jetzt ${formChangesStored(current[k])}`);
  return !lines.length || formChangesConfirm(lines) ? changed : null;
}
/** A stored setting as the question names it; a whole table is just „anders“. @param {any} v @returns {string} */
const formChangesStored = (v) => (typeof v === 'object' && v ? 'anders' : `„${formChangesText(v)}“`);
/** One entry of a list the server only hands out as a whole. @param {Promise<any[]>} list @param {number} id @returns {Promise<any>} */
const formChangesRow = async (list, id) => (await list).find((x) => x.id === id);
/** For routes that replace the whole record: untouched fields carry what the server holds now. */
const formChangesMerged = (full, { body, current }) => Object.fromEntries(Object.entries(full)
  .map(([k, v]) => [k, !(k in body) && current && k in current ? current[k] : v]));
/** What a field was drawn with (or held at the first touch). @param {any} el @returns {any} */
function formChangesDrawn(el) {
  if (el.formStart !== undefined) return el.formStart;
  if (el.type === 'checkbox' || el.type === 'radio') return el.defaultChecked;
  return el.options ? ([...el.options].find((o) => o.defaultSelected) || el.options[0])?.value : el.defaultValue;
}
/** For fields without a form: keep the keys whose field was changed. @param {Object<string, any>} body @param {Object<string, any>} fields key → field */
const formChangesOnly = (body, fields) => Object.fromEntries(Object.entries(body)
  .filter(([k]) => formChangesValue(fields[k]) !== formChangesDrawn(fields[k])));
