'use strict';
/* Layerholm – "Mehrere starten" in the queue (feature "batch_start", server: lib/printing/batch-start.js): the proposal per idle
   printer with everything to check, one tick "bed is free" each (nothing is ticked beforehand), then the state of the run.
   Provides: batchMount. Depends on: basics.js (api, esc, $, $$, toast, fail, store), forms.js (formOpenModal), queue.js (queueRender). */
// Prefix: batch – global names in this file are called batch… or BATCH_… (tools/global-names.mjs checks this)

/** While a run goes on, its state is asked again this often */
const BATCH_REFRESH_MS = 2000;
/** A finished run stays on the page this long */
const BATCH_SHOWN_MS = 12 * 3600000; // half a day
const BATCH_MIN_S = 60;
/** Up to this many printers without a print are listed openly */
const BATCH_LEFT_OPEN = 5;
const BATCH_STATES = { waiting: 'wartet noch', sending: 'wird gesendet …', started: 'ist gestartet', refused: 'nicht gestartet', cancelled: 'wurde abgebrochen',
  stopped: 'nicht gestartet', unknown: 'unklar, prüfe den Drucker' };
/** Note that nothing of this was tried on real printers */
const BATCH_UNTESTED = 'Nicht an echten Druckern geprüft.';

/** "30 s" or "2 min". @param {number} s @returns {string} */
const batchGapText = (s) => (s < BATCH_MIN_S ? `${s} s` : `${s / BATCH_MIN_S} min`);
/** One roll with its rest. @param {Record<string, any>} r @returns {string} HTML */
const batchRollHtml = (r) =>
  `<div><i class="batch-dot" data-css="background:${colorFill(r.color || '#888', r.more_colors)}"></i> ${esc(r.label || `${r.type}: Rolle unbekannt`)}${
  r.place ? ` <span class="muted">(${esc(r.place)})</span>` : ''}:
    braucht ${fmtNum(r.need_g, 0)} g, ${r.rest_g === null ? 'Rest unbekannt' : `Rest ca. ${fmtNum(r.rest_g, 0)} g`}</div>`;
/** The build plate as far as the app knows it. @param {Record<string, any>} plate @returns {string} */
const batchPlateText = (plate) => [plate.type ? `Laut Datei: ${plate.type}` : 'Die Datei nennt keine Platte', plate.entered].filter(Boolean).join(' · ');
/**
 * Everything of one proposed printer, with its own ticks.
 * @param {Record<string, any>} row
 * @returns {string} HTML
 */
function batchPrinterHtml(row) {
  const e = row.entry;
  return `<fieldset class="batch-printer" data-batch-printer="${row.printer_id}"><legend><b>${esc(row.printer)}</b></legend>
    <div><b>${queueNameHtml(e.name)}</b>${e.duration_s ? ` <span class="muted">${pagesFmtDur(e.duration_s)}</span>` : ''}</div>
    <div class="small muted">${esc(e.file)}${e.pinned ? ' · hier eingeplant' : ''}${e.due ? ` · ${esc(e.due)}` : ''}${e.qty > 1 ? ` · 1 von ${e.qty} Stück` : ''}</div>
    <div class="small">Platte: ${esc(batchPlateText(row.plate))}</div>
    <div class="small">${row.spools.map(batchRollHtml).join('')}</div>
    ${row.warnings.map((/** @type {any} */ w) => `<div class="notice warn small">⚠ ${esc(w.text)}</div>`).join('')}
    ${row.plate.question ? `<label class="check"><input type="checkbox" name="plate_${row.printer_id}"> ${esc(row.plate.question)} Ja</label>` : ''}
    <label class="check batch-bed"><input type="checkbox" name="bed_${row.printer_id}"> Bett ist frei</label></fieldset>`;
}
/** Printers that get nothing, one line per reason; a long list is folded. @param {{ printer: string, why: string }[]} list @returns {string} HTML */
function batchLeftHtml(list) {
  if (!list.length) return '';
  const groups = new Map();
  for (const x of list) groups.set(x.why, [...(groups.get(x.why) || []), x.printer]);
  const lines = [...groups].map(([why, names]) => `<div class="batch-why"><b>${esc(why)}</b>: ${names.map(esc).join(', ')}</div>`).join('');
  return list.length <= BATCH_LEFT_OPEN ? `<div class="small muted">Nicht dabei:${lines}</div>`
    : `<details class="small muted batch-left"><summary>Nicht dabei: ${list.length} Drucker</summary>${lines}</details>`;
}
/** Content of the window. @param {Record<string, any>} view @returns {string} HTML */
function batchBodyHtml(view) {
  if (!view.printers.length) return `<p>Gerade passt kein Eintrag zu einem freien Drucker.</p>${batchLeftHtml(view.left_out)}`;
  return `<p class="small muted">Prüfe jedes Bett am Drucker. Ohne Haken startet der Drucker nicht. Die App startet mit Nivellierung und ohne Zeitraffer. ${BATCH_UNTESTED}</p>
    ${view.printers.map(batchPrinterHtml).join('')}${batchLeftHtml(view.left_out)}
    <label class="field full">Abstand zwischen zwei Starts<select name="gap_s">${view.gaps.map((/** @type {number} */ g) =>
      `<option value="${g}"${g === view.gap ? ' selected' : ''}>${batchGapText(g)}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" name="own_risk"> Verstanden: Starten auf eigene Gefahr</label>`;
}
/**
 * The rows the person ticked, as the server wants them.
 * @param {Record<string, any>} view
 * @param {Record<string, any>} d form values
 * @returns {Record<string, any>[]|string} a string says what is missing
 */
