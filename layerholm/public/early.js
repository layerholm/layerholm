/* Runs first (in the <head>). Its own file because the content security policy (CSP) does not allow code directly in the HTML.
   Deliberately old JavaScript (var, function) and without helpers from basics.js – the file runs before all others.
   All top-level names are global; they therefore carry the prefix early… or EARLY_ (shared namespace of all scripts). */
// Prefix: early – global names in this file are called early… or EARLY_… (tools/global-names.mjs checks this)

/* Set colors/style before the first paint (no flash). appearance.js later reuses the early… helpers
   so that time-of-day switching and accent color are computed in exactly one place. */
/** Styles other than the classic one (value of data-style on the root element) – the one list; appearance.js reuses it */
var EARLY_STYLES = ['layerholm', 'glass', 'win', 'workshop', 'compact', 'contrast', 'paper', 'night', 'material', 'mac'];
var EARLY_DEFAULT_LIGHT_AT = '07:00';
var EARLY_DEFAULT_DARK_AT = '19:00';
var EARLY_MINUTES_PER_DAY = 1440;
// WCAG: 4.5 : 1 for normal text; the high-contrast style demands 7 : 1
var EARLY_ACCENT_MIN_CONTRAST = 4.5;
var EARLY_ACCENT_STRONG_CONTRAST = 7;
// reference surfaces for the accent check: slightly darker than white and lighter than the darkest surface (worst case)
var EARLY_LIGHT_REF = [238, 240, 242];
var EARLY_DARK_REF = [44, 46, 50];
var EARLY_ACCENT_STEP = 0.08;
var EARLY_ACCENT_MAX_STEPS = 30;
// share of the accent color in the light accent surface (--accent-soft), stronger on a dark background
var EARLY_ACCENT_SOFT_DARK_PCT = 24;
var EARLY_ACCENT_SOFT_LIGHT_PCT = 15;
/** „HH:MM“ in minutes since midnight; nonsense → fallback value. @param {string|undefined} hhmm @param {string} fallback @returns {number} */
function earlyMinutes(hhmm, fallback) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '') || /^(\d{1,2}):(\d{2})$/.exec(fallback);
  return (Number(m[1]) % 24) * 60 + (Number(m[2]) % 60);
}
/**
 * Is it currently dark according to the configured time of day? The boundaries may cross midnight.
 * @param {{ timeLight?: string, timeDark?: string }} u
 * @param {Date} now
 * @returns {boolean}
 */
function earlyTimeIsDark(u, now) {
  var light = earlyMinutes(u.timeLight, EARLY_DEFAULT_LIGHT_AT), dark = earlyMinutes(u.timeDark, EARLY_DEFAULT_DARK_AT);
  var m = now.getHours() * 60 + now.getMinutes();
  if (light === dark) return false;
  return light < dark ? (m < light || m >= dark) : (m >= dark && m < light);
}
/**
 * Fixed color scheme: 'light', 'dark' or '' (= follow the device).
 * @param {{ theme?: string, timeLight?: string, timeDark?: string }} u
 * @returns {string}
 */
function earlyResolveTheme(u) {
  if (u.theme === 'light' || u.theme === 'dark') return u.theme;
  if (u.theme === 'time') return earlyTimeIsDark(u, new Date()) ? 'dark' : 'light';
  return '';
}
/**
 * Set data-dark when it is currently dark (fixed, by time of day or by the device) – so the new styles
 * need only one rule for dark in style.css instead of two.
 * @param {string} theme result of earlyResolveTheme
 * @returns {boolean} dark?
 */
