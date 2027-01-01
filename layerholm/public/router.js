'use strict';
/*
 * Layerholm – page switching (router) and app start.
 * ROUTES maps each address anchor (storage, purchasing …) to the function that draws the page; more.js adds further pages.
 * SUBNAV defines the tabs at the top. On load (DOMContentLoaded – only when ALL scripts are loaded):
 * sign in, apply features, show the first page, keep the numbers on the tabs up to date.
 */
// Prefix: router – global names in this file are called router… or ROUTER_… (tools/global-names.mjs checks this)

/* ---------- Routing ---------- */

// Print tab: number of new jobs from the printer that have not been recorded yet
let routerPrintCounts = { record: 0, history: 0, queue: 0 };
/** Number on the printer tab: new jobs and prints to rate, otherwise planned prints. @returns {Promise<void>} */
async function routerUpdatePrintBadge() {
  try {
    const qOn = feat('queue');
    const [jobs, rv, qc] = await Promise.all([api('GET', 'printer/jobs'), api('GET', 'printreview').catch(() => ({ review: 0 })),
      qOn ? api('GET', 'planned/count').catch(() => ({ open: 0 })) : { open: 0 }]);
    // Print: new jobs from the printer to record · Prints: finished prints to rate
    /** Write a number into a badge; hide it at 0. */
    const set = (id, n) => {
      const b = $(id);
      if (b) { b.textContent = n; b.hidden = !n; }
    };
    // also remember the numbers for the bar at the top of the printer tab
    const record = jobs.filter((/** @type {{ running?: boolean }} */ j) => !j.running).length; // a running print asks for nothing yet
    routerPrintCounts = { record, history: rv.review || 0, queue: qc.open || 0 };
    // red = something to do (record, rate); otherwise green the number of planned prints in the queue
    const todo = viewerOnly() ? 0 : record + (rv.review || 0); // "Nur ansehen" has nothing to record or rate
    set('#printer-badge', todo || routerPrintCounts.queue);
    $('#printer-badge')?.classList.toggle('info', !todo && !!routerPrintCounts.queue);
    // Tooltip/screen reader text: what the number counts ("2 to record · 1 to rate")
    const hint = todo ? [record && `${record} zu erfassen`, rv.review && `${rv.review} zu bewerten`].filter(Boolean).join(' · ')
      : `${routerPrintCounts.queue} geplant`;
    for (const attr of ['title', 'aria-label']) $('#printer-badge')?.setAttribute(attr, hint);
    printerNavBadges();
  } catch { /* the number on the tab is only a hint – try again next time */ }
}

/** Window title without progress (tab-progress.js puts "▶ 42 %" in front). */
let routerBaseTitle = 'Layerholm';
/** Set title bar and window title. @param {string} t @returns {void} */
function routerSetTitle(t) { $('#title').textContent = t; routerBaseTitle = `${t} · Layerholm`; tabpApply(); }
/**
 * Set the short info in the title bar (empty = none). It is plain text; a page can make it clickable afterwards
 * (status page: statusTopinfoLink). Every new call undoes that again.
 * @param {string} t
 * @returns {void}
 */
function routerSetTopinfo(t) {
  const el = $('#topinfo');
  el.textContent = t || (ROUTER_COUNTED.includes(routerLastRoute) ? '\u00a0' : ''); // a counted page keeps the line also while it has nothing to count
  el.onclick = el.onkeydown = null;
  el.removeAttribute('role'); el.removeAttribute('tabindex'); el.removeAttribute('title'); el.classList.remove('topinfo-link');
}

/**
 * Scanned lid (lid page, no=7) or shelf compartment (compartment page, code=1-01): show storage and open the card / filter
 * @param {URLSearchParams|null} qs ?no=<lid number>
 * @returns {Promise<void>}
 */
async function renderLid(qs) {
  await renderStock();
  const no = Number(qs && qs.get('no'));
  history.replaceState(null, '', '#stock');
  if (no > 0) await cardOpenCap(no);
}
/**
 * Scanned compartment: filter storage to the matching storage location and offer the inventory count.
 * @param {URLSearchParams|null} qs ?code=<compartment>
 * @returns {Promise<void>}
 */
