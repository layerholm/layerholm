'use strict';
/* Layerholm – stocktaking page: choose storage location, tick off or scan spools (lid QR, box barcode),
   reconciliation with missing stock and the list of missing spools.
   Provides: renderStocktaking, invScan, inv…-helper functions, invDrawMissing.
   Depends on: basics.js, pages.js; at runtime spool-picker.js (spoolPickHit), locations.js (locationsCapBar).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: inv (stocktaking) – global names in this file are called inv… or INV_… (checked by tools/global-names.mjs)

/* ================= Stocktaking ================= */
let invScan = null; // scan function of the stocktaking (also for the button at the top)
let invOnCode = null; // receives a scanned code for the stocktaking (USB scanner, usb-scanner.js); null = nothing to count right now
// Special case: go through spools without a storage location and sort them in
const INV_NO_LOCATION = '__none';
// typed number of a spool/carton (e.g. Filament Unger „C33/023“)
const INV_CODE_RE = /^[A-Z0-9][A-Z0-9/-]{2,23}$/;
// Handheld scanners (USB/Bluetooth) type the code like a keyboard and often append control characters; those are not part of the code
const INV_SCANNER_JUNK = /[\u0000-\u001f\u007f]/g;
const INV_EXTRA_MAX_SHOWN = 40;
const INV_BATCH_NAMES_SHOWN = 3;   // the summary names this many unrecognized photos
const INV_OPTION_INDENT = PAGES_NO_BREAK_SPACE.repeat(2);
// labels that stand for no single roll: what to scan instead
const INV_OTHER_CODES = {
  F: 'Das ist ein Fach-Etikett. Schließe erst diese Inventur ab, um ein anderes Fach zu zählen',
  T: 'Das Etikett steht für eine Sorte, nicht für eine Rolle. Scanne Deckel, Rollen-Etikett oder Karton-Strichcode',
  D: 'Das ist ein Druck-Etikett. Scanne Deckel, Rollen-Etikett oder Karton-Strichcode',
  P: 'Das ist ein Kleinteil-Etikett. Scanne Deckel, Rollen-Etikett oder Karton-Strichcode',
  G: 'Das ist ein Drucker-Aufkleber. Scanne Deckel, Rollen-Etikett oder Karton-Strichcode',
  J: 'Das ist der Code eines Auftragszettels, kein Etikett einer Rolle. Scanne Deckel, Rollen-Etikett oder Karton-Strichcode',
};
/**
 * Is the spool at the stocktaking location (special case: no storage location)?
 * @param {Spool} s
 * @param {string} loc storage location or INV_NO_LOCATION
 * @returns {boolean}
 */
const invAtLoc = (s, loc) => (loc === INV_NO_LOCATION ? invHasNoPlace(s) : s.location === loc);
/** No storage location the app knows: none, or the name of a deleted one @param {Spool} s @returns {boolean} */
const invHasNoPlace = (s) => !s.location || !state.locations.some((l) => l.name === s.location);
/**
 * Display name of the stocktaking place.
 * @param {string} loc storage location or INV_NO_LOCATION
 * @returns {string}
 */
const invLocLabel = (loc) => (loc === INV_NO_LOCATION ? 'Ohne Lagerort' : locPath(loc));
/** lent out (feature “lent”): a friend has it, so it is not missing @param {Spool} s @returns {boolean} */
const invIsLent = (s) => feat('lent') && !!s.lent_to;
/** counts in stocktaking: not empty, not in the AMS, not lent @param {Spool} s @returns {boolean} */
const invCountable = (s) => s.status !== 'empty' && !s.ams_unit_id && !invIsLent(s);
/** Loads all spools fresh and stores them in state.spools. @returns {Promise<Spool[]>} */
async function invLoadSpools() { state.spools = await api('GET', 'spools'); return state.spools; }

/**
 * Stocktaking in three steps: choose storage location → tick off/scan spools → reconcile with stock.
 * The state lives in the browser (stocktaking store) so the page can be left in between.
 * @param {URLSearchParams} [qs] loc=… starts directly at this storage location
 * @returns {Promise<void>}
 */
async function renderStocktaking(qs) {
  const startLoc = qs && qs.get('loc');
  if (startLoc) { history.replaceState(null, '', '#stocktaking'); if (store.get('stocktaking', null)) toast('Es läuft schon eine Inventur. Schließe sie ab oder brich sie ab'); }
  routerSetTitle('Inventur');
  invOnCode = null;
  routerSetTopinfo('');
  await loadSuggest();
  let inv = store.get('stocktaking', null);
  const all = await invLoadSpools();
  if (inv && inv.expected.length && !all.some((s) => inv.expected.includes(s.id))) inv = null;
  if (!inv) { await invRenderStart(all, startLoc); return; }
  if (!invSyncPlace(inv)) { invDrawPlaceGone(inv); return; }
  const ctx = { inv, byId: new Map(all.map((s) => [s.id, s])), save: () => store.set('stocktaking', inv), isNone: () => inv.loc === INV_NO_LOCATION, atLoc: (s) => invAtLoc(s,
    inv.loc) };
  invScan = () => invScanSpool(ctx);
  /** A code from the handheld scanner: the cursor goes back to the number field. @param {any} r @returns {any} */
  invOnCode = (r) => {
    ctx.toField = true;
    return invHandleCode(ctx, r);
  };
  ctx.toField = true;
  await invDraw(ctx);
}

// ---- the storage location can be renamed or deleted while the stocktaking runs
/**
 * The stocktaking follows its storage location by number, so a new name is taken over (spools carry the new name then too).
 * @param {StocktakeState} inv
 * @returns {boolean} false = the location does not exist any more
 */
function invSyncPlace(inv) {
  if (inv.loc === INV_NO_LOCATION) return true;
  const place = state.locations.find((l) => (inv.loc_id ? l.id === inv.loc_id : l.name === inv.loc));
  if (!place) return false;
  Object.assign(inv, { loc: place.name, loc_id: place.id });
  store.set('stocktaking', inv);
  return true;
}
/** As invSyncPlace, with the locations loaded anew (another device). Shows the hint itself. @param {StocktakeContext} ctx @returns {Promise<boolean>} */
async function invFollowPlace(ctx) {
  locationsSet(await api('GET', 'locations'));
  if (invSyncPlace(ctx.inv)) return true;
  formModal.close();
  invDrawPlaceGone(ctx.inv);
  return false;
}
/** The location was deleted: nothing can be counted or saved, only given up. @param {StocktakeState} inv @returns {void} */
function invDrawPlaceGone(inv) {
  invScan = () => toast('Brich erst die alte Inventur ab');
  invOnCode = null;
  routerSetTopinfo('');
  view.innerHTML = `<div class="notice warn" data-css="display:block">Den Lagerort „${esc(inv.loc)}“ gibt es nicht mehr. Diese Inventur kann nichts mehr abgleichen.
      Brich sie ab und starte eine neue.</div><button class="btn block" id="i-cancel">Inventur abbrechen</button>`;
  $('#i-cancel').addEventListener('click', () => { if (confirm(invCancelQuestion(inv))) {
    store.set('stocktaking', null);
    renderStocktaking();
  } });
}

// ---- Step 1: choose storage location
/**
 * Step 1: choose a storage location or scan a shelf label, with the missing stock below.
 * @param {Spool[]} all
 * @param {string|null} startLoc storage location from ?loc=, starts at once
 * @returns {Promise<void>}
 */
