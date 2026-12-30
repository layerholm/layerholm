'use strict';
/* Layerholm – features on/off (Settings › Features, applies to all devices): feat(), routeOff(), applyFeatures()
   and the list with switches. Which features exist is defined only in lib/core/features.js; the server delivers them as
   gen/features.js (FEATURE_LIST). Loaded right after it and needs only FEATURE_LIST at load time.
   Prefix: feat */
/**
 * Appearance for all devices (state.settings.ui)
 * @typedef {{ features?: Object<string,boolean>, bg?: string, bg_dim?: number, bg_blur?: number, emoji?: string, emoji_img?: string, use_img?: boolean, emoji_color?:
 *   string, gfx?: string }} FeatUiCfg
 */

/* ================= Features on/off (applies to all devices) ================= */
// The list of all features is kept by the server (lib/core/features.js). It delivers it as the script gen/features.js
// (FEATURE_LIST), which index.html loads before this file – so the defaults apply even before login.
/**
 * a feature from the server's list
 * @typedef {object} FeatureInfo
 * @property {string} key key (settings.ui.features[key])
 * @property {string} [group] area under Settings › Functions (FEAT_GROUPS_HEAD)
 * @property {string} title name in the settings
 * @property {string} [description] explanation below
 * @property {string[]} [routes] pages that disappear when the feature is off
 * @property {boolean} [defaultOn] false = off by default (missing = on)
 * @property {string} [warning] confirmation when switching on (features that control printers or sockets)
 * @property {'personal'|'friends'|'selling'} [usage] from which usage kind on the function is part of the defaults
 * @property {boolean} [usageFree] freely selectable from this usage kind on
 * @property {string} [titleSlim] name as long as "I sell" is not chosen
 * @property {string} [descriptionSlim] description as long as "I sell" is not chosen
 * @property {[string, string]} [settingsJump] jump target to their settings: [group, field]
 * @property {string[]} [pageJump] button or page elsewhere: [address, link text]
 */
/** @type {FeatureInfo[]} */
const FEAT_INFOS = typeof FEATURE_LIST !== 'undefined' ? FEATURE_LIST : []; // without the script: everything "on" (like unknown keys)
/** key → feature */
const FEAT_BY_KEY = Object.fromEntries(FEAT_INFOS.map((f) => [f.key, f]));
/** page (route) → key of the feature that shows it */
const FEAT_BY_ROUTE = Object.fromEntries(FEAT_INFOS.flatMap((f) => (f.routes || []).map((r) => [legacyValue('route', r), f.key])));
/** Appearance settings for all devices (state.settings.ui). @returns {FeatUiCfg} */
const featUiCfg = () => (state.settings && state.settings.ui) || {};
/**
 * Is the feature switched on? Without a saved choice the default from the server's list applies.
 * @param {string} k key of the feature
 * @returns {boolean}
 */
function feat(k) {
  const f = featUiCfg().features || {};
  if (k in f) return !!f[k];
  const info = FEAT_BY_KEY[k]; // unknown key: on
  return info ? info.defaultOn !== false : true;
}
/**
 * Usage kind (Settings › Printing for others): saved or derived from the switches – with the same function
 * as the server (usageKindOf from gen/features.js). Without the script: "I sell", then everything stays as before.
 * @returns {'personal'|'friends'|'selling'}
 */
function featUsageKind() {
  if (typeof usageKindOf !== 'function') return 'selling';
  return legacyValue('usage', usageKindOf(/** @type {any} */ (FEAT_INFOS), state.settings && state.settings.usage_type, feat));
}
/**
 * Slim interface ("Only for me", "For friends and acquaintances"): no bookkeeping menu, no sales tiles,
 * own names and descriptions (the slim title and description fields – e.g. calculation without margin and VAT).
 * @returns {boolean}
 */
const featSlim = () => featUsageKind() !== 'selling';
/** Small business (§ 19 UStG): no tax rate is shown or applied; stored rates stay for later. @returns {boolean} */
const featSmallBusiness = () => ['1', 'on', 'true'].includes(String((state.settings || {}).biz_small));
/** Note under a settings field whose stored value could not be read. @param {string} key @returns {string} HTML */
const settingsUnreadableHtml = (key) => ((state.settings?.unreadable_settings || []).includes(key)
  ? '<small class="warn-txt">Gespeicherter Wert unlesbar. Es gilt die Vorgabe. Speichern übernimmt sie.</small>' : '');
