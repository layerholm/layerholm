'use strict';
/* Layerholm – Queue (queue page): planned prints, "fits on …" per printer, schedule,
   material per entry (swap spools, small parts) and direct sending to the printer. */
// Prefix: queue – global names in this file are called queue… or QUEUE_… (tools/global-names.mjs checks this)

/* ================= Queue ================= */
// Slicers that open files via a link (protocol registered in the system, arrives with the slicer installation)
const QUEUE_SLICERS = {
  bambustudio: { name: 'Bambu Studio', scheme: 'bambustudio' },
  orcaslicer: { name: 'OrcaSlicer', scheme: 'orcaslicer' },
  prusaslicer: { name: 'PrusaSlicer', scheme: 'prusaslicer' },
  download: { name: 'Nur herunterladen', scheme: null },
};
const QUEUE_MIN_SHOWN_G = 0.5; // filaments below half a gram (purge waste) are not shown
const QUEUE_PV_GOOD_PCT = 50; // from this share in the PV window the start time counts as good
const QUEUE_RERENDER_DELAY_MS = 1500; // after sending: give the printer time to report the new state
/** Bambu only with "live control" + "send file to Bambu" (at own risk) and only sliced .gcode.3mf @returns {boolean} */
const queueBambuSendOn = () => feat('bambu_send') && feat('live_control');
/** Klipper/OctoPrint/PrusaLink only with the "direct_send" feature (on by default, can be switched off) @returns {boolean} */
const queueDirectSendOn = () => maintenanceFeatOn('direct_send');
/** "Print directly" in archive and library: only if the queue is on and any sending is possible @returns {boolean} */
const queueAnySendOn = () => maintenanceFeatOn('queue') && (queueDirectSendOn() || queueBambuSendOn());
/**
 * Can the file go directly to this printer now? (connected, idle, matching interface and file type)
 * @param {WsQueuePrinter} p
 * @param {string|undefined} file file name
 * @returns {boolean}
 */
const queueCanSend = (p, file) => {
  if (!p.connected || p.busy || p.locked) return false; // locked by a person: the server refuses it too
  if (p.iface === 'bambu') return !!(queueBambuSendOn() && /\.gcode\.3mf$/i.test(file || ''));
  // Direct send: the server reports per printer which file extensions the type accepts (send_ext from lib/printers/printer-types.js; empty = not possible)
  const name = String(file || '').toLowerCase();
  return !!(queueDirectSendOn() && (p.send_ext || []).some((e) => name.endsWith(e)));
};
/** Diameter with comma and "mm". @param {number|string} d @returns {string} */
const queueMmTxt = (d) => `${String(d).replace('.', ',')} mm`;
/** Note when the nozzle does not match the file; otherwise empty. @param {{ok: boolean, need: number, have: number[]}|null|undefined} n @returns {string} */
const queueNozzleTxt = (n) => (n && !n.ok ? `Düse passt nicht: Datei ${queueMmTxt(n.need)}, verbaut ${n.have.map(queueMmTxt).join(' / ')}` : '');
/**
 * Redraw with a delay (after upload/send) – but only if the page is still open. queueRender writes
 * directly into #view and bypasses the guard of route(); otherwise the list would land under the title of another page.
 * @param {string} hash location.hash when triggered
 * @returns {void}
 */
const queueRerender = (hash) => { if (location.hash === hash) queueRender(); };
/**
 * Color dot with material and colour name.
 * @param {WsQueueFilament} f
 * @returns {string} HTML
 */
const queueFilamentHtml = (f) => `<span class="q-fil"><i data-css="background:${cssCol(f.color || '#888')}"></i>${
  esc([f.type || '?', colorNameLike(f.color, state.spools || [])].filter(Boolean).join(' '))}</span>`;
/**
 * All filaments of an entry that are used to a notable degree.
 * @param {WsQueueItem} it
 * @returns {string} HTML
 */
const queueUsedFilamentsHtml = (it) => it.filaments.filter((f) => (f.used_g || 0) >= QUEUE_MIN_SHOWN_G).map(queueFilamentHtml).join(' ');
/**
 * Time, from tomorrow on with weekday
 * @param {string} iso ISO time
 * @returns {string}
 */