async function invRenderStart(all, startLoc) {
  const done = Object.fromEntries((await api('GET', 'stocktaking')).map((r) => [r.location, r.date]));
  pagesKeepTyping(() => { view.innerHTML = invStartHtml(all, done); });
  invWireSearch();
  invDrawMissing();
  const addLoc = $('#i-addloc');
  if (addLoc) addLoc.addEventListener('click', () => locationsEdit({}, () => renderStocktaking()));
  $$('[data-loc]', view).forEach((b) => b.addEventListener('click', () => invStartAt(all, b.dataset.loc)));
  if (startLoc && state.locations.some((l) => l.name === startLoc)) { invStartAt(all, startLoc); return; }
  // scan shelf label → stocktaking for the assigned storage location
  invScan = () => invScanShelfLabel(all);
  $('#i-scan-bin').addEventListener('click', () => invScan());
}
/**
 * Start page of the stocktaking: scan button, spools without a storage location, storage location tree.
 * @param {Spool[]} all
 * @param {Object<string, string>} done last stocktaking (date) per storage location
 * @returns {string} HTML
 */
function invStartHtml(all, done) {
  const counts = new Map();
  for (const s of all) if (invCountable(s) && s.location) counts.set(s.location, (counts.get(s.location) || 0) + 1);
  const noLoc = all.filter((s) => invCountable(s) && invHasNoPlace(s)).length;
  const first = locTree().length ? 'Tippe unten einen Lagerort an. Scanne dann' : (noLoc ? 'Tippe oben auf „Rollen ohne Lagerort“. Scanne dann' : 'Scanne');
  return `
      <p class="small" data-css="margin:0 2px 10px">${first} die Rollen (Karton-Strichcode oder Deckel) oder hake sie ab.
        Am Ende gleicht die App mit dem Bestand ab. Rollen ${terms('in einer Mehrfarb-Einheit')} zählen hier nicht mit.</p>
      ${all.length || state.locations.length ? '' : '<div class="notice small">Noch nichts im Lager. Leg erst Rollen und Lagerorte an, dann lohnt sich die Inventur.</div>'}
      <button class="btn block" id="i-scan-bin" data-css="margin-bottom:8px"><span>${iconHtml('camera')} Fach-Etikett scannen
        <span class="muted small">(wenn du schon Fach-Etiketten hast)</span></span></button>
      ${noLoc ? `<button class="notice warn" data-loc="${INV_NO_LOCATION}">⚠ ${noLoc} ${noLoc === 1
        ? 'Rolle' : 'Rollen'} ohne Lagerort<span>prüfen und einsortieren ›</span></button>` : ''}
      ${invSearchHtml()}
      <div class="card">${locTree().map(({ l, depth }) => invLocationButtonHtml(l.name, depth, counts, done, all)).join('') || invNoLocationsHtml(noLoc)}</div>
      <div id="inv-missing"></div>`;
}
/** Search over the storage locations, once there are many. @returns {string} HTML */
const invSearchHtml = () => (locTree().length >= SETTINGS_LIST_SEARCH_FROM ? `<input type="search" id="i-q" placeholder="Lagerort suchen …" aria-label="Lagerort suchen"
    value="${esc(pagesTyped('invQ'))}" data-css="width:100%;margin-bottom:8px"><p class="muted small" id="i-count" role="status" data-css="margin:0 2px 6px"></p>` : '');
/** Hide the locations whose path does not hold the searched words. @returns {void} */
function invFilterPlaces() {
  const field = /** @type {HTMLInputElement|null} */ ($('#i-q'));
  if (!field) return;
  const rows = $$('.card [data-loc]', view), shown = rows.filter((b) => searchMatches(locPath(b.dataset.loc), field.value));
  for (const b of rows) b.hidden = !shown.includes(b);
  $('#i-count').textContent = shown.length === rows.length ? '' : shown.length ? `${shown.length} von ${rows.length} Lagerorten` : 'Kein Lagerort passt.';
}
/** Remember what is typed and filter at once. @returns {void} */
function invWireSearch() {
  $('#i-q')?.addEventListener('input', (e) => { pagesTypedSet('invQ', /** @type {HTMLInputElement} */ (e.target).value); invFilterPlaces(); });
  invFilterPlaces();
}
/**
 * Empty storage location tree: instead of a dead end, a button to create one and the hint that counting without a storage location also works (l2d2-1).
 * @param {number} noLoc spools without a storage location
 * @returns {string} HTML
 */
function invNoLocationsHtml(noLoc) {
  const onlyView = typeof viewerOnly === 'function' && viewerOnly();
  const add = onlyView ? '' : '<div class="inv-addloc"><button class="btn block" id="i-addloc" type="button">+ Lagerort anlegen</button></div>';
  return `<div class="empty">Noch kein Lagerort angelegt.${noLoc ? ' Deine Rollen kannst du trotzdem zählen: oben auf „Rollen ohne Lagerort“ tippen.' : ''}</div>${add}`;
}
/**
 * Button of a storage location with spool count, occupancy and last check.
 * @param {string} name storage location
 * @param {number} depth depth in the tree
 * @param {Map<string, number>} counts countable spools per location
 * @param {Object<string, string>} done last stocktaking (date) per storage location
 * @param {Spool[]} all
 * @returns {string} HTML
 */
function invLocationButtonHtml(name, depth, counts, done, all) {
  const u = locUsage(name, all);
  const count = counts.get(name);
  return `
        <button class="item" data-loc="${esc(name)}" data-css="width:100%;text-align:left${depth ? `;padding-left:${12 + depth * PAGES_INDENT_PX_PER_LEVEL}px` : ''}">
          <span class="grow"><b>${depth ? '› ' : ''}${esc(name)}</b><div class="line2">${count || 0} ${count === 1 ? 'Rolle' : 'Rollen'}${u.cap !== null
            ? ` · ${u.used} von ${u.cap} ${plural(u.cap,
                'Platz', 'Plätzen')}` : ''} · ${done[name] ? `zuletzt geprüft ${fmtDate(done[name])}` : 'noch nie geprüft'}</div>${u.cap !== null ? locationsCapBar(
              u) : ''}</span>
          <span class="chev">›</span>
        </button>`;
}
/**
 * Starts the stocktaking at a location: remembers the expected spools in the browser.
 * @param {Spool[]} all
 * @param {string} loc storage location or INV_NO_LOCATION
 * @returns {void}
 */
function invStartAt(all, loc) {
  const expected = all.filter((s) => invCountable(s) && invAtLoc(s, loc)).map((s) => s.id);
  store.set('stocktaking', { loc, loc_id: state.locations.find((l) => l.name === loc)?.id, expected, found: [], date: today() });
  renderStocktaking();
}
/** Read the code in the photo; null = nothing recognized (hint was shown) @param {File} photo @returns {Promise<{ kind: string, value: string }|null>} */
async function invReadCode(photo) {
  const r = await scanReadCodeFromFile(photo);
  if (!r) { toast('Kein Code erkannt. Näher heran, gerade halten, gut beleuchten'); return null; }
  return r;
}
/** Photograph a shelf label and start the stocktaking at the assigned storage location. @param {Spool[]} all @returns {Promise<void>} */
async function invScanShelfLabel(all) {
  const photo = await scanPickPhoto();
  if (!photo) return;
  try {
    const r = await invReadCode(photo);
    if (!r) return;
    const link = r.kind === 'qr' ? parseQrLink(r.value) : null;
    if (link?.kind !== 'F') { toast('Das ist kein Fach-Etikett. Fotografiere das QR-Etikett am Fach'); return; }
    const code = link.value;
    const loc = await scanResolveCompartmentLocation(code);
    if (!loc) { toast(`Fach ${code} ist keinem Lagerort zugeordnet. ${byRole('Trag es unter Einstellungen › Lager › Lagerorte ein', 'Ein Admin kann es zuordnen')}`); return; }
    toast(`Fach ${code} · ${loc.name}`);
    invStartAt(all, loc.name);
  } catch (e) { fail(e); }
}

