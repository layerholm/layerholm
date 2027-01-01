'use strict';
/* Layerholm – form „Druck erfassen“ and cost calculator (pfPrintForm, pf…): filament rows, hotend, project,
   small parts, result/failure reason, time factor, cost preview, saving and the question about empty spools.
   Provides: pfPrintForm, pfEmptyItem, pf… sub-functions.
   Depends on: basics.js, pages.js; at run time printer.js (printerPrintStart, printerPlatesForPrinter), prints.js (PRINTS_RESULTS,
   PRINTS_FAIL_REASONS, printsFailReasons), feature-switches.js.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: pf (pf = print form) – global names in this file are called pf… or PF_… (tools/global-names.mjs checks this)

/* ---- Record print (form) ---- */
const PF_SECONDS_PER_HOUR = 3600;
const PF_PREVIEW_DELAY_MS = 250;        // cost preview only once typing pauses briefly
const PF_TIME_FACTOR_MIN_DIFF = 0.03;   // show the empirical value only from a 3 % deviation from the slicer
const PF_UNSEEN_HINT = '<small class="muted">Die App hat das Ende nicht gesehen. Wähle, wie der Druck ausging.</small>';
/** @type {WbWish[]} accepted print wishes – selectable when recording; the print goes into the wish's project (feature "wishes") */
let pfOpenWishes = [];
/** Empty filament row for the form. @returns {PrintFormItem} */
const pfEmptyItem = () => ({ spool_id: '', grams: '', f: null, ppk: '' });

/**
 * State of the form „Druck erfassen“ / cost calculator
 * @typedef {object} PrintFormContext
 * @property {'save'|'calc'} mode
 * @property {boolean} calc
 * @property {object|null} src
 * @property {PrintFilePlate|null} p plate from the file
 * @property {PrinterJob|null} job job from the printer
 * @property {number|null} failedAt aborted at … %
 * @property {PrintFormValues} pf Formularwerte
 * @property {Spool[]} active spools that are not empty
 * @property {Spool[]} spools
 * @property {HotendEntry[]} hotends
 * @property {BuildPlate[]} plates
 * @property {Project[]} projects
 * @property {object[]|null} partList small-parts stock (loaded on demand)
 * @property {*} timer preview timer
 */

/**
 * Form „Druck speichern & Filament abziehen“ or cost calculator.
 * @param {'save'|'calc'} mode
 * @param {{file?: string, plate?: PrintFilePlate, job?: PrinterJob}|null} src file/plate and/or job from the printer
 * @returns {Promise<void>}
 */
async function pfPrintForm(mode, src) {
  const [spools, hotends, plates, projects, chosen] = await Promise.all([api('GET', 'spools'), api('GET', 'hotends'), api('GET', 'plates'),
    api('GET', 'projects?fields=pick'), pfLoadPrinters(src)]);
  const pfx = pfCreateContext(mode, src, { spools, hotends, plates, projects, chosen });
  pfOpenWishes = mode !== 'calc' ? await pfAssumedWishes() : []; // without wishes: no selection
  view.innerHTML = pfFormHtml(pfx);
  pfOfferTimeFactor(pfx);
  $('#pf-padd')?.addEventListener('click', () => pfAddPart(pfx));
  $('#pf-name')?.addEventListener('change', pfShowProfile);
  pfShowProfile();
  pfWireCommon(pfx);
  $('#pf-printer')?.addEventListener('change', (ev) => pfChoosePrinter(pfx, Number(/** @type {HTMLSelectElement} */ (ev.target).value)));
  if (!pfx.calc) {
    pfWireResult(pfx);
    pfWireReasons(pfx);
    pfWireProjectAndHotends(pfx);
    $('#pf-save').addEventListener('click', (ev) => pfSave(pfx, ev));
  }
  pfDrawItems(pfx);
  pfPreview(pfx);
}
/**
 * Create the working state of the print form: mode, source, prefilled values and selection lists.
 * @param {'save'|'calc'} mode
 * @param {{ file?: string, plate?: PrintFilePlate, job?: PrinterJob }|null} src
 * @param {{ spools: Spool[], hotends: HotendEntry[], plates: BuildPlate[], projects: Project[], chosen: number|null }} options
 * @returns {PrintFormContext}
 */
function pfCreateContext(mode, src, { spools, hotends, plates, projects, chosen }) {
  const p = src && src.plate ? src.plate : null;
  const job = src && src.job ? src.job : null;
  // aborted job: filament proportionally up to the abort
  const failedAt = job && job.state === 'FAILED' && job.percent != null ? Math.max(0, Math.min(100, job.percent)) : null;
  return { mode, calc: mode === 'calc', src, p, job, failedAt, pf: pfInitialValues(p, job, failedAt, { plates, hotends, chosen }),
    active: spools.filter((s) => s.status !== 'empty'), spools, hotends, plates, projects, partList: null, timer: null };
}
/**
 * Start values of the form from plate or job (on cancel, proportional filament).
 * @param {PrintFilePlate|null} p
 * @param {PrinterJob|null} job
 * @param {number|null} failedAt aborted at … %
 * @param {{ plates: BuildPlate[], hotends: HotendEntry[], chosen: number|null }} options chosen = printer preselected for an entry without a job
 * @returns {PrintFormValues}
 */
function pfInitialValues(p, job, failedAt, { plates, hotends, chosen }) {
  const unknownStop = job && job.state === 'FAILED' && job.percent == null; // the grams stay empty: never guess 0 g
  const scaleG = (g) => (unknownStop ? '' : failedAt !== null ? Math.round(g * failedAt) / 100 : g);
  // printer of the job: so the plate selection only shows matching plates (without a job: all)
  const printerId = job && job.printer_id ? job.printer_id : chosen;
  const defaultPlate = printerPlatesForPrinter(plates, printerId).find((x) => plateShareHere(x, printerId)) || {};
  const pf = {
    printer_id: printerId,
    name: job ? job.name : p ? p.name : '', date: job ? localIsoDate(new Date(job.started_at)) : today(),
    // actual duration from the printer if known; otherwise estimate from the file
    duration_s: job && !job.running && job.duration_s ? job.duration_s : p ? p.duration_s : 0,
    plate_id: p ? p.plate_id : defaultPlate.id || null,
    hotend_ids: p ? [...p.hotend_ids] : pfDefaultHotends(hotends, printerId),
    project_id: '', new_project: '', notes: '',
    // without a file the spool the printer named or the one chosen when sending is preselected
    items: p && p.filaments.length ? p.filaments.map((f) => ({ spool_id: f.best || '', grams: scaleG(f.used_g), f, ppk: '' }))
      : [{ ...pfEmptyItem(), spool_id: job?.spool_id || '' }],
    result: pfFirstResult(job), reason: '', sale: false, mark: '',
  };
  return pf;
}
/** Result the form starts with: parts left out on the printer propose "partly good". @param {PrinterJob|null|undefined} job @returns {string} */
const pfFirstResult = (job) => (job?.state === 'UNKNOWN' ? '' : job?.state === 'FAILED' ? 'failed' : job?.parts_skipped ? 'partial' : 'good');
/** Good and total parts the form starts with: what was left out, else one fewer than the file names. @param {any} job @param {number} count @returns {(number|string)[]} */
const pfFirstParts = (job, count) => (job?.parts_skipped ? [job.parts_count - job.parts_skipped, job.parts_count] : [count > 1 ? count - 1 : '', count || '']);
/** The hotend an entry starts with: the first one installed (in the chosen printer). @param {HotendEntry[]} hotends @param {number|null} printerId @returns {number[]} */
const pfDefaultHotends = (hotends, printerId) => hotends.filter((h) => h.status === 'installed' && (!printerId || !h.printer_id || h.printer_id === printerId))
  .slice(0, 1).map((h) => h.id);
