'use strict';
/* Layerholm – own kinds under „Nur für“ (table own_kinds): the ticks and „+ Eigene Art …“ in the storage location window, and the choice of a
   kind for spools (spool window, list filter, bulk change). Rules of the suggestion: locations.js.
   Depends on: basics.js (api, esc, feat, fail, toast, state, $, $$, lockedClick), stock.js (at runtime, stockBulkUpdate). */
// Prefix: ownKinds

/** Are there own kinds to choose from? @returns {boolean} */
const ownKindsOn = () => feat('storage_rules') && state.ownKinds.length > 0;
/** The kinds as options of a selection, `none` first. @param {unknown} value chosen id @param {string} none @returns {string} HTML */
const ownKindsOptionsHtml = (value, none) => `<option value="">${none}</option>${state.ownKinds.map((k) => `<option value="${k.id}"${
  k.id === Number(value) ? ' selected' : ''}>${esc(k.name)}</option>`).join('')}`;
/** The field of the spool window, only while there is a kind. @param {AppField} f @param {Object<string, any>} rec @returns {string} HTML */
const ownKindsFieldHtml = (f, rec) => (ownKindsOn() ? `<label class="field">${f.l}<select name="${f.k}">${ownKindsOptionsHtml(rec[f.k], 'keine Art')}</select></label>` : '');

/**
 * One tick per kind with its pencil. The attribute `checked` says what is stored (the window compares against it), the property what is ticked now.
 * @param {unknown} stored comma list of ids
 * @returns {string} HTML
 */
function ownKindsChecksHtml(stored) {
  const given = String(stored || '').split(',').map(Number);
  return (state.ownKinds || []).map((k) => `<span class="own-kind"><label class="check small"><input type="checkbox" name="ownkind_${k.id}" value="${k.id}"${
    given.includes(k.id) ? ' checked' : ''}> ${esc(k.name)}</label><button type="button" class="icon-btn" data-kind-edit="${k.id}" title="Umbenennen oder löschen"
    aria-label="Art ${esc(k.name)} umbenennen oder löschen">✎</button></span>`).join('');
}
/** „+ Eigene Art …“ and the row that creates, renames and deletes. @returns {string} HTML */
const ownKindsEditorHtml = () => `<div class="full" id="own-kind-box"><button type="button" class="linkbtn" data-kind-edit="0">+ Eigene Art …</button>
  <div id="own-kind-row" hidden><label class="field">Name der Art<input type="text" id="own-kind-name" maxlength="30" placeholder="z. B. Reste, Reserve, Für Kunden"
    autocomplete="off"></label><p class="muted small" id="own-kind-count"></p>
  <div class="btn-row"><button type="button" class="btn sm primary" id="own-kind-save"></button><button type="button" class="btn sm danger" id="own-kind-delete">Löschen
    </button><button type="button" class="btn sm" id="own-kind-cancel">Abbrechen</button></div><p class="small bad-txt" id="own-kind-error" role="alert"></p></div></div>`;

