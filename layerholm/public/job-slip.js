'use strict';
/* Layerholm – job slip of a project (page #slip?id=…, feature “job_slip”, server: lib/billing/job-slip-routes.js): parts, steps with tick, date and
   person, shipping details and the printout. Handing over goes the way of the project itself (PUT projects), so the board, the wish and the closing
   follow as usual. Also: the line "3 of 5 steps" for board and project list, and printing several slips at once.
   Depends on: basics.js (api, esc, fmtDate, fmtDateTime, toast, fail, view, isAdmin), feature-switches.js (viewerOnly, feat), forms.js (formOpenModal),
   form-changes.js (formChangesCheck), router.js (ROUTES, routerSetTitle), shipment-tracking.js (TRACKING_CARRIERS). */
// Prefix: slip – global names of this file are called slip… (checked by tools/global-names.mjs)

/**
 * One step as GET slips/<id> answers it.
 * @typedef {{ id: number, kind: string, name: string, done: boolean, done_at: string|null, done_by: string|null, auto: boolean }} SlipStep
 */
/**
 * The slip of one project.
 * @typedef {{ project: { id: number, name: string, closed: boolean, stage: string|null, handover: string|null, delivered: boolean, due_date: string|null },
 *   parts: { id: number, name: string, qty: number, total: number, ready: number|null, filaments: { text: string, hex: string }[], piece_texts?: PieceText[] }[],
 *   stock: { product: string, variant: string, qty: number, kind: string }[], steps: SlipStep[], done: number,
 *   shipping: { carrier?: string|null, tracking_no?: string|null, shipped_on: string|null }, customer?: string, note?: string, work?: string[] }} Slip
 */

/** The slip on screen. @type {Slip|null} */
let slipShown = null;

/** "3 von 5 Schritten" for a card or row, '' for a project without a slip. @param {{ done: number, total: number }|null|undefined} slip @returns {string} */
const slipCountText = (slip) => (slip && feat('job_slip') ? `${slip.done} von ${slip.total} Schritten` : '');

/** The same as a line under a project row or board card. @param {{ done: number, total: number }|null|undefined} slip @returns {string} */
const slipLineHtml = (slip) => (slipCountText(slip) ? `<div class="small muted">${iconHtml('clipboard')} ${slipCountText(slip)}</div>` : '');

/** What the project list can filter by besides open and closed. @returns {string} options of the list filter */
const slipFilterHtml = () => (feat('job_slip') ? '<option value="pack">noch zu verpacken</option><option value="ship">noch zu versenden</option>' : '');
/** The query of the project list for the chosen filter. @param {string} value chosen option @returns {{ closed: string, slip?: string }} */
const slipFilterQuery = (value) => (value === 'pack' || value === 'ship' ? { closed: '0', slip: value } : { closed: value });

/** Button above the project list for printing several slips. @returns {string} */
const slipListButtonHtml = () => (feat('job_slip') ? '<button type="button" class="btn block" data-slipmany data-css="margin-bottom:12px">' + iconHtml('printer') +
  ' Auftragszettel drucken</button>' : '');

/** Button in the window of a project. @param {{ id?: number }} p @returns {string} */
const slipProjectButtonHtml = (p) => (feat('job_slip') && p.id
  ? `<button type="button" class="btn full" data-leave data-slipopen="${p.id}" data-css="margin-top:10px">${iconHtml('clipboard')} Auftragszettel</button>` : '');

/** Address of the print page of these projects. @param {number[]} ids @returns {string} */
const slipPrintUrl = (ids) => `/api/slips/print.html?ids=${ids.join(',')}`;

/** Colours and materials of a part. @param {{ text: string, hex: string }[]} filaments @returns {string} */
const slipColorsHtml = (filaments) => filaments.map((f) => `${f.hex ? `<span class="card-sw" data-css="background:${cssCol(f.hex)}"></span> ` : ''}${esc(f.text)}`).join(' · ');

/** One part of the order. @param {Slip['parts'][number]} p @returns {string} */
const slipPartHtml = (p) => `<li><div class="slip-line"><b>${esc(p.name)}</b><span>${p.ready === null ? `${p.total} Stück` : `${p.ready} von ${p.total} gedruckt`}</span></div>
  ${p.filaments.length ? `<div class="muted small">${slipColorsHtml(p.filaments)}</div>` : ''}${pieceLineHtml(p)}</li>`;

/** Pieces from the stock of finished products. @param {Slip['stock'][number]} s @returns {string} */
const slipStockHtml = (s) => `<li><div class="slip-line"><b>${esc([s.product, s.variant].filter(Boolean).join(' · '))}</b>
  <span>${s.qty} Stück aus dem Bestand</span></div></li>`;

