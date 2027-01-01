'use strict';
/* Layerholm – one place that takes away what this account or these settings cannot use. It watches the page, so nothing has to
   remember it at every button:
   - links and buttons to a page that is switched off (Settings › Features), or that this account may not open, go away. A link inside a
     row or a sentence only stops being a link: the text stays. They come back with the feature.
   - "Nur ansehen": every button and file field goes away unless it is listed in GATE_READ (reading, filtering, export, own account), and
     the fields of forms are locked. The list is an allow list on purpose: a new button that writes is hidden until someone adds it.
   - An account with areas of its own (lib/auth/rights.js): the pages of a removed area are treated the same way, and for "Nur ansehen" the
     pages of an allowed area are not.
   The server stays the real lock (lib/auth/auth.js). Depends on: basics.js (isAdmin), feature-switches.js (routeOff, viewerOnly, feat).
   Classic script: all top-level names are global. */
// Prefix: gate – global names in this file are called gate… or GATE_…

/** What "Nur ansehen" keeps: controls that read, filter, sort, print, export or change only the own account or device. */
const GATE_READ = [
  // navigation, dialogs, notices
  '[data-close]', '[data-sn]', '[data-tab]', 'header button', '.toast button', '[data-dismiss]', '[data-snooze]', '[data-storage-later]', '#more-logout',
  // the guided tour only leads
  '#tour-start', '[data-tour]',
  // lists, filters, views
  '[data-sf]', '[data-sflt]', '[data-kpi]', '[data-fdel]', '[data-fmore]', '#stock-flat-more',
  '[data-gid]', '[data-cat]', '[data-pr]', '[data-g]', '[data-zubcat]', '[data-ptcat]', '[data-fm]', '[data-fpk]', '[data-pf]', '[data-pnz]',
  '[data-psn]', '[data-pt]', '[data-pdiff]', '[data-nozzle]', '[data-lfold]:not([data-lfold="__new"])', '[data-ltag]', '[data-dfilter]', '[data-lgl]',
  '[data-boardfilter]', '[data-tv]', '[data-py]', '[data-full]', '[data-ch-kind]', '[data-av]', '[data-ppick]', '[data-ucollapse]', '[data-dt]', '[data-dv]',
  '[data-ddr]', '[data-pjg]', '[data-wexpand]', '[data-older]', '[data-smore]', '[data-shist]', '[data-gtoggle]', '[data-purchasetab]', '[data-statsmodel]',
  '[data-pfreload]', '[data-kv]', '[data-kn]', '[data-goday]', '[data-kp]', '[data-tt]', '.swatch[data-k]', '[data-mp]', '[data-statstab]', '[data-statsprinter]',
  '[data-mrm]', '[data-mropen]', '[data-ledgeryear]', '[data-lkind]', '[data-df]', '[data-tl-open]', '[data-lpt]', '[data-dby]',
  '[data-projectpick]', // hits of the project search (project-pick.js); a locked list shows none
  // opening something to read it
  '[data-act="card"]', '[data-lu]', '[data-card="usage"]', '[data-card="prices"]', '[data-card="sort"]', '[data-hist]', '[data-open-sp]', '[data-pick]', '[data-shelf]',
  '#accessories-costs', '#salesboard-open',
  '[data-customerid]', '[data-pid]', '[data-pj]', '[data-pd-hid]', '[data-rep]', '[data-pl]', '[data-wview]', '[data-labelkind]', '[data-mlt]', '[data-qt]',
  '#n-dry', '#n-seal', '#n-under', '#n-shelf', '#b-tools', '#b-space', '#b-mix', '#due-next', '#st-news', '#pd-trace', '#variety-copy', '#sort-usage',
  '#stats-models-more', '#lib-loadmore', '#lib-reset', '#pj-more', '#calc-more', '#customer-more', '#arch-more', '#d-more', '#lg-more',
  // export, copy, print
  '#x-csv', '#x-json', '#x-png', '#f-swatch', '#f-pall', '#f-pend', '#f-col-remove', '#fp-col-remove', '#f-reset', '#tr-copy', '#st-update-copy',
  '#what-costs-copy', '#what-costs-share', '#nfc-copy', '#live-refresh', '[data-prcam]', '[data-prcam-big]',
  '#st-again', '#label-all', '#label-none', '[data-qdl]', '[data-mrsave]', '[data-sumsave]',
  '#cmix-go', '#label-print', '#label-image', '#nfw-copy', '#wall-full', '#tab-full', '#tab-cam', '#tab-logout', '[data-skget]',
  // narrow window next to the slicer: it reads and copies only
  '#companion-open', '.companion-row', '.companion-value',
  // layer preview: only looks
  '[data-layers]', '#layers-win :is(button, input, select)',
  '[data-psticker]', '#psticker-print', '#psticker-copy', // sticker of a printer: show, print, copy the address
  '[data-slipopen]', '[data-slipmany]', '[data-slippick]', '#slip-print', '#slip-project', '#slip-print-go', // job slips: read and print
  // own account and device
  '#glance-edit', '#glance-done', '[data-glance-move]', '[data-glance-show]', '[data-dev]', '#acc-logout', '#bar-std', '[data-lup]', '[data-ldown]',
].join(',');
/** Containers of the own account: everything in them stays (the server allows it for every role). */
const GATE_OWN = '[data-grp="account"], [data-grp="display"], #acc-2fa, #acc-passkeys, #acc-bar, #acc-start, [id^="tfa-"], [id^="auth-"]';
/** Read-only buttons that show something (a bar, a mark) stay visible but do nothing. */
const GATE_PLAIN = '.rest-line[data-act="rest"], .pill.wet[data-act="dry"]';
/** Fields outside a form that save as soon as they change. */
const GATE_WRITE = '.prio-sel, [data-iprio], [data-qprio], [data-pq], .hstatus, [data-xpack], [data-mapcode], [data-qphoto-caption]';
/** Links that are a button or the end of a sentence „… →“: gone as a whole. */
const GATE_WHOLE = 'a.btn, .section-title > a.small, .menu-tile, a.card';