// ---- Step 2: tick off
/** expected spools that are (still) here @param {StocktakeContext} ctx @returns {Spool[]} */
const invExpectedNow = (ctx) => ctx.inv.expected.map((id) => ctx.byId.get(id)).filter((s) => s && invCountable(s) && ctx.atLoc(s));
/** spools that are here although the stocktaking did not expect them (they count as ticked off) @param {StocktakeContext} ctx @returns {Spool[]} */
const invExtrasNow = (ctx) => (ctx.isNone() ? [] : [...ctx.byId.values()].filter((s) => invCountable(s) && ctx.atLoc(s) && !ctx.inv.expected.includes(s.id)));
/** lent spools that belong to this place: shown apart, never counted or booked out @param {StocktakeContext} ctx @returns {Spool[]} */
const invLentHere = (ctx) => [...ctx.byId.values()].filter((s) => s.status !== 'empty' && !s.ams_unit_id && invIsLent(s) && ctx.atLoc(s));
/**
 * Section of the lent spools: those of this place that somebody else has.
 * @param {Spool[]} lent
 * @param {boolean} [back] with the button that takes a spool back
 * @returns {string} HTML ('' without lent spools)
 */
function invLentHtml(lent, back) {
  return lent.length ? `<div class="section-title"><span>Verliehen</span><span>${lent.length}</span></div>
      <div class="card">${lent.map((s) => `<div class="item">${spoolDot(s, 'sm')}<span class="grow"><b>${esc(stockSpoolTitle(s))}</b>
        <div class="line2">verliehen an ${esc(s.lent_to)}</div></span>${back ? `<button type="button" class="btn sm" data-iback="${s.id}">Ist zurück</button>` : ''}</div>`)
    .join('')}</div>` : '';
}
/**
 * Row of a spool when ticking off (checkbox, color, remainder, weigh button).
 * @param {StocktakeContext} ctx
 * @param {Spool} s
 * @param {boolean} [extra] true = found additionally (always ticked off)
 * @returns {string} HTML
 */
function invRowHtml(ctx, s, extra) {
  const on = ctx.inv.found.includes(s.id) || extra;
  const r = stockRemainingInfo(s);
  const was = ctx.isNone() && s.location ? `war in „${s.location}“` : ''; // the place was deleted
  const state = s.status === 'new' ? 'neu' : r ? `${fmtNum(r.g, 0)} g · ${fmtPct(r.pct)}` : 'angebrochen';
  return `<div class="item inv-row${on ? ' inv-on' : ''}" data-iid="${s.id}" ${PRESSABLE} aria-pressed="${on}" data-css="cursor:pointer">
      <span class="inv-check">${on ? '✓' : ''}</span>
      ${spoolDot(s, 'sm')}
      <span class="grow"><b>${esc(stockSpoolTitle(s))}</b>
        <div class="line2">${esc([binsOf(s) ? `Fach ${binsOf(s)}` : '', `Nr. ${s.id}`, fmtDate(s.purchase_date), state, was].filter(Boolean).join(' · '))}</div></span>
      ${s.status !== 'empty' ? `<button class="icon-btn" data-iscale="${s.id}" aria-label="Wiegen" title="Restgewicht anpassen">${ICON.scale}</button>` : ''}
    </div>`;
}
/** Redraw step 2: reload spools, show expected and additional ones. @param {StocktakeContext} ctx @returns {Promise<void>} */
async function invDraw(ctx) {
  const { inv, byId } = ctx;
  if (!await invFollowPlace(ctx)) return;
  const fresh = await invLoadSpools();
  byId.clear(); fresh.forEach((s) => byId.set(s.id, s));
  const exp = invExpectedNow(ctx);
  const extras = invExtrasNow(ctx);
  const foundN = exp.filter((s) => inv.found.includes(s.id)).length;
  routerSetTopinfo(`${foundN}/${exp.length}`);
  view.innerHTML = invCheckHtml(ctx, exp, extras, foundN);
  invWireCheck(ctx, exp, extras);
}
/**
 * Tick-off page: progress, scan/input, expected and additional spools.
 * @param {StocktakeContext} ctx
 * @param {Spool[]} exp expected spools
 * @param {Spool[]} extras additionally here
 * @param {number} foundN of which found
 * @returns {string} HTML
 */
function invCheckHtml(ctx, exp, extras, foundN) {
  const none = ctx.isNone();
  return `
      ${invCheckTopHtml(ctx, exp, extras, foundN)}
      <div class="btn-row" data-css="margin-bottom:8px">
        <button class="btn" id="i-all">Alle da</button>
        <button class="btn" id="i-none">Zurücksetzen</button>
      </div>
      <div class="card">${exp.map((s) => invRowHtml(ctx, s)).join('') || '<div class="empty">Keine Rollen mehr an diesem Ort.</div>'}</div>
      ${extras.length ? `<div class="section-title"><span>Zusätzlich hier gefunden</span><span>${extras.length}</span></div>
        <div class="card">${extras.map((s) => invRowHtml(ctx, s, true)).join('')}</div>` : ''}
      ${invLentHtml(invLentHere(ctx), !viewerOnly())}
      ${none ? '' : `<div class="btn-row" data-css="margin-top:12px">
        <button class="btn" id="i-extra">+ Weitere Rolle hier gefunden</button>
        <button class="btn" id="i-new">+ Neu nachbuchen</button>
      </div>`}
      <button class="btn primary block" id="i-done" data-css="margin-top:14px">Abgleich ›</button>
      <div data-css="display:flex;justify-content:space-between;margin-top:8px">
        <button class="linkbtn" id="i-cancel">Inventur abbrechen</button>
        <button class="linkbtn" id="i-codes">Gemerkte Codes ›</button>
      </div>`;
}
/**
 * Header of the stocktaking: location, progress, scanning and typing in a code.
 * @param {StocktakeContext} ctx
 * @param {Spool[]} exp  expected spools
 * @param {Spool[]} extras  additionally found
 * @param {number} foundN
 * @returns {string} HTML
 */
function invCheckTopHtml(ctx, exp, extras, foundN) {
  const none = ctx.isNone();
  return `<div class="card card-pad" data-css="margin-bottom:10px">
        <b>${esc(invLocLabel(ctx.inv.loc))}</b>${none ? '<div class="muted small">Gefundene Rollen sortierst du im nächsten Schritt einem Lagerort zu.</div>' : ''}
        <div class="muted small">${foundN} von ${exp.length} gefunden${extras.length ? ` · ${extras.length} zusätzlich` : ''}</div>
        <div class="bar" data-css="margin-top:6px"><span class="fill" data-css="display:block;width:${exp.length ? (foundN / exp.length) * 100 : 0}%"></span></div>
      </div>
      <button class="btn primary block" id="i-scan" data-css="margin-bottom:8px">${iconHtml('camera')} Rolle scannen <small>(Karton-Strichcode oder Deckel)</small></button>
      <button class="btn block" id="i-scanmany" data-css="margin-bottom:8px">${
        iconHtml('image')} Mehrere Fotos auf einmal auswerten <small>(erst alle Rollen fotografieren)</small></button>
      <form id="i-codeform" data-css="display:flex;gap:6px;margin-bottom:8px">
        <input type="text" id="i-code" aria-label="Nummer der Rolle" data-usbscan placeholder="Nummer eintippen, z. B. 105" autocomplete="off" autocapitalize="characters"
        spellcheck="false" ` +
          `data-css="flex:1;min-width:0">
        <button class="btn" type="submit">OK</button>
      </form>`;
}
/**
 * Wires the tick-off page (rows, scan, all/reset, cancel, reconciliation).
 * @param {StocktakeContext} ctx
 * @param {Spool[]} exp expected spools
 * @param {Spool[]} extras additionally here
 * @returns {void}
 */
