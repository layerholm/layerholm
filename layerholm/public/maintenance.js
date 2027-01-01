'use strict';
/* Layerholm – maintenance per printer: tasks with intervals by print hours or days, due work,
   maintenance log and required small parts (maintenance page).
   At the top the data types for maintenance, print archive, queue and order suggestion (Ws… = workshop). */
// Prefix: maintenance – global names of this file are called maintenance… or MAINTENANCE_… (tools/global-names.mjs checks this)

/**
 * Small part from Stock › Small parts (GET parts)
 * @typedef {object} WsPart
 * @property {number} id
 * @property {string} name
 * @property {number} stock stock
 * @property {string} unit unit, e.g. „Stk“
 * @property {number|null} [min] minimum stock
 */
/**
 * Maintenance task of a printer (from GET maintenance)
 * @typedef {object} WsMaintTask
 * @property {number} [id] missing when creating
 * @property {string} [title]
 * @property {number|null} [every_hours]
 * @property {number|null} [every_kg]
 * @property {number|null} [every_prints]
 * @property {number|null} [every_days]
 * @property {boolean} [due] due
 * @property {boolean} [soon] due soon
 * @property {number} [frac] progress towards the due date (1 = due)
 * @property {Array<{unit: string, left: number}>} [left] remainder per interval (h, kg, n, days)
 * @property {string} [hms_due] printer message that makes the task due
 * @property {string} [hms_at]
 * @property {string} [last_done_at]
 * @property {number} [done_id] latest log entry of the task
 * @property {boolean} [never_done] no entry in the log yet
 * @property {string} [today] today in the time zone of the app, the latest day of „Erledigt“
 * @property {string} [notes]
 * @property {string} [link] own instructions
 * @property {WsPart} [part] assigned spare part
 * @property {number} [part_id]
 * @property {number} [part_qty] quantity per maintenance
 * @property {'maker'|'guide'|'own'} [source] where the intervals come from
 * @property {{name: string, url: string, note?: string, every: Object<string, number|null>|null}|null} [maker] what the printer maker says
 */
/**
 * Done entry in the maintenance log
 * @typedef {object} WsMaintLog
 * @property {number} id
 * @property {string} title
 * @property {string} done_at
 * @property {number|null} [hours]
 * @property {number|null} [kg]
 * @property {string} [note]
 * @property {number} [cost]
 */
/**
 * Entry per printer from GET maintenance
 * @typedef {object} WsMaintPrinter
 * @property {{id: number, name: string, model?: string}} printer
 * @property {number} hours print hours
 * @property {number} kg
 * @property {number} prints
 * @property {number} due number of due tasks
 * @property {number} [cost] maintenance cost
 * @property {WsMaintTask[]} tasks
 * @property {WsMaintLog[]} log
 */
/**
 * Model in the print archive (GET archive)
 * @typedef {object} WsArchGroup
 * @property {string} name
 * @property {string[]} projects
 * @property {number} count how often printed
 * @property {number} ok of which successful
 * @property {number} [unrated] outcome still open
 * @property {number} [marked] test prints and aborted on purpose
 * @property {string} last last printed
 * @property {number|null} [avg_g]
 * @property {number|null} [avg_cost]
 * @property {number} [avg_s]
 * @property {number} [thumb_id]
 * @property {string} [file] archived file
 * @property {number} [last_id] archive ID: print ID of the newest print (download: archive/download?id=)
 * @property {boolean} [sliced] fully sliced (printable)
 */
/**
 * Filament of a print file
 * @typedef {object} WsQueueFilament
 * @property {string} [type] Material
 * @property {string} [color] color code
 * @property {number} [used_g]
 * @property {boolean} [later] (when removing) is needed again later
 */
/**
 * Replacement spool from stock
 * @typedef {object} WsQueueSpare
 * @property {string} label
 * @property {string} [location]
 * @property {number|null} [remaining_g]
 * @property {boolean} [same] same colour (otherwise similar)
 * @property {boolean} [in_ams] already in the AMS
 */
/**
 * Step „Rolle tauschen“
 * @typedef {object} WsQueueSwap
 * @property {WsQueueFilament} need required filament
 * @property {{label: string, location?: string, rest?: number|null}|null} [take] spool from stock
 * @property {{ams: string, slot?: number, out?: WsQueueFilament|null}|null} [into] target slot and what has to come out for it
 * @property {string[]} [no_code] spools that have no colour code and no known colour name
 */