function queueTime(iso) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString('de-DE', { weekday: 'short' })} ${time}`;
}

// Planned prints (all projects) with "fits on …": which printer currently has the filament loaded.
// root: where to draw – #view (page) or a box in the workshop tablet (queue tab). Without it
// (redraw after sending/checking off) the last one used, as long as it is still on the page.
let queueRoot = null;
/**
 * Draw the queue (page or box, see the comment above queueRoot).
 * @param {HTMLElement} [root] target element (default: last used or #view)
 * @returns {Promise<void>}
 */
async function queueRender(root) {
  if (root && root.nodeType === 1) queueRoot = root;
  else if (!queueRoot || !document.contains(queueRoot)) queueRoot = view;
  const target = queueRoot, isPage = target === view;
  if (isPage) routerSetTitle('Warteschlange');
  let queue;
  try { queue = await api('GET', 'queue/fit'); } catch (e) {
    target.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  const { partNeeds, filamentNeeds } = await queueLoadNeeds();
  if (isPage) routerSetTopinfo(queue.length ? `${queue.length} geplant` : '');
  await pointerFree();
  target.innerHTML = `<div data-np-box></div><div data-reprint-box></div><div data-tl-box></div>${queueHtml(queue, partNeeds, filamentNeeds)}`;
  const drawnAt = location.hash;
  timelineMount($('[data-tl-box]', target), target);
  nextPrintMount($('[data-np-box]', target), { after: () => queueRerender(drawnAt) });
  void reprintMount(target, () => queueRerender(location.hash));
  if (routerPrintCounts.queue !== queue.length) { routerPrintCounts.queue = queue.length; routerUpdatePrintBadge(); }
  printerNav(); // switcher "Printers · New · Record · History · Queue"
  queueWire(queue);
  phintWire(queue, queueRender); // hints at x % (print-hints.js)
}
/**
 * Material: small parts per entry (bill of materials of the model + own) and filament demand of all open entries.
 * If one of the responses is missing, the box says so (queueNeedCardHtml).
 * @returns {Promise<{partNeeds: WsPartNeeds, filamentNeeds: WsFilamentNeeds}>}
 */
async function queueLoadNeeds() {
  const [partNeeds, filamentNeeds] = await Promise.all([
    api('GET', 'planned/parts-needs').catch(() => ({ needs: [], items: {}, failed: true })),
    api('GET', 'planned').catch(() => ({ needs: [], failed: true })),
  ]);
  return { partNeeds, filamentNeeds };
}
/**
 * Whole queue: upload, missing items, schedule, entries, explanation.
 * @param {WsQueueItem[]} queue
 * @param {WsPartNeeds} partNeeds
 * @param {WsFilamentNeeds} filamentNeeds
 * @returns {string} HTML
 */
function queueHtml(queue, partNeeds, filamentNeeds) {
  const partsOn = maintenanceFeatOn('small_parts'), orderOn = maintenanceFeatOn('queue_order');
  const lastEnd = queue.flatMap((it) => it.plan || []).map((p) => p.end).sort().pop();
  const scheduleHtml = lastEnd && maintenanceFeatOn('queue_schedule') ? `<div class="card card-pad small" data-css="margin-bottom:10px">${
    iconHtml('clock')} Alles Geplante wäre etwa <b>${queueTime(
    lastEnd)}</b> fertig (Schätzung aus den Slicer-Zeiten, ohne Pausen zwischen den Drucken außer 5 min Abräumen).</div>` : '';
  const cards = queue.map((it, i) => queueItemHtml(it, partsOn, partNeeds, orderOn ? queueOrderHtml(queue, i) : ''));
  const listHtml = queue.length ? queueCardsHtml(queue, cards)
    : `<div class="card card-pad"><b>Nichts geplant.</b><p class="muted small">Geslicte Datei oben hochladen oder in den Ordner
      <b>Warteschlange</b> legen. Oder in der ${featPageLink('#library', 'Modell-Bibliothek')} bzw. im ${
      featPageLink('#archive', 'Druckarchiv')} „In die Warteschlange“ wählen, oder bei
      einem Projekt einplanen.</p></div>`;
  return queueUploadCardHtml(store.get('queueSlicer', 'bambustudio')) + queueNeedCardHtml(partNeeds, filamentNeeds) + `${scheduleHtml}${listHtml}`
    + foldHowtoHtml(`„Kann los“ heißt: jede Farbe aus der Druckdatei steckt gerade ${terms('in der Mehrfarb-Einheit')} dieses Druckers (Material und ähnliche Farbe). ` +
        `Ist der Drucker frei, ` +
        `klickst du „Im Slicer öffnen“ und ` +
        `druckst dort. Klipper, OctoPrint und PrusaLink bekommen die Datei auch direkt („An … senden“). Startet ein Drucker eine Datei mit demselben Namen, steht hier ` +
          `„läuft gerade“; ist sie gut fertig, zählt die App die Anzahl herunter bzw. hakt den Eintrag ab. Wird ein Drucker frei und passt ein geplanter Druck, ` +
            `schickt die App eine Benachrichtigung. Ist ein Drucker aus und du hast dort keine passende Rolle eingetragen, steht „Stand unbekannt“.`);
}
/** With many printers this many entries stay open, the rest of a long queue is folded */
const QUEUE_OPEN_ENTRIES = 10;
/**
 * The cards of the entries; a long queue of a large workshop folds its later entries away (nothing is folded for a single one).
 * @param {WsQueueItem[]} queue
 * @param {string[]} cards one per entry
 * @returns {string} HTML
 */
function queueCardsHtml(queue, cards) {
  const rest = cards.length - QUEUE_OPEN_ENTRIES;
  if (rest < 2 || !(queue[0].printers.length > QUEUE_ALL_PRINTERS_UP_TO)) return cards.join('');
  const title = `${rest} ${plural(rest, 'weiterer Eintrag', 'weitere Einträge')}`;
  return cards.slice(0, QUEUE_OPEN_ENTRIES).join('') + foldKeptHtml('queue-later', title, cards.slice(QUEUE_OPEN_ENTRIES).join(''));
}
/**
 * Card for uploading and choosing the slicer.
 * @param {string} slicer key from QUEUE_SLICERS
 * @returns {string} HTML
 */
function queueUploadCardHtml(slicer) {
  return `<div class="card card-pad" data-css="margin-bottom:10px">
      <div class="row" data-css="gap:8px;flex-wrap:wrap;align-items:center">
        <label class="btn primary">${iconHtml('upload')} Geslicte Datei hochladen<input type="file" id="q-up" multiple accept=".3mf,.gcode,.bgcode" hidden></label>
        <label class="small" data-css="display:flex;gap:6px;align-items:center;white-space:nowrap">Öffnen mit <select id="q-slicer">${Object.entries(QUEUE_SLICERS).map(([k, s]) =>
          `<option value="${k}"${k === slicer ? ' selected' : ''}>${s.name}</option>`).join('')}</select></label>
      </div>
      <div id="q-prog" class="small"></div>
      <p class="small muted" data-css="margin:6px 0 0">Oder lege die geslicte Datei in den Ordner
        ${termsPrintFolderHtml('Warteschlange')}. Die App holt sie innerhalb einer halben Minute. Die Datei bleibt vollständig erhalten; „Im Slicer öffnen“ öffnet sie fertig
        geslict, dort drückst du nur noch „Drucken“ oder sendest sie an den Drucker.</p>
    </div>`;
}
/**
 * What is missing for the whole queue (filament and small parts)
 * @param {WsPartNeeds} partNeeds
 * @param {WsFilamentNeeds} filamentNeeds
 * @returns {string} HTML (empty without demand)
 */
function queueNeedCardHtml(partNeeds, filamentNeeds) {
  if (/** @type {any} */ (partNeeds).failed || /** @type {any} */ (filamentNeeds).failed) {
    return '<div class="card card-pad small warn-txt" data-css="margin-bottom:10px">' + iconHtml('stock') + ' Der Materialbedarf konnte nicht geladen werden.</div>';
  }
  const missingParts = partNeeds.needs.filter((x) => x.missing > 0);
  const missingFilament = (filamentNeeds.needs || []).filter((x) => x.missing_g > 0);
  const unweighed = (filamentNeeds.needs || []).filter((x) => x.unknown_rest?.length);
  if (!missingParts.length && !missingFilament.length && !unweighed.length) {
    return partNeeds.needs.length ? '<div class="card card-pad small good-txt" data-css="margin-bottom:10px">' + iconHtml('stock') +
      ' Material für die Warteschlange: alles im Lager ✓</div>' : '';
  }
  return `<div class="card card-pad small" data-css="margin-bottom:10px">
      ${missingParts.length || missingFilament.length ? '<b>' + iconHtml('stock') + ' Für alles in der Warteschlange fehlt:</b>' : ''}
      ${missingFilament.map(queueMissingFilamentHtml).join('')}
      ${missingParts.map((x) => `<div>${iconHtml('nozzle')} ${esc(x.name)}: <b class="bad-txt">${fmtNum(x.missing, 0)} ${esc(x.unit || 'Stk')}</b> <span class="muted">(${
        fmtNum(x.need,
        0)} nötig, ${fmtNum(x.stock, 0)} da)</span></div>`).join('')}
      ${unweighed.map(queueUnweighedHtml).join('')}
      <div class="btn-row" data-css="margin-top:6px">${missingParts.length
        ? '<button type="button" class="btn sm" id="q-pshop">' + iconHtml('purchase') + ' Fehlende Kleinteile auf den Einkaufszettel</button>' : ''}${missingFilament.length &&
          !routeOff('purchase')
          ? '<a class="btn sm" href="#purchase">' + iconHtml('purchase') + ' Zum Einkaufszettel</a>' : ''}</div></div>`;
}
/** What to do about rolls with an unknown rest (also on the project). @param {string[]} rolls @returns {string} */
const weighFirstText = (rolls) => (rolls.length === 1 ? 'Wiege die Rolle, dann weiß die App, ob sie reicht.'
  : 'Wiege die Rollen ohne Restgewicht, dann weiß die App, ob sie reichen.');
/**
 * Row for a kind whose weighed rolls are not enough while others have an unknown rest.
 * @param {{label: string, need_g: number, have_g: number, unknown_rest?: string[]}} x
 * @returns {string} HTML
 */
function queueUnweighedHtml(x) {
  return `<div>${iconHtml('balance')} ${esc(x.label)}: <b class="warn-txt">Rest unbekannt</b> <span class="muted">(${fmtNum(x.need_g,
    0)} g nötig${x.have_g ? `, ${fmtNum(x.have_g, 0)} g gewogen` : ''})</span>
    <div class="warn-txt">${esc(weighFirstText(x.unknown_rest ?? []))}</div></div>`;
}
/**
 * "missing … g" row for a filament.
 * @param {{label: string, color_hex?: string, need_g: number, have_g: number, missing_g: number, unknown_rest?: string[], no_code?: string[]}} x
 * @returns {string} HTML
 */
function queueMissingFilamentHtml(x) {
  const swatch = x.color_hex ? `<i class="q-need-dot" data-css="background:${cssCol(x.color_hex)}"></i> ` : `${iconHtml('stock')} `;
  return `<div>${swatch}${esc(x.label)}: <b class="bad-txt">${fmtNum(x.missing_g, 0)} g</b> <span class="muted">(${fmtNum(x.need_g, 0)} g nötig, ${fmtNum(x.have_g,
    0)} g da)</span>${x.no_code?.length ? `<div class="warn-txt">${esc(noColorCodeText(x.no_code))}</div>` : ''}</div>`;
}
/**
 * Small parts of an entry with ✓/✗ per part.
 * @param {WsPartNeeds} partNeeds
 * @param {number} itemId entry ID
 * @returns {string} HTML
 */
function queuePartsLineHtml(partNeeds, itemId) {
  const parts = partNeeds.items[itemId];
  if (!parts || !parts.length) return '';
  return `<div class="small" data-css="margin:4px 0">${iconHtml('nozzle')} ${parts.map((x) => `<span class="${x.ok ? 'good-txt' : 'bad-txt'}">${fmtNum(x.qty, x.qty % 1 ? 1 :
    0)} × ${esc(
    x.name)} ${x.ok ? '✓' : '✗'}</span>`).join(' · ')}</div>`;
}
/** Name of an entry as HTML. A print wish is stored with a sign in front of its name (older versions expect it): the list draws it. @param {string} name @returns {string} */
const queueNameHtml = (name) => (name.startsWith('🙋 ') ? `${iconHtml('wishes')} ${esc(name.slice(3))}` : esc(name));
/** The recommendation as a line of its own, with two or three printers (more: it leads its row). @param {WsQueueItem} it @returns {string} HTML */
const queueBestHtml = (it) => (it.best && it.printers.length > 1 && it.printers.length <= QUEUE_ALL_PRINTERS_UP_TO
  ? `<div class="small" data-css="margin:2px 0 4px">${iconHtml('wishes')} Empfohlen: <b>${esc(it.best.name)}</b> <span class="muted">· ${esc(it.best.why)}</span></div>`
  : '');
/**
 * Card of a queue entry.
 * @param {WsQueueItem} it
 * @param {boolean} partsOn small parts switched on
 * @param {WsPartNeeds} partNeeds
 * @param {string} [orderHtml] priority and moving (feature "queue_order")
 * @returns {string} HTML
 */
function queueItemHtml(it, partsOn, partNeeds, orderHtml = '') {
  return `
    <div class="card card-pad" data-qitem="${it.id}" tabindex="-1" data-css="margin-bottom:10px">
      <div data-css="display:flex;justify-content:space-between;gap:8px"><b>${queueNameHtml(it.name)}${it.qty > 1
        ? ` <span class="muted">× ${it.qty}</span>` : ''}</b><span class="small muted">${it.duration_s ? pagesFmtDur(it.duration_s) : ''}</span></div>
      ${orderHtml}
      ${queueRunningHtml(it)}
      ${it.wish ? queueWishHtml(it) : ''}
      ${phintLineHtml(it)}
      <div data-reprint-note="${it.id}"></div>
      <div class="small" data-css="margin:4px 0">${queueUsedFilamentsHtml(it)}</div>
      ${partsOn ? queuePartsLineHtml(partNeeds, it.id) : ''}
      ${queueBestHtml(it)}
      <div class="q-printers">${queuePrintersHtml(it)}</div>
      ${it.plan && it.plan.length && maintenanceFeatOn('queue_schedule')
        ? `<div class="small" data-css="margin-top:6px">${iconHtml('clock')} ${it.plan.map(queuePlanHtml).join(' ')}</div>` : ''}
      <div class="btn-row" data-css="margin-top:8px;flex-wrap:wrap">${queueButtonsHtml(it, partsOn)}</div>
    </div>`;
}
/** Up to this many printers every entry lists all of them */
const QUEUE_ALL_PRINTERS_UP_TO = 3;
/** Without a recommendation this many printers that could start at once stay open */
const QUEUE_READY_SHOWN = 2;
/**
 * Printers an entry shows openly: with many of them the recommended one, without a recommendation those that could start now.
 * @param {WsQueueItem} it
 * @returns {WsQueuePrinter[]}
 */
function queueShownPrinters(it) {
  if (it.printers.length <= QUEUE_ALL_PRINTERS_UP_TO) return it.printers;
  if (it.best) return it.printers.filter((p) => p.id === it.best.id);
  return it.printers.filter((p) => p.fits && p.connected && !p.busy).slice(0, QUEUE_READY_SHOWN);
}
/** The swap suggestion below the row names every missing filament: the row leaves them out. @param {WsQueuePrinter} p @returns {WsQueuePrinter} */
const queueSaidBySwap = (p) => (p.connected && p.swap?.length && p.swap.length >= p.missing.length ? { ...p, missing: [] } : p);
/**
 * Printer rows of an entry; the others are folded away, each with its button to send there.
 * @param {WsQueueItem} it
 * @returns {string} HTML
 */
function queuePrintersHtml(it) {
  if (!it.printers.length) return '<div class="small muted">Kein Drucker verbunden.</div>';
  const shown = queueShownPrinters(it), rest = it.printers.filter((p) => !shown.includes(p));
  if (!rest.length) return shown.map((p) => queuePrinterHtml(p)).join('');
  // many printers: the recommendation leads its own row instead of a line of its own
  const open = shown.map((p) => queuePrinterHtml(queueSaidBySwap(p), it.best?.id === p.id ? `${iconHtml('wishes')} Empfohlen: ` : '')).join('');
  const rows = rest.map((p) => queuePrinterHtml(p) + (queueCanSend(p, it.file) ? `<div class="btn-row">${queueSendButtonHtml(it, p)}</div>` : '')).join('');
  return open + foldKeptHtml(`queue-${it.id}`, queueRestText(it, shown, rest), rows);
}
/**
 * Heading of the folded printers; says how many of them can take the file if no open one can.
 * @param {WsQueueItem} it
 * @param {WsQueuePrinter[]} shown
 * @param {WsQueuePrinter[]} rest
 * @returns {string}
 */
function queueRestText(it, shown, rest) {
  const all = shown.length ? `${rest.length} ${plural(rest.length, 'weiterer Drucker', 'weitere Drucker')}` : `Alle ${rest.length} Drucker`;
  const send = shown.some((p) => queueCanSend(p, it.file)) ? 0 : rest.filter((p) => queueCanSend(p, it.file)).length;
  return send ? `${all} · an ${send} kannst du direkt senden` : all;
}
/** Names of the priorities: value 0, 1, 2 */
const QUEUE_PRIORITIES = ['normal', 'hoch', 'eilig'];
/** Remove button of an entry. @param {WsQueueItem} it @returns {string} HTML */
const queueDeleteHtml = (it) => `<button type="button" class="icon-btn" data-qdel="${it.id}" aria-label="Entfernen">${ICON.trash}</button>`;
/** With many printers and an order row the remove button sits there. @param {WsQueueItem} it @returns {boolean} */
const queueDeleteInOrder = (it) => it.printers.length > QUEUE_ALL_PRINTERS_UP_TO && maintenanceFeatOn('queue_order') && !viewerOnly();
/**
 * Priority and up/down buttons of an entry (feature "queue_order"). Moving only works within the same priority.
 * @param {WsQueueItem[]} queue whole list in display order
 * @param {number} i position of the entry
 * @returns {string} HTML
 */
function queueOrderHtml(queue, i) {
  const it = queue[i], prio = it.priority || 0;
  const up = i > 0 && (queue[i - 1].priority || 0) === prio, down = i < queue.length - 1 && (queue[i + 1].priority || 0) === prio;
  if (viewerOnly()) return prio ? `<div class="q-order small muted">Priorität: ${QUEUE_PRIORITIES[prio]}</div>` : ''; // read only: a word, no choice
  const options = QUEUE_PRIORITIES.map((n, v) => `<option value="${v}"${v === prio ? ' selected' : ''}>${n}</option>`).join('');
  return `<div class="q-order small" role="group" aria-label="Reihenfolge von ${esc(it.name)}">
    <label>Priorität <select data-qprio="${it.id}" class="q-prio-${prio}">${options}</select></label>
    <button type="button" class="icon-btn" data-qmove="${it.id}" data-dir="up" aria-label="${esc(it.name)} nach oben"${up ? '' : ' disabled'}>↑</button>
    <button type="button" class="icon-btn" data-qmove="${it.id}" data-dir="down" aria-label="${esc(it.name)} nach unten"${down ? '' : ' disabled'}>↓</button>
    ${queueDeleteInOrder(it) ? queueDeleteHtml(it) : ''}
  </div>`;
}
/** Which wish the entry is for; with its title if the entry is named differently. @param {any} it @returns {string} HTML */
const queueWishName = (it) => (it.wish.title && !it.name.includes(it.wish.title)
  ? `Für den ${featPageLink('#wishes', 'Druckwunsch')} „${esc(it.wish.title)}“` : `Für einen ${featPageLink('#wishes', 'Druckwunsch')}`);
/**
 * "Print request" note on the entry (without file: placeholder, link and sliced file still missing).
 * @param {WsQueueItem} it
 * @returns {string} HTML
 */
const queueWishHtml = (it) => (it.wish?.withdrawn ? `<div class="notice warn small">✖ Gast hat zurückgezogen. Der ${featPageLink('#wishes', 'Druckwunsch')} `
  + 'ist erledigt. Lösch den Eintrag, wenn du ihn nicht mehr drucken willst.</div>'
  : `<div class="small" data-css="margin:4px 0">${iconHtml('wishes')} ${queueWishName(it)}${it.file ? ''
  : ', noch ohne geslicte Datei: Link öffnen, slicen, dann „Druckdatei verknüpfen“'}. Ist er gedruckt, gilt der Wunsch als erledigt.</div>`);
/**
 * Buttons for the print request: "open link" (http/https only) and – without file – "link print file".
 * @param {WsQueueItem} it
 * @returns {string} HTML
 */
const queueWishButtonsHtml = (it) => (it.wish ? `${wishLinkHtml(it.wish.link)}${it.file || it.wish.withdrawn ? ''
  : `<button type="button" class="btn sm primary" data-qwish="${it.id}">${iconHtml('clip')} Druckdatei verknüpfen</button>`}` : '');
/**
 * Link a sliced file to the print request of an entry: upload one or choose a queue entry with a file.
 * The placeholder without file then goes away (server: POST wishes/<id>, print-file link endpoint, lib/guests/wish-state.js).
 * @param {WsQueueItem} it entry with request
 * @param {WsQueueItem[]} queue whole queue
 * @returns {void}
 */
function queueWishFileDialog(it, queue) {
  const other = queue.filter((q) => q.file && !q.wish && q.id !== it.id);
  formOpenModal({ title: 'Druckdatei zum Wunsch', submitLabel: 'Verknüpfen', onSubmit: (d) => queueWishLink(it, d),
    body: `<p class="small muted" data-css="margin-top:0">Die geslicte Datei ersetzt den Merkposten „${esc(it.name)}“. Ist sie gedruckt und abgehakt,
      gilt der Wunsch als gedruckt.</p>
      <label class="field full">Geslicte Datei hochladen<input type="file" id="q-wish-up" accept=".3mf,.gcode,.bgcode"></label>
      ${other.length ? `<label class="field full">… oder eine Datei, die schon in der Warteschlange steht<select name="entry"><option value="">–</option>${other.map((q) =>
        `<option value="${q.id}">${esc(q.name)}</option>`).join('')}</select></label>` : ''}
      <div class="small" id="q-wish-prog"></div>` });
}
/**
 * Upload (with the quantity of the request) or take the chosen entry, and link; false keeps the dialog open.
 * @param {WsQueueItem} it
 * @param {Record<string, any>} d form values (entry)
 * @returns {Promise<false|void>}
 */
async function queueWishLink(it, d) {
  const fileItem = inputEl('#q-wish-up').files[0];
  if (!fileItem && !d.entry) { toast('Lade eine geslicte Datei hoch oder wähle einen Eintrag'); return false; }
  try {
    if (fileItem) $('#q-wish-prog').textContent = `Lädt ${fileItem.name} …`;
    const ids = fileItem ? (await queueUploadFile(fileItem, it.qty)).ids : [Number(d.entry)];
    await api('POST', `wishes/${it.wish.id}/printfile`, { planned_ids: ids, note_id: it.id });
    toast('Druckdatei mit dem Wunsch verknüpft');
    queueRender();
  } catch (e) { fail(e); return false; }
}
/**
 * Note when the entry is currently running on a printer.
 * @param {WsQueueItem} it
 * @returns {string} HTML
 */
function queueRunningHtml(it) {
  const running = it.printers.filter((p) => p.running), rest = it.qty - running.length;
  if (!running.length) return '';
  const names = running.map((p) => `${esc(p.name)}${p.progress != null ? ` (${p.progress} %)` : ''}`).join(' und ');
  return `<div class="info-box small" data-css="display:block;margin:6px 0">${iconHtml('play')} <b>Läuft gerade auf ${names}</b>. ${running.length > 1
    ? 'Diese Drucke zählen' : 'Er zählt'} nicht mehr in der Zeitplanung${it.qty > 1
      ? ` (noch ${Math.max(0, rest)}× geplant)` : ''}. Nach dem fertigen Druck ${it.qty > 1
        ? 'zählt die App den Eintrag herunter' : 'hakt die App den Eintrag ab'}; bricht der Druck ab, bleibt er in der Warteschlange.</div>`;
}
/**
 * Row per printer: fits/does not fit, status, short spools, swap suggestion.
 * @param {WsQueuePrinter} p
 * @param {string} [lead] word before the name, e.g. the recommendation
 * @returns {string} HTML
 */
function queuePrinterHtml(p, lead = '') {
  if (p.locked) return `<div class="small muted">✗ <b>${esc(p.name)}</b>: ${plockBadgeHtml(p.locked)}</div>`;
  return `<div class="small ${p.fits ? 'good-txt' : 'muted'}">${p.fits ? '✓' : '✗'} ${lead}<b>${esc(p.name)}</b> ${queuePrinterStatusHtml(p)}${p.connected
    ? '' : ` <span class="muted">(${p.silent ? 'keine Daten' : 'nicht verbunden'})</span>`}</div>${queueShortHtml(p)}${queueSwapHtml(p)}`;
}
/**
 * Status part of a printer row (running, ready to go, missing …, nozzle).
 * @param {WsQueuePrinter} p
 * @returns {string} HTML
 */
function queuePrinterStatusHtml(p) {
  if (p.fault) return ': <span class="warn-txt">Drucker meldet einen Fehler</span>';
  if (p.running) return `: <b>${p.paused ? 'Druck pausiert' : 'läuft gerade'}</b>${p.progress != null ? ` (${p.progress} %)` : ''}, danach hakt die App ihn ab`;
  if (p.fits) return p.paused ? ': Filament da, Drucker pausiert' : p.busy ? ': Filament da, druckt gerade noch' : ': alles geladen, kann los';
  const nozzleProblem = queueNozzleTxt(p.nozzle);
  const partList = [p.paused ? 'Drucker pausiert' : '', p.unknown ? 'Stand unbekannt' : '', p.missing.length ? `fehlt ${p.missing.map(queueFilamentHtml).join(' ')}` : '',
    nozzleProblem ? `<span class="warn-txt">${esc(nozzleProblem)}</span>` : ''].filter(Boolean);
  return partList.length ? `: ${partList.join(' · ')}` : '';
}
/** The check whether the rolls are enough failed. */
const REST_UNCHECKED = 'Die App konnte nicht prüfen, ob der Rest reicht.';
/**
 * Color loaded but the spool is not enough → remaining weight and replacement spool from storage
 * @param {WsQueuePrinter} p
 * @returns {string} HTML
 */
function queueShortHtml(p) {
  if (p.rest_unchecked) return `<div class="small warn-txt" data-css="margin:2px 0 4px 18px">${iconHtml('balance')} ${REST_UNCHECKED}</div>`;
  const unknown = (p.unweighed || []).map((label) => `<div class="small warn-txt" data-css="margin:2px 0 4px 18px">${iconHtml('balance')} ${esc(label)}: Rest unbekannt.
    Wiege die Rolle, dann prüft die App, ob sie reicht.</div>`).join('');
  return unknown + (p.short || []).map((s) => `<div class="small warn-txt" data-css="margin:2px 0 4px 18px">⚠ ${esc(s.label)} reicht nicht: braucht ${fmtNum(s.need_g,
    0)} g, Rest ca. ${fmtNum(s.rem_g, 0)} g
    ${s.spare ? queueSpareHtml(s.spare) : '<span class="muted">→ keine Ersatzrolle mit genug Rest im Lager</span>'}</div>`).join('');
}
/**
 * Suggested replacement spool with location and remainder.
 * @param {WsQueueSpare} spare
 * @returns {string} HTML
 */
function queueSpareHtml(spare) {
  return `<span class="muted">→ Ersatz: <b>${esc(spare.label)}</b>${spare.location ? ` (${esc(spare.location)})` : ''}${spare.remaining_g != null ? `, ca. ${fmtNum(
    spare.remaining_g, 0)} g` : ''}${spare.same ? '' : ', ähnliche Farbe'}${spare.in_ams ? ', liegt schon ' + terms('in der Mehrfarb-Einheit') : ''}</span>`;
}
/**
 * Spool swap: which spool from storage goes into which slot, and what can come out for it
 * @param {WsQueuePrinter} p
 * @returns {string} HTML
 */
function queueSwapHtml(p) {
  if (!(p.swap && p.swap.length && p.connected)) return '';
  return `<div class="small" data-css="margin:2px 0 6px 18px;padding:6px 8px;border-left:3px solid var(--accent, #00bea8)">${iconHtml('reuse')} <b>Zum Drucken tauschen:</b>${
    p.swap.map(
    queueSwapStepHtml).join('')}</div>`;
}
/**
 * One swap step: required filament → spool from storage → slot.
 * @param {WsQueueSwap} w
 * @returns {string} HTML
 */
function queueSwapStepHtml(w) {
  const take = w.take ? `<b>${esc(w.take.label)}</b> <span class="muted">(${esc(w.take.location || 'ohne Lagerort')}${w.take.rest != null ? `, ${fmtNum(w.take.rest,
    0)} g` : ''})</span>` : `<span class="warn-txt">keine passende Rolle im Lager${w.no_code?.length ? `. ${esc(noColorCodeText(w.no_code))}` : ''}</span>`;
  return `<div>${queueFilamentHtml(w.need)} → ${take}
    ${w.take && w.into ? queueSwapIntoHtml(w.into) : ''}</div>`; // without a spool to put in, nothing has to come out
}
/**
 * Target slot of a swap and what has to come out for it.
 * @param {{ams: string, slot?: number, out?: WsQueueFilament|null}} into
 * @returns {string} HTML
 */
function queueSwapIntoHtml(into) {
  const out = into.out ? `, dafür ${queueFilamentHtml(into.out)} raus${into.out.later ? ' <span class="muted">(wird später noch gebraucht)</span>' : ''}` : ' (frei)';
  return ` in <b>${esc(into.ams)}${into.slot ? ` · Fach ${into.slot}` : ''}</b>${out}`;
}
/** How the plan entry stands to the quiet times. @param {WsQueuePlan} pl @returns {string} */
const queueQuietText = (pl) => (pl.quiet_run ? ' · läuft in die Ruhezeit' : (pl.quiet_shift ? ' · nach der Ruhezeit' : ''));
/**
 * Schedule pill per plate, plus a note on the PV window (solar power)
 * @param {WsQueuePlan} pl
 * @returns {string} HTML
 */
function queuePlanHtml(pl) {
  const pill = `<span class="pill ${pl.change ? 'opened' : 'new'}" title="${pl.change ? 'Farben nicht geladen: vorher Filament wechseln' : 'Farben geladen'}">${esc(
    pl.printer)} ${queueTime(pl.start)}–${queueTime(pl.end)}${pl.change ? ' · Filament wechseln' : ''}${queueQuietText(pl)}</span>`;
  return pill + queuePvHtml(pl);
}
/**
 * PV note of a plate: share in the sun window or better start time.
 * @param {WsQueuePlan} pl
 * @returns {string} HTML
 */
function queuePvHtml(pl) {
  if (pl.pv_pct == null) return '';
  if (pl.pv_pct >= QUEUE_PV_GOOD_PCT) return ` <span class="pill new" title="Anteil des Drucks in den Sonnenstunden">${iconHtml('sun')} ${pl.pv_pct} % im PV-Fenster</span>`;
  return pl.pv_start ? ` <span class="pill" title="Dann läuft der Großteil im PV-Fenster">${iconHtml('sun')} besser ab ${queueTime(pl.pv_start)} starten</span>` : '';
}
/**
 * Buttons of an entry: send, slicer, file, material, printed, remove.
 * @param {WsQueueItem} it
 * @param {boolean} partsOn small parts switched on
 * @returns {string} HTML
 */
function queueButtonsHtml(it, partsOn) {
  return `${queueWishButtonsHtml(it)}${it.file ? queueSendButtonsHtml(it) : ''}${it.file ? `<button type="button" class="btn sm${it.printers.some((p) => queueCanSend(p, it.file))
    ? '' : ' primary'}" data-qopen="${it.id}" title="${esc(
      it.file)}">${iconHtml('play')} Im Slicer öffnen</button><button type="button" class="btn sm" data-qdl="${it.id}">${iconHtml('download')} Datei</button>` : ''}${partsOn
        ? `<button type="button" class="btn sm" data-qparts="${it.id}" title="Benötigtes Material (Kleinteile) für diesen Druck">` +
          `${iconHtml('small-parts')} Material</button>` : ''}${phintButtonHtml(it)}<button type="button" class="btn sm" data-qdone="${it.id}">✓ Gedruckt</button>` +
            (queueDeleteInOrder(it) ? '' : queueDeleteHtml(it));
}
/**
 * One button per openly shown printer that can receive the file directly – the recommended one first
 * @param {WsQueueItem} it
 * @returns {string} HTML
 */
function queueSendButtonsHtml(it) {
  const isBest = (p) => it.best && p.id === it.best.id;
  return queueShownPrinters(it).filter((p) => queueCanSend(p, it.file)).sort((a, b) => Number(isBest(b)) - Number(isBest(a)))
    .map((p) => queueSendButtonHtml(it, p)).join('');
}
/** Button that sends the file of an entry to a printer. @param {WsQueueItem} it @param {WsQueuePrinter} p @returns {string} HTML */
const queueSendButtonHtml = (it, p) => `<button type="button" class="btn sm${p.fits ? ' primary' : ''}" data-qsend="${it.id}" data-p="${p.id}">${
  iconHtml('upload')} An ${esc(p.name)} senden</button>`;
/** Wires up all queue buttons and, if applicable, opens the send dialog from the link. @param {WsQueueItem[]} queue @returns {void} */
function queueWire(queue) {
  const itemById = (id) => queue.find((x) => x.id === Number(id));
  $('#q-slicer').addEventListener('change', (e) => store.set('queueSlicer', /** @type {HTMLInputElement} */ (e.target).value));
  $('#q-up').addEventListener('change', queueUpload);
  $$('[data-qopen]').forEach((b) => b.addEventListener('click', () => queueOpenInSlicer(b.dataset.qopen)));
  $$('[data-qsend]').forEach((b) => b.addEventListener('click', () => {
    const it = itemById(b.dataset.qsend);
    queueSendDialog(it, it.printers.find((x) => x.id === Number(b.dataset.p)));
  }));
  queueSendFromHash(queue);
  $('#q-pshop')?.addEventListener('click', lockedClick(async () => { try { const r = await api('POST', 'planned/parts-shop'); toast(r.added
    ? `${r.added} auf dem Einkaufszettel` : 'Steht schon alles auf dem Einkaufszettel'); purchaseUpdateShopBadge(); } catch (e) { fail(e); } }));
  $$('[data-qparts]').forEach((b) => b.addEventListener('click', () => queuePlannedPartsDialog(Number(b.dataset.qparts))));
  $$('[data-qwish]').forEach((b) => b.addEventListener('click', () => queueWishFileDialog(itemById(b.dataset.qwish), queue)));
  queueWireOrder();
  $$('[data-qdl]').forEach((b) => b.addEventListener('click', async () => { try { const l = await api('GET', `planned/${b.dataset.qdl}/link`); location.href = l.path; } catch (e) {
    fail(e); } }));
  $$('[data-qdone]').forEach((b) => b.addEventListener('click', () => withBusy(/** @type {HTMLButtonElement} */ (b), () => queuePrinted(itemById(b.dataset.qdone)), null)));
  $$('[data-qdel]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm('Aus der Warteschlange nehmen? Das geht nicht rückgängig.')) return;
    try { await api('DELETE', `planned/${b.dataset.qdel}`); queueRender(); } catch (e) { fail(e); } })));
}
/**
 * "✓ Gedruckt": one copy less; the last one ticks the entry off. Both with a notice and "Rückgängig" (feature "undo").
 * @param {WsQueueItem} it entry as shown
 * @returns {Promise<void>}
 */
async function queuePrinted(it) {
  const more = it.qty > 1;
  const msg = more ? `Einmal gedruckt, noch ${it.qty - 1}× in der Warteschlange` : 'Als gedruckt abgehakt';
  /** Write the entry and draw the queue again. @param {object} body @returns {Promise<void>} */
  const save = async (body) => { await api('PUT', `planned/${it.id}`, body); await queueRender(); };
  try {
    if (!await queueStill(it)) return;
    await save(more ? { tick: 1 } : { done: true });
    // the window first: nothing outside an open window can be tapped, so "Rückgängig" comes after it
    if (!more) await queueOfferParts(it.id);
    if (!feat('undo')) return toast(msg);
    actionToast(msg, 'Rückgängig', async () => {
      await save(more ? { tick: -1 } : { done: false });
      toast('Rückgängig gemacht');
    });
  } catch (e) { fail(e); }
}
/** Is the entry still open with as many copies as shown? Otherwise a print would be counted twice. @param {WsQueueItem} it @returns {Promise<any>} */
function queueStill(it) {
  /** The changed number of copies for the question. */
  const lines = (/** @type {any} */ seen, /** @type {any} */ now) => (seen.qty === now.qty ? [] : [`• Noch ${now.qty}× in der Warteschlange`]);
  /** The open entry as the server has it. */
  const load = async () => (await api('GET', 'planned')).items.find((x) => x.id === it.id && !x.done);
  return formChangesTap(it, { load, lines, redraw: () => queueRender() });
}
/** The entry leaves the list with the last tick: if its parts were never booked, open the material window and wait until it is closed. @param {number} pid */
async function queueOfferParts(pid) {
  if (!maintenanceFeatOn('small_parts')) return;
  const data = await api('GET', `planned/${pid}/parts`);
  if (data.used_at || !(data.own.length || data.model?.parts.length)) return;
  if (await queuePlannedPartsDialog(pid)) await new Promise((done) => formAfterClose(() => done(true)));
}
/** Choose priority and move entry (feature "queue_order"). @returns {void} */
function queueWireOrder() {
  $$('[data-qprio]').forEach((s) => s.addEventListener('change', async () => {
    try { await api('PUT', `planned/${s.dataset.qprio}`, { priority: Number(/** @type {HTMLSelectElement} */ (s).value) }); } catch (e) { fail(e); }
    queueRender();
  }));
  $$('[data-qmove]').forEach((b) => b.addEventListener('click', () => queueMove(b.dataset.qmove, b.dataset.dir)));
}
/** Open the folded parts around an element so it can be shown and focused. @param {Element} el @returns {void} */
function queueUnfold(el) {
  for (let box = el.closest('details'); box; box = box.parentElement?.closest('details') ?? null) box.open = true;
}
/**
 * Move an entry one place up or down, then return focus to the button (keyboard).
 * @param {string|undefined} id entry
 * @param {string|undefined} dir up or down
 * @returns {Promise<void>}
 */
async function queueMove(id, dir) {
  try { await api('POST', `planned/${id}/move`, { direction: dir }); } catch (e) { fail(e); return; }
  await queueRender();
  const same = `[data-qmove="${id}"]:not([disabled])`;
  const again = /** @type {HTMLElement|null} */ (document.querySelector(`${same}[data-dir="${dir}"]`) || document.querySelector(same));
  if (!again) return;
  queueUnfold(again); // moved into the folded part of a long queue
  again.focus();
}
/**
 * Upload files one after another; a faulty file is reported, the others continue
 * @param {Event} ev change of the file field
 * @returns {Promise<void>}
 */
async function queueUpload(ev) {
  const files = [.../** @type {HTMLInputElement} */ (ev.target).files]; /** @type {HTMLInputElement} */ (ev.target).value = '';
  const here = location.hash;
  const progress = $('#q-prog');
  let added = 0;
  const rejected = [];
  for (const file of files) {
    progress.textContent = `Lädt ${file.name} …`;
    try { added += (await queueUploadFile(file)).ids.length; } catch (e) { rejected.push(`${file.name}: ${e.message}`); }
  }
  progress.textContent = '';
  if (added) toast(`${added} ${added === 1 ? 'Eintrag' : 'Einträge'} in der Warteschlange`);
  queueRerender(here);
  formShowRejected(rejected);
}
/**
 * Upload one file to the queue; server errors as Error.
 * @param {File} file
 * @param {number} [qty] count (default 1)
 * @returns {Promise<{ids: number[]}>}
 */
async function queueUploadFile(file, qty = 1) {
  const res = await fetch(`/api/planned/upload?name=${encodeURIComponent(file.name)}&qty=${Number(qty) || 1}`, { method: 'POST', body: file,
    headers: { 'Content-Type': 'application/octet-stream' } });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}
/**
 * Open in slicer: short-lived link → protocol of the slicer (bambustudio://open?file=…)
 * @param {number|string} itemId entry ID
 * @returns {Promise<void>}
 */
async function queueOpenInSlicer(itemId) {
  try {
    const link = await api('GET', `planned/${itemId}/link`);
    const slicer = QUEUE_SLICERS[inputValue('#q-slicer')] || QUEUE_SLICERS.bambustudio;
    const fileUrl = location.origin + link.path;
    if (!slicer.scheme) { location.href = fileUrl; return; }
    location.href = `${slicer.scheme}://open?file=${encodeURIComponent(fileUrl)}`;
    toast(`${slicer.name} öffnet „${link.file}“. Prüfe die Datei dort und drucke sie oder sende sie an den Drucker`);
  } catch (e) { fail(e); }
}
/**
 * "Print directly" from archive/library: the printers page queue tab with send=<entry> opens the dialog for the recommended printer right away
 * @param {WsQueueItem[]} queue
 * @returns {void}
 */
