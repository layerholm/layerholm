'use strict';
/* Layerholm – Styles, accent color and light/dark by time of day (Settings › Appearance, per device in "displayUiPref").
   Loaded after appearance.js and uses its displayUiPref, displayApplyUiPref, displaySegHtml, displayWireChoice and the
   calculation helpers from early.js (earlyMinutes, earlyHex). The look itself lives in style.css (section "additional styles").
   All names start with the file prefix so they do not collide with other files in the shared namespace. */
// Prefix: styles – global names in this file are called styles… or STYLES_… (tools/global-names.mjs checks this)

/** Selectable styles: [value for data-style, name, short hint]; the default style = no data-style */
const STYLES_LIST = [
  ['layerholm', 'Layerholm', 'Petrol und Sand, neues Logo'],
  ['standard', 'Klassisch', 'ruhig, wie bisher'],
  ['glass', 'Glas', 'durchscheinend, schwebende Leiste'],
  ['win', 'Windows 11', 'getönte Flächen, Menü mit Marke'],
  ['workshop', 'Werkstatt', 'große Knöpfe, auch mit Handschuhen'],
  ['compact', 'Kompakt', 'mehr Zeilen auf einen Blick'],
  ['contrast', 'Hoher Kontrast', 'große Schrift, klare Ränder, Symbole'],
  ['paper', 'Papier', 'weiß und schlicht, gut zum Drucken'],
  ['night', 'Nachtmodus Rot', 'sehr dunkel, nur Rot, blendet nicht'],
  ['material', 'Android-ähnlich', 'Pillen-Knöpfe, getönte Flächen'],
  ['mac', 'Mac-ähnlich', 'feine Ränder, helle Seitenleiste'],
];
/** Sources of the accent color @type {Array<[string, string]>} */
const STYLES_ACCENT_MODES = [['standard', 'Standard'], ['image', 'Aus Hintergrundbild'], ['spool', 'Aus Filamentrolle'], ['own', 'Eigene']];
const STYLES_DEFAULT_OWN_ACCENT = '#0f766e';
/** at most this many spool colors to choose from (otherwise the list becomes unwieldy) */
const STYLES_MAX_SPOOL_CHOICES = 40;
/** edge length the background image is scaled down to for counting colors – enough for the main color and fast */
const STYLES_SAMPLE_SIDE = 72;
/** hues in 15-degree steps, three lightness levels each – coarse enough that similar pixels merge */
const STYLES_HUE_BUCKETS = 24;
const STYLES_LIGHT_BUCKETS = 3;
/** pixels with less chroma count as gray; too dark/too light does not count either (would be useless as an accent) */
const STYLES_MIN_CHROMA = 0.18;
const STYLES_MIN_LIGHT = 0.14;
const STYLES_MAX_LIGHT = 0.86;
/** pixels with less opacity (0–255) do not count (transparent areas) */
const STYLES_MIN_ALPHA = 128;
/** the winning color needs at least this much "weight" (sum of chroma), otherwise the image counts as colorless */
const STYLES_MIN_WEIGHT = 6;
/** small buffer after the time-of-day boundary so the timer reliably lands behind it */
const STYLES_BORDER_GRACE_MS = 1500;
const STYLES_MS_PER_MINUTE = 60000;