/** Where a kind is in use, for the row and the question before deleting. @param {number} id @param {Spool[]} spools @returns {string} */
function ownKindsUseText(id, spools) {
  const places = state.locations.filter((l) => String(l.custom_kinds || '').split(',').includes(String(id))).length;
  const rolls = spools.filter((s) => s.custom_kind === id && s.status !== 'empty').length;
  return `Angehakt bei ${places} ${places === 1 ? 'Lagerort' : 'Lagerorten'}, gewählt bei ${rolls} ${rolls === 1 ? 'Rolle' : 'Rollen'}.`;
}
/** Draw the ticks anew; what was ticked stays, `tick` comes on top. @param {number} [tick] @returns {void} */
function ownKindsRedraw(tick) {
  const chips = $('#own-kind-box').previousElementSibling.querySelector('.chips');
  const ticked = new Set($$('[name^="ownkind_"]:checked', chips).map((el) => Number(/** @type {HTMLInputElement} */ (el).value)));
  const stored = $$('[name^="ownkind_"]', chips).filter((el) => /** @type {HTMLInputElement} */ (el).defaultChecked).map((el) => /** @type {HTMLInputElement} */ (el).value);
  $$('.own-kind', chips).forEach((el) => el.remove());
  chips.insertAdjacentHTML('beforeend', ownKindsChecksHtml(stored.join(',')));
  for (const el of /** @type {HTMLInputElement[]} */ ($$('[name^="ownkind_"]', chips))) el.checked = ticked.has(Number(el.value)) || Number(el.value) === tick;
}
/** Open the row for a new kind (id 0) or an existing one. @param {number} id @returns {Promise<void>} */
async function ownKindsOpen(id) {
  const kind = state.ownKinds.find((k) => k.id === id), row = $('#own-kind-row'), input = inputEl('#own-kind-name');
  row.dataset.kind = String(kind ? id : 0);
  row.hidden = false;
  input.value = kind ? kind.name : '';
  $('#own-kind-save').textContent = kind ? 'Umbenennen' : 'Anlegen';
  $('#own-kind-delete').hidden = !kind;
  $('#own-kind-error').textContent = '';
  $('#own-kind-count').textContent = '';
  input.focus();
  if (!kind) return;
  const text = ownKindsUseText(id, await api('GET', 'spools'));
  const count = $('#own-kind-count'); if (count) count.textContent = text; // the window may be closed by now
}
/** After a change on the server: list, ticks and row. @param {number} [tick] @returns {Promise<void>} */
async function ownKindsReload(tick) {
  state.ownKinds = await api('GET', 'own_kinds');
  if (!$('#own-kind-box')) return; // the window was closed meanwhile
  ownKindsRedraw(tick);
  $('#own-kind-row').hidden = true;
}
/** „Anlegen“ or „Umbenennen“; a new kind is ticked for this place. @returns {Promise<void>} */
async function ownKindsSave() {
  const id = Number($('#own-kind-row').dataset.kind), name = inputEl('#own-kind-name').value.trim();
  try {
    const saved = id ? await api('PUT', `own_kinds/${id}`, { name }) : await api('POST', 'own_kinds', { name });
    await ownKindsReload(id ? 0 : saved.id);
    toast(id ? 'Umbenannt' : `Art „${saved.name}“ angelegt. Speichere den Lagerort, damit der Haken bleibt`);
  } catch (e) {
    const out = $('#own-kind-error');
    if (out) out.textContent = /** @type {Error} */ (e).message; else fail(e);
  }
}
/** Delete after asking, with the places and spools it is on. @returns {Promise<void>} */
async function ownKindsDelete() {
  const id = Number($('#own-kind-row').dataset.kind), kind = state.ownKinds.find((k) => k.id === id);
  if (!kind) return;
  try {
    const use = ownKindsUseText(id, await api('GET', 'spools'));
    if (!confirm(`Art „${kind.name}“ löschen?\n\n${use}\nEin Ort ohne Haken passt danach für alle Rollen. Du findest die Art im Papierkorb.`)) return;
    await api('DELETE', `own_kinds/${id}`);
    await ownKindsReload();
    await loadSuggest(); // the places lost the kind
    toast('Gelöscht');
  } catch (e) { fail(e); }
}
/** Wire the storage location window (without the rules feature it has no such part). @returns {void} */
function ownKindsWire() {
  const box = $('#own-kind-box');
  if (!box) return;
  box.parentElement.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('[data-kind-edit]');
    if (b) ownKindsOpen(Number(b.getAttribute('data-kind-edit'))).catch(fail);
  });
  $('#own-kind-save').addEventListener('click', lockedClick(ownKindsSave));
  $('#own-kind-delete').addEventListener('click', lockedClick(ownKindsDelete));
  $('#own-kind-cancel').addEventListener('click', () => { $('#own-kind-row').hidden = true; });
  // Enter in the name field creates the kind, it does not save the whole window
  inputEl('#own-kind-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('#own-kind-save').click(); }
  });
}
/** Bulk change: one kind (or none) for the selected spools. @param {Spool[]} chosen @returns {void} */
function ownKindsBulk(chosen) {
  formOpenModal({
    title: `${chosen.length} ${chosen.length === 1 ? 'Rolle' : 'Rollen'}: Eigene Art`,
    body: `<label class="field full">Eigene Art<select name="kind">${ownKindsOptionsHtml('', 'keine Art')}</select></label>`,
    submitLabel: 'Übernehmen',
    onSubmit: (d) => stockBulkUpdate(chosen, { custom_kind: d.kind ? Number(d.kind) : null }, `${chosen.length} geändert`),
  });
}
