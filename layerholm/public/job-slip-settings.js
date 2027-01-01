'use strict';
/* Layerholm – the default steps of the job slips (feature “job_slip”): rename, add, sort, leave out. Opened from the settings and from a slip.
   Open orders keep their own copy, so a change here only counts for slips opened from now on.
   Depends on: basics.js (api, esc, toast, $, $$), forms.js (formOpenModal, formModal), settings-groups.js (grpOpen, grpClose). */
// Prefix: slipdef – global names of this file are called slipdef… or SLIPDEF_… (checked by tools/global-names.mjs)

/** Steps the app ticks or links itself: what they do, and the name they get when added again. */
const SLIPDEF_SPECIAL = Object.freeze({
  printed: ['Gedruckt', 'hakt sich selbst ab'],
  packed: ['Verpackt', 'zählt für den Filter „Noch zu verpacken“'],
  handover: ['Versendet oder abgeholt', 'schließt das Projekt ab'],
});

/** One row of the list. @param {{ kind: string, name: string }} step @returns {string} */
function slipdefRowHtml(step) {
  const hint = SLIPDEF_SPECIAL[step.kind]?.[1];
  return `<li class="slipdef-row" data-kind="${esc(step.kind)}"><input aria-label="Name des Schritts" maxlength="60" required list="slip-suggest" value="${esc(step.name)}">
    <button type="button" class="btn sm" data-slipup aria-label="Nach oben">↑</button><button type="button" class="btn sm" data-slipdown aria-label="Nach unten">↓</button>
    <button type="button" class="btn sm" data-slipout aria-label="Weglassen">✕</button>${hint ? `<span class="muted small slipdef-hint">${hint}</span>` : ''}</li>`;
}

/** Buttons to add a step, also the special ones that are left out. @param {Element} list @returns {string} */
function slipdefAddHtml(list) {
  const missing = Object.entries(SLIPDEF_SPECIAL).filter(([kind]) => !list.querySelector(`[data-kind="${kind}"]`));
  return `<button type="button" class="btn sm" data-slipnew="own">＋ Schritt</button>${missing
    .map(([kind, [name]]) => `<button type="button" class="btn sm" data-slipnew="${kind}">＋ ${name}</button>`).join('')}`;
}

/** Move, remove or add a row. @param {HTMLElement} button @param {HTMLFormElement} form @returns {void} */
function slipdefEdit(button, form) {
  const list = $('#slipdef-list', form), row = button.closest('li');
  if (button.matches('[data-slipup]')) row.previousElementSibling?.before(row);
  else if (button.matches('[data-slipdown]')) row.nextElementSibling?.after(row);
  else if (button.matches('[data-slipout]')) row.remove();
  else {
    const kind = button.dataset.slipnew;
    list.insertAdjacentHTML('beforeend', slipdefRowHtml({ kind, name: SLIPDEF_SPECIAL[kind]?.[0] || '' }));
    $('li:last-child input', list).focus();
  }
  $('#slipdef-add', form).innerHTML = slipdefAddHtml(list);
  form.dataset.dirty ||= 'field'; // moving or removing types nothing, the window still holds input
}

/** The default list as the server holds it, in the shape that is sent back. @returns {Promise<{ kind: string, name: string }[]>} */
const slipdefLoad = async () => (await api('GET', 'slips/defaults')).steps.map((s) => ({ kind: s.kind, name: s.name }));

/** The dialog with the default list. @returns {Promise<void>} */
async function slipdefDialog() {
  const steps = await slipdefLoad();
  formOpenModal({ title: 'Schritte für neue Zettel', submitLabel: 'Speichern',
    body: `<p class="muted small">Zettel, die schon geöffnet waren, behalten ihre Schritte.</p><ol id="slipdef-list" class="slip-list">${steps.map(slipdefRowHtml).join('')}</ol>
      <div id="slipdef-add" class="btn-row"></div>${slipSuggestHtml()}`,
    /** Store the list in the order shown. */
    async onSubmit() {
      const rows = $$('#slipdef-list li', formModal);
      const list = rows.map((li) => ({ kind: li.dataset.kind, name: /** @type {HTMLInputElement} */ ($('input', li)).value }));
      if (!await formChangesList(list, { page: steps, stored: steps }, slipdefLoad)) return false; // asks if another device changed the list
      await api('PUT', 'slips/defaults', { steps: list });
      toast('Vorgabe gespeichert');
      return true;
    } });
  const form = /** @type {HTMLFormElement} */ ($('form', formModal));
  $('#slipdef-add', form).innerHTML = slipdefAddHtml($('#slipdef-list', form));
  form.addEventListener('click', (ev) => {
    const button = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-slipup], [data-slipdown], [data-slipout], [data-slipnew]'));
    if (button) slipdefEdit(button, form);
  });
}

/** The group on the settings page. @returns {string} */
const slipdefGroupHtml = () => `${grpOpen('slips', 'clipboard', 'Auftragszettel', 'Die Schritte, die auf jedem neuen Zettel stehen', 'job_slip')}
  <button type="button" class="btn" data-slipdefaults>Liste bearbeiten</button>${grpClose}`;

document.addEventListener('click', (ev) => {
  if (ev.target instanceof Element && ev.target.closest('[data-slipdefaults]')) slipdefDialog().catch(fail);
});
