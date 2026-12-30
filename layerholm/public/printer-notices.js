'use strict';
/* Layerholm – notices of one printer on its tile, on the printer page and in the send dialog: the note slip
   (server: lib/printers/printer-memo.js) and due maintenance (lib/printers/printer-hints.js).
   Provides: pnoteOverdueHtml, pnoteOverdueText, pnoteMemoText, pnoteMemoHtml, pnoteTileHtml, pnoteWire.
   Depends on: basics.js (esc, api, $$, fail, toast, fmtDateTime, lockedClick), feature-switches.js (feat, viewerOnly), forms.js (formOpenModal). */
// Prefix: pnote (printer notices) – global names of this file start with pnote… (tools/global-names.mjs checks that)

/**
 * @typedef {{ text: string, at: string, by: string }} PnoteMemo
 */
/** The slips as last drawn, by printer: ticking off sends what the person saw. @type {Map<number, string>} */
const pnoteSeen = new Map();
/** May this account write and tick off slips? @returns {boolean} */
const pnoteMayEdit = () => feat('printer_memo') && !viewerOnly();
/** Titles of the due tasks in one line. @param {string[]|undefined} titles @returns {string} text without HTML (empty without tasks) */
const pnoteOverdueText = (titles) => (titles?.length ? `Wartung fällig: ${titles.join(', ')}` : '');
/** The slip in one line. @param {PnoteMemo|null|undefined} memo @returns {string} text without HTML (empty without a slip) */
const pnoteMemoText = (memo) => (memo ? memo.text : '');
/**
 * The hint for due maintenance.
 * @param {string[]|undefined} titles
 * @param {string} [extra] sentence after the list
 * @returns {string} HTML (empty without tasks)
 */
function pnoteOverdueHtml(titles, extra = '') {
  if (!titles?.length) return '';
  return `<div class="notice warn pnote-due" data-css="margin:8px 0;cursor:default;display:block">${iconHtml('maintenance')} ${esc(pnoteOverdueText(titles))}${
    extra ? `<div class="small">${esc(extra)}</div>` : ''}<div class="small"><a href="#maintenance">Zur Wartung</a></div></div>`;
}
/**
 * The slip with its buttons.
 * @param {number} printerId
 * @param {PnoteMemo|null|undefined} memo
 * @param {{ edit?: boolean }} [opt] edit: offer changing and writing (not inside another dialog)
 * @returns {string} HTML (empty without a slip and without the offer to write one)
 */
function pnoteMemoHtml(printerId, memo, opt = {}) {
  const may = pnoteMayEdit();
  if (!memo) {
    return may && opt.edit ? `<div class="btn-row" data-css="margin:8px 0"><button type="button" class="btn sm" data-pnote-edit="${
      printerId}" data-jump="printer-note">${iconHtml('pencil')} Zettel schreiben</button></div>` : '';
  }
  pnoteSeen.set(printerId, memo.text);
  const stamp = [memo.at ? fmtDateTime(memo.at) : '', memo.by].filter(Boolean).join(' · ');
  const buttons = may ? `<div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm" data-pnote-done="${printerId}">✓ Erledigt</button>${
    opt.edit ? `<button type="button" class="btn sm" data-pnote-edit="${printerId}" data-jump="printer-note">${iconHtml('pencil')} Ändern</button>` : ''}</div>` : '';
  return `<div class="notice pnote-memo" data-css="margin:8px 0;cursor:default;display:block">
    <div data-css="white-space:pre-wrap;overflow-wrap:anywhere">${iconHtml('pencil')} ${esc(memo.text)}</div>${
    stamp ? `<div class="small muted">${esc(stamp)}</div>` : ''}${buttons}</div>`;
}
/**
 * Notice about a new or found address (server: lib/printers/printer-relocate.js). Buttons for admins.
 * @param {number} printerId
 * @param {{ found?: string, why?: string, ip?: string, before?: string }|null|undefined} moved
 * @returns {string} HTML (empty without news)
 */
