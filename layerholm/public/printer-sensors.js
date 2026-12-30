'use strict';
/* Layerholm – sensors from Home Assistant at a printer (server: lib/power/printer-sensors.js): the values on the printer page, the workshop
   tablet and the dashboard, and the dialog "Settings › Printer" in which an admin picks them.
   Provides: psenseBoxHtml, psenseButtonHtml, psenseWireSettings.
   Depends on: basics.js (esc, api, $, $$, fail, toast), feature-switches.js (feat), forms.js (formOpenModal). */
// Prefix: psense (printer sensors) – global names of this file start with psense… (tools/global-names.mjs checks that)

/**
 * @typedef {{ label: string, text: string|null, reason: string|null, age_s: number|null }} PsenseReading
 * @typedef {{ entity: string, label: string }} PsenseChosen
 * @typedef {{ entity: string, name: string, text: string }} PsenseChoice
 */
const PSENSE_POLL_MS = 15000;
const PSENSE_PENDING_MS = 2000;
/** A remembered value older than this is not drawn again before the next answer */
const PSENSE_REUSE_MS = 30000;
const PSENSE_PER_PRINTER = 4;
const PSENSE_LABEL_MAX = 30;
const PSENSE_CHOICES_SHOWN = 30;
/** Last answer by printer. @type {Map<number, { at: number, list: PsenseReading[] }>} */
const psenseLast = new Map();
let psenseTimer = 0;

const PSENSE_MINUTE_S = 60;
const PSENSE_HOUR_S = 3600;
const PSENSE_DAY_S = 86400;
/** "seit 5 Min." for a value that has not changed for this long. @param {number} seconds @returns {string} */
function psenseAgeText(seconds) {
  if (seconds < PSENSE_MINUTE_S) return 'gerade geändert';
  if (seconds < PSENSE_HOUR_S) return `seit ${Math.floor(seconds / PSENSE_MINUTE_S)} Min.`;
  if (seconds < PSENSE_DAY_S) return `seit ${Math.floor(seconds / PSENSE_HOUR_S)} Std.`;
  const days = Math.floor(seconds / PSENSE_DAY_S);
  return `seit ${days} ${plural(days, 'Tag', 'Tagen')}`;
}
/** One line per sensor: value with age, or a dash with the reason. @param {PsenseReading[]} list @returns {string} HTML */
const psenseRowsHtml = (list) => list.map((r) => `<div class="small" data-css="overflow-wrap:anywhere"><span class="muted">${esc(r.label)}:</span> ${
  r.text === null ? `<b>–</b> <span class="muted">(${esc(r.reason)})</span>`
    : `<b>${esc(r.text)}</b>${r.age_s === null ? '' : ` <span class="muted">· ${esc(psenseAgeText(r.age_s))}</span>`}`}</div>`).join('');
/**
 * Placeholder of the values of one printer; the poll fills it.
 * @param {number} printerId
 * @returns {string} HTML (empty with the feature off)
 */