function invWireCheck(ctx, exp, extras) {
  const { inv } = ctx;
  const redraw = () => invDraw(ctx);
  invWireRows(ctx, redraw);
  $('#i-scan').addEventListener('click', () => invScan());
  $('#i-scanmany').addEventListener('click', () => invScanBatch(ctx));
  invFocusCodeField(ctx);
  $('#i-codeform').addEventListener('submit', (ev) => invSubmitTypedCode(ctx, ev));
  $('#i-all').addEventListener('click', () => { inv.found = exp.map((s) => s.id); ctx.save(); redraw(); });
  $('#i-none').addEventListener('click', () => {
    inv.found = [];
    ctx.save();
    redraw();
  });
  $('#i-cancel').addEventListener('click', () => { if (confirm(invCancelQuestion(inv))) {
    store.set('stocktaking', null);
    renderStocktaking();
  } });
  $('#i-codes').addEventListener('click', () => scanEditSortCodes().catch(fail));
  if (!ctx.isNone()) {
    $('#i-new').addEventListener('click', lockedClick(() => invBookNew(ctx, {}, redraw).catch(fail)));
    $('#i-extra').addEventListener('click', () => invPickExtra(ctx));
  }
  $('#i-done').addEventListener('click', lockedClick(() => invReconcile(ctx).catch(fail)));
}
/**
 * Rows of the stocktaking: tapping ticks off/back, the scale opens the remaining weight.
 * @param {StocktakeContext} ctx
 * @param {function(): void} redraw
 * @returns {void}
 */
function invWireRows(ctx, redraw) {
  const { inv, byId } = ctx;
  $$('[data-iback]', view).forEach((b) => b.addEventListener('click', lockedClick(() => invMoveHere(ctx, byId.get(Number(b.dataset.iback))).catch(fail))));
  $$('[data-iid]', view).forEach((row) => row.addEventListener('click', (ev) => {
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-iscale]')) return;
    const id = Number(row.dataset.iid);
    if (!inv.expected.includes(id)) return;
    const i = inv.found.indexOf(id);
    if (i >= 0) inv.found.splice(i, 1); else inv.found.push(id);
    ctx.toField = false;
    ctx.save(); redraw();
  }));
  $$('[data-iscale]', view).forEach((b) => b.addEventListener('click', () => {
    const s = byId.get(Number(b.dataset.iscale));
    if (s) remainingEdit(s, () => { invNoteSaved(ctx, 'weighed', s.id); redraw(); });
  }));
}
/**
 * A plain number is the number of a spool, unless it is remembered as the code of a carton.
 * @param {StocktakeContext} ctx
 * @param {string} code what was typed
 * @returns {Promise<boolean>} true = was a spool, done
 */