function earlyMarkDark(theme) {
  var dark = theme ? theme === 'dark' : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) document.documentElement.dataset.dark = '1'; else delete document.documentElement.dataset.dark;
  return dark;
}
/** „#rrggbb“ → [r, g, b] or null. @param {string} hex @returns {number[]|null} */
function earlyRgb(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return null;
  var n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
/** [r, g, b] → „#rrggbb“. @param {number[]} rgb @returns {string} */
function earlyHex(rgb) {
  return '#' + rgb.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join('');
}
/** Relative luminance per WCAG. @param {number[]} rgb @returns {number} */
function earlyLuminance(rgb) {
  var c = rgb.map(function (v) {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
/** Contrast ratio of two colors (1 … 21). @param {number[]} a @param {number[]} b @returns {number} */
function earlyContrast(a, b) {
  var la = earlyLuminance(a), lb = earlyLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/**
 * Make the accent color readable: shift it toward black (light) or white (dark) until it has enough contrast as text on
 * the surfaces. Text ON the accent: black or white, whichever stands out more.
 * @param {string} hex
 * @param {boolean} dark
 * @param {number} min required contrast
 * @returns {{ c: string, t: string }} accent and text on it
 */
function earlyFitAccent(hex, dark, min) {
  var rgb = earlyRgb(hex) || [15, 118, 110], ref = dark ? EARLY_DARK_REF : EARLY_LIGHT_REF, goal = dark ? 255 : 0;
  for (var i = 0; i < EARLY_ACCENT_MAX_STEPS && earlyContrast(rgb, ref) < min; i++) {
    rgb = rgb.map(function (v) { return v + (goal - v) * EARLY_ACCENT_STEP; });
  }
  var onBlack = earlyContrast(rgb, [0, 0, 0]), onWhite = earlyContrast(rgb, [255, 255, 255]);
  return { c: earlyHex(rgb), t: onBlack >= onWhite ? '#000000' : '#ffffff' };
}
/**
 * Chosen own accent color (image, spool, own) or '' for "default". Night mode always stays red.
 * @param {{ style?: string, accent?: string, accentImg?: string, accentSpool?: string, accentOwn?: string }} u
 * @returns {string}
 */
function earlyAccentHex(u) {
  if (u.style === 'night') return '';
  var hex = { image: u.accentImg, spool: u.accentSpool, own: u.accentOwn }[u.accent || ''];
  return earlyRgb(hex) ? hex : '';
}
/**
 * Accent color as a setting directly on the root element – so it beats the values of every style without style.css
 * having to know every combination.
 * @param {object} u displayUiPref
 * @param {boolean} dark
 * @returns {void}
 */
function earlyApplyAccent(u, dark) {
  var st = document.documentElement.style, hex = earlyAccentHex(u);
  if (!hex) {
    st.removeProperty('--accent');
    st.removeProperty('--accent-text');
    st.removeProperty('--accent-soft');
    return;
  }
  var fit = earlyFitAccent(hex, dark, u.style === 'contrast' ? EARLY_ACCENT_STRONG_CONTRAST : EARLY_ACCENT_MIN_CONTRAST);
  st.setProperty('--accent', fit.c);
  st.setProperty('--accent-text', fit.t);
  st.setProperty('--accent-soft', 'color-mix(in srgb, ' + fit.c + ' ' + (dark ? EARLY_ACCENT_SOFT_DARK_PCT : EARLY_ACCENT_SOFT_LIGHT_PCT) + '%, var(--surface))');
}
/**
 * Style of this device: the chosen one, otherwise the last known default of the installation (localStorage.uiStyleDefault).
 * @param {{ style?: string }} u stored appearance
 * @param {string|null} fallback default style last reported by the server
 * @returns {string} style or 'standard'
 */
function earlyStyleOf(u, fallback) {
  var s = u.style === undefined ? fallback : u.style;
  return EARLY_STYLES.indexOf(s) >= 0 ? s : 'standard';
}
/**
 * "Translucent" switch: only with the Layerholm style and only if this device has turned it on.
 * @param {{ lhGlass?: boolean }} u
 * @param {string} style result of earlyStyleOf
 * @returns {void}
 */
function earlyApplyLhGlass(u, style) {
  if (style === 'layerholm' && u.lhGlass) document.documentElement.dataset.lhGlass = '1'; else delete document.documentElement.dataset.lhGlass;
}
/**
 * Default style of the installation: what the server says now (gen/style.js, also before sign-in), else what it said last time.
 * @returns {string|null}
 */
function earlyDefaultStyle() {
  if (typeof EARLY_SERVER_STYLE === 'string' && EARLY_SERVER_STYLE) localStorage.setItem('uiStyleDefault', JSON.stringify(EARLY_SERVER_STYLE));
  return legacyPrefValue('style', JSON.parse(localStorage.getItem('uiStyleDefault') || 'null'));
}
/** Apply the stored appearance (displayUiPref) at once: color scheme, style, accent color. @returns {void} */
function earlyApplyStoredUiPref() {
  try {
    var u = legacyUiPref(JSON.parse(localStorage.getItem('uiPref') || '{}'));
    var theme = earlyResolveTheme(u);
    if (theme) document.documentElement.dataset.theme = theme;
    var style = earlyStyleOf(u, earlyDefaultStyle());
    if (style !== 'standard') document.documentElement.dataset.style = style;
    earlyApplyLhGlass(u, style);
    earlyApplyAccent(u, earlyMarkDark(theme));
  } catch (e) { /* no storage or broken entry: default colors */ }
}
earlyApplyStoredUiPref();

/**
 * Move saved values from old keys to the current ones (a value under the current key stays).
 * @param {Storage} storage
 * @param {Record<string, string>} keys old key -> current key
 * @returns {void}
 */
function earlyMoveKeys(storage, keys) {
  Object.keys(keys).forEach(function (old) {
    var value = storage.getItem(old);
    if (value === null) return;
    if (storage.getItem(keys[old]) === null) storage.setItem(keys[old], value);
    storage.removeItem(old);
  });
}
/** Take over what this browser saved under the keys of earlier versions. @returns {void} */
function earlyMoveStoredKeys() {
  try {
    earlyMoveKeys(localStorage, LEGACY_BROWSER_KEYS.local);
    earlyMoveKeys(sessionStorage, LEGACY_BROWSER_KEYS.session);
  } catch (e) { /* no storage: nothing to take over */ }
}
earlyMoveStoredKeys();

/* Device view (phone, tablet, PC) – remembered per device. Not yet chosen: suggestion by screen, the app then asks
   once (public/device.js). Set before the first paint so the menu does not jump.
   Narrower than the phone width limit → phone; touch or narrower than the tablet width limit → tablet; otherwise PC. */
var EARLY_PHONE_MAX_PX = 700;
var EARLY_TABLET_MAX_PX = 1100;
/** Set the device view (remembered or suggested by screen). @returns {void} */
function earlyApplyDevice() {
  try {
    var dv = localStorage.getItem('deviceView');
    if (Object.prototype.hasOwnProperty.call(LEGACY_DEVICE_VALUES, dv || '')) { dv = LEGACY_DEVICE_VALUES[dv]; localStorage.setItem('deviceView', dv); }
    if (!/^(phone|tablet|pc)$/.test(dv || '')) {
      var ww = window.innerWidth || screen.width, touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
      dv = ww < EARLY_PHONE_MAX_PX ? 'phone' : (touch || ww < EARLY_TABLET_MAX_PX) ? 'tablet' : 'pc';
      document.documentElement.dataset.deviceAuto = '1';
    }
    document.documentElement.dataset.device = dv;
  } catch (e) { document.documentElement.dataset.device = 'phone'; }
}
earlyApplyDevice();

/* Individual style settings on elements: the CSP does not allow style attributes in the HTML (otherwise injected HTML could
   restyle the page). The app therefore writes such settings as data-css="…"; these helpers transfer them
   via the browser's CSS interface (CSSOM, allowed by the CSP). Values with url(), expression(), @import or
   escape characters are discarded. What the script has already set itself is not overwritten.
   The helpers are global (prefix early…) so each function stays small; only applyDataCss is used publicly. */
var EARLY_FORBIDDEN_CSS = /url\s*\(|image-set|expression\s*\(|@import|javascript:|behavior\s*:|-moz-binding|\\/i;
var EARLY_OWN_API_PATH = /^\/api\/[\w\/?=&.%-]+$/;
/** Set one „property: value [!important]“ declaration. @param {HTMLElement} el @param {string} declaration @returns {void} */
function earlyApplyDeclaration(el, declaration) {
  var colon = declaration.indexOf(':');
  if (colon < 1) return;
  var prop = declaration.slice(0, colon).trim(), val = declaration.slice(colon + 1).trim(), priority = '';
  if (/!important$/i.test(val)) { priority = 'important'; val = val.replace(/(?<!\s)\s*!important$/i, ''); }
  if (!prop || !val || el.style.getPropertyValue(prop)) return;
  el.style.setProperty(prop, val, priority);
}
/** Take over the data-css of an element and remove the attribute. @param {HTMLElement} el @returns {void} */
function earlyApplyCss(el) {
  var css = el.getAttribute('data-css');
  el.removeAttribute('data-css');
  if (!css || EARLY_FORBIDDEN_CSS.test(css)) return;
  var declarations = css.split(';');
  for (var i = 0; i < declarations.length; i++) earlyApplyDeclaration(el, declarations[i]);
}
/** Background image only from the app itself (data-bg="/api/…"), because url() is forbidden in data-css. @param {HTMLElement} el @returns {void} */
function earlyApplyBg(el) {
  var src = el.getAttribute('data-bg');
  el.removeAttribute('data-bg');
  if (EARLY_OWN_API_PATH.test(src || '')) el.style.backgroundImage = 'url("' + src + '")';
}
/** Take over data-css and data-bg of a single element. @param {HTMLElement} el @returns {void} */
function earlyApplyOwn(el) {
  if (el.hasAttribute('data-css')) earlyApplyCss(el);
  if (el.hasAttribute('data-bg')) earlyApplyBg(el);
}
/**
 * Take over an element including all descendants.
 * @param {Node & Partial<ParentNode>} root element, document or other node (then nothing to do)
 * @returns {void}
 */
function earlyScan(root) {
  if (!root || !root.querySelectorAll) return;
  if (root.nodeType === 1) earlyApplyOwn(/** @type {HTMLElement} */ (root));
  /** @type {NodeListOf<HTMLElement>} */
  var list = root.querySelectorAll('[data-css]');
  for (var i = 0; i < list.length; i++) earlyApplyCss(list[i]);
  list = root.querySelectorAll('[data-bg]');
  for (var j = 0; j < list.length; j++) earlyApplyBg(list[j]);
}
/** A run without a space that is longer than every normal word, e.g. a path or an address. */
var EARLY_LONG_RUN = /\S{27}/;
/**
 * Mark every element that shows such a run: only there a line may break inside a word (.wrap-any in style.css).
 * @param {Node} node added node
 * @returns {void}
 */
function earlyMarkLong(node) {
  if (node.nodeType === node.TEXT_NODE && node.parentElement && EARLY_LONG_RUN.test(node.nodeValue || '')) node.parentElement.classList.add('wrap-any');
  if (node.nodeType !== node.ELEMENT_NODE || !document.createTreeWalker) return;
  var walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) earlyMarkLong(walker.currentNode);
}
/** Process one DOM change: changed attribute or new nodes. @param {MutationRecord} record @returns {void} */
function earlyHandleMutation(record) {
  if (record.type === 'attributes') { earlyApplyOwn(/** @type {HTMLElement} */ (record.target)); return; }
  for (var j = 0; j < record.addedNodes.length; j++) { earlyScan(record.addedNodes[j]); earlyMarkLong(record.addedNodes[j]); }
}
window.applyDataCss = earlyScan;
new MutationObserver(function (records) {
  for (var i = 0; i < records.length; i++) earlyHandleMutation(records[i]);
}).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-css', 'data-bg'] });