function queueSendFromHash(queue) {
  const wanted = Number(new URLSearchParams((location.hash.split('?')[1]) || '').get('send'));
  if (!wanted) return;
  history.replaceState(null, '', location.hash.replace(/[?&]send=\d+/, ''));
  const it = queue.find((x) => x.id === wanted);
  const candidates = it ? it.printers.filter((p) => queueCanSend(p, it.file)) : [];
  const printer = candidates.find((x) => it.best && x.id === it.best.id) || candidates.find((x) => x.fits) || candidates[0];
  if (printer) queueSendDialog(it, printer);
  else if (it) toast('Kein Drucker ist gerade verbunden, frei und kann diese Datei direkt bekommen. Sie wartet in der Warteschlange');
}
/**
 * Send to the printer – with safety prompt (bed clear, filament), start or upload only.
 * @param {WsQueueItem} it
 * @param {WsQueuePrinter} p
 * @param {{ job: number, after: () => void }|null} [proposal] from "next print" (next-print.js): the server checks it again
 * @returns {Promise<void>}
 */
async function queueSendDialog(it, p, proposal = null) {
  const notes = await snoteLoad(it.id, p.id);
  formOpenModal({
    title: `An ${p.name} senden`,
    body: queueSendBodyHtml(it, p, snoteHtml(notes, p.id)),
    submitLabel: 'Senden',
    /**
     * Send the file to the printer (and start) – only after the confirmations.
     * @returns {Promise<false|void>} false = window stays open
     */
    async onSubmit(d) {
      const start = d.mode !== 'upload';
      if (start && d.bed_clear !== 'on') { toast('Bestätige, dass das Druckbett frei ist'); return false; }
      if (start && d.own_risk !== 'on') { toast('Bestätige „auf eigene Gefahr“'); return false; }
      if (start && snoteBedMissing(d)) { toast('Bestätige, dass die passende Druckplatte drauf liegt'); return false; }
      const r = await api('POST', `planned/${it.id}/send`, { printer_id: p.id, start, bed_clear: d.bed_clear === 'on', own_risk: d.own_risk === 'on',
        levelling: d.levelling === 'on', timelapse: d.timelapse === 'on', suggested_job: proposal?.job });
      toast(queueSendResultText(r));
      const here = location.hash;
      setTimeout(() => (proposal ? proposal.after() : queueRerender(here)), QUEUE_RERENDER_DELAY_MS);
    },
  });
  snoteWire();
}
/**
 * Message after sending: uploaded or started, with slot assignment.
 * @param {{started: boolean, file: string, printer: string, picks?: Array<{type: string, ams: string, slot: number}>}} r
 * @returns {string}
 */