async function renderCompartment(qs) {
  const code = String((qs && qs.get('code')) || '').trim();
  // 1. fixed assignment (entered at the storage location), 2. storage location whose name contains the code, 3. the furniture piece
  const loc = code ? await scanResolveCompartmentLocation(code) : null;
  // a label of a compartment („B12-3“) also marks it in the shelf view
  const bin = /^B\d+-\d+$/i.test(code) ? (await api('GET', `labels/map?code=${encodeURIComponent(code)}`).catch(() => null /* without the number nothing is marked */))?.bin : 0;
  binsMark(bin || 0);
  Object.assign(stockUi, { locs: loc ? [loc.name] : [], states: [], q: loc ? '' : code });
  store.set('stockUi', stockUi);
  history.replaceState(null, '', '#stock');
  await renderStock();
  if (!code) return;
  if (!loc) { toast(`Fach ${code}: kein passender Lagerort gefunden`); return; }
  const label = bin ? `Fach ${bin}` : `Fach ${code}`;
  // label scanned with the camera app: from here straight to the inventory count of this compartment
  const inv = store.get('stocktaking', null);
  if (inv && inv.loc === loc.name) actionToast(`${label} · ${loc.name}. Inventur läuft`, 'Weiter zählen', () => { location.hash = '#stocktaking'; });
  else if (!inv) actionToast(`${label} · ${loc.name}`, 'Inventur', () => { location.hash = `#stocktaking?loc=${encodeURIComponent(loc.name)}`; });
  else toast(`${label} · ${loc.name}`);
}
const ROUTES = { 'stock': renderStock, 'goods-receipt': renderGoodsReceipt, 'nozzles': renderNozzles,
  purchase: renderPurchase, costs: renderCosts, 'analysis': renderAnalysis, lid: renderLid,
  compartment: renderCompartment, 'spool': renderSpool, inflow: renderInflow };
// Tabs at the bottom (default); everything else sits under "More". Each account can choose its own bar (tabbar.js).
const MAIN_TABS = ['stock', 'ams', 'printer', 'purchase', 'library'];
// Related pages: tabs at the top (below the title bar) and which bottom tab lights up.
// [route, label] – disabled features drop out; if only one page is left, there are no tabs.
const SUBNAV = [
  // „Fertige Teile“ stands second: at the end of the row it lay outside a phone screen
  { tab: 'stock', items: [['stock', 'Rollen'], ['products', 'Fertige Teile'], ['small-parts', 'Kleinteile'], ['nozzles', 'Düsen & Hotends'], ['plates', 'Druckplatten'],
    ['empty-spools', 'Leerspulen'],
    ['accessories', 'Zubehör']] },
  // if the bottom tab bar is off, "More" shows a tile (old) for the remaining pages
  // Purchasing has its own tabs (purchasing · wishes · incoming · receipt) – no second bar above them (nobar)
  { tab: 'purchase', nobar: true, items: [['purchase', 'Einkaufsliste'], ['inflow', 'Unterwegs'], ['goods-receipt', 'Ware einbuchen'], ['order-mail', 'Bestellmail']],
    alt: ['goods-receipt',
    'Einbuchen & Unterwegs', 'Bestellung einbuchen, Bestellmail, unterwegs'] },
  { tab: 'library', items: [['library', 'Modelle'], ['wishes', 'Druckwünsche'], ['guests', 'Gäste', 'admin'], ['archive', 'Druckarchiv']], alt: ['drawers', 'Druckarchiv',
    'Gedruckte Modelle, nachdrucken'] }, // print wishes have their own tile under More › Printing
  { tab: 'more', items: [['colors', 'Farben'], ['calibration', 'Kalibrierung'], ['profile', 'Filamentprofile']] },
  // Analysis: everything for looking back in one place
  { tab: 'more', items: [['analysis', 'Ausgaben & Verbrauch'], ['print-statistics', 'Druckstatistik'], ['costs', 'Ausgaben'], ['power', 'Strom'],
    ['year-review', 'Jahresrückblick'], ['monthreview', 'Monatsrückblick'], ['badges', 'Abzeichen']] },
  // Working out a price: the two ways first ("quick" or "for a project"), then the list of projects
  { tab: 'more', items: [['calculator', 'Schnell rechnen'], ['calculation', 'Für ein Projekt (Angebot)'], ['projects', 'Projekte'], ['shop-orders', 'Shop']] },
  { tab: 'more', items: [['board', 'Tafel'], ['calendar', 'Kalender']] },
  { tab: 'more', items: [['maintenance', 'Wartung'], ['repairs', 'Reparaturen']] },
  // Accounting (More › Accounting): invoices · reminders · customers
  { tab: 'more', items: [['invoices', 'Rechnungen'], ['dunnings', 'Mahnungen'], ['customers', 'Kunden']] },
  { tab: 'more', items: [['stocktaking', 'Inventur'], ['humidity', 'Luftfeuchte']] },
  { tab: 'more', items: [['status', 'Status & Updates'], ['log', 'Protokoll', 'admin']] },
  { tab: 'more', items: [['help', 'Hilfe & FAQ'], ['pdfs', 'Handbuch & PDFs']] },
];
/**
 * Tab group a page belongs to.
 * @param {string} name route
 * @returns {AppSubnavGroup|undefined}
 */