/* ---------- Night mode: emojis in red ---------- */
/** Signs a font draws in colours of its own, with their joiners */
const STYLES_SIGN = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|[\u{1F300}-\u{1FAFF}])(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/gu;
/** Places whose text must stay plain text, and signs that are wrapped already */
const STYLES_PLAIN_TEXT = 'option, textarea, script, style, svg, night-sign';
/** One sign in its own element, so that style.css can filter it. @param {string} sign @returns {HTMLElement} */
function stylesSignEl(sign) {
  const el = document.createElement('night-sign');
  el.textContent = sign;
  return el;
}
/** Wrap the signs of one text node. Own element names: no rule for "span" hits them. @param {Text} node @returns {void} */
function stylesWrapSigns(node) {
  const parent = node.parentElement;
  const hits = parent && !parent.closest(STYLES_PLAIN_TEXT) ? [...node.data.matchAll(STYLES_SIGN)] : [];
  if (!hits.length) return;
  // one element for one text: flex rows keep one item with its spaces, and a label's first child still reads as its whole name
  const box = document.createElement('night-text');
  let at = 0;
  for (const hit of hits) {
    box.append(node.data.slice(at, hit.index), stylesSignEl(hit[0]));
    at = hit.index + hit[0].length;
  }
  box.append(node.data.slice(at));
  node.replaceWith(box);
}
/** All text below a node (or the text node itself). @param {Node} root @returns {void} */
function stylesRedSigns(root) {
  if (root.nodeType === Node.TEXT_NODE) { stylesWrapSigns(/** @type {Text} */ (root)); return; }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), texts = [];
  while (walk.nextNode()) texts.push(/** @type {Text} */ (walk.currentNode));
  texts.forEach(stylesWrapSigns);
}
const stylesSignWatch = new MutationObserver((changes) => changes.forEach((c) => (c.type === 'characterData' ? [c.target] : [...c.addedNodes]).forEach(stylesRedSigns)));
/** Follow the style: only night mode wraps, what is wrapped stays harmless in the other styles. @returns {void} */
function stylesNightSigns() {
  stylesSignWatch.disconnect();
  if (document.documentElement.dataset.style !== 'night') return;
  stylesRedSigns(document.body);
  stylesSignWatch.observe(document.body, { childList: true, subtree: true, characterData: true });
}
new MutationObserver(stylesNightSigns).observe(document.documentElement, { attributes: true, attributeFilter: ['data-style'] });
stylesNightSigns();

/* ---------- Light/dark by time of day ---------- */
let stylesThemeTimer = 0;
/** Milliseconds until the next boundary (light from / dark from). @param {Date} now @returns {number} */
function stylesMsToNextBorder(now) {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const borders = [earlyMinutes(displayUiPref.timeLight, EARLY_DEFAULT_LIGHT_AT), earlyMinutes(displayUiPref.timeDark, EARLY_DEFAULT_DARK_AT)];
  const waitMin = Math.min(...borders.map((b) => ((b - nowMin + EARLY_MINUTES_PER_DAY) % EARLY_MINUTES_PER_DAY) || EARLY_MINUTES_PER_DAY));
  return waitMin * STYLES_MS_PER_MINUTE - now.getSeconds() * 1000 - now.getMilliseconds();
}
/** Set the timer to the next boundary (only with "by time of day"); displayApplyUiPref calls this anew every time. @returns {void} */
function stylesScheduleTheme() {
  clearTimeout(stylesThemeTimer);
  if (displayUiPref.theme !== 'time') return;
  stylesThemeTimer = setTimeout(displayApplyUiPref, stylesMsToNextBorder(new Date()) + STYLES_BORDER_GRACE_MS);
}
// Sleeping phones/tabs miss timers – so check right away when they become visible
document.addEventListener('visibilitychange', () => { if (!document.hidden && displayUiPref.theme === 'time') displayApplyUiPref(); });
stylesScheduleTheme();

/* ---------- Accent color from the background image ---------- */
/**
 * Hue 0…1 of a pixel (max/min already known, max > min).
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @param {number} max
 * @param {number} min
 * @returns {number}
 */
function stylesHue(r, g, b, max, min) {
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h / 6 + 1) % 1;
}
/**
 * Bucket (hue × lightness) and weight (chroma) of a pixel; null = too gray, too dark or too light.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {{ key: number, weight: number }|null}
 */
function stylesPixelInfo(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const chroma = (max - min) / 255, light = (max + min) / 510;
  if (chroma < STYLES_MIN_CHROMA || light < STYLES_MIN_LIGHT || light > STYLES_MAX_LIGHT) return null;
  const hueBucket = Math.floor(stylesHue(r, g, b, max, min) * STYLES_HUE_BUCKETS) % STYLES_HUE_BUCKETS;
  const lightBucket = Math.min(STYLES_LIGHT_BUCKETS - 1, Math.floor(light * STYLES_LIGHT_BUCKETS));
  return { key: hueBucket * STYLES_LIGHT_BUCKETS + lightBucket, weight: chroma };
}
/**
 * Count a pixel into its bucket (weighted color sum, so the bucket's average comes out at the end).
 * @param {Map<number, {w: number, r: number, g: number, b: number}>} buckets
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {void}
 */
