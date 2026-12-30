'use strict';
// Prefix: guest
// Guest page, new or changed wish in four steps: 1 what and link, 2 colors and quantity, 3 material or "bitte beraten" (question catalog, one question per screen,
// with Back, then a suggestion), 4 note, summary, submit. The draft of a new wish stays in browser storage (sessionStorage) while the window is open.
// Needs guest.js (guestEl, guestField, guestSend, guestApp, guestInterval) and guest-wishes.js (guestDetail). All texts via textContent; what the server reports goes into the
// error field.
const GUEST_DRAFT = 'guestWishDraft';
/** The text of an unfinished wish also stays in localStorage, per account, this long after the last change */
const GUEST_DRAFT_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** Name of the signed-in account (names are unique): a kept draft belongs to it */
let guestOwner = '';
const GUEST_STEP_TITLE = ['Was soll gedruckt werden?', 'Farben und Anzahl', 'Material', 'Notiz und Zusammenfassung'];
/** Number of the step "Material" */
const GUEST_STEP_MATERIAL = 3;
/** Number of the last step ("Notiz und Zusammenfassung") */
const GUEST_STEP_END = 4;
/** A wish date lies at most this many days ahead (as in the app). */
const GUEST_DATE_DAYS_MAX = 365;
/** Bytes of the form ID (16 bytes = 32 hex characters; the gateway accepts 8 to 32) */
const GUEST_REQUEST_BYTES = 16;
/** Number base of the ID (hexadecimal) */
const GUEST_HEX = 16;
/** Shape of a form ID, as the gateway accepts it */
const GUEST_REQUEST_FORM = /^[0-9a-f]{8,32}$/;
/** Visible rows of the note field */
const GUEST_NOTE_ROWS = 4;
/** Why the guest is asked again after the workshop changed its questions */
const GUEST_ASKED_AGAIN = 'Die Werkstatt hat ihre Fragen zum Material geändert. Deshalb fragen wir dich noch einmal.';
/** Why a draft with several colors goes back to the color step */
const GUEST_ONE_COLOR = 'Die Werkstatt druckt gerade nur einfarbig. Wähle eine Farbe.';
/** Sentence for the next screen about what changed since the guest entered it ('' = nothing) */
let guestNotice = '';
/** State of the wish form: input, step and the current question of the question catalog. @type {any} */
let guestE = null;
/** Choices and question catalog from the server (GET /api/wishes/options). @type {any} */
let guestOpt = null;

/**
 * Random ID per form (a11b-5): if the guest submits the same wish twice (double click, reload, network gone), the gateway creates only one.
 * @returns {string} 32 hex characters
 */
function guestRequestId() {
  const b = new Uint8Array(GUEST_REQUEST_BYTES);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(GUEST_HEX).padStart(2, '0')).join('');
}

/** Empty draft (with a new form ID). @returns {any} */
function guestEmptyDraft() {
  return {
    request_id: guestRequestId(), ref: null, step: 1, title: '', link: '', colors: [], quantity: 1, material: '', purpose: '',
    advise: false, answers: {}, question: -1, suggestion: null, note: '', wanted_by: '', file: null, images: [], sent: [], direct: false, open: {},
  };
}

/** Where the unfinished change of a wish is kept. @param {string} ref @returns {string} */
const guestEditKey = (ref) => `${GUEST_DRAFT}:${guestOwner}:edit:${ref}`;

/** The guest's answers of a change form as one text: tells whether something was changed. @param {any} e draft @returns {string} */
const guestEditMark = (e) => JSON.stringify([e.title, e.link, e.colors, e.material, e.quantity, e.purpose, e.note, e.wanted_by, e.answers, e.advise]);

/** Keep an unfinished change like the draft of a new wish; without a change nothing is kept. @returns {void} */
function guestEditSave() {
  const untouched = guestEditMark(guestE) === guestE.base && !Object.keys(guestE.open).length && !guestE.images.length;
  if (untouched) localStorage.removeItem(guestEditKey(guestE.ref));
  else localStorage.setItem(guestEditKey(guestE.ref), JSON.stringify({ saved: Date.now(), draft: guestE }));
}

/** Where the unsent message text of a wish is kept. @param {string} ref @returns {string} */
const guestMessageKey = (ref) => `${GUEST_DRAFT}:${guestOwner}:msg:${ref}`;

/** Keep the unsent message text like a wish draft (30 days); an emptied field drops it. @param {string} ref @param {string} text @returns {void} */
function guestMessageKeep(ref, text) {
  try {
    if (!text) localStorage.removeItem(guestMessageKey(ref));
    else if (guestOwner) localStorage.setItem(guestMessageKey(ref), JSON.stringify({ saved: Date.now(), draft: text }));
  } catch { /* storage blocked or full: the text stays in the field */ }
}

/** The unsent message text of this wish, or an empty string. @param {string} ref @returns {string} */
function guestMessageKept(ref) {
  try {
    guestDraftSweep();
    return String(JSON.parse(localStorage.getItem(guestMessageKey(ref)) || 'null')?.draft ?? '');
  } catch { return ''; /* storage blocked or broken entry */ }
}

/** Forget the kept change of one wish, or all kept changes and message texts of this account. @param {string} [ref] @returns {void} */
function guestEditDrop(ref) {
  try {
    if (ref) { localStorage.removeItem(guestEditKey(ref)); return; }
    Object.keys(localStorage).filter((k) => k.startsWith(guestEditKey('')) || k.startsWith(guestMessageKey(''))).forEach((k) => localStorage.removeItem(k));
  } catch { /* storage blocked: nothing to delete */ }
}