const routerSubnavOf = (name) => SUBNAV.find((g) => g.items.some(([r]) => r === name));
/**
 * Visible pages of a group: without disabled ones, admin pages only for admins.
 * @param {AppSubnavGroup} g
 * @returns {string[][]} [route, label, permission?]
 */
const routerSubnavItems = (g) => g.items.filter(([r, , only]) => ROUTES[r] && !routeOff(r) && (only !== 'admin' || isAdmin())
  && (r !== 'guests' || routerGuestsTab()));
/** Label of a tab: without sales words where the app is not used for selling. @param {string} r route @param {string} label @returns {string} */
const routerSubnavLabel = (r, label) => (r === 'calculation' && featSlim() ? 'Für ein Projekt' : label);
/** The guests tab stands in the bar only with the guest gateway switched on, with stored guests, or on the page itself. @returns {boolean} */
const routerGuestsTab = () => feat('guest_gateway') || Boolean(state.settings?.guest_data) || location.hash.startsWith('#guests');
/**
 * Draws the tabs at the top for the page's group; no bar for fewer than two pages.
 * @param {string} name route
 * @returns {void}
 */
function routerDrawSubnav(name) {
  const box = document.getElementById('subnav'); if (!box) return;
  const g = routerSubnavOf(name), items = g && !g.nobar ? routerSubnavItems(g) : [];
  if (items.length < 2) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  const typing = box.contains(document.activeElement); // whoever chose a tab by key stays on the row
  box.innerHTML = `<div class="seg block-seg" role="tablist">${items.map(([r, l]) => `<button type="button" role="tab" data-sn="${r}" class="${r === name
    ? 'on' : ''}" aria-selected="${r === name}">${routerSubnavLabel(r, l)}</button>`).join('')}</div>`;
  /** @type {NodeListOf<HTMLElement>} */ (box.querySelectorAll('[data-sn]')).forEach((b) => b.addEventListener('click', () => { if (
    b.dataset.sn !== name) location.hash = `#${b.dataset.sn}`; }));
  routerSubnavShow(box, typing);
}
/**
 * The active tab is in view, the arrow keys walk along the row and the edges show that it goes on.
 * @param {HTMLElement} box the bar
 * @param {boolean} focus put the keyboard on the active tab
 * @returns {void}
 */
function routerSubnavShow(box, focus) {
  const on = /** @type {HTMLElement|null} */ (box.querySelector('.on')), seg = /** @type {HTMLElement|null} */ (box.querySelector('.seg'));
  if (focus) on?.focus({ preventScroll: true });
  on?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  seg?.addEventListener('keydown', routerSubnavKey);
  routerSubnavEdgeHint(seg);
}
/** Arrow keys, Home and End move along the tabs; Enter opens one. @param {KeyboardEvent} e @returns {void} */
function routerSubnavKey(e) {
  const tabs = /** @type {HTMLElement[]} */ ([.../** @type {HTMLElement} */ (e.currentTarget).children]), i = tabs.indexOf(/** @type {HTMLElement} */ (e.target));
  const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (i < 0 || to === undefined) return;
  e.preventDefault();
  tabs[(to + tabs.length) % tabs.length].focus();
}
const ROUTER_SUBNAV_EDGE_PX = 4; // this close to the edge the row counts as fully left or fully right
/**
 * If the tab row overflows the edge (narrow phone), it fades out there: this shows that it continues sideways (l2d2-18).
 * @param {HTMLElement|null} seg tab row
 * @returns {void}
 */