async function invTypedNumber(ctx, code) {
  if (!/^#?\d{1,7}$/.test(code)) return false;
  const id = Number(code.replace('#', ''));
  try {
    if (!(await invLoadSpools()).some((s) => s.id === id)) return false;
    if (!code.startsWith('#') && (await api('GET', `codes/${encodeURIComponent(code)}`)).sort) return false;
    await invMarkLabelled(ctx, id);
  } catch (e) { fail(e); }
  return true;
}
/**
 * Number of a spool/box without a barcode (e.g. Filament Unger "C33/023") – is remembered like a barcode
 * @param {StocktakeContext} ctx
 * @param {Event} ev submit
 * @returns {Promise<void>}
 */
async function invSubmitTypedCode(ctx, ev) {
  ev.preventDefault();
  ctx.toField = true;
  const code = inputValue('#i-code').trim().toUpperCase().replace(/\s+/g, '').replace(INV_SCANNER_JUNK, '');
  if (scanTypedLink(code)) { await invHandleCode(ctx, { kind: 'qr', value: code }).catch(fail); return; }
  if (await invTypedNumber(ctx, code)) return;
  if (!INV_CODE_RE.test(code)) { toast('Tippe die Nummer so ein, wie sie draufsteht (z. B. C33/023)'); return; }
  try {
    const sort = await scanSortForCode(code);
    if (sort) await invMarkSort(ctx, sort, code);
  } catch (e) { fail(e); }
}

// ---- Scanning spools: lid QR (exactly this spool) or box barcode (one spool of this type)
/** Same type (manufacturer, material, color; case-insensitive)? @param {Spool|VarietyKey} a @param {Spool|VarietyKey} b @returns {boolean} */
const invSameSort = (a, b) => scanSortName(a).toLowerCase() === scanSortName(b).toLowerCase();
/**
 * Tick off a spool as found (only once).
 * @param {StocktakeState} inv
 * @param {number} id spool ID
 * @returns {void}
 */
const invMarkFound = (inv, id) => { if (!inv.found.includes(id)) inv.found.push(id); };
/**
 * Remembers what the stocktaking has saved already; cancelling does not take it back.
 * @param {StocktakeContext} ctx
 * @param {'moved'|'weighed'|'booked'} kind
 * @param {number} [id] spool, counted once; a new spool has none
 * @returns {void}
 */
function invNoteSaved(ctx, kind, id) {
  const saved = ctx.inv.saved || (ctx.inv.saved = {});
  const list = saved[kind] || (saved[kind] = []);
  if (id === undefined || !list.includes(id)) list.push(id ?? 0);
  ctx.save();
}
/** The question before giving up: it names what stays saved. @param {StocktakeState} inv @returns {string} */
function invCancelQuestion(inv) {
  const { moved = [], weighed = [], booked = [] } = inv.saved || {};
  const lines = [[moved.length, 'hierher umgebucht'], [weighed.length, 'neu gewogen'], [booked.length, 'neu nachgebucht']]
    .filter(([n]) => n).map(([n, what]) => `• ${n} ${plural(Number(n), 'Rolle', 'Rollen')} ${what}`);
  if (!lines.length) return 'Inventur abbrechen? Nichts ändert sich.';
  return `Inventur abbrechen? Nur die Haken verfallen. Schon gespeichert bleibt:\n${lines.join('\n')}`;
}
/**
 * Window for a new spool at the place of the stocktaking. The place may be renamed or deleted while the window is open.
 * @param {StocktakeContext} ctx
 * @param {object} preset values of the new spool
 * @param {Function} after after saving
 * @returns {Promise<void>}
 */
async function invBookNew(ctx, preset, after) {
  if (!await invFollowPlace(ctx)) return;
  const shown = ctx.isNone() ? null : ctx.inv.loc;
  /** Note the new roll for the cancel question, then go on. */
  const booked = () => {
    invNoteSaved(ctx, 'booked');
    return after();
  };
  formEditRecord('spools', { ...preset, status: 'new', weight_g: DEFAULT_SPOOL_G, purchase_date: today(), location: shown }, booked, async (data) => {
    if (!await invFollowPlace(ctx)) return false;
    if (shown && data.location === shown) data.location = ctx.inv.loc;
    return true;
  });
}
/** What another device may have changed on a spool that is moved here with one tap. */
const INV_MOVE_WATCH = ['status', 'location', 'ams_unit_id', 'ams_slot', 'lent_to'];
/**
 * The spool as the server holds it now; asks if it was moved or lent meanwhile, says so if it is used up or deleted.
 * @param {StocktakeContext} ctx
 * @param {Spool} shown
 * @returns {Promise<Spool|null>} null = move nothing
 */
const invSpoolStill = (ctx, shown) => formChangesTap(shown, {
  /** A used-up spool counts as gone. */
  load: async () => { const now = await api('GET', `spools/${shown.id}`); return now.status === 'empty' ? null : now; },
  /** What changed. @param {Spool} seen @param {Spool} now */
  lines: (seen, now) => spoolChangedLines(seen, now, INV_MOVE_WATCH), redraw: () => invDraw(ctx) });
/**
 * Move the spool to the stocktaking location and tick it off.
 * @param {StocktakeContext} ctx
 * @param {Spool} shown the spool as the page shows it
 * @param {'scan'} [way] how it was found, for the way of the roll
 * @returns {Promise<boolean>} false = the place is gone, or nothing was moved because another device changed the spool
 */
async function invMoveHere(ctx, shown, way) {
  const { inv } = ctx;
  if (!await invFollowPlace(ctx)) return false;
  const s = await invSpoolStill(ctx, shown);
  if (!s) return false;
  const back = invIsLent(s) ? { lent_to: null, lent_at: null, lent_until: null } : {}; // it is in your hand again
  await api('PUT', `spools/${s.id}`, { location: ctx.isNone() ? null : inv.loc, ...back, ...(way ? { _way: way } : {}) });
  invNoteSaved(ctx, 'moved', s.id);
  if (!inv.expected.includes(s.id)) inv.expected.push(s.id);
  invMarkFound(inv, s.id);
  ctx.save();
  toast(`✓ ${stockSpoolTitle(s)} hierher umgebucht`);
  await invDraw(ctx);
  return true;
}
/** Tick off a scanned spool (lid QR) or, after confirmation, move it here. @param {StocktakeContext} ctx @param {Spool} s @returns {Promise<void>} */
async function invMarkSpool(ctx, s) {
  if (ctx.inv.expected.includes(s.id) && ctx.atLoc(s)) {
    invMarkFound(ctx.inv, s.id);
    ctx.save();
    toast(`✓ ${stockSpoolTitle(s)}`);
    await invDraw(ctx);
    return;
  }
  if (s.status === 'empty') { toast(`${stockSpoolTitle(s)} ist als verbraucht gebucht.${s.cap_no ? ' Deckel neu zuordnen?' : ''}`); return; }
  if (invCountable(s) && ctx.atLoc(s)) { toast(`✓ ${stockSpoolTitle(s)} ist schon als zusätzlich gezählt`); return; }
  if (invIsLent(s)) { if (confirm(`${stockSpoolTitle(s)} ist laut App an ${s.lent_to} verliehen. Ist sie zurück?`)) await invMoveHere(ctx, s, 'scan'); return; }
  if (confirm(`${stockSpoolTitle(s)} liegt laut App in „${s.ams_unit_id ? termsName() : s.location || 'ohne Lagerort'}“. Hierher umbuchen?`)) await invMoveHere(ctx, s, 'scan');
}
/**
 * Code was assigned to the wrong type: undo the tick, delete the assignment, choose the type again
 * @param {StocktakeContext} ctx
 * @param {string} code barcode
 * @param {number} spoolId spool ticked off by mistake
 * @returns {Promise<void>}
 */
async function invFixCode(ctx, code, spoolId) {
  try {
    ctx.inv.found = ctx.inv.found.filter((id) => id !== spoolId); ctx.save();
    await api('DELETE', `codes/${encodeURIComponent(code)}`);
    await invDraw(ctx);
    const sort = await scanAskSortForCode(code);
    if (sort) await invMarkSort(ctx, sort, code);
  } catch (e) { fail(e); }
}
/**
 * Box barcode/number: tick off one expected spool of this type (unopened first).
 * @param {StocktakeContext} ctx
 * @param {VarietyKey} sort
 * @param {string|undefined} code code (for the wrong-type prompt)
 * @returns {Promise<void>}
 */
async function invMarkSort(ctx, sort, code) {
  const { inv } = ctx;
  const name = scanSortName(sort);
  const here = invExpectedNow(ctx).filter((s) => invSameSort(s, sort));
  // unopened first (box barcode = usually a new spool)
  const cand = here.filter((s) => !inv.found.includes(s.id)).sort((a, b) => (a.status === 'new' ? 0 : 1) - (b.status === 'new' ? 0 : 1));
  if (!cand.length) { invOfferOtherSpool(ctx, sort, [...here, ...invExtrasNow(ctx).filter((s) => invSameSort(s, sort))], name); return; }
  inv.found.push(cand[0].id);
  ctx.save();
  const msg = `✓ ${name}: ${here.filter((s) => inv.found.includes(s.id)).length} von ${here.length} hier abgehakt`;
  if (code) actionToast(msg, 'Falsche Sorte?', () => invFixCode(ctx, code, cand[0].id)); else toast(msg);
  await invDraw(ctx);
}
/**
 * none (more) expected: bring another spool of this type here or book a new one
 * @param {StocktakeContext} ctx
 * @param {VarietyKey} sort
 * @param {Spool[]} here spools of this variety at the place
 * @param {string} name variety name
 * @returns {void}
 */
function invOfferOtherSpool(ctx, sort, here, name) {
  const { byId } = ctx;
  const elsewhere = [...byId.values()].filter((s) => s.status !== 'empty' && !invIsLent(s) && invSameSort(s, sort) && !(ctx.atLoc(s) && !s.ams_unit_id));
  formOpenModal({
    title: name,
    body: invOtherSpoolHtml(here, elsewhere),
    submitLabel: 'Schließen', cancelLabel: 'Abbrechen', onSubmit() {},
  });
  $$('#modal [data-mv]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
    formModal.close();
    try { await invMoveHere(ctx, byId.get(Number(b.dataset.mv))); } catch (e) { fail(e); }
  })));
  $('#ms-new').addEventListener('click', () => {
    formModal.close();
    invBookNew(ctx, sort, () => invAddBookedSpool(ctx, sort)).catch(fail);
  });
}
/**
 * Content for an additional spool: other spools of this type to bring here or book anew.
 * @param {Spool[]} here  spools of this type at the location
 * @param {Spool[]} elsewhere  spools of this variety elsewhere
 * @returns {string} HTML
 */
function invOtherSpoolHtml(here, elsewhere) {
  return `<p class="muted small" data-css="margin-top:0">${here.length ? `${plural(here.length, 'Die Rolle dieser Sorte hier ist',
    `Alle ${here.length} Rollen dieser Sorte hier sind`)} schon abgehakt.` : 'Laut App liegt hier keine Rolle dieser Sorte.'} Das ist eine zusätzliche Rolle:</p>
        ${elsewhere.length ? `<div class="card" data-css="max-height:40vh;overflow:auto">${elsewhere.map((s) => `<div class="item">${spoolDot(s, 'sm')}
          <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">laut App: ${esc(s.ams_unit_id ? termsName() : s.location || 'ohne Lagerort')} ·
          ${s.status === 'new'
            ? 'neu' : 'angebrochen'}</div></span>
          <button type="button" class="btn sm" data-mv="${s.id}">Hierher</button></div>`).join(
            '')}</div>` : '<div class="muted small">Keine andere Rolle dieser Sorte im Bestand.</div>'}
        <button type="button" class="btn block" id="ms-new" data-css="margin-top:10px">+ Als neue Rolle hier nachbuchen</button>`;
}
/**
 * After booking anew: add the new spool to the stocktaking as expected and found.
 * @param {StocktakeContext} ctx
 * @param {VarietyKey} sort
 * @returns {Promise<void>}
 */