/**
 * Printer for a queue entry (GET queue/fit)
 * @typedef {object} WsQueuePrinter
 * @property {boolean} [silent] connected, but the printer sends nothing (Bambu, wrong serial number)
 * @property {number} id
 * @property {string} name
 * @property {string} iface interface: bambu, moonraker, octoprint, prusalink …
 * @property {string[]} [send_ext] file extensions the printer receives directly (lib/printers/printer-types.js; empty = sending does not work for this type)
 * @property {boolean} connected
 * @property {boolean} busy
 * @property {boolean} [running] printing this file right now
 * @property {number|null} [progress] percent
 * @property {boolean} fits all filament loaded
 * @property {boolean} [paused]
 * @property {boolean} [fault] the printer reports an error
 * @property {boolean} [unknown] no report from the printer and nothing fitting entered
 * @property {WsQueueFilament[]} missing
 * @property {{ok: boolean, need: number, have: number[]}|null} [nozzle] nozzle check
 * @property {Array<{label: string, need_g: number, rem_g: number, spare?: WsQueueSpare|null}>} [short] spool is not enough
 * @property {string[]} [unweighed] rolls the print would take whose rest is unknown
 * @property {Array<{type: string, ams: string, slot: number, need_g: number, rem_g: number|null, short: boolean}>} [slots] AMS slots a start from the app uses
 * @property {boolean} [rest_unchecked] the check whether the rolls are enough failed
 * @property {WsQueueSwap[]} [swap]
 * @property {{reason: string, by: string, at: string}|null} [locked] locked by a person (function „printer_lock“)
 */
/**
 * Schedule of one plate
 * @typedef {object} WsQueuePlan
 * @property {string} printer printer name
 * @property {string} start ISO time
 * @property {string} end ISO time
 * @property {boolean} [change] change filament beforehand
 * @property {boolean} [quiet_shift] postponed after the quiet period
 * @property {boolean} [quiet_run] runs into a quiet period
 * @property {number|null} [pv_pct] share within the PV window
 * @property {string} [pv_start] better start for the PV window
 */
/**
 * Entry of the queue (GET queue/fit)
 * @typedef {object} WsQueueItem
 * @property {number} id
 * @property {string} name
 * @property {number} qty
 * @property {number} [priority] 0 normal, 1 high, 2 urgent (function „queue_order“)
 * @property {number} [duration_s]
 * @property {string} [file]
 * @property {WsQueueFilament[]} filaments
 * @property {Array<{pct: number, text: string}>} [hints] hints at x % progress (function „print_hints“)
 * @property {WsQueuePrinter[]} printers
 * @property {{id: number, name: string, why: string}|null} [best] recommended printer
 * @property {{id: number, name: string, active: boolean, note: string, gone?: boolean}|null} [pinned] printer a person fixed the entry to
 * @property {WsQueuePlan[]} [plan]
 * @property {{id: number, link: string|null, withdrawn?: boolean}|null} [wish] print wish the entry belongs to (feature "wishes")
 */
/**
 * Response of GET planned/parts-needs
 * @typedef {object} WsPartNeeds
 * @property {Array<{name: string, unit?: string, need: number, stock: number, missing: number}>} needs total over all entries
 * @property {Object<string, Array<{name: string, qty: number, ok: boolean}>>} items parts per entry ID
 */
/**
 * Filament demand from GET planned
 * @typedef {object} WsFilamentNeeds
 * @property {Array<{label: string, color_hex?: string, need_g: number, have_g: number, missing_g: number, unknown_rest?: string[], no_code?: string[]}>} [needs]
 */
/**
 * State of the dialog „Material“ of a queue entry
 * @typedef {object} WsPartsCtx
 * @property {number} pid entry of the queue
 * @property {{name: string, times: number, printed: number, open: number,
 *   used_at?: string|null, model?: {name: string, parts: Array<{part_id: number, name: string, qty: number}>}|null, own: Array<{part_id: number, qty:
 * number}>}} data response of planned/:id/parts
 * @property {{items: WsPart[]}} parts all small parts
 * @property {Array<{part_id: number, qty: number}>} rows own parts (being edited)
 * @property {Array<{part_id: number, qty: number}>} drawn own parts as the server held them
 * @property {function(): void} [draw] redraws the own parts
 */
/**
 * Previous purchase of a variety
 * @typedef {object} WsOrderSupplier
 * @property {string} shop
 * @property {number} last_price
 * @property {number} min_price
 * @property {string} last_date
 */