/** Parts and note. @param {Slip} v @returns {string} */
function slipPartsHtml(v) {
  const rows = v.parts.map(slipPartHtml).join('') + v.stock.map(slipStockHtml).join('');
  const none = '<p class="muted">Noch keine Teile. Plane sie im Projekt in der Stückliste.</p>';
  const note = v.note ? `<h3>Notiz</h3><p class="slip-note">${esc(v.note)}</p>` : '';
  return `<div class="card card-pad"><h2>Teile</h2>${rows ? `<ul class="slip-list">${rows}</ul>` : none}${note}</div>`;
}

/** Date and person of a tick. @param {SlipStep} s @returns {string} */
function slipWhoText(s) {
  if (!s.done) return '';
  return [s.done_at ? fmtDateTime(s.done_at) : '', s.auto ? 'automatisch abgehakt' : s.done_by || ''].filter(Boolean).join(' · ');
}

/** One step with its box. @param {SlipStep} s @returns {string} */
function slipStepHtml(s) {
  const remove = s.kind === 'own' && !viewerOnly() ? `<button type="button" class="btn sm" data-slipdrop="${s.id}" aria-label="Schritt ${esc(s.name)} entfernen">✕</button>` : '';
  const who = slipWhoText(s);
  return `<li class="slip-step"><label class="check"><input type="checkbox" data-slipstep="${s.id}"${s.done ? ' checked' : ''}${viewerOnly() ? ' disabled' : ''}>
    <span>${esc(s.name)}${who ? `<span class="muted small slip-who">${esc(who)}</span>` : ''}</span></label>${remove}</li>`;
}

/** The steps with the count. @param {Slip} v @returns {string} */
function slipStepsHtml(v) {
  const add = viewerOnly() ? '' : '<button type="button" class="btn" id="slip-add">＋ Schritt</button>';
  const open = viewerOnly() ? [] : v.work ?? [];
  const work = open.length ? `<button type="button" class="btn" id="slip-work" title="${esc(open.join(', '))}">Arbeitsschritte übernehmen (${open.length})</button>` : '';
  const defaults = isAdmin() ? '<button type="button" class="btn" data-slipdefaults>Vorgabe ändern</button>' : '';
  return `<div class="card card-pad"><h2>Schritte</h2><p class="muted small">${v.done} von ${v.steps.length} Schritten erledigt</p>
    <ul class="slip-list">${v.steps.map(slipStepHtml).join('')}</ul><div class="btn-row">${add}${work}${defaults}</div></div>`;
}

/** Shipping details as a form; for “view only” just what is filled in. @param {Slip} v @returns {string} */
function slipShippingHtml(v) {
  const s = v.shipping;
  if (viewerOnly()) {
    const text = [s.carrier, s.shipped_on ? fmtDate(s.shipped_on) : ''].filter(Boolean).join(' · ');
    return `<div class="card card-pad"><h2>Versand</h2><p>${esc(text) || '<span class="muted">Nichts eingetragen.</span>'}</p></div>`;
  }
  const carriers = Object.entries(TRACKING_CARRIERS).filter(([k]) => k !== 'other').map(([, c]) => `<option value="${esc(c[0])}">`).join('');
  return `<div class="card card-pad"><h2>Versand</h2><p class="muted small">Alles freiwillig. Die App fragt bei keinem Versanddienst nach.</p>
    <form id="slip-shipping" class="form-grid"><label class="field"><span class="field-name">Versanddienst</span>
      <input name="carrier" list="slip-carriers" maxlength="40" value="${esc(s.carrier || '')}"><datalist id="slip-carriers">${carriers}</datalist></label>
    <label class="field"><span class="field-name">Datum</span><input type="date" name="shipped_on"${dateAttrs()} value="${esc(s.shipped_on || '')}"></label>
    <label class="field full"><span class="field-name">Sendungsnummer</span><input name="tracking_no" maxlength="60" value="${esc(s.tracking_no || '')}"></label>
    <div class="btn-row full"><button class="btn primary">Versand speichern</button></div></form></div>`;
}

/** Head of the page: order, customer, date and the buttons. @param {Slip} v @returns {string} */
function slipHeadHtml(v) {
  const facts = [`Projekt Nr. ${v.project.id}`, v.customer ? `Kunde: ${v.customer}` : '', v.project.due_date ? `Termin: ${fmtDate(v.project.due_date)}` : ''];
  const state = v.project.delivered ? '<span class="pill ok">übergeben</span>' : '';
  return `<div class="card card-pad"><h2 class="slip-title">${esc(v.project.name)} ${state}</h2><p>${facts.filter(Boolean).map(esc).join(' · ')}</p>
    <div class="btn-row"><button type="button" class="btn primary" id="slip-print">${iconHtml('printer')} Zettel drucken</button>
    <button type="button" class="btn" id="slip-project">Projekt öffnen</button></div></div>`;
}