async function invAddBookedSpool(ctx, sort) {
  const { inv } = ctx;
  const fresh = await invLoadSpools();
  const added = fresh.filter((s) => invSameSort(s, sort) && ctx.atLoc(s) && !inv.expected.includes(s.id)).pop();
  if (added) {
    inv.expected.push(added.id);
    inv.found.push(added.id);
    ctx.save();
  }
  await invDraw(ctx);
}
/**
 * Focus the number input so a handheld scanner writes into it immediately (Enter submits) – only on a computer with a
 * mouse; on a phone the on-screen keyboard would pop up every time. Only after opening, typing or scanning: a click in
 * the list leaves the list where it is.
 * @param {StocktakeContext} ctx
 * @returns {void}
 */
function invFocusCodeField(ctx) {
  if (ctx.toField && window.matchMedia && window.matchMedia('(pointer: fine)').matches) $('#i-code').focus();
  ctx.toField = false;
}

/**
 * Without the function "USB scanner" a scanner types like a keyboard: what arrives outside any field goes to the number
 * field, so it needs no click. With the function the app reads the scan itself (usb-scanner.js).
 * @param {KeyboardEvent} ev
 * @returns {void}
 */
function invTypingToField(ev) {
  if (ev.key?.length !== 1 || ev.key === ' ' || ev.ctrlKey || ev.altKey || ev.metaKey || feat('usb_scanner')) return;
  const field = $('#i-code');
  if (field && document.activeElement === document.body) field.focus({ preventScroll: true });
}

/**
 * Read and evaluate one photo of the multi-selection.
 * @param {StocktakeContext} ctx
 * @param {File} file
 * @returns {Promise<boolean>} true = code recognized
 */
async function invScanOnePhoto(ctx, file) {
  try {
    const r = await scanReadCodeFromFile(file);
    if (r) await invHandleCode(ctx, r);
    return !!r;
  } catch (e) { fail(e); return false; }
}
/**
 * Evaluate several photos at once: each like a single scan, a summary at the end.
 * @param {StocktakeContext} ctx
 * @returns {Promise<void>}
 */
async function invScanBatch(ctx) {
  const files = await scanPickPhotos();
  const failed = [];
  for (const [i, file] of files.entries()) {
    toast(`Foto ${i + 1} von ${files.length} …`);
    if (!await invScanOnePhoto(ctx, file)) failed.push(file.name);
  }
  if (!files.length) return;
  const rest = failed.length ? `. Nicht erkannt: ${failed.slice(0, INV_BATCH_NAMES_SHOWN).join(', ')}${failed.length > INV_BATCH_NAMES_SHOWN ? ' …' : ''}` : '';
  toast(`${files.length - failed.length} von ${files.length} ${plural(files.length, 'Foto', 'Fotos')} erkannt${rest}`);
}
/** Photograph a spool: carton barcode (variety) or lid QR (exactly this spool). @param {StocktakeContext} ctx @returns {Promise<void>} */
async function invScanSpool(ctx) {
  const photo = await scanPickPhoto();
  if (!photo) return;
  try {
    const r = await invReadCode(photo);
    if (r) await invHandleCode(ctx, r);
  } catch (e) { fail(e); }
}
/**
 * Evaluate the scanned code: carton barcode → variety, lid QR → tick off the spool.
 * @param {StocktakeContext} ctx
 * @param {{ kind: string, value: string }} r
 * @returns {Promise<void>}
 */
async function invHandleCode(ctx, r) {
  if (r.kind === 'ean') {
    const sort = await scanSortForCode(r.value);
    if (sort) await invMarkSort(ctx, sort, r.value);
    return;
  }
  const link = parseQrLink(r.value);
  if (link?.kind === 'R') { await invMarkCap(ctx, link.value); return; }
  if (link?.kind === 'S') { await invMarkLabelled(ctx, Number(link.value)); return; }
  toast(link ? INV_OTHER_CODES[link.kind] : 'Kein Layerholm-Code');
}
/** Tick off the spool that carries the scanned lid. @param {StocktakeContext} ctx @param {string} no lid number @returns {Promise<void>} */
async function invMarkCap(ctx, no) {
  const cap = await api('GET', `caps/${encodeURIComponent(no)}`);
  if (!cap.spool) { toast(`Deckel ${cap.no} steckt laut App auf keiner Rolle. Ordne ihn zuerst zu`); return; }
  ctx.byId.set(cap.spool.id, cap.spool);
  await invMarkSpool(ctx, cap.spool);
}
/** Tick off the spool of a spool label (rolls without a lid). @param {StocktakeContext} ctx @param {number} id spool ID @returns {Promise<void>} */
async function invMarkLabelled(ctx, id) {
  const spool = (await invLoadSpools()).find((s) => s.id === id);
  if (!spool) { toast('Diese Rolle gibt es in der App nicht mehr'); return; }
  ctx.byId.set(spool.id, spool);
  await invMarkSpool(ctx, spool);
}

/** Find a spool that the system says is elsewhere and move it here @param {StocktakeContext} ctx @returns {void} */
function invPickExtra(ctx) {
  const { inv, byId } = ctx;
  formOpenModal({
    title: 'Weitere Rolle hier gefunden',
    body: `<input type="search" id="ix-q" aria-label="Rolle suchen" placeholder="Suchen: Farbe, Hersteller, Material …" autocomplete="off">
        <div class="card" id="ix-list" data-css="margin-top:8px;max-height:50vh;overflow:auto"></div>`,
    submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {},
  });
  /** List spools from other storage locations matching the search term. */
  const list = () => {
    const query = inputValue('#ix-q').trim().toLowerCase();
    const rows = [...byId.values()].filter((s) => s.status !== 'empty' && !invIsLent(s) && s.location !== inv.loc && spoolPickHit(s, query)).slice(0, INV_EXTRA_MAX_SHOWN);
    $('#ix-list').innerHTML = rows.map((s) => `<div class="item">${spoolDot(s, 'sm')}
        <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(stockSpoolNo(s))} ·
          im System: ${esc(s.location || (s.ams_unit_id ? termsName() : 'ohne Lagerort'))}</div></span>
        <button type="button" class="btn sm" data-take="${s.id}">Hierher</button></div>`).join('') 
      || `<div class="empty">${query ? 'Nichts gefunden.' : 'Keine Rollen an anderen Orten.'}</div>`;
    /** @type {HTMLButtonElement[]} */ ($$('#ix-list [data-take]')).forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
      if (await invMoveHere(ctx, byId.get(Number(b.dataset.take)))) b.textContent = '✓';
    }, '…', { staysBlocked: true })));
  };
  $('#ix-q').addEventListener('input', list);
  list();
}

// ---- step 3: reconciliation
/**
 * Step 3: show the reconciliation (missing, found, additional) from what the server holds now.
 * @param {StocktakeContext} ctx
 * @returns {Promise<void>}
 */
async function invReconcile(ctx) {
  const { inv } = ctx;
  if (!await invFollowPlace(ctx)) return;
  ctx.places = invPlaceNumbers();
  const fresh = await invLoadSpools();
  ctx.byId.clear(); fresh.forEach((s) => ctx.byId.set(s.id, s));
  const exp = invExpectedNow(ctx), extras = invExtrasNow(ctx);
  const missing = exp.filter((s) => !inv.found.includes(s.id));
  const foundList = exp.filter((s) => inv.found.includes(s.id));
  view.innerHTML = invReconcileHtml(ctx, exp, extras, missing, foundList);
  $('#r-back').addEventListener('click', () => invDraw(ctx));
  $('#r-ok').addEventListener('click', lockedClick(() => invFinish(ctx, exp, extras, missing)));
}
/**
 * Reconciliation page with a choice for each missing spool or spool found without a location.
 * @param {StocktakeContext} ctx
 * @param {Spool[]} exp expected spools
 * @param {Spool[]} extras additionally here
 * @param {Spool[]} missing missing
 * @param {Spool[]} foundList found
 * @returns {string} HTML
 */