/**
 * Row in the order suggestion (GET order/suggest)
 * @typedef {object} WsOrderItem
 * @property {string} key names the variety, for „Nicht mehr bestellen“
 * @property {string} [manufacturer]
 * @property {string} [material]
 * @property {string} [color]
 * @property {string} [color_hex]
 * @property {number} need suggested count
 * @property {string[]} reasons
 * @property {WsOrderSupplier[]} suppliers
 * @property {WsOrderSupplier|null} [best] shop with the best last price
 */

/**
 * Query feature switches; without feat() (e.g. very early while loading) everything counts as switched on
 * @param {string} name name of the function
 * @returns {boolean}
 */
const maintenanceFeatOn = (name) => feat(name);

/* ================= Maintenance ================= */
const MAINTENANCE_UNKNOWN_MODEL = 'BOX'; // preview image when the printer has no model entered
const maintenanceUi = store.get('maintUi', { printer: null });
/**
 * Quantity with a readable unit: hours, kg, prints or days.
 * @param {string} unit h, kg, n or days
 * @param {number} v
 * @returns {string}
 */
const maintenanceUnitAmt = (unit, v) => {
  if (unit === 'h') return `${fmtNum(v, 0)} h`;
  if (unit === 'kg') return fmtKg(v);
  if (unit === 'n') return `${v} ${v === 1 ? 'Druck' : 'Drucke'}`;
  return `${v} ${v === 1 ? 'Tag' : 'Tage'}`;
};
/** Remainder per interval, e.g. "20 h left · 3 days over". @param {WsMaintTask} t @returns {string} */
const maintenanceLeftTxt = (t) => t.left.map((l) => (l.left <= 0 ? `${maintenanceUnitAmt(l.unit, -l.left)} drüber` : `noch ${maintenanceUnitAmt(l.unit, l.left)}`)).join(' · ');
/**
 * Manufacturers' help pages per printer model – searched with a normal web search on the respective site
 * @param {string|null|undefined} model printer model
 * @returns {Array<(string|null)>} [domain or null, name of the help page]
 */
const MAINTENANCE_HELP_SITE = (model) => {
  const m = String(model || '').toUpperCase();
  if (/^(A1M|A1|A2L|P1P|P1S|P2S|X1C|X1E|X2D|H2S|H2D|H2C|H3C|P3C)$/.test(m)) return ['wiki.bambulab.com', 'Bambu-Wiki'];
  if (/^(MK4|MK3|MINI|XL|CORE1)$/.test(m)) return ['help.prusa3d.com', 'Prusa Knowledge Base'];
  if (/^(K1|K2|K2PLUS|K2PRO|ENDER)$/.test(m)) return ['wiki.creality.com', 'Creality-Wiki'];
  if (/^(PRO2|PRO2PLUS)$/.test(m)) return ['support.raise3d.com', 'Raise3D Support'];
  if (m === 'VORON') return ['docs.vorondesign.com', 'Voron-Doku'];
  return [null, ''];
};
/**
 * Words of the search link: the help page of the maker by name, without one a search in the web.
 * @param {string|null|undefined} model
 * @returns {string}
 */
const maintenanceSearchLabel = (model) => (MAINTENANCE_HELP_SITE(model)[1] ? `In ${MAINTENANCE_HELP_SITE(model)[1]} suchen` : 'Im Web suchen');
/**
 * Web search for the task on the manufacturer's help page.
 * @param {string|null|undefined} model printer model
 * @param {string} title task
 * @returns {string} URL
 */
const maintenanceHelpUrl = (model, title) => {
  const [site] = MAINTENANCE_HELP_SITE(model);
  return `https://duckduckgo.com/?q=${encodeURIComponent(`${site
  ? `site:${site} ` : '3D-Drucker '}${title}`)}`; };
/** Notice after taking over suggestions. @param {number} n @returns {string} */
const maintenanceAddedText = (n) => `${n} ${plural(n, 'Aufgabe übernommen. Passe das Intervall', 'Aufgaben übernommen. Passe die Intervalle')} bei Bedarf an`;
/** Intervals of the task as text, e.g. "every 200 print hours or every 90 days". @param {WsMaintTask} t @returns {string} */
const maintenanceEveryTxt = (t) => [t.every_hours ? plural(Math.round(t.every_hours),
    'jede Druckstunde', `alle ${fmtNum(t.every_hours, 0)} Druckstunden`) : '', t.every_kg ? `alle ${fmtNum(t.every_kg, 1)} kg` : '',
  t.every_prints ? plural(t.every_prints, 'jeden Druck', `alle ${t.every_prints} Drucke`) : '',
  t.every_days ? plural(t.every_days, 'jeden Tag', `alle ${t.every_days} Tage`) : ''].filter(Boolean).join(' oder ');
