// Prefix: device – global names of this file are called device… or DEVICE_… (tools/global-names.mjs checks this)
/* ================= Device view: phone, tablet or PC (remembered per device) ================= */
// Phone: menu at the bottom. Tablet: narrow bar on the left, wider content. PC: menu on the left with all areas,
// content across the full width. Remembered in the device's browser (localStorage "deviceView") – each device has its own choice.
// If the window gets narrow (e.g. PC window at half width), the layout automatically falls back to the phone bar (style.css).
const DEVICE_DEVICES = [
  ['phone', 'phone', 'Handy', 'Menü unten, alles untereinander, für den Daumen'],
  ['tablet', 'tablet', 'Tablet', 'Schmale Leiste links, mehr Platz für Listen und Karten'],
  ['pc', 'wall', 'PC / Laptop', 'Menü links mit allen Bereichen, Inhalt über die ganze Breite'],
];
// Ask only when nothing else is open: check every 2 s, at most 150 times (5 minutes)
const DEVICE_ASK_RETRY_MS = 2000;
const DEVICE_ASK_MAX_TRIES = 150;
// wait a little after loading so that login and wizard come first
const DEVICE_ASK_START_DELAY_MS = 2500;

/**
 * Current device view according to the root element, default phone.
 * @returns {'phone'|'tablet'|'pc'}
 */
// data-device is set only by early.js and deviceSet(), both exclusively with the phone/tablet/pc values
function deviceMode() { return /** @type {'phone'|'tablet'|'pc'} */ (document.documentElement.dataset.device || 'phone'); }

/** Checks whether a view is already remembered on this device. @returns {boolean} */
function deviceChosen() {
  try { return /^(phone|tablet|pc)$/.test(localStorage.getItem('deviceView') || ''); } catch { return false; } // without storage: never chosen
}

/**
 * Choose the device (phone, tablet, pc) for the layout and remember it in the browser.
 * @param {string} device phone, tablet or pc value – unknown values are ignored
 * @returns {void}
 */
function deviceSet(device) {
  if (!DEVICE_DEVICES.some(([key]) => key === device)) return;
  try { localStorage.setItem('deviceView', device); } catch { /* without storage it applies until reload */ }
  document.documentElement.dataset.device = device;
  delete document.documentElement.dataset.deviceAuto;
  deviceBuildSidebar();
}

/**
 * Selection as buttons (for the query dialog and Settings › Appearance)
 * @param {string} current currently chosen view (highlighted)
 * @returns {string} HTML
 */
function deviceChoiceHtml(current) {
  return `<div class="dev-pick">${DEVICE_DEVICES.map(([key, icon, title, sub]) => `<button type="button" class="dev-opt${current === key ? ' on' : ''}" data-dev="${key}">
    <span class="dev-i" aria-hidden="true">${iconHtml(icon)}</span><b>${title}</b><span class="muted small">${sub}</span></button>`).join('')}</div>`;
}

/** Currently unsuitable to ask: not logged in, a window is open or the setup wizard is running @returns {boolean} */
function deviceAskMustWait() {
  const loggedIn = !!me;
  return !loggedIn || companionStandalone() || /** @type {HTMLDialogElement} */ ($('#modal'))?.open || sessionStorage.getItem('setupWizard') === '1';
}

/** Attaches clicks to the buttons in the open device dialog (instant preview, "Later" is remembered for the session). @returns {void} */
function deviceWireAskDialog() {
  // "Later": do not ask again in this session
  $$('#modal [data-close]').forEach((b) => b.addEventListener('click', () => { if (!deviceChosen()) sessionStorage.setItem('deviceViewLater', '1'); }));
  $$('#modal [data-dev]').forEach((button) => button.addEventListener('click', () => {
    $$('#modal [data-dev]').forEach((x) => x.classList.toggle('on', x === button));
    inputEl('#modal input[name="dev"]').value = button.dataset.dev;
    deviceSet(button.dataset.dev); // show right away what it looks like
  }));
}

/**
 * Ask once as long as nothing is chosen on this device (do not put it over an open window)
 * @param {number} [tries=0] wait attempts so far
 * @returns {void}
 */