/** The kept change of this wish, if the wish still says what it said when the change began. @param {any} fresh draft from the wish @returns {any} */
function guestEditKept(fresh) {
  try {
    guestDraftSweep();
    const kept = JSON.parse(localStorage.getItem(guestEditKey(fresh.ref)) || 'null')?.draft;
    if (!kept || kept.base !== fresh.base) return null;
    // the file and the photos already sent are what the gateway holds now
    return { ...fresh, ...kept, sent: fresh.sent, file: fresh.file, had_colors: fresh.had_colors };
  } catch { return null; /* storage blocked or broken entry */ }
}

/** Store the draft in browser storage (if storage fails, it stays in memory only). @returns {void} */
function guestDraftSave() {
  try {
    if (guestE.ref) { guestEditSave(); return; }
    sessionStorage.setItem(GUEST_DRAFT, JSON.stringify({ ...guestE, owner: guestOwner })); // the tab may see another account next
    if (typeof guestOldDraftRemove === 'function') guestOldDraftRemove();
    // the text only: uploaded files and photos stay with this tab
    if (guestOwner) localStorage.setItem(`${GUEST_DRAFT}:${guestOwner}`, JSON.stringify({ saved: Date.now(), draft: { ...guestE, file: null, images: [] } }));
  } catch { /* storage blocked or full: draft stays in memory */ }
}

/** Remove one kept draft if it is older than 30 days or unreadable. @param {string} key @returns {void} */
function guestDraftExpire(key) {
  const saved = Number(JSON.parse(localStorage.getItem(key) || 'null')?.saved);
  if (!(Date.now() - saved < GUEST_DRAFT_KEEP_MS)) localStorage.removeItem(key);
}

/** Drop kept drafts older than 30 days, of every account. @returns {void} */
function guestDraftSweep() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(`${GUEST_DRAFT}:`)).forEach(guestDraftExpire);
  } catch { /* storage blocked or broken entry: nothing to sweep */ }
}

/** The draft this account left behind on this device (signed out tab, browser closed). @returns {any} */
function guestDraftKept() {
  guestDraftSweep();
  return JSON.parse(localStorage.getItem(`${GUEST_DRAFT}:${guestOwner}`) || 'null')?.draft ?? null;
}

/** Read the stored draft; unusable content is discarded. @returns {any} */
function guestDraftRead() {
  try {
    const tab = JSON.parse(sessionStorage.getItem(GUEST_DRAFT) || 'null');
    // another account may have left its draft in the tab (session ran out, then someone else signed in): that one is not taken
    const e = (tab?.owner && tab.owner !== guestOwner ? null : tab) || (typeof guestOldDraftRead === 'function' ? guestOldDraftRead() : null)
      || (typeof guestDraftKept === 'function' ? guestDraftKept() : null);
    if (!e || typeof e !== 'object' || e.ref || !Array.isArray(e.colors)) return guestEmptyDraft();
    const empty = guestEmptyDraft();
    // The ID is kept with the draft (also after reload); a missing or broken one is replaced by a new one.
    return { ...empty, ...e, request_id: GUEST_REQUEST_FORM.test(String(e.request_id)) ? e.request_id : empty.request_id };
  } catch { return guestEmptyDraft(); } // no draft or broken draft: start over
}

/** Delete the draft (after submit, discard, sign-out and account deletion). @param {boolean} [edits] also unfinished changes and messages @returns {void} */
function guestDraftDelete(edits) {
  if (edits) guestEditDrop();
  try {
    sessionStorage.removeItem(GUEST_DRAFT);
    localStorage.removeItem(`${GUEST_DRAFT}:${guestOwner}`);
    if (typeof guestOldDraftRemove === 'function') guestOldDraftRemove();
  } catch { /* storage blocked: nothing to delete */ }
}

/** Did the guest ask for advice? Kept answers say so, too: they are sent only with advice. @param {any} w @returns {boolean} */
const guestAskedAdvice = (w) => w.purpose === 'advice' || Object.keys(w.answers || {}).length > 0;

/** Draft from an existing wish (editing). @param {any} w @returns {any} */
function guestDraftFromWish(w) {
  return { ...guestEmptyDraft(), ref: w.ref, title: w.title, link: w.link || '', colors: w.colors || [], quantity: w.quantity, material: w.material || '', purpose: w.purpose || '',
    advise: guestAskedAdvice(w),
    answers: w.answers || {}, suggestion: w.advice, note: w.note || '', wanted_by: w.wanted_by || '', file: w.file || null,
    sent: w.images || [], had_colors: (w.colors || []).length,
    step: GUEST_STEP_END, direct: true }; // editing starts at the summary: only re-ask the part that changes
}

/** Drop the answers whose question or answer the catalog no longer has. @returns {boolean} true if one was dropped */
function guestAnswersDrop() {
  const all = Object.entries(guestE.answers);
  const known = all.filter(([q, a]) => guestOpt.catalog.questions.some((f) => f.id === q && f.answers.some((x) => x.id === a)));
  guestE.answers = Object.fromEntries(known);
  return known.length < all.length;
}

/**
 * Fit the draft to the current question catalog: old answers go, and the guest goes to the first open question (the last one if none is open).
 * @returns {boolean} true if the guest is asked again
 */
