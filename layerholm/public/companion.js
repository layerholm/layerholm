'use strict';
/* Layerholm – narrow window next to the slicer (feature "companion", page #companion): the rolls with remaining weight and location, print
   values to copy and the question "is it enough?" for the grams from the slicer. Read only: it books and changes nothing.
   Depends on: basics.js (api, esc, $, view, state, store, fmtNum, dot, toast), stock.js (stockRemainingInfo, stockSortInfo), stock-basics.js
   (locationsSet, locPath), gen/rules.js (withSafetyMargin, profileBaseName), feature-switches.js (feat). */
// Prefix: companion – global names in this file are called companion… or COMPANION_… (checked by tools/global-names.mjs)

/** Name of the popup window: a second click reuses it, and inside it the app shows no start windows */
const COMPANION_WINDOW = 'layerholm-companion';
const COMPANION_REFRESH_MS = 60000;
/** A return to the window within this time does not load again (focus and visibility often come together) */
const COMPANION_FRESH_MS = 5000;
/** Need below this is not a need (the same limit as the print start check) */
const COMPANION_MIN_GRAMS = 1;

const companionUi = store.get('companionUi', { pid: null });
let companionRun = 0, companionTimer = null, companionAt = 0, companionQuery = '', companionGrams = 0;
/** Data of the last successful load @type {{ units: AmsUnitWithSlots[], printers: PrinterListItem[] }|null} */
let companionData = null;
/** Spool ids whose print values are open */
const companionOpen = new Set();
/** Values of an imported slicer profile by name; null = asked, no answer yet @type {Map<string, object[]|null>} */
const companionSheets = new Map();

/** Is this the narrow popup window itself? @returns {boolean} */
const companionStandalone = () => window.name === COMPANION_WINDOW;

/** Opens the narrow window; a browser that blocks it shows the page in this tab instead. @returns {void} */
function companionOpenWindow() {
  const win = window.open(`${location.pathname}#companion`, COMPANION_WINDOW, 'popup,width=380,height=820');
  if (win) win.focus(); else location.hash = '#companion';
}

/** Leaves the page: stop the timer and give the bars back. @returns {void} */
function companionLeave() {
  companionRun++;
  clearInterval(companionTimer); companionTimer = null;
  delete document.documentElement.dataset.companion;
}

/** The printer whose slots come first: the chosen one, otherwise the main printer. @returns {PrinterListItem|undefined} */
function companionPrinter() {
  const list = companionData?.printers || [];
  return list.find((p) => p.id === companionUi.pid) || list.find((p) => p.main) || list[0];
}

/** Units of the shown printer (all of them with one printer or none). @returns {AmsUnitWithSlots[]} */
function companionUnits() {
  const { units, printers } = companionData;
  const main = printers.find((p) => p.main)?.id;
  return printers.length > 1 ? units.filter((u) => (u.printer_id ?? main) === companionPrinter()?.id) : units;
}

/** Where a roll is, as text. @param {Spool} s @returns {string} */
function companionPlace(s) {
  if (feat('lent') && s.lent_to) return 'zurzeit verliehen';
  const unit = s.ams_unit_id ? companionData.units.find((u) => u.id === s.ams_unit_id) : null;
  const name = unit ? stockUnitTitle(unit, companionData.units, companionData.printers) : '';
  if (unit) return unit.slots > 1 ? `${name} · Fach ${s.ams_slot}` : name;
  return s.location ? locPath(s.location) : 'ohne Lagerort';
}

/** Does the roll match every word of the search? @param {Spool} s @returns {boolean} */
function companionMatch(s) {
  const text = searchNorm(`${s.manufacturer} ${s.material} ${s.color || ''} ${companionPlace(s)}`);
  return searchNorm(companionQuery).split(/\s+/).every((word) => text.includes(word));
}

