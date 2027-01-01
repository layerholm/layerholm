'use strict';
/* Layerholm – appearance: light/dark, style, glass colors, background image and print figure (emoji or own graphic),
   plus the Settings › Appearance page. Light/dark and style apply per device (displayUiPref in browser storage),
   background image and print figure for all devices (state.settings.ui).
   Needs basics.js (store) and early.js (early…) at load time; applies the appearance immediately.
   Prefix: display */
/* ================= Appearance (applies per device) ================= */
const displayUiPref = Object.assign({ theme: 'auto', style: legacyPrefValue('style', store.get('uiStyleDefault', 'standard')), aurora: 'standard',
  auroraOwn: ['#00bea8', '#6e5aff', '#0aa0ff'] }, legacyUiPref(store.get('uiPref', {})));
// color gradients for the glass background (four color areas each)
const DISPLAY_AURORA = {
  standard: { t: 'Türkis & Violett', c: ['#00bea8', '#6e5aff', '#0aa0ff', '#2bd4c0'] },
  ocean: { t: 'Ozean', c: ['#0077ff', '#00c2ff', '#004e92', '#00e0c0'] },
  forest: { t: 'Wald', c: ['#2e9e4f', '#9bd14b', '#0f766e', '#4cc38a'] },
  purple: { t: 'Lila', c: ['#8e2de2', '#4a00e0', '#c471ed', '#6a82fb'] },
  sunset: { t: 'Sonnenuntergang', c: ['#ff7a18', '#ffb347', '#ff3d6e', '#af002d'] },
  graphite: { t: 'Graphit', c: ['#4b5563', '#9ca3af', '#374151', '#64748b'] },
};
const DISPLAY_DEFAULT_BG_DIM = 0.55; // coverage of the background image as long as nothing is set
const DISPLAY_DEFAULT_PRINT_EMOJI = '🐸';
/** Unfolded parts of the display page (e.g. 'tab-bar' → true), remembered on this device; default folded. @type {Object<string, boolean>} */
const displayFoldOpen = legacyDisplayFold(store.get('dispFold', {}));
/** Own colors are only three – the fourth color area repeats the first @returns {string[]} */
const displayOwnAuroraColors = () => [...displayUiPref.auroraOwn, displayUiPref.auroraOwn[0]];
/** The four colors of the chosen glass background. @returns {string[]} */
const displayAuroraColors = () => (displayUiPref.aurora === 'own' ? displayOwnAuroraColors() : (DISPLAY_AURORA[displayUiPref.aurora] || DISPLAY_AURORA.standard).c);
/**
 * Hex color (#rrggbb) as rgba() with opacity.
 * @param {string} h color #rrggbb
 * @param {number} a opacity 0…1
 * @returns {string}
 */
