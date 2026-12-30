'use strict';
/* Layerholm – diagnosis recording per printer (function „diagnostics“, admin only; server: lib/core/diagnosis.js).
   "Record diagnosis" button in the printer card under Settings › Printers: records 1, 2 or 5 minutes of what the printer
   sends to the app anyway (listening only), shows the remaining time, then a preview of the anonymized file and "Download".
   The file goes nowhere except to this device.
   Provides: diagButtonHtml, diagOpen
   Depends on: basics.js (api, esc, toast, fail, saveBlob, isAdmin, $), forms.js (formOpenModal, formModal), feature-switches.js (feat),
   help.js (helpReportIssue), printer-drawings.js (drawingIface).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: diag (diagnosis) – global names in this file start with diag… or DIAG_… (tools/global-names.mjs checks this)

const DIAG_POLL_MS = 1000;
const DIAG_PREVIEW_CHARS = 60000; // shorten the preview (faster dialog); the file itself stays complete
const DIAG_BYTES_PER_KB = 1024;
/** selectable durations (seconds → label); the server accepts only these (lib/core/diagnosis.js DIAGNOSIS_LAST) */
const DIAG_DURATIONS = { 60: '1 Minute (reicht meist)', 120: '2 Minuten', 300: '5 Minuten (z. B. für einen Düsen- oder Farbwechsel)' };
const DIAG_STANDARD_S = 60;

/**
 * State of a recording (GET diagnose/<id>).
 * @typedef {{ state: 'none'|'running'|'done', seconds?: number, rest_s?: number, entries?: number, bytes?: number, discarded?: number,
 *   file_name?: string }} DiagState
 */
/**
 * Answer of the server with the state in the new spelling (an older server still says "keine", "laeuft", "fertig").
 * @param {any} answer snapshot from the server
 * @returns {any} the same answer
 */
function diagState(answer) {
  if (answer && typeof answer === 'object') answer.state = legacyValue('diagnosisState', answer.state);
  return answer;
}

/**
 * State of the open dialog.
 * @typedef {{ id: number, isOpen: boolean, snapshot: DiagState, file: object|null, saved?: boolean, timer: number }} DiagCtx
 */

/**
 * Button for the printer card – only for admins and with the feature switched on.
 * @param {number} printerId
 * @returns {string} HTML (empty if not allowed)
 */
function diagButtonHtml(printerId) {
  if (!feat('diagnostics') || !isAdmin()) return '';
  return `<button class="btn" type="button" data-pdiag="${printerId}" data-jump="printer-diag">${iconHtml('status')} Diagnose aufzeichnen</button>`;
}

/** "Report problem" button in the dialog – only with the feature "report_issue" switched on. @returns {string} HTML */
const diagReportHtml = () => (feat('report_issue') ? '<button class="btn" type="button" id="diag-report">' + iconHtml('mail') + ' Problem melden</button>' : '');

/** Hint below the "Report problem" button. @returns {string} HTML (empty without the feature "report_issue") */
const diagReportHintHtml = () => (feat('report_issue')
  ? '<p class="muted small" data-css="margin:6px 0 0">„Problem melden“ zeigt dir einen fertigen Text für die Projektseite (Version, Druckertyp). ' +
    'Du kopierst ihn dorthin und hängst die Datei selbst an. Die App schickt nichts.</p>' : '');

/**
 * Display name of the printer type (type / interface) of a printer, e.g. „Klipper (Moonraker)“.
 * @param {number} printerId
 * @returns {string} empty if the printer is unknown
 */
function diagTypeName(printerId) {
  const p = (state.printers || []).find((x) => x.id === printerId);
  return p ? drawingIface(p.iface || 'bambu').name : '';
}

/**
 * Dialog content: explanation, progress, preview.
 * @returns {string} HTML
 */
