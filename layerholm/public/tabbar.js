'use strict';
/* Layerholm – custom bottom bar per user account (feature "bottom_bar").
   Phone: bar at the bottom · tablet: bar on the left · PC: top entries in the left menu (plus the remaining standard tabs there,
   so everything stays visible on the PC). "More" is always last so every page stays reachable.
   Stored on the account on the server (GET/PUT comfort/toolbar endpoint, lib/core/toolbar.js) – applies on all devices of the user.
   Without a custom choice or with the feature switched off: default as in index.html (MAIN_TABS from router.js) – for some
   roles a preset of their own (TOOLBAR_PER_SPOOL, e.g. workshop: tablet, board, calendar, printers), filled up with the default.
   Set by: admins under Settings › Appearance, everyone else under Settings › My account (own account only).
   Badges (red numbers) stay on the tab links and are kept on hidden ones too; "More" shows their sum.
   Provides: toolbarLoad, toolbarApply, toolbarPcMenu, toolbarVisible, toolbarMoreTiles, toolbarSettingHtml, toolbarSettingWire,
   toolbarAccountSection, toolbarDefault.
   Depends on: basics.js (api, $, toast, fail), router.js (MAIN_TABS; routerMarkActiveTab, route only at runtime), feature-switches.js (feat, routeOff),
   device.js (deviceMode; deviceBuildSidebar only at runtime). */
// Prefix: toolbar – global names in this file are called toolbar… or TOOLBAR_… (checked by tools/global-names.mjs)