/**
 * For an entry without a job and with several printers: the one used last is preselected. Printers and units are refreshed, the spool lists name them.
 * @param {{ job?: PrinterJob }|null} src
 * @returns {Promise<number|null>} the preselected printer, null = nothing to choose
 */
async function pfLoadPrinters(src) {
  await pfRefreshPrinters();
  const printers = printersShown(state.printers);
  if (src?.job?.printer_id) return null;
  // one real printer beside the empty record: it is meant, else the server would take the record
  if (printers.length < 2) return printers.length < (state.printers || []).length ? printers[0].id : null;
  const recent = await api('GET', 'prints?limit=20');
  const last = recent.find((x) => printers.some((p) => p.id === x.printer_id));
  return last ? last.printer_id : (printers.find((p) => p.main) || printers[0]).id;
}
/** Printers and multi-color units as they are now (the spool lists name them). @returns {Promise<void>} */
async function pfRefreshPrinters() {
  [state.printers, state.amsUnits] = await Promise.all([api('GET', 'printer/list'), api('GET', 'ams_units')]);
}
/** Printer choice, only with several printers and without a job that names one. @param {PrintFormContext} options @returns {string} HTML */
function pfPrinterFieldHtml({ pf, job }) {
  const printers = printersShown(state.printers, pf.printer_id);
  if (job?.printer_id || printers.length < 2) return '';
  return `<label class="field full">Drucker<select id="pf-printer">${printers.map((p) => `<option value="${p.id}"${p.id === pf.printer_id ? ' selected' : ''}>${esc(
    p.name)}</option>`).join('')}</select></label>`;
}
/** Another printer chosen: its plates, its hotends and its costs. @param {PrintFormContext} pfx @param {number} printerId @returns {void} */
function pfChoosePrinter(pfx, printerId) {
  const { pf, p, plates, hotends } = pfx;
  pf.printer_id = printerId;
  if (!pfx.calc) {
    const own = printerPlatesForPrinter(plates, printerId);
    pf.plate_id = p ? p.plate_id : own.find((x) => plateShareHere(x, printerId))?.id || null;
    $('#pf-plate').innerHTML = pfPlateOptionsHtml(pf, plates);
    pf.hotend_ids = p ? pf.hotend_ids : pfDefaultHotends(hotends, printerId);
    $('#pf-hotends').closest('.field').outerHTML = pfHotendFieldHtml(p, pf, hotends);
    pfWireHotends(pfx);
    pfCheckAbrasive(pfx);
  }
  pfSchedulePreview(pfx);
}
/** Plates of the printer and those without assignment. @param {PrintFormValues} pf @param {BuildPlate[]} plates @returns {string} HTML */
const pfPlateOptionsHtml = (pf, plates) => `<option value="">–</option>${printerPlatesForPrinter(plates, pf.printer_id).map((x) => `<option value="${x.id}"${x.id
  === pf.plate_id ? ' selected' : ''}>${esc(pfPlateName(x) + plateShareAway(x, pf.printer_id))}</option>`).join('')}`;
/**
 * A plate in a selection. The one that comes with the app is named „Druckplatte“ and would read like the label: its surface tells it apart.
 * @param {BuildPlate} x
 * @returns {string}
 */
const pfPlateName = (x) => (x.name === 'Druckplatte' && x.surface ? `${x.name} · ${x.surface}` : x.name);
/** Where a spool is: its place in storage, or unit and slot; with several printers the printer first. @param {Spool} s @returns {string} */
function pfSpoolPlace(s) {
  const unit = s.ams_unit_id ? (state.amsUnits || []).find((u) => u.id === s.ams_unit_id) : null;
  if (!unit) return s.location || 'ohne Ort';
  const printers = printersShown(state.printers, unit.printer_id);
  const printer = printers.length < 2 ? null : unit.printer_id ? printers.find((p) => p.id === unit.printer_id) : printers[0];
  return [printer?.name, unit.name, unit.slots > 1 ? `Fach ${s.ams_slot}` : ''].filter(Boolean).join(' · ');
}
/** „verliehen an X“, without the right to see names just „verliehen“; '' if the spool is here. @param {Spool} s @returns {string} */
function pfSpoolLent(s) {
  if (!feat('lent') || !s.lent_to) return '';
  return s.lent_to === 'verliehen' ? s.lent_to : `verliehen an ${s.lent_to}`;
}
/** Number, place and rest of a spool, the same in every list to choose a spool from. @param {Spool} s @returns {string} */
function pfSpoolWhere(s) {
  const rest = stockRemainingInfo(s);
  const left = rest ? `${fmtNum(rest.g, 0)} g` : s.status === 'empty' ? 'Rolle leer' : 'Rest unbekannt';
  return [stockSpoolNo(s), pfSpoolLent(s), pfSpoolPlace(s), left].filter(Boolean).join(' · ');
}
/** One spool in a select: name, place, rest. @param {Spool} s @returns {string} */
function pfSpoolLabel(s) { return [stockSpoolTitle(s), pfSpoolWhere(s), s.is_sample ? 'Probe' : ''].filter(Boolean).join(' · '); }
/**
 * Selection per filament: suggestions from the file (★ = loaded in the AMS), then all other spools
 * @param {PrintFormContext} pfx
 * @param {PrintFormItem} it
 * @returns {string} HTML of the options
 */
function pfSpoolOptionsHtml(pfx, it) {
  const { active, calc } = pfx;
  // a spool of another colour is no suggestion: it stands among all spools, unless the printer named it
  const cand = it.f ? it.f.candidates.filter((c) => !c.other_color || c.spool_id === it.f.best) : [];
  const candIds = new Set(cand.map((c) => c.spool_id));
  const rest = active.filter((s) => !candIds.has(s.id)).sort((a, b) => sortAZ(a.material, b.material) || sortAZ(a.color, b.color) || sortAZ(a.manufacturer, b.manufacturer));
  const opt = (s, label) => `<option value="${s.id}"${String(it.spool_id) === String(s.id) ? ' selected' : ''}>${esc(label)}</option>`;
  /** Suggested spool as a selection entry (★ = loaded in the AMS). */
  const suggestion = (c) => {
    const s = active.find((x) => x.id === c.spool_id);
    return s ? opt(s, `${c.in_ams ? '★ ' : ''}${pfSpoolLabel(s)}`) : '';
  };
  return `<option value="">${calc ? 'Eigener Preis pro kg' : 'Rolle wählen'}</option>`
    + (cand.length ? `<optgroup label="Vorschläge">${cand.map(suggestion).join('')}</optgroup>` : '')
    + `<optgroup label="Alle Rollen">${rest.map((s) => opt(s, pfSpoolLabel(s))).join('')}</optgroup>`;
}
/**
 * identical hotends only once in the selection (stock items), installed ones always singly
 * @param {HotendEntry[]} hotends
 * @returns {HotendEntry[]}
 */
function pfHotendChoices(hotends) {
  const sorted = [...hotends].filter((h) => h.status === 'stock' || h.status === 'installed')
    .sort((a, b) => (a.status === 'installed' ? 0 : 1) - (b.status === 'installed' ? 0 : 1) || sortAZ(pagesHotendLabel(a), pagesHotendLabel(b)));
  const choices = [];
  for (const h of sorted) {
    if (h.status === 'installed' || !choices.some((x) => x.status === 'stock' && pagesHotendLabel(x) === pagesHotendLabel(h))) choices.push(h);
  }
  return choices;
}
/** Does the text name one of these words as a whole? @type {(text: string, words: (string|null|undefined)[]) => boolean} */
const pfNames = (text, words) => {
  /** The words of a text between blanks. @type {(t: string) => string} */
  const plain = (t) => ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  return words.some((w) => !!w && plain(text).includes(plain(w)));
};
/** Is it another printer's nozzle? Without an assignment the name decides ("P1S 0,4"). @param {HotendEntry} h @param {number|null} printerId @returns {boolean} */
function pfHotendElsewhere(h, printerId) {
  if (!printerId) return false;
  if (h.printer_id) return h.printer_id !== printerId;
  /** Does the name name this printer (own) or one of the others? @type {(own: boolean) => boolean} */
  const named = (own) => (state.printers || []).some((p) => (p.id === printerId) === own && pfNames(h.name, [p.name, p.model]));
  return !named(true) && named(false);
}
/**
 * Buttons of the hotend selection: the nozzles of this printer first, those of other printers behind „Andere Drucker“.
 * @param {HotendEntry[]} hotends
 * @param {number|null} printerId printer of the print (null = all in one list)
 * @param {number[]} chosen
 * @param {string} attr attribute that carries the number
 * @returns {string} HTML
 */