/** Rolls in the slots of the shown printer and all other rolls in stock. @returns {{ slots: Spool[], stock: Spool[] }} */
function companionRolls() {
  const all = state.spools.filter((s) => s.status !== 'empty');
  const byId = new Map(all.map((s) => [s.id, s]));
  const slots = companionUnits().flatMap((u) => u.slot_list.map((x) => byId.get(x.spool?.id)).filter(Boolean));
  const inSlots = new Set(slots.map((s) => s.id));
  /** @type {(s: Spool) => string} */
  const order = (s) => `${s.material} ${s.color || ''} ${s.manufacturer}`;
  const stock = all.filter((s) => !inSlots.has(s.id)).sort((a, b) => sortAZ(order(a), order(b)));
  return { slots: slots.filter(companionMatch), stock: stock.filter(companionMatch) };
}

/** Is the roll enough for the grams from the slicer? The rule of "Reicht die Rolle?". @param {Spool} s @returns {string} HTML, empty without a need */
function companionVerdictHtml(s) {
  if (!feat('spool_enough') || !(companionGrams >= COMPANION_MIN_GRAMS)) return '';
  /** @type {(look: string, text: string) => string} */
  const verdict = (look, text) => `<span class="companion-verdict ${look}">${text}</span>`;
  if (feat('lent') && s.lent_to) return verdict('low', '✗ nicht da');
  const rest = stockRemainingInfo(s);
  if (!rest) return verdict('mid', '? Rest unbekannt');
  return rest.g < withSafetyMargin(companionGrams) ? verdict('low', '✗ reicht nicht') : verdict('ok', '✓ reicht');
}

/** One value as a button that copies it. @param {[string, string]} pair label and value @param {string} key for keeping the focus @returns {string} HTML */
const companionValueHtml = ([label, value], key) => `<button type="button" class="companion-value" data-copy="${esc(value)}" data-key="${key}"
  title="${esc(label)} kopieren"><span class="muted">${esc(label)}</span><b>${esc(value)}</b><span aria-hidden="true">⧉</span></button>`;

/** Values of the variety and the last drying. @param {Spool} s @returns {[string, string][]} */
function companionVarietyValues(s) {
  const so = stockSortInfo(s) || /** @type {Partial<AppSort>} */ ({});
  const pairs = [['Düse (°C)', so.nozzle_temp], ['Bett (°C)', so.bed_temp], ['Druckplatte', so.plate], ['Flow-Ratio', so.flow_ratio], ['K-Wert', so.k_value],
    ['Studio-Profil', so.studio_profile], ['Zuletzt getrocknet', s.dried_at ? cardDateOnly(s.dried_at) : '']];
  return /** @type {[string, string][]} */ (pairs.filter(([, v]) => v).map(([l, v]) => [l, String(v)]));
}

/** Values of the imported slicer profile of the variety; asks for them the first time. @param {Spool} s @returns {string} HTML */
function companionProfileHtml(s) {
  const base = profileBaseName(String(stockSortInfo(s)?.studio_profile || '').trim());
  if (!base) return '';
  if (!companionSheets.has(base)) companionAskSheet(base);
  /** One nozzle of the profile. @type {(n: any) => string} */
  const nozzle = (n) => `<div class="companion-head">Aus dem Slicer-Profil, Düse ${esc(profNozzleText(String(n.nozzle)))} mm</div>
    ${n.rows.map((/** @type {any} */ r, /** @type {number} */ i) => companionValueHtml([r.label, r.val], `${s.id}-${n.nozzle}-${i}`)).join('')}`;
  return (companionSheets.get(base) || []).map(nozzle).join('');
}

/** Loads the profile values once and draws again; without an answer the block stays empty. @param {string} base @returns {Promise<void>} */
async function companionAskSheet(base) {
  companionSheets.set(base, null);
  const sheet = await api('GET', `profiles/sheet?base=${encodeURIComponent(base)}`).catch(() => null); // without it only the own values show
  companionSheets.set(base, sheet?.nozzles || []);
  if (document.documentElement.dataset.companion) companionDraw();
}

/** Print values of an opened roll. @param {Spool} s @returns {string} HTML */
function companionDetailHtml(s) {
  const own = companionVarietyValues(s).map((pair, i) => companionValueHtml(pair, `${s.id}-v${i}`)).join('');
  const all = own + companionProfileHtml(s);
  return `<div class="companion-values">${all || '<p class="muted small">Keine Druckwerte eingetragen. Trag sie im Lager im Steckbrief der Sorte ein.</p>'}</div>`;
}