function deviceMaybeAsk(tries = 0) {
  if (deviceChosen() || sessionStorage.getItem('deviceViewLater') === '1') return;
  if (deviceAskMustWait()) {
    if (tries < DEVICE_ASK_MAX_TRIES) setTimeout(() => deviceMaybeAsk(tries + 1), DEVICE_ASK_RETRY_MS);
    return;
  }
  const guess = deviceMode();
  formOpenModal({
    title: 'Gerät wählen', submitLabel: 'Passt so', cancelLabel: 'Später',
    body: `<p class="muted small" data-css="margin-top:0">Layerholm passt die Ansicht an. Die Wahl gilt nur für <b>dieses</b> Gerät; Handy, Tablet und PC merken
      sich jeweils ihre eigene. Ändern kannst du sie unter <i>Einstellungen › Darstellung</i>.</p>
      ${deviceChoiceHtml(guess)}<input type="hidden" name="dev" value="${guess}">`,
    /**
     * Remember the chosen view for this device and apply it.
     * @param {Object<string, any>} form Formularwerte (dev)
     * @returns {void}
     */
    onSubmit(form) {
      const device = form.dev || guess;
      deviceSet(device);
      toast(`Ansicht: ${DEVICE_DEVICES.find(([key]) => key === device)[2]}`);
    },
  });
  deviceWireAskDialog();
}

/* ---------- Side bar (tablet/PC) ---------- */
const DEVICE_SIDEBAR_BRAND_HTML =
  '<a class="side-brand" href="#stock" aria-label="Layerholm, zum Lager"><img src="icon.svg" alt="" width="28" height="28"><span>Layerholm</span></a>';

/**
 * Create the logo at the top and the space for the "More" areas at the bottom once; returns the space
 * @param {HTMLElement} nav the navigation bar (.tabbar)
 * @returns {HTMLElement} space for the "More" areas
 */
function deviceSidebarEnsureParts(nav) {
  if (!$('.side-brand', nav)) nav.insertAdjacentHTML('afterbegin', DEVICE_SIDEBAR_BRAND_HTML);
  let moreBox = $('#side-more', nav);
  if (moreBox) return moreBox;
  nav.insertAdjacentHTML('beforeend', '<div class="side-more" id="side-more"></div>');
  moreBox = $('#side-more', nav);
  return moreBox;
}

/**
 * Visible links of a tile group: per tile the first enabled page.
 * If the main page is off, the link leads directly to the first enabled subpage.
 * @param {Array<[string, string, string, string, string[]]>} tiles tiles [href, symbol, title, text, routes]
 * @returns {Array<[string, string, string]>} [href, symbol, title]
 */
function deviceSidebarVisibleLinks(tiles) {
  return tiles.map(([href, icon, title, , routes]) => {
    const firstOn = routes.find((r) => !routeOff(r));
    if (!firstOn) return null;
    return /** @type {[string, string, string]} */ ([routes[0] === firstOn ? href : `#${firstOn}`, icon, title]);
  }).filter(Boolean);
}

/**
 * A group from "More" as a heading with its visible links; empty if everything is switched off.
 * @param {[string, Array<[string, string, string, string, string[]]>]} options [group name, tiles]
 * @returns {string} HTML
 */
function deviceSidebarGroupHtml([group, tiles]) {
  const links = deviceSidebarVisibleLinks(tiles);
  if (!links.length) return '';
  const list = links.map(([href, icon, title]) =>
    `<a class="side-link" href="${href}"><span class="side-i" aria-hidden="true">${iconHtml(icon)}</span><span>${esc(title)}</span>${DEVICE_SIDE_BADGE[href] || ''}</a>`).join('');
  if (group === MORE_RARE_GROUP) return `<details class="side-rare"><summary class="side-group">${esc(group)}</summary>${list}</details>`;
  return `${group ? `<div class="side-group">${esc(group)}</div>` : ''}${list}`;
}
/** Red number on entries of the left menu (filled by the respective page, e.g. wishBadgesShow in print-wishes.js) */
const DEVICE_SIDE_BADGE = { '#wishes': '<i class="badge" data-wish-badge hidden></i>', '#waiting': '<i class="badge" data-wait-badge hidden></i>' };