function pfHotendChipsHtml(hotends, printerId, chosen, attr) {
  const [own, others] = [false, true].map((other) => pfHotendChoices(hotends.filter((h) => pfHotendElsewhere(h, printerId) === other)));
  const gone = hotends.filter((h) => chosen.includes(h.id) && !own.includes(h) && !others.includes(h)); // retired since, or a second of its kind
  /** The buttons of one group. @type {(list: HotendEntry[]) => string} */
  const chips = (list) => list.map((h) => `<button type="button" class="chip${chosen.includes(h.id) ? ' on' : ''}" ${attr}="${h.id}">${
    esc(pfHotendChipText(h))}</button>`).join('');
  const fold = others.length ? `<details class="hotend-others"${others.some((h) => chosen.includes(h.id)) ? ' open' : ''}><summary>Andere Drucker (${
    others.length})</summary><div class="chips wrap">${chips(others)}</div></details>` : '';
  return chips([...own, ...gone]) + fold;
}
/** Note under the buttons: nozzles of a two-nozzle printer whose side nobody entered. @param {HotendEntry[]} hotends @param {number|null} printerId @returns {string} */
function pfHotendSideHtml(hotends, printerId) {
  const open = hotends.filter((h) => h.status === 'installed' && !pfHotendElsewhere(h, printerId) && nozzlesHotendSlot(h) === 'Seite fehlt');
  return open.length ? `<div class="small warn-txt">⚠ Bei ${open.map((h) => `„${esc(pagesHotendLabel(h))}“`).join(' und ')} fehlt die Seite. `
    + 'Trage unter Lager › Düsen & Hotends ein, ob links oder rechts.</div>' : '';
}
/**
 * Note line on the job from the printer (start, still running, cancelled, print time).
 * @param {PrintFormContext} options
 * @returns {string} HTML
 */
function pfJobInfoHtml({ job, p, failedAt }) {
  if (!job) return '';
  const share = failedAt !== null ? ` bei ${Math.round(failedAt)} %${p ? ', Filament anteilig eingetragen' : ''}` : '';
  const failedText = job.percent == null ? ', trag die Gramm selbst ein' : share;
  const stateText = job.running ? ' · <span class="warn-txt">läuft noch</span>' : job.state === 'FAILED' ? ` · <span class="bad-txt">abgebrochen${failedText}</span>` : '';
  return `<div class="small" data-css="margin:6px 0 4px">${iconHtml('printer')} Druck vom Drucker · gestartet ${fmtDate(localIsoDate(new Date(job.started_at)))} ${pagesTimeHhmm(
    job.started_at)}${stateText}${!job.running && job.duration_s && p ? ` · Druckzeit laut Drucker (Datei: ${pagesFmtDur(p.duration_s)})` : ''}</div>`;
}
/**
 * Line „Datei … · Profil …“ (empty without file).
 * @param {PrintFormContext['src']} src
 * @param {PrintFormContext['p']} p
 * @returns {string} HTML
 */
function pfFileInfoHtml(src, p) {
  return src && src.file ? `<div class="muted small" data-css="margin:6px 0 10px">Datei: ${esc(src.file)}${p && p.print_profile ? ` · Profil: ${esc(
    p.print_profile)}` : ''}</div>` : '';
}
/**
 * Field „Druckzeit“ (hours and minutes).
 * @param {PrintFormContext['pf']} pf
 * @returns {string} HTML
 */
function pfDurationFieldHtml(pf) {
  return `<div class="field">Druckzeit<span class="hexrow"><input type="number" id="pf-h" min="0" inputmode="numeric" value="${Math.floor(
    pf.duration_s / PF_SECONDS_PER_HOUR)}" aria-label="Stunden"><span class="unit">h</span><input type="number" id="pf-m" min="0" max="59" inputmode="numeric" value="${Math.round((
      pf.duration_s % PF_SECONDS_PER_HOUR) / 60)}" aria-label="Minuten"><span class="unit">min</span></span></div>`;
}
/**
 * "Small parts" section (only with the feature switched on).
 * @returns {string} HTML
 */
function pfPartsSectionHtml() {
  return feat('small_parts')
    ? `<div class="section-title"><span>${iconHtml('nozzle')} Kleinteile <small class="muted title-note">(je Druck, kostet mit)</small></span>
      <button class="linkbtn" id="pf-padd">+ Kleinteil</button></div>
    <div id="pf-pitems"></div>` : '';
}
/**
 * HTML of the "record print" form or of the cost calculator.
 * @param {PrintFormContext} pfx
 * @returns {string} HTML
 */
function pfFormHtml(pfx) {
  const { calc, src, p, pf } = pfx;
  return `
    <button class="linkbtn" id="pf-back">‹ zurück</button>
    ${pfJobInfoHtml(pfx)}
    ${pfFileInfoHtml(src, p)}
    <div class="card card-pad">
      <div class="form-grid">
        <label class="field full">Name<input type="text" id="pf-name" value="${esc(pf.name)}" placeholder="z. B. Halterung Werkstatt"></label>
        <div class="field full small" id="pf-profile" hidden></div>
        ${calc ? '' : `<label class="field">Datum<input type="date" id="pf-date" value="${esc(pf.date)}"${dateAttrs()}></label>`}${pfPrinterFieldHtml(pfx)}
        ${featSlim() ? '' : `<div class="field full">Zweck<span class="seg"><button type="button" data-sale="0" class="on">Privat</button><button type="button"
          data-sale="1">Verkauf (+ Marge)</button></span></div>`}
        ${pfDurationFieldHtml(pf)}
        ${calc ? '' : pfSaveFieldsHtml(pfx)}
      </div>
    </div>
    <div class="section-title"><span>Filament</span><button class="linkbtn" id="pf-add">+ Filament</button></div>
    <div id="pf-items"></div>
    <div id="pf-warn"></div>
    ${pfPartsSectionHtml()}
    ${calc ? '' : '<label class="field" data-css="margin-top:10px">Notiz<textarea id="pf-notes" placeholder="optional"></textarea></label>'}
    <div class="card card-pad" id="pf-cost" data-css="margin-top:12px"></div>${calc ? whatCostsButtonHtml('id="pf-what-costs" data-css="margin-top:10px"') : ''}
    ${calc ? '' : '<button class="btn primary block" id="pf-save" data-css="margin-top:10px">Druck speichern & Filament abziehen</button>'}`;
}
/** How many parts were on the plate, asked for a print wish (shown by pfPlateQtyShow). */
const PF_PLATE_QTY_HTML = `<label class="field full" id="pf-plate-qty-wrap" hidden>Teile auf der Platte
  <input type="number" id="pf-plate-qty" min="1" inputmode="numeric"><small class="muted" id="pf-plate-open"></small></label>`;
/**
 * only when recording (not in the calculator): result, parts, reason, plate, project, hotends
 * @param {PrintFormContext} options
 * @returns {string} HTML
 */
