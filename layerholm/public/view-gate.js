'use strict';
/* Layerholm – one place that takes away what this account or these settings cannot use. It watches the page, so nothing has to
   remember it at every button:
   - links and buttons to a page that is switched off (Settings › Features), or that this account may not open, go away. A link inside a
     row or a sentence only stops being a link: the text stays. They come back with the feature.
   - "Nur ansehen": every button and file field goes away unless it is listed in GATE_READ (reading, filtering, export, own account), and
     the fields of forms are locked. The list is an allow list on purpose: a new button that writes is hidden until someone adds it.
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
  '[data-sf]', '[data-gid]', '[data-cat]', '[data-pr]', '[data-g]', '[data-zubcat]', '[data-ptcat]', '[data-fm]', '[data-fpk]', '[data-pf]', '[data-pnz]',
  '[data-psn]', '[data-pt]', '[data-pdiff]', '[data-nozzle]', '[data-lfold]:not([data-lfold="__new"])', '[data-ltag]', '[data-dfilter]', '[data-lgl]',
  '[data-boardfilter]', '[data-tv]', '[data-py]', '[data-full]', '[data-ch-kind]', '[data-av]', '[data-ppick]', '[data-ucollapse]', '[data-dt]', '[data-dv]',
  '[data-ddr]', '[data-pjg]', '[data-wexpand]', '[data-older]', '[data-smore]', '[data-shist]', '[data-gtoggle]', '[data-purchasetab]', '[data-statsmodel]',
  '[data-pfreload]', '[data-kv]', '[data-kn]', '[data-goday]', '[data-kp]', '[data-tt]', '.swatch[data-k]', '[data-mp]', '[data-statstab]', '[data-statsprinter]',
  '[data-mrm]', '[data-df]', '[data-lpt]', '[data-dby]',
  // opening something to read it
  '[data-act="card"]', '[data-lu]', '[data-card="usage"]', '[data-card="prices"]', '[data-card="sort"]', '[data-open-sp]', '[data-pick]', '[data-shelf]',
  '#accessories-costs', '#salesboard-open',
  '[data-customerid]', '[data-pid]', '[data-pj]', '[data-pd-hid]', '[data-rep]', '[data-pl]', '[data-wview]', '[data-labelkind]', '[data-mlt]', '[data-qt]',
  '#n-dry', '#n-seal', '#n-under', '#n-shelf', '#b-tools', '#b-space', '#b-mix', '#due-next', '#st-news', '#pd-trace', '#variety-copy', '#sort-usage',
  '#stats-models-more', '#lib-loadmore', '#lib-reset', '#pj-more', '#calc-more', '#customer-more', '#arch-more', '#d-more', '#lg-more',
  // export, copy, print
  '#x-csv', '#x-json', '#x-png', '#f-swatch', '#f-pall', '#f-pend', '#f-col-remove', '#fp-col-remove', '#f-reset', '#tr-copy', '#st-update-copy',
  '#what-costs-copy', '#what-costs-share', '#nfc-copy', '#live-refresh', '[data-prcam]', '[data-prcam-big]',
  '#st-again', '#label-all', '#label-none', '[data-qdl]', '[data-mrsave]',
  '#cmix-go', '#label-print', '#label-image', '#nfw-copy', '#wall-full', '#tab-full', '#tab-cam', '#tab-logout', '[data-skget]',
  // narrow window next to the slicer: it reads and copies only
  '#companion-open', '.companion-row', '.companion-value',
  '[data-psticker]', '#psticker-print', '#psticker-copy', // sticker of a printer: show, print, copy the address
  '[data-slipopen]', '[data-slipmany]', '[data-slippick]', '#slip-print', '#slip-project', '#slip-print-go', // job slips: read and print
  // own account and device
  '#glance-edit', '#glance-done', '[data-glance-move]', '[data-glance-show]', '[data-dev]', '#acc-logout', '#bar-std', '[data-lup]', '[data-ldown]',
].join(',');
/** Containers of the own account: everything in them stays (the server allows it for every role). */
const GATE_OWN = '[data-grp="account"], [data-grp="display"], #acc-2fa, #acc-bar, #acc-start, [id^="tfa-"], [id^="auth-"]';
/** Read-only buttons that show something (a bar, a mark) stay visible but do nothing. */
const GATE_PLAIN = '.rest-line[data-act="rest"], .pill.wet[data-act="dry"]';
/** Fields outside a form that save as soon as they change. */
const GATE_WRITE = '.prio-sel, [data-iprio], [data-qprio], [data-pq], .hstatus, [data-xpack], [data-mapcode], [data-qphoto-caption]';
/** Links that are a button or the end of a sentence „… →“: gone as a whole. */
const GATE_WHOLE = 'a.btn, .section-title > a.small, .menu-tile, a.card';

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
  if (viewerOnly() && (route === 'print' || (route === 'printer' && params.get('t') === 'record'))) return true;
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
/** Is this control one that "Nur ansehen" keeps? @param {Element} el @returns {boolean} */
const gateMayRead = (el) => el.matches(GATE_READ) || !!el.closest(GATE_OWN);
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
  if (viewerOnly()) gateViewer();
}
// every redraw is a change of the tree: the observer runs before the browser paints it
new MutationObserver(gateApply).observe(document.documentElement, { childList: true, subtree: true });