/**
 * Traffic light of a task: due / due soon / fine
 * @param {WsMaintTask} t
 * @returns {string} bad, warn or ok
 */
const maintenanceLevel = (t) => (t.due ? 'bad' : t.soon ? 'warn' : 'ok');
/**
 * Text class matching the traffic light of a task.
 * @param {WsMaintTask} t
 * @returns {string} CSS class
 */
const maintenanceTextClass = (t) => (t.due ? 'bad-txt' : t.soon ? 'warn-txt' : 'muted');

let maintenancePartsCache = null;
/** "Maintenance" page: tasks and log of the chosen printer. @returns {Promise<void>} */
async function renderMaintenance(qs) {
  routerSetTitle('Wartung');
  maintenancePartsCache = null;
  let all;
  try { all = await api('GET', 'maintenance'); } catch (e) {
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  if (!all.length) { view.innerHTML = `<div class="empty">Kein Drucker angelegt. ${byRole('Lege', 'Ein Admin legt')} unter
    <a href="#settings?g=printer&amp;f=prn-add">${terms('Einstellungen › Drucker & Mehrfarb-Einheiten')}</a> einen an.</div>`; return; }
  // link to one task (#maintenance?task=…): show its printer
  const task = Number(qs?.get('task')), linked = task ? all.find((x) => x.tasks.some((t) => t.id === task)) : null;
  if (linked) maintenanceUi.printer = linked.printer.id;
  if (!all.some((x) => x.printer.id === maintenanceUi.printer)) maintenanceUi.printer = all[0].printer.id; // the server leaves the empty record out
  const cur = all.find((x) => x.printer.id === maintenanceUi.printer);
  const dueAll = all.reduce((n, x) => n + x.due, 0);
  routerSetTopinfo(dueAll ? `${dueAll} fällig` : 'alles erledigt');
  view.innerHTML = maintenancePageHtml(all, cur);
  maintenanceWire(cur);
}
/**
 * Whole maintenance page for the chosen printer: header, tasks, buttons, log.
 * @param {WsMaintPrinter[]} all
 * @param {WsMaintPrinter} cur chosen printer
 * @returns {string} HTML
 */
function maintenancePageHtml(all, cur) {
  return `
    ${all.length > 1 ? maintenancePrinterChipsHtml(all, cur) : ''}
    <div class="card card-pad" data-css="display:flex;gap:12px;align-items:center;margin-bottom:10px">
      <div data-css="width:64px;flex:none">${settingsPrinterPreviewSvg(cur.printer.model || MAINTENANCE_UNKNOWN_MODEL)}</div>
      <div class="grow"><b>${esc(cur.printer.name)}</b><div class="muted small">${countText(cur.hours, 1, 'Druckstunde', 'Druckstunden')} · ${fmtKg(
        cur.kg)} · ${counted(cur.prints, 'Druck', 'Drucke')} erfasst · ${
          counted(cur.tasks.length, 'Aufgabe', 'Aufgaben')}${cur.due ? ` · <span class="bad-txt">${cur.due} fällig</span>` : ''}${cur.cost
          ? ` · Wartungskosten ${fmtEur(cur.cost)}` : ''}</div></div>
    </div>
    ${cur.tasks.length ? `<div class="card">${cur.tasks.map((t) => maintenanceTaskHtml(t, cur.printer.model)).join('')}</div>`
    : `<div class="card card-pad"><p data-css="margin-top:0"><b>Noch keine Wartungsaufgaben.</b></p><p class="muted small">Übernimm die Vorschläge für den ${esc(cur.printer.model
      || 'Drucker')} (Richtwerte: prüfe sie im Handbuch und passe sie an) oder lege eigene an.</p></div>`}
    <div class="btn-row" data-css="margin-top:10px;flex-wrap:wrap">
      <button type="button" class="btn" id="m-add">+ Aufgabe</button>
      <button type="button" class="btn" id="m-sugg">${iconHtml('bulb')} Vorschläge für ${esc(cur.printer.model || 'diesen Drucker')}</button>
    </div>
    ${cur.log.length ? maintenanceLogHtml(cur.log) : ''}
    <p class="small muted" data-css="margin:10px 2px 0">Druckstunden, kg und Drucke zählen aus den erfassten Drucken dieses Druckers. Meldet ein Bambu-Drucker etwas
      Wartungsartiges (z. B. schmieren, Düse verstopft), wird die passende Aufgabe sofort fällig. Ist etwas fällig, schickt die App einmal eine Benachrichtigung (${
        byRole('abschaltbar unter', 'ein Admin schaltet sie ab unter')}
      <a href="#settings?g=notify&amp;f=nf-form">Einstellungen › Benachrichtigungen &amp; E-Mail</a>).</p>`;
}
/**
 * Chips to switch between printers, with the number of due tasks.
 * @param {WsMaintPrinter[]} all
 * @param {WsMaintPrinter} cur chosen printer
 * @returns {string} HTML
 */
function maintenancePrinterChipsHtml(all, cur) {
  const grid = all.length >= AMS_PR_GRID_FROM ? ' pr-grid' : '';
  return `<div class="chips${grid}" data-css="margin-bottom:10px">${all.map((x) => `<button type="button" class="chip${x.printer.id === cur.printer.id
    ? ' on' : ''}" data-mp="${x.printer.id}">${esc(x.printer.name)}${x.due ? `<small class="bad-txt">${x.due} fällig</small>` : ''}</button>`).join('')}</div>`;
}
/**
 * One task with intervals, progress, messages, link, spare part and buttons.
 * @param {WsMaintTask} t
 * @param {string|undefined} model printer model (for the help search)
 * @returns {string} HTML
 */