function guestCatalogFit() {
  const ask = guestOpt.catalog.questions;
  const dropped = guestAnswersDrop();
  const open = ask.findIndex((f) => !guestE.answers[f.id]);
  // a new question before the current one, or questions gone so that the screen would show a suggestion nobody asked for
  const beyond = guestE.question >= ask.length && !guestE.suggestion;
  const skipped = guestE.step === GUEST_STEP_MATERIAL && (open >= 0 ? open < guestE.question : beyond);
  if (!dropped && !skipped) return false;
  guestE.suggestion = null;
  if (!guestE.advise || guestE.step < GUEST_STEP_MATERIAL) { guestE.question = -1; return false; }
  guestE.step = GUEST_STEP_MATERIAL;
  guestE.question = open >= 0 ? open : ask.length - 1;
  return true;
}

/** Colors the guest may choose: the workshop's limit, but never fewer than the wish already has. @returns {number} */
const guestColorsMax = () => Math.max(guestOpt.limits.colors, guestE.had_colors || 0);

/** A new wish with more colors than the workshop prints goes back to the color step. @returns {boolean} true if it has too many */
function guestColorsFit() {
  if (guestE.colors.length <= guestColorsMax()) return false;
  if (guestE.step > 2) { guestE.step = 2; guestE.question = -1; }
  return true;
}

/** Fit the draft to what the workshop offers now and note why the guest is asked again. @returns {boolean} true if the screen changes */
function guestDraftFit() {
  const reasons = [];
  if (guestCatalogFit()) reasons.push(GUEST_ASKED_AGAIN);
  if (guestColorsFit()) reasons.push(GUEST_ONE_COLOR);
  guestNotice = reasons.join(' ');
  return reasons.length > 0;
}

/** After a refusal: did the workshop change the form meanwhile? Then show the fitted draft. @returns {Promise<boolean>} true if redrawn */
async function guestFormReload() {
  const r = await guestSend('/api/wishes/options');
  if (r.status !== 200) return false;
  guestOpt = r.data;
  if (!guestDraftFit()) return false;
  guestNewShow();
  return true;
}

/** Error field (read out immediately by screen readers). @returns {HTMLElement} */
function guestErrorField() {
  const p = guestEl('p', '', 'error');
  p.setAttribute('role', 'alert');
  return p;
}

/**
 * Button row: Back (if there is a step before), Next and Cancel.
 * @param {(() => void)|null} back
 * @param {string} nextText
 * @param {() => void} next
 * @returns {HTMLElement}
 */
function guestNav(back, nextText, next) {
  const z = guestEl('div', '', 'actions');
  if (back) {
    const b = guestEl('button', 'Zurück', 'secondary');
    b.addEventListener('click', back);
    z.append(b);
  }
  const w = guestEl('button', nextText);
  w.addEventListener('click', () => guestWithLock(w, async () => { await next(); }));
  // A new wish stays as a draft (New wish continues there); the button says so. A change the guest cancels is discarded.
  const from = guestEl('button', guestE.ref ? 'Abbrechen' : 'Später weitermachen', 'secondary');
  from.addEventListener('click', () => { if (guestE.ref) guestEditDrop(guestE.ref); else guestDraftSave(); guestStart(); });
  z.append(w, from);
  return z;
}

/**
 * Radio group with a label.
 * @param {string} name
 * @param {string} legende
 * @param {Array<{ value: string, text: string }>} entries
 * @param {string} chosen
 * @returns {HTMLFieldSetElement}
 */
function guestRadios(name, legende, entries, chosen) {
  const fs = /** @type {HTMLFieldSetElement} */ (guestEl('fieldset'));
  fs.append(guestEl('legend', legende));
  entries.forEach((e, i) => {
    const l = guestEl('label', '', 'inline');
    const r = /** @type {HTMLInputElement} */ (guestEl('input'));
    Object.assign(r, { type: 'radio', name, value: e.value, id: `${name}-${i}`, checked: e.value === chosen });
    l.append(r, guestEl('span', e.text));
    fs.append(l);
  });
  return fs;
}

/** Chosen value of a radio group (empty if nothing is chosen). @param {HTMLElement} root @param {string} name @returns {string} */
function guestRadioValue(root, name) {
  const r = /** @type {HTMLInputElement|null} */ (root.querySelector(`input[name="${name}"]:checked`));
  return r ? r.value : '';
}

/** Screen of the form: step and, in the material advice, the question. @returns {string} */
const guestScreenKey = () => `${guestE.step}:${guestE.question}`;

/** Inputs whose content the guest would lose on leaving (files and photos are kept on their own). @param {HTMLElement} card @returns {HTMLInputElement[]} */
const guestInputs = (card) => /** @type {HTMLInputElement[]} */ ([...card.querySelectorAll('input, select')]).filter((f) => f.type !== 'file');

/** Is it a box or a dot to tick? @param {HTMLInputElement} f @returns {boolean} */
const guestTicks = (f) => f.type === 'checkbox' || f.type === 'radio';

/** Name of an input inside its screen. @param {HTMLInputElement} f @returns {string} */
const guestInputKey = (f) => (guestTicks(f) ? `${f.type}:${f.value}` : f.id);