function diagBodyHtml() {
  return `<p class="muted small" data-css="margin-top:0">Zeichnet für die gewählte Dauer auf, was der Drucker der App schickt. Die App hört nur mit und
    sendet keine Befehle. Seriennummer, Zugangscode, Schlüssel, IP-/MAC-Adressen, WLAN-, Geräte- und Benutzernamen und die Namen der Druckdateien
    macht die App vorher unkenntlich. Die Datei bleibt auf diesem Gerät, bis du sie selbst weitergibst. Am meisten ist während eines Drucks zu sehen.</p>
    <label class="field">Aufzeichnungsdauer
      <select id="diag-duration">${Object.entries(DIAG_DURATIONS).map(([k, l]) => `<option value="${k}"${Number(k) === DIAG_STANDARD_S ? ' selected' : ''}>${l}</option>`)
        .join('')}</select></label>
    <progress id="diag-progress" max="60" value="0" data-css="width:100%;visibility:hidden"></progress>
    <p class="small" id="diag-text" data-css="min-height:6em"></p>
    <div class="btn-row"><button class="btn" type="button" id="diag-cancel" data-css="visibility:hidden">Aufzeichnung abbrechen</button>${diagReportHtml()}</div>
    ${diagReportHintHtml()}
    <pre id="diag-preview" hidden data-css="white-space:pre-wrap;font-size:.72rem;height:30vh;overflow:auto;margin:8px 0 0"></pre>`;
}

/** Text below the progress per state. @param {DiagState} s @returns {string} */
function diagStateText(s) {
  const n = s.entries || 0, kb = Math.round((s.bytes || 0) / DIAG_BYTES_PER_KB);
  const limit = s.discarded ? ` · ${s.discarded} weitere über der Größengrenze nicht aufgenommen` : '';
  if (s.state === 'running') return `● Zeichnet auf … noch ${s.rest_s} s · ${n} ${plural(n, 'Meldung', 'Meldungen')} (${kb} KB)${limit}`;
  if (s.state === 'done') return `Fertig: ${n} ${plural(n, 'Meldung', 'Meldungen')} (${kb} KB)${limit}. Unten die Vorschau, „Herunterladen“ speichert ${s.file_name}.`;
  return 'Bereit. „Aufzeichnung starten“ beginnt, Schließen bricht eine laufende Aufzeichnung ab.';
}

/** Adapt the dialog to the current state (progress, text, buttons). @param {DiagCtx} ctx @returns {void} */
function diagShow(ctx) {
  const s = ctx.snapshot, bar = /** @type {HTMLProgressElement|null} */ ($('#diag-progress'));
  if (!bar) return;
  // progress and second button keep their place while hidden, the preview gets its place when a recording starts: nothing moves when the printer is done
  bar.style.visibility = s.state === 'none' ? 'hidden' : 'visible';
  $('#diag-preview').hidden = s.state === 'none';
  bar.max = s.seconds || DIAG_STANDARD_S;
  const duration = /** @type {HTMLSelectElement|null} */ ($('#diag-duration'));
  if (duration) duration.disabled = s.state === 'running';
  bar.value = s.state === 'done' ? bar.max : bar.max - (s.rest_s ?? bar.max);
  $('#diag-text').textContent = diagStateText(s);
  $('#diag-text').classList.remove('bad-txt');
  $('#diag-cancel').style.visibility = bar.style.visibility;
  $('#diag-cancel').textContent = s.state === 'done' ? 'Neu aufzeichnen' : 'Aufzeichnung abbrechen';
  const submit = /** @type {HTMLButtonElement} */ ($('[type=submit]', formModal));
  submit.textContent = s.state === 'done' ? 'Herunterladen' : 'Aufzeichnung starten';
  submit.disabled = s.state === 'running';
}

/** Both buttons that change their words keep the width of their first, longest ones. @returns {void} */
function diagKeepWidths() {
  for (const b of [$('#diag-cancel'), $('[type=submit]', formModal)]) b.style.minWidth = `${b.offsetWidth}px`;
}

/** Fetch the finished file and show it as a preview. @param {DiagCtx} ctx @returns {Promise<void>} */
async function diagFileLoad(ctx) {
  ctx.file = await api('GET', `diagnosis/${ctx.id}/file`);
  const txt = JSON.stringify(ctx.file, null, 1);
  const pre = $('#diag-preview');
  if (!pre) return;
  pre.textContent = txt.length > DIAG_PREVIEW_CHARS ? `${textCut(txt, DIAG_PREVIEW_CHARS)}\n… (Vorschau gekürzt, die Datei ist vollständig)` : txt;
}

/** Poll the state while the dialog is open and recording is running. @param {DiagCtx} ctx @returns {Promise<void>} */
async function diagQuery(ctx) {
  if (!ctx.isOpen || !$('#diag-text')) return;
  try {
    ctx.snapshot = diagState(await api('GET', `diagnosis/${ctx.id}`));
    diagShow(ctx);
    if (ctx.snapshot.state === 'done' && !ctx.file) await diagFileLoad(ctx);
  } catch (e) { diagError(e); }
  if (ctx.isOpen && ctx.snapshot.state === 'running') ctx.timer = setTimeout(() => diagQuery(ctx), DIAG_POLL_MS);
}

