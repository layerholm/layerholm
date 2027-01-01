'use strict';
/* Layerholm – the parts only the printer page draws: the time left above the drawing, the due maintenance line, the folding bars for
   nozzles and build plate and for the rare actions, and what stands below the live card. The workshop tablet keeps its own compact card.
   Provides: printerHeadProgressHtml, printerDueHtml, printerToolsHtml, printerCompactHtml, printerPageBelowHtml, printerPageAddHtml,
   printerPageConfigured.
   Depends on: basics.js (esc), folds.js (foldBarHtml), printer.js, ams.js (amsCurPrinter) and the printer-* files whose buttons it places.
   Classic script: all top-level names are global – do not rename. */
// Prefix: printer – global names in this file are called printer… or PRINTER_… (tools/global-names.mjs checks this)

/** The card of the workshop tablet: everything open, several printers side by side. @param {PrinterView} pv @param {string} gfx @returns {string} HTML */
function printerCompactHtml(pv, gfx) {
  const { l } = pv;
  return `<div class="card card-pad ams-live">${lvHead0(l)}${gfx}${printerProgressHtml(pv)}${printerTilesHtml(pv)}${printerChangerHtml(l)}${
    printerLiveLinkHtml(l.printer && l.printer.id)}${printerHmsHtml(l)}</div>`;
}
/** Nozzle changer and build plate, folded on the printer page; a running nozzle change shows in the bar. @param {PrinterView} pv @returns {string} HTML */
function printerToolsHtml(pv) {
  const changer = printerChangerHtml(pv.l), kind = pv.l.heads?.length ? 'Druckköpfe' : 'Düsen';
  const title = `${changer ? `${kind} und Druckplatte` : 'Druckplatte'}${pv.l.change_running ? ' <span class="warn-txt">● Wechsel läuft</span>' : ''}`;
  return foldBarHtml('printer-tools', title, changer + printerPlateSelectHtml(pv));
}
/** Due maintenance in one line that leads to the page. @param {string[]|undefined} titles @returns {string} HTML (empty without tasks) */
function printerDueHtml(titles) {
  if (!titles?.length) return '';
  const more = titles.length > 1 ? ` + ${titles.length - 1}` : '';
  return `<a class="notice warn pnote-due pr-due" href="#maintenance" title="${esc(pnoteOverdueText(titles))}">${iconHtml('maintenance')} <span>Wartung fällig: ${
    esc(titles[0])}${more}</span> <u>Zur Wartung</u></a>`;
}
/**
 * The top of the printer page: the time left large with the clock time of the end, above the drawing. Without a running print only the small line.
 * @param {PrinterView} pv
 * @returns {string} HTML
 */
function printerHeadProgressHtml(pv) {
  const { p, printing } = pv;
  if (!p || !(printing || p.state === 'PAUSE') || p.remaining_min == null) return printerProgressHtml(pv);
  const end = printerEndText(p);
  return `<div class="pr-left"><b>${pagesFmtDur(p.remaining_min * 60)}</b> <span class="muted">noch${end}</span></div>${printerProgressHtml(pv, false)}`;
}
/** Clock time of the end as „ · fertig ~14:05“. @param {LivePrintState} p @returns {string} */
const printerEndText = (p) => (p.remaining_min
  ? ` · fertig ~${new Date(Date.now() + p.remaining_min * 60000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : '');
/**
 * Everything of the printer page below the live card. What is news stays open, what is rare sits in „Verwalten“.
 * @param {any} printer from printer/list (with memo, moved and lock)
 * @param {PrinterLive|null} live
 * @param {PrinterListItem[]} plist
 * @returns {string} HTML
 */
function printerPageBelowHtml(printer, live, plist) {
  const state = printer ? psenseBoxHtml(printer.id) + pnoteMovedHtml(printer.id, printer.moved) + (printer.memo ? pnoteMemoHtml(printer.id, printer.memo, { edit: true }) : '')
    + (printer.locked ? plockButtonHtml(printer) : '') + (repOpen.has(`printer:${printer.id}`) ? printerPageRepairHtml(printer.id) : '')
    + operatorLinkHtml(printer) + ppowBoxHtml(printer, live) : '';
  return printerControlBarHtml(printer, live) + skipOfferHtml(printer) + state + printerPageManageHtml(printer, plist) + printerPageEmergencyHtml();
}
/**
 * The rare actions of a printer in one folding bar whose title says what is in it.
 * @param {any} printer
 * @param {PrinterListItem[]} plist
 * @returns {string} HTML (empty without an action)
 */
function printerPageManageHtml(printer, plist) {
  /** @type {[string, string][]} name in the title, content */
  const parts = printer ? [['Defekt', repOpen.has(`printer:${printer.id}`) ? '' : printerPageRepairHtml(printer.id)],
    ['Zettel', printer.memo ? '' : pnoteMemoHtml(printer.id, null, { edit: true })], ['Sperren', printer.locked ? '' : plockButtonHtml(printer)],
    ['Aufkleber', pstickerButtonHtml(printer)]] : [];
  if (printerPageConfigured(plist)) parts.push(['Drucker hinzufügen', printerPageAddHtml(plist)]);
  const used = parts.filter(([, html]) => html);
  return used.length ? foldBarHtml('printer-manage', `Verwalten: ${used.map(([name]) => name).join(', ')}`,
    `<div class="pr-manage">${used.map(([, html]) => html).join('')}</div>`) : '';
}
/** The emergency button, never folded. @returns {string} HTML */
const printerPageEmergencyHtml = () => (feat('emergency_stop') && !viewerOnly()
  ? `<button type="button" class="btn danger block" id="b-emergency-stop" data-css="margin-top:12px" disabled>${iconHtml('stop')} Notfall: alle Drucker
    ausschalten</button><div class="muted small" id="b-emergency-stop-hint" data-css="margin:4px 2px 0"></div>` : '');
/**
 * "Report defect" or "Repair open" button below the printer card (outside the live box, which redraws constantly).
 * @param {number} printerId
 * @returns {string} HTML (empty without the "repairs" feature or write permission)
 */
function printerPageRepairHtml(printerId) {
  const button = repButtonHtml('printer', printerId);
  return button ? `<div class="btn-row" data-css="margin-top:10px">${button}</div>` : '';
}
/** Is any printer connected in the settings? Then adding another one is a rare thing. @param {PrinterListItem[]} plist @returns {boolean} */
const printerPageConfigured = (plist) => !!plist?.some((p) => p.configured);
/**
 * "Add printer" or "+ Add printer" button below the printer (audit run 6, Lb6-1: there was only a small link into the
 * settings) – jumps to the button in Settings › Printer & AMS. Not for "view only".
 * @param {PrinterListItem[]} plist
 * @returns {string} HTML
 */
function printerPageAddHtml(plist) {
  if (viewerOnly()) return '';
  const none = !printerPageConfigured(plist);
  // entered but never connected: the button leads to that card
  const open = none && (plist?.find((p) => p.id === amsCurPrinter) || plist?.[0]);
  const [text, to] = open ? ['Drucker verbinden', jumpTarget('printer', '', open.id)]
    : none ? ['Drucker eintragen', jumpTarget('printer')] : ['+ Drucker hinzufügen', jumpTarget('printer', 'prn-add')];
  return `<a class="btn${none ? ' primary' : ''} block pc-cap" href="${to}" data-css="margin-top:12px">${text}</a>`;
}