function invReconcileHtml(ctx, exp, extras, missing, foundList) {
  const tree = locTree().filter(({ l }) => l.name !== ctx.inv.loc);
  /** Select options for all storage locations (indented by depth). */
  const treeOpts = (prefix) => tree.map(({ l, depth }) => `<option value="${prefix}${esc(l.name)}">${INV_OPTION_INDENT.repeat(depth)}→ ${esc(l.name)}${esc(capText(locUsage(
    l.name)))}</option>`).join('');
  return `
      <div class="card card-pad" data-css="margin-bottom:10px">
        <b>Abgleich ${esc(invLocLabel(ctx.inv.loc))}</b>
        <div class="muted small">${exp.length - missing.length} von ${exp.length} gefunden · ${missing.length} nicht gefunden · ${extras.length} zusätzlich</div>
      </div>
      ${ctx.isNone() && foundList.length ? `<div class="section-title"><span>Gefunden: Lagerort wählen</span><span>${foundList.length}</span></div>
        <div class="card">${foundList.map((s) => `<div class="item inv-miss">${spoolDot(s, 'sm')}
          <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(fmtDate(s.purchase_date))}${s.is_sample ? ' · Probe' : ''}</div></span>
          ${locPickWrap(`<select data-place="${s.id}" aria-label="Lagerort"><option value="">ohne Lagerort lassen</option>
            ${treeOpts('')}</select>`, true)}</div>`).join('')}</div>` : ''}
      ${exp.length ? invMissingHtml(missing, tree.length ? treeOpts('loc:') : '') : '<div class="empty">Laut App liegt hier keine Rolle mehr.</div>'}
      ${extras.length ? `<div class="section-title"><span>Zusätzlich (schon hierher gebucht)</span><span>${extras.length}</span></div>
        <div class="card">${extras.map((s) => `<div class="item">${spoolDot(s, 'sm')}<span class="grow"><b>${esc(stockSpoolTitle(s))}</b></span></div>`).join(
          '')}</div>` : ''}
      ${invLentHtml(invLentHere(ctx))}
      <button class="btn primary block" id="r-ok" data-css="margin-top:14px">Inventur abschließen</button>
      <button class="btn block" id="r-back" data-css="margin-top:8px">‹ Zurück zum Abhaken</button>`;
}
/**
 * Section „Fehlt“: search again for each missing spool, book out or rebook.
 * @param {Spool[]} missing
 * @param {string} moveOptions  <option> list of the storage locations (empty if there are none)
 * @returns {string} HTML
 */
function invMissingHtml(missing, moveOptions) {
  return missing.length ? `<div class="section-title"><span>Fehlt</span><span>${missing.length}</span></div>
        <div class="card">${missing.map((s) => `<div class="item inv-miss">${spoolDot(s, 'sm')}
          <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(fmtDate(s.purchase_date))} · ${fmtItemPrice(s.price)}</div></span>
          ${locPickWrap(`<select data-miss="${s.id}" aria-label="Was tun?"><option value="keep">Noch einmal suchen</option>
            <option value="empty">Ausbuchen (leer)</option>${moveOptions}</select>`, true)}</div>`).join('')}</div>
        <p class="muted small" data-css="margin:6px 2px">„Ausbuchen“ markiert die Rolle als leer mit Notiz. Die Kosten bleiben erhalten.</p>`
      : illustrationsEmptyHtml('Alles gefunden.');
}
/**
 * The spools as they are now; of the given ones those that are still here. A spool that was moved, loaded into the AMS, lent out, used up
 * or deleted since the reconciliation appeared (print, other device) is left alone.
 * @param {StocktakeContext} ctx byId gets the fresh spools
 * @param {Spool[]} spools
 * @returns {Promise<Spool[]>}
 */
async function invStillHere(ctx, spools) {
  const fresh = await invLoadSpools();
  ctx.byId.clear(); fresh.forEach((s) => ctx.byId.set(s.id, s));
  return spools.map((s) => ctx.byId.get(s.id)).filter((s) => s && invCountable(s) && ctx.atLoc(s));
}
/** The numbers of the locations by the names the page shows now. @returns {Map<string, number>} */
const invPlaceNumbers = () => new Map(state.locations.map((l) => [l.name, l.id]));
/**
 * A chosen destination under the name it has now.
 * @param {Map<string, number>|undefined} places numbers by the names that stood in the list
 * @param {string} name chosen name
 * @returns {string|null} null = that location does not exist any more
 */
function invDestination(places, name) {
  const id = places?.get(name);
  return (id ? state.locations.find((l) => l.id === id)?.name : state.locations.find((l) => l.name === name)?.name) || null;
}
/**
 * Apply the choice for each missing spool: write off (empty, with note) or move to another location
 * @param {StocktakeContext} ctx
 * @param {Spool[]} still the missing spools that are still here
 * @returns {Promise<{ booked: SpoolChange[], moved: SpoolChange[], lost: number }>} booked out and moved (both for "Rückgängig"),
 *   and how many have a destination that is gone
 */
async function invApplyMissing(ctx, still) {
  const booked = [], moved = [];
  let lost = 0;
  for (const sel of /** @type {HTMLInputElement[]} */ ($$('[data-miss]', view))) {
    const s = still.find((x) => x.id === Number(sel.dataset.miss));
    const choice = sel.value;
    if (!s || choice === 'keep') continue;
    if (!await invFollowPlace(ctx)) break;
    if (choice === 'empty') {
      const saved = await undoable('PUT', `spools/${s.id}`, { status: 'empty', missing_at: today(), missing_prev: `${s.status}|${s.remaining_g ?? ''}`,
        notes: [s.notes, `bei Inventur ${fmtDate(today())} nicht gefunden`].filter(Boolean).join(' · ') });
      booked.push(...saved.undo);
    } else if (choice.startsWith('loc:')) {
      const back = await invMoveMissing(ctx, s, choice.slice(4));
      moved.push(...(back || [])); lost += back ? 0 : 1;
    }
  }
  return { booked, moved, lost };
}
/** Move a missing spool to the chosen place; null = that place is gone. @returns {Promise<SpoolChange[] | null>} */
async function invMoveMissing(ctx, s, chosen) {
  const to = invDestination(ctx.places, chosen);
  return to ? (await undoable('PUT', `spools/${s.id}`, { location: to })).undo : null;
}
/**
 * Finish the stocktaking: sort in, process missing spools, save the result, go to the stock.
 * @param {StocktakeContext} ctx
 * @param {Spool[]} exp expected spools
 * @param {Spool[]} extras additionally here
 * @param {Spool[]} missing missing
 * @returns {Promise<void>}
 */
async function invFinish(ctx, exp, extras, missing) {
  try {
    if (!await invFollowPlace(ctx)) return;
    const still = await invStillHere(ctx, missing);
    const changed = missing.length - still.length, expected = exp.length - changed;
    const sorted = await invPlaceFound(ctx);
    const { booked, moved, lost } = await invApplyMissing(ctx, still);
    const written = [...sorted.changes, ...booked, ...moved];
    if (!await invFollowPlace(ctx)) return invTellStopped(written);
    await api('POST', 'stocktaking', { location: ctx.isNone() ? 'ohne Lagerort' : ctx.inv.loc, expected, found: expected - still.length, missing: still.length,
      extra: extras.length });
    store.set('stocktaking', null);
    undoChange(invSavedText(sorted.changes.length, booked.length, changed, sorted.lost + lost), written);
    await loadSuggest();
    location.hash = '#stock';
  } catch (e) { fail(e); }
}
/**
 * The place was deleted while finishing: the stocktaking is not saved, but what was already written can be taken back.
 * @param {SpoolChange[]} written
 * @returns {void}
 */