function queueSendResultText(r) {
  if (!r.started) return `${r.file} liegt auf ${r.printer}. Starte sie dort`;
  const picks = r.picks && r.picks.length ? ` (${r.picks.map((x) => `${x.type} → ${x.ams} Fach ${x.slot}`).join(', ')})` : '';
  return `${r.file} läuft auf ${r.printer} an${picks}`;
}
/**
 * Content of the send dialog: file, warnings, mode, safety prompts.
 * @param {WsQueueItem} it
 * @param {WsQueuePrinter} p
 * @param {string} [notes] HTML of the notes before a start (start-notes.js)
 * @returns {string} HTML
 */
function queueSendBodyHtml(it, p, notes = '') {
  const nozzleProblem = queueNozzleTxt(p.nozzle);
  return `<div class="info-box small" data-css="display:block"><b>${esc(it.file)}</b>${it.duration_s ? ` · ${pagesFmtDur(it.duration_s)}` : ''}<br>${queueUsedFilamentsHtml(
    it)}</div>
        ${p.missing.length ? `<div class="notice warn" data-css="margin:8px 0">⚠ Laut Layerholm ist das Filament nicht geladen, es fehlt: ${p.missing.map(queueFilamentHtml).join(
          ' ')}. Wechsle erst das Filament (oder ordne die Rolle in Layerholm richtig zu).</div>` : ''}
        ${nozzleProblem ? `<div class="notice warn" data-css="margin:8px 0">⚠ ${esc(
          nozzleProblem)}. Die Datei ist für eine andere Düse geslict. Fluss und Maße stimmen dann nicht.</div>` : ''}
        ${queueUnknownRestHtml(p)}${notes}
        <label class="field full" data-css="margin:8px 0">Was soll passieren?<select name="mode"><option value="start">Hochladen und gleich drucken</option>` +
          `<option value="upload">Nur hochladen (am Drucker starten)</option></select></label>
        <label class="check"><input type="checkbox" name="bed_clear"> Das Druckbett ist leer und vorbereitet (Platte drauf, sauber)</label>
        ${p.iface === 'bambu' ? queueBambuNoticeHtml()
        : '<p class="small muted" data-css="margin:8px 0">Der Drucker startet die Datei so, wie sie geslict ist. Layerholm ändert nichts daran. Bleib in der Nähe, bis ' +
          'die erste Schicht liegt.</p>'}
        <label class="check"><input type="checkbox" name="own_risk"> Verstanden: Starten auf eigene Gefahr</label>
        <p class="small muted">Layerholm prüft vorher, ob ${esc(
          p.name)} verbunden und frei ist. Danach erkennt Layerholm den Druck wie gewohnt, bucht ihn und zieht ihn in der Warteschlange ab.</p>`;
}
/** Rolls whose rest is unknown, one sentence each. @param {WsQueuePrinter} p @returns {string} HTML */
const queueUnknownRestHtml = (p) => (p.rest_unchecked ? [REST_UNCHECKED]
  : (p.unweighed || []).map((label) => `${esc(label)}: Den Rest kennt die App nicht. Ob er reicht, ist offen.`))
  .map((text) => `<div class="notice warn" data-css="margin:8px 0">${iconHtml('balance')} ${text}</div>`).join('');
