'use strict';
/* Layerholm – hints during a print (function print_hints, server: lib/printing/print-hints.js): for each queue entry you set
   at which percent the app reminds you, for example "at 40 %: insert magnets". The message goes out by Telegram, ntfy or push,
   like the other print messages. The app does not control the printer. */
// Prefix: phint (print hints) – global names of this file start with phint… or PHINT_… (tools/global-names.mjs checks that)

const PHINT_ROWS = 5;
/** May the user change hints? Function on and not the view-only role. @returns {boolean} */
const phintMayEdit = () => feat('print_hints') && !viewerOnly();
/**
 * Line with the hints below the name of an entry.
 * @param {{hints?: Array<{pct: number, text: string}>}} it entry of the queue
 * @returns {string} HTML (empty without the function or without hints)
 */
function phintLineHtml(it) {
  if (!feat('print_hints') || !it.hints || !it.hints.length) return '';
  return `<div class="small muted" data-css="margin:2px 0">${iconHtml('bell')} ${it.hints.map((h) => `bei ${h.pct} %: ${esc(h.text)}`).join(' · ')}</div>`;
}
/**
 * Button „Hinweise“ on an entry.
 * @param {{id: number}} it entry of the queue
 * @returns {string} HTML (empty without the function or without write permission)
 */
function phintButtonHtml(it) {
  if (!phintMayEdit()) return '';
  return `<button type="button" class="btn sm" data-qhints="${it.id}" title="Erinnerung bei einem Fortschritt, zum Beispiel Magnete einlegen">${
    iconHtml('bell')} Hinweise</button>`;
}
/**
 * Wire the hint buttons.
 * @param {Array<{id: number, name: string, hints?: Array<{pct: number, text: string}>}>} queue entries
 * @param {function(): any} after redraw afterwards
 * @returns {void}
 */
function phintWire(queue, after) {
  $$('[data-qhints]').forEach((b) => b.addEventListener('click', () => {
    const it = queue.find((x) => x.id === Number(b.dataset.qhints));
    if (it) phintDialog(it, after);
  }));
}
/**
 * Input rows: progress and text, existing ones first.
 * @param {Array<{pct: number, text: string}>} hints
 * @returns {string} HTML
 */
function phintRowsHtml(hints) {
  return Array.from({ length: PHINT_ROWS }, (_, i) => {
    const h = hints[i];
    return `<div class="form-grid" data-css="grid-template-columns:90px 1fr;gap:8px;margin-bottom:6px">
      <label class="field">Bei %<input type="number" name="pct${i}" min="1" max="99" step="1" inputmode="numeric" value="${h ? h.pct : ''}"></label>
      <label class="field">Hinweis<input type="text" name="text${i}" maxlength="80" value="${h ? esc(h.text) : ''}" placeholder="z. B. Magnete einlegen"></label></div>`;
  }).join('');
}
/** Only what the window edits. @param {Array<{pct: number, text: string}>} [list] @returns {Array<{pct: number, text: string}>} */
const phintPlain = (list) => (list || []).map((h) => ({ pct: h.pct, text: h.text }));
/** Store changed hints; asks if they were changed elsewhere. @returns {Promise<boolean>} false = stay in the window */
async function phintSave(it, hints) {
  const drawn = phintPlain(it.hints);
  if (JSON.stringify(hints) === JSON.stringify(drawn)) return true;
  /** The hints the server holds now. */
  const load = async () => {
    const answer = await api('GET', 'planned');
    return phintPlain((answer.items || answer).find((x) => x.id === it.id)?.hints);
  };
  if (!await formChangesList(hints, { page: drawn, stored: drawn }, load, 'Die Hinweise')) return false;
  await api('PUT', `planned/${it.id}`, { hints });
  return true;
}
/**
 * Dialog: edit the hints of an entry. Empty rows do not count; if all are empty, the entry has no hints any more.
 * @param {{id: number, name: string, hints?: Array<{pct: number, text: string}>}} it
 * @param {function(): any} after
 * @returns {void}
 */
function phintDialog(it, after) {
  formOpenModal({
    title: `Hinweise: ${it.name}`, submitLabel: 'Speichern',
    body: `${phintRowsHtml(it.hints || [])}<p class="small muted">Die App meldet jeden Hinweis einmal, sobald der Druck so weit ist. ` +
      `Sie nutzt die Kanäle, die ${byRole('du', 'ein Admin')} unter Einstellungen › Benachrichtigungen &amp; E-Mail eingerichtet ${byRole('hast', 'hat')}. ` +
      'Den Drucker steuert sie nicht. ' +
      'Meldet sie sich erst spät, etwa weil die App aus war, lässt sie einen weit zurückliegenden Hinweis weg.</p>',
    /**
     * Save hints.
     * @param {Object<string, any>} f Formularwerte
     * @returns {Promise<boolean|void>}
     */
    async onSubmit(f) {
      const hints = [];
      for (let i = 0; i < PHINT_ROWS; i++) {
        if (String(f[`pct${i}`] || '').trim() || String(f[`text${i}`] || '').trim()) hints.push({ pct: Number(f[`pct${i}`]), text: f[`text${i}`] });
      }
      if (!await phintSave(it, hints)) return false;
      toast(hints.length ? 'Hinweise gespeichert' : 'Hinweise gelöscht'); after();
    },
  });
}