function pfSaveFieldsHtml({ p, pf, plates, projects, hotends, job }) {
  const objectCount = p ? (Array.isArray(p.objects) ? p.objects.length : Number(p.objects) || 0) : 0;
  const [partsOk, partsAll] = pfFirstParts(job, objectCount);
  return `
        <div class="field full">Ergebnis<span class="seg">${PRINTS_RESULTS.map(([k, , l]) => [k, l]).map(([k, l]) => `<button type="button" data-res="${k}"${pf.result === k
          ? ' class="on"' : ''}>${l}</button>`).join('')}</span>${pf.result ? '' : PF_UNSEEN_HINT}</div>
        ${printGramsMarkHtml('id="pf-mark"', pf.mark)}
        <div class="field full" id="pf-parts" hidden>Teile
          <span class="hexrow"><input type="number" id="pf-pok" min="0" inputmode="numeric" aria-label="Teile gut" value="${
            partsOk}"><span class="unit">gut von</span><input type="number" id="pf-ptot" min="1" inputmode="numeric" aria-label="Teile gesamt" value="${
              partsAll}"><span class="unit">Teilen</span></span></div>
        <div class="field full" id="pf-reason-wrap"${['good', ''].includes(pf.result) ? ' hidden' : ''}>Grund <small class="muted">(optional)</small>
          <div class="chips wrap" id="pf-reason"></div>
          <input type="text" id="pf-reason-new" aria-label="Neuer Grund" placeholder="Neuer Grund, z. B. Warping" maxlength="60" hidden data-css="margin-top:6px"></div>
        <label class="field">Druckplatte<select id="pf-plate">${pfPlateOptionsHtml(pf, plates)}</select></label>
        <label class="field">Projekt<select id="pf-proj"><option value="">kein Projekt</option>${projects.filter((x) => !x.closed).map((x) => `<option value="${x.id}">${esc(
          x.name)}</option>`).join('')}<option value="__new">+ Neues Projekt …</option></select></label>
        <label class="field full" id="pf-newproj-wrap" hidden>Name des neuen Projekts<input type="text" id="pf-newproj"></label>
        ${pfWishFieldHtml(pfOpenWishes, 'pf')}
        ${PF_PLATE_QTY_HTML}
        ${prodaBoxHtml('pf')}
        ${pfHotendFieldHtml(p, pf, hotends)}`;
}
/** Accepted print wishes for "for print wish" (recording and history; feature print wishes off or error: none) @returns {Promise<WbWish[]>} */
async function pfAssumedWishes() {
  if (!feat('wishes')) return [];
  try { return ((await api('GET', 'wishes')) || { items: [] }).items.filter((/** @type {WbWish} */ w) => w.status === 'accepted'); } catch { return []; }
}
/**
 * Selection "for print wish" and the "done" checkmark (recording: pf, history: pd). A wish can consist of several prints:
 * the print goes into the wish's project (where the costs are), the wish only counts as printed with the checkmark.
 * @param {WbWish[]} wishes accepted wishes
 * @param {'pf'|'pd'} pre prefix of the fields
 * @returns {string} HTML (empty without accepted wishes)
 */
const pfWishFieldHtml = (wishes, pre) => (wishes.length ? `<label class="field full">Für Druckwunsch <small class="muted">(der Druck kommt ins Projekt
  des Wunsches, dort siehst du die Kosten)</small><select id="${pre}-wish"><option value="">keiner</option>${wishes.map((w) => `<option
  value="${w.id}" data-project="${w.project_id || ''}">${esc(w.title)}${w.user_name ? ` (für ${esc(w.user_name)})` : ''}</option>`).join('')}</select></label>
  <label class="check full" id="${pre}-wish-done-wrap" hidden><input type="checkbox" id="${pre}-wish-done"> Wunsch ist fertig, keine weiteren Drucke
  nötig (danach „Gedruckt“)</label>` : '');
/**
 * Wish chosen: show the "done" checkmark and preselect the wish's project in the project selection (if it is listed there).
 * @param {'pf'|'pd'} pre prefix of the fields
 * @param {HTMLSelectElement|null} projectChoice project selection of the form
 * @returns {void}
 */
function pfWishWire(pre, projectChoice) {
  const choice = /** @type {HTMLSelectElement|null} */ ($(`#${pre}-wish`));
  if (!choice) return;
  choice.addEventListener('change', () => {
    const projectRow = choice.selectedOptions[0]?.dataset.project || '';
    $(`#${pre}-wish-done-wrap`).hidden = !choice.value;
    if (projectChoice && projectRow && [...projectChoice.options].some((o) => o.value === projectRow)) {
      projectChoice.value = projectRow;
      projectChoice.dispatchEvent(new Event('change'));
    }
  });
}
/** Open pieces of a wish with one kind of part; 0 for several kinds. @param {any} w @returns {number} */
const pfWishOpen = (w) => (w?.parts?.length === 1 ? w.parts[0].qty - w.parts[0].done_qty - w.parts[0].given_up : 0);
/**
 * "Parts on the plate" for a print recorded by hand: only for a wish of several pieces with something open (the last one too, so it gets counted).
 * With "partly good" the fields "x of y" say it.
 * @param {PrintFormContext} pfx
 * @returns {void}
 */
function pfPlateQtyShow(pfx) {
  const box = $('#pf-plate-qty-wrap'), field = inputEl('#pf-plate-qty');
  const id = pfWishChosen('pf'), wish = pfOpenWishes.find((w) => String(w.id) === id), open = pfx.job ? 0 : pfWishOpen(wish);
  if (field.dataset.wish !== id) Object.assign(field, { value: String(open || ''), max: String(open || '') });
  field.dataset.wish = id;
  box.hidden = open < 1 || wish.parts[0].qty < 2 || pfx.pf.result === 'partial';
  $('#pf-plate-open').textContent = `offen: ${open}. Gelungene Teile zählen beim Druckwunsch mit.`;
}
/** Another wish chosen: the plate count follows. @param {'pf'} pre prefix of the fields @param {PrintFormContext} pfx @returns {void} */
function pfPlateQtyWire(pre, pfx) {
  $(`#${pre}-wish`)?.addEventListener('change', () => pfPlateQtyShow(pfx));
}
/** Good and total parts of the print as the form says them. @param {PrintFormValues} pf @returns {{ parts_ok: number|null, parts_total: number|null }} */
function pfPartsBody(pf) {
  if (pf.result === 'partial') return { parts_ok: Number(inputValue('#pf-pok')) || 0, parts_total: Number(inputValue('#pf-ptot')) || 0 };
  const field = inputEl('#pf-plate-qty'), plate = !$('#pf-plate-qty-wrap').hidden && Math.floor(Number(field.value));
  return { parts_ok: null, parts_total: plate > 0 ? Math.min(plate, Number(field.max)) : null };
}
/** Chosen print wish (empty: none) @param {'pf'|'pd'} pre prefix of the fields @returns {string} */
const pfWishChosen = (pre) => ($(`#${pre}-wish`) ? inputValue(`#${pre}-wish`) : '');
/** "Wish is done" checkmark set? @param {'pf'|'pd'} pre prefix of the fields @returns {boolean} */
const pfWishDoneChosen = (pre) => !!(/** @type {HTMLInputElement|null} */ ($(`#${pre}-wish-done`))?.checked);
/**
 * Project of the wish (if missing, the server recreates it); the print is assigned to it so the costs are with the wish.
 * @param {string} id wish
 * @returns {Promise<number>} project no.
 */
async function pfWishProject(id) {
  return Number((await api('POST', `wishes/${id}/project`)).project_id);
}
/**
 * After saving: the wish only counts as printed with the "done" checkmark – not for a failed print. An error here does not stop saving.
 * @param {string} id wish (empty: none)
 * @param {boolean} done checkbox „Wunsch ist fertig“
 * @param {string} result result of the print
 * @returns {Promise<void>}
 */
async function pfWishDoneReport(id, done, result) {
  if (!id || !done) return;
  if (result === 'failed') { toast('Fehldruck: Der Druckwunsch bleibt offen'); return; }
  try { await api('PUT', `wishes/${id}`, { status: 'printed' }); toast('Druckwunsch als gedruckt markiert'); } catch (e) { fail(e); }
}
/**
 * "Hotends" field: buttons (with the job's printer only its installed ones) and notes on the suggestion from the file.
 * @param {PrintFilePlate|null} p plate from the file
 * @param {PrintFormValues} pf Formularwerte
 * @param {HotendEntry[]} hotends
 * @returns {string} HTML
 */