function maintenanceTaskHtml(t, model) {
  return `
      <div class="item">
        <span class="grow"><b>${esc(t.title)}</b>
          <div class="line2">${maintenanceEveryTxt(t)}${maintenanceSourceTxt(t)} · <span class="${maintenanceTextClass(t)}">${maintenanceLeftTxt(t)}</span></div>
          ${maintenanceBarHtml(t)}
          ${t.hms_due ? `<div class="line2 small bad-txt">⚠ Drucker meldet (${fmtDate(t.hms_at)}): ${esc(t.hms_due)}</div>` : ''}
          <div class="line2 small muted">${t.never_done || !t.last_done_at ? 'noch nie erledigt' : `zuletzt ${fmtDate(t.last_done_at)}`}${t.notes ? ` · ${esc(t.notes)}` : ''}</div>
          ${maintenanceMakerHtml(t)}
          ${feat('maintenance_links') ? maintenanceLinkHtml(t, model) : ''}
          ${feat('spare_parts') && t.part ? maintenancePartHtml(t) : ''}</span>
        <button type="button" class="btn sm${t.due ? ' primary' : ''}" data-mdone="${t.id}">✓ Erledigt</button>
        <button type="button" class="icon-btn" data-medit="${t.id}" aria-label="Bearbeiten">${ICON.edit}</button>
      </div>`;
}
/** Says behind the interval whether it is the maker's value or only the app's guide value. @param {WsMaintTask} t @returns {string} */
const maintenanceSourceTxt = (t) => ({ maker: ` (laut ${esc(t.maker?.name)})`, guide: ' (Richtwert)', own: '' })[t.source || 'own'];
/**
 * What the maker says: its value with a button to take it over (nothing changes by itself), and its note.
 * @param {WsMaintTask} t
 * @returns {string} HTML
 */
function maintenanceMakerHtml(t) {
  const maker = t.maker;
  if (!maker) return '';
  const offer = maker.every && t.source !== 'maker' ? `<div class="line2 small">${esc(maker.name)} nennt: ${maintenanceEveryTxt(maker.every)}.
    <button type="button" class="linkbtn" data-madopt="${t.id}">Übernehmen</button></div>` : '';
  return offer + (maker.note ? `<div class="line2 small muted">${esc(maker.note)}</div>` : '');
}
/**
 * Progress towards the due date (frac 1 = due), at most full width
 * @param {WsMaintTask} t
 * @returns {string} HTML
 */
const maintenanceBarHtml = (t) => `<div class="mt-bar"><i class="${maintenanceLevel(t)}" data-css="width:${Math.min(100, Math.round(t.frac * 100))}%"></i></div>`;
/**
 * Own instructions, otherwise the maker's article, otherwise a search on the manufacturer's help page
 * @param {WsMaintTask} t
 * @param {string|undefined} model printer model
 * @returns {string} HTML
 */