/** VAT field of the calculation; hidden for a small business, the stored rate stays. @param {SettingsView} st @returns {string} HTML */
const settingsVatFieldHtml = (st) => (featSmallBusiness() ? `<input type="hidden" name="quote_vat_pct" value="${st.quote_vat_pct ?? 0}">`
  : settingsNum('quote_vat_pct', 'MwSt. in der Kalkulation (%)', st.quote_vat_pct ?? 0, '0 = Kleinunternehmer / privat'));
/**
 * Name of a feature in the chosen usage kind (keys stay the same internally).
 * @param {string} k key of the feature
 * @param {string} [fallback] name if the feature is unknown
 * @returns {string}
 */
function featTitle(k, fallback = '') {
  const info = FEAT_BY_KEY[k];
  if (!info) return fallback || k;
  return terms(featSlim() && info.titleSlim ? info.titleSlim : info.title); // name of the multicolor unit (AMS/CFS)
}
/** Description of a feature in the chosen usage kind. @param {FeatureInfo} f @returns {string} */
const featDescription = (f) => terms(featSlim() && f.descriptionSlim ? f.descriptionSlim : f.description || '');
/** Switches that deviate from the presets of the usage kind (empty = exactly the preset) – for "(customized)". @returns {string[]} */
function featDeviations() {
  if (typeof usageDeviations !== 'function') return [];
  return usageDeviations(/** @type {any} */ (FEAT_INFOS), featUsageKind(), feat, usageDefaults);
}
/**
 * "View only" role: no customer and business data (the server does not deliver it anyway)
 * @returns {boolean}
 */
// me not readable: no restriction, the server blocks it itself anyway
function viewerOnly() { try { return typeof me !== 'undefined' && !!me && me.role === 'view'; } catch { return false; } }
/** A hint about something only an admin can change: the words for this account. @type {<T>(admin: T, others: T) => T} */
const byRole = (admin, others) => (isAdmin() ? admin : others);
/** Below "… is switched off": the way to the switch, or who has it. @type {(hash: string) => string} */
const featSwitchHtml = (hash) => byRole(`<a href="${hash}">Einstellungen › Funktionen</a>`, 'Einschalten kann das nur ein Admin.');
/** Pages "Nur ansehen" does not get: customer and business data, pages that only write, and the calculator (no control of it is left for the role) */
const FEAT_VIEWER_OFF = new Set(['customers', 'invoices', 'calculation', 'calculator', 'dunnings', 'goods-receipt', 'order-mail', 'mailjob', 'waiting']);
/** Pages for admins only: for all other roles they count as not existing (no tile, no tab) */
const FEAT_ADMIN_ROUTES = new Set(['guests', 'overhead', 'log']);
/**
 * Is the page switched off (feature off or blocked for "view only")?
 * @param {string} name route name
 * @returns {boolean}
 */
function routeOff(name) {
  if (FEAT_VIEWER_OFF.has(name) && viewerOnly()) return true;
  if (FEAT_ADMIN_ROUTES.has(name) && !isAdmin()) return true;
  // the build instructions for the scale stay while the scale is merely off by default, and go once someone switches it off
  if (name === 'scale-kit' && featUiCfg().features?.scale === false) return true;
  const k = FEAT_BY_ROUTE[name];
  return !!k && !feat(k);
}
/** href attribute of a link to "#page?query", empty while that page is off (the anchor then does nothing). @param {string} hash @returns {string} */
const featHref = (hash) => (routeOff(hash.slice(1).split('?')[0]) ? '' : ` href="${hash}"`);
/**
 * A page named in a sentence: a link while it is on, otherwise the name and the way to switch it on.
 * @param {string} hash "#page?query"
 * @param {string} label name of the page (HTML)
 * @returns {string} HTML
 */