/** The pages whose buttons belong to an area; the tabs of the printer page are told apart in gateAreaOf. */
const GATE_PAGES = {
  prints: ['projects', 'queue', 'board', 'calendar', 'maintenance', 'repairs', 'library', 'archive', 'calculation', 'shop-orders'],
  stock: ['stock', 'ams', 'nozzles', 'spool', 'lid', 'compartment', 'stocktaking', 'stock-tools', 'small-parts', 'accessories', 'products', 'labels',
    'variety', 'empty-spools', 'humidity', 'calibration', 'colors'],
  buying: ['purchase', 'goods-receipt', 'order-mail', 'inflow', 'costs'],
  customers: ['customers', 'invoices', 'dunnings', 'mailjob'],
  wishes: ['wishes'],
};
/** The area whose buttons this page carries, '' for a page of none. @param {string} hash address, with # @returns {string} */
function gateAreaOf(hash) {
  const [route, query] = hash.slice(1).split('?');
  if (route === 'printer') return ['', 'live'].includes(new URLSearchParams(query || '').get('t') || '') ? 'printers' : 'prints';
  return Object.keys(GATE_PAGES).find((area) => GATE_PAGES[area].includes(route || 'stock')) || '';
}
/** Is this page read only for this account: its area removed, or "Nur ansehen" without an area that opens it? @returns {boolean} */
function gateLocked() {
  if (typeof me === 'undefined' || !me?.areas) return viewerOnly();
  if (mayStart() && $('#modal [name="own_risk"]')) return false; // the send window of an account that may start
  return areaOff(gateAreaOf(location.hash || '#stock'));
}
/** Buttons that write for an area while they stand on the page of another one */
const GATE_AREA_BUTTONS = {
  buying: '[data-gshop], [data-mshop], [data-ptshop], #q-pshop, #accessories-costs, [data-purchasetab="goods-receipt"]',
  printers: '[data-ctrl], [data-plock-on], [data-plock-off]',
  prints: '[data-np-other], [data-np-today], #waste-scan',
};
/** Hide them when the account lacks their area. @returns {void} */
function gateForeignButtons() {
  Object.entries(GATE_AREA_BUTTONS).forEach(([area, buttons]) => { if (areaOff(area)) $$(buttons).forEach((el) => el.classList.add('gate-off')); });
}
/** Back to a page this account may use: what stayed from the page before shows again. @returns {void} */
function gateRelease() { $$('button.gate-off:not([data-route]), label.btn.gate-off').forEach((el) => el.classList.remove('gate-off')); }