function invTellStopped(written) {
  if (!written.length) return;
  undoChange(`Den Lagerort gibt es nicht mehr. Die Inventur ist nicht gespeichert, ${written.length} ${plural(written.length, 'Änderung steht', 'Änderungen stehen')} schon`,
    written);
}
/**
 * The notice after finishing.
 * @param {number} placed sorted in
 * @param {number} booked booked out
 * @param {number} changed changed meanwhile and left alone
 * @param {number} lost not moved, the chosen location is gone
 * @returns {string}
 */
function invSavedText(placed, booked, changed, lost) {
  return `Inventur gespeichert${placed ? ` · ${placed} einsortiert` : ''}${booked ? ` · ${booked} ausgebucht` : ''}${changed
    ? ` · ${changed} inzwischen geändert und nicht angefasst` : ''}${lost ? ` · ${lost} nicht umgebucht, weil es den Lagerort nicht mehr gibt` : ''}`;
}
/**
 * Stocktaking without a storage location: assign found spools to the chosen location.
 * @param {StocktakeContext} ctx byId holds the fresh spools
 * @returns {Promise<{ changes: SpoolChange[], lost: number }>} one change per spool sorted in (for "Rückgängig"), and how many
 *   have a destination that is gone
 */
async function invPlaceFound(ctx) {
  const changes = [];
  let lost = 0;
  for (const sel of /** @type {HTMLInputElement[]} */ ($$('[data-place]', view))) {
    const s = ctx.byId.get(Number(sel.dataset.place));
    if (!sel.value || !s || !invCountable(s) || !ctx.atLoc(s)) continue;
    if (!await invFollowPlace(ctx)) break;
    const to = invDestination(ctx.places, sel.value);
    if (!to) { lost++; continue; }
    changes.push(...(await undoable('PUT', `spools/${s.id}`, { location: to })).undo);
  }
  return { changes, lost };
}

/** Missing stock: spools written off during stocktakings – bring them back if they turn out to be there @returns {Promise<void>} */
async function invDrawMissing() {
  const box = $('#inv-missing');
  if (!box) return;
  let list;
  try { list = await api('GET', 'stocktaking/missing'); } catch (e) {
    box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  if (!$('#inv-missing')) return;
  if (!list.length) { box.innerHTML = ''; return; }
  const fromInventory = list.filter((s) => s.kind === 'stocktaking');
  const recent = list.filter((s) => s.kind !== 'stocktaking');
  box.innerHTML = `
    ${fromInventory.length ? `<div class="section-title"><span>Fehlbestand</span><span>${fromInventory.length} ${fromInventory.length === 1 ? 'Rolle' : 'Rollen'}</span></div>
    <p class="muted small" data-css="margin:0 2px 6px">Bei der Inventur nicht gefunden und ausgebucht. Taucht eine wieder auf: Lagerort wählen und „Doch da“. Sie
      bekommt ihren alten Status zurück und zählt nicht mehr als verbraucht.</p>
    <div class="card">${fromInventory.map(invMissingRowHtml).join('')}</div>` : ''}
    ${recent.length ? `<div class="section-title"><span>Kürzlich als verbraucht gebucht</span><span>${recent.length} ${recent.length === 1 ? 'Rolle' : 'Rollen'}</span></div>
    <p class="muted small" data-css="margin:0 2px 6px">Letzte 14 Tage. Versehentlich ausgebucht? Lagerort wählen und „Doch da“. Ist sie leer: „Stimmt, leer“ nimmt
      sie aus der Liste.</p>
    <div class="card">${recent.map(invMissingRowHtml).join('')}</div>` : ''}`;
  invWireMissingRows(box);
}
/**
 * "Doch da": back into stock at the chosen location, under the name it has now; a deleted one is not written.
 * @param {number} id spool
 * @param {string} chosen name in the list ('' = none)
 * @param {Map<string, number>} places numbers by the names in the list
 * @returns {Promise<void>}
 */
async function invBringBack(id, chosen, places) {
  locationsSet(await api('GET', 'locations'));
  const location = chosen ? invDestination(places, chosen) : '';
  if (location === null) { toast(`Den Lagerort „${chosen}“ gibt es nicht mehr. Wähl einen anderen`); return; }
  const s = await api('POST', 'stocktaking/restore', { id, location });
  toast(`${stockSpoolTitle(s)} ist wieder im Lager${s.location ? ` (${s.location})` : ''}`);
}
/**
 * Storage location select for the actually-there action (current location preselected).
 * @param {string|null} current previous storage location
 * @returns {string} HTML of the <option>s
 */
function invMissingLocationOptions(current) {
  return `<option value="">ohne Lagerort</option>${locTree().map(({ l, depth }) =>
    `<option value="${esc(l.name)}"${l.name === current ? ' selected' : ''}>${INV_OPTION_INDENT.repeat(depth)}${depth ? '› ' : ''}${esc(l.name)}${esc(capText(locUsage(
      l.name)))}</option>`).join('')}`;
}
/**
 * Row of a missing or recently used-up spool with the actually-there and finally-gone actions.
 * @param {StocktakeMissingSpool} s
 * @returns {string} HTML
 */
function invMissingRowHtml(s) {
  return `
      <div class="item miss-row" data-mid="${s.id}">
        ${spoolDot(s, 'sm')}
        <span class="grow"><b>${esc(stockSpoolTitle(s))}</b>${s.is_sample ? ' <span class="pill">Probe</span>' : ''}
          <div class="line2">${s.kind
            === 'stocktaking' ? `fehlt seit ${fmtDate(s.missing_since)}` : `verbraucht am ${fmtDate(s.emptied_at)}`}${s.location ? ` · war in ${esc(locPath(
            s.location))}` : ''} · gekauft ${fmtDate(s.purchase_date)} · ${fmtItemPrice(s.price)}${s.notes ? ` · ${esc(s.notes)}` : ''}</div>
          <div class="miss-act">
            ${locPickWrap(`<select data-mloc="${s.id}" aria-label="Lagerort">${invMissingLocationOptions(s.location)}</select>`)}
            <button class="btn sm primary" data-mback="${s.id}">Doch da</button>
            <button class="btn sm" data-mgone="${s.id}" title="Aus dieser Liste nehmen, bleibt verbraucht">${s.kind
              === 'stocktaking' ? 'Endgültig weg' : 'Stimmt, leer'}</button>
          </div></span>
      </div>`;
}
/**
 * Wires the actually-there and finally-gone actions in the missing stock.
 * @param {HTMLElement} box box #inv-missing
 * @returns {void}
 */
function invWireMissingRows(box) {
  const places = invPlaceNumbers();
  /** @type {HTMLButtonElement[]} */ ($$('[data-mback]', box)).forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
    await invBringBack(Number(b.dataset.mback), inputValue(`[data-mloc="${Number(b.dataset.mback)}"]`, box), places);
    invDrawMissing();
  }, '…', { staysBlocked: true })));
  $$('[data-mgone]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try {
      await api('POST', 'stocktaking/dismiss', { id: Number(b.dataset.mgone) });
      toast('Aus dem Fehlbestand genommen');
      invDrawMissing();
    } catch (e) { fail(e); invDrawMissing(); }
  })));
}