function pfHotendFieldHtml(p, pf, hotends) {
  const chips = pfHotendChipsHtml(hotends, pf.printer_id, pf.hotend_ids, 'data-hid');
  // notes on the suggestion: hotend at the tool slot does not match the file's size/flow
  const hints = p && Array.isArray(p.hotend_hints) && p.hotend_hints.length
    ? `<div class="small warn-txt" data-css="margin-top:6px">${p.hotend_hints.map((t) => `⚠ ${esc(t)}`).join('<br>')}</div>` : '';
  return `<div class="field full">Hotends <small class="muted">(optional, für Verschleiß und Abrasiv-Warnung)</small>
          <div class="chips wrap" id="pf-hotends">${chips || '<span class="muted small">Keine Hotends erfasst</span>'}</div>${
      pfHotendSideHtml(hotends, pf.printer_id)}${hints}</div>`;
}
/** Label of a hotend button: short name, for installed ones the slot in the printer and ●. @param {HotendEntry} h @returns {string} */
function pfHotendChipText(h) {
  if (h.status !== 'installed') return pagesHotendLabel(h);
  const slot = nozzlesHotendSlot(h);
  return `${pagesHotendLabel(h)}${slot ? ` · ${slot}` : ''} ●`;
}
/** The filament as the print file names it; empty and repeated parts are left out. @param {Record<string, any>} f @returns {string} HTML */
function pfFileFilamentHtml(f) {
  const [name = '', ...more] = [...new Set([f.profile || f.type, f.type, f.volume_type, f.tool_name ? f.tool_name : ''].filter(Boolean))];
  return `<div class="pf-file"><i class="fdot" data-css="background:${cssCol(f.color)}"></i> <b>${esc(name)}</b> <span class="muted small">${more
    .map((part) => `· ${esc(part)}`).join(' ')}</span></div>`;
}
/**
 * One filament row of the form (spool, grams, in the calculator possibly its own price).
 * @param {PrintFormContext} pfx
 * @param {PrintFormItem} it
 * @param {number} i Index
 * @returns {string} HTML
 */