/** One roll: a button with color, name, remaining grams and location; opened it shows the values. @param {Spool} s @returns {string} HTML */
function companionRowHtml(s) {
  const rest = stockRemainingInfo(s), open = companionOpen.has(s.id);
  return `<div class="companion-roll"><button type="button" class="companion-row" data-roll="${s.id}" data-key="r${s.id}" aria-expanded="${open}">
      ${dot(s.color, '', s.color_hex)}<span class="grow"><b>${esc(s.material)} · ${esc(s.color || 'ohne Farbe')}</b>
      <span class="muted small">${esc(s.manufacturer)} · ${esc(companionPlace(s))}</span></span>
      <span class="companion-rest">${rest ? `<b>${fmtNum(rest.g, 0)} g</b>` : '<span class="muted small">Rest unbekannt</span>'}${companionVerdictHtml(s)}</span></button>
    ${open ? companionDetailHtml(s) : ''}</div>`;
}

/** A titled list of rolls. @param {string} title @param {Spool[]} rolls @param {string} [none] shown without a roll @returns {string} HTML */
const companionSectionHtml = (title, rolls, none = '') => (rolls.length || none
  ? `<h2 class="companion-title">${esc(title)}</h2><div class="card">${rolls.map(companionRowHtml).join('') || `<div class="empty">${esc(none)}</div>`}</div>` : '');

/** The two lists or the reason why there is nothing. @returns {string} HTML */
function companionListHtml() {
  if (!state.spools.some((s) => s.status !== 'empty')) return '<div class="empty">Noch keine Rolle im Lager.</div>';
  const { slots, stock } = companionRolls();
  if (companionQuery.trim() && !slots.length && !stock.length) return '<div class="empty">Keine Rolle passt zur Suche.</div>';
  const printer = companionPrinter();
  const title = printer ? `In den Fächern: ${printer.name}` : 'In den Fächern';
  const none = companionQuery.trim() ? '' : companionUnits().length ? 'Die Fächer sind leer.' : 'Keine Fächer angelegt.';
  return companionSectionHtml(title, slots, none) + companionSectionHtml('Im Lager', stock);
}

/** The printer selection; without a printer there is none. @returns {void} */
function companionDrawPrinters() {
  const select = /** @type {HTMLSelectElement} */ ($('#companion-printer'));
  const list = companionData.printers;
  select.hidden = !list.length;
  const html = list.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  if (select.innerHTML !== html) select.innerHTML = html;
  select.value = String(companionPrinter()?.id ?? '');
}

/** Draws the lists; an unchanged list is left alone, and the focus stays on the same button. @returns {void} */
function companionDraw() {
  const box = $('#companion-list');
  if (!box || !companionData) return;
  const html = companionListHtml();
  if (box.dataset.html === html) return;
  const key = box.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.key : '';
  box.dataset.html = html;
  box.innerHTML = html;
  if (key) /** @type {HTMLElement|null} */ (box.querySelector(`[data-key="${CSS.escape(key)}"]`))?.focus();
}

/** Loads rolls, slots, printers, varieties and locations (GET only) and draws. @returns {Promise<void>} */
async function companionLoad() {
  const run = ++companionRun;
  try {
    const [spools, units, printers, sorts, locations] = await Promise.all(['spools', 'ams', 'printer/list', 'sorts', 'locations'].map((path) => api('GET', path)));
    if (run !== companionRun) return;
    Object.assign(state, { spools, sorts });
    locationsSet(locations);
    companionData = { units, printers: printersReal(printers) };
    companionAt = Date.now();
    companionSheets.clear();
    companionDrawPrinters();
    companionDraw();
    $('#companion-state').textContent = '';
  } catch {
    if (run === companionRun) companionFailed();
  }
}

/** Says that the shown state is old. @returns {void} */
function companionFailed() {
  const box = $('#companion-state');
  if (box) box.textContent = companionAt ? `Keine Verbindung. Stand von ${new Date(companionAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr.`
    : 'Keine Verbindung zum Server.';
}