/**
 * Is the page behind this address unavailable for this account?
 * @param {string} hash address, with #
 * @returns {boolean}
 */
function gateRouteOff(hash) {
  const [route, query] = hash.slice(1).split('?');
  if (!route) return false;
  const params = new URLSearchParams(query || '');
  if (route === 'settings') return !isAdmin() && !!params.get('g') && !['account', 'display'].includes(String(params.get('g')));
  if ((viewerOnly() || areaOff('prints')) && (route === 'print' || (route === 'printer' && params.get('t') === 'record'))) return true;
  if (route === 'printer' && params.get('t') === 'queue' && !feat('queue')) return true;
  return routeOff(route);
}
/** A link to a page that is not there: hide it, or keep its text without the link. @param {HTMLAnchorElement} a @returns {void} */
function gateLink(a) {
  const hash = a.getAttribute('href') || a.dataset.gateHref || '';
  const off = gateRouteOff(hash);
  const whole = a.matches(GATE_WHOLE) || /[→›]\s*$/.test(a.textContent || '');
  a.classList.toggle('gate-off', off && whole);
  if (whole) return;
  if (off && a.hasAttribute('href')) { a.dataset.gateHref = hash; a.removeAttribute('href'); }
  if (!off && a.dataset.gateHref) { a.setAttribute('href', a.dataset.gateHref); delete a.dataset.gateHref; }
}
/** Start buttons also stand on pages of no area (workshop tablet, "Wartet auf dich") */
const GATE_START = '[data-op-start], [data-np-start]';
/** A button for an area this account was given, also on the page of another one? @param {Element} el @returns {boolean} */
const gateGranted = (el) => !!me?.areas && ((el.matches(GATE_START) && mayStart())
  || Object.entries(GATE_AREA_BUTTONS).some(([area, buttons]) => el.matches(buttons) && !areaOff(area)));
/** Is this control one that "Nur ansehen" keeps? @param {Element} el @returns {boolean} */
const gateMayRead = (el) => el.matches(GATE_READ) || !!el.closest(GATE_OWN) || gateGranted(el);
/**
 * Buttons, file fields and form fields for "Nur ansehen". The settings page holds only the own account then: it stays as it is.
 * @returns {void}
 */
function gateViewer() {
  if (location.hash.startsWith('#settings')) return;
  $$('button, label.btn').forEach((el) => {
    if (el.matches(GATE_PLAIN)) { /** @type {HTMLButtonElement} */ (el).disabled = true; el.classList.add('gate-plain'); return; }
    el.classList.toggle('gate-off', !gateMayRead(el) && !el.querySelector('input[type="color"]'));
  });
  $$('input[type="file"]').forEach((el) => { if (!gateMayRead(el)) /** @type {HTMLInputElement} */ (el).disabled = true; });
  $$('form :is(input, select, textarea)').forEach((el) => {
    const field = /** @type {HTMLInputElement} */ (el);
    if (field.type !== 'search' && !gateMayRead(field)) field.disabled = true;
  });
  $$(GATE_WRITE).forEach((el) => { /** @type {HTMLInputElement} */ (el).disabled = true; });
  $$('#modal [data-close]').forEach((b) => { if (b.textContent === 'Abbrechen') b.textContent = 'Schließen'; });
}
/** Apply both rules to the whole page. @returns {void} */
function gateApply() {
  $$('a[href^="#"], a[data-gate-href]').forEach((a) => gateLink(/** @type {HTMLAnchorElement} */ (a)));
  $$('[data-route]').forEach((el) => el.classList.toggle('gate-off', gateRouteOff(`#${el.dataset.route}`)));
  if (gateLocked()) gateViewer(); else if (typeof me !== 'undefined' && me?.areas) gateRelease();
  gateForeignButtons();
}
// every redraw is a change of the tree: the observer runs before the browser paints it
new MutationObserver(gateApply).observe(document.documentElement, { childList: true, subtree: true });