const displayHexA = (h, a) => {
  const n = parseInt(String(h).slice(1, 7), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};
/** Styles other than the classic one – the list from early.js (sets data-style before the first paint) */
const DISPLAY_STYLES = EARLY_STYLES;
/** Styles that deliberately do without a background image (calm/print-friendly or glare-free) */
const DISPLAY_STYLES_WITHOUT_BG = ['paper', 'night', 'contrast'];
/** Color of the browser bar (meta theme-color) per theme state */
const DISPLAY_BAR_COLORS = { dark: '#0f1312', light: '#f4f5f4', night: '#000000', layerholmDark: '#0B181B', layerholmLight: '#F5F1E8' };
/**
 * Color of the browser bar for style and light/dark.
 * @param {string} style value of data-style ('standard' = no data-style)
 * @param {boolean} dark
 * @returns {string} #rrggbb
 */
function displayBarColor(style, dark) {
  if (style === 'night') return DISPLAY_BAR_COLORS.night;
  if (style === 'layerholm') return dark ? DISPLAY_BAR_COLORS.layerholmDark : DISPLAY_BAR_COLORS.layerholmLight;
  return dark ? DISPLAY_BAR_COLORS.dark : DISPLAY_BAR_COLORS.light;
}
/**
 * Adopt the installation's default style: remember it (for the early script) and, if this device has not yet
 * chosen a style, apply it. A device with a stored choice keeps it. Not in the style list → ignored.
 * @param {{ style_default?: string }} [settings] settings from the server (state.settings)
 * @returns {void}
 */
function displayAdoptDefaultStyle(settings) {
  const wanted = settings && settings.style_default;
  if (wanted !== 'standard' && !DISPLAY_STYLES.includes(wanted)) return;
  store.set('uiStyleDefault', wanted);
  if (store.get('uiPref', {}).style !== undefined || displayUiPref.style === wanted) return;
  displayUiPref.style = wanted;
  displayApplyUiPref();
  displayApplyBg();
}
/** Applies light/dark (also by time of day), style, accent and glass colors of this device on the root element. @returns {void} */
function displayApplyUiPref() {
  const r = document.documentElement, theme = earlyResolveTheme(displayUiPref);
  if (theme) r.dataset.theme = theme; else delete r.dataset.theme;
  if (DISPLAY_STYLES.includes(displayUiPref.style)) r.dataset.style = displayUiPref.style; else delete r.dataset.style;
  earlyApplyLhGlass(displayUiPref, displayUiPref.style);
  displayAuroraColors().forEach((c, i) => r.style.setProperty(`--aurora-${i + 1}`, displayHexA(c, 0.5)));
  displayWinAccent(r);
  const dark = earlyMarkDark(theme);
  earlyApplyAccent(displayUiPref, dark);
  const m = /** @type {HTMLMetaElement} */ (document.querySelector('meta[name="theme-color"]'));
  if (m) m.content = displayBarColor(displayUiPref.style, dark);
  // by time of day: timer until the next boundary (styles.js – not yet loaded on the very first call)
  if (typeof stylesScheduleTheme === 'function') stylesScheduleTheme();
}
/**
 * Windows 11 style: a chosen color (not the teal & violet preset) becomes the accent, otherwise the calm blue from
 * style.css applies. Text on the accent is black or white depending on brightness so buttons stay readable.
 * @param {HTMLElement} r root element
 * @returns {void}
 */
function displayWinAccent(r) {
  if (displayUiPref.aurora === 'standard') {
    r.style.removeProperty('--win-accent');
    r.style.removeProperty('--win-accent-text');
    return;
  }
  // choose text by real contrast (WCAG) instead of rough brightness – black or white, whichever stands out more
  const fit = earlyFitAccent(displayAuroraColors()[0], false, 1);
  r.style.setProperty('--win-accent', fit.c); r.style.setProperty('--win-accent-text', fit.t);
}
displayApplyUiPref();
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', displayApplyUiPref); } catch { /* alter Browser */ }
/**
 * Background image (stored for all devices, can be switched off per device): image at the back, over it a layer in the
 * Background color (cover adjustable), cards and bars slightly translucent
 * @returns {void}
 */
function displayApplyBg() {
  const r = document.documentElement, u = (typeof featUiCfg === 'function' ? featUiCfg() : {}) || {};
  if (u.bg && !displayUiPref.bgOff && !DISPLAY_STYLES_WITHOUT_BG.includes(displayUiPref.style)) {
    r.dataset.bg = '1';
    r.style.setProperty('--app-bg', `url("/api/ui/background?v=${encodeURIComponent(u.bg)}")`);
    r.style.setProperty('--bg-dim', String(u.bg_dim ?? DISPLAY_DEFAULT_BG_DIM));
    r.style.setProperty('--bg-blur', `${u.bg_blur ?? 0}px`);
  } else { delete r.dataset.bg; r.style.removeProperty('--app-bg'); }
  // accent "from background image": determine again after a new image (styles.js)
  if (typeof stylesCheckImageAccent === 'function') stylesCheckImageAccent(u.bg);
}

/**
 * CSS gradient as preview of a color gradient.
 * @param {string[]} c four colors
 * @returns {string} CSS background
 */
const displayAuroraPreview = (c) => `radial-gradient(circle at 20% 25%, ${c[0]}, transparent 60%), radial-gradient(circle at 85% 30%, ${c[1]}, transparent 60%), ` +
  `radial-gradient(circle at 30% 85%, ${c[2]}, transparent 60%), radial-gradient(circle at 85% 85%, ${c[3]}, transparent 60%), #111`;

/* ================= Emoji for the print animation ================= */
const DISPLAY_EMOJI_SETS = [
  ['Gesichter', ('😀😃😄😁😆😅😂🤣🥲😊😇🙂🙃😉😌😍🥰😘😗😙😚😋😛😝😜🤪🤨🧐🤓😎🥸🤩🥳😏😒😞😔😟😕🙁☹️😣😖😫😩🥺😢😭😤😠😡🤬🤯😳🥵🥶😱😨😰😥😓🫣🤗🫡🤔🫢🤭🤫🤥😶🫥😐😑😬🫨🙄😯😦'
    + '😧😮😲🥱😴🤤😪😵😵‍💫🤐🥴🤢🤮🤧😷🤒🤕🤑🤠😈👿👹👺🤡💩👻💀☠️👽👾🤖🎃😺😸😹😻😼😽🙀😿😾🙈🙉🙊')],
  ['Hände & Körper', '👋🤚🖐️✋🖖🫱🫲🫳🫴👌🤌🤏✌️🤞🫰🤟🤘🤙👈👉👆🖕👇☝️🫵👍👎✊👊🤛🤜👏🙌🫶👐🤲🤝🙏✍️💅🤳💪🦾🦿🦵🦶👂🦻👃🧠🫀🫁🦷🦴👀👁️👅👄🫦💋'],
  ['Menschen', ('👶🧒👦👧🧑👱👨🧔👩🧓👴👵🙍🙎🙅🙆💁🙋🧏🙇🤦🤷👮🕵️💂🥷👷🫅🤴👸👳👲🧕🤵👰🤰🫄🤱👼🎅🤶🦸🦹🧙🧚🧛🧜🧝🧞🧟🧌💆💇🚶🧍🧎🏃💃🕺🕴️👯🧖🧗🤺🏇⛷️🏂🏌️🏄🚣🏊⛹️🏋️🚴🚵🤸🤼'
    + '🤽🤾🤹🧘🛀🛌')],
  ['Tiere', ('🐵🐒🦍🦧🐶🐕🦮🐩🐺🦊🦝🐱🐈🦁🐯🐅🐆🐴🫎🫏🐎🦄🦓🦌🦬🐮🐂🐃🐄🐷🐖🐗🐽🐏🐑🐐🐪🐫🦙🦒🐘🦣🦏🦛🐭🐁🐀🐹🐰🐇🐿️🦫🦔🦇🐻🐻‍❄️🐨🐼🦥🦦🦨🦘🦡🐾🦃🐔🐓🐣🐤🐥🐦🐧🕊️🦅🦆🦢🦉🦤'
    + '🪶🦩🦚🦜🪽🐦‍⬛🪿🐸🐊🐢🦎🐍🐲🐉🦕🦖🐳🐋🐬🦭🐟🐠🐡🦈🐙🐚🪸🪼🐌🦋🐛🐜🐝🪲🐞🦗🪳🕷️🕸️🦂🦟🪰🪱🦠')],
  ['Pflanzen & Natur', '💐🌸💮🪷🏵️🌹🥀🌺🌻🌼🌷🪻🌱🪴🌲🌳🌴🌵🌾🌿☘️🍀🍁🍂🍃🪹🪺🍄🌍🌎🌏🌙🌚🌛🌜🌝🌞⭐🌟🌠☀️🌤️⛅🌥️☁️🌦️🌧️⛈️🌩️🌨️❄️☃️⛄🌬️💨🌪️🌫️🌈☔⚡🔥💧🌊🪐☄️'],
  ['Essen & Trinken', ('🍇🍈🍉🍊🍋🍌🍍🥭🍎🍏🍐🍑🍒🍓🫐🥝🍅🫒🥥🥑🍆🥔🥕🌽🌶️🫑🥒🥬🥦🧄🧅🥜🫘🌰🫚🫛🍞🥐🥖🫓🥨🥯🥞🧇🧀🍖🍗🥩🥓🍔🍟🍕🌭🥪🌮🌯🫔🥙🧆🥚🍳🥘🍲🫕🥣🥗🍿🧈🧂🥫🍱🍘🍙🍚🍛'
    + '🍜🍝🍠🍢🍣🍤🍥🥮🍡🥟🥠🥡🦀🦞🦐🦑🦪🍦🍧🍨🍩🍪🎂🍰🧁🥧🍫🍬🍭🍮🍯🍼🥛☕🫖🍵🍶🍾🍷🍸🍹🍺🍻🥂🥃🫗🥤🧋🧃🧉🧊')],
  ['Freizeit & Sport', ('🎃🎄🎆🎇🧨✨🎈🎉🎊🎋🎍🎎🎏🎐🎑🧧🎀🎁🎗️🎟️🎫🎖️🏆🏅🥇🥈🥉⚽⚾🥎🏀🏐🏈🏉🎾🥏🎳🏏🏑🏒🥍🏓🏸🥊🥋🥅⛳⛸️🎣🤿🎽🎿🛷🥌🎯🪀🪁🔫🎱🔮🪄🎮🕹️🎰🎲🧩🧸🪅🪩🪆♠️♥️♦️♣️♟️'
    + '🃏🀄🎴🎭🖼️🎨🧵🪡🧶🪢🎤🎧🎷🪗🎸🎹🎺🎻🪕🥁🪘')],
  ['Fahrzeuge & Orte', ('🚗🚕🚙🚌🚎🏎️🚓🚑🚒🚐🛻🚚🚛🚜🏍️🛵🚲🛴🛹🛼🚂🚆🚇🚊🚝🚄🚅🚁🛸🚀🛰️✈️🛩️🪂⛵🚤🛥️🛳️⛴️🚢⚓🛟🗺️🗿🗽🗼🏰🏯🏟️🎡🎢🎠⛲⛱️🏖️🏝️🏜️🌋⛰️🏔️🗻🏕️⛺🛖🏠🏡🏘️🏭🏢🏬'
    + '🏣🏥🏦🏨🏪🏫🏩💒🏛️⛪🕌🕍🛕⛩️🌁🌃🏙️🌄🌅🌆🌇🌉🎪')],
  ['Dinge', ('⌚📱💻⌨️🖥️🖨️🖱️💽💾💿📀🧮🎥📷📸📹📼🔍🔎🕯️💡🔦🏮📔📕📖📗📘📙📚📓📒📃📜📄📰🏷️💰🪙💴💵💶💷💸💳🧾✉️📦📫📮✏️✒️🖋️🖊️🖌️🖍️📝💼📁📂📅📆📇📈📉📊📋📌📍📎🖇️📏📐✂️🗃️'
    + '🗄️🗑️🔒🔓🔏🔐🔑🗝️🔨🪓⛏️⚒️🛠️🗡️⚔️💣🪃🏹🛡️🪚🔧🪛🔩⚙️🗜️⚖️🦯🔗⛓️🪝🧰🧲🪜⚗️🧪🧫🧬🔬🔭📡💉🩸💊🩹🩺🚪🛗🪞🪟🛏️🛋️🪑🚽🪠🚿🛁🪤🪒🧴🧷🧹🧺🧻🪣🧼🫧🪥🧽🧯🛒🚬⚰️🪦⚱️🗿🪧🪪👓'
      + '🕶️🥽🥼🦺👔👕👖🧣🧤🧥🧦👗👘🥻🩱🩲🩳👙👚👛👜👝🛍️🎒🩴👞👟🥾🥿👠👡🩰👢👑👒🎩🎓🧢🪖⛑️📿💄💍💎')],
  ['Symbole', ('❤️🩷🧡💛💚💙🩵💜🤎🖤🩶🤍💔❤️‍🔥❤️‍🩹❣️💕💞💓💗💖💘💝💟☮️✝️☪️🕉️☸️✡️☯️♈♉♊♋♌♍♎♏♐♑♒♓⛎⚛️☢️☣️📴📳🆚💮🉐㊙️㊗️🆎🆑🅾️🆘❌⭕🛑⛔📛🚫💯💢♨️🚷🚯🚳🚱🔞📵🚭❗❕❓❔‼️⁉️🔅🔆〽️⚠️🚸'
    + '🔱⚜️🔰♻️✅🈯💹❇️✳️❎🌐💠Ⓜ️🌀💤🏧🚾♿🅿️🛗🚮🎦📶🈁🔣ℹ️🔤🔡🔠🆖🆗🆙🆒🆕🆓🔟🔢#️⃣*️⃣▶️⏸️⏹️⏺️⏭️⏮️⏩⏪🔀🔁🔂◀️🔼🔽➡️⬅️⬆️⬇️↗️↘️↙️↖️↕️↔️🔄➕➖➗✖️🟰♾️💲💱™️©️®️〰️➰➿🔚🔙🔛🔝🔜✔️☑️🔘🔴'
      + '🟠🟡🟢🔵🟣⚫⚪🟤🔺🔻🔸🔹🔶🔷🔳🔲▪️▫️◾◽◼️◻️🟥🟧🟨🟩🟦🟪⬛⬜🟫🔈🔇🔉🔊🔔🔕📣📢💬💭🗯️♠️♣️♥️♦️🃏🎴🀄🕐')],
  ['Flaggen', '🏁🚩🎌🏴🏳️🏳️‍🌈🏳️‍⚧️🏴‍☠️🇩🇪🇦🇹🇨🇭🇪🇺🇫🇷🇮🇹🇪🇸🇳🇱🇧🇪🇵🇱🇨🇿🇩🇰🇸🇪🇳🇴🇫🇮🇬🇧🇮🇪🇵🇹🇬🇷🇹🇷🇺🇦🇺🇸🇨🇦🇧🇷🇯🇵🇰🇷🇨🇳🇮🇳🇦🇺'],
];
/** Split emoji into characters (composed emoji stay whole) @param {string} s @returns {string[]} */
const displaySplitEmoji = (s) => (typeof Intl !== 'undefined' && Intl.Segmenter
  ? [...new Intl.Segmenter('de', { granularity: 'grapheme' }).segment(s)].map((x) => x.segment) : [...s]);

// ---------- Appearance ----------
const DISPLAY_EMOJI_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
const DISPLAY_EMOJI_IMAGE_MAX_SIDE = 600;
const DISPLAY_EMOJI_IMAGE_MIN_SIDE = 300; // below that the printed graphic looks pixelated
const DISPLAY_BG_IMAGE_MAX_BYTES = 30 * 1024 * 1024;
const DISPLAY_BG_IMAGE_MAX_SIDE = 1920;
const DISPLAY_BG_JPEG_QUALITY = 0.82;
const DISPLAY_BG_SLIDER_SAVE_DELAY_MS = 600; // sliders take effect at once, saving only happens once the slider rests briefly

/**
 * Row of buttons for choosing (data-<key>="value"), the current value is marked
 * @param {string} key name of the data attribute
 * @param {Array<[string, string]>} options [value, label]
 * @param {string} current current value
 * @returns {string} HTML
 */
function displaySegHtml(key, options, current) {
  return `<span class="seg block-seg">${options.map(([value, text]) => `<button type="button" data-${key}="${value}" class="${current === value ? 'on' :
    ''}">${text}</button>`).join('')}</span>`;
}
/**
 * Device selection (from device.js); empty if the file is missing.
 * @returns {string} HTML
 */