function maintenanceLinkHtml(t, model) {
  const url = t.link || t.maker?.url;
  const link = url
    ? `<a data-tap href="${esc(url)}" target="_blank" rel="noopener">${iconHtml('guide')} ${t.link ? 'Anleitung' : `Anleitung von ${esc(t.maker.name)} (englisch)`}</a>`
    : `<a data-tap href="${esc(maintenanceHelpUrl(model, t.title))}" target="_blank" rel="noopener">${iconHtml('search')} ${esc(maintenanceSearchLabel(model))}</a>`;
  return `<div class="line2 small">${link}</div>`;
}
/**
 * Stock of the assigned spare part; if it is missing, with a "to the shopping list" button.
 * @param {WsMaintTask} t
 * @returns {string} HTML
 */
function maintenancePartHtml(t) {
  const part = t.part;
  const missing = part.stock < (t.part_qty || 1);
  const textClass = missing ? 'bad-txt' : part.min != null && part.stock <= part.min ? 'warn-txt' : 'muted';
  return `<div class="line2 small ${textClass}">${iconHtml('nozzle')} ${esc(part.name)}: ${fmtNum(part.stock, 0)} ${esc(part.unit)} auf Lager${missing
    ? `, fehlt! <button type="button" class="linkbtn" data-mshop="${part.id}">auf den Einkaufszettel</button>` : ''}</div>`;
}
/**
 * List of completed maintenance with a delete button.
 * @param {WsMaintLog[]} log
 * @returns {string} HTML
 */
function maintenanceLogHtml(log) {
  return `<div class="section-title"><span>Erledigt</span><span>${log.length}</span></div>
      <div class="card">${log.map((l) => `<div class="item"><span class="grow">${esc(l.title)}<div class="line2">${fmtDate(l.done_at)}${l.hours != null ? ` · bei ${fmtNum(l.hours,
        0)} h` : ''}${l.kg != null ? ` · ${fmtKg(l.kg)}` : ''}${l.note ? ` · ${esc(l.note)}` : ''}</div></span>${l.cost ? `<span>${fmtEur(l.cost)}</span>` : ''}
        <button type="button" class="icon-btn" data-mldel="${l.id}" aria-label="Eintrag löschen">${ICON.trash}</button></div>`).join('')}</div>`;
}
/**
 * Connects printer chips, Done, Edit, Create, suggestions and log.
 * @param {WsMaintPrinter} cur chosen printer
 * @returns {void}
 */