/** Show an error in the dialog (e.g. "printer is currently not connected …"). @param {any} e @returns {void} */
function diagError(e) {
  const box = $('#diag-text');
  if (!box) { fail(e); return; }
  box.textContent = e.message || String(e);
  box.classList.add('bad-txt');
}

/** Main button: start or (when finished) download. The window stays open. @param {DiagCtx} ctx @returns {Promise<false>} */
async function diagMainButton(ctx) {
  if (ctx.snapshot.state === 'done') {
    // tapped before the file was here, or loading it failed: fetch it now, never record over it
    if (!ctx.file) try { await diagFileLoad(ctx); } catch (e) { diagError(e); return false; }
    saveBlob(ctx.snapshot.file_name || 'layerholm-diagnosis.json', new Blob([JSON.stringify(ctx.file, null, 1)], { type: 'application/json' }));
    ctx.saved = true;
    toast('Diagnose-Datei gespeichert');
    return false;
  }
  await diagStart(ctx);
  return false;
}

/**
 * "Record again" appears where "cancel" was a moment ago: a finished recording that nobody saved is only replaced after a question.
 * @param {DiagCtx} ctx
 * @returns {Promise<void>}
 */
async function diagAgain(ctx) {
  if (ctx.saved || confirm('Neu aufzeichnen? Die fertige Aufzeichnung ist noch nicht heruntergeladen und geht verloren.')) await diagStart(ctx);
}

/** Start recording (replaces a finished one) and trigger polling of the state. @param {DiagCtx} ctx @returns {Promise<void>} */
async function diagStart(ctx) {
  try {
    ctx.file = null;
    ctx.saved = false;
    $('#diag-preview').textContent = '';
    const duration = /** @type {HTMLSelectElement|null} */ ($('#diag-duration'));
    ctx.snapshot = diagState(await api('POST', `diagnosis/${ctx.id}/start`, { seconds: Number(duration ? duration.value : DIAG_STANDARD_S) }));
    diagShow(ctx);
    clearTimeout(ctx.timer);
    ctx.timer = setTimeout(() => diagQuery(ctx), DIAG_POLL_MS);
  } catch (e) { diagError(e); }
}

/** Cancel a running recording (button in the dialog or closing the dialog). @param {DiagCtx} ctx @returns {Promise<void>} */
async function diagCancel(ctx) {
  clearTimeout(ctx.timer);
  if (ctx.snapshot.state !== 'running') return;
  try { ctx.snapshot = diagState(await api('POST', `diagnosis/${ctx.id}/cancel`, {})); } catch (e) { fail(e); return; }
  if (ctx.isOpen) { diagShow(ctx); toast('Aufzeichnung abgebrochen'); }
}

/**
 * Open the diagnosis dialog for a printer (also shows a recording that is already running or finished).
 * @param {number} printerId
 * @param {string} name printer name for the title
 * @returns {Promise<void>}
 */
async function diagOpen(printerId, name) {
  /** @type {DiagCtx} */
  const ctx = { id: printerId, isOpen: true, snapshot: { state: 'none' }, file: null, timer: 0 };
  try { ctx.snapshot = diagState(await api('GET', `diagnosis/${printerId}`)); } catch (e) { fail(e); return; }
  formOpenModal({ title: `Diagnose: ${name || 'Drucker'}`, body: diagBodyHtml(), submitLabel: 'Aufzeichnung starten', cancelLabel: 'Schließen',
    onSubmit: () => diagMainButton(ctx) });
  formAfterClose(() => { ctx.isOpen = false; diagCancel(ctx); });
  // second button: "cancel" during recording, "record again" afterwards
  const report = $('#diag-report');
  if (report) report.addEventListener('click', () => helpReportIssue('diagnosis', diagTypeName(printerId)));
  $('#diag-cancel').addEventListener('click', lockedClick(() => (ctx.snapshot.state === 'done' ? diagAgain(ctx) : diagCancel(ctx))));
  diagKeepWidths();
  diagShow(ctx);
  formPinTop(); // the preview of a recording started here goes below what is on the screen
  if (ctx.snapshot.state !== 'none') diagQuery(ctx);
}