function displayDeviceHtml() {
  if (typeof deviceChoiceHtml !== 'function') return '';
  return `<div class="field" data-sub data-jump="device-view">Ansicht für dieses Gerät <small class="muted">(nur dieses Gerät)</small></div>${deviceChoiceHtml(deviceMode())}` +
    '<div data-css="height:12px"></div>';
}
/**
 * Choice of glass gradients including three own colors.
 * @returns {string} HTML
 */
function displayAuroraPickHtml() {
  const presets = Object.entries(DISPLAY_AURORA).map(([key, aurora]) => `<button type="button" data-aurora="${key}" class="${displayUiPref.aurora === key ? 'on' :
    ''}"><i data-css="background:${cssCol(displayAuroraPreview(aurora.c))}"></i><span>${aurora.t}</span></button>`).join('');
  return `<div class="aurora-pick">${presets}
      <button type="button" data-aurora="own" class="${displayUiPref.aurora === 'own' ? 'on' :
        ''}"><i id="aur-own-prev" data-css="background:${cssCol(displayAuroraPreview(displayOwnAuroraColors()))}"></i><span>Eigene Farben</span></button></div>
    <div id="aur-own" class="hexrow" data-css="margin-top:8px"${displayUiPref.aurora === 'own' ? '' : ' hidden'}>${displayUiPref.auroraOwn.map((c, i) =>
      `<input type="color" data-aurc="${i}" value="${c}" aria-label="Farbe ${i + 1}">`)
        .join('')}<span class="muted small" data-css="align-self:center">drei Farben antippen</span></div>`;
}
/**
 * Section colors, style and glass background (this device only).
 * @returns {string} HTML
 */