function maintenanceWire(cur) {
  const taskById = (id) => cur.tasks.find((t) => t.id === Number(id));
  $$('[data-mp]').forEach((b) => b.addEventListener('click', () => { maintenanceUi.printer = Number(b.dataset.mp); store.set('maintUi', maintenanceUi); renderMaintenance(); }));
  $$('[data-mdone]').forEach((b) => b.addEventListener('click', () => maintenanceDoneDialog(taskById(b.dataset.mdone))));
  $$('[data-medit]').forEach((b) => b.addEventListener('click', async () => { await maintenanceLoadParts(); maintenanceEditDialog(taskById(b.dataset.medit), cur.printer.id); }));
  $('#m-add').addEventListener('click', async () => { await maintenanceLoadParts(); maintenanceEditDialog({}, cur.printer.id); });
  $$('[data-madopt]').forEach((b) => b.addEventListener('click', lockedClick(() => maintenanceAdopt(taskById(b.dataset.madopt)))));
  $$('[data-mshop]').forEach((b) => b.addEventListener('click', lockedClick(async () => { try {
    await api('POST', `parts/${b.dataset.mshop}/shop`);
    toast('Auf den Einkaufszettel gesetzt');
    purchaseUpdateShopBadge(); } catch (e) { fail(e); } })));
  $('#m-sugg').addEventListener('click', lockedClick(async () => {
    try { const r = await api('POST', 'maintenance/suggest', { printer_id: cur.printer.id }); toast(r.added
      ? maintenanceAddedText(r.added) : 'Alle Vorschläge sind schon da'); renderMaintenance(); } catch (e) { fail(e); }
  }));
  $$('[data-mldel]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm('Eintrag aus dem Protokoll löschen? Das geht nicht rückgängig.')) return;
    try {
      await api('DELETE', `maintenance/log/${b.dataset.mldel}`);
      renderMaintenance();
    } catch (e) { fail(e); }
  })));
}
/** Takes the maker's intervals into a task; its counter reading stays. @param {WsMaintTask} t @returns {Promise<void>} */
async function maintenanceAdopt(t) {
  try {
    await api('PUT', `maintenance/${t.id}`, t.maker.every);
    toast(`Übernommen: ${maintenanceEveryTxt(t.maker.every)}`);
    renderMaintenance();
  } catch (e) { fail(e); }
}
/** Small parts for the spare-part selection – once per page load @returns {Promise<void>} */
async function maintenanceLoadParts() {
  if (!feat('spare_parts') || maintenancePartsCache) return;
  // without the small-parts list the selection simply stays empty; a failed call is not remembered, the next time asks again
  try { maintenancePartsCache = (await api('GET', 'parts')).items || []; } catch { maintenancePartsCache = null; }
}
/** Dialog „Erledigt“: date, cost, note and possibly book off a spare part. @param {WsMaintTask} t @returns {void} */
function maintenanceDoneDialog(t) {
  formOpenModal({
    title: `Erledigt: ${t.title}`,
    body: `<div class="form-grid"><label class="field">Datum<input type="date" name="date" value="${t.today}"${dateAttrs(t.today)}></label>
        <label class="field">Kosten (€, optional)<input type="text" inputmode="decimal" name="cost" placeholder="z. B. 12,90"></label>
        <label class="field full">Notiz<input type="text" name="note" placeholder="z. B. Super Lube, neue Düse 0,4"></label>
        ${feat('spare_parts') && t.part ? `<label class="check full"><input type="checkbox" name="use_part" checked> ${fmtNum(t.part_qty || 1, 0)} ${esc(t.part.unit)} „${esc(
          t.part.name)}“ vom Kleinteile-Bestand abbuchen (da: ${fmtNum(t.part.stock, 0)})</label>` : ''}</div>
        <p class="small muted">Kosten (Ersatzteil, Fett …) zählen bei den Kosten dieses Druckers mit.</p>`,
    submitLabel: '✓ Erledigt',
    /**
     * Record maintenance as done, optionally deduct the spare part.
     * @param {Object<string, any>} d Formularwerte
     * @returns {Promise<boolean|void>}
     */
    async onSubmit(d) {
      const now = await maintenanceDoneStill(t);
      if (!now) return false;
      await api('POST', `maintenance/${t.id}/done`, d);
      // maintenance is recorded – if only the deduction fails, that is reported, the dialog closes anyway
      if (d.use_part !== 'on' || !t.part || await maintenancePartOff(t, now)) toast('Eingetragen');
      renderMaintenance();
    },
  });
}
/**
 * Book the spare part off. The window may be older than the part: merged or split meanwhile, the task names the part that took its place.
 * @param {WsMaintTask} t task as the window showed it
 * @param {WsMaintTask} now task as the server holds it
 * @returns {Promise<boolean>} true = booked off the part the window showed; otherwise a message already says what happened
 */
async function maintenancePartOff(t, now) {
  const part = now.part, qty = now.part_qty || 1;
  if (!part) { toast('Eingetragen, aber nichts abgebucht: Das Ersatzteil gibt es nicht mehr'); return false; }
  const take = Math.min(qty, Math.max(0, part.stock)); // the server refuses to take more than is there
  try { if (take) await api('POST', `parts/${part.id}/move`, { delta: -take, reason: `maintenance: ${t.title}` }); } catch (e) { fail(e); return false; }
  if (take < qty) { toast(`Eingetragen. Von „${part.name}“ waren nur ${fmtNum(take, 2)} ${part.unit} da, mehr ist nicht abgebucht`); return false; }
  if (part.id === t.part?.id && qty === (t.part_qty || 1)) return true;
  toast(`Eingetragen. Das Ersatzteil hat sich geändert: ${fmtNum(qty, 0)} ${part.unit} „${part.name}“ abgebucht`);
  return false;
}
/**
 * Was the task recorded as done elsewhere since the window opened? Then ask before booking it twice.
 * @param {WsMaintTask} t
 * @returns {Promise<WsMaintTask|null>} the task as the server holds it now; null = do not book
 */