/** Load and draw the slip again. @returns {Promise<void>} */
async function slipReload() {
  const id = slipShown?.project.id;
  if (id && location.hash === `#slip?id=${id}`) await slipDraw(id);
}

/** Tick or untick a step on the server. @param {number} stepId @param {boolean} done @returns {Promise<any>} */
const slipMark = (stepId, done) => api('PUT', `slips/${slipShown.project.id}/steps/${stepId}`, { done });

/** The handover as the server holds it now, so that nobody hands over twice. @returns {Promise<boolean>} true = still as shown */
async function slipHandoverUnchanged() {
  const now = await api('GET', `slips/${slipShown.project.id}`);
  if (now.project.delivered === slipShown.project.delivered) return true;
  toast('Das Projekt hat sich inzwischen geändert. Hier ist der neue Stand.');
  return false;
}

/** Hand the order over, the same way the project itself does it. @param {SlipStep} step @returns {void} */
function slipHandOverDialog(step) {
  const id = slipShown.project.id;
  formOpenModal({ title: 'Übergabe', submitLabel: 'Als übergeben markieren', saves: false,
    body: `<label class="check radio-row full"><input type="radio" name="way" value="collected" checked> Abgeholt</label>
      <label class="check radio-row full"><input type="radio" name="way" value="shipped"> Verschickt</label>
      <p class="muted small">Das Projekt ist danach abgeschlossen (ein Druckwunsch dazu gilt als abgeholt).</p>`,
    /** Hand over, then note on the slip who did it. @param {Record<string, any>} d */
    async onSubmit(d) {
      if (await slipHandoverUnchanged()) {
        await api('PUT', `projects/${id}`, { stage: 'delivered', handover: d.way, closed: true });
        await slipMark(step.id, true);
        toast('Übergeben und abgeschlossen');
      }
      await slipReload();
    } });
}

/** Take the handover back: the project is finished and open again. @param {SlipStep} step @returns {Promise<void>} */
async function slipHandOverUndo(step) {
  if (!confirm(`Übergabe zurücknehmen? „${slipShown.project.name}“ steht dann wieder auf „Fertig“ und ist offen. Ein Druckwunsch dazu bleibt abgeholt.`)) return;
  if (!await slipHandoverUnchanged()) return;
  await api('PUT', `projects/${slipShown.project.id}`, { stage: 'finished', handover: null });
  await slipMark(step.id, false);
}

/** A box was ticked or unticked. @param {HTMLInputElement} box @returns {Promise<void>} */
async function slipToggle(box) {
  const step = slipShown.steps.find((s) => s.id === Number(box.dataset.slipstep)), done = box.checked;
  if (step.kind === 'handover' && done) { box.checked = false; slipHandOverDialog(step); return; }
  await withBusy(/** @type {any} */ (box), async () => {
    try {
      if (step.kind === 'handover') await slipHandOverUndo(step);
      else await slipMark(step.id, done);
    } finally { await slipReload(); } // also after an error: the box shows what the server holds
  }, null);
}

/** One more step for this order only. @returns {void} */
function slipAddDialog() {
  const id = slipShown.project.id;
  formOpenModal({ title: 'Schritt ergänzen', submitLabel: 'Ergänzen',
    body: '<label class="field"><span class="field-name">Name</span><input name="name" required maxlength="60" placeholder="z. B. Rechnung beilegen" '
      + `list="slip-suggest"></label>${slipSuggestHtml()}`,
    /** Store the step. @param {Record<string, any>} d */
    async onSubmit(d) {
      await api('POST', `slips/${id}/steps`, d);
      await slipReload();
    } });
}

/** Finishing work a workshop often has: offered while typing a step, anything else can be typed as before. */
const SLIP_SUGGESTIONS = ['Stützen entfernen', 'Schleifen', 'Grundieren', 'Lackieren', 'Magnete einsetzen', 'Gewindeeinsätze setzen', 'Kleben', 'Verpacken'];

/** The list the step fields point to. @returns {string} HTML */
const slipSuggestHtml = () => `<datalist id="slip-suggest">${SLIP_SUGGESTIONS.map((name) => `<option value="${esc(name)}"></option>`).join('')}</datalist>`;