function batchTicked(view, d) {
  const rows = view.printers.filter((/** @type {any} */ r) => d[`bed_${r.printer_id}`] === 'on');
  if (!rows.length) return 'Hake bei mindestens einem Drucker „Bett ist frei“ an';
  const open = rows.find((/** @type {any} */ r) => r.plate.question && d[`plate_${r.printer_id}`] !== 'on');
  if (open) return `${open.printer}: Bestätige die Druckplatte`;
  if (d.own_risk !== 'on') return 'Bestätige „auf eigene Gefahr“';
  return rows.map((/** @type {any} */ r) => ({ printer_id: r.printer_id, entry_id: r.entry.id, spools: r.spools_key, bed: r.bed,
    warnings: r.warnings.map((/** @type {any} */ w) => w.key), bed_clear: true, bed_plate: d[`plate_${r.printer_id}`] === 'on' }));
}
/** Open the window with the proposal. @param {() => void} done redraw of the box @returns {Promise<void>} */
async function batchDialog(done) {
  let view;
  try { view = await api('GET', 'queue/batch'); } catch (e) { fail(e); return; }
  formOpenModal({ title: 'Mehrere starten', submitLabel: view.printers.length ? 'Ausgewählte starten' : 'Schließen', body: batchBodyHtml(view),
    /** @param {Record<string, any>} d @returns {Promise<false|void>} false = window stays open */
    async onSubmit(d) {
      if (!view.printers.length) return;
      const rows = batchTicked(view, d);
      if (typeof rows === 'string') { toast(rows); return false; }
      await api('POST', 'queue/batch', { rows, rev: view.rev, gap_s: Number(d.gap_s), own_risk: true });
      done();
    } });
}
/** State of a run. @param {Record<string, any>} run @returns {string} HTML */
function batchRunHtml(run) {
  const lines = run.rows.map((/** @type {any} */ r) => `<div class="batch-row batch-${r.state}"><b>${esc(r.printer)}</b> ${queueNameHtml(r.name)}:
    <b>${BATCH_STATES[r.state] || esc(r.state)}</b>${r.note ? ` <span class="muted">${esc(r.note)}</span>` : ''}</div>`).join('');
  const button = viewerOnly() ? '' : run.active ? '<button type="button" class="btn sm" data-batch-stop>Rest abbrechen</button>'
    : '<button type="button" class="btn sm" data-batch-hide>Ausblenden</button>';
  return `<div class="card card-pad small" data-css="margin-bottom:10px"><b>${run.active ? 'Reihe läuft' : 'Letzte Reihe'}</b>
    <span class="muted">${run.by ? `gestartet von ${esc(run.by)}, ` : ''}Abstand ${batchGapText(run.gap_s)}</span>${lines}<div class="btn-row">${button}</div></div>`;
}
/** Is the run still worth showing? @param {Record<string, any>|null} run @returns {boolean} */
const batchShown = (run) => !!run && (run.active || (Date.now() - run.at < BATCH_SHOWN_MS && store.get('batchHidden', 0) !== run.id));
/**
 * Draw the button and the state into the box; keeps asking while a run goes on.
 * @param {HTMLElement} box
 * @returns {Promise<void>}
 */
async function batchDraw(box) {
  let view;
  try { view = await api('GET', 'queue/batch'); } catch { return; /* offline: the queue itself says so */ }
  const button = !mayStart() || view.run?.active ? '' : `<button type="button" class="btn batch-open" data-batch-open>${iconHtml('play')} Mehrere starten</button>`;
  const html = view.enabled ? `${batchShown(view.run) ? batchRunHtml(view.run) : ''}${button ? `<div data-css="margin-bottom:10px">${button}</div>` : ''}` : '';
  if (box.dataset.batchHtml !== html) {
    box.dataset.batchHtml = html;
    box.innerHTML = html;
    batchWire(box, view.run);
  }
  if (view.run?.active) setTimeout(() => { if (box.isConnected) void batchDraw(box); }, BATCH_REFRESH_MS);
}
/** Wire the buttons of the box. @param {HTMLElement} box @param {Record<string, any>|null} run @returns {void} */
function batchWire(box, run) {
  /** Draw again after a click. */
  const again = () => { void batchDraw(box); };
  $('[data-batch-open]', box)?.addEventListener('click', lockedClick(() => batchDialog(again)));
  $('[data-batch-stop]', box)?.addEventListener('click', lockedClick(async () => {
    try { await api('POST', 'queue/batch', { stop: true }); } catch (e) { fail(e); }
    again();
  }));
  $('[data-batch-hide]', box)?.addEventListener('click', () => { store.set('batchHidden', run?.id); again(); });
}
/** Show the batch box on the queue page. @param {HTMLElement|null} box @returns {void} */
function batchMount(box) {
  if (box && feat('batch_start') && feat('queue')) void batchDraw(box);
}