function displayColorsHtml() {
  return (`
    <div class="field" data-sub data-jump="theme">Hell oder dunkel <small class="muted">(nur dieses Gerät)</small></div>
    ${displaySegHtml('theme', [['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel'], ['time', 'Nach Uhrzeit']], displayUiPref.theme)}
    ${stylesTimeHtml()}
    <div class="field" data-sub data-css="margin-top:14px">Stil <small class="muted">(nur dieses Gerät)</small></div>
    ${stylesTilesHtml()}
    ${stylesDefaultHtml()}
    ${stylesAccentHtml()}
    <div class="field" data-sub data-css="margin-top:14px">Hintergrund beim Glas-Stil · Akzentfarbe beim Windows-Stil <small class="muted">(nur dieses Gerät; „Türkis &
      Violett“ = ruhiges Blau; eine eigene Akzentfarbe oben hat Vorrang)</small></div>
    ${displayAuroraPickHtml()}`);
}
/** Only an admin may choose and adjust the image (without user management anyone) @returns {boolean} */
const displayMayEditBackground = () => typeof isAdmin !== 'function' || isAdmin();
/**
 * Buttons "choose image"/"remove" or a note for non-admins.
 * @param {FeatUiCfg} u
 * @returns {string} HTML
 */
function displayBgButtonsHtml(u) {
  if (!displayMayEditBackground()) return '<p class="small muted">Bild wählen und einstellen darf nur ein Admin.</p>';
  return `<div class="btn-row"><label class="btn sm" data-css="cursor:pointer">${
    iconHtml('upload')} Bild wählen<input type="file" id="bg-img" accept="image/jpeg,image/png,image/webp" hidden></label>
        ${u.bg ? '<button type="button" class="btn sm danger" id="bg-del">Entfernen</button>' : ''}</div>`;
}
/**
 * Sliders for coverage and blur; only with an image and for admins.
 * @param {FeatUiCfg} u
 * @returns {string} HTML
 */
