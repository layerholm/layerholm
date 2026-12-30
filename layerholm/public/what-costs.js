'use strict';
/* Layerholm – "What does it cost?" (feature "what_costs", server: lib/core/what-costs.js). One name, one dialog: from the
   cost calculator, the project or a print request. Result as a rounded sum ("approx. 4 €"), breakdown only on request,
   sharing via the device's share menu or as text to copy. Calculation happens only on the server. */
// Prefix: whatCosts – global names in this file are called whatCosts… or WHAT_COSTS_… (tools/global-names.mjs checks this)

/**
 * Prefill of the dialog.
 * @typedef {{ name?: string, grams?: number, seconds?: number, project_id?: number, material?: string, printer_id?: number,
 *   form?: Record<string, any> }} WhatCostsDefault form = the filled-in cost calculator, its prices and rates count
 * @typedef {{ parts: { material: number, power: number, wear: number, failed_prints: number, work: number,
 *   consumables?: number, small_parts?: number }, sum: number, rounded: number,
 *   text: string, grams: number, seconds: number, euro_per_kg: number, defaults: { watt: number, euro_h: number, source: string }, power_note?: string }} WhatCostsResult
 */
const WHAT_COSTS_NEW_CALCULATE_MS = 300; // calculate only once typing has paused briefly
const WHAT_COSTS_PARTS = [['material', 'Material'], ['power', 'Strom'], ['wear', 'Verschleiß des Druckers'],
  ['consumables', 'Verbrauchsmaterial'], ['small_parts', 'Kleinteile'], ['failed_prints', 'Fehldrucke'], ['work', 'Arbeitszeit']];
const WHAT_COSTS_SOURCE = { own: 'Werte des Druckers', model: 'Schätzwerte für das Druckermodell', general: 'allgemeine Schätzwerte',
  calculator: 'Preise und Werte aus „Schnell rechnen“' };

/**
 * Print time from "2:30" (hours:minutes) or "2,5" (hours) in seconds; empty = 0, anything else stays text so that the server refuses it.
 * @param {string} text
 * @returns {number|string}
 */
function whatCostsSeconds(text) {
  const s = String(text || '').trim();
  if (!s) return 0;
  const hm = /^(\d+):([0-5]\d|\d)$/.exec(s);
  if (hm) return Number(hm[1]) * 3600 + Number(hm[2]) * 60;
  return /^\d+([.,]\d+)?$/.test(s) ? Math.round(Number(s.replace(',', '.')) * 3600) : s;
}
/** Seconds as „2:30“. @param {number} sec @returns {string} */
const whatCostsTimeText = (sec) => (sec > 0 ? `${Math.floor(sec / 3600)}:${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}` : '');
/**
 * Select list.
 * @param {string} name
 * @param {Array<[string|number, string]>} list [value, text]
 * @param {unknown} value selected
 * @returns {string} HTML
 */