/**
 * Warning and extra options when sending to Bambu printers.
 * @returns {string} HTML
 */
function queueBambuNoticeHtml() {
  return `<div class="notice warn" data-css="margin:8px 0">⚠ <b>Auf eigene Gefahr:</b> Bambu dokumentiert das Starten über das Heimnetz nicht offiziell. Layerholm
    lädt die Datei übers Heimnetz auf die SD-Karte und startet sie mit der Platte aus der Datei. Die Filamente ordnet Layerholm den AMS-Fächern nach Material und Farbe zu.
    Fehlt eins, startet Layerholm nicht. Bei Druckern mit zwei Düsen nur hochladen. Bleib in der Nähe, bis die erste Schicht liegt.</div>
          <label class="check"><input type="checkbox" name="levelling" checked> Bett vorher vermessen</label>
          <label class="check"><input type="checkbox" name="timelapse"> Zeitraffer am Drucker aufnehmen</label>`;
}

/**
 * Required material for a queue entry: bill of materials of the model (view only, changes are made in the
 * library) and own parts for exactly this print – per print, the app calculates with the quantity of the entry
 * @param {number} pid queue entry
 * @returns {Promise<boolean>} false = the window could not load
 */
async function queuePlannedPartsDialog(pid) {
  let data, parts;
  try { [data, parts] = await Promise.all([api('GET', `planned/${pid}/parts`), api('GET', 'parts')]); } catch (e) {
    fail(e);
    return false;
  }
  const ctx = { pid, data, parts, rows: data.own.map((x) => ({ part_id: x.part_id, qty: x.qty })), drawn: queuePartsPlain(data.own) };
  ctx.draw = () => queuePartsDrawOwn(ctx);
  formOpenModal({ title: `Material: ${data.name}`, submitLabel: 'Speichern',
    body: queuePartsBodyHtml(ctx),
    /** Save the material list of the job. @returns {Promise<boolean|void>} */
    async onSubmit() {
      if (!await queuePartsSave(ctx)) return false;
      toast('Material gespeichert');
      queueRender();
    } });
  ctx.draw();
  $('#pp-add')?.addEventListener('click', () => queuePartsAddRow(ctx));
  $('#pp-new').addEventListener('click', () => queuePartsNewForm(ctx));
  $('#pp-use')?.addEventListener('click', lockedClick(() => queuePartsUse(ctx)));
  return true;
}
/**
 * ✓ enough / ✗ missing n – calculated for all prints of the entry
 * @param {WsPartsCtx} ctx
 * @param {{part_id: number, qty: number}} row
 * @returns {string} HTML
 */