const TOOLBAR_MAX = 5; // plus "More" = 6 tabs – more do not fit side by side legibly on a narrow phone
const TOOLBAR_STANDARD = MAIN_TABS;
// Selectable areas: [route, label, SVG content (viewBox 0 0 24 24, stroke like the other tabs), badge ID]
// The five standard tabs are already in index.html; toolbarLinksCreate() creates the rest once.
// Must match the server's list of selectable areas in lib/core/toolbar.js (the server rejects unknown ones).
/** @type {Array<[string, string, string, string?]>} */
const TOOLBAR_CHOICE = [
  ['stock', 'Lager', '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/>'],
  ['ams', 'AMS/CFS', '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="7.5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="16.5" cy="12" r="2"/>'],
  ['printer', 'Drucker',
    '<path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2"/><rect x="7" y="14" width="10" height="6" rx="1"/>',
      'printer-badge'],
  ['purchase', 'Einkauf', '<path d="M3 4h2.5l2.2 10.5h10.6L20.5 7H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>', 'shop-badge'],
  ['library', 'Modelle', '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>', 'lib-badge'],
  ['projects', 'Projekte', '<path d="M3.5 7V18a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V9.5A1.5 1.5 0 0 0 19 8h-7l-2-2.5H5A1.5 1.5 0 0 0 3.5 7z"/>'],
  ['board', 'Tafel', '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M9.2 4v16M14.8 4v16M5.6 8h1.6M11.2 8h1.6M16.8 8h1.6M5.6 11.5h1.6M11.2 11.5h1.6"/>'],
  ['calendar', 'Kalender', '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2"/>'],
  ['customers', 'Kunden', '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>'],
  ['invoices', 'Rechnungen', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>'],
  ['analysis', 'Auswertung', '<path d="M4 20h16M7 20v-6M12 20V8M17 20v-9"/>'],
  ['costs', 'Ausgaben', '<circle cx="12" cy="12" r="8.5"/><path d="M15 8.6a4 4 0 1 0 0 6.8M7.5 11h5M7.5 13.5h5"/>'],
  ['maintenance', 'Wartung', '<path d="M14.5 4a4.5 4.5 0 0 0-4.2 6.1L4 16.4 7.6 20l6.3-6.3A4.5 4.5 0 0 0 20 9.5l-2.8 2.8-2.6-.4-.4-2.6L17 6.5A4.5 4.5 0 0 0 14.5 4z"/>'],
  ['stocktaking', 'Inventur', '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 12.5l2.5 2.5 4.5-5"/>'],
  ['colors', 'Farben',
    '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.1 0 1.8-.7 1.8-1.6 0-1.3-1.1-1.7-1.1-2.9 0-1 .8-1.7 1.8-1.7H17a3.5 3.5 0 0 0 3.5-3.5c0-4-3.8-7.3-8.5-7.3z"/><circle cx="7.5" ' +
      'cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>'],
  ['small-parts', 'Kleinteile', '<path d="M12 3.5 19.4 7.75v8.5L12 20.5l-7.4-4.25v-8.5z"/><circle cx="12" cy="12" r="3"/>'],
  ['archive', 'Archiv', '<rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5V18a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V8.5M10 12h4"/>'],
  ['wishes', 'Wünsche', '<path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/>', 'wish-badge'],
  ['waiting', 'Wartet', '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>', 'wait-badge'],
  ['tablet', 'Tablet', '<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M10.5 17.5h3"/>'],
  ['help', 'Hilfe', '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.6a2.4 2.4 0 1 1 3.4 2.2c-.7.3-1.1.9-1.1 1.6v.4"/><path d="M12 16.9v.1"/>'],
];
// Tiles for "More" when a standard tab is not in the bar: [icon, title, subtitle]
/** @type {Record<string, [string, string, string]>} */
const TOOLBAR_MORE_TILE = {
  'stock': ['stock', 'Lager', 'Rollen, Kleinteile, Düsen, Druckplatten, Leerspulen'],
  ams: ['ams', 'AMS/CFS', 'Fächer, Rollen in der Mehrfarb-Einheit, Live-Ansicht'],
  printer: ['printer', 'Drucker', 'Stand der Drucker, Erfassen, Verlauf, Warteschlange'],
  purchase: ['purchase', 'Einkauf', 'Einkaufsliste, Unterwegs, Ware einbuchen, Bestellmail'],
  'library': ['library', 'Modelle', 'Modell-Bibliothek, Druckwünsche, Druckarchiv'],
};
/** @type {string[]|null} own choice of the account (null = default) */
let toolbarOwn = null;

/** Label of an area: the tab for the multicolor unit is called AMS, CFS or AMS/CFS depending on the printers (terms.js). @type {(key: string, label: string) => string} */
const toolbarLabel = (key, label) => (key === 'ams' ? termsTab() : label);

/** Fetch the custom choice from the server (at startup, before applyFeatures). @returns {Promise<void>} */
async function toolbarLoad() {
  if (!me) return;
  try {
    const r = await api('GET', 'comfort/tabbar');
    toolbarOwn = Array.isArray(r && r.tabs) ? r.tabs.map((t) => legacyValue('route', t)) : null;
  } catch { toolbarOwn = null; } // without a response: default bar
}

/**
 * May the area go into the bar right now? (feature on, role may see the page – routeOff checks both)
 * @param {string} key Route
 * @returns {boolean}
 */
const toolbarAvailable = (key) => TOOLBAR_CHOICE.some(([k]) => k === key) && !routeOff(key);

/** Areas of the bar in order: custom choice, otherwise default – each without anything switched off. @returns {string[]} */
function toolbarCurrent() {
  const own = feat('bottom_bar') && toolbarOwn ? toolbarOwn.filter(toolbarAvailable) : [];
  return own.length ? own : toolbarDefault(me ? me.role : '', toolbarAvailable);
}

// Preset per role as long as the account has not chosen anything itself (workshop: what is needed at the workbench).
// Only keys from TOOLBAR_CHOICE; anything switched off is dropped, gaps are filled by the default (MAIN_TABS) up to TOOLBAR_MAX.
/** @type {Record<string, string[]>} */
const TOOLBAR_PER_SPOOL = {
  workshop: ['tablet', 'board', 'calendar', 'printer', 'ams'],
};
/**
 * Bar without a custom choice: the role's preset (otherwise default), without unavailable ones, filled up with the default.
 * @param {string} role Role of the account (admin, workshop, view …)
 * @param {function(string): boolean} available may the area go into the bar?
 * @returns {string[]}
 */
function toolbarDefault(role, available) {
  const start = (Object.hasOwn(TOOLBAR_PER_SPOOL, role) ? TOOLBAR_PER_SPOOL[role] : []).filter(available);
  const rest = TOOLBAR_STANDARD.filter((k) => available(k) && !start.includes(k));
  return [...start, ...rest].slice(0, TOOLBAR_MAX);
}

// The PC menu on the left exists only from this width (style.css: @media (min-width: 700px)); below it the phone bar applies
const TOOLBAR_PC_MIN_WIDTH = '(min-width: 700px)';
/**
 * Is the PC menu on the left shown? Only in the PC view and with enough width – in a narrow window it is the phone bar
 * (at most TOOLBAR_MAX tabs + "More", the rest as tiles under "More").
 * @returns {boolean}
 */
function toolbarPcMenu() {
  return deviceMode() === 'pc' && (typeof matchMedia !== 'function' || matchMedia(TOOLBAR_PC_MIN_WIDTH).matches);
}
/** Window is dragged across the width limit: redo the bar, the marking and an open "More" page. @returns {void} */
function toolbarWidthChanged() {
  if (deviceMode() !== 'pc') return;
  deviceBuildSidebar(); // arranges the bar and marks the active tab
  if ((location.hash || '').split('?')[0] === '#more') route();
}
try { matchMedia(TOOLBAR_PC_MIN_WIDTH).addEventListener('change', toolbarWidthChanged); } catch { /* old browser: applies after reload */ }

/** What this device shows at the top: in the PC menu additionally the remaining standard tabs (the left menu shows everything there). @returns {string[]} */
function toolbarOrder() {
  const tabs = toolbarCurrent();
  if (!toolbarPcMenu()) return tabs;
  return [...tabs, ...TOOLBAR_STANDARD.filter((k) => !tabs.includes(k) && toolbarAvailable(k))];
}

/**
 * Link for an area (same look as the tabs in index.html).
 * @param {[string, string, string, string?]} entry Entry from TOOLBAR_CHOICE
 * @returns {string} HTML
 */
function toolbarLinkHtml([key, label, svg, badge]) {
  return `<a href="#${key}" data-tab="${key}" hidden><svg viewBox="0 0 24 24">${svg}</svg><span>${esc(toolbarLabel(key, label))}</span>${badge
    ? `<i class="badge" id="${badge}" hidden></i>` : ''}</a>`;
}

/**
 * Create missing tab links once (hidden, before "More") and watch the badges.
 * @param {HTMLElement} nav the bar (.tabbar)
 * @param {HTMLElement} more Link „Mehr“
 * @returns {void}
 */
function toolbarLinksCreate(nav, more) {
  if (nav.dataset.toolbar) return;
  nav.dataset.toolbar = '1';
  const missing = TOOLBAR_CHOICE.filter(([key]) => !$(`a[data-tab="${key}"]`, nav));
  more.insertAdjacentHTML('beforebegin', missing.map(toolbarLinkHtml).join(''));
  if (!$('#more-badge', more)) more.insertAdjacentHTML('beforeend', '<i class="badge" id="more-badge" hidden></i>');
  // Numbers on hidden tabs change in the background (purchaseUpdateShopBadge …) → update the sum on "More"
  const watch = new MutationObserver(() => toolbarMoreNumber());
  $$('.badge', nav).filter((b) => b.id !== 'more-badge').forEach((b) => watch.observe(b, { attributes: true, childList: true, characterData: true, subtree: true }));
}

/**
 * Arrange the bar by the choice and show/hide entries (called from deviceBuildSidebar in device.js:
 * after applyFeatures, when the device view changes and after saving).
 * @returns {void}
 */
function toolbarApply() {
  const nav = $('.tabbar'), more = nav && $('a[data-tab="more"]', nav);
  if (!more) return;
  toolbarLinksCreate(nav, more);
  const order = toolbarOrder();
  order.forEach((key) => {
    const a = $(`a[data-tab="${key}"]`, nav);
    if (a) nav.insertBefore(a, more);
  });
  $$('a[data-tab]', nav).filter((a) => a !== more).forEach((a) => {
    a.hidden = !order.includes(a.dataset.tab);
    a.toggleAttribute('data-bar-off', a.hidden && toolbarAvailable(a.dataset.tab)); // there but not chosen → counts towards „Mehr“
  });
  nav.style.setProperty('--tabs', String(order.length + 1));
  toolbarTabLabel(nav);
  toolbarMoreNumber();
}

/**
 * Update the label of the multicolor-unit tab (printers or setting have changed).
 * @param {ParentNode} [nav] the bar
 * @returns {void}
 */
function toolbarTabLabel(nav = document) {
  const a = nav.querySelector('a[data-tab="ams"] span');
  if (a && a.textContent !== termsTab()) a.textContent = termsTab();
}

/** Visible tabs (without "More") – for marking the active page (routerActiveTabFor in router.js). @returns {string[]} */
function toolbarVisible() {
  return $$('.tabbar a[data-tab]').filter((a) => !a.hidden && a.dataset.tab !== 'more').map((a) => a.dataset.tab);
}

/**
 * Show the sum of the numbers on tabs that are present but not in the bar on "More" (title names the areas).
 * Green (info) if only notices without need for action are included (e.g. scheduled prints).
 * @returns {void}
 */
function toolbarMoreNumber() {
  const mb = $('#more-badge');
  if (!mb) return;
  // „Wartet auf dich“ counts what the other numbers already count: it stays out of the sum
  const parts = $$('.tabbar a[data-bar-off] .badge').filter((b) => b.id !== 'wait-badge' && !b.hidden && Number(b.textContent) > 0);
  const sum = parts.reduce((s, b) => s + Number(b.textContent), 0);
  const text = sum ? String(sum) : '';
  if (mb.textContent !== text) mb.textContent = text; // write only on change (the observer would otherwise trigger again)
  if (mb.hidden !== !sum) mb.hidden = !sum;
  const info = parts.length > 0 && parts.every((b) => b.classList.contains('info'));
  if (mb.classList.contains('info') !== info) mb.classList.toggle('info', info);
  const title = parts.map((b) => `${$('span', b.closest('a')).textContent}: ${b.textContent}`).join(', ');
  const more = mb.closest('a');
  if (more && (more.title || '') !== title) more.title = title ? `Nicht in der Leiste: ${title}` : '';
  toolbarTileNumbers();
}

/**
 * Tiles in the "More" menu (data-tab-count) get the same number as their tab in the bar, even when the tab
 * is hidden: "More" shows the sum, the tile shows where it belongs.
 * @returns {void}
 */
function toolbarTileNumbers() {
  for (const k of $$('[data-tab-count]')) {
    const source = $(`.tabbar a[data-tab="${k.getAttribute('data-tab-count')}"] .badge`);
    const number = source && !source.hidden ? source.textContent : '';
    if (k.textContent !== number) k.textContent = number;
    k.hidden = !Number(number);
    k.classList.toggle('info', !!source && source.classList.contains('info'));
  }
}

/**
 * Tiles for "More": standard tabs that are switched on but not in the bar
 * (otherwise e.g. stock or purchasing would no longer be reachable). Not needed in the PC menu – there they are at the top of the menu;
 * in a narrow PC window (phone bar) they are.
 * @returns {Array<[string, string, string, string, string[]]>} tiles as in MORE_MENU
 */
function toolbarMoreTiles() {
  if (toolbarPcMenu()) return [];
  const tabs = toolbarCurrent();
  return TOOLBAR_STANDARD.filter((k) => !tabs.includes(k) && toolbarAvailable(k))
    .map((k) => /** @type {[string, string, string, string, string[]]} */ ([`#${k}`, ...toolbarTile(k), [k]]));
}

/**
 * Tile for "More" with the current name of the multicolor unit.
 * @param {string} k Area
 * @returns {[string, string, string]} [symbol, title, subtitle]
 */
function toolbarTile(k) {
  const [symbol, heading, text] = TOOLBAR_MORE_TILE[k];
  return [symbol, toolbarLabel(k, heading), terms(text)];
}

/* ---------- Settings › Appearance › Bottom bar ---------- */
// Every change is saved immediately – hence no draft of its own, the section always draws toolbarCurrent().

/**
 * One row of the choice: checkbox, icon, name, up/down arrows (only for chosen ones).
 * @param {[string, string, string, string?]} entry Entry from TOOLBAR_CHOICE
 * @param {string[]} chosen chosen areas in order
 * @returns {string} HTML
 */
function toolbarRowHtml([key, label0, svg], chosen) {
  const label = toolbarLabel(key, label0);
  const pos = chosen.indexOf(key), on = pos >= 0, full = chosen.length >= TOOLBAR_MAX;
  const arrows = on ? `<button type="button" class="icon-btn" data-lup="${key}" aria-label="${esc(label)} nach oben"${pos === 0 ? ' disabled' : ''}>↑</button>
    <button type="button" class="icon-btn" data-ldown="${key}" aria-label="${esc(label)} nach unten"${pos === chosen.length - 1 ? ' disabled' : ''}>↓</button>` : '';
  return `<div class="item bar-row"><label class="grow bar-choice"><input type="checkbox" data-ltab="${key}"${on ? ' checked' : ''}${!on && full ? ' disabled' : ''}>
    <svg class="bar-i" viewBox="0 0 24 24" aria-hidden="true">${svg}</svg><span>${on ? `<b>${pos + 1}.</b> ` : ''}${esc(label)}</span></label>${arrows}</div>`;
}

/**
 * "Bottom bar" section (empty if the feature is off).
 * @returns {string} HTML
 */
function toolbarSettingHtml() {
  if (!feat('bottom_bar') || !me) return '';
  const chosen = toolbarCurrent();
  const rows = [...chosen.map((k) => TOOLBAR_CHOICE.find(([x]) => x === k)), ...TOOLBAR_CHOICE.filter(([k]) => !chosen.includes(k) && toolbarAvailable(k))].filter(Boolean);
  return `<div class="field">Leiste unten <small class="muted">(dein Konto, alle Geräte)</small></div>
    <p class="muted small" data-css="margin:0 0 6px">Bis zu ${TOOLBAR_MAX} Bereiche ankreuzen und mit ↑ ↓ ordnen
      (${chosen.length} von ${TOOLBAR_MAX}). „Mehr“ steht immer zuletzt und enthält alles Übrige.
      Tablet: Leiste links. PC: oben im Menü, darunter weiter alle Bereiche.${me && Object.hasOwn(TOOLBAR_PER_SPOOL, me.role)
    ? ` „Standard“ heißt für dein Konto (${esc(me.role_label || me.role)}): ${toolbarDefault(me.role, toolbarAvailable).map(toolbarName).join(', ')}.` : ''}</p>
    <div class="card" id="bar-set" data-jump="tab-bar">${rows.map((e) => toolbarRowHtml(e, chosen)).join('')}
      <div class="item bar-row muted"><span class="grow bar-choice"><input type="checkbox" checked disabled
        aria-label="Mehr (immer zuletzt)"><span>Mehr (immer zuletzt)</span></span></div></div>
    <button type="button" class="btn sm" id="bar-std" data-css="margin:8px 0 12px">Standard wiederherstellen</button>`;
}

/**
 * Change the choice: tick/untick or move; returns the new list or null (nothing to do).
 * @param {string[]} list previous choice
 * @param {HTMLElement} el tapped element
 * @returns {string[]|null}
 */
function toolbarChange(list, el) {
  const next = [...list], d = el.dataset;
  const key = d.ltab || d.lup || d.ldown, i = next.indexOf(key);
  if (d.ltab) return i >= 0 ? next.filter((k) => k !== key) : [...next, key].slice(0, TOOLBAR_MAX);
  const j = d.lup ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= next.length) return null;
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/**
 * Save, adjust the bar immediately and redraw the section.
 * @param {string[]|null} tabs new choice, null = default
 * @param {function(): void} redraw redraw the section
 * @returns {Promise<void>}
 */
async function toolbarSave(tabs, redraw) {
  try {
        const r = await api('PUT', 'comfort/tabbar', { tabs: tabs });
    toolbarOwn = Array.isArray(r && r.tabs) ? r.tabs.map((t) => legacyValue('route', t)) : null;
    toast(tabs ? 'Leiste gespeichert' : 'Standard-Leiste wiederhergestellt');
  } catch (e) { fail(e); }
  deviceBuildSidebar();
  routerMarkActiveTab();
  redraw();
}

/** Name of an area from TOOLBAR_CHOICE (for notices). @type {(key: string) => string} */
const toolbarName = (key) => toolbarLabel(key, (TOOLBAR_CHOICE.find(([k]) => k === key) || [key, key])[1]);

/**
 * Clicks in the "Bottom bar" section (part of displayWireSettings in appearance.js or toolbarAccountSection).
 * @param {HTMLElement} box Section containing the choice
 * @param {function(): void} [redraw] Redraw the section; default: the whole appearance page (admin)
 * @returns {void}
 */
function toolbarSettingWire(box, redraw = () => {
  box.innerHTML = displaySettingsHtml();
  displayWireSettings(box);
}) {
  const card = $('#bar-set', box);
  if (!card) return;
  card.addEventListener('click', (ev) => {
    const el = /** @type {HTMLElement} */ (ev.target).closest('[data-ltab],[data-lup],[data-ldown]');
    if (!(el instanceof HTMLElement) || (el instanceof HTMLButtonElement && el.disabled)) return;
    const next = toolbarChange(toolbarCurrent(), el);
    if (next && !next.length) {
      toast('Mindestens ein Bereich nötig, sonst bliebe nur „Mehr“');
      redraw();
      return;
    }
    if (next) toolbarSave(next, redraw);
  });
  $('#bar-std', box)?.addEventListener('click', lockedClick(() => toolbarSave(null, redraw)));
}

/**
 * "Bottom bar" section under Settings › My account for accounts without admin right (they do not see the appearance page).
 * Changes only the bar of the own account (PUT comfort/toolbar endpoint); empty if the feature is off.
 * @param {HTMLElement} box Placeholder in authAccountSettingsHtml (auth-ui.js)
 * @returns {void}
 */
function toolbarAccountSection(box) {
  const html = toolbarSettingHtml();
  box.innerHTML = html ? `<div class="section-title"><span>Leiste unten</span></div><div class="card card-pad">${html}</div>` : '';
  toolbarSettingWire(box, () => toolbarAccountSection(box));
}