/** Remove a step of this order. @param {number} stepId @returns {Promise<void>} */
async function slipDrop(stepId) {
  const step = slipShown.steps.find((s) => s.id === stepId);
  if (!confirm(`Schritt „${step.name}“ endgültig von diesem Zettel entfernen?`)) return;
  try { await api('DELETE', `slips/${slipShown.project.id}/steps/${stepId}`); } catch (e) { fail(e); }
  await slipReload();
}

/** Save the shipping details, only what was typed; asks if another device changed one of those fields. @param {Event} ev @returns {Promise<void>} */
async function slipShippingSave(ev) {
  ev.preventDefault();
  const form = /** @type {HTMLFormElement} */ (ev.target), id = slipShown.project.id;
  try {
    const edit = await formChangesCheck(form, { build: (d) => ({ carrier: d.carrier, tracking_no: d.tracking_no, shipped_on: d.shipped_on }),
      seen: slipShown.shipping, load: async () => (await api('GET', `slips/${id}`)).shipping });
    if (!edit) return;
    await api('PUT', `slips/${id}`, edit.body);
    toast('Versand gespeichert');
    await slipReload();
  } catch (e) { fail(e); }
}

/** Wire the page. @returns {void} */
function slipWire() {
  $$('[data-slipstep]', view).forEach((b) => b.addEventListener('change', () => slipToggle(/** @type {HTMLInputElement} */ (b))));
  $$('[data-slipdrop]', view).forEach((b) => b.addEventListener('click', lockedClick(() => slipDrop(Number(b.dataset.slipdrop)))));
  $('#slip-add')?.addEventListener('click', slipAddDialog);
  $('#slip-work')?.addEventListener('click', lockedClick(async () => {
    try { await api('POST', `slips/${slipShown.project.id}/steps`, { work: true }); } catch (e) { fail(e); }
    await slipReload();
  }));
  $('#slip-shipping')?.addEventListener('submit', lockedSubmit(slipShippingSave));
  $('#slip-print')?.addEventListener('click', () => window.open(slipPrintUrl([slipShown.project.id])));
  $('#slip-project')?.addEventListener('click', () => salesOpenProject(slipShown.project.id, slipReload));
}

/** Draw one slip. @param {number} id @returns {Promise<void>} */
async function slipDraw(id) {
  slipShown = await api('GET', `slips/${id}`);
  view.innerHTML = `<div class="slip-page">${slipHeadHtml(slipShown)}${slipPartsHtml(slipShown)}${slipStepsHtml(slipShown)}${slipShippingHtml(slipShown)}</div>`;
  slipWire();
}

/** The page #slip?id=…. @param {URLSearchParams|null} params @returns {Promise<void>} */
async function slipRender(params) {
  routerSetTitle('Auftragszettel');
  const id = Number(params?.get('id'));
  if (!id) { view.innerHTML = '<div class="empty">Öffne den Zettel im Projekt mit „Auftragszettel“.</div>'; return; }
  await slipDraw(id);
}

/** Choose several open projects and print their slips. @returns {Promise<void>} */
async function slipPrintDialog() {
  const open = (await api('GET', 'projectsummary')).filter((p) => !p.closed);
  if (!open.length) { toast('Kein offenes Projekt zum Drucken'); return; }
  const rows = projectPickSorted(open).map((p) => `<label class="check full"><input type="checkbox" data-slippick name="p${p.id}"
    value="${p.id}" checked> ${esc(p.name)}</label>`).join('');
  formOpenModal({ title: 'Auftragszettel drucken', submitLabel: 'Drucken', saves: false, body: rows,
    /** Open the print page; without a tick the window stays. @param {Record<string, any>} _d @param {HTMLFormElement} form */
    onSubmit(_d, form) {
      const ids = $$('input:checked', form).map((el) => Number(/** @type {HTMLInputElement} */ (el).value));
      if (!ids.length) { toast('Wähle mindestens ein Projekt'); return false; }
      window.open(slipPrintUrl(ids));
      return true;
    } });
  projectPickFilter($$('[data-slippick]', formModal)
    .map((tick) => /** @type {HTMLElement} */ (tick.closest('label'))));
  $('button[type="submit"]', formModal).id = 'slip-print-go'; // printing is reading: view-gate.js keeps it for "Nur ansehen"
}

document.addEventListener('click', (ev) => {
  const target = ev.target instanceof Element ? /** @type {HTMLElement|null} */ (ev.target.closest('[data-slipopen], [data-slipmany]')) : null;
  if (!target) return;
  if (target.matches('[data-slipmany]')) { slipPrintDialog().catch(fail); return; }
  formModal.close(); // then the page: closing steps back in the history, the new address must come after that
  setTimeout(() => { location.hash = `#slip?id=${target.dataset.slipopen}`; });
});

ROUTES.slip = slipRender;