function queuePartsStockHtml(ctx, row) {
  const stock = (ctx.parts.items.find((p) => p.id === row.part_id) || {}).stock ?? 0;
  const need = row.qty * ctx.data.times;
  const enough = stock >= need;
  return `<span class="small ${enough ? 'good-txt' : 'bad-txt'}">${enough ? '✓' : `✗ fehlt ${fmtNum(need - stock, 0)}`}</span>`;
}
/**
 * Content of the material dialog: note, model bill of materials, own parts, buttons.
 * @param {WsPartsCtx} ctx
 * @returns {string} HTML
 */
function queuePartsBodyHtml(ctx) {
  const { data, parts } = ctx;
  return `<p class="small muted" data-css="margin-top:0">Mengen <b>je Druck</b>. ${data.printed} gedruckt + ${data.open} offen = <b>${data.times}</b> ${
    plural(data.times, 'Druck', 'Drucke')}, damit rechnet die App.</p>
      ${data.model ? queuePartsModelHtml(ctx) : ''}
      <div class="section-title"><span>${data.model ? 'Zusätzlich für diesen Druck' : 'Benötigt für diesen Druck'}</span></div>
      <div id="pp-own"></div>
      <div class="btn-row" data-css="margin-top:6px">${parts.items.length
        ? '<button type="button" class="btn sm" id="pp-add">＋ Teil</button>' : ''}<button type="button" class="btn sm" id="pp-new">＋ Neues Kleinteil anlegen …</button>
        </div>${(data.model && data.model.parts.length) || data.own.length ? queuePartsUseHtml(data) : ''}`;
}
/**
 * Booking block: for how many prints. After a booking the field starts empty, so nothing is counted twice.
 * @param {WsPartsCtx['data']} data
 * @returns {string} HTML
 */