function psenseBoxHtml(printerId) {
  if (!feat('printer_sensors')) return '';
  psenseSchedule(0);
  const last = psenseLast.get(printerId);
  const rows = last && Date.now() - last.at < PSENSE_REUSE_MS ? psenseRowsHtml(last.list) : '';
  return `<div class="psense" data-psense="${printerId}" data-css="margin:6px 0">${rows}</div>`;
}
/** Start the poll unless it is already waiting. @param {number} ms @returns {void} */
function psenseSchedule(ms) {
  if (!psenseTimer) psenseTimer = window.setTimeout(psenseTick, ms);
}
/** Write the answer into every placeholder; printers without sensors stay empty. @param {(id: number) => PsenseReading[]} listOf @returns {void} */
function psenseFill(listOf) {
  $$('[data-psense]').forEach((box) => { box.innerHTML = psenseRowsHtml(listOf(Number(box.dataset.psense))); });
}
/** Ask the server while a placeholder is on the page; stops by itself when none is left. @returns {Promise<void>} */
async function psenseTick() {
  psenseTimer = 0;
  if (!$('[data-psense]')) return;
  if (document.hidden) { psenseSchedule(PSENSE_POLL_MS); return; }
  let next = PSENSE_POLL_MS;
  try {
    const answer = await api('GET', 'printer/sensors'), at = Date.now();
    psenseLast.clear();
    Object.entries(answer.printers).forEach(([id, list]) => psenseLast.set(Number(id), { at, list: /** @type {PsenseReading[]} */ (list) }));
    psenseFill((id) => psenseLast.get(id)?.list || []);
    if (answer.pending) next = PSENSE_PENDING_MS;
  } catch {
    // without an answer no value counts as current
    const gone = new Map([...psenseLast].map(([id, e]) => [id, e.list.map((r) => ({ label: r.label, text: null, reason: 'keine Verbindung zur App', age_s: null }))]));
    psenseFill((id) => gone.get(id) || []);
  }
  psenseSchedule(next);
}
/** Button on the printer card in the settings. @param {number} printerId @returns {string} HTML (empty with the feature off) */
const psenseButtonHtml = (printerId) => (feat('printer_sensors')
  ? `<div class="btn-row" data-css="margin:6px 0"><button type="button" class="btn sm" data-psense-pick="${printerId}">${
    iconHtml('thermo')} Sensoren aus Home Assistant</button></div>` : '');
/** Wire the buttons on the printer cards. @returns {void} */
function psenseWireSettings() {
  $$('[data-psense-pick]').forEach((b) => b.addEventListener('click', lockedClick(() => psenseDialog(Number(b.dataset.psensePick)))));
}
/** One chosen sensor with its short label and the buttons for the order. @param {PsenseChosen} c @param {number} i @param {PsenseChoice[]} choices @returns {string} HTML */
function psenseChosenHtml(c, i, choices) {
  const found = choices.find((x) => x.entity === c.entity);
  const name = found?.name || c.entity;
  return `<div class="item" data-css="flex-wrap:wrap;gap:6px"><span class="grow" data-css="flex:1 1 12em;min-width:0;overflow-wrap:anywhere"><b>${esc(name)}</b>
    <div class="line2">${esc(found ? found.text : 'nicht in der Liste')}</div></span>
    <input type="text" data-psense-label="${i}" maxlength="${PSENSE_LABEL_MAX}" value="${esc(c.label)}" placeholder="Kurzbezeichnung"
      aria-label="Kurzbezeichnung für ${esc(name)}">
    <button type="button" class="btn sm" data-psense-move="${i}" data-by="-1" aria-label="nach oben">▲</button>
    <button type="button" class="btn sm" data-psense-move="${i}" data-by="1" aria-label="nach unten">▼</button>
    <button type="button" class="btn sm" data-psense-drop="${i}">Entfernen</button></div>`;
}
/** Matching sensors that are not chosen yet. @param {PsenseChoice[]} choices @param {PsenseChosen[]} chosen @param {string} query @returns {string} HTML */
function psenseChoicesHtml(choices, chosen, query) {
  if (chosen.length >= PSENSE_PER_PRINTER) return `<p class="muted small">Mehr als ${PSENSE_PER_PRINTER} gehen nicht.</p>`;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = choices.filter((c) => !chosen.some((x) => x.entity === c.entity) && words.every((w) => `${c.name} ${c.entity}`.toLowerCase().includes(w)));
  const rows = hits.slice(0, PSENSE_CHOICES_SHOWN).map((c) => `<button type="button" class="item pick" data-psense-add="${esc(c.entity)}"
    data-css="width:100%;text-align:left"><span class="grow" data-css="min-width:0;overflow-wrap:anywhere"><b>${esc(c.name)}</b><div class="line2">${
      esc(c.text)} · ${esc(c.entity)}</div></span><span>+</span></button>`).join('');
  const more = hits.length > PSENSE_CHOICES_SHOWN ? `<p class="muted small">Noch ${hits.length - PSENSE_CHOICES_SHOWN} weitere, such genauer.</p>` : '';
  return rows + more || '<p class="muted small">Nichts gefunden.</p>';
}
/** Body of the dialog. @param {string|null} error reason why the list is missing @returns {string} HTML */
const psensePickBody = (error) => `${error ? `<div class="notice warn" data-css="cursor:default;display:block">${esc(error)}.
  <a data-psense-access href="${jumpTarget('power', 'pw-access')}">Zugang prüfen</a></div>` : ''}<p class="small muted" data-css="margin-top:0">` +
  `Die App liest nur und schaltet nichts. Ohne Kurzbezeichnung steht der Name aus Home Assistant da.</p>
  <div id="psense-chosen"></div>
  <label class="field">Sensor suchen<input type="search" id="psense-search" autocomplete="off" spellcheck="false"></label>
  <div id="psense-choices"></div>`;