function featPageLink(hash, label) {
  const name = hash.slice(1).split('?')[0];
  if (!routeOff(name)) return `<a href="${hash}">${label}</a>`;
  if (viewerOnly() || !FEAT_BY_ROUTE[name]) return label;
  return `${label} (ausgeschaltet, <a href="${jumpTarget('features', `f_${FEAT_BY_ROUTE[name]}`)}">hier einschalten</a>)`;
}
/** Shows or hides tabs, scan and NFC button according to the enabled features (device.js wraps the function). @returns {void} */
function applyFeatures() {
  let n = 0;
  $$('.tabbar a[data-tab]').forEach((a) => {
    const k = FEAT_BY_ROUTE[a.dataset.tab];
    const on = !k || feat(k);
    a.hidden = !on;
    if (on) n++;
  });
  $('.tabbar').style.setProperty('--tabs', String(n));
  const bug = $('#bug-btn');
  // "Nur ansehen" gets no report buttons, not in the help and not here
  if (bug) bug.hidden = !feat('report_issue') || viewerOnly();
  const sb = $('#scan-btn');
  if (sb) sb.hidden = !feat('qr');
  // read NFC/RFID next to the QR scanner – only where the browser supports NFC (Chrome on Android over HTTPS)
  const nb = $('#nfc-btn');
  if (nb) {
    nb.hidden = !(feat('nfc') && nfcAvailable());
    if (!nb.dataset.wired) { nb.dataset.wired = '1'; nb.addEventListener('click', () => nfcScanDialog()); }
  }
  if (typeof gfxLoadCustomImage === 'function') gfxLoadCustomImage(); // preload own print graphic
  displayApplyBg();
  if (typeof gateApply === 'function') gateApply(); // links to switched-off pages
}

// ---------- Functions ----------
// Sections to expand, in this order. Which feature belongs where is defined only in lib/core/features.js (group field);
// only the icon and heading are here. Unknown or missing group → "More".
/** @type {Array<[string, string, string]>} [key, icon, title] */
const FEAT_GROUPS_HEAD = [
  ['stock', 'stock', 'Lager & Rollen'],
  ['printing', 'printer', 'Drucker & Drucken'],
  ['purchasing', 'purchase', 'Einkauf'],
  ['projects', 'projects', 'Projekte'],
  ['accounting', 'invoices', 'Kunden, Rechnungen & Buchhaltung'],
  ['evaluation', 'analysis', 'Auswertung & Ausgaben'],
  ['integrations', 'plug', 'Anbindungen & Austausch'],
  ['comfort', 'sparkle', 'Komfort & Sicherheit'],
  ['expert', 'alert', 'Für Fortgeschrittene'],
  ['more', '•', 'Weitere'],
];
/**
 * Area of a function under Settings › Functions (unknown or missing → „weitere“).
 * @param {FeatureInfo} f
 * @returns {string} key from FEAT_GROUPS_HEAD
 */
const featGroupOf = (f) => {
  const group = legacyValue('featureGroup', f.group);
  return FEAT_GROUPS_HEAD.some(([key]) => key === group) ? group : 'more';
};
/**
 * Links "⚙ configure" to the settings and "to the button" for a feature whose setup or button stands elsewhere (only shown
 * while it is on – they exist only then). The jump redraws the settings, so forms of a feature that was just switched on appear too.
 * @param {FeatureInfo} f
 * @returns {string} HTML (empty without target)
 */
function featAdjustHtml(f) {
  const links = [f.settingsJump && jumpLinkHtml('Hier einstellen', f.settingsJump[0], f.settingsJump[1]),
    f.pageJump && `<a href="${esc(f.pageJump[0])}">${esc(f.pageJump[1])} ›</a>`].filter(Boolean).join(' · ');
  return links ? `<div class="small feat-set" data-guide data-feinst="${f.key}"${feat(f.key) ? '' : ' hidden'}>${links}</div>` : '';
}
/**
 * One row with a switch per feature; the search finds title, description and the heading of the section. Also for
 * switches elsewhere in the settings (e.g. purchasing & ordering) – saving goes through featToggle.
 * @param {FeatureInfo} f
 * @param {string} area heading of the section
 * @returns {string} HTML
 */
const featRowHtml = (f, area) => `<label class="feat-row" data-frow="${f.key}" data-fq="${esc(featSearchText(f, area))}"><span class="grow"><b>${esc(featTitle(f.key))}</b>${
  featDescription(f) ? `<div class="line2 small muted">${esc(featDescription(f))}</div>` : ''}${featAdjustHtml(f)}</span>`
  + `${grpSwitchHtml(`f_${f.key}`, feat(f.key), `data-feat="${f.key}"`)}</label>`;
/** What the search finds for a switch. @param {FeatureInfo} f @param {string} area @returns {string} */
const featSearchText = (f, area) => `${f.title} ${featTitle(f.key)} ${featDescription(f)} ${area} ${SEARCH_WORDS[f.key] || ''}`.toLowerCase();
/**
 * All features in expandable groups with search and switches.
 * @returns {string} HTML
 */