const whatCostsSelectionHtml = (name, list, value) => `<select name="${name}">${list.map(([k, t]) => `<option value="${esc(String(k))}"${String(k) === String(value ?? '')
  ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
/**
 * Content of the dialog.
 * @param {Record<string, any>} opt options of the server
 * @param {WhatCostsDefault} v
 * @returns {string} HTML
 */
function whatCostsDialogHtml(opt, v) {
  const sel = whatCostsSelectionHtml;
  return `<div class="form-grid">
      <label class="field full">Was?<input type="text" name="what_costs_name" value="${esc(v.name || '')}" placeholder="z. B. Halter fürs Fahrrad"></label>
      <label class="field full">Slicer-Datei (optional)<input type="file" name="what_costs_file" accept=".3mf,.gcode,.bgcode">
        <small class="muted">liest Zeit und Gewicht aus</small></label>
      <label class="field">Gewicht (g)<input type="text" inputmode="decimal" name="what_costs_grams" value="${v.grams ? String(v.grams).replace('.', ',') : ''}"></label>
      <label class="field">Druckzeit (h:mm)<input type="text" name="what_costs_time" value="${whatCostsTimeText(v.seconds || 0)}" placeholder="2:30"></label>
      <label class="field">Drucker${sel('what_costs_printer', opt.printers.map((p) => [p.id, p.name]), v.printer_id)}</label>
      <label class="field">Material${sel('what_costs_material', [
        ['', v.form ? 'wie bei „Schnell rechnen“' : 'Mittel aus dem Lager'], ...opt.materials.map((m) => [m, m])], v.material)}</label>
      <label class="field full feat-row">Strom mitrechnen ${grpSwitchHtml('what_costs_power', true)}</label>
      <label class="field full feat-row">Fehldrucke mitrechnen (${String(opt.failure_markup_pct).replace('.', ',')} %) ${grpSwitchHtml('what_costs_failed', true)}</label>
      <label class="field">Arbeitszeit (Minuten, optional)<input type="text" inputmode="numeric" name="what_costs_work" placeholder="aus"></label>
      <label class="field">Rundung${sel('what_costs_rounding', opt.roundings.map((r) => [r.key, r.title]), 'up_1')}</label>
    </div>
    <div class="card card-pad" id="what-costs-result" data-css="margin-top:10px;text-align:center"><span class="muted">Gewicht und Druckzeit eintragen …</span></div>`;
}
/**
 * Dialog inputs as a request.
 * @param {WhatCostsDefault} v preset (project)
 * @returns {Record<string, any>}
 */
function whatCostsRequest(v) {
  const value = (n) => /** @type {HTMLInputElement} */ ($(`#modal [name="${n}"]`)).value;
  const on = (n) => /** @type {HTMLInputElement} */ ($(`#modal [name="${n}"]`)).checked;
  return { grams: value('what_costs_grams'), seconds: whatCostsSeconds(value('what_costs_time')), printer_id: Number(value('what_costs_printer')) || null,
    material: value('what_costs_material'),
    power: on('what_costs_power'), failed_prints: on('what_costs_failed'), work_min: value('what_costs_work'), rounding: value('what_costs_rounding'), project_id: v.project_id ||
      null, ...(v.form && { form: v.form }) };
}
/**
 * Text to share.
 * @param {WhatCostsResult} r
 * @param {string} name
 * @param {boolean} withShare append the breakdown
 * @returns {string}
 */
function whatCostsText(r, name, withShare) {
  const head = `Was kostet das?${name ? ` „${name}“` : ''}: ${r.text}`;
  if (!withShare) return head;
  const rows = WHAT_COSTS_PARTS.filter(([k]) => r.parts[k] > 0).map(([k, t]) => `${t}: ${fmtEur(r.parts[k])}`);
  return [head, ...rows, `genau ${fmtEur(r.sum)}`].join('\n');
}
/**
 * Show the result: rounded sum large, breakdown to expand, share and copy.
 * @param {WhatCostsResult} r
 * @returns {string} HTML
 */
function whatCostsResultHtml(r) {
  const rows = WHAT_COSTS_PARTS.filter(([k]) => r.parts[k] > 0).map(([k, t]) => `<div class="item"><span class="grow">${t}</span><b>${fmtEur(r.parts[k])}</b></div>`).join('');
  return `<div data-css="font-size:2rem;font-weight:700">${esc(r.text)}</div>
    <div class="small muted">für ${esc(String(r.grams).replace('.', ','))} g und ${whatCostsTimeText(r.seconds) || '0:00'} h Druckzeit</div>
    <details data-css="text-align:left;margin-top:6px"><summary class="small">Aufschlüsselung</summary>${rows}
      <div class="item"><span class="grow">genau</span><b>${fmtEur(r.sum)}</b></div>
      ${r.power_note ? `<p class="muted small">${esc(r.power_note)}</p>` : ''}
      <p class="muted small">${fmtEur(r.euro_per_kg)}/kg · ${esc(WHAT_COSTS_SOURCE[
        r.defaults.source]
        || '')}</p></details>
    <label class="toggle-line small" data-css="margin-top:6px"><input type="checkbox" id="what-costs-with"> Aufschlüsselung mitschicken</label>
    <div class="btn-row" data-css="justify-content:center;margin-top:8px"><button type="button" class="btn primary" id="what-costs-share">${iconHtml('upload')} Teilen</button>
      <button type="button" class="btn" id="what-costs-copy">${iconHtml('copy')} Text kopieren</button></div>`;
}
/**
 * Share via the device's share menu, otherwise copy.
 * @param {string} text
 * @param {boolean} copy copy only
 * @returns {Promise<void>}
 */
async function whatCostsShare(text, copy) {
  if (!copy && navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled: do nothing */ return; } }
  try { await navigator.clipboard.writeText(text); toast('Text kopiert'); } catch { prompt('Text zum Kopieren:', text); }
}
/** Recalculate and show. @param {WhatCostsDefault} v @returns {Promise<void>} */
async function whatCostsCalculate(v) {
  const box = $('#what-costs-result');
  if (!box) return;
  try {
    const r = /** @type {WhatCostsResult} */ (await api('POST', 'what-costs', whatCostsRequest(v)));
    box.innerHTML = whatCostsResultHtml(r);
    const name = () => /** @type {HTMLInputElement} */ ($('#modal [name="what_costs_name"]')).value.trim();
    const withItems = () => /** @type {HTMLInputElement} */ ($('#what-costs-with')).checked;
    $('#what-costs-share').addEventListener('click', () => whatCostsShare(whatCostsText(r, name(), withItems()), false));
    $('#what-costs-copy').addEventListener('click', () => whatCostsShare(whatCostsText(r, name(), withItems()), true));
  } catch (e) { box.innerHTML = `<span class="warn-txt">${esc(e.message)}</span>`; }
}
/** Read slicer file and enter weight, time and material. @param {File} file @param {WhatCostsDefault} v @returns {Promise<void>} */
async function whatCostsFileRead(file, v) {
  try {
    const r = await fetch(`/api/what-costs/file?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Datei nicht lesbar');
    inputEl('#modal [name="what_costs_grams"]').value = String(d.grams).replace('.', ',');
    inputEl('#modal [name="what_costs_time"]').value = whatCostsTimeText(d.seconds);
    const name = inputEl('#modal [name="what_costs_name"]');
    if (!name.value) name.value = d.name || '';
    whatCostsCalculate(v);
  } catch (e) { fail(e); }
}
/**
 * Open the "What does it cost?" dialog.
 * @param {WhatCostsDefault} [v] preset (from project, request or cost calculator)
 * @returns {Promise<void>}
 */
async function whatCostsDialog(v = {}) {
  if (!feat('what_costs')) {
    toast(byRole('„Was kostet das?“ ist unter Einstellungen › Funktionen ausgeschaltet', '„Was kostet das?“ ist ausgeschaltet. Einschalten kann das ein Admin'));
    return;
  }
  let opt;
  try { opt = await api('GET', 'what-costs/options'); } catch (e) { fail(e); return; }
  formOpenModal({ title: 'Was kostet das?', body: whatCostsDialogHtml(opt, v), submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {} });
  let timer = 0;
  /** After an input wait briefly, then recalculate. */
  const later = () => { clearTimeout(timer); timer = setTimeout(() => whatCostsCalculate(v), WHAT_COSTS_NEW_CALCULATE_MS); };
  $$('#modal input:not([type="file"]), #modal select').forEach((el) => { el.addEventListener('input', later); el.addEventListener('change', later); });
  const file = /** @type {HTMLInputElement} */ ($('#modal [name="what_costs_file"]'));
  file.addEventListener('change', () => { if (file.files && file.files[0]) whatCostsFileRead(file.files[0], v); });
  if (v.grams || v.seconds || v.project_id) whatCostsCalculate(v);
}
/**
 * Button "What does it cost?" for other pages (only with the feature switched on).
 * @param {string} attrs additional attributes (e.g. a project data attribute)
 * @returns {string} HTML
 */
const whatCostsButtonHtml = (attrs) => (feat('what_costs') ? `<button type="button" class="btn sm" ${attrs}>${iconHtml('calculator')} Was kostet das?</button>` : '');