function stylesAddPixel(buckets, r, g, b) {
  const info = stylesPixelInfo(r, g, b);
  if (!info) return;
  const sum = buckets.get(info.key) || { w: 0, r: 0, g: 0, b: 0 };
  sum.w += info.weight;
  sum.r += r * info.weight;
  sum.g += g * info.weight;
  sum.b += b * info.weight;
  buckets.set(info.key, sum);
}
/**
 * Most frequent strong color from image data (RGBA in a row). Own simple approach: sort pixels into buckets by hue and
 * lightness, chroma as weight – the heaviest bucket wins, its average is the accent.
 * @param {Uint8ClampedArray} data
 * @returns {string} "#rrggbb" or '' (image without a strong color)
 */
function stylesDominantColor(data) {
  /** @type {Map<number, {w: number, r: number, g: number, b: number}>} */
  const buckets = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= STYLES_MIN_ALPHA) stylesAddPixel(buckets, data[i], data[i + 1], data[i + 2]);
  }
  const best = [...buckets.values()].reduce((top, sum) => (!top || sum.w > top.w ? sum : top), null);
  return best && best.w >= STYLES_MIN_WEIGHT ? earlyHex([best.r / best.w, best.g / best.w, best.b / best.w]) : '';
}
/**
 * Load the background image, draw it scaled down and determine the accent color; result in displayUiPref.accentImg.
 * accentImgFor remembers the image so that it is recalculated after an image change – even if nothing was found
 * (otherwise it would be retried on every call).
 * @returns {Promise<void>}
 */