function featSettingsHtml() {
  /** @type {Array<[string, string, string, string[]]>} */
  const groups = FEAT_GROUPS_HEAD.map(([key, icon, title]) => [key, icon, title, FEAT_INFOS.filter((f) => featGroupOf(f) === key).map((f) => f.key)]);
  const row = featRowHtml;
  const open = store.get('featOpen', {});
  return `<p class="muted small" data-css="margin:0 0 8px">Was du nicht brauchst, verschwindet aus Reitern, „Mehr“ und den Einstellungen. Deine Daten bleiben erhalten.</p>
    <input type="search" class="search" id="feat-q" placeholder="Funktion suchen, z. B. Rechnung" aria-label="Funktion suchen" data-css="margin-bottom:8px">
    <div class="empty small" id="feat-none" hidden>Keine Funktion gefunden.</div>
    ${groups.map(([key, icon, title, keys]) => {
      const list = keys.map((k) => FEAT_BY_KEY[k]).filter(Boolean);
      if (!list.length) return '';
      return `<details class="card feat-grp" data-fgrp="${key}"${open[key] ? ' open' : ''} data-css="margin:0 0 8px">
        <summary><span class="si">${iconHtml(icon)}</span><span class="grow"><b>${title}</b> <span class="muted small" data-fcount="${key}">${list.filter((f) =>
          feat(f.key)).length} von ${list.length} an</span></span><span class="chev">›</span></summary>
        <div>${list.map((f) => row(f, title)).join('')}</div></details>`;
    }).join('')}`;
}
/** Refresh the counter "x of y on" per group @param {HTMLElement} box @returns {void} */
function featUpdateCounts(box) {
  $$('.feat-grp', box).forEach((group) => {
    const switches = $$('[data-feat]', group);
    const counter = $(`[data-fcount="${group.dataset.fgrp}"]`, group);
    if (counter) counter.textContent = `${/** @type {HTMLInputElement[]} */ (switches).filter((x) => x.checked).length} von ${switches.length} an`;
  });
}
/**
 * A search opens the groups with hits; an empty search puts them back as they were before.
 * @param {HTMLDetailsElement} group
 * @param {string} query
 * @param {number} hits
 * @returns {void}
 */
function featOpenForSearch(group, query, hits) {
  if (query) {
    if (group.dataset.wasOpen === undefined) group.dataset.wasOpen = group.open ? '1' : '';
    if (hits) group.open = true;
    return;
  }
  if (group.dataset.wasOpen !== undefined) group.open = !!group.dataset.wasOpen;
  delete group.dataset.wasOpen;
}
/**
 * Search: show matching rows, hide groups without hits, expand groups with hits
 * @param {HTMLElement} box
 * @param {string} query search text, lower case
 * @returns {void}
 */
function featFilter(box, query) {
  let total = 0;
  /** @type {HTMLDetailsElement[]} */ ($$('.feat-grp', box)).forEach((group) => {
    let hits = 0;
    $$('[data-frow]', group).forEach((row) => {
      const match = !query || searchMatches(row.dataset.fq, query);
      row.hidden = !match;
      if (match) hits++;
    });
    group.hidden = !!query && !hits;
    featOpenForSearch(group, query, hits);
    total += hits;
  });
  const none = $('#feat-none', box);
  if (none) none.hidden = !query || total > 0;
}
/**
 * A switch together with dependent features (FEATURE_LIST needs): switching on brings the prerequisites along, switching off
 * takes along features that depend on it. The toggled key comes first.
 * @param {string} key
 * @param {boolean} isOn
 * @returns {Record<string, boolean>}
 */
function featWithDependent(key, isOn) {
  /** @type {Record<string, boolean>} */
  const changes = { [key]: isOn };
  const withItems = isOn ? (FEATURE_LIST.find((f) => f.key === key)?.needs || []).filter((k) => !feat(k))
    : FEATURE_LIST.filter((f) => f.needs?.includes(key) && feat(f.key)).map((f) => f.key);
  withItems.forEach((k) => { changes[k] = isOn; });
  return changes;
}
/**
 * Set all switches of a key (the same switch can appear twice on the page, e.g. under purchasing & ordering)
 * and show "⚙ configure" only when on.
 * @param {string} key
 * @param {boolean} isOn
 * @returns {void}
 */