function queuePartsUseHtml(data) {
  const booked = data.used_at ? `<p class="small warn-txt" data-css="margin:8px 0 0">Am ${fmtDateTime(data.used_at)} schon abgebucht. Trag ein, für wie viele Drucke ` +
    'du noch abbuchen willst.</p>' : '';
  return `${booked}<div class="row" data-css="gap:6px;align-items:end;margin-top:8px"><label class="field">Abbuchen für Drucke<input id="pp-times" inputmode="numeric" value="${
    data.used_at ? '' : data.times}" data-css="width:6em"></label><button type="button" class="btn sm" id="pp-use">Verbrauch abbuchen</button></div>`;
}
/**
 * Bill of materials of the model (view only).
 * @param {WsPartsCtx} ctx
 * @returns {string} HTML
 */
function queuePartsModelHtml(ctx) {
  const model = ctx.data.model;
  return `<div class="section-title"><span>Aus dem Modell „${esc(model.name)}“</span></div>
        <div class="card card-pad small" data-css="margin-bottom:8px">${model.parts.length ? model.parts.map((x) => `<div>${fmtNum(x.qty, x.qty % 1 ? 1 : 0)} × ${esc(
          x.name)} ${queuePartsStockHtml(ctx, x)}</div>`).join('') : '<span class="muted">Keine Stückliste hinterlegt.</span>'}
        <div class="muted" data-css="margin-top:4px">Ändern in der Modell-Bibliothek (Modell öffnen › Benötigtes Material). Die Änderung gilt für jeden Druck dieses
          Modells.</div></div>`;
}
/** Draws the own parts and wires up selection, quantity and removal. @param {WsPartsCtx} ctx @returns {void} */
function queuePartsDrawOwn(ctx) {
  const { rows } = ctx;
  $('#pp-own').innerHTML = rows.length ? rows.map((r, i) => queuePartsOwnRowHtml(ctx, r, i)).join('') : '<div class="small muted">Noch keine eigenen Teile.</div>';
  /** @type {HTMLInputElement[]} */ ($$('#modal [data-pp]')).forEach((s) => s.addEventListener('change', () => { rows[Number(s.dataset.pp)].part_id = Number(s.value);
    ctx.draw(); }));
  /** @type {HTMLInputElement[]} */ ($$('#modal [data-ppq]')).forEach((s) => s.addEventListener('change', () => { rows[Number(s.dataset.ppq)].qty =
    /** @type {any} */ (typedNumber(s.value) ?? 1);
    ctx.draw(); }));
  $$('#modal [data-ppdel]').forEach((s) => s.addEventListener('click', () => {
    rows.splice(Number(s.dataset.ppdel), 1);
    ctx.draw();
  }));
}
/**
 * Row of an own part: selection, quantity, stock, removal.
 * @param {WsPartsCtx} ctx
 * @param {{part_id: number, qty: number}} r
 * @param {number} i Index in ctx.rows
 * @returns {string} HTML
 */