async function maintenanceDoneStill(t) {
  /** All tasks of all printers as the server holds them now. */
  const tasks = () => api('GET', 'maintenance').then((list) => list.flatMap((/** @type {any} */ x) => x.tasks));
  const now = await formChangesRow(tasks(), t.id).catch(() => null); // unreadable or gone: saving itself reports it
  if (!now || formChangesSame(now.done_id, t.done_id)) return now || t;
  return await formChangesConfirm([`• ${t.title}: zuletzt erledigt am ${fmtDate(now.last_done_at)}, anderswo eingetragen`]) ? now : null;
}
/** Send what was changed in a task. @param {WsMaintTask} t @param {Object<string, any>} d @param {HTMLFormElement} form @returns {Promise<boolean>} */
async function maintenanceSendTask(t, d, form) {
  /** All tasks as the server holds them now. @returns {Promise<any>} */
  const tasks = () => api('GET', 'maintenance').then((list) => list.flatMap((/** @type {any} */ x) => x.tasks));
  const edit = await formChangesCheck(form, { build: (x) => x, seen: t, load: () => formChangesRow(tasks(), t.id) });
  if (!edit) return false;
  // the server replaces the whole task: untouched fields carry its current values
  if (Object.keys(edit.body).length) await api('PUT', `maintenance/${t.id}`, formChangesMerged(d, edit));
  return true;
}
/**
 * Create (t = {}) or edit a maintenance task.
 * @param {WsMaintTask} t
 * @param {number} printerId printer for new tasks
 * @returns {void}
 */
function maintenanceEditDialog(t, printerId) {
  formOpenModal({
    title: t.id ? t.title : 'Neue Wartungsaufgabe',
    body: `<div class="form-grid">
      <label class="field full">Aufgabe<input type="text" name="title" value="${esc(t.title || '')}" required></label>
      <label class="field">alle … Druckstunden<input type="text" inputmode="decimal" name="every_hours" value="${numberText(t.every_hours)}" placeholder="z. B. 200"></label>
      <label class="field">und/oder alle … kg Filament<input type="text" inputmode="decimal" name="every_kg" value="${numberText(t.every_kg)}" placeholder="z. B. 10"></label>
      <label class="field">und/oder alle … Drucke<input type="number" inputmode="numeric" name="every_prints" value="${t.every_prints ?? ''}" placeholder="z. B. 2000"></label>
      <label class="field">und/oder alle … Tage<input type="number" inputmode="numeric" name="every_days" value="${t.every_days ?? ''}" placeholder="z. B. 90"></label>
      <label class="field full">Notiz<input type="text" name="notes" value="${esc(t.notes || '')}"></label>
      ${feat('maintenance_links')
        ? `<label class="field full">Anleitung (Link) <small class="muted">z. B. Seite im Hersteller-Wiki oder Video</small><input type="url" name="link" value="${esc(t.link
          || '')}" placeholder="https://…"></label>` : ''}
      ${feat('spare_parts') ? maintenancePartFieldsHtml(t) : ''}</div>
      <p class="small muted">Die Aufgabe wird fällig, sobald das erste Intervall erreicht ist.</p>`,
    onDelete: t.id ? async () => { if (!confirm(`„${t.title}“ löschen? Das geht nicht rückgängig.`)) return false; await api('DELETE', `maintenance/${t.id}`);
      renderMaintenance(); return true; } : null,
    /** Create or change a maintenance task. @returns {Promise<false|void>} */
    async onSubmit(d, form) {
      if (!t.id) await api('POST', 'maintenance', { ...d, printer_id: printerId });
      else if (!(await maintenanceSendTask(t, d, form))) return false;
      renderMaintenance();
    },
  });
}
/**
 * Spare part and quantity fields per maintenance (list from maintenancePartsCache).
 * @param {WsMaintTask} t
 * @returns {string} HTML
 */
function maintenancePartFieldsHtml(t) {
  return `<label class="field">Ersatzteil <small class="muted">aus Lager › Kleinteile</small><select name="part_id"><option value="">keins</option>${(maintenancePartsCache || [
    ]).map((
    p) => `<option value="${p.id}"${p.id === t.part_id ? ' selected' : ''}>${fmtNum(p.stock, 0)} ${esc(p.unit)} · ${esc(p.name)}</option>`).join('')}${formKeptOption(
    t.part_id, (maintenancePartsCache || []).map((p) => p.id), 'gelöschtes Kleinteil')}</select></label>
        <label class="field">Menge je Wartung<input type="text" inputmode="decimal" name="part_qty" value="${numberText(t.part_qty)}" placeholder="1"></label>`;
}
ROUTES.maintenance = renderMaintenance;