function featSwitchSet(key, isOn) {
  /** @type {HTMLInputElement[]} */ ($$(`[data-feat="${key}"]`)).forEach((c) => { c.checked = isOn; });
  $$(`[data-feinst="${key}"]`).forEach((e) => { e.hidden = !isOn; });
}
/**
 * Message after toggling, with the features that were toggled along.
 * @param {boolean} isOn
 * @param {string[]} withItems keys of the features that were toggled along
 * @returns {string}
 */
function featToggleText(isOn, withItems) {
  const base = isOn ? 'Eingeschaltet' : 'Ausgeschaltet';
  if (!withItems.length) return base;
  const names = withItems.map((k) => `„${featTitle(k, k)}“`).join(', ');
  return `${base}, dazu ${isOn ? 'eingeschaltet' : 'ausgeschaltet'}: ${names}`;
}
/**
 * Rebuilds the settings page (scroll position and open groups are kept): much on it depends on the features already at build time
 * (channel and mail server under notifications, quote and invoice, extra fields …) and would otherwise stay outdated until the next open.
 * Only on the settings page itself, not in the setup wizard, which shows the same switches.
 * @returns {Promise<void>}
 */
async function featPageNew() {
  if (!$('#set-features') || typeof renderSettings !== 'function') return;
  const y = window.scrollY, query = /** @type {HTMLInputElement|null} */ ($('#feat-q'))?.value || '';
  try { await renderSettings(); } catch (e) { fail(e); return; }
  const search = /** @type {HTMLInputElement|null} */ ($('#feat-q'));
  if (query && search) { search.value = query; featFilter(/** @type {HTMLElement} */ ($('#set-features')), query.trim().toLowerCase()); }
  window.scrollTo(0, y);
}
/** Switching off the gateway or the wishes does not stop the gateway itself (p14c low 5) */
const FEAT_GATEWAY_STAYS = 'Der Gast-Zugang läuft dabei weiter und nimmt Wünsche an. Du siehst sie erst, wenn du hier wieder einschaltest.\n\n'
  + 'Soll der Gast-Zugang nichts mehr annehmen, brich ab und wähle zuerst auf der Seite „Gäste“ die Schaltfläche „Gast-Zugang sperren“.\n\nTrotzdem ausschalten?';
/**
 * Saves a switch and applies the features; on error the switch jumps back.
 * @param {HTMLElement} box
 * @param {HTMLInputElement} checkbox
 * @returns {Promise<void>}
 */
async function featToggle(box, checkbox) {
  const key = checkbox.dataset.feat || '', staysOpen = !checkbox.checked && ['guest_gateway', 'wishes'].includes(key) && feat('guest_gateway');
  const warning = checkbox.checked ? (FEAT_BY_KEY[key] || {}).warning : staysOpen && FEAT_GATEWAY_STAYS; // printer control only after a confirmation
  if (warning && !confirm(warning)) { checkbox.checked = !checkbox.checked; return; }
  try {
    const changes = featWithDependent(checkbox.dataset.feat || '', checkbox.checked);
    state.settings = await api('PUT', 'settings', { ui: { features: changes } });
    Object.entries(changes).forEach(([k, isOn]) => featSwitchSet(k, isOn));
    applyFeatures();
    featUpdateCounts(box);
    if (typeof usageUpdate === 'function') usageUpdate(); // "(customized)" under Printing for others
    toast(featToggleText(checkbox.checked, Object.keys(changes).slice(1)));
    // show/hide groups of the settings
    $$('.set-grp[data-need]').forEach((d) => { d.hidden = !d.dataset.need.split(',').some(feat); });
    await featPageNew();
  } catch (e) { fail(e); checkbox.checked = !checkbox.checked; }
}
/** Wires up expanding, search and switches of the feature list. @param {HTMLElement} box @returns {void} */
function featWireSettings(box) {
  /** @type {HTMLDetailsElement[]} */ ($$('.feat-grp', box)).forEach((d) => d.addEventListener('toggle', () => {
    const open = store.get('featOpen', {});
    open[d.dataset.fgrp] = d.open;
    store.set('featOpen', open);
  }));
  const search = inputEl('#feat-q', box);
  if (search) search.addEventListener('input', () => featFilter(box, search.value.trim().toLowerCase()));
  /** @type {HTMLInputElement[]} */ ($$('[data-feat]', box)).forEach((checkbox) => checkbox.addEventListener('change', () => featToggle(box, checkbox)));
}