/**
 * Draw both lists of the dialog and wire their buttons; `chosen` is changed in place.
 * @param {PsenseChosen[]} chosen
 * @param {PsenseChoice[]} choices
 * @returns {void}
 */
function psenseDraw(chosen, choices) {
  const search = /** @type {HTMLInputElement} */ ($('#psense-search'));
  $('#psense-chosen').innerHTML = chosen.map((c, i) => psenseChosenHtml(c, i, choices)).join('') || '<p class="muted small">Noch keiner gewählt.</p>';
  $('#psense-choices').innerHTML = psenseChoicesHtml(choices, chosen, search.value);
  /** Change the list and draw again. @param {() => void} change */
  const redraw = (change) => { change(); psenseDraw(chosen, choices); };
  $$('[data-psense-label]').forEach((el) => el.addEventListener('input', () => { chosen[Number(el.dataset.psenseLabel)].label = /** @type {HTMLInputElement} */ (el).value; }));
  $$('[data-psense-drop]').forEach((el) => el.addEventListener('click', () => redraw(() => chosen.splice(Number(el.dataset.psenseDrop), 1))));
  $$('[data-psense-move]').forEach((el) => el.addEventListener('click', () => redraw(() => psenseMove(chosen, Number(el.dataset.psenseMove), Number(el.dataset.by)))));
  $$('[data-psense-add]').forEach((el) => el.addEventListener('click', () => redraw(() => chosen.push({ entity: el.dataset.psenseAdd, label: '' }))));
}
/** Swap a sensor with its neighbour. @param {PsenseChosen[]} chosen @param {number} i @param {number} by -1 up, 1 down @returns {void} */
function psenseMove(chosen, i, by) {
  if (i + by < 0 || i + by >= chosen.length) return;
  [chosen[i], chosen[i + by]] = [chosen[i + by], chosen[i]];
}
/** Dialog of one printer. @param {number} printerId @returns {Promise<void>} */
async function psenseDialog(printerId) {
  let found;
  try { found = await api('GET', `printer/sensor-choices?id=${printerId}`); } catch (e) { fail(e); return; }
  const chosen = /** @type {PsenseChosen[]} */ (found.chosen);
  formOpenModal({
    title: 'Sensoren am Drucker', submitLabel: 'Speichern', body: psensePickBody(found.error),
    /** Save the list. */
    async onSubmit() {
      await api('POST', 'printer/sensors', { id: printerId, sensors: chosen });
      psenseLast.clear();
      toast('Gespeichert');
    },
  });
  $('[data-psense-access]')?.addEventListener('click', () => formModal.close());
  const search = $('#psense-search');
  search.addEventListener('keydown', (ev) => { if (/** @type {KeyboardEvent} */ (ev).key === 'Enter') ev.preventDefault(); });
  search.addEventListener('input', () => psenseDraw(chosen, found.choices));
  psenseDraw(chosen, found.choices);
}
