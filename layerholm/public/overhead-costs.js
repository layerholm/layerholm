'use strict';
/* Layerholm – overhead contribution (feature "expense_share", table overhead_contributions via the generic CRUD /api/overhead_contributions, admin only).
   A note "overhead contribution received" – on a project or free-standing – with a yearly total for you alone. No receipts, no
   numbers, no taxes. Plus a calm hint (can be turned off) on when it already counts towards VAT. */
// Prefix: overhead – global names in this file start with overhead… or OVERHEAD_… (tools/global-names.mjs checks this)

/**
 * One overhead contribution (server: TABLES.overhead_contributions in lib/db/tables.js).
 * @typedef {{ id: number, date: string, amount: number, person?: string|null, project_id?: number|null, note?: string|null }} OverheadEntry
 */
const OVERHEAD_HINT_KEY = 'overheadHintGone';

/** May the user see overhead contributions (feature on, admin)? @returns {boolean} */
const overheadAllowed = () => feat('expense_share') && isAdmin();
/**
 * One-time quiet notice (until „Nicht mehr zeigen“).
 * @returns {string} HTML (empty if dismissed)
 */
function overheadHintHtml() {
  if (store.get(OVERHEAD_HINT_KEY, false)) return '';
  return `<div class="notice" id="overhead-hint"><b>${esc(USAGE_OVERHEAD_LEAD)}</b> <span>${esc(USAGE_OVERHEAD_HINT)}</span>
    <div data-css="margin-top:8px"><button type="button" class="btn sm" id="overhead-hint-remove">Nicht mehr zeigen</button></div></div>`;
}
/** Wire up „Nicht mehr zeigen“. @param {HTMLElement|Document} root @returns {void} */
function overheadWireHint(root) {
  $('#overhead-hint-remove', root)?.addEventListener('click', () => { store.set(OVERHEAD_HINT_KEY, true); $('#overhead-hint')?.remove(); });
}
/**
 * Dialog „Unkostenbeitrag erhalten“.
 * @param {{ project_id?: number|null, person?: string|null, name?: string }} [preset]
 * @param {() => void} [after] redraw afterwards
 * @returns {void}
 */
function overheadDialog(preset = {}, after = () => {}) {
  formOpenModal({
    title: 'Unkostenbeitrag erhalten',
    body: `${overheadHintHtml()}<div class="form-grid">
      <label class="field">Betrag (€)<input type="text" inputmode="decimal" name="amount" required></label>
      <label class="field">Datum<input type="date" name="date" value="${today()}"${dateAttrs()} required></label>
      <label class="field">Von wem?<input type="text" name="person" value="${esc(preset.person || '')}"></label>
      <label class="field full">Notiz<input type="text" name="note" value="${esc(preset.name || '')}" placeholder="z. B. Halter fürs Fahrrad"></label></div>
      <p class="muted small">Nur eine Notiz für dich: kein Beleg, keine Nummer, keine Steuer.</p>`,
    /**
     * Record overhead as a note.
     * @param {Object<string, any>} f Formularwerte (amount, date, person, note)
     * @returns {Promise<void>}
     */
    async onSubmit(f) {
      await api('POST', 'overhead_contributions', { amount: f.amount, date: f.date, person: f.person, note: f.note, project_id: preset.project_id || null });
      toast('Notiert');
      after();
    },
  });
  overheadWireHint(document);
}
/**
 * Yearly total of the contributions.
 * @param {OverheadEntry[]} list
 * @param {string} year JJJJ
 * @returns {number}
 */
const overheadSum = (list, year) => list.filter((e) => String(e.date).startsWith(year)).reduce((s, e) => s + (Number(e.amount) || 0), 0);
/**
 * Row of one contribution.
 * @param {OverheadEntry} e
 * @returns {string} HTML
 */
const overheadRowHtml = (e) => `<div class="item"><span class="grow"><b>${fmtEur(e.amount)}</b> · ${fmtDate(e.date)}${e.person ? ` · ${esc(e.person)}` : ''}
  <div class="line2">${esc(e.note || '')}${e.project_id && !routeOff('projects') ? ` · <a href="#projects?id=${e.project_id}">Projekt</a>` : ''}</div></span>
  <button type="button" class="btn sm" data-overhead-remove="${e.id}" aria-label="Löschen">${iconHtml('trash')}</button></div>`;
/** Overhead contributions page: yearly total, list, new entry. @returns {Promise<void>} */
async function renderOverhead() {
  routerSetTitle('Unkostenbeiträge'); routerSetTopinfo('');
  if (!overheadAllowed()) { view.innerHTML = '<div class="empty">Nur für Admins und mit der Funktion „Unkostenbeitrag“.</div>'; return; }
  /** @type {OverheadEntry[]} */
  const list = await api('GET', 'overhead_contributions');
  const year = String(new Date().getFullYear());
  view.innerHTML = `${overheadHintHtml()}<div class="card card-pad"><b>${year}: ${fmtEur(overheadSum(list, year))}</b>
      <span class="muted small"> erhalten, nur für dich</span>
      <button type="button" class="btn primary block" id="overhead-new" data-css="margin-top:8px">${iconHtml('contribution')} Unkostenbeitrag erhalten</button></div>
    <div class="card" data-css="margin-top:10px">${list.map(overheadRowHtml).join('') || '<div class="empty small">Noch nichts notiert.</div>'}</div>`;
  overheadWireHint(view);
  $('#overhead-new').addEventListener('click', () => overheadDialog({}, renderOverhead));
  $$('[data-overhead-remove]', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm('Notiz löschen? Sie landet 30 Tage im Papierkorb.')) return;
    try { await api('DELETE', `overhead_contributions/${b.dataset.overheadRemove}`); renderOverhead(); } catch (e) { fail(e); }
  })));
}
ROUTES['overhead'] = renderOverhead;