/** Load again after the computer slept or the window was hidden. @returns {void} */
function companionWake() {
  if (document.documentElement.dataset.companion && !document.hidden && Date.now() - companionAt > COMPANION_FRESH_MS) companionLoad();
}

/** Copies a value; without the clipboard of a secure address (plain http) the old way, otherwise the value to mark. @param {string} text @returns {Promise<void>} */
async function companionCopy(text) {
  try { await navigator.clipboard.writeText(text); } catch {
    if (!companionCopyOld(text)) { prompt('Zum Kopieren:', text); return; }
  }
  toast(`Kopiert: ${text}`);
}

/** Copy through a hidden text field. @param {string} text @returns {boolean} did the browser do it */
function companionCopyOld(text) {
  const field = document.createElement('textarea'), before = /** @type {HTMLElement} */ (document.activeElement);
  field.value = text;
  document.body.appendChild(field);
  field.select();
  const done = document.execCommand('copy');
  field.remove();
  before?.focus();
  return done;
}

/** A click in the lists: open or close a roll, or copy a value. @param {Event} ev @returns {void} */
function companionClick(ev) {
  const button = /** @type {HTMLElement|null} */ (/** @type {Element} */ (ev.target).closest('[data-roll], [data-copy]'));
  if (!button) return;
  if (button.dataset.copy !== undefined) { companionCopy(button.dataset.copy); return; }
  const id = Number(button.dataset.roll);
  if (!companionOpen.delete(id)) companionOpen.add(id);
  companionDraw();
}

/** Search, printer, grams and the area of the lists. @returns {string} HTML */
function companionShellHtml() {
  return `<div class="companion">${companionStandalone() ? '' : '<a href="#stock">‹ Zum Lager</a>'}
    <div class="filters"><input class="search" type="search" id="companion-q" aria-label="Rollen suchen" placeholder="Suchen: Farbe, Material …" value="${esc(companionQuery)}">
      <select id="companion-printer" aria-label="Drucker" hidden></select></div>
    ${feat('spool_enough') ? `<label class="field">Reicht das? Gramm aus dem Slicer<input type="text" id="companion-grams" inputmode="decimal" autocomplete="off"
      placeholder="z. B. 120" value="${companionGrams || ''}"></label>` : ''}
    <p class="muted small" id="companion-state" role="status"></p>
    <div id="companion-list"><div class="empty">Lädt …</div></div></div>`;
}

/** Connects the fields and the lists. @returns {void} */
function companionWire() {
  $('#companion-q').addEventListener('input', (ev) => { companionQuery = /** @type {HTMLInputElement} */ (ev.target).value; companionDraw(); });
  $('#companion-grams')?.addEventListener('input', (ev) => {
    companionGrams = Number(/** @type {HTMLInputElement} */ (ev.target).value.trim().replace(',', '.')) || 0;
    companionDraw();
  });
  $('#companion-printer').addEventListener('change', (ev) => {
    companionUi.pid = Number(/** @type {HTMLSelectElement} */ (ev.target).value);
    store.set('companionUi', companionUi);
    companionDraw();
  });
  $('#companion-list').addEventListener('click', companionClick);
}

/** The narrow page (#companion). @returns {Promise<void>} */
async function renderCompanion() {
  companionLeave();
  routerSetTitle('Schmales Fenster'); routerSetTopinfo('');
  document.documentElement.dataset.companion = '1';
  view.innerHTML = companionShellHtml();
  companionWire();
  companionTimer = setInterval(() => { if (!document.hidden) companionLoad(); }, COMPANION_REFRESH_MS);
  await companionLoad();
}

window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#companion')) companionLeave(); });
document.addEventListener('visibilitychange', companionWake);
window.addEventListener('focus', companionWake);
window.addEventListener('online', companionWake);
document.addEventListener('click', (ev) => { if (/** @type {Element} */ (ev.target).closest?.('#companion-open')) companionOpenWindow(); });
Object.assign(ROUTES, { companion: renderCompanion });