function routerSubnavEdgeHint(seg) {
  if (!seg) return;
  /** Set the left/right classes according to the scroll position. */
  const check = () => {
    seg.classList.toggle('more-links', seg.scrollLeft > ROUTER_SUBNAV_EDGE_PX);
    seg.classList.toggle('more-right', seg.scrollLeft + seg.clientWidth < seg.scrollWidth - ROUTER_SUBNAV_EDGE_PX);
  };
  seg.addEventListener('scroll', check, { passive: true });
  new ResizeObserver(check).observe(seg); // also after turning the phone
  setTimeout(check, 0);
}
let routerLastRoute = '';
let routerRouteSeq = 0, routerRouteDone = 0;
/**
 * disabled feature (Settings › Features) or not released for "view only"
 * @param {string} name route
 * @param {boolean} [led] somebody was led here: the reason is marked like any other place
 * @returns {void}
 */
function routerShowRouteOff(name, led) {
  /** Jump target to the switch of the feature this page shows. @type {(n: string) => string} */
  const routerFeatLink = (n) => jumpTarget('features', FEAT_BY_ROUTE[n] ? `f_${FEAT_BY_ROUTE[n]}` : '');
  const adminOnly = FEAT_ADMIN_ROUTES.has(name) && !isAdmin();
  const noRight = adminOnly || areaPageOff(name);
  const refusal = me?.areas ? 'Dafür hat dieses Konto keine Berechtigung. Ein Admin kann das ändern.' : 'Die Rolle „Nur ansehen“ darf diese Seite nicht öffnen.';
  const reason = adminOnly ? 'Diese Seite ist nur für Admins.' : refusal;
  routerSetTitle(noRight ? 'Nicht freigegeben' : 'Ausgeschaltet'); routerSetTopinfo('');
  view.innerHTML = noRight ? `<div class="empty">${reason}</div>`
    : `<div class="empty">Diese Funktion ist ausgeschaltet.<br>${featSwitchHtml(routerFeatLink(name))}</div>`;
  if (!led) return;
  const why = /** @type {HTMLElement} */ (view.querySelector('.empty'));
  why.dataset.jumpReason = noRight ? (adminOnly ? 'admin' : 'role') : 'feature';
  jumpShow(why);
}
/**
 * Bottom tab that lights up for the page: scanned codes and unknown pages count as storage. If the page itself is in the
 * bar, it lights up; otherwise the first tab of the bar from the same group (SUBNAV, e.g. calendar → board), otherwise "More".
 * The bar is freely selectable per account (tabbar.js) – so what counts is what is currently visible, not MAIN_TABS.
 * @param {string} name route
 * @returns {string} tab at the bottom
 */
function routerActiveTabFor(name) {
  const tabs = toolbarVisible();
  const page = !ROUTES[name] || name === 'lid' || name === 'compartment' || name === 'spool' ? 'stock' : name;
  if (tabs.includes(page)) return page;
  const sg = routerSubnavOf(page);
  const hit = sg && tabs.find((t) => t === sg.tab || sg.items.some(([r]) => r === t));
  return hit || 'more';
}
/**
 * Mark the bottom tab for the current (or given) page.
 * @param {string} [name] route, default: from the address
 * @returns {void}
 */
function routerMarkActiveTab(name = (location.hash || '#stock').slice(1).split('?')[0]) {
  const tab = routerMarkTabChoose(name, routerMarkTab, toolbarVisible());
  routerMarkTab = tab;
  $$('.tabbar a[data-tab]').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
}
/** Bottom tab that is currently lit (empty before the first page). */
let routerMarkTab = '';
/**
 * Which bottom tab should light up. Someone coming from "More" who lands on a page that is not itself in the bar (More › Guests),
 * stays on "More"; otherwise "Models" would suddenly light up although they were never there (audit run 11 D2, ui2-9). If the page itself is in the bar
 * (switching via the tabs at the top), it lights up.
 * @param {string} name route
 * @param {string} soFar tab that was lit on the previous page
 * @param {string[]} visible tabs of the bar (without "More")
 * @returns {string} bottom tab
 */