function displayBgSlidersHtml(u) {
  if (!u.bg || !displayMayEditBackground()) return '';
  const dimPercent = Math.round((u.bg_dim ?? DISPLAY_DEFAULT_BG_DIM) * 100);
  return `<label class="field" data-css="margin-top:8px">Bild abdecken: <span id="bg-dim-v">${dimPercent} %</span><input type="range" id="bg-dim" min="0" max="90" ` +
    `step="5" value="${dimPercent}"></label>
        <label class="field">Weichzeichnen: <span id="bg-blur-v">${u.bg_blur ?? 0} px</span><input type="range" id="bg-blur" min="0" max="20" step="1" value="${u.bg_blur ??
          0}"></label>`;
}
/**
 * Background image section (for all devices) with preview.
 * @param {FeatUiCfg} u
 * @returns {string} HTML
 */
function displayBackgroundImageHtml(u) {
  return (`
    <div class="field" data-sub data-jump="wallpaper" data-css="margin-top:14px">Hintergrundbild <small class="muted">(für alle Geräte)</small></div>
    <div class="card card-pad" data-css="margin:6px 0;background:var(--surface-2)">
      ${u.bg ? `<div class="bg-prev" data-bg="/api/ui/background?v=${encodeURIComponent(u.bg)}"><span data-css="opacity:${u.bg_dim ?? DISPLAY_DEFAULT_BG_DIM}"></span></div>` : ''}
      <p class="muted small" data-css="margin:4px 0 8px">Ein eigenes Foto hinter der App, z. B. deine Werkstatt oder der Drucker. Karten und Leisten liegen leicht
        durchscheinend darüber. Querformat, mindestens 1280 Pixel breit; Layerholm verkleinert es auf 1920 Pixel.</p>
      ${displayBgButtonsHtml(u)}
      ${displayBgSlidersHtml(u)}
      ${u.bg ? `<label class="check small"><input type="checkbox" id="bg-off"${displayUiPref.bgOff ? ' checked' : ''}> auf diesem Gerät nicht anzeigen</label>` : ''}
    </div>`);
}
/**
 * Current print figure: own graphic or emoji.
 * @param {FeatUiCfg} u
 * @returns {string} HTML
 */
function displayCurrentFigureHtml(u) {
  if (u.use_img && u.emoji_img) return `<img src="/api/ui/image?v=${u.emoji_img}" alt="eigene Grafik" data-css="width:44px;height:44px;object-fit:contain">`;
  return esc(u.emoji || DISPLAY_DEFAULT_PRINT_EMOJI);
}
/**
 * Card for uploading and using an own graphic.
 * @param {FeatUiCfg} u
 * @returns {string} HTML
 */
function displayCustomImageCardHtml(u) {
  // applies to all devices like the background image – admin only (lib/auth/auth.js ADMIN_ONLY, A9b-03)
  if (!displayMayEditBackground()) return '<p class="small muted">Eine eigene Grafik hochladen darf nur ein Admin.</p>';
  const imageButtons = u.emoji_img ? `<button type="button" class="btn sm${u.use_img ? ' primary' : ''}" id="emo-imguse">${u.use_img ? '✓ Grafik aktiv' :
    'Grafik verwenden'}</button><button type="button" class="btn sm danger" id="emo-imgdel">Entfernen</button>` : '';
  return (`<div class="card card-pad" data-css="margin:8px 0;background:var(--surface-2)">
      <b class="small">${iconHtml('image')} Eigene Grafik drucken lassen</b>
      <p class="muted small" data-css="margin:4px 0 8px">Am besten ein <b>PNG mit transparentem Hintergrund</b>: ein Motiv mit klarem Umriss, quadratisch oder hochkant, `
        + `mindestens 300 × 300 Pixel (bis 15 MB, Layerholm verkleinert es). JPG, WebP, GIF und SVG gehen auch, ohne Transparenz druckt Layerholm aber `
        + `den ganzen rechteckigen Hintergrund `
          + `mit. In Filamentfarbe schattiert Layerholm helle Stellen hell und dunkle dunkel.</p>
      <div class="btn-row"><label class="btn sm" data-css="cursor:pointer">${
        iconHtml('upload')} Grafik hochladen<input type="file" id="emo-img" accept="image/png,image/jpeg,image/webp,image/gi`
        + `f,image/svg+xml" hidden></label>
        ${imageButtons}</div>
    </div>`);
}
/**
 * Emoji selection with jump marks per category and a field for an own emoji. The grid itself stays empty until it is shown
 * (displayFillEmojiGridWhenShown): about 1200 colour emoji cost several seconds of layout on a phone, also inside a closed section.
 * The hidden text keeps the settings search finding the characters.
 * @returns {string} HTML
 */
function displayEmojiPickerHtml() {
  const jumpChips = DISPLAY_EMOJI_SETS.map(([title], i) => `<button type="button" class="chip" data-emojump="${i}">${title}</button>`).join('');
  const words = DISPLAY_EMOJI_SETS.map(([, emojis]) => displaySplitEmoji(emojis).join(' ')).join(' ');
  return `<input type="text" id="emo-own" aria-label="Eigenes Emoji" placeholder="Eigenes Emoji einfügen …" data-css="margin:8px 0" maxlength="16">
    <div class="chips wrap" data-css="margin-top:4px">${jumpChips}</div>
    <div class="emoji-grid" id="emo-grid"><span hidden>${esc(words)}</span></div>`;
}
/** Buttons of the emoji grid with the heading of each category. @param {string} current chosen emoji @returns {string} HTML */
function displayEmojiGridHtml(current) {
  return DISPLAY_EMOJI_SETS.map(([title, emojis], i) =>
    `<div class="small muted" data-emosec="${i}" data-css="grid-column:1/-1;margin-top:6px">${title}</div>${displaySplitEmoji(emojis).map((e) =>
      `<button type="button" data-emo="${esc(e)}" class="${current === e ? 'on' : ''}">${e}</button>`).join('')}`).join('');
}
/**
 * Fill the emoji grid as soon as it gets a width, that is when its group and section are open (click, search, jump, remembered state).
 * @param {HTMLElement} grid
 * @returns {void}
 */