function pnoteMovedHtml(printerId, moved) {
  if (!moved) return '';
  /** Button that answers the notice. @param {string} action @param {string} label @returns {string} HTML (admins only) */
  const button = (action, label) => (isAdmin()
    ? `<button type="button" class="btn sm" data-pnote-moved="${printerId}" data-action="${action}">${label}</button>` : '');
  let text, buttons;
  if (!moved.found) {
    text = `Neue Adresse: ${moved.ip} (vorher ${moved.before}). Das Zertifikat passt.`;
    buttons = button('seen', 'OK');
  } else if (moved.why === 'cert') {
    text = `Unter ${moved.found} antwortet ein Gerät mit dieser Seriennummer, aber anderem Zertifikat. Nichts umgestellt, kein Zugangscode gesendet.`;
    buttons = button('ignore', 'Ausblenden');
  } else {
    text = `Drucker unter ${moved.found} gefunden, übernehmen? Die App kann nicht nachweisen, dass es deiner ist.`;
    buttons = button('adopt', 'Übernehmen') + button('ignore', 'Nein');
  }
  return `<div class="notice warn pnote-moved" data-css="margin:8px 0;cursor:default;display:block">${iconHtml('radar')} ${
    esc(text)}<div class="btn-row" data-css="margin-top:6px">${
    buttons}</div></div>`;
}
/**
 * Notices below the printer card and on the tablet tile.
 * @param {{ id: number, overdue?: string[], memo?: PnoteMemo|null, moved?: Parameters<typeof pnoteMovedHtml>[1] }|undefined} printer from printer/list
 * @param {boolean} [edit] false = without the buttons that change or write a slip
 * @returns {string} HTML
 */
const pnoteTileHtml = (printer, edit = true) => (printer
  ? pnoteMovedHtml(printer.id, printer.moved) + pnoteMemoHtml(printer.id, printer.memo, { edit }) + pnoteOverdueHtml(printer.overdue) : '');
/**
 * Wire "done" and "change" in an area.
 * @param {ParentNode} root
 * @param {function(): any} after redraw afterwards
 * @returns {void}
 */
function pnoteWire(root, after) {
  $$('[data-pnote-done]', root).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const id = Number(b.dataset.pnoteDone);
    try { await api('POST', 'printer/note', { id, done: true, seen: pnoteSeen.get(id) }); toast('Zettel abgehakt'); after(); } catch (e) { fail(e); }
  })));
  $$('[data-pnote-edit]', root).forEach((b) => b.addEventListener('click', () => pnoteDialog(Number(b.dataset.pnoteEdit), after)));
  $$('[data-pnote-moved]', root).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { await api('POST', 'printer/moved', { id: Number(b.dataset.pnoteMoved), action: b.dataset.action }); after(); } catch (e) { fail(e); }
  })));
}
/**
 * Dialog to write or change the slip.
 * @param {number} printerId
 * @param {function(): any} after
 * @returns {void}
 */
function pnoteDialog(printerId, after) {
  const old = $(`[data-pnote-done="${printerId}"]`) ? pnoteSeen.get(printerId) || '' : '';
  formOpenModal({
    title: 'Notizzettel', submitLabel: 'Speichern',
    body: `<div class="form-grid"><label class="field full">Was ist zu tun?<textarea name="text" rows="4" maxlength="500" required
      placeholder="z. B. Linke Düse tauschen">${esc(old)}</textarea></label>
      <p class="small muted full">Der Zettel steht mit Datum und deinem Namen beim Drucker.</p></div>`,
    /**
     * Save the slip.
     * @param {Object<string, any>} f form values
     * @returns {Promise<void>}
     */
    async onSubmit(f) {
      await api('POST', 'printer/note', { id: printerId, text: f.text });
      toast('Gespeichert'); after();
    },
  });
}