function queuePartsOwnRowHtml(ctx, r, i) {
  return `<div class="row" data-css="gap:6px;align-items:center;margin-bottom:6px">
        <select data-pp="${i}" data-css="flex:1;min-width:0">${ctx.parts.items.map((p) => `<option value="${p.id}"${p.id === r.part_id ? ' selected' : ''}>${esc(p.name)} (${fmtNum(
          p.stock, 0)} ${esc(p.unit)} da)</option>`).join('')}</select>
        <input data-ppq="${i}" inputmode="decimal" value="${esc(numberText(r.qty))}" data-css="width:4.5em" aria-label="Menge je Druck">
        ${queuePartsStockHtml(ctx, r)}<button type="button" class="icon-btn" data-ppdel="${i}" aria-label="Entfernen">${ICON.trash}</button></div>`;
}
/** New row with the first part not yet used @param {WsPartsCtx} ctx @returns {void} */
function queuePartsAddRow(ctx) {
  const used = new Set(ctx.rows.map((r) => r.part_id));
  const part = ctx.parts.items.find((x) => !used.has(x.id)) || ctx.parts.items[0];
  ctx.rows.push({ part_id: part.id, qty: 1 });
  ctx.draw();
}
/** Create a new small part right here (stock 0 – then it is missing and can go on the shopping list) @param {WsPartsCtx} ctx @returns {void} */
function queuePartsNewForm(ctx) {
  const box = document.createElement('div');
  box.className = 'row';
  box.style.cssText = 'gap:6px;margin-top:6px';
  box.innerHTML = '<input id="pp-nname" placeholder="z. B. Magnet 6 × 3 mm" data-css="flex:1"><input id="pp-nstock" inputmode="decimal" placeholder="Bestand" ' +
    'data-css="width:5.5em"><button type="button" class="btn sm primary" id="pp-nok">Anlegen</button>';
  $('#pp-own').after(box); $('#pp-nname').focus();
  $('#pp-nok').addEventListener('click', lockedClick(async () => {
    const name = inputValue('#pp-nname').trim(); if (!name) {
      toast('Name fehlt');
      return;
    }
    try {
      const part = await api('POST', 'parts', { name, stock: typedNumber(inputValue('#pp-nstock')) });
      ctx.parts.items.push(part);
      ctx.rows.push({ part_id: part.id, qty: 1 });
      box.remove();
      ctx.draw();
    } catch (e) { fail(e); }
  }));
}
/** A parts list as the window edits it. @param {Array<{part_id: number, qty: number}>} list @returns {Array<{part_id: number, qty: number}>} */
const queuePartsPlain = (list) => list.map((x) => ({ part_id: x.part_id, qty: x.qty }));
/** Were the own parts changed in the window? @param {WsPartsCtx} ctx @returns {boolean} */
const queuePartsChanged = (ctx) => JSON.stringify(queuePartsPlain(ctx.rows)) !== JSON.stringify(ctx.drawn);
/** Store the own parts; asks if the list was changed elsewhere. @param {WsPartsCtx} ctx @returns {Promise<boolean>} false = stay */
async function queuePartsSave(ctx) {
  if (!queuePartsChanged(ctx)) return true;
  /** The value as the server holds it now. */
  const load = async () => queuePartsPlain((await api('GET', `planned/${ctx.pid}/parts`)).own);
  if (!await formChangesList(queuePartsPlain(ctx.rows), { page: ctx.drawn, stored: ctx.drawn }, load, 'Die Materialliste')) return false;
  await api('PUT', `planned/${ctx.pid}/parts`, { items: ctx.rows });
  ctx.drawn = queuePartsPlain(ctx.rows);
  return true;
}
/** Saves the parts and books the consumption for all prints of the entry. @param {WsPartsCtx} ctx @returns {Promise<void>} */
async function queuePartsUse(ctx) {
  const { pid, data } = ctx;
  const times = typedNumber(inputValue('#pp-times'));
  if (!(Number(times) >= 1)) { toast('Gib ein, für wie viele Drucke du abbuchen willst'); return; }
  if (!confirm(`Material für ${times}× „${data.name}“ vom Kleinteile-Bestand abbuchen?`)) return;
  /** Save parts, book consumption, close window. @returns {Promise<false|void>} false = cancelled, nothing booked */
  const debit = async () => {
    const close = formOwnWindow();
    if (queuePartsChanged(ctx) && !await queuePartsSave(ctx)) return false;
    await queuePartsUseOnce(pid, Number(times));
    toast('Abgebucht');
    close();
    queueRender();
  };
  const btn = buttonEl('#pp-use');
  if (btn) await withBusy(btn, debit, '…', { staysBlocked: true }); // no double click
  else await debit().catch(fail);
}
/**
 * Already booked once? The server asks – only book a second time after confirmation
 * @param {number} pid queue entry
 * @param {number} times prints to book for
 * @returns {Promise<void>}
 */
async function queuePartsUseOnce(pid, times) {
  try { await api('POST', `planned/${pid}/parts-use`, { times }); return; } catch (e) {
    if (e.reason !== 'already_booked' || !confirm(e.message)) throw e;
  }
  await api('POST', `planned/${pid}/parts-use`, { again: true, times });
}
// own page of the queue: sits in the printers tab
ROUTES.queue = (params) => routerToPrinterTab('queue')(params);