function displayFillEmojiGridWhenShown(grid) {
  const watch = new ResizeObserver((entries) => {
    if (!entries.some((e) => e.contentRect.width > 0)) return;
    watch.disconnect();
    grid.innerHTML = displayEmojiGridHtml(featUiCfg().emoji || DISPLAY_DEFAULT_PRINT_EMOJI);
  });
  watch.observe(grid);
}
/**
 * Section printer view and print figure.
 * @param {FeatUiCfg} u
 * @returns {string} HTML
 */
function displayPrintFigureHtml(u) {
  return (`
    <div class="field" data-sub data-css="margin-top:14px">Drucker &amp; ${terms('Mehrfarb-Einheiten')} live</div>
    ${displaySegHtml('gfx', [['graphic', 'Mit Grafiken'], ['classic', 'Bisherige Ansicht']], u.gfx || 'graphic')}
    <div class="field" data-css="margin-top:14px">Das entsteht beim Drucken in der Drucker-Ansicht</div>
    <div class="info-box" data-css="display:flex;align-items:center;gap:12px;margin:6px 0"><span id="emo-cur" data-css="font-size:2.2rem;line-height:1"`
      + `>${displayCurrentFigureHtml(u)}</span>
      <span class="grow small muted">Wächst Schicht für Schicht in der Farbe des Filaments, bei Farbwechseln mehrfarbig. Bei 100 % ist die ganze Figur zu sehen.</span></div>
    ${displaySegHtml('emocol', [['filament', 'In Filamentfarbe'], ['original', 'Original-Farben']], u.emoji_color || 'filament')}
    ${displayCustomImageCardHtml(u)}
    ${displayEmojiPickerHtml()}`);
}
/**
 * Whole page Settings › Appearance.
 * @returns {string} HTML
 */
function displaySettingsHtml() {
  const u = featUiCfg();
  return displayBarFoldHtml() + displayDeviceHtml() + displayColorsHtml() + displayBackgroundImageHtml(u) + displayPrintFigureHtml(u);
}
/**
 * Long selection "bar at the bottom" (tabbar.js) as a collapsible section – closed by default, state remembered (displayFoldOpen).
 * It belongs to the account, so it stands above the block that only counts for this device.
 * @returns {string} HTML (empty if the feature "bottom_bar" is off)
 */
function displayBarFoldHtml() {
  const inner = typeof toolbarSettingHtml === 'function' ? toolbarSettingHtml() : '';
  if (!inner) return '';
  return `<details class="card disp-fold" data-dispfold="tab-bar" data-jump="tab-bar"${displayFoldOpen['tab-bar'] ? ' open' : ''}>
    <summary><span class="grow"><b>Leiste unten anpassen</b><div class="line2">Welche Bereiche unten stehen (Tablet: links, PC: oben) und in welcher Reihenfolge.
      Gilt für dein Konto auf allen Geräten.</div></span>
      <span class="chev">›</span></summary><div class="disp-fold-body">${inner}</div></details>`;
}
/** Remembers opening and closing of the collapsible sections of the appearance page. @param {HTMLElement} box @returns {void} */
function displayWireFolds(box) {
  /** @type {HTMLDetailsElement[]} */ ($$('[data-dispfold]', box)).forEach((d) => d.addEventListener('toggle', () => {
    displayFoldOpen[d.dataset.dispfold] = d.open; store.set('dispFold', displayFoldOpen);
  }));
}

/** The choice that is being saved right now ('' = none) */
let displaySaving = '';
/**
 * Save a setting for all devices
 * @param {FeatUiCfg} patch only the changed fields
 * @returns {Promise<void>}
 */
async function displaySaveUi(patch) {
  const sending = JSON.stringify(patch);
  if (displaySaving === sending) return; // a double tap on a choice: the same value is already on its way
  displaySaving = sending;
  try {
    state.settings = await api('PUT', 'settings', { ui: patch });
    toast('Gespeichert');
  } catch (e) { fail(e); }
  displaySaving = '';
}
/** Remember a setting for this device only and apply it at once @returns {void} */
function displayStoreUiPref() {
  store.set('uiPref', displayUiPref);
  displayApplyUiPref();
  displayApplyBg();
}
/**
 * Button row (data-<attr>): mark the tapped button, then onPick(value, button)
 * @param {HTMLElement} box
 * @param {string} attr name of the data attribute
 * @param {function(string, HTMLElement): void} onPick
 * @returns {void}
 */