function routerMarkTabChoose(name, soFar, visible) {
  const tab = routerActiveTabFor(name);
  const page = !ROUTES[name] || name === 'lid' || name === 'compartment' || name === 'spool' ? 'stock' : name;
  return soFar === 'more' && tab !== 'more' && !visible.includes(page) ? 'more' : tab;
}
/** Pages whose counter top right arrives with their data: on a phone it has a line of its own, kept free so that the tabs below do not move */
const ROUTER_COUNTED = ['accessories', 'ams', 'archive', 'badges', 'calibration', 'colors', 'empty-spools', 'library', 'log', 'maintenance', 'monthreview',
  'nozzles', 'power', 'purchase', 'small-parts', 'status', 'wishes', 'year-review'];
/** A small-part label is printed in capital letters (smaller code): write its address the way the pages read it. @returns {string} the address */
function routerFixPartAddress() {
  const link = parseQrLink(location.hash);
  if (link?.kind === 'P') history.replaceState(null, '', `#small-parts?id=${link.value}`);
  return location.hash;
}
/**
 * Old address of a page that is a tab under „Drucker“ now: go there and keep the rest of the address (record, place to lead to).
 * @param {string} tab
 * @returns {(params?: URLSearchParams|null) => void}
 */
const routerToPrinterTab = (tab) => (params) => {
  const rest = new URLSearchParams(params || '');
  rest.delete('t');
  location.replace(`#printer?t=${tab}${rest.size ? `&${rest}` : ''}`);
};
/** Is this still the page in the address? A page that only sends on to another one has nothing to mark, the next one does. @param {string} name @returns {boolean} */
const routerAddressIs = (name) => location.hash.slice(1).split('?')[0] === name;
/** Draw the page for the address (#name?query); fast further tapping overtakes a page that is still loading. @returns {Promise<void>} */
async function route() {
  const seq = ++routerRouteSeq;
  const [name, qs] = (routerFixPartAddress() || '#stock').slice(1).split('?');
  // AMS page always starts with the live view when opened
  if (name === 'ams' && routerLastRoute !== 'ams') amsView = 'live';
  routerLastRoute = name;
  // refresh the number on the "Models" tab on every page change (new files from the network drive folder)
  if (name !== 'library') libraryUpdateBadge();
  if (name !== 'wishes') wishUpdateBadge(); // number of new print wishes in the menu
  // Phase-out mode: old invoices stay readable even when the feature is off (read-only invoice view, usage-kind.js)
  const onlyRead = name === 'invoices' && legacyParam(new URLSearchParams(qs || ''), 'read') === '1' && !viewerOnly();
  const asked = new URLSearchParams(qs || ''); // the place to lead to, before the page rewrites its address (jump-page.js)
  if (routeOff(name) && !onlyRead) { routerShowRouteOff(name, asked.has('f') || asked.has('do')); return; }
  const fn = ROUTES[name] || renderStock; routerMarkActiveTab(name);
  toolbarTabLabel(); // name of the multicolor unit (AMS/CFS) follows the printers and the setting
  routerDrawSubnav(ROUTES[name] ? name : 'stock'); testModeBanner(); routerSetTopinfo(''); // a page without a line top right must not keep the last one
  try { await fn(qs ? new URLSearchParams(qs) : null); } catch (e) {
    console.error(e);
    if (seq === routerRouteSeq) view.innerHTML = `<div class="empty">Fehler beim Laden: ${esc(
    e.message)}</div>`; }
  // meanwhile navigated elsewhere: if the newer page was already done, this one has overwritten it → redraw
  if (seq !== routerRouteSeq) { if (routerRouteDone === routerRouteSeq) route(); return; }
  routerRouteDone = seq;
  window.scrollTo(0, 0); waitingRouted(name, qs); tourAsk(); jumpPage(name, asked, () => seq === routerRouteSeq && routerAddressIs(name));
}
window.addEventListener('hashchange', route);
/**
 * A link leads to another page: a notice about the page left behind goes with it. A notice that comes with a change of the page
 * by the app itself belongs to the new page and stays, and so does the offer „Rückgängig“.
 * @param {Event} ev click, seen before the link acts
 * @returns {void}
 */
