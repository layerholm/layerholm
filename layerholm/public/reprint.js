'use strict';
/* Layerholm – missing parts after a failed or partly good print (feature "reprint_missing", server: lib/printing/reprint.js):
   the question after rating, the open questions above the queue and the note on the entry. Nothing is ever started here.
   Depends on: basics.js (api, esc, toast, fail, lockedClick, $, $$, plural), forms.js (formOpenModal, formModal), feature-switches.js (feat).
   Classic script: all top-level names are global – do not rename. */
// Prefix: reprint – global names in this file are called reprint… (tools/global-names.mjs checks this)

/** @typedef {{ print_id: number, name: string, date: string, missing: number|null, total: number|null }} ReprintQuestion */

/** May this account decide? @returns {boolean} */
const reprintOn = () => feat('reprint_missing') && !viewerOnly();

/** „3 von 10 Teilen“ @param {{ missing: number, total: number }} q @returns {string} */
const reprintCount = (q) => `${q.missing} von ${q.total} ${plural(q.total, 'Teil', 'Teilen')}`;

/** „3 von 10 Teilen fehlen“ @param {{ missing: number, total: number }} q @returns {string} */
const reprintLacking = (q) => (q.missing === 1 ? `${reprintCount(q)} fehlt` : `${reprintCount(q)} fehlen`);
/** „fehlen 3 von 10 Teilen“ @param {{ missing: number, total: number }} q @returns {string} */
const reprintLacks = (q) => (q.missing === 1 ? `fehlt ${reprintCount(q)}` : `fehlen ${reprintCount(q)}`);

/** Body of the question. @param {ReprintQuestion} q @returns {string} HTML */
function reprintBodyHtml(q) {
  const what = q.total ? `Von <b>${esc(q.name)}</b> ${reprintLacks(q)}.` : `<b>${esc(q.name)}</b> ist misslungen.`;
  const plate = q.total && q.missing < q.total ? 'Die App kann eine geslicte Datei nicht zerlegen. '
    + 'Sie legt die ganze Platte in die Warteschlange und zeigt am Eintrag, wie viele Teile fehlen.'
    : 'Die App legt die ganze Platte zurück in die Warteschlange.';
  return `<p>${what}</p><p class="small muted">${plate} Die App startet nichts.</p>
    <button type="button" class="linkbtn" data-reprint-no>Nicht nachdrucken</button>`;
}

/** Send the answer and say what happened. @param {number} printId @param {boolean} again @returns {Promise<void>} */
async function reprintSend(printId, again) {
  const r = await api('POST', `reprints/${printId}`, { again });
  if (!again) toast('Gemerkt: kein Nachdruck.');
  else toast(r.file_missing ? 'Liegt in der Warteschlange. Die Druckdatei gibt es nicht mehr, lade sie neu hoch.' : 'Liegt in der Warteschlange.');
}

/**
 * The question for one print.
 * @param {ReprintQuestion} q
 * @param {() => any} [done] redraw after an answer
 * @returns {void}
 */
function reprintDialog(q, done) {
  formOpenModal({
    title: 'Fehlende Teile nachdrucken?', body: reprintBodyHtml(q), submitLabel: 'In die Warteschlange', cancelLabel: 'Später entscheiden',
    /** Yes: into the queue. */
    onSubmit: async () => { await reprintSend(q.print_id, true); await done?.(); },
  });
  $('[data-reprint-no]', formModal).addEventListener('click', lockedClick(async () => {
    try { await reprintSend(q.print_id, false); formModal.close(); await done?.(); } catch (e) { fail(e); }
  }));
}

/** After a print was saved in the app: ask if it lost parts. @param {number} printId @returns {Promise<void>} */
async function reprintAsk(printId) {
  if (!reprintOn() || !printId) return;
  let found;
  try { found = (await api('GET', 'reprints')).questions.find((q) => q.print_id === printId); } catch { return; /* asked again above the queue */ }
  if (found) formNext(() => reprintDialog(found, () => (location.hash.includes('t=queue') ? queueRerender(location.hash) : null)));
}

/** Card with the open questions, '' without any. @param {ReprintQuestion[]} questions @returns {string} HTML */
function reprintCardHtml(questions) {
  if (!questions.length) return '';
  const rows = questions.map((q) => `<div class="item"><span class="grow">${esc(q.name)}<div class="line2">${q.total ? reprintLacking(q) : 'ging ganz schief'}
    · ${fmtDate(q.date)}</div></span><button type="button" class="btn sm" data-reprint="${q.print_id}">Entscheiden</button></div>`).join('');
  return `<div class="card card-pad" data-css="margin-bottom:10px"><div class="section-title" data-css="margin-top:0"><span>↻ Fehlende Teile</span></div>${rows}</div>`;
}

/** Note on a queue entry. @param {{ missing: number|null, total: number|null }} n @returns {string} HTML */
const reprintNoteHtml = (n) => `<div class="small warn-txt">↻ Nachdruck: ${n.total ? `${reprintLacking(n)}. Die Datei druckt die ganze Platte.`
  : 'Der letzte Versuch ist misslungen.'}</div>`;

/** Open the question the address names (from „Wartet auf dich“). @param {ReprintQuestion[]} questions @param {() => any} again */
function reprintFromHash(questions, again) {
  const wanted = Number(new URLSearchParams((location.hash.split('?')[1]) || '').get('reprint'));
  if (!wanted) return;
  history.replaceState(null, '', location.hash.replace(/[?&]reprint=\d+/, ''));
  const q = questions.find((x) => x.print_id === wanted);
  if (q) reprintDialog(q, again);
}

/**
 * Questions above the queue and notes on its entries.
 * @param {HTMLElement} target page or box of the queue
 * @param {() => any} again redraw of the queue
 * @returns {Promise<void>}
 */
async function reprintMount(target, again) {
  const box = $('[data-reprint-box]', target);
  if (!box || !reprintOn()) return;
  let d;
  try { d = await api('GET', 'reprints'); } catch { return; /* offline: the queue stays usable */ }
  box.innerHTML = reprintCardHtml(d.questions);
  $$('[data-reprint]', box).forEach((b) => b.addEventListener('click', () => reprintDialog(d.questions.find((q) => q.print_id === Number(b.dataset.reprint)), again)));
  Object.entries(d.notes).forEach(([id, n]) => { const spot = $(`[data-reprint-note="${id}"]`, target); if (spot) spot.innerHTML = reprintNoteHtml(n); });
  reprintFromHash(d.questions, again);
}
