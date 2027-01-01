'use strict';
/* Layerholm – Queue: fix an entry to one printer with one tap and release it again. Only planning, nothing starts. */
// Prefix: queuePin

/**
 * The button of a printer row: fix the entry here, or release it. With one printer and a free entry there is nothing to choose.
 * @param {WsQueueItem} it
 * @param {WsQueuePrinter} p
 * @returns {string} HTML
 */
function queuePinButtonHtml(it, p) {
  const here = it.pinned?.id === p.id;
  if (viewerOnly() || (!it.pinned && it.printers.length < 2)) return '';
  return here ? `<button type="button" class="btn sm" data-qpin="${it.id}" data-p="">Zuordnung lösen</button>`
    : `<button type="button" class="btn sm" data-qpin="${it.id}" data-p="${p.id}" aria-label="Auf ${esc(p.name)} einplanen">Hier einplanen</button>`;
}
/**
 * What has to be said about the fixed printer besides its row: it is not among the rows, or the file is for another model.
 * @param {WsQueueItem} it
 * @returns {string} HTML
 */
function queuePinNoteHtml(it) {
  const pin = it.pinned;
  if (!pin) return '';
  const note = pin.note ? `<div class="notice warn small">⚠ ${esc(pin.note)}</div>` : '';
  if (it.printers.some((p) => p.id === pin.id)) return note;
  const release = viewerOnly() ? '' : `<div class="row"><button type="button" class="btn sm" data-qpin="${it.id}" data-p="">Zuordnung lösen</button></div>`;
  return `<div class="small warn-txt">Zugeordnet zu <b>${esc(pin.name)}</b>.${queuePinWhy(pin)} Die App plant den Eintrag nicht ein.</div>${release}${note}`;
}
/** Why the fixed printer takes nothing. @param {NonNullable<WsQueueItem['pinned']>} pin @returns {string} */
const queuePinWhy = (pin) => (pin.gone ? '' : pin.active ? ' Der ist nicht verbunden.' : ' Der ist nicht aktiv.');
/** Ask with the reasons. @param {string[]} warnings @returns {boolean} true = fix it anyway */
const queuePinInsists = (warnings) => confirm(`Das passt noch nicht:\n\n• ${warnings.join('\n• ')}\n\nTrotzdem hier einplanen? Die App startet keinen Druck.`);
/**
 * Fix or release; a printer the entry does not fit is asked about first, with the reasons.
 * @param {number} itemId queue entry
 * @param {number|null} printerId null = release
 * @returns {Promise<void>}
 */
async function queuePinSet(itemId, printerId) {
  /** Store, or get the reasons against it. @param {boolean} anyway */
  const send = (anyway) => api('POST', `planned/${itemId}/pin`, { printer_id: printerId, anyway });
  try {
    const r = await send(false);
    if (!r.ok && !queuePinInsists(r.warnings)) return;
    if (!r.ok) await send(true);
    toast(printerId ? 'Eingeplant. Die App startet keinen Druck' : 'Zuordnung gelöst');
    await queueRender();
  } catch (e) { fail(e); }
}
/** Wire the buttons of all entries. @returns {void} */
function queuePinWire() {
  $$('[data-qpin]').forEach((b) => b.addEventListener('click', lockedClick(() => queuePinSet(Number(b.dataset.qpin), Number(b.dataset.p) || null))));
}