/** Keep what is typed or ticked on the open screen, before "Weiter" has checked it. @param {HTMLElement} card @returns {void} */
function guestInputsKeep(card) {
  guestE.open[guestScreenKey()] = Object.fromEntries(guestInputs(card).map((f) => [guestInputKey(f), guestTicks(f) ? f.checked : f.value]));
  guestDraftSave();
}

/** Put the kept content back into the fields of this screen and keep it up to date from now on. @param {HTMLElement} card @returns {void} */
function guestInputsFollow(card) {
  const kept = guestE.open[guestScreenKey()] || {};
  for (const f of guestInputs(card)) {
    const key = guestInputKey(f);
    if (!(key in kept)) continue;
    if (guestTicks(f)) f.checked = kept[key];
    else f.value = kept[key];
  }
  if (!guestInputs(card).length) return;
  card.addEventListener('input', () => guestInputsKeep(card));
  card.addEventListener('change', () => guestInputsKeep(card));
}

/** Step 1: title and link. @param {HTMLElement} card @returns {() => boolean} Check for "Weiter" */
function guestStep1(card) {
  const title = guestField('guest-title', 'Was soll gedruckt werden? (Pflicht)', 'text', 'off', card);
  const link = guestField('guest-link', 'Link zum Modell (beginnt mit „https“ oder „http“, freiwillig)', 'text', 'off', card);
  title.maxLength = guestOpt.limits.title;
  link.maxLength = guestOpt.limits.link;
  title.value = guestE.title;
  link.value = guestE.link;
  const error = guestErrorField();
  card.append(error);
  // l12-5 / l12d3-7: with files on, the file card says what is accepted (and that photos come later); without files the note stands alone
  if (!guestImagesOn() && (!guestOpt.files || !guestOpt.files.enabled)) {
    card.append(guestEl('p', 'Fotos lassen sich hier noch nicht schicken. Beschreibe das Teil am Ende in der Notiz oder gib einen Link an.', 'hint photo-hint'));
  }
  const fileCard = guestFileCard(); // the model right at the start: whoever has a file needs no link and no further details
  const imageCard = guestImageCard({ id: 'guest-image', list: guestE.images, sent: guestE.sent, waiting: guestWaiting, changed: guestDraftSave,
    title: 'Fotos vom Teil mitschicken (freiwillig)' });
  card.append(...[fileCard, imageCard].filter((c) => c !== null));
  return () => {
    guestE.title = title.value.trim();
    guestE.link = link.value.trim();
    if (!guestE.title) { error.textContent = 'Sag, was gedruckt werden soll.'; return false; }
    if (guestE.link && !/^https?:\/\//i.test(guestE.link)) { error.textContent = 'Der Link muss mit „https“ oder „http“ beginnen.'; return false; }
    return true;
  };
}

/**
 * Color field as a box: color swatch (valid color code only) and name.
 * @param {{ name: string, hex: string|null }} f
 * @param {number} i
 * @param {boolean} on
 * @returns {HTMLElement}
 */
function guestColorSelection(f, i, on) {
  const l = guestEl('label', '', 'inline');
  const c = /** @type {HTMLInputElement} */ (guestEl('input'));
  Object.assign(c, { type: 'checkbox', id: `guest-swatch-${i}`, value: f.name, checked: on });
  c.dataset.hex = f.hex || '';
  l.append(c);
  if (f.hex && /^#[0-9a-f]{6}$/i.test(f.hex)) { // a dot only with a known colour: a white one would be a wrong statement
    const sample = guestEl('span', '', 'swatch');
    sample.style.backgroundColor = f.hex;
    l.append(sample);
  }
  l.append(guestEl('span', f.name));
  return l;
}

/** Step 2: colors from the offer (up to four, or one), a custom color and the quantity. @param {HTMLElement} card @returns {() => boolean} */
function guestStep2(card) {
  const fs = guestColorBoxes(card);
  const free = guestField('guest-color-free', 'Andere Farbe (Name, freiwillig)', 'text', 'off', card);
  free.maxLength = guestOpt.limits.color_name;
  const count = guestField('guest-quantity', `Anzahl (1 bis ${guestOpt.limits.quantity})`, 'number', 'off', card);
  Object.assign(count, { min: 1, max: guestOpt.limits.quantity, value: String(guestE.quantity) });
  const error = guestErrorField();
  card.append(error);
  return () => guestColorsAdopt(fs, free, count, error);
}

/** Boxes for the offered colors and, ticked, for each chosen color the workshop no longer offers. @param {HTMLElement} card @returns {HTMLElement} */
function guestColorBoxes(card) {
  const offer = guestOpt.colors;
  const own = guestE.colors.filter((x) => !offer.some((f) => f.name === x.name));
  const fs = guestEl('fieldset');
  if (!offer.length) card.append(guestEl('p', 'Die Werkstatt hat noch keine Farben eingetragen. Schreib deine Wunschfarbe in das Feld darunter.', 'hint'));
  if (!offer.length && !own.length) return fs; // l12-8: without any color there is no empty box with only a heading on the page
  const max = guestColorsMax();
  fs.append(guestEl('legend', max > 1 ? `Farben (bis zu ${max})` : 'Farbe (eine)'));
  [...offer, ...own].forEach((f, i) => fs.append(guestColorSelection(f, i, guestE.colors.some((x) => x.name === f.name))));
  card.append(fs);
  return fs;
}

/**
 * Keep the order the guest had (the first color is the main one in the workshop); new ones follow in the order of the boxes.
 * @param {Array<{ name: string, hex: string|null }>} chosen
 * @returns {Array<{ name: string, hex: string|null }>}
 */
function guestColorsOrder(chosen) {
  /** Position in the colors before this step. @param {{ name: string }} f @returns {number} */
  const rank = (f) => {
    const i = guestE.colors.findIndex((x) => x.name === f.name);
    return i < 0 ? guestE.colors.length : i;
  };
  return chosen.sort((a, b) => rank(a) - rank(b));
}

/**
 * Take colors and quantity from step 2 into the draft and check them.
 * @param {HTMLElement} fs
 * @param {HTMLInputElement} free
 * @param {HTMLInputElement} count
 * @param {HTMLElement} error
 * @returns {boolean}
 */
function guestColorsAdopt(fs, free, count, error) {
  const check = /** @type {HTMLInputElement[]} */ ([...fs.querySelectorAll('input:checked')]);
  const chosen = guestColorsOrder(check.map((c) => ({ name: c.value, hex: c.dataset.hex || null })));
  const added = free.value.trim();
  if (added && !chosen.some((f) => f.name === added)) chosen.push({ name: added, hex: null });
  const n = Number(count.value);
  const max = guestColorsMax();
  if (chosen.length > max) { error.textContent = max > 1 ? `Höchstens ${max} Farben.` : 'Wähle nur eine Farbe.'; return false; }
  if (!Number.isInteger(n) || n < 1 || n > guestOpt.limits.quantity) { error.textContent = `Die Anzahl muss eine ganze Zahl von 1 bis ${guestOpt.limits.quantity} sein.`;
    return false; }
  guestE.colors = chosen;
  guestE.quantity = n;
  return true;
}

/** Base kind of a material name ('PLA Matte' → 'PLA'). @param {string} name @returns {string} */
function guestBaseType(name) {
  return (/^[A-Z]+/.exec(String(name).trim().toUpperCase()) || [''])[0];
}

/** What the object is for: same keys and texts as in the app (lib/inventory/material-help.js, the test compares). */
const GUEST_PURPOSES = [['decor', 'Deko / drinnen'], ['outdoor', 'draußen, Sonne und Wetter'], ['sturdy', 'robust, leicht biegsam, Gebrauchsteil'],
  ['heat', 'hitzefest (Auto, Spülmaschine)'], ['soft', 'weich, gummiartig']];

/** Text of a purpose key; '' for none and for the advice. @param {string} key @returns {string} */
function guestPurposeText(key) {
  return (GUEST_PURPOSES.find(([k]) => k === key) || ['', ''])[1];
}

/** Voluntary choice of the purpose. @returns {{ parts: HTMLElement[], field: HTMLSelectElement }} */
function guestPurposeField() {
  const l = guestEl('label', 'Wofür brauchst du es? (freiwillig)');
  l.setAttribute('for', 'guest-purpose');
  const field = /** @type {HTMLSelectElement} */ (guestEl('select'));
  field.id = 'guest-purpose';
  for (const [value, text] of [['', 'keine Angabe'], ...GUEST_PURPOSES]) {
    const o = /** @type {HTMLOptionElement} */ (guestEl('option', text));
    o.value = value;
    field.append(o);
  }
  field.value = guestPurposeText(guestE.purpose) ? guestE.purpose : '';
  return { parts: [l, field], field };
}

/** Day in the browser's time zone as YYYY-MM-DD, `days` from today. @param {number} days @returns {string} */
function guestLocalDay(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/**
 * Voluntary wish date, only while the workshop has wish dates switched on. The returned function takes the value into the draft; false with a message if it is out of range.
 * @param {HTMLElement} card
 * @returns {() => boolean}
 */
function guestDateField(card) {
  if (!guestOpt.dates_on) return () => true;
  const field = guestField('guest-date', 'Bis wann hättest du es gern? (freiwillig)', 'date', 'off', card);
  const [min, max] = [guestLocalDay(0), guestLocalDay(GUEST_DATE_DAYS_MAX)];
  Object.assign(field, { min, max, value: guestE.wanted_by >= min ? guestE.wanted_by : '' });
  const error = guestErrorField();
  card.append(error);
  field.addEventListener('input', () => { error.textContent = ''; });
  return () => {
    const ok = !field.validity.badInput && (!field.value || (field.value >= min && field.value <= max));
    error.textContent = ok ? '' : 'Wähle ein Datum von heute bis in einem Jahr.';
    if (ok) guestE.wanted_by = field.value;
    return ok;
  };
}

/** Step 3, selection: the workshop's material or "bitte beraten"; without an offer a free field. @param {HTMLElement} card @returns {() => boolean} */
function guestStep3(card) {
  const gone = guestE.material && !guestOpt.materials.includes(guestE.material) ? [guestE.material] : []; // keep it, do not drop it silently
  const entries = [...guestOpt.materials, ...gone].map((m) => ({ value: `m:${m}`, text: m }));
  entries.push({ value: 'advise', text: 'Weiß ich nicht, bitte beraten' });
  const chosen = guestE.advise ? 'advise' : guestE.material ? `m:${guestE.material}` : '';
  card.append(guestRadios('guest-material', 'Welches Material soll es sein?', entries, chosen));
  card.append(guestEl('p', 'Wenn du nichts wählst, sucht die Werkstatt das passende Material aus.', 'hint'));
  const purpose = guestPurposeField();
  card.append(...purpose.parts);
  const dateTake = guestDateField(card);
  return () => {
    if (!dateTake()) return false;
    const w = guestRadioValue(card, 'guest-material');
    guestE.advise = w === 'advise';
    guestE.material = w.startsWith('m:') ? w.slice(2) : '';
    guestE.purpose = purpose.field.value || (guestE.advise ? 'advice' : ''); // a chosen purpose stays with a request for advice
    if (guestE.advise) guestE.question = 0;
    return true;
  };
}

/** One question of the catalog, one per screen, with Back. @param {HTMLElement} card @returns {void} */
function guestQuestion(card) {
  const ask = guestOpt.catalog.questions;
  const f = ask[guestE.question];
  card.append(guestRadios('guest-question', f.text, f.answers.map((a) => ({ value: a.id, text: a.text })), guestE.answers[f.id] || ''));
  const error = guestErrorField();
  /** Step "next": check the input and go to the next screen. */
  const next = async () => {
    const w = guestRadioValue(card, 'guest-question');
    if (!w) { error.textContent = 'Wähle eine Antwort.'; return; }
    guestE.answers[f.id] = w;
    delete guestE.open[guestScreenKey()];
    if (guestE.question + 1 < ask.length) { guestE.question += 1; guestNewShow(); return; }
    if (await guestAdvise(error)) guestNewShow();
  };
  /** One question back, from the first question back to the material. */
  const back = () => { guestE.question = guestE.question > 0 ? guestE.question - 1 : -1; guestNewShow(); };
  card.append(error, guestNav(back, guestE.question + 1 < ask.length ? 'Weiter' : 'Vorschlag zeigen', next));
}

/**
 * Fetch a suggestion for the answers from the server; on an error the message goes into the error field and the question stays.
 * @param {HTMLElement} error
 * @returns {Promise<boolean>}
 */
async function guestAdvise(error) {
  const r = await guestSend('/api/wishes/advise', { answers: guestE.answers });
  if (r.status === 400 && await guestFormReload()) return false;
  if (r.status !== 200) { error.textContent = r.data.error || 'Das hat nicht geklappt.'; return false; }
  guestE.suggestion = r.data;
  guestE.question = guestOpt.catalog.questions.length;
  return true;
}

/** Show the advice suggestion: accept it or choose by yourself (on a follow-up question the workshop gets in touch). @param {HTMLElement} card @returns {void} */
function guestSuggestion(card) {
  const v = guestE.suggestion;
  if (v.query || !v.suggestion) {
    /** Back to the last question. */
    const back = () => { guestE.question = guestOpt.catalog.questions.length - 1; guestNewShow(); };
    card.append(guestEl('p', v.rationale), guestNav(back, 'Weiter', () => { guestE.material = ''; guestE.step = GUEST_STEP_END; guestNewShow(); }));
    return;
  }
  card.append(guestEl('p', `Mein Vorschlag: ${v.suggestion}`, 'suggestion'), guestEl('p', v.rationale));
  if (v.alternatives.length) card.append(guestEl('p', `Alternativen: ${v.alternatives.join(', ')}`, 'hint'));
  /** Step "take": check the input and go to the next screen. */
  const takeInput = () => {
    const matching = guestOpt.materials.find((m) => guestBaseType(m) === v.suggestion);
    guestE.material = matching || v.suggestion;
    guestE.step = GUEST_STEP_END;
    guestNewShow();
  };
  /** Leave the advice and choose the material yourself. */
  const self = () => { guestE.advise = false; guestE.question = -1; guestE.suggestion = null; guestE.purpose = ''; guestNewShow(); };
  const nein = guestEl('button', 'Selbst wählen', 'secondary');
  nein.addEventListener('click', self);
  card.append(guestNav(() => { guestE.question = guestOpt.catalog.questions.length - 1; guestNewShow(); }, 'Vorschlag übernehmen', takeInput), nein);
}

/** Jump to a step and return from there to the summary (when editing). @param {number} step @returns {void} */
function guestSpringTo(step) {
  guestE.step = step;
  guestE.question = -1;
  guestNewShow();
}

/**
 * Summary row; when editing with a button that reopens only this part.
 * @param {HTMLElement} dl
 * @param {string} name
 * @param {string} value
 * @param {number} step
 * @returns {void}
 */
function guestSummaryRow(dl, name, value, step) {
  if (!guestE.direct) { guestDetailRow(dl, name, value); return; }
  const dd = guestEl('dd', '', 'change-row'); // even an empty entry gets its row with the change button (l11-a5)
  const buttonEl = guestEl('button', 'Ändern', 'secondary');
  buttonEl.setAttribute('aria-label', `${name} ändern`);
  buttonEl.addEventListener('click', () => guestSpringTo(step));
  dd.append(guestEl('span', value || 'nicht angegeben'), buttonEl);
  dl.append(guestEl('dt', name), dd);
}

/** Sentence about the photos in the summary (newly uploaded, already sent). @returns {string} */
function guestImagesText() {
  const fresh = guestE.images.length ? `${guestE.images.length} neu` : '';
  const sent = guestE.sent.length ? `${guestE.sent.length} schon gesendet` : '';
  return [fresh, sent].filter(Boolean).join(', ');
}

/** Summary of the wish before submitting. @returns {HTMLElement} */
function guestSummary() {
  const dl = guestEl('dl', '', 'details');
  const material = guestE.material || (guestE.advise ? 'Die Werkstatt berät dich' : 'Die Werkstatt sucht es aus');
  guestSummaryRow(dl, 'Was', guestE.title, 1);
  guestSummaryRow(dl, 'Link', guestE.link, 1);
  guestSummaryRow(dl, 'Farben', guestE.colors.map((f) => f.name).join(', ') || 'keine Angabe', 2);
  guestSummaryRow(dl, 'Anzahl', String(guestE.quantity), 2);
  guestSummaryRow(dl, 'Material', material, GUEST_STEP_MATERIAL);
  if (guestPurposeText(guestE.purpose)) guestSummaryRow(dl, 'Wofür', guestPurposeText(guestE.purpose), GUEST_STEP_MATERIAL);
  if (guestOpt.dates_on && (guestE.wanted_by || guestE.direct)) guestSummaryRow(dl, 'Wunschtermin', guestE.wanted_by ? guestDayText(guestE.wanted_by) : '', GUEST_STEP_MATERIAL);
  if (!guestE.direct || (guestOpt.files && guestOpt.files.enabled)) guestSummaryRow(dl, 'Modell', guestE.file ? guestE.file.name : '', 1);
  if (guestImagesOn()) guestSummaryRow(dl, 'Fotos', guestImagesText(), 1);
  return dl;
}

/** Body for POST or PUT from the draft (empty entries are dropped). @returns {Record<string, any>} */
function guestBody() {
  const k = { title: guestE.title, colors: guestE.colors, quantity: guestE.quantity };
  if (guestE.link) k.link = guestE.link;
  if (guestE.material) k.material = guestE.material;
  if (guestE.purpose) k.purpose = guestE.purpose;
  if (guestE.note) k.note = guestE.note;
  if (guestImagesOn() && guestE.images.length) k.images = guestE.images.map((/** @type {{ id: string }} */ b) => b.id); // loose photos go with the wish
  if (!guestE.ref && guestE.file) k.file_id = guestE.file.id; // attach the loosely uploaded file to the new wish
  if (!guestE.ref && guestE.request_id) k.request_id = guestE.request_id; // same ID on resubmit: one wish, not two
  if (Object.keys(guestE.answers).length && guestE.advise) k.answers = guestE.answers;
  if (guestE.wanted_by && guestE.wanted_by >= guestLocalDay(0)) k.wanted_by = guestE.wanted_by;
  return k;
}

/** Submit the wish (new) or save the change; then show the wish. @param {HTMLElement} error @returns {Promise<void>} */
async function guestSubmit(error) {
  const fresh = !guestE.ref;
  const r = await guestSend(fresh ? '/api/wishes' : `/api/wishes/${guestE.ref}`, guestBody(), { method: fresh ? 'POST' : 'PUT' });
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status === 400 && await guestFormReload()) return;
  if (r.status !== 200) { error.textContent = r.data.error || 'Das hat nicht geklappt. Dein Entwurf bleibt erhalten.'; return; }
  const ref = r.data.ref;
  if (fresh) guestDraftDelete(); // saving a change keeps a half-written new wish
  else guestEditDrop(ref);
  guestE = null;
  await guestDetail(ref);
  // Confirmation so it is clear that it worked (audit run 11 D2, B5)
  const head = guestApp.querySelector('h1');
  if (head) head.after(guestEl('p', fresh ? 'Dein Wunsch ist angekommen. Die Werkstatt schaut ihn sich an und meldet sich hier.' : 'Deine Änderung ist gespeichert.',
    'message-ok'));
}

/** Step 4: note, summary, submit. @param {HTMLElement} card @returns {void} */
function guestStep4(card) {
  const l = guestEl('label', 'Notiz für die Werkstatt (freiwillig)');
  l.setAttribute('for', 'guest-note');
  const note = /** @type {HTMLTextAreaElement} */ (guestEl('textarea'));
  Object.assign(note, { id: 'guest-note', maxLength: guestOpt.limits.note, rows: GUEST_NOTE_ROWS, value: guestE.note });
  const error = guestErrorField();
  note.addEventListener('input', () => { guestE.note = note.value; guestDraftSave(); });
  card.append(l, note);
  card.append(guestEl('h2', 'Zusammenfassung'), guestSummary(), error);
  const back = guestE.direct ? null : () => { guestE.step = GUEST_STEP_MATERIAL; guestE.question = -1; guestNewShow(); };
  card.append(guestNav(back, guestE.ref ? 'Änderung speichern' : 'Wunsch absenden', () => guestSubmit(error)));
}

/**
 * Content of the current step into the card; returns the check for "Weiter" (or null if the step has its own buttons).
 * @param {HTMLElement} card
 * @returns {(() => boolean)|null}
 */
function guestStepContent(card) {
  if (guestE.step === 1) return guestStep1(card);
  if (guestE.step === 2) return guestStep2(card);
  if (guestE.step === GUEST_STEP_END) { guestStep4(card); return null; }
  if (!guestE.advise || guestE.question < 0) return guestStep3(card);
  if (guestE.question < guestOpt.catalog.questions.length) guestQuestion(card);
  else guestSuggestion(card);
  return null;
}

/** Line above the card: step n of 4 (when editing: what is being changed; for the advice questions with the question number). @returns {string} */
function guestStepText() {
  const title = GUEST_STEP_TITLE[guestE.step - 1];
  if (guestE.direct) return guestE.step === GUEST_STEP_END ? 'Prüfe deinen Wunsch und ändere, was nicht stimmt.' : `Du änderst: ${title}`;
  const question = guestE.step === GUEST_STEP_MATERIAL && guestE.advise && guestE.question >= 0 && guestE.question < guestOpt.catalog.questions.length
    ? `, Frage ${guestE.question + 1} von ${guestOpt.catalog.questions.length}` : '';
  return `Schritt ${guestE.step} von 4: ${title}${question}`;
}

/** Flag: the draft comes from an earlier session of the form (guestNewStart), the form says so and offers "Neu anfangen" */
let guestDraftOld = false;

/** The wish a change form started from (for "Änderung verwerfen"). @type {any} */
let guestEditWish = null;

/** Discard the unfinished wish or change, with the photos (and, for a new wish, the model) uploaded for it. @returns {Promise<void>} */
async function guestDraftDiscard() {
  const { ref, images, file } = guestE;
  if (ref) guestEditDrop(ref); else guestDraftDelete();
  guestE = ref ? guestDraftFromWish(guestEditWish) : guestEmptyDraft();
  guestDraftOld = false;
  const gone = images.map((/** @type {{ id: string }} */ b) => `/api/images/${b.id}`);
  if (!ref && file) gone.push(`/api/files/${file.id}`);
  await Promise.all(gone.map((path) => guestSend(path, undefined, { method: 'DELETE' })));
  guestNewShow();
}

/** Text of the notice about an earlier draft. @returns {string} */
function guestDraftText() {
  const start = guestE.ref ? 'Du hattest angefangen, diesen Wunsch zu ändern.' : 'Du hattest diesen Wunsch schon angefangen.';
  const photos = guestE.images.length ? ` „${guestE.ref ? 'Änderung verwerfen' : 'Neu anfangen'}“ löscht auch die neuen Fotos.` : '';
  return `${start} Du machst dort weiter, wo du aufgehört hast.${photos}`;
}

/** Notice that this is the guest's unfinished wish, with a start-over button; only when the form opens an earlier draft. @returns {HTMLElement|null} */
function guestDraftHint() {
  if (!guestDraftOld) return null;
  const box = guestEl('div', '', 'card');
  const fresh = guestEl('button', guestE.ref ? 'Änderung verwerfen' : 'Neu anfangen', 'secondary');
  fresh.addEventListener('click', () => guestWithLock(fresh, guestDraftDiscard));
  guestDraftOld = false; // only on opening, not at every step
  box.append(guestEl('p', guestDraftText(), 'hint'), fresh);
  return box;
}

/** Show the current step with progress ("Schritt 2 von 4") and the buttons. @returns {void} */
function guestNewShow() {
  guestDraftSave();
  const card = guestEl('section', '', 'card');
  guestClearErrorsOnInput(card);
  const check = guestStepContent(card);
  if (check) {
    const back = guestE.direct ? () => guestSpringTo(GUEST_STEP_END) : guestE.step > 1 ? () => { guestE.step -= 1; guestNewShow(); } : null;
    /** Step "next": check the input and go to the next screen. */
    const next = async () => {
      if (!check()) return;
      if (!(guestE.step === GUEST_STEP_MATERIAL && guestE.advise)) guestE.step = guestE.direct ? GUEST_STEP_END : guestE.step + 1;
      guestNewShow();
    };
    card.append(guestNav(back, guestE.direct ? 'Übernehmen' : 'Weiter', next));
  }
  guestInputsFollow(card);
  const hint = guestDraftHint();
  const why = guestNotice ? [guestEl('p', guestNotice, 'error')] : [];
  why.forEach((p) => p.setAttribute('role', 'alert'));
  guestNotice = ''; // said once, on the screen it leads to
  guestApp.replaceChildren(guestEl('h1', guestE.ref ? 'Wunsch ändern' : 'Neuer Wunsch'), guestEl('p', guestStepText(), 'hint step-head'), ...(hint ? [hint] : []), ...why, card);
}

/** Open the wish form: new wish (with saved draft) or an existing wish to edit. @param {any} w existing wish or null @returns {Promise<void>} */
async function guestNewStart(w) {
  guestStops();
  const r = await guestSend('/api/wishes/options');
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status !== 200) { guestApp.replaceChildren(guestEl('h1', 'Neuer Wunsch'), guestEl('p', r.data.error || 'Das Formular konnte nicht geladen werden.', 'error')); return; }
  guestOpt = r.data;
  if (!w && guestOpt.wishes_on === false) { guestApp.replaceChildren(guestEl('h1', 'Neuer Wunsch'), guestEl('p', 'Die Werkstatt nimmt gerade keine neuen Wünsche an.', 'error'));
    return; }
  await guestDraftOpen(w);
  guestNewShow();
}

/** The draft the form opens with: the unfinished one if there is one, with the photos the gateway still holds. @param {any} w wish or null @returns {Promise<void>} */
async function guestDraftOpen(w) {
  guestEditWish = w;
  guestE = w ? guestDraftFromWish(w) : guestDraftRead();
  guestDraftFit();
  let kept = null;
  if (w) {
    guestE.base = guestEditMark(guestE);
    kept = guestEditKept(guestE);
    if (kept) { guestE = kept; guestDraftFit(); }
  }
  await guestImagesAdopt();
  guestDraftOld = w ? Boolean(kept) : guestE.step > 1 || Boolean(guestE.title) || guestE.images.length > 0 || Object.keys(guestE.open).length > 0;
}