async function stylesComputeImageAccent() {
  const u = featUiCfg();
  if (!u.bg) { toast('Kein Hintergrundbild gewählt'); return; }
  displayUiPref.accentImgFor = u.bg;
  try {
    const image = await displayReadImage(`/api/ui/background?v=${encodeURIComponent(u.bg)}`);
    const { canvas } = displayScaledCanvas(image, { maxSide: STYLES_SAMPLE_SIDE, fallbackWidth: STYLES_SAMPLE_SIDE, fallbackHeight: STYLES_SAMPLE_SIDE, atLeastOnePixel: true });
    const hex = stylesDominantColor(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
    if (!hex) { toast('Im Bild keine kräftige Farbe gefunden. Es bleibt die Farbe des Stils'); return; }
    displayUiPref.accentImg = hex;
  } catch (e) { fail(e); }
}
let stylesImageBusy = false;
/**
 * After loading or changing the background image: determine the accent anew if "from background image" is selected.
 * @param {string|undefined} bg identifier of the current image
 * @returns {Promise<void>}
 */
async function stylesCheckImageAccent(bg) {
  if (displayUiPref.accent !== 'image' || !bg || displayUiPref.accentImgFor === bg || stylesImageBusy) return;
  stylesImageBusy = true;
  try { await stylesComputeImageAccent(); } finally { stylesImageBusy = false; }
  store.set('uiPref', displayUiPref);
  displayApplyUiPref();
}

/* ---------- Settings › Appearance ---------- */
/**
 * Fields "light from / dark from" (only visible with "by time of day").
 * @returns {string} HTML
 */
function stylesTimeHtml() {
  return `<div id="stl-time" class="stl-time"${displayUiPref.theme === 'time' ? '' : ' hidden'}>
      <label class="field">Hell ab<input type="time" id="stl-light" value="${esc(displayUiPref.timeLight || EARLY_DEFAULT_LIGHT_AT)}"></label>
      <label class="field">Dunkel ab<input type="time" id="stl-dark" value="${esc(displayUiPref.timeDark || EARLY_DEFAULT_DARK_AT)}"></label>
      <p class="muted small">Die App wechselt zur eingestellten Zeit von selbst, ohne Neuladen.</p></div>`;
}
/**
 * One tile with a mini preview (drawn with CSS only: bar, card, rows, button).
 * @param {string[]} entry [value, name, hint]
 * @returns {string} HTML
 */
function stylesTileHtml([key, name, hint]) {
  const on = (displayUiPref.style || 'standard') === key;
  return `<button type="button" data-style="${key}" class="stl-tile${on ? ' on' : ''}">
      <span class="stl-prev stl-p-${key}" aria-hidden="true"><span class="stl-bar"></span><span class="stl-card"><span class="stl-line"></span>` +
        `<span class="stl-line stl-short"></span><span class="stl-btn"></span></span></span>
      <b>${name}</b><small>${hint}</small></button>`;
}
/**
 * All style tiles.
 * @returns {string} HTML
 */
const stylesTilesHtml = () => `<div class="stl-grid">${STYLES_LIST.map(stylesTileHtml).join('')}</div>${stylesLhGlassHtml()}`;
/**
 * "Translucent" switch below the tiles; only visible while Layerholm is selected (applies per device).
 * @returns {string} HTML
 */
const stylesLhGlassHtml = () => `<label class="check" id="stl-lhglas-row"${displayUiPref.style === 'layerholm' ? '' : ' hidden'}>
  <input type="checkbox" id="stl-lhglas"${displayUiPref.lhGlass ? ' checked' : ''}> Durchscheinend <small class="muted">(nur Layerholm, nur dieses Gerät)</small></label>`;
/**
 * Selection "style for new devices" (admin only, anyone without user management): applies to all devices that have not chosen their own style yet.
 * @returns {string} HTML (empty for non-admins)
 */
function stylesDefaultHtml() {
  if (typeof isAdmin === 'function' && !isAdmin()) return '';
  const cur = (state.settings && state.settings.style_default) || 'standard';
  return `<div class="field" data-sub data-css="margin-top:14px">Stil für neue Geräte <small class="muted">(für Geräte ohne eigene Wahl)</small></div>
    <select id="stl-default" aria-label="Standard-Stil">${STYLES_LIST.map(([key, name]) => `<option value="${key}"${key === cur ?
      ' selected' : ''}>${name}</option>`).join('')}</select>`;
}
/**
 * Color swatch for displaying the chosen accent color.
 * @param {string} hex
 * @returns {string} HTML
 */
const stylesSwatch = (hex) => `<i class="stl-swatch" data-css="background:${cssCol(hex)}"></i>`;
/**
 * Part "from background image": the found color and a button to determine it again.
 * @returns {string} HTML
 */
function stylesImageAccentHtml() {
  if (!featUiCfg().bg) return '<p class="muted small">Es ist noch kein Hintergrundbild gewählt (weiter unten unter „Hintergrundbild“).</p>';
  const hex = displayUiPref.accentImg;
  const found = hex ? `${stylesSwatch(hex)}<span class="small">gefunden: <b>${esc(hex)}</b></span>` : '<span class="muted small">noch keine Farbe bestimmt</span>';
  return `<div class="stl-acc-row">${found}<button type="button" class="btn sm" id="stl-img-again">Neu bestimmen</button></div>`;
}
/** Spool colors to choose from: one spool per color code, without empty spools. @returns {Array<{ hex: string, name: string }>} */
function stylesSpoolChoices() {
  const seen = new Set(), out = [];
  for (const s of state.spools || []) {
    const hex = normHex(s.color_hex);
    if (!hex || s.status === 'empty' || seen.has(hex)) continue;
    seen.add(hex);
    out.push({ hex, name: stockSpoolTitle(s) });
  }
  return out.slice(0, STYLES_MAX_SPOOL_CHOICES);
}
/**
 * Part "from filament spool": spools with a color code as chips.
 * @returns {string} HTML
 */
function stylesSpoolAccentHtml() {
  const list = stylesSpoolChoices();
  if (!list.length) return '<p class="muted small">Keine Rolle mit hinterlegtem Farbcode im Lager.</p>';
  const chips = list.map((c) => `<button type="button" class="chip${displayUiPref.accentSpool === c.hex ? ' on' : ''}" data-accspool="${
    c.hex}"><i class="dot sm" data-css="--c:${cssCol(c.hex)}"></i> ${esc(c.name)}</button>`).join('');
  return `<div class="stl-spools">${chips}</div>`;
}
/**
 * Content below the accent selection depending on the source.
 * @returns {string} HTML
 */
function stylesAccentDetailHtml() {
  const mode = displayUiPref.accent || 'standard';
  if (mode === 'image') return stylesImageAccentHtml();
  if (mode === 'spool') return stylesSpoolAccentHtml();
  if (mode === 'own') {
    return `<label class="stl-acc-row"><input type="color" id="stl-own" value="${cssCol(displayUiPref.accentOwn, STYLES_DEFAULT_OWN_ACCENT)}" aria-label="Eigene Akzentfarbe">
      <span class="muted small">Farbe antippen. Zu helle oder zu dunkle Farben passt die App leicht an, damit alles lesbar bleibt.</span></label>`;
  }
  return '<p class="muted small">Jeder Stil bringt seine eigene Akzentfarbe mit.</p>';
}
/**
 * Section accent color.
 * @returns {string} HTML
 */
function stylesAccentHtml() {
  return `<div class="field" data-sub data-css="margin-top:14px">Akzentfarbe <small class="muted">(nur dieses Gerät; zu jedem Stil außer Nachtmodus)</small></div>
    ${displaySegHtml('accent', STYLES_ACCENT_MODES, displayUiPref.accent || 'standard')}
    <div id="stl-acc-box" class="stl-acc-box">${stylesAccentDetailHtml()}</div>`;
}
/** Redraw the part below the accent selection. @param {HTMLElement} box @returns {void} */
function stylesRedrawAccent(box) {
  $('#stl-acc-box', box).innerHTML = stylesAccentDetailHtml();
  stylesWireAccentBox(box);
}
/** Source changed: fetch missing data (spools, image color), apply, redraw the part. @param {HTMLElement} box @returns {Promise<void>} */
async function stylesAccentModeChanged(box) {
  if (displayUiPref.accent === 'spool' && !(state.spools || []).length) {
    try { state.spools = await api('GET', 'spools'); } catch { /* without spools: hint instead of list */ }
  }
  if (displayUiPref.accent === 'image' && (!displayUiPref.accentImg || displayUiPref.accentImgFor !== featUiCfg().bg)) await stylesComputeImageAccent();
  displayStoreUiPref();
  stylesRedrawAccent(box);
}
/** Clicks in the part below the accent selection (own color, re-determine image, choose spool). @param {HTMLElement} box @returns {void} */
function stylesWireAccentBox(box) {
  $('#stl-own', box)?.addEventListener('input', (ev) => {
    displayUiPref.accentOwn = /** @type {HTMLInputElement} */ (ev.target).value;
    displayStoreUiPref();
  });
  $('#stl-img-again', box)?.addEventListener('click', async () => {
    await stylesComputeImageAccent();
    displayStoreUiPref();
    stylesRedrawAccent(box);
  });
  $$('[data-accspool]', box).forEach((button) => button.addEventListener('click', () => {
    displayUiPref.accentSpool = button.dataset.accspool;
    displayStoreUiPref();
    $$('[data-accspool]', box).forEach((other) => other.classList.toggle('on', other === button));
  }));
}
/**
 * Time field: remember the change and apply it immediately (the timer is reset in the process).
 * @param {HTMLElement} box
 * @param {string} id
 * @param {'timeLight'|'timeDark'} key
 * @param {string} fallback
 * @returns {void}
 */
function stylesWireTime(box, id, key, fallback) {
  $(id, box)?.addEventListener('change', (ev) => {
    displayUiPref[key] = /** @type {HTMLInputElement} */ (ev.target).value || fallback;
    displayStoreUiPref();
  });
}
/**
 * Events for time of day and accent color (part of displayWireSettings in appearance.js; style tiles are wired there by
 * displayWireChoice via data-style).
 * @param {HTMLElement} box
 * @returns {void}
 */
function stylesWire(box) {
  $('#stl-default', box)?.addEventListener('change', async (ev) => {
    try {
      state.settings = await api('PUT', 'settings', { style_default: /** @type {HTMLSelectElement} */ (ev.target).value });
      toast('Gespeichert');
    } catch (e) { fail(e); }
  });
  $('#stl-lhglas', box)?.addEventListener('change', (ev) => {
    displayUiPref.lhGlass = /** @type {HTMLInputElement} */ (ev.target).checked;
    displayStoreUiPref();
  });
  displayWireChoice(box, 'accent', (mode) => {
    displayUiPref.accent = mode;
    stylesAccentModeChanged(box);
  });
  stylesWireTime(box, '#stl-light', 'timeLight', EARLY_DEFAULT_LIGHT_AT);
  stylesWireTime(box, '#stl-dark', 'timeDark', EARLY_DEFAULT_DARK_AT);
  stylesWireAccentBox(box);
}