function pfItemHtml(pfx, it, i) {
  const ownPrice = pfx.calc && !it.spool_id;
  return `
      <div class="card card-pad pf-item">
        ${it.f ? pfFileFilamentHtml(it.f) : ''}
        <div class="form-grid">
          <label class="field full">Rolle<select data-i="${i}" data-k="spool_id">${pfSpoolOptionsHtml(pfx, it)}</select></label>
          <label class="field">Gramm<input type="text" inputmode="decimal" data-i="${i}" data-k="grams" value="${esc(numberText(it.grams))}"></label>
          ${ownPrice ? `<label class="field">Preis pro kg (€)<input type="text" inputmode="decimal" data-i="${i}" data-k="ppk" value="${esc(
            it.ppk)}" placeholder="z. B. 12,00"></label>`
            : `<div class="field" data-css="justify-content:end"><button type="button" class="btn sm" data-del="${i}">Entfernen</button></div>`}
          ${pfx.calc ? '' : wasteFormHtml(it, i)}
        </div>
        ${it.f && !it.spool_id ? `<div class="small warn-txt" data-css="margin-top:6px">Keine passende Rolle gefunden. Wähle eine aus.${
          it.f.no_code?.length ? ` ${esc(noColorCodeText(it.f.no_code))}.` : ''}</div>` : ''}
      </div>`;
}
/** Draws the filament rows and wires up change and remove. @param {PrintFormContext} pfx @returns {void} */
function pfDrawItems(pfx) {
  const { pf } = pfx;
  $('#pf-items').innerHTML = pf.items.map((it, i) => pfItemHtml(pfx, it, i)).join('') || '<div class="empty small">Kein Filament eingetragen</div>';
  /** @type {HTMLInputElement[]} */ ($$('#pf-items [data-k]')).forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
    pf.items[Number(el.dataset.i)][el.dataset.k] = el.value;
    if (el.tagName === 'SELECT') pfDrawItems(pfx);
    pfSchedulePreview(pfx);
  }));
  spoolPickWire($$('#pf-items select[data-k="spool_id"]'), pfx.spools, () => pf.printer_id);
  $$('#pf-items [data-del]').forEach((b) => b.addEventListener('click', () => {
    pf.items.splice(Number(b.dataset.del), 1);
    pfDrawItems(pfx);
    pfSchedulePreview(pfx);
  }));
  pfCheckAbrasive(pfx);
}
/** The two factors of abrasive filament in the price settings. @param {Function} num field of the settings page @param {Record<string, any>} st @returns {string} HTML */
const abrasiveFieldsHtml = (num, st) => (feat('abrasive_wear')
  ? num('abrasive_wear_maint', 'Abrasives Filament: Düsen-Wartung zählt … mal', st.abrasive_wear_maint, 'Richtwert 2')
    + num('abrasive_wear_cost', 'Abrasives Filament: Verschleiß im Preis mal', st.abrasive_wear_cost, 'Richtwert 1,5; gilt für neue Drucke') : '');
/** Their values from the form, only while it has them. @param {Record<string, any>} d @returns {Record<string, any>} */
const abrasiveValues = (d) => Object.fromEntries(['abrasive_wear_maint', 'abrasive_wear_cost'].filter((k) => k in d).map((k) => [k, d[k]]));
/** Warning: abrasive filament with a soft nozzle @param {PrintFormContext} options @returns {void} */
function pfCheckAbrasive({ pf, active, hotends }) {
  const box = $('#pf-warn');
  if (!box) return;
  const abrasive = pf.items.map((it) => active.find((s) => String(s.id) === String(it.spool_id))).filter(Boolean).filter((s) => PAGES_ABRASIVE_RE.test(`${s.material} ${
    s.color}`));
  const stainless = hotends.filter((h) => pf.hotend_ids.includes(h.id) && (pagesIsStainless(h) || /brass|messing/i.test(h.nozzle_type || '')));
  box.innerHTML = abrasive.length && stainless.length
    ? `<div class="notice warn" data-css="cursor:default">⚠ Abrasives Filament (${esc(abrasive.map((s) => s.material).join(', '))}) mit weicher Düse (${esc(stainless.map(
      pagesHotendLabel).join(', '))}). Das schleift die Düse schnell ab. Nimm besser gehärteten Stahl.</div>` : '';
}
/** Values for cost preview or saving @param {PrintFormContext} options @returns {PrintFormCollected} */
function pfCollect({ pf, job, p }) {
  return {
    duration_s: (Number(inputValue('#pf-h')) || 0) * PF_SECONDS_PER_HOUR + (Number(inputValue('#pf-m')) ||
      0) * 60,
    items: pf.items.map((it) => ({ spool_id: it.spool_id ? Number(it.spool_id) : null, grams: /** @type {any} */ (typedNumber(it.grams) ?? 0),
      price_per_kg: it.spool_id ? null : /** @type {any} */ (typedNumber(it.ppk)), ...wasteItemBody(it) })), // text goes to the server, which says so
    job_id: job ? job.id : null,
    printer_id: pf.printer_id, // preview and saving take the same printer
    // small parts: changed by hand → exactly these; otherwise the server derives them from the queue (same name)
    name: $('#pf-name') ? inputValue('#pf-name') : pf.name,
    ...(pf.parts ? { parts: pf.parts.filter((x) => x.part_id && x.qty !== 0) } : {}), // unreadable text goes to the server, which says so
    // send slicer time only if the real time comes from the printer (for the experience value)
    planned_s: job && !job.running && job.duration_s && job.start_exact && p && p.duration_s ? p.duration_s : null,
  };
}
/** Experience value: does the printer take longer/shorter than the slicer says? @param {PrintFormContext} pfx @returns {void} */
function pfOfferTimeFactor(pfx) {
  const { p, job } = pfx;
  if (!p || !p.duration_s || (job && !job.running && job.duration_s)) return;
  api('GET', 'timefactor').then((tf) => {
    const mat = p.filaments && p.filaments.length ? String(p.filaments[0].type || '').toUpperCase() : '';
    const perMaterial = tf.by_material && tf.by_material[mat];
    const f = perMaterial || (tf.factor ? { factor: tf.factor, n: tf.n } : null);
    if (!f || Math.abs(f.factor - 1) < PF_TIME_FACTOR_MIN_DIFF) return;
    const anchor = $('#pf-h') && $('#pf-h').closest('.field');
    if (!anchor) return;
    const realS = Math.round((p.duration_s * f.factor) / 60) * 60;
    const box = document.createElement('div');
    box.className = 'small muted';
    box.style.margin = '4px 2px 0';
    box.innerHTML = `${iconHtml('clock')} Erfahrungswert${perMaterial ? ` bei ${esc(mat)}` : ''}: der Drucker braucht ${f.factor > 1 ? `${
      Math.round((f.factor - 1) * 100)} % länger` : `${Math.round((
      1 - f.factor) * 100)} % kürzer`} als der Slicer (aus ${f.n} ${plural(f.n, 'Druck', 'Drucken')}) → ca. <b>${pagesFmtDur(
        realS)}</b> <button type="button" class="linkbtn" id="pf-tf">übernehmen</button>`;
    anchor.after(box);
    $('#pf-tf').addEventListener('click', () => { inputEl('#pf-h').value = String(Math.floor(realS / PF_SECONDS_PER_HOUR));
      inputEl('#pf-m').value = String(Math.round((realS % PF_SECONDS_PER_HOUR) / 60));
      pfSchedulePreview(pfx);
      box.remove(); });
  }).catch(() => {}); // without an experience value the time from the file stays
}
/** Recompute the cost preview with a delay (only once typing pauses briefly). @param {PrintFormContext} pfx @returns {void} */
function pfSchedulePreview(pfx) { clearTimeout(pfx.timer); pfx.timer = setTimeout(() => pfPreview(pfx), PF_PREVIEW_DELAY_MS); }
/**
 * Margin: that of the chosen project, otherwise the default margin
 * @param {Project[]} projects
 * @param {number} defaultMargin default margin in %
 * @returns {number} margin in %
 */
function pfSaleMargin(projects, defaultMargin) {
  const sel = selectionField('#pf-proj');
  const project = sel && sel.value && sel.value !== '__new' ? projects.find((x) => x.id === Number(sel.value)) : null;
  return project && project.margin_pct != null ? Number(project.margin_pct) : defaultMargin;
}
/** Load the small-part stock once; a failed call says why and is tried again next time. @param {PrintFormContext} pfx @returns {Promise<boolean>} is it there */
async function pfLoadParts(pfx) {
  if (pfx.partList) return true;
  try { pfx.partList = (await api('GET', 'parts')).items; return true; } catch (e) { fail(e); return false; }
}
/** Change small parts by hand: from now on the own list applies instead of the one from the queue @param {PrintFormValues} pf @returns {void} */
const pfTouchParts = (pf) => { if (!pf.parts) pf.parts = (pf.partsAuto || []).map((x) => ({ ...x })); };
/** Adds a small-parts row (first part from stock, quantity 1). @param {PrintFormContext} pfx @returns {Promise<void>} */
async function pfAddPart(pfx) {
  if (!await pfLoadParts(pfx)) return;
  if (!pfx.partList.length) { toast('Erst unter Lager › Kleinteile ein Teil anlegen'); return; }
  pfTouchParts(pfx.pf);
  pfx.pf.parts.push({ part_id: pfx.partList[0].id, qty: 1 });
  pfDrawParts(pfx);
  pfSchedulePreview(pfx);
}
/**
 * One small-parts row: selection, quantity, remove (note if the part has no price).
 * @param {{ id: number, name: string, unit: string, price?: number }[]} partList small-part stock
 * @param {PrintFormPart} row
 * @param {number} i Index
 * @returns {string} HTML
 */
function pfPartRowHtml(partList, row, i) {
  const part = partList.find((x) => x.id === row.part_id);
  return `<div class="row" data-css="gap:6px;align-items:center;margin-bottom:6px">
      <select data-pp="${i}" aria-label="Kleinteil" data-css="flex:1;min-width:0">${
        partList.map((x) => `<option value="${x.id}"${x.id === row.part_id ? ' selected' : ''}>${esc(x.name)}${x.price
        ? ` · ${fmtEur(x.price)}/${esc(x.unit)}` : ' · ohne Preis'}</option>`).join('')}</select>
      <input data-ppq="${i}" inputmode="decimal" value="${esc(numberText(row.qty))}" data-css="width:4.5em" aria-label="Menge">
      <button type="button" class="icon-btn" data-ppdel="${i}" aria-label="Entfernen">${ICON.trash}</button></div>${part && !part.price
        ? '<div class="small warn-txt" data-css="margin:-2px 0 6px">Ohne Preis. Trage unter Lager › Kleinteile den „Preis je Einheit“ ein.</div>' : ''}`;
}
/**
 * Small-parts rows: selection + quantity; price per unit comes from the small-parts stock
 * @param {PrintFormContext} pfx
 * @param {PrintFormPart[]} [fromServer] small parts according to the server (from the queue)
 * @returns {Promise<void>}
 */
async function pfDrawParts(pfx, fromServer) {
  const { pf } = pfx;
  const box = $('#pf-pitems'); if (!box) return;
  if (!pf.parts && fromServer) pf.partsAuto = fromServer.map((x) => ({ part_id: x.part_id, qty: x.qty }));
  const rows = pf.parts || pf.partsAuto || [];
  if (!rows.length) { box.innerHTML = '<div class="small muted" data-css="margin:0 2px 6px">Keine. Mit „+ Kleinteil“ trägst du z. B. Magnete oder Muttern ein.</div>';
    return; }
  if (!await pfLoadParts(pfx)) return;
  box.innerHTML = `<div class="card card-pad">${rows.map((r, i) => pfPartRowHtml(pfx.partList, r, i)).join('')}
      ${!pf.parts && pf.partsAuto && pf.partsAuto.length ? '<div class="small muted">aus der Warteschlange übernommen</div>' : ''}</div>`;
  /** @type {HTMLInputElement[]} */ ($$('[data-pp]', box)).forEach((s) => s.addEventListener('change', () => {
    pfTouchParts(pf);
    pf.parts[Number(s.dataset.pp)].part_id = Number(
    s.value); pfSchedulePreview(pfx); }));
  /** @type {HTMLInputElement[]} */ ($$('[data-ppq]', box)).forEach((s) => s.addEventListener('change', () => {
    pfTouchParts(pf);
    pf.parts[Number(s.dataset.ppq)].qty = /** @type {any} */ (typedNumber(
    s.value) ?? 0); pfSchedulePreview(pfx); }));
  $$('[data-ppdel]', box).forEach((s) => s.addEventListener('click', () => {
    pfTouchParts(pf);
    pf.parts.splice(Number(s.dataset.ppdel), 1);
    pfDrawParts(pfx);
    pfSchedulePreview(
    pfx); }));
}
/**
 * Cost breakdown of the preview, with selling price for "sale".
 * @param {PrintFormContext} pfx
 * @param {PrintCost} c
 * @returns {string} HTML
 */
function pfCostHtml(pfx, c) {
  const row = (l, v, hint = '') => `<tr><td>${l}${hint ? ` <span class="muted small">${hint}</span>` : ''}</td><td>${fmtEur(v)}</td></tr>`;
  const margin = pfx.pf.sale ? pfSaleMargin(pfx.projects, c.rates.default_margin_pct) : null;
  const license = pfx.pf.sale && typeof licenseBox === 'function' ? licenseBox({ file: pfx.src?.file || inputValue('#pf-name') }) : '';
  return `<div class="muted small">Druckkosten</div><div class="big" data-css="font-size:1.6rem">${fmtEur(c.total)}</div>
        <table class="tbl" data-css="margin-top:6px">
          ${row('Material', c.material, `${fmtNum(c.items.reduce((s, i) => s + i.grams, 0), 1)} g`)}
          ${row('Anteil Druckerpreis', c.depreciation, `${fmtNum(c.hours, 2)} h × ${fmtEur(c.rates.depreciation_per_h)}`)}
          ${row('Verbrauchsmaterial', c.consumables, c.rates.consumables_source === 'real' ? 'aus echten Kosten' : 'Pauschale')}
            ${row('Strom', c.power, (c.energy_wh ? `${fmtNum(c.energy_wh / 1000, 2)} kWh gemessen` : `${c.rates.printer ? c.rates.printer.power_w : 0} W pauschal`)
            + tariffPriceHint(c))}
          ${c.parts ? row('Kleinteile', c.parts, c.part_items.map((x) => `${fmtNum(x.qty, x.qty % 1 ? 1 : 0)} × ${esc(x.name)}`).join(', ')) : ''}
          ${c.markup ? row('Fehldruck-Aufschlag', c.markup, fmtPct(c.rates.markup_pct)) : ''}
        </table>${unpricedSpoolsHtml(c.items)}${c.settings_note ? `<p class="small warn-txt">${esc(c.settings_note)}</p>` : ''}
        ${featSlim() ? '' : pfx.pf.sale ? `<div data-css="margin-top:8px">Verkaufspreis bei ${fmtNum(margin, 2)} % Marge: <b>${fmtEur(sellingPrice(c.total,
    margin))}</b></div>` : '<div class="small muted" data-css="margin-top:8px">Privat: ohne Marge. Für einen Verkaufspreis oben „Verkauf“ wählen.</div>'}${license}`;
}
/** Fetches the cost preview from the server and shows it (errors in the cost box). @param {PrintFormContext} pfx @returns {Promise<void>} */
async function pfPreview(pfx) {
  try {
    const cost = await api('POST', 'prints/preview', pfCollect(pfx));
    const box = $('#pf-cost'); if (!box) return; // the answer comes after the form was left
    pfDrawParts(pfx, cost.part_items);
    box.innerHTML = pfCostHtml(pfx, cost);
  } catch (e) {
    const box = $('#pf-cost'); if (box) box.innerHTML = `<span class="bad-txt small">${esc(e.message)}</span>`;
  }
}
/** remembered print profile for this model (print statistics › models) @returns {Promise<void>} */
async function pfShowProfile() {
  const box = $('#pf-profile'); const name = /** @type {{ value?: string }} */ ($('#pf-name') || {}).value || '';
  if (!box || !feat('print_profile') || !name.trim()) { if (box) box.hidden = true; return; }
  try {
    const pr = await api('GET', `printplus/profile?name=${encodeURIComponent(name.trim())}`);
    if (!pr) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = `<div class="card card-pad" data-css="background:var(--surface-2)">${iconHtml('clipboard')} <b>Gemerktes Druckprofil:</b> ${esc([pr.sort, pr.plate,
      pr.nozzle_temp
      && `Düse ${pr.nozzle_temp}`, pr.bed_temp && `Bett ${pr.bed_temp}`].filter(Boolean).join(' · '))}${pr.notes ? `<br><i>${esc(pr.notes)}</i>` : ''}</div>`;
  } catch { box.hidden = true; } // without a remembered profile simply show nothing
}
/** Said after saving when the print took filament from a roll, as the detail window says it. @param {{ items?: { grams?: number }[] }} body @returns {string} */
const pfBookedText = (body) => (body.items?.some((i) => Number(i.grams) > 0) ? ' · Filament abgebucht' : '');
/** Preset for „Was kostet das?“ from the cost calculator. @param {PrintFormCollected} d @returns {WhatCostsDefault} */
const pfWhatCosts = (d) => ({ name: d.name || '', grams: d.items.reduce((sum, it) => sum + (it.grams || 0), 0), seconds: d.duration_s, printer_id: d.printer_id,
  form: d });
/** Wires up back, "+ filament", print time and private/sale. @param {PrintFormContext} pfx @returns {void} */
function pfWireCommon(pfx) {
  const { pf, mode } = pfx;
  $('#pf-back').addEventListener('click', () => printerPrintStart(mode));
  $('#pf-add').addEventListener('click', () => {
    pf.items.push(pfEmptyItem());
    pfDrawItems(pfx);
  });
  ['#pf-h', '#pf-m'].forEach((s) => $(s).addEventListener('input', () => pfSchedulePreview(pfx)));
  $('#pf-what-costs')?.addEventListener('click', () => whatCostsDialog(pfWhatCosts(pfCollect(pfx))));
  $$('[data-sale]', view).forEach((b) => b.addEventListener('click', () => {
    pf.sale = b.dataset.sale === '1';
    $$('[data-sale]', view).forEach((x) => x.classList.toggle('on', x === b));
    pfSchedulePreview(pfx);
  }));
}
/** Wires up the result buttons (shows parts and reason as appropriate) and the field for the stock. @param {PrintFormContext} options @returns {void} */
function pfWireResult({ pf, src, p, job }) {
  const count = (Array.isArray(p?.objects) ? p.objects.length : Number(p?.objects)) || 1;
  prodaMount($('#pf-stock'), { file: src?.file, plate: p?.index ?? job?.plate, count, isPartial: () => pf.result === 'partial' }).catch(fail);
  $('#pf-parts').hidden = pf.result !== 'partial';
  $$('[data-res]', view).forEach((b) => b.addEventListener('click', () => {
    pf.result = b.dataset.res;
    $$('[data-res]', view).forEach((x) => x.classList.toggle('on', x === b));
    $('#pf-parts').hidden = pf.result !== 'partial';
    $('#pf-reason-wrap').hidden = pf.result === 'good';
  }));
}
/** Reasons: fixed + own; "+ new reason" opens an input field @param {PrintFormContext} options @returns {void} */
function pfWireReasons({ pf }) {
  /** Draw and wire up the buttons for the failure reasons. */
  const drawReasons = (list) => {
    $('#pf-reason').innerHTML = list.map((r) => `<button type="button" class="chip${pf.reason === r ? ' on' : ''}" data-reason="${esc(r)}">${esc(r)}</button>`).join('')
      + '<button type="button" class="chip" data-reason-new>+ Neuer Grund</button>';
    $$('[data-reason]', view).forEach((b) => b.addEventListener('click', () => {
      pf.reason = pf.reason === b.dataset.reason ? '' : b.dataset.reason;
      $('#pf-reason-new').hidden = true; inputEl('#pf-reason-new').value = '';
      $$('[data-reason]', view).forEach((x) => x.classList.toggle('on', x.dataset.reason === pf.reason));
    }));
    $('[data-reason-new]', view).addEventListener('click', () => {
      pf.reason = '';
      $$('[data-reason]', view).forEach((x) => x.classList.remove('on'));
      const input = $('#pf-reason-new');
      input.hidden = false;
      input.focus();
    });
  };
  drawReasons(PRINTS_FAIL_REASONS);
  printsFailReasons().then(drawReasons);
  $('#pf-reason-new').addEventListener('input', (e) => { pf.reason = /** @type {HTMLInputElement} */ (e.target).value.trim(); });
}
/** Wires up the project selection (new project) and the hotend chips. @param {PrintFormContext} pfx @returns {void} */
function pfWireProjectAndHotends(pfx) {
  projectPickWire(selectionField('#pf-proj'), '#pf-newproj');
  pfWishWire('pf', selectionField('#pf-proj'));
  pfPlateQtyWire('pf', pfx);
  $$('[data-res]', view).forEach((b) => b.addEventListener('click', () => pfPlateQtyShow(pfx)));
  $('#pf-proj').addEventListener('change', (e) => {
    $('#pf-newproj-wrap').hidden = /** @type {HTMLInputElement} */ (e.target).value !== '__new';
    pfSchedulePreview(pfx);
  });
  pfWireHotends(pfx);
}
/** Wires up the hotend chips. @param {PrintFormContext} pfx @returns {void} */
function pfWireHotends(pfx) {
  const { pf } = pfx;
  $$('#pf-hotends [data-hid]').forEach((b) => b.addEventListener('click', () => {
    const id = Number(b.dataset.hid);
    pf.hotend_ids = pf.hotend_ids.includes(id) ? pf.hotend_ids.filter((x) => x !== id) : [...pf.hotend_ids, id];
    b.classList.toggle('on', pf.hotend_ids.includes(id));
    pfCheckAbrasive(pfx);
  }));
}
/** Checks before saving; false = cancel @param {PrintFormValues} pf @returns {boolean} */
function pfReadyToSave(pf) {
  if (!pf.result) { toast('Wähle zuerst das Ergebnis.'); return false; }
  if (pf.result === 'partial') {
    const partsTotal = Number(inputValue('#pf-ptot')) || 0, partsOk = Number(inputValue('#pf-pok')) || 0;
    if (partsTotal < 2 || partsOk >= partsTotal) { toast('Teilweise gilt nur bei verlorenen Teilen, z. B. 6 gut von 8. Alles brauchbar, aber nicht perfekt? Wähle „Mängel“.');
      return false; }
  }
  const noGrams = !pf.items.some((it) => parseNum(it.grams) > 0) || pf.items.some((it) => it.spool_id && !(parseNum(it.grams) > 0));
  if (noGrams && !confirm('Ohne Gramm bucht die App dieses Filament nicht ab. Trotzdem speichern? Du kannst es später am Druck nachtragen.')) return false;
  const missing = pf.items.filter((it) => !it.spool_id && parseNum(it.grams) > 0);
  return !(missing.length && !confirm(`${missing.length} Filament ohne Rolle: Diese Gramm zieht die App nicht ab. Trotzdem speichern?`));
}
/**
 * Request for POST prints from the form fields and the preview values.
 * @param {PrintFormContext} pfx
 * @param {PrintFormCollected} collected
 * @returns {object}
 */
function pfSaveBody(pfx, collected) {
  const { pf, src, job } = pfx;
  const proj = inputValue('#pf-proj');
  return {
    ...collected, name: inputValue('#pf-name'), date: inputValue('#pf-date'), result: pf.result,
      fail_reason: pf.reason || null,
    ...pfPartsBody(pf),
    plate_id: inputValue('#pf-plate') || null, hotend_ids: pf.hotend_ids,
    project_id: proj && proj !== '__new' ? Number(proj) : null, new_project_name: proj === '__new' ? inputValue('#pf-newproj') : null,
    notes: inputValue('#pf-notes'), file_name: src && src.file ? src.file : null,
    plate_index: src && src.plate ? src.plate.index : null,
    sale: pf.sale, job_id: job ? job.id : null, mark: inputValue('#pf-mark') || null,
  };
}
/**
 * The printer reported filament on a spool the print does not name: ask whether that report was wrong. Saving goes on either way.
 * @param {Object<string, any>} body request for POST prints
 * @returns {Promise<Object<string, any>>} with `return_reported`: the spools that get the reported grams back
 */
async function pfAskStrayUse(body) {
  if (!body.job_id) return body;
  let reports = [];
  try { reports = (await api('POST', 'prints/preview', body)).other_reports || []; } catch { /* offline: the booking goes on, nothing is returned */ }
  if (!reports.length) return body;
  const lines = reports.map((r) => `• ${fmtNum(r.grams, 0)} g auf „${r.label}“`).join('\n');
  const back = confirm(`Der Drucker hat während dieses Drucks Verbrauch auf Rollen gemeldet, die nicht im Druck stehen:\n\n${lines}\n