function displayWireChoice(box, attr, onPick) {
  $$(`[data-${attr}]`, box).forEach((button) => button.addEventListener('click', () => {
    $$(`[data-${attr}]`, box).forEach((other) => other.classList.toggle('on', other === button));
    onPick(button.dataset[attr], button);
  }));
}
/** Group "Darstellung" of an account without admin right: only what stays on this device. @returns {string} HTML */
function displayOwnGroupHtml() {
  return `${grpOpen('display', 'colors', 'Darstellung', 'Hell oder dunkel, Stil, Ansicht')}<div id="set-display">${displayDeviceHtml()}${
    displayColorsHtml()}</div>${grpClose}`;
}
/** Device view buttons (phone, tablet, PC): the choice lives in this browser only, so every role may use it. @param {HTMLElement} box @returns {void} */
function displayWireDevice(box) {
  displayWireChoice(box, 'dev', (device, button) => { deviceSet(device); toast(`Ansicht: ${button.querySelector('b').textContent}`); });
}
/** Attaches events to view, colors, style, glass colors and printer view. @param {HTMLElement} box @returns {void} */
function displayWireLookChoices(box) {
  displayWireDevice(box);
  displayWireChoice(box, 'theme', (theme) => {
    displayUiPref.theme = theme;
    displayStoreUiPref();
    $('#stl-time', box).hidden = theme !== 'time';
  });
  displayWireChoice(box, 'style', (style) => {
    displayUiPref.style = style;
    displayStoreUiPref();
    $('#stl-lhglas-row', box).hidden = style !== 'layerholm';
  });
  stylesWire(box);
  displayWireChoice(box, 'aurora', (aurora) => {
    displayUiPref.aurora = aurora; displayStoreUiPref();
    $('#aur-own', box).hidden = aurora !== 'own';
    if (!['glass', 'win'].includes(displayUiPref.style)) toast('Wirkt nur bei den Stilen „Glas“ und „Windows 11“');
  });
  /** @type {HTMLInputElement[]} */ ($$('[data-aurc]', box)).forEach((input) => input.addEventListener('input', () => {
    displayUiPref.auroraOwn[Number(input.dataset.aurc)] = input.value; displayStoreUiPref();
    $('#aur-own-prev', box).style.background = displayAuroraPreview(displayOwnAuroraColors());
  }));
  displayWireChoice(box, 'gfx', (gfx) => displaySaveUi({ gfx }));
  displayWireChoice(box, 'emocol', (emojiColor) => displaySaveUi({ emoji_color: emojiColor }));
}
/** Attaches events to the emoji selection (tap, jump, own emoji). @param {HTMLElement} box @returns {void} */
function displayWireEmojiChoices(box) {
  /** Choose emoji: preview, marking and saving. @param {string} emoji @returns {void} */
  const pick = (emoji) => {
    $('#emo-cur', box).textContent = emoji;
    $$('[data-emo]', box).forEach((x) => x.classList.toggle('on', x.dataset.emo === emoji));
    displaySaveUi({ emoji });
  };
  const grid = $('#emo-grid', box);
  displayFillEmojiGridWhenShown(grid);
  grid.addEventListener('click', (ev) => {
    const button = /** @type {HTMLElement} */ (ev.target).closest('[data-emo]');
    if (button) pick(/** @type {HTMLElement} */ (button).dataset.emo);
  });
  // tap category → jump there in the list
  $$('[data-emojump]', box).forEach((b) => b.addEventListener('click', () => {
    const section = $(`[data-emosec="${b.dataset.emojump}"]`, grid);
    if (section) grid.scrollTo({ top: section.offsetTop, behavior: 'smooth' });
  }));
  $('#emo-own', box).addEventListener('change', (ev) => {
    const emoji = displaySplitEmoji(/** @type {HTMLInputElement} */ (ev.target).value.trim())[0];
    if (!emoji) return;
    pick(emoji);
    /** @type {HTMLInputElement} */ (ev.target).value = '';
  });
}

/**
 * Load image from an object URL
 * @param {string} url object URL
 * @returns {Promise<HTMLImageElement>}
 */
function displayReadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Bild lässt sich nicht lesen'));
    image.src = url;
  });
}
/**
 * Draw the image scaled down (longer side at most maxSide) onto a canvas.
 * @returns {{ canvas: HTMLCanvasElement, longSide: number }} longSide = longer side of the original
 * @param {HTMLImageElement} image
 * @param {{ maxSide: number, fallbackWidth: number, fallbackHeight: number, atLeastOnePixel: boolean }} options
 */