/**
 * Log out at the bottom of the sidebar, with account name
 * @returns {string} HTML, empty without sign-in
 */
function deviceSidebarLogoutHtml() {
  if (!me) return '';
  return `<div class="side-group">Konto</div><button type="button" class="side-link side-logout" id="side-logout" title="Angemeldet als ${esc(
    me.name)}"><span class="side-i" aria-hidden="true">${iconHtml('logout')}</span><span>Abmelden <small class="muted">(${esc(me.name)})</small></span></button>`;
}

/** The four fixed buttons (more.js) at the end of the left menu on a PC, so that stock and printers stand at the top. @param {HTMLElement} nav @returns {void} */
function deviceSidebarTop(nav) {
  if (!$('#side-top', nav)) $('#side-more', nav)?.insertAdjacentHTML('afterend', '<div class="side-top" id="side-top"></div>');
  const box = $('#side-top', nav);
  if (box) box.innerHTML = deviceMode() === 'pc' ? deviceSidebarGroupHtml(['', moreTopTiles()]) : '';
}

/** Sidebar: the tabs of the bottom bar (selectable per account, tabbar.js) plus – on PC – all areas from "More" @returns {void} */
function deviceBuildSidebar() {
  const nav = $('.tabbar');
  if (!nav) return;
  // own bar per account (tabbar.js): order and selection of the tabs – on PC the top entries
  toolbarApply();
  // determine the active tab again: the previously marked one may now be hidden (e.g. PC → phone: only 5 + "More" left)
  routerMarkActiveTab();
  const moreBox = deviceSidebarEnsureParts(nav);
  deviceSidebarTop(nav);
  quickMenuDraw();
  if (deviceMode() !== 'pc') {
    moreBox.innerHTML = '';
    deviceMarkSidebar();
    updMarkDraw();
    return;
  }
  moreBox.innerHTML = moreMenuGroups().map(deviceSidebarGroupHtml).join('') + deviceSidebarLogoutHtml();
  wishBadgesShow(); // redrawn menu entries get their number again right away
  void waitingUpdateBadge();
  $('#side-logout', moreBox)?.addEventListener('click', lockedClick(() => authLogout()));
  deviceMarkSidebar();
  updMarkDraw();
}

/** Marks the link of the current page and remembers the page on the root element (for the width rules in style.css). @returns {void} */
function deviceMarkSidebar() {
  const current = (location.hash || '#stock').split('?')[0];
  // do not stretch pages with forms and running text across the full width on PC (keep them readable)
  document.documentElement.dataset.page = current.slice(1) || 'stock';
  // only links (log out is a button)
  $$('a.side-link').forEach((a) => {
    const here = (a.getAttribute('href') || '').split('?')[0] === current;
    a.classList.toggle('active', here);
    if (here) a.closest('details')?.setAttribute('open', ''); // the marked page must be visible
    if (here && a.closest('#side-more')) a.scrollIntoView?.({ block: 'nearest' }); // and not half under the lower edge
  });
}
window.addEventListener('hashchange', deviceMarkSidebar);
// Feature on/off also changes the sidebar
// NOTE: overrides applyFeatures() from feature-switches.js with a wrapper (then rebuilds the sidebar).
// Whoever looks for applyFeatures otherwise ends up in the wrong file.
const deviceApplyFeaturesWithoutSidebar = applyFeatures;
/**
 * Wrapper: first apply the feature switches, then rebuild the sidebar.
 * @returns {void}
 * @ts-expect-error TS2630: TypeScript forbids overwriting a function declaration; intended here (wrapper, see above) */
applyFeatures = function () { // eslint-disable-line no-global-assign
  deviceApplyFeaturesWithoutSidebar();
  deviceBuildSidebar();
};
document.addEventListener('DOMContentLoaded', () => {
  deviceBuildSidebar();
  setTimeout(() => deviceMaybeAsk(), DEVICE_ASK_START_DELAY_MS);
});