OK: Die Meldung war falsch, die Gramm kommen auf die Rolle zurück.\nAbbrechen: Der Abzug bleibt.\nDen Druck speichert die App in beiden Fällen.`);
  return back ? { ...body, return_reported: reports.map((r) => r.spool_id) } : body;
}
/** Grams more than the spool holds that may still come from the estimate of the remainder */
const PF_REST_TOLERANCE_G = 50;
/**
 * Clearly more grams than the spools hold are mostly a typing error: ask. Not after a reported print, there the printer may have deducted already.
 * @param {PrintFormContext} pfx
 * @returns {boolean} false = back to the form
 */
function pfEnoughOnSpools({ pf, job, spools }) {
  if (job) return true;
  const used = new Map();
  for (const it of pf.items) if (it.spool_id) used.set(Number(it.spool_id), (used.get(Number(it.spool_id)) || 0) + (parseNum(it.grams) || 0));
  const lines = spools.flatMap((s) => {
    const g = used.get(s.id), rest = stockRemainingInfo(s);
    return g && rest && g > rest.g + PF_REST_TOLERANCE_G ? [`• ${stockSpoolTitle(s)}: ${fmtNum(g, 0)} g eingetragen, noch ${fmtNum(rest.g, 0)} g drauf`] : [];
  });
  return !lines.length || confirm(`So viel ist laut App nicht auf der Rolle:\n\n${lines.join('\n')}\n\nTrotzdem speichern?`);
}
/**
 * Saves the print, deducts the filament and asks about spools that became empty.
 * @param {PrintFormContext} pfx
 * @param {MouseEvent} ev
 * @returns {Promise<void>}
 */
async function pfSave(pfx, ev) {
  const collected = pfCollect(pfx);
  if (!pfReadyToSave(pfx.pf) || !pfEnoughOnSpools(pfx)) return;
  const stock = prodaRead($('#pf-stock'));
  if (stock === false) return;
  await withBusy(/** @type {HTMLButtonElement} */ (ev.target), async () => {
    const wish = pfWishChosen('pf'), done = pfWishDoneChosen('pf');
    const body = await pfAskStrayUse(pfSaveBody(pfx, collected));
    const r = await api('POST', 'prints', wish ? { ...body, project_id: await pfWishProject(wish), new_project_name: null } : body);
    if (stock && r.id) await prodaSave(r.id, stock);
    await pfWishDoneReport(wish, done, pfx.pf.result);
    routerUpdatePrintBadge();
    toast(`Druck gespeichert${pfBookedText(body)} · ${fmtEur(r.cost.total)}`);
    await pfAskEmptiedSpools(r.emptied, pfx.spools);
    if (r.unknown.length) toast(`Restgewicht unbekannt bei: ${r.unknown.map((u) => u.label).join(', ')}. Wiege die Rollen.`);
    location.hash = '#prints';
    void reprintAsk(r.id); // lost parts: back into the queue? (reprint.js)
  }, null, { staysBlocked: true }); // saved: blocked until the prints page (no second print)
}
/**
 * Spools that dropped to 0 g through the print: mark as used up and offer reordering (one after another)
 * @param {{ id: number, label: string }[]} emptied spools that became empty
 * @param {Spool[]} spools
 * @returns {Promise<void>}
 */
async function pfAskEmptiedSpools(emptied, spools) {
  for (const e of emptied) {
    if (!confirm(`${e.label} ist leer (0 g). Als verbraucht markieren?`)) continue;
    const saved = await undoable('PUT', `spools/${e.id}`, { status: 'empty' });
    undoChange(`${e.label} als verbraucht markiert`, saved.undo);
    const s = spools.find((x) => x.id === e.id);
    if (s) {
      await remainingAskReorder(s);
      await /** @type {Promise<void>} */ (new Promise((ok) => { formAfterClose(ok); }));
    }
  }
}