function displayScaledCanvas(image, { maxSide, fallbackWidth, fallbackHeight, atLeastOnePixel }) {
  const width = image.naturalWidth || fallbackWidth, height = image.naturalHeight || fallbackHeight;
  const longSide = Math.max(width, height);
  const scale = Math.min(1, maxSide / longSide);
  const minPixels = atLeastOnePixel ? 1 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(minPixels, Math.round(width * scale));
  canvas.height = Math.max(minPixels, Math.round(height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, longSide };
}
/**
 * Canvas as a Blob (Promise wrapper around toBlob).
 * @param {HTMLCanvasElement} canvas
 * @param {string} type MIME-Typ
 * @param {number} [quality] quality 0…1 (JPEG only)
 * @returns {Promise<Blob|null>}
 */
const displayCanvasBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
/**
 * own graphic: scale down in the browser to at most 600 px and upload as PNG
 * @param {File} file
 * @param {function(): void} redraw redraw the page
 * @returns {Promise<void>}
 */
async function displayUploadFigureImage(file, redraw) {
  if (file.size > DISPLAY_EMOJI_IMAGE_MAX_BYTES) { toast('Datei zu groß (höchstens 15 MB)'); return; }
  try {
    const url = URL.createObjectURL(file);
    const image = await displayReadImage(url);
    const { canvas, longSide } = displayScaledCanvas(image, { maxSide: DISPLAY_EMOJI_IMAGE_MAX_SIDE, fallbackWidth: DISPLAY_EMOJI_IMAGE_MAX_SIDE,
      fallbackHeight: DISPLAY_EMOJI_IMAGE_MAX_SIDE, atLeastOnePixel: true });
    URL.revokeObjectURL(url);
    if (longSide < DISPLAY_EMOJI_IMAGE_MIN_SIDE) toast('Hinweis: Grafik ist klein und wirkt vielleicht pixelig');
    const blob = await displayCanvasBlob(canvas, 'image/png');
    state.settings.ui = await apiUploadRaw('PUT', '/api/ui/image', blob, 'image/png');
    gfxLoadCustomImage();
    toast('Grafik gespeichert, sie entsteht beim Drucken');
    redraw();
  } catch (e) { fail(e); }
}
/**
 * background image: scale down in the browser to at most 1920 px, upload as JPEG
 * @param {File} file
 * @param {function(): void} redraw redraw the page
 * @returns {Promise<void>}
 */
async function displayUploadBackground(file, redraw) {
  if (file.size > DISPLAY_BG_IMAGE_MAX_BYTES) { toast('Datei zu groß (höchstens 30 MB)'); return; }
  try {
    const url = URL.createObjectURL(file);
    const image = await displayReadImage(url);
    const { canvas } = displayScaledCanvas(image, { maxSide: DISPLAY_BG_IMAGE_MAX_SIDE, fallbackWidth: 1920, fallbackHeight: 1080, atLeastOnePixel: false });
    URL.revokeObjectURL(url);
    const blob = await displayCanvasBlob(canvas, 'image/jpeg', DISPLAY_BG_JPEG_QUALITY);
    state.settings.ui = await apiUploadRaw('PUT', '/api/ui/background', blob, 'image/jpeg');
    displayUiPref.bgOff = false; store.set('uiPref', displayUiPref);
    displayApplyBg();
    toast('Hintergrundbild gespeichert');
    redraw();
  } catch (e) { fail(e); }
}
/**
 * Attaches uploading, using and removing of the own graphic.
 * @param {HTMLElement} box
 * @param {function(): void} redraw redraw the page
 * @returns {void}
 */
function displayWireFigureImage(box, redraw) {
  $('#emo-img', box).addEventListener('change', (ev) => {
    const file = /** @type {HTMLInputElement} */ (ev.target).files[0];
    if (file) displayUploadFigureImage(file, redraw);
  });
  $('#emo-imguse', box)?.addEventListener('click', lockedClick(async () => {
    await displaySaveUi({ use_img: true });
    gfxLoadCustomImage();
    redraw();
  }));
  $('#emo-imgdel', box)?.addEventListener('click', lockedClick(async () => {
    if (!confirm('Eigene Grafik entfernen? Danach druckt die App wieder das Emoji. Das geht nicht rückgängig.')) return;
    try {
      state.settings.ui = await api('DELETE', 'ui/image');
      redraw();
    } catch (e) { fail(e); }
  }));
}
/**
 * Queue a slider value and, after DISPLAY_BG_SLIDER_SAVE_DELAY_MS without further movement, save all queued values.
 * @param {{ timer: any, pending: Record<string, number> }} saver shared timer and queued values
 * @param {string} key field in settings.ui
 * @param {number} value
 * @returns {void}
 */
function displayBgSliderQueueSave(saver, key, value) {
  saver.pending[key] = value;
  clearTimeout(saver.timer);
  saver.timer = setTimeout(() => {
    const changes = saver.pending;
    saver.pending = {};
    displaySaveUi(changes);
  }, DISPLAY_BG_SLIDER_SAVE_DELAY_MS);
}
/**
 * Sliders: show at once, save shortly after. One shared timer for both sliders – so
 * the changes are collected, otherwise the first value would be lost if both are moved in quick succession.
 * @param {HTMLElement} box
 * @returns {void}
 */
function displayWireBgSliders(box) {
  const saver = { timer: undefined, pending: {} };
  /**
   * Wire up slider: display at once, saving batched (displayBgSliderQueueSave).
   * @param {string} id selector of the slider (display: id + '-v')
   * @param {string} key field in settings.ui
   * @param {(raw: string) => string} labelOf display text
   * @param {(n: number) => number} valueOf stored value
   * @returns {void}
   */
  const wireSlider = (id, key, labelOf, valueOf) => $(id, box)?.addEventListener('input', (ev) => {
    const value = valueOf(Number(/** @type {HTMLInputElement} */ (ev.target).value));
    $(`${id}-v`, box).textContent = labelOf(/** @type {HTMLInputElement} */ (ev.target).value);
    state.settings.ui = { ...(state.settings.ui || {}), [key]: value };
    displayApplyBg();
    const coverPreview = $('.bg-prev span', box);
    if (coverPreview && key === 'bg_dim') coverPreview.style.opacity = String(value);
    displayBgSliderQueueSave(saver, key, value);
  });
  wireSlider('#bg-dim', 'bg_dim', (x) => `${x} %`, (x) => x / 100);
  wireSlider('#bg-blur', 'bg_blur', (x) => `${x} px`, (x) => x);
}
/**
 * Attaches uploading, removing, sliders and "do not show on this device" of the background image.
 * @param {HTMLElement} box
 * @param {function(): void} redraw redraw the page
 * @returns {void}
 */
function displayWireBackground(box, redraw) {
  $('#bg-img', box)?.addEventListener('change', (ev) => {
    const file = /** @type {HTMLInputElement} */ (ev.target).files[0];
    if (file) displayUploadBackground(file, redraw);
  });
  $('#bg-del', box)?.addEventListener('click', lockedClick(async () => {
    if (!confirm('Hintergrundbild für alle Geräte entfernen? Das geht nicht rückgängig.')) return;
    try {
      state.settings.ui = await api('DELETE', 'ui/background');
      displayApplyBg();
      redraw();
    } catch (e) { fail(e); }
  }));
  displayWireBgSliders(box);
  $('#bg-off', box)?.addEventListener('change', (ev) => {
    displayUiPref.bgOff = /** @type {HTMLInputElement} */ (ev.target).checked;
    store.set('uiPref', displayUiPref);
    displayApplyBg();
  });
}
/** Attaches all events of the appearance page; after changes it redraws itself. @param {HTMLElement} box @returns {void} */
function displayWireSettings(box) {
  /** Redraw the section and wire it up again. */
  const redraw = () => {
    box.innerHTML = displaySettingsHtml();
    displayWireSettings(box);
  };
  displayWireFolds(box);
  displayWireLookChoices(box);
  displayWireEmojiChoices(box);
  displayWireFigureImage(box, redraw);
  displayWireBackground(box, redraw);
  if (typeof toolbarSettingWire === 'function') toolbarSettingWire(box); // bar at the bottom (tabbar.js)
}