function routerDropNotice(ev) {
  const link = /** @type {Element} */ (ev.target)?.closest?.('a[href^="#"]');
  if (!link || link.getAttribute('href') === location.hash) return;
  const t = toastNode();
  if (t.querySelector('.toast-undo')?.textContent !== 'Rückgängig') t.classList.remove('show', 'has-btn');
}
if (typeof document !== 'undefined') document.addEventListener?.('click', routerDropNotice, true);

/**
 * Android: text sent via "Share › Layerholm" (share_target in the manifest) → evaluate as an order email.
 * Take the text straight from the address line and keep it in the tab only briefly.
 * @returns {void}
 */
function routerTakeSharedText() {
  if (legacyValue('path', location.pathname) !== '/share') return;
  const p = new URLSearchParams(location.search);
  const t = [p.get('title'), p.get('text'), p.get('url')].filter(Boolean).join('\n\n').trim();
  try { if (t) sessionStorage.setItem('sharedMail', t); } catch { /* private window without storage: then without text */ }
  history.replaceState(null, '', `/#order-mail${t ? '?shared=1' : ''}`);
}
/**
 * after an update: show "What's new?" once (not at the same time as the setup wizard);
 * if another window is currently open (e.g. "Notes"), show it afterwards
 * @returns {Promise<void>} settles once it has had its turn
 */
function routerScheduleWhatsNew() {
  if (sessionStorage.getItem('setupWizard')) return Promise.resolve();
  let tries = 0;
  return new Promise((done) => {
    /** Show "What's new?" as soon as no other window is open any more. */
    const tryNews = () => {
      if (/** @type {HTMLDialogElement} */ ($('#modal'))?.open) {
        if (++tries < WHATSNEW_MAX_TRIES) setTimeout(tryNews, WHATSNEW_RETRY_MS); else done();
        return;
      }
      statusMaybeWhatsNew().then(done, done);
    };
    setTimeout(tryNews, 1500);
  });
}
/** Keep the numbers on the tabs up to date, even if the app stays open for a long time @returns {void} */
function routerStartBadgeUpdates() {
  purchaseUpdateShopBadge();
  tabpStart(); // progress in the tab title (tab-progress.js)
  routerUpdatePrintBadge();
  /** Models and print wishes: small count queries on the same cycle. */
  const libBadge = () => { libraryUpdateBadge(); wishUpdateBadge(); void waitingUpdateBadge(); };
  libBadge();
  // show new models from the folder promptly (one small count query)
  setInterval(() => { if (!document.hidden) libBadge(); }, LIB_BADGE_INTERVAL_MS);
  // also notice new jobs from the printer when the app stays open
  setInterval(() => { if (!document.hidden) routerUpdatePrintBadge(); }, PRINT_BADGE_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) {
    routerUpdatePrintBadge();
    libBadge();
  } });
}
// Start only when all scripts are loaded (the page files pages.js … more.js add further pages)
window.addEventListener('DOMContentLoaded', async () => {
  routerTakeSharedText();
  // first sign in (or create an admin account on the very first start)
  if (!(await authEnsureLogin())) return;
  scanWire();
  usbscanWire();
  try { await loadSuggest(); } catch (e) { console.warn(e); }
  // own bottom bar (tabbar.js) – fetch before applyFeatures, which arranges the bar afterwards
  await toolbarLoad();
  applyFeatures();
  // own start page (feature "home_page") – only when the app is opened without a specific page
  if (!location.hash || location.hash === '#') {
    const sp = await startPageOf().catch(() => null); // then the usual start page
    if (sp) history.replaceState(null, '', `#${sp}`);
  }
  offlineSetup();
  await route();
  if (!companionStandalone()) routerStartExtras(); // the narrow window next to the slicer has no room for start windows
});
/** After the first page: setup wizard, „What's new“, numbers on the tabs, start hints. @returns {void} */
function routerStartExtras() {
  authMaybeWizard().catch(() => { /* the wizard is optional – the app also runs without it */ });
  const news = routerScheduleWhatsNew();
  scanCheckLost();
  routerStartBadgeUpdates();
  void updMarkRefresh(); // „Update da“ in the menu needs no quiet moment
  // „Update verfügbar“ comes after the other start windows (update-prompt.js)
  Promise.allSettled([news, moreShowStartupAlerts()]).then(updStart);
  badgesCheckNew();
}
