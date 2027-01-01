'use strict';
/* Layerholm – Bambu printers as own, simplified drawings (no manufacturer images) for the live view.
   All models use the same format as printerTypeH2 (viewBox 300×360) and show progress, moving head
   and the emerging print object. Choice per printer: Settings › Printers › Model. */
// Prefix: drawing (printer drawings) – global names in this file are called drawing… or DRAWING_… (checked by tools/global-names.mjs)
/**
 * Types for the printer drawings (model, interface, nozzle, tray, drawing state).
 * @typedef {{ id: string, name: string, kind: string, nozzles: number, ams: string, note: string, brand?: string, big?: boolean,
 *   small?: boolean, hot?: boolean, tools?: number, screen?: 'top'|'low', body?: string, trim?: string, accent?: string,
 *   label?: string, amsName?: string }} PrModel  Printer model from DRAWING_MODELS (kind = build type of the drawing)
 * @typedef {{ id: string, name: string, addr: string, addrPh: string, code: string, codePh: string, hint: string,
 *   serial?: boolean, login?: boolean, nocode?: boolean, nofetch?: boolean, feat?: string, pickLabel?: string }} PrIface  Interface from DRAWING_IFACES
 * @typedef {{ id: number, active?: boolean }} PrNozzle  Nozzle for the drawing (id 1 = left, otherwise right)
 *   trayOf is written as a method: it always receives a nozzle from nozzles of the same object (e.g. LiveNozzle
 *   in printer.js) – so a function for the more specific nozzle type may be substituted.
 * @typedef {{ color?: string, paint?: string, empty?: boolean, pct?: number|null, run?: boolean }} PrTray  Tray of the large AMS (H3C/P3C)
 * @typedef {{ model?: string, plateCol: string, nozzles: PrNozzle[], trayOf?(z: PrNozzle): ({ color?: string }|null),
 *   printing?: boolean, paused?: boolean, finished?: boolean, pct?: number|null, colorLog?: Array<[number, string]>|null, objCol: string,
 *   amsTrays?: PrTray[], tool?: number, chamberTgt?: number|null, heats?: boolean }} PrKindState
 *   Drawing state of a printer (from printer.js or settings.js, live state or preview)
 */

/** Smallest font size in the on-screen text of a drawing (audit run 11 D2, ui2-3) */
const DRAWING_MIN_FONT = 12;
// hot = active chamber heating according to the maker (bambulab.com, checked 29.12.2026); its waves only while a target is set
// Models: build type controls the drawing; nozzles = nozzles as delivered; ams = matching AMS kinds
/** @type {PrModel[]} */
const DRAWING_MODELS = [
  { id: 'A1M', name: 'A1 mini', kind: 'mini', nozzles: 1, ams: 'AMS lite', note: 'offen · Bett fährt (Bettschubser) · 180 mm' },
  { id: 'A1', name: 'A1', kind: 'slinger', nozzles: 1, ams: 'AMS lite', note: 'offen · Bett fährt (Bettschubser) · 256 mm' },
  { id: 'A2L', name: 'A2L', kind: 'slinger', big: true, nozzles: 1, ams: 'AMS lite', note: 'offen · Bett fährt · großer Bauraum' },
  { id: 'P1P', name: 'P1P', kind: 'open', nozzles: 1, ams: 'AMS', note: 'offener CoreXY-Rahmen · 256 mm' },
  { id: 'P1S', name: 'P1S', kind: 'box', nozzles: 1, ams: 'AMS', note: 'geschlossen · 256 mm', screen: 'low', body: '#2b2f34', trim: '#3b4046' },
  { id: 'P2S', name: 'P2S', kind: 'box', nozzles: 1, ams: 'AMS 2 Pro / AMS HT', note: 'geschlossen · 256 mm', screen: 'top', body: '#2d3136', trim: '#4a5057' },
  { id: 'X1C', name: 'X1 Carbon', kind: 'box', nozzles: 1, ams: 'AMS', note: 'geschlossen · 256 mm', screen: 'top', body: '#1d2024', trim: '#33383e', label: 'X1C' },
  { id: 'X1E', name: 'X1E', kind: 'box', nozzles: 1, ams: 'AMS', note: 'geschlossen, beheizte Kammer · 256 mm', screen: 'top', body: '#3a3f45', trim: '#5a6168', hot: true },
  { id: 'X2D', name: 'X2D', kind: 'box', nozzles: 2, ams: 'AMS 2 Pro / AMS HT', note: 'geschlossen · zwei Düsen', screen: 'top', body: '#202327', trim: '#454b52', hot: true },
  { id: 'H2S', name: 'H2S', kind: 'h2', nozzles: 1, ams: 'AMS 2 Pro / AMS HT', note: 'groß · eine Düse · 340 mm', hot: true },
  { id: 'H2D', name: 'H2D', kind: 'h2', nozzles: 2, ams: 'AMS 2 Pro / AMS HT', note: 'groß · zwei Düsen · 350 mm', hot: true },
  { id: 'H2C', name: 'H2C', kind: 'h2', nozzles: 2, ams: 'AMS 2 Pro / AMS HT', note: 'groß · Düsenwechsler (Vortek)', hot: true },
  { id: 'H3C', name: 'H3C', kind: 'h3', tools: 9, nozzles: 1, ams: 'AMS 3H (fest oben, 9 Fächer) + weitere AMS möglich', note: 'Werkzeugwechsler · 9 Druckköpfe · 330 mm',
    hot: true },
  { id: 'P3C', name: 'P3C', kind: 'h3', tools: 7, nozzles: 1, ams: 'AMS 3P (fest oben, 7 Fächer) + bis zu 4 weitere AMS', note: 'Werkzeugwechsler · 7 Druckköpfe · 256 mm',
    amsName: 'AMS 3P', small: true },
  // other manufacturers (Klipper/Moonraker, OctoPrint, PrusaLink): only the build type for the drawing, one spool on the printer
  { id: 'MK4', name: 'Prusa MK4 / MK4S / MK3.9', brand: 'other', kind: 'mk', nozzles: 1, ams: 'Spule am Drucker', note: 'offen · Bett fährt · 250 mm · Spule oben', label: 'MK4' },
  { id: 'MK3', name: 'Prusa MK3 / MK3S+', brand: 'other', kind: 'mk', nozzles: 1, ams: 'Spule am Drucker', note: 'offen · Bett fährt · 250 mm', label: 'MK3' },
  { id: 'MINI', name: 'Prusa MINI / MINI+', brand: 'other', kind: 'prmini', nozzles: 1, ams: 'Spule am Drucker', note: 'offen · eine Säule · 180 mm', label: 'MINI' },
  { id: 'XL', name: 'Prusa XL', brand: 'other', kind: 'xl', tools: 5, nozzles: 1, ams: 'Spule am Drucker', note: 'offener CoreXY · Werkzeugwechsler · 360 mm', label: 'XL' },
  { id: 'CORE1', name: 'Prusa CORE One', brand: 'other', kind: 'box', nozzles: 1, ams: 'Spule am Drucker', note: 'geschlossen · CoreXY', screen: 'low', body: '#2b2f34',
    trim: '#e0662a', label: 'CORE' },
  { id: 'VORON', name: 'Voron 2.4 / Trident (Klipper)', brand: 'other', kind: 'voron', nozzles: 1, ams: 'Spule am Drucker', note: 'Profilrahmen · geschlossen · CoreXY',
    trim: '#c0392b', label: 'V2' },
  { id: 'K1', name: 'Creality K1 / K1C / K1 Max (Klipper)', brand: 'other', kind: 'box', nozzles: 1, ams: 'Spule am Drucker', note: 'geschlossen · CoreXY', screen: 'top',
    body: '#2a2d31', trim: '#5a6068', label: 'K1' },
  { id: 'K2', name: 'Creality K2 (mit CFS)', brand: 'other', kind: 'cfs', nozzles: 1, ams: 'CFS', note: 'geschlossen · CoreXY · CFS', screen: 'top',
    body: '#2a2d31', trim: '#5a6068', label: 'K2' },
  { id: 'K2PLUS', name: 'Creality K2 Plus (mit CFS)', brand: 'other', kind: 'cfs', nozzles: 1, ams: 'CFS', note: 'geschlossen · CoreXY · 350 mm · CFS', screen: 'top',
    body: '#2a2d31', trim: '#5a6068', label: 'K2+' },
  { id: 'K2PRO', name: 'Creality K2 Pro (mit CFS)', brand: 'other', kind: 'cfs', nozzles: 1, ams: 'CFS', note: 'geschlossen · CoreXY · beheizte Kammer · CFS', screen: 'top',
    body: '#2a2d31', trim: '#5a6068', label: 'K2P', hot: true },
  { id: 'U1', name: 'Snapmaker U1 (Klipper, 4 Werkzeugköpfe)', brand: 'other', kind: 'box', nozzles: 1, ams: 'Spule am Drucker', note: 'geschlossen · CoreXY · vier Werkzeugköpfe',
    screen: 'low', body: '#2b2f34', trim: '#3b4046', label: 'U1' },
  { id: 'PRO2', name: 'Raise3D Pro2 (zwei Düsen)', brand: 'other', kind: 'pro2', nozzles: 2, ams: 'Spule am Drucker', note: 'geschlossen · zwei Düsen · Spulenhalter außen',
    screen: 'top', body: '#25292d', trim: '#4a5057', label: 'PRO2' },
  { id: 'PRO2PLUS', name: 'Raise3D Pro2 Plus (zwei Düsen)', brand: 'other', kind: 'pro2', nozzles: 2, ams: 'Spule am Drucker', note: 'geschlossen · zwei Düsen · höherer Bauraum',
    screen: 'top', body: '#25292d', trim: '#4a5057', label: 'PRO2+' },
  { id: 'CC', name: 'Elegoo Centauri Carbon', brand: 'other', kind: 'box', nozzles: 1, ams: 'Spule am Drucker', note: 'geschlossen · CoreXY', screen: 'low',
    body: '#2b2f34', trim: '#3b4046', label: 'CC' },
  { id: 'AD5M', name: 'Flashforge Adventurer 5M / 5M Pro', brand: 'other', kind: 'open', nozzles: 1, ams: 'Spule am Drucker', note: 'CoreXY', label: '5M' },
  { id: 'AD5X', name: 'Flashforge AD5X (4 Farben)', brand: 'other', kind: 'open', nozzles: 1, ams: 'Spule am Drucker', note: 'CoreXY · vier Fächer', label: 'AD5X' },
  { id: 'ENDER', name: 'Ender 3 V3 / Neptune 4 / Kobra (Klipper)', brand: 'other', kind: 'ender', nozzles: 1, ams: 'Spule am Drucker', note: 'offen · Bett fährt · Profilrahmen',
    label: ' ' },
  { id: 'COREXY', name: 'CoreXY offen (allgemein)', brand: 'other', kind: 'open', nozzles: 1, ams: 'Spule am Drucker', note: 'offener Rahmen', label: ' ' },
  { id: 'SLINGER', name: 'Bettschubser (allgemein)', brand: 'other', kind: 'ender', nozzles: 1, ams: 'Spule am Drucker', note: 'offen · Bett fährt', label: ' ' },
  { id: 'BOX', name: 'Geschlossener Drucker (allgemein)', brand: 'other', kind: 'box', nozzles: 1, ams: 'Spule am Drucker', note: 'geschlossen', screen: 'low', body: '#2b2f34',
    trim: '#3b4046', label: ' ' },
];
// Type / interface per printer (Settings › Printers). The app only reads along, it controls nothing.
// Only what the setup shows is listed here; types, fields (serial/login/nocode) and feature switches (feat) are compared by
// tests/unit/printer-types.test.mjs with lib/printers/printer-types.js (the models above likewise with the server's model list).
const DRAWING_IFACES = [
  { id: 'bambu', name: 'Bambu Lab (LAN-Modus)', addr: 'IP-Adresse', addrPh: '192.168.1.50', code: 'Zugangscode', codePh: '8 Zeichen vom Display', serial: true,
    hint: 'Läuft im Heimnetz: Die App liest den Stand mit und kann Druckdateien senden. ' +
      'Lehnt der Drucker trotz richtigem Code ab, schalte dort den LAN-Modus mit Entwicklermodus ein.' },
  { id: 'moonraker', name: 'Klipper (Moonraker)', pickLabel: 'Klipper (Moonraker): auch Creality K1/K2, Voron, Sovol',
    addr: 'Adresse (IP oder Name, Port 7125)', addrPh: '192.168.1.60 oder voron.local:7125', code: 'API-Key (optional)',
    codePh: 'nur wenn Moonraker einen verlangt',
    hint: 'Für Mainsail/Fluidd-Drucker (Creality K1, K2, K2 Plus, K2 Pro, Voron, Sovol …). ' +
      'Ohne Port nimmt die App 7125. Einen API-Key braucht es nur, wenn dein Heimnetz in Moonraker nicht unter trusted_clients steht. ' +
      TERMS_UNCHECKED },
  { id: 'octoprint', name: 'OctoPrint', addr: 'Adresse (IP oder Name)', addrPh: 'octopi.local oder 192.168.1.70', code: 'API-Key', codePh: 'aus OctoPrint › Application Keys',
    hint: 'API-Key in OctoPrint unter Einstellungen › Application Keys (oder API) anlegen. Druckdateien müssen in OctoPrint liegen (nicht auf der SD-Karte des Druckers), ' +
      `damit die App den Verbrauch lesen kann. ${TERMS_UNCHECKED}` },
  { id: 'prusalink', name: 'PrusaLink (MK4, XL, MINI, CORE One)', addr: 'IP-Adresse', addrPh: '192.168.1.80', code: 'Passwort', codePh: 'vom Drucker-Display', login: true,
    hint: 'Benutzer und Passwort stehen am Drucker unter Einstellungen › Netzwerk › PrusaLink (Benutzer meist „maker“). Ältere Firmware mit API-Key: Benutzer leer lassen ' +
      `und den Key als Passwort eintragen. ${TERMS_UNCHECKED}` },
  { id: 'creality', name: 'Creality K1 / K2 ohne Root', addr: 'IP-Adresse', addrPh: '192.168.1.90', code: '', codePh: '', feat: 'creality', nocode: true, nofetch: true,
    hint: 'Liest den Stand, den die Original-Firmware im Heimnetz auf Port 9999 sendet (wie Creality Print). Die App liest nur und braucht kein Root. ' +
      'Die Druckdatei kann die App so nicht holen: Gramm und Kosten kommen aus dem Druckerstand bzw. werden beim Buchen eingetragen. Kamera nur bei der K1-Serie. Mit Root ' +
        `(Klipper/Moonraker) besser „Klipper (Moonraker)“ wählen. ${TERMS_UNCHECKED}` },
  { id: 'raise3d', name: 'Raise3D Pro2 / Pro2 Plus (lokal, nur lesen)', addr: 'IP-Adresse', addrPh: '192.168.1.95', code: 'Zugriffspasswort',
    codePh: 'Machine › Developer › Access password', feat: 'raise3d', nofetch: true,
    hint: 'Liest Stand, Fortschritt, Restzeit, beide Düsen, Bett und Dateiname über die lokale „Remote Access API“ (Port 10800). Die App liest nur und ' +
      'steuert nichts. ' +
      'Am Drucker erst einschalten: Machine › Developer › Enable Remote Access API (ggf. mit dem Sicherheitspasswort); das Zugriffspasswort steht dort unter Access password. ' +
        TERMS_UNCHECKED },
  { id: 'elegoo', name: 'Elegoo Centauri Carbon (Beta)', addr: 'IP-Adresse', addrPh: '192.168.1.96', code: '', codePh: '',
    feat: 'elegoo', nocode: true, nofetch: true,
    hint: `Beta: ${TERMS_UNCHECKED} Liest Stand, Fortschritt, Restzeit, Temperaturen und Dateiname im Heimnetz (Port 3030). ` +
      `Die App liest nur und steuert nichts. Die IP-Adresse zeigt dein Drucker oder dein Router an. Gramm und Kosten trägst du beim Buchen selbst ein. ` +
      `Die Farben einer CANVAS-Einheit liest die App noch nicht.` },
  { id: 'flashforge', name: 'Flashforge 5M / AD5X (Beta)', addr: 'IP-Adresse', addrPh: '192.168.1.97', serial: true,
    code: 'Zugangscode', codePh: 'vom Drucker-Display', feat: 'flashforge', nofetch: true,
    hint: `Beta: ${TERMS_UNCHECKED} Schalte am Drucker den Modus „Nur LAN“ ein; dort steht auch der Zugangscode. Die Seriennummer steht in den ` +
      `Geräteangaben. Die App liest Stand, Fortschritt, Restzeit, Temperaturen, Dateiname und beim AD5X die Farben (Port 8898). Sie steuert nichts. ` +
      `Im Modus „Nur LAN“ sind die Hersteller-App und die Cloud aus.` },
];
/**
 * All printer types for running text, without the additions in brackets: "A, B oder C".
 * @returns {string}
 */
const drawingIfaceList = () => DRAWING_IFACES.map((x) => x.name.replace(/ \(.*\)$/, '')).join(', ').replace(/, (?=[^,]*$)/, ' oder ');
/**
 * Interface for the ID; an unknown ID falls back to Bambu (first entry).
 * @param {string} id ID from DRAWING_IFACES
 * @returns {PrIface}
 */
const drawingIface = (id) => DRAWING_IFACES.find((x) => x.id === id) || DRAWING_IFACES[0];
/**
 * Printer model for the ID; unknown or empty gives the H2C.
 * @param {string|undefined} id ID from DRAWING_MODELS
 * @returns {PrModel}
 */
const drawingModel = (id) => DRAWING_MODELS.find((m) => m.id === id) || DRAWING_MODELS.find((m) => m.id === 'H2C');
/** The filament switch exists on two nozzles only; a stored answer stays in sight. @param {HTMLFormElement} f printer card @returns {void} */
function settingsEvShowTrackSwitch(f) {
  const model = DRAWING_MODELS.find((m) => m.id === f.model?.value); // no model chosen yet: nothing to ask
  const fits = f.iface.value === 'bambu' && ((model?.nozzles || 0) > 1 || !!f.track_switch?.value);
  /** @type {HTMLElement} */ (f.querySelector('[data-ifonly="switch"]')).hidden = !fits;
}

/**
 * shared print head: housing, nozzle(s) with filament color, moves back and forth while printing
 * @param {string} uid ID for gradients (url(#uid-…))
 * @param {PrKindState} o
 * @param {number} x center horizontal
 * @param {number} y top edge
 * @param {number} w width of the head
 * @param {number} sweep half travel while printing
 * @param {{ h: number, r?: number, short?: boolean, face?: string, strand?: number }} opt h = head height, strand = length of the filament strand
 * @returns {string} SVG
 */
function drawingHead(uid, o, x, y, w, sweep, opt) {
  const two = o.nozzles.length > 1;
  const noz = o.nozzles.map((z) => {
    const nx = !two ? 0 : z.id === 1 ? -w / 5 : w / 5;
    const t = o.trayOf ? o.trayOf(z) : null;
    const on = z.active && o.printing;
    const h = opt.short ? 6 : 8;
    return `<rect x="${nx - 3}" y="${opt.h - 2}" width="6" height="${h}" rx="1.2" fill="${on ? '#ffb347' : '#8b9096'}"/>
      <path d="M${nx - 2.2} ${opt.h - 2 + h} h4.4 l-1.4 3.6 h-1.6z" fill="${on ? '#ff8a00' : '#6d7378'}"/>
      <circle cx="${nx}" cy="${opt.h * 0.42}" r="3.2" fill="${cssCol(t && t.color, '#555')}" stroke="rgba(0,0,0,.35)" stroke-width=".6"/>`;
  }).join('');
  const move = o.printing
    ? `<animateTransform attributeName="transform" type="translate" additive="sum" values="${-sweep} 0;${sweep} 0;${-sweep} 0" keyTimes="0;.5;1" calcMode="spline" ` +
      `keySplines=".45 0 .55 1;.45 0 .55 1" dur="2.6s" repeatCount="indefinite"/>` : '';
  const strand = opt.strand ? `<line x1="0" y1="${opt.h + 9}" x2="0" y2="${opt.strand.toFixed(1)}" stroke="${o.objCol}" stroke-width="1.5" opacity=".9"/>` : '';
  return `<g transform="translate(${x} ${y.toFixed(1)})"><g>${move}
    <rect x="${-w / 2}" y="0" width="${w}" height="${opt.h}" rx="${opt.r || 5}" fill="url(#${uid}-head)"/>
    ${opt.face ? `<rect x="${-w / 2 + 5}" y="5" width="${w - 10}" height="${Math.min(9, opt.h / 3)}" rx="2" fill="${opt.face}"/>` : ''}
    ${noz}${strand}</g></g>`;
}
/**
 * Shared gradients (chamber, glass, head, metal, light) of a drawing, with an own ID per drawing.
 * @param {string} uid ID of the drawing
 * @returns {string} SVG-<defs>
 */
const drawingDefs = (uid) => `<defs>
  <linearGradient id="${uid}-ch" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#262a2f"/><stop offset="1" stop-color="#121417"/></linearGradient>
  <linearGradient id="${uid}-gl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".10"/>` +
    `<stop offset=".28" stop-color="#fff" stop-opacity=".02"/><stop offset=".3" stop-color="#fff" stop-opacity=".09"/>` +
      `<stop offset=".36" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient>
  <linearGradient id="${uid}-head" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9ecee"/><stop offset="1" stop-color="#b9bec3"/></linearGradient>
  <linearGradient id="${uid}-mtl" x1="0" x2="1"><stop offset="0" stop-color="#4a4f55"/><stop offset=".5" stop-color="#5b6168"/><stop offset="1" stop-color="#3a3f45"/>` +
    `</linearGradient>
  <radialGradient id="${uid}-led" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
</defs>`;
/**
 * Screen with progress
 * @param {PrKindState} o
 * @param {number} x
 * @param {number} y
 * @param {number} w Width
 * @param {number} h Height
 * @returns {string} SVG
 */
function drawingScreen(o, x, y, w, h) {
  const p = Math.max(0, Math.min(100, o.pct || 0)) / 100;
  const on = o.printing || o.paused || o.finished;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#0c0e11" stroke="#30353b" stroke-width="1"/>
    ${on ? `<text x="${x + w / 2}" y="${y + h * 0.58}" text-anchor="middle" class="h2-scr-big"
      data-css="font-size:${Math.max(DRAWING_MIN_FONT, Math.min(16, h * 0.5))}px">${o.finished ? '✓' : `${Math.round(
      p * 100)}%`}</text>
      <rect x="${x + 5}" y="${y + h - 6}" width="${w - 10}" height="2.5" rx="1.2" fill="#2b3036"/><rect x="${x + 5}" y="${y + h - 6}" width="${((w - 10) * (o.finished
        ? 1 : p)).toFixed(1)}" height="2.5" rx="1.2" fill="${o.objCol}"/>`
    : `<rect x="${x + 5}" y="${y + 5}" width="${w - 10}" height="${h - 10}" rx="2" fill="#262b31"/>`}`;
}
/**
 * Build plate seen obliquely from the front
 * @param {PrKindState} o
 * @param {number} cx center horizontal
 * @param {number} y top edge
 * @param {number} w width at the front
 * @returns {string} SVG
 */
const drawingPlate = (o, cx, y, w) => {
  const a = w / 2, b = a - 14;
  const pts = `${cx - b},${y.toFixed(1)} ${cx + b},${y.toFixed(1)} ${cx + a},${(y + 10).toFixed(1)} ${cx - a},${(y + 10).toFixed(1)}`;
  return `<polygon points="${pts}" fill="${o.plateCol}"/><polygon points="${pts}" class="pr-plate-tex"/>`;
};
/**
 * Lettering at the bottom of the device (only the model name; a "Bambu Lab" in front would have dropped below 12 px when the drawing is scaled down).
 * @param {number} x
 * @param {number} y
 * @param {string} name model name
 * @param {string} [anchor='end'] text-anchor
 * @returns {string} SVG
 */
const drawingLogo = (x, y, name, anchor = 'end') => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="h2-logo">
  <tspan font-size="12" font-weight="700">${esc(name)}</tspan></text>`;

/* ---------- shared calculations and small parts of all drawings ---------- */
/**
 * p = progress 0…1; shown = visible share of the object (while printing/paused the progress, finished = all)
 * @param {PrKindState} o
 * @returns {{ p: number, shown: number }}
 */
const drawingState = (o) => {
  const p = Math.max(0, Math.min(100, o.pct || 0)) / 100;
  const active = o.printing || o.paused;
  return { p, shown: active ? p : o.finished ? 1 :
  0 }; };
/**
 * Top edge of the bed for printers whose bed lowers: starts just below the nozzle, without a print rests at the bottom
 * @param {PrKindState} o
 * @param {number} shown visible share 0…1
 * @param {number} tipY Height of the nozzle tip
 * @param {number} objHeight full object height
 * @param {number} idleTop top edge at rest
 * @returns {number}
 */
const drawingBedTop = (o, shown, tipY, objHeight, idleTop) => (o.printing || o.paused || o.finished ? tipY - 2 + objHeight * shown : idleTop);
/**
 * Path the head travels back and forth while printing: as wide as the object, but never completely still
 * @param {number} objWidth Width of the print object
 * @param {number} [minSweep=8]
 * @returns {number}
 */
const drawingSweep = (objWidth, minSweep = 8) => Math.max(minSweep, objWidth / 2 - 6);
/**
 * Length of the filament strand below the nozzle (only while printing and something already stands)
 * @param {PrKindState} o
 * @param {number} shown visible share 0…1
 * @param {number} length Length in px
 * @returns {number}
 */
const drawingStrand = (o, shown, length) => (o.printing && shown > 0 ? length : 0);
/**
 * two device feet at the bottom
 * @param {number} xLeft
 * @param {number} xRight
 * @param {number} y
 * @param {number} [width=16]
 * @returns {string} SVG
 */
const drawingFeet = (xLeft, xRight, y, width = 16) =>
  `<rect x="${xLeft}" y="${y}" width="${width}" height="5" rx="1.5" fill="#0d0e10"/><rect x="${xRight}" y="${y}" width="${width}" height="5" rx="1.5" fill="#0d0e10"/>`;

/* ---------- enclosed CoreXY printers: X1C, X1E, P1S, P2S ---------- */
/**
 * Enclosed CoreXY printer from the front (X1C, X1E, P1S, P2S, CORE One, K1 …).
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function printerTypeBox(o, m) {
  const uid = `bx${m.id}`;
  const objHeight = 88, tipY = 128;
  const { shown } = drawingState(o);
  const bedTop = drawingBedTop(o, shown, tipY, objHeight, 222);
  const base = bedTop + 5;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, 150, objHeight, 118);
  const top = m.screen === 'top';
  // Door: below the screen at the top or above the screen at the bottom
  const doorY = top ? 74 : 44, doorB = m.screen === 'low' ? 286 : 306;
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="${esc(m.name)} von vorn">${drawingDefs(uid)}
    <rect x="34" y="20" width="232" height="10" rx="3" fill="#15181b" stroke="${m.trim}" stroke-width="1"/>
    <rect x="34" y="22" width="232" height="6" rx="2" fill="url(#${uid}-gl)"/>
    <rect x="28" y="28" width="244" height="300" rx="9" fill="${m.body}"/>
    <rect x="28" y="28" width="244" height="300" rx="9" fill="none" stroke="${m.trim}" stroke-width="1.5"/>
    ${top ? `${drawingScreen(o, 44, 38, 64, 30)}${drawingLogo(256, 56, m.label || m.name)}` : drawingLogo(256, 312, m.label || m.name)}
    ${m.screen === 'low' ? drawingScreen(o, 44, 294, 52, 24) : ''}
    <rect x="44" y="${doorY}" width="212" height="${doorB - doorY}" rx="5" fill="url(#${uid}-ch)"/>
    <rect x="44" y="${doorY}" width="212" height="${doorB - doorY}" rx="5" fill="url(#${uid}-led)"/>
    ${m.hot ? `<rect x="60" y="${doorB - 30}" width="26" height="18" rx="2" fill="#2a2e33"/>${o.heats ? gfxHeat(64, doorB - 46) : ''}` : ''}
    <line x1="64" y1="${doorY + 10}" x2="64" y2="${doorB - 4}" stroke="#3b4046" stroke-width="2.5"/><line x1="236" y1="${doorY +
      10}" x2="236" y2="${doorB - 4}" stroke="#3b4046" stroke-width="2.5"/>
    <g>
      <rect x="64" y="${(bedTop + 10).toFixed(1)}" width="172" height="5" rx="1.5" fill="#2f3439"/>
      ${drawingPlate(o, 150, bedTop, 160)}
      <rect x="141" y="${(bedTop + 15).toFixed(1)}" width="18" height="${Math.max(0, doorB - bedTop - 15).toFixed(1)}" fill="#24282c"/>
    </g>
    ${obj}
    <rect x="50" y="${doorY + 16}" width="200" height="6" rx="2" fill="#3a3f45"/>
    <line x1="50" y1="${doorY + 13}" x2="250" y2="${doorY + 13}" stroke="#2a2e33" stroke-width="1.5"/>
    ${drawingHead(uid, o, 150, doorY + 12, 34, drawingSweep(ow), { h: tipY - doorY - 23, face: '#24282d', strand: drawingStrand(o, shown, base - vis - doorY - 12) })}
    <rect x="44" y="${doorY}" width="212" height="${doorB - doorY}" rx="5" fill="url(#${uid}-gl)" pointer-events="none"/>
    <rect x="44" y="${doorY}" width="212" height="${doorB - doorY}" rx="5" fill="none" stroke="${m.trim}" stroke-width="2"/>
    <rect x="249" y="${(doorY + doorB) / 2 - 26}" width="4" height="52" rx="2" fill="#0f1113"/>
    <rect x="28" y="318" width="244" height="10" rx="3" fill="#15171a"/>
    ${drawingFeet(40, 244, 328)}
  </svg>`;
}

/* ---------- Creality K2 / K2 Plus / K2 Pro: closed printer with CFS (spool box) on top ---------- */
// Margin above the printer where the CFS sits (the viewBox starts correspondingly higher), and dimensions of the box: width and left margin
// for the K2 / K2 Pro, for the K2 Plus (as wide as the printer), spool radius outer / inner / hub, rounding
const DRAWING_CFS_EDGE = 58, DRAWING_CFS_SPACING = 6;
const DRAWING_CFS_NARROW = { x: 44, w: 212 };
const DRAWING_CFS_WIDE = { x: 28, w: 244 };
const DRAWING_CFS_RADII = { outer: 15, inner: 11, hub: 3.5 };
const DRAWING_BOX_WIDTH = 300, DRAWING_BOX_HEIGHT = 360; // viewBox of printerTypeBox
const DRAWING_CFS_MIDDLE = [0.125, 0.375, 0.625, 0.875];
const DRAWING_CFS_ROUNDING = 7, DRAWING_CFS_FRAME = 1.5, DRAWING_CFS_MIDDLE_Y = 0.5;
// Default colors of the four CFS spools as long as the printer reports no trays
const DRAWING_CFS_COLORS = ['#c9ced3', '#e2574c', '#4c8fe2', '#e2c44c'];
/**
 * One CFS spool: rim, yarn in the color of the tray (empty = dark) and hub.
 * @param {number} cx Center x
 * @param {number} cy center y
 * @param {string} col yarn color
 * @returns {string} SVG part
 */
function drawingCfsSpool(cx, cy, col) {
  const r = DRAWING_CFS_RADII;
  const split = spoolSvgPaint(`cfs${cx}-${cy}`, col);
  return `<circle cx="${cx}" cy="${cy}" r="${r.outer}" fill="#15181b"/>${split?.defs || ''}<circle cx="${cx}" cy="${cy}" r="${r.inner}" ${
    split ? split.attr : `fill="${col}"`}/>`
    + `<circle cx="${cx}" cy="${cy}" r="${r.hub}" fill="#0f1113"/>`;
}
/**
 * CFS: flat box on the printer with four spools side by side (colors from the reported trays, otherwise default colors).
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG part
 */
function drawingCfs(o, m) {
  const { x, w } = m.id === 'K2PLUS' ? DRAWING_CFS_WIDE : DRAWING_CFS_NARROW;
  const y = -DRAWING_CFS_EDGE + DRAWING_CFS_SPACING, h = DRAWING_CFS_EDGE - DRAWING_CFS_SPACING, tray = (/** @type {number} */ i) => (o.amsTrays && o.amsTrays[i]) || null;
  const spools = DRAWING_CFS_COLORS.map((std, i) => {
    const t = tray(i);
    return drawingCfsSpool(x + w * DRAWING_CFS_MIDDLE[i], y + h * DRAWING_CFS_MIDDLE_Y, t ? (t.empty ? '#1c1f23' : t.paint || t.color || '#8a9096') : std);
  }).join('');
  return `<g aria-label="CFS"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${DRAWING_CFS_ROUNDING}" fill="#1f2226" stroke="${m.trim}"
    stroke-width="${DRAWING_CFS_FRAME}"/>${spools}</g>`;
}
/**
 * Creality K2 / K2 Plus / K2 Pro: drawing of the closed printer (printerTypeBox) with the CFS on top.
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function drawingTypeCfs(o, m) {
  return printerTypeBox(o, m).replace('viewBox="0 0 300 360"', `viewBox="0 -${DRAWING_CFS_EDGE} ${DRAWING_BOX_WIDTH} ${DRAWING_BOX_HEIGHT + DRAWING_CFS_EDGE}"`)
    .replace(/<[/]svg>\s*$/, `${drawingCfs(o, m)}</svg>`);
}

/* ---------- Raise3D Pro2 / Pro2 Plus: closed printer with two nozzles and a spool holder each on the outside ---------- */
const DRAWING_SIDESPOOL_EDGE = 34, DRAWING_SIDESPOOL_WIDTH = 368;       // side margin for the spools, width of the extended viewBox
const DRAWING_SIDESPOOL_SPOOL = { y: 110, r: 24, left: -4, right: 304 }; // spool height, radius and center left / right
const DRAWING_SIDESPOOL_ARM = { left: 8, right: 272, width: 20, height: 4, middle: 150 }; // holder arm to the spool: x left / right, dimensions, center of the printer
/**
 * Raise3D Pro2 / Pro2 Plus: drawing of the closed printer (printerTypeBox) with spool holders left (left nozzle) and right (right nozzle).
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function drawingTypePro2(o, m) {
  const s = DRAWING_SIDESPOOL_SPOOL, a = DRAWING_SIDESPOOL_ARM;
  /** Spool of a nozzle (id 1 = left, 0 = right) with its own color. @param {number} id @param {number} cx @returns {string} */
  const spool = (id, cx) => {
    const z = o.nozzles.find((n) => n.id === id);
    const arm = `<rect x="${cx < a.middle ? a.left : a.right}" y="${s.y - a.height / 2}" width="${a.width}" height="${a.height}" rx="2" fill="#2b2f34"/>`;
    return arm + drawingSpool(z ? { ...o, nozzles: [z] } : o, cx, s.y, s.r);
  };
  return printerTypeBox(o, m).replace('viewBox="0 0 300 360"', `viewBox="-${DRAWING_SIDESPOOL_EDGE} 0 ${DRAWING_SIDESPOOL_WIDTH} 360"`)
    .replace(/<[/]svg>\s*$/, `<g aria-label="Spulenhalter">${spool(1, s.left)}${spool(0, s.right)}</g></svg>`);
}

/* ---------- P1P: open CoreXY frame ---------- */
/**
 * Open CoreXY frame from the front (P1P and generic open CoreXY).
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function printerTypeOpen(o, m) {
  const uid = 'p1p';
  const objHeight = 88, tipY = 124;
  const { shown } = drawingState(o);
  const bedTop = drawingBedTop(o, shown, tipY, objHeight, 222);
  const base = bedTop + 5;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, 150, objHeight, 118);
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="P1P von vorn">${drawingDefs(uid)}
    <rect x="44" y="40" width="212" height="250" fill="rgba(120,130,140,.06)"/>
    <line x1="58" y1="44" x2="58" y2="290" stroke="#2b2f34" stroke-width="3"/><line x1="242" y1="44" x2="242" y2="290" stroke="#2b2f34" stroke-width="3"/>
    <rect x="28" y="28" width="18" height="300" rx="4" fill="url(#${uid}-mtl)"/>
    <rect x="254" y="28" width="18" height="300" rx="4" fill="url(#${uid}-mtl)"/>
    <rect x="28" y="28" width="244" height="16" rx="4" fill="#2b2f34"/>
    <g>
      <rect x="64" y="${(bedTop + 10).toFixed(1)}" width="172" height="5" rx="1.5" fill="#2f3439"/>
      ${drawingPlate(o, 150, bedTop, 160)}
      <rect x="141" y="${(bedTop + 15).toFixed(1)}" width="18" height="${Math.max(0, 290 - bedTop - 15).toFixed(1)}" fill="#24282c"/>
    </g>
    ${obj}
    <rect x="46" y="62" width="208" height="6" rx="2" fill="#3a3f45"/>
    ${drawingHead(uid, o, 150, 58, 34, drawingSweep(ow), { h: tipY - 69, face: '#24282d', strand: drawingStrand(o, shown, base - vis - 58) })}
    <rect x="28" y="288" width="244" height="40" rx="5" fill="#25292e"/>
    ${drawingScreen(o, 40, 296, 52, 24)}
    ${drawingLogo(258, 316, m.label || m.name)}
    ${drawingFeet(40, 244, 328)}
  </svg>`;
}

/* ---------- A1 / A1 mini: bed moves, head rises with the height ---------- */
/**
 * Frame of the A1 / A1 mini: mini with one column on the left and a boom, A1 with two columns and a crossbeam
 * @param {string} uid ID of the drawing
 * @param {boolean} mini A1 mini?
 * @param {number} cx Center horizontally
 * @param {number} beamY Height of the crossbeam
 * @returns {string} SVG
 */
function drawingSlingerFrame(uid, mini, cx, beamY) {
  return mini
    ? `<rect x="40" y="44" width="22" height="236" rx="5" fill="url(#${uid}-mtl)"/>
       <rect x="44" y="30" width="14" height="18" rx="3" fill="#2b2f34"/>
       <circle cx="51" cy="34" r="13" fill="none" stroke="#3a3f45" stroke-width="5"/>
       <rect x="60" y="${(beamY + 6).toFixed(1)}" width="${cx + 72 - 60}" height="10" rx="3" fill="#3a3f45"/>
       <rect x="54" y="${(beamY + 2).toFixed(1)}" width="16" height="18" rx="3" fill="#2b2f34"/>`
    : `<rect x="34" y="52" width="18" height="226" rx="4" fill="url(#${uid}-mtl)"/>
       <rect x="248" y="52" width="18" height="226" rx="4" fill="url(#${uid}-mtl)"/>
       <rect x="30" y="40" width="240" height="16" rx="5" fill="#2b2f34"/>
       <circle cx="150" cy="30" r="14" fill="none" stroke="#3a3f45" stroke-width="5"/><rect x="146" y="30" width="8" height="12" fill="#2b2f34"/>
       <rect x="46" y="${(beamY + 6).toFixed(1)}" width="208" height="10" rx="3" fill="#3a3f45"/>
       <rect x="40" y="${(beamY + 2).toFixed(1)}" width="18" height="18" rx="3" fill="#2b2f34"/><rect x="242" y="${(beamY + 2).toFixed(
         1)}" width="18" height="18" rx="3" fill="#2b2f34"/>`;
}
/**
 * A1 / A1 mini / A2L from the front: bed moves back and forth, the head rises with the object height.
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function printerTypeSlinger(o, m) {
  const mini = m.kind === 'mini';
  const uid = mini ? 'a1m' : 'a1';
  const objHeight = mini ? 92 : 100;
  const { shown } = drawingState(o);
  const bedY = 268;                         // plate sits fixed on the base, only moves back and forth
  const base = bedY + 5;
  const cx = mini ? 164 : 150, plateW = mini ? 128 : m.big ? 206 : 176;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, cx, objHeight, mini ? 96 : 120);
  const headH = 40;
  const tip = shown > 0 ? base - vis - 3 : 150;       // nozzle sits on the top layer
  const beamY = tip - headH - 2;
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="${esc(m.name)} von vorn">${drawingDefs(uid)}
    ${drawingSlingerFrame(uid, mini, cx, beamY)}
    <rect x="${mini ? 40 : 30}" y="278" width="${mini ? 228 : 240}" height="42" rx="7" fill="#25292e"/>
    <rect x="${mini ? 40 : 30}" y="278" width="${mini ? 228 : 240}" height="42" rx="7" fill="none" stroke="#3a3f45" stroke-width="1.2"/>
    <g>${drawingBedMove(o)}
      <rect x="${cx - plateW / 2 + 4}" y="${bedY + 10}" width="${plateW - 8}" height="5" rx="1.5" fill="#2f3439"/>
      ${drawingPlate(o, cx, bedY, plateW)}
      ${obj}
    </g>
    ${drawingHead(uid, o, cx, beamY, 30, drawingSweep(ow, 6), { h: headH, r: 6, face: '#2a2e33', strand: drawingStrand(o, shown, tip - beamY - 40) })}
    ${drawingScreen(o, mini ? 216 : 214, 286, 44, 24)}
    ${drawingLogo(mini ? 52 : 42, 306, m.name, 'start')}
    ${drawingFeet(mini ? 50 : 40, mini ? 242 : 244, 320)}
  </svg>`;
}

/* ---------- H3C / P3C: tool changer with 9 or 7 print heads, large AMS fixed on top ---------- */
// H3C: AMS 3H, 9 trays (front 1-3-5-7-9, back 2-4-6-8, dryer tray; not checked on a device), 330 mm. P3C: AMS 3P, 7 trays (front 1-3-5-7, back 2-4-6, dryer
// accessory only), 256 mm – drawn a bit smaller. o.amsTrays (optional): trays of the large AMS; o.tool: active head.
// Colors of the trays as long as the printer reports none (preview in the settings)
const DRAWING_H3_DEMO_COLORS = ['#e8590c', '#2f9e44', '#1c7ed6', '#f1f3f5', '#212529', '#fab005', '#c2255c', '#7048e8', '#868e96'];
const DRAWING_H3_TOOL_SPACING = 20;  // spacing of the print heads in the shelf
const DRAWING_H3_TUBE_SPACING = 3;   // spacing of the tubes at the feed on top

/**
 * AMS 3H as in the original: spools stand side by side (view onto the winding, flanges left and right);
 * back = rear row (darker, peeks out above and between the front one)
 * @param {string} uid ID of the drawing
 * @param {number} x center horizontal
 * @param {number} cy center vertical
 * @param {number} w Width
 * @param {number} h Height
 * @param {PrTray} t
 * @param {boolean} back rear row?
 * @returns {string} SVG
 */
function drawingH3Spool(uid, x, cy, w, h, t, back) {
  const flangeW = 3.2, x0 = x - w / 2;
  const flange = (fx) => `<rect x="${(fx).toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${flangeW}" height="${h}" rx="1.6" fill="${back ? '#33383e' : '#40464d'}"/>`;
  if (t.empty) return `<g opacity="${back ? 0.7 : 1}">${flange(x0 - flangeW)}${flange(x0 + w)}<rect x="${x0}" y="${(cy - 5).toFixed(
    1)}" width="${w}" height="10" fill="#2a2e33"/><rect x="${x0 + 1}" y="${(cy - h / 2 + 2).toFixed(
      1)}" width="${w - 2}" height="${h - 4}" fill="none" stroke="#6b7178" stroke-dasharray="3 3"/></g>`;
  const fill = t.pct == null ? 1 : Math.max(0, Math.min(100, t.pct)) / 100;
  const core = 10, windingH = core + (h - 4 - core) * fill;
  const split = spoolSvgPaint(uid, t.paint || t.color);
  return `<g opacity="${back ? 0.78 : 1}">
      <rect x="${x0}" y="${(cy - 5).toFixed(1)}" width="${w}" height="10" fill="#2a2e33"/>
      <rect x="${x0}" y="${(cy - windingH / 2).toFixed(1)}" width="${w}" height="${windingH.toFixed(1)}" ${split ? split.attr : `fill="${cssCol(t.color)}"`}/>${split?.defs || ''}
      <rect x="${x0}" y="${(cy - windingH / 2).toFixed(1)}" width="${w}" height="${windingH.toFixed(1)}" fill="url(#${uid}-wind)"/>
      ${flange(x0 - flangeW)}${flange(x0 + w)}
      ${t.run ? `<rect x="${(x0 - flangeW - 1.5).toFixed(1)}" y="${(cy - h / 2 - 1.5).toFixed(1)}" width="${(w + 2 * flangeW + 3).toFixed(1)}" height="${h +
        3}" rx="3" fill="none" stroke="var(--accent, #2bb3a3)" stroke-width="2"/>` : ''}</g>`;
}

/**
 * large AMS on top of the printer: rear row, (with the AMS 3H) dryer tray, front row, transparent hood
 * @param {string} uid ID of the drawing
 * @param {PrModel} m
 * @param {PrTray[]} trays
 * @returns {string} SVG
 */
function drawingH3Ams(uid, m, trays) {
  const n = trays.length, frontCount = Math.ceil(n / 2), p3 = /3P/.test(m.amsName || ''); // the model says which one it is
  // Spacing of the spools so that frontCount spools fit across the width at the front; the rear ones are offset in between
  const gap = 240 / frontCount, xFront = (i) => 30 + gap / 2 + i * gap, xBack = (k) => 30 + gap + k * gap;
  // the rows take turns: odd slot numbers in front, even ones behind
  const back = Array.from({ length: n - frontCount }, (_, k) => drawingH3Spool(uid, xBack(k), 44, 28, 54, trays[2 * k + 1], true)).join('');
  const front = Array.from({ length: frontCount }, (_, k) => drawingH3Spool(uid, xFront(k), 74, 31, 62, trays[2 * k], false)).join('');
  const dryer = p3 ? '' : `<rect x="${xBack(2) - 22}" y="12" width="${xBack(3) - xBack(2) +
    44}" height="30" rx="4" fill="none" stroke="#f08c00" stroke-width="1.2" stroke-dasharray="3 2" opacity=".85"/>
    <text x="${(xBack(2) + xBack(3)) / 2}" y="21" text-anchor="middle" font-size="6" fill="#f08c00">Trockner</text>`;
  return `<linearGradient id="${uid}-ams" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9ecef" stop-opacity=".30"/>` +
    `<stop offset=".6" stop-color="#c9ced3" stop-opacity=".12"/><stop offset="1" stop-color="#aab1b7" stop-opacity=".22"/></linearGradient>
    <linearGradient id="${uid}-wind" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/>` +
      `<stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></linearGradient>
    <path d="M22 110 L32 4 H268 L278 110 Z" fill="#2b3035"/>
    ${back}${dryer}${front}
    <path d="M22 110 L32 4 H268 L278 110 Z" fill="url(#${uid}-ams)" stroke="#c9ced3" stroke-width="1.5"/>
    <line x1="32" y1="4" x2="268" y2="4" stroke="#eef1f3" stroke-width="2" opacity=".6"/>
    <rect x="22" y="102" width="256" height="8" fill="#3a3f45"/>
    <rect x="138" y="103" width="24" height="5" rx="2" fill="#e8890c" opacity=".85"/>
    <text x="30" y="108" class="h2-logo" font-size="6" data-css="fill:#c9ced3">${m.amsName || 'AMS 3H'}</text>`;
}

/**
 * Distance from the middle print head (i = 0 … n-1), in "slots"
 * @param {number} n Number of heads
 * @param {number} i Index
 * @returns {number}
 */
const drawingH3Offset = (n, i) => i - (n - 1) / 2;
/**
 * Print heads in the shelf at the front (evenly distributed); the slot of the active head stays empty while printing
 * @param {PrTray[]} trays
 * @param {number} tool active head
 * @param {boolean} active printing/paused?
 * @returns {string} SVG
 */
function drawingH3Shelf(trays, tool, active) {
  return trays.map((t, i) => {
    const x = 150 + drawingH3Offset(trays.length, i) * DRAWING_H3_TOOL_SPACING;
    if (i === tool && active) return `<rect x="${x - 6}" y="134" width="12" height="16" rx="2" fill="none" stroke="#4a5057" stroke-dasharray="2 2"/>`;
    return `<rect x="${x - 6}" y="134" width="12" height="16" rx="2" fill="#d5d9dd"/><rect x="${x - 2}" y="128" width="4" height="6" fill="${cssCol(
      t.color)}"/><rect x="${x - 2}" y="150" width="4" height="3" fill="#8b9096"/>`;
  }).join('');
}
/**
 * Tubes from the feed at the top to each print head
 * @param {PrTray[]} trays
 * @returns {string} SVG
 */
function drawingH3Tubes(trays) {
  return trays.map((t, i) => {
    const toolX = 150 + drawingH3Offset(trays.length, i) * DRAWING_H3_TOOL_SPACING;
    const inletX = 150 + drawingH3Offset(trays.length, i) * DRAWING_H3_TUBE_SPACING;
    return `<path d="M${toolX} 128 C ${toolX} 108, ${inletX} 104, ${inletX} 84" fill="none" stroke="${cssCol(t.color)}" stroke-opacity=".35" stroke-width="1.2"/>`;
  }).join('');
}

/**
 * H3C/P3C from the front: tool changer with head shelf and large AMS on top.
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG (viewBox 300×400)
 */
function printerTypeH3(o, m) {
  const n = m.tools || 9;
  const uid = n < 9 ? 'p3' : 'h3';
  const objHeight = 80, tipY = 166;
  const { shown } = drawingState(o);
  const active = o.printing || o.paused;
  const bedTop = drawingBedTop(o, shown, tipY, objHeight, 254);
  const base = bedTop + 5;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, 150, objHeight, 110);
  const trays = Array.from({ length: n }, (_, i) => (o.amsTrays && o.amsTrays[i]) || { color: DRAWING_H3_DEMO_COLORS[i] });
  const tool = Number.isInteger(o.tool) && o.tool < n ? o.tool : 0;
  const headTop = 160 - 36;
  // AMS 3H on top (own space, 110 high), below it the printer shifted down by 40
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 400" role="img" aria-label="${m.name} mit ${m.amsName || 'AMS 3H'} von vorn">${drawingDefs(uid)}
    ${drawingH3Ams(uid, m, [...trays, ...(o.amsTrays || []).slice(n)])}
    <g transform="translate(0 40)">
    <rect x="22" y="70" width="256" height="272" rx="8" fill="#c9cdd1"/>
    <rect x="22" y="70" width="256" height="272" rx="8" fill="none" stroke="#9aa1a8" stroke-width="1.5"/>
    ${drawingScreen(o, 36, 80, 62, 30)}
    <text x="264" y="98" text-anchor="end" class="h2-logo" data-css="fill:#3a3f45"><tspan font-size="12" font-weight="700">${m.name}</tspan></text>
    <rect x="36" y="118" width="228" height="214" rx="5" fill="url(#${uid}-ch)"/>
    <rect x="36" y="118" width="228" height="214" rx="5" fill="url(#${uid}-led)"/>
    ${o.heats ? gfxHeat(48, 304) : ''}
    ${drawingH3Tubes(trays)}
    <rect x="58" y="${(bedTop + 10).toFixed(1)}" width="184" height="5" rx="1.5" fill="#2f3439"/>
    ${drawingPlate(o, 150, bedTop, 172)}
    <rect x="141" y="${(bedTop + 15).toFixed(1)}" width="18" height="${Math.max(0, 332 - bedTop - 15).toFixed(1)}" fill="#24282c"/>
    ${obj}
    <rect x="58" y="${active ? 154 : 126}" width="184" height="4" rx="1.5" fill="#3a3f45"/>
    ${drawingH3Shelf(trays, tool, active)}
    <rect x="42" y="${headTop - 4}" width="216" height="6" rx="2" fill="#3a3f45"/>
    ${drawingHead(uid, o, 150, headTop, 26, drawingSweep(ow), { h: 36, r: 5, face: cssCol(trays[tool].color), strand: drawingStrand(o, shown, base - vis - headTop) })}
    <rect x="36" y="118" width="228" height="214" rx="5" fill="url(#${uid}-gl)" pointer-events="none"/>
    <rect x="36" y="118" width="228" height="214" rx="5" fill="none" stroke="#8d949b" stroke-width="2"/>
    <rect x="256" y="200" width="4" height="54" rx="2" fill="#6b7178"/>
    ${drawingFeet(34, 248, 342, 18)}
    </g>
  </svg>`;
}

/* ---------- Printers of other manufacturers: own, simplified designs (no manufacturer images, no logos) ---------- */
/**
 * Filament color of the (first) nozzle – for the spool on the printer
 * @param {PrKindState} o
 * @returns {string} CSS color
 */
const drawingFilCol = (o) => {
  const z = (o.nozzles || [])[0];
  const t = z && o.trayOf ? o.trayOf(z) : null;
  return (t && t.color) || o.objCol || '#9aa0a6';
};
/**
 * Spool from the front: ring in filament color, rotates while printing
 * @param {PrKindState} o
 * @param {number} cx
 * @param {number} cy
 * @param {number} r Radius
 * @returns {string} SVG
 */
function drawingSpool(o, cx, cy, r) {
  const col = drawingFilCol(o);
  const spin = o.printing ? `<animateTransform attributeName="transform" type="rotate" from="0 ${cx} ${cy}" to="360 ${cx} ${cy}" dur="10s" repeatCount="indefinite"/>` : '';
  return `<g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#2a2e33"/>
    <circle cx="${cx}" cy="${cy}" r="${r - 3}" fill="${col}"/>
    <circle cx="${cx}" cy="${cy}" r="${r - 3}" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="${(r * 0.35).toFixed(1)}" stroke-dasharray="1.2 2.2"/>
    <g>${spin}<circle cx="${cx}" cy="${cy}" r="${(r * 0.42).toFixed(1)}" fill="#1c1f23"/>
      ${[0, 120, 240].map((a) => `<rect x="${cx - 1.5}" y="${(cy - r * 0.42).toFixed(1)}" width="3" height="${(r * 0.3).toFixed(
        1)}" rx="1" fill="#3a3f45" transform="rotate(${a} ${cx} ${cy})"/>`).join('')}</g>
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.14).toFixed(1)}" fill="#0f1113"/></g>`;
}
/**
 * Filament tube/strand from the spool to the head.
 * y2 arrives as text (toFixed) and is converted to a number for the curve midpoint; bend = bulge at the start.
 * @param {PrKindState} o
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {string} y2Text y2 as text
 * @param {number} [bend=0]
 * @returns {string} SVG
 */
const drawingFeed = (o, x1, y1, x2, y2Text, bend = 0) => {
  const y2 = Number(y2Text);
  const midY = ((y1 + y2) / 2).toFixed(1), midYAbove = ((y1 + y2) / 2 - 20).toFixed(1);
  return `<path d="M${x1} ${y1} C ${x1 + bend} ${midY}, ${x2} ${midYAbove}, ${x2} ${y2}" fill="none" stroke="rgba(230,235,240,.35)" stroke-width="3"/>
  <path d="M${x1} ${y1} C ${x1 + bend} ${midY}, ${x2} ${midYAbove}, ${x2} ${y2}" fill="none" stroke="${drawingFilCol(o)}" stroke-width="1.2" opacity=".9"/>`;
};
/**
 * Bed moves back and forth while printing (bed slinger)
 * @param {PrKindState} o
 * @returns {string} SVG animation or empty
 */
const drawingBedMove = (o) => (o.printing ? '<animateTransform attributeName="transform" type="translate" values="0 0;0 3;0 0" dur="1.3s" repeatCount="indefinite"/>' : '');
/**
 * Plain model name without brand lettering (other manufacturers).
 * @param {number} x
 * @param {number} y
 * @param {string} name
 * @param {string} [anchor='end'] text-anchor
 * @returns {string} SVG
 */
const drawingName = (x, y, name, anchor = 'end') => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="h2-logo"><tspan font-size="12" font-weight="700">${esc(
  name)}</tspan></text>`;

/**
 * Prusa MK style bed slinger: frame plate, colored printed parts, spool on top, display with rotary knob
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function printerTypeMk(o, m) {
  const uid = `mk${m.id}`, acc = m.accent || '#e8692a';
  const { shown } = drawingState(o);
  const objHeight = 100, bedY = 268, base = bedY + 5, cx = 150;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, cx, objHeight, 120);
  const headH = 40, tip = shown > 0 ? base - vis - 3 : 150, beamY = tip - headH - 2;
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="${esc(m.name)} von vorn">${drawingDefs(uid)}
    ${drawingSpool(o, 150, 30, 22)}
    <rect x="96" y="44" width="108" height="6" rx="2" fill="#2b2f34"/>
    <path d="M40 54 h220 v226 h-220z M58 72 v190 h184 v-190z" fill="#24272b" fill-rule="evenodd"/>
    <path d="M40 54 h220 v226 h-220z M58 72 v190 h184 v-190z" fill="none" stroke="#33383e" stroke-width="1"/>
    <rect x="58" y="72" width="16" height="18" rx="2" fill="${acc}"/><rect x="226" y="72" width="16" height="18" rx="2" fill="${acc}"/>
    <line x1="68" y1="90" x2="68" y2="262" stroke="#8b9096" stroke-width="2.5"/><line x1="232" y1="90" x2="232" y2="262" stroke="#8b9096" stroke-width="2.5"/>
    <rect x="64" y="${(beamY + 4).toFixed(1)}" width="172" height="4" rx="2" fill="#9aa0a6"/><rect x="64" y="${(beamY + 13).toFixed(
      1)}" width="172" height="4" rx="2" fill="#9aa0a6"/>
    <rect x="56" y="${beamY.toFixed(1)}" width="22" height="22" rx="3" fill="${acc}"/><rect x="222" y="${beamY.toFixed(1)}" width="22" height="22" rx="3" fill="${acc}"/>
    <rect x="30" y="278" width="240" height="42" rx="6" fill="#1f2226"/>
    <g>${drawingBedMove(o)}
      <rect x="${cx - 84}" y="${bedY + 10}" width="168" height="5" rx="1.5" fill="#2f3439"/>
      ${drawingPlate(o, cx, bedY, 176)}
      ${obj}
    </g>
    ${drawingHead(uid, o, cx, beamY, 32, drawingSweep(ow, 6), { h: headH, r: 4, face: acc, strand: drawingStrand(o, shown, tip - beamY - 40) })}
    ${drawingFeed(o, 150, 52, cx, beamY.toFixed(1), 30)}
    <rect x="38" y="284" width="88" height="30" rx="4" fill="${acc}"/>
    ${drawingScreen(o, 44, 288, 56, 22)}<circle cx="112" cy="299" r="7" fill="#15181b"/><circle cx="112" cy="299" r="3" fill="#2f3439"/>
    ${drawingName(258, 304, m.label || m.name)}
    ${drawingFeet(40, 244, 320)}
  </svg>`;
}

/**
 * Prusa MINI-like: one column on the left, boom, spool to the right of it, display at the front
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function printerTypePrMini(o, m) {
  const uid = `pm${m.id}`, acc = m.accent || '#e8692a';
  const { shown } = drawingState(o);
  const objHeight = 92, bedY = 268, base = bedY + 5, cx = 150;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, cx, objHeight, 96);
  const headH = 38, tip = shown > 0 ? base - vis - 3 : 150, beamY = tip - headH - 2;
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="${esc(m.name)} von vorn">${drawingDefs(uid)}
    <rect x="236" y="96" width="6" height="182" rx="2" fill="#2b2f34"/>${drawingSpool(o, 239, 96, 24)}
    <rect x="46" y="40" width="24" height="240" rx="4" fill="#24272b"/><rect x="50" y="40" width="4" height="240" fill="#33383e"/>
    <rect x="46" y="36" width="24" height="16" rx="3" fill="${acc}"/>
    <rect x="66" y="${(beamY + 5).toFixed(1)}" width="${cx + 60 - 66}" height="10" rx="3" fill="#3a3f45"/>
    <rect x="42" y="${beamY.toFixed(1)}" width="32" height="22" rx="3" fill="${acc}"/>
    <rect x="40" y="278" width="190" height="42" rx="6" fill="#1f2226"/>
    <g>${drawingBedMove(o)}
      <rect x="${cx - 66}" y="${bedY + 10}" width="132" height="5" rx="1.5" fill="#2f3439"/>
      ${drawingPlate(o, cx, bedY, 140)}
      ${obj}
    </g>
    ${drawingHead(uid, o, cx, beamY, 28, drawingSweep(ow, 6), { h: headH, r: 4, face: acc, strand: drawingStrand(o, shown, tip - beamY - 38) })}
    ${drawingFeed(o, 222, 100, cx, beamY.toFixed(1), -40)}
    <rect x="48" y="284" width="80" height="30" rx="4" fill="${acc}"/>
    ${drawingScreen(o, 54, 288, 50, 22)}<circle cx="116" cy="299" r="6.5" fill="#15181b"/>
    ${drawingName(222, 304, m.label || m.name)}
    ${drawingFeet(50, 206, 320)}
  </svg>`;
}

/**
 * large open CoreXY with tool rack on top (like the XL): bed moves down, parked heads in a row
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function printerTypeXl(o, m) {
  const uid = `xl${m.id}`, acc = m.accent || '#e8692a';
  const { shown } = drawingState(o);
  const objHeight = 92, tipY = 136;
  const bedTop = drawingBedTop(o, shown, tipY, objHeight, 230);
  const base = bedTop + 5;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, 150, objHeight, 130);
  const tools = m.tools || 5;
  // parked tools on top; the first one currently sits in the head holder
  const dock = Array.from({ length: tools }, (_, i) => {
    const x = 62 + i * (176 / (tools - 1 || 1));
    return i === 0 ? '' : `<rect x="${x - 9}" y="62" width="18" height="22" rx="3" fill="url(#${uid}-head)"/><rect x="${x - 2}" y="84" width="4" height="5" fill="#8b9096"/>`;
  }).join('');
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="${esc(m.name)} von vorn">${drawingDefs(uid)}
    <rect x="44" y="40" width="212" height="250" fill="rgba(120,130,140,.06)"/>
    <rect x="24" y="24" width="18" height="306" rx="3" fill="#24272b"/><rect x="258" y="24" width="18" height="306" rx="3" fill="#24272b"/>
    <rect x="24" y="24" width="252" height="16" rx="3" fill="#24272b"/>
    <rect x="24" y="24" width="22" height="22" rx="3" fill="${acc}"/><rect x="254" y="24" width="22" height="22" rx="3" fill="${acc}"/>
    <rect x="44" y="52" width="212" height="6" rx="2" fill="#3a3f45"/>
    ${dock}
    <g>
      <rect x="60" y="${(bedTop + 10).toFixed(1)}" width="180" height="5" rx="1.5" fill="#2f3439"/>
      ${drawingPlate(o, 150, bedTop, 190)}
      <rect x="70" y="${(bedTop + 15).toFixed(1)}" width="8" height="${Math.max(0, 290 - bedTop - 15).toFixed(1)}" fill="#2a2e33"/><rect x="222" y="${(bedTop + 15).toFixed(
        1)}" width="8" height="${Math.max(0, 290 - bedTop - 15).toFixed(1)}" fill="#2a2e33"/>
    </g>
    ${obj}
    <rect x="44" y="96" width="212" height="6" rx="2" fill="#3a3f45"/>
    ${drawingHead(uid, o, 150, 92, 30, drawingSweep(ow), { h: tipY - 103, face: acc, strand: drawingStrand(o, shown, base - vis - 92) })}
    <rect x="24" y="290" width="252" height="40" rx="5" fill="#1f2226"/>
    <rect x="36" y="296" width="80" height="28" rx="4" fill="${acc}"/>${drawingScreen(o, 42, 299, 52, 22)}<circle cx="104" cy="310" r="6.5" fill="#15181b"/>
    ${drawingName(262, 316, m.label || m.name)}
  </svg>`;
}

/**
 * Voron-like: aluminum extrusion frame with colored corner parts, panels, bed fixed at the bottom, gantry moves with the height
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function printerTypeVoron(o, m) {
  const uid = `vo${m.id}`, acc = m.trim || '#c0392b';
  const { shown } = drawingState(o);
  const objHeight = 96, bedY = 236, base = bedY + 5;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, 150, objHeight, 120);
  const headH = 34, tip = shown > 0 ? base - vis - 3 : 150, beamY = tip - headH - 2;
  const corner = (x, y) => `<rect x="${x}" y="${y}" width="20" height="20" rx="3" fill="${acc}"/>`;
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="${esc(m.name)} von vorn">${drawingDefs(uid)}
    <rect x="34" y="34" width="232" height="240" fill="url(#${uid}-ch)"/>
    <rect x="34" y="34" width="232" height="240" fill="url(#${uid}-led)"/>
    <g>
      <rect x="60" y="${bedY + 10}" width="180" height="6" rx="1.5" fill="#2f3439"/>
      ${drawingPlate(o, 150, bedY, 176)}
      <rect x="70" y="${bedY + 16}" width="160" height="18" rx="2" fill="#24282c"/>
    </g>
    ${obj}
    <rect x="46" y="${(beamY + 4).toFixed(1)}" width="208" height="9" rx="2" fill="#2b2f34"/>
    ${corner(40, beamY - 2)}${corner(240, beamY - 2)}
    ${drawingHead(uid, o, 150, beamY, 30, drawingSweep(ow, 6), { h: headH, r: 5, face: acc, strand: drawingStrand(o, shown, tip - beamY - 34) })}
    <rect x="34" y="34" width="232" height="240" fill="url(#${uid}-gl)" pointer-events="none"/>
    <path d="M24 24 h252 v260 h-252z M38 38 v232 h224 v-232z" fill="#1a1c1f" fill-rule="evenodd"/>
    <line x1="31" y1="30" x2="31" y2="280" stroke="#2c3035" stroke-width="1.2"/><line x1="269" y1="30" x2="269" y2="280" stroke="#2c3035" stroke-width="1.2"/>
    ${corner(22, 22)}${corner(258, 22)}${corner(22, 266)}${corner(258, 266)}
    <rect x="148" y="40" width="4" height="10" rx="1" fill="#3a3f45"/>
    <path d="M30 286 h240 l-8 40 h-224z" fill="#1f2226"/>
    <path d="M30 286 h28 l-6 40 h-14z M270 286 h-28 l6 40 h14z" fill="${acc}"/>
    ${drawingScreen(o, 120, 294, 60, 24)}
    ${drawingName(234, 312, m.label || m.name)}
  </svg>`;
}

/**
 * Ender-like bed slinger: two profile columns, crossbeam, spool on top, Bowden extruder on the left, display on the right
 * @param {PrKindState} o
 * @param {PrModel} m
 * @returns {string} SVG
 */
function printerTypeEnder(o, m) {
  const uid = `en${m.id}`, acc = m.accent || '#3a3f45';
  const { shown } = drawingState(o);
  const objHeight = 100, bedY = 262, base = bedY + 5, cx = 142;
  const { svg: obj, ow, vis } = gfxPrintObj(uid, o, base, cx, objHeight, 116);
  const headH = 36, tip = shown > 0 ? base - vis - 3 : 150, beamY = tip - headH - 2;
  /** Aluminum profile (frame part) as SVG. */
  const prof = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="#25282c"/><line x1="${x + w / 2}" y1="${y + 3}" x2="${x + w / 2}" y2="${y +
    h - 3}" stroke="#121417" stroke-width="2"/>`;
  return `<svg class="pr-svg h2-svg" viewBox="0 0 300 360" role="img" aria-label="${esc(m.name)} von vorn">${drawingDefs(uid)}
    ${drawingSpool(o, cx, 34, 22)}
    <rect x="${cx - 4}" y="44" width="8" height="16" fill="#2b2f34"/>
    ${prof(44, 56, 16, 214)}${prof(224, 56, 16, 214)}${prof(44, 52, 196, 14)}
    <rect x="22" y="110" width="22" height="24" rx="3" fill="#2b2f34"/><circle cx="33" cy="122" r="5" fill="${acc}"/>
    <rect x="52" y="${(beamY + 4).toFixed(1)}" width="180" height="11" rx="2" fill="#2b2f34"/>
    <rect x="40" y="${beamY.toFixed(1)}" width="24" height="20" rx="3" fill="#1d2024"/><rect x="220" y="${beamY.toFixed(1)}" width="24" height="20" rx="3" fill="#1d2024"/>
    <rect x="34" y="270" width="216" height="40" rx="4" fill="#1d2024"/>
    <g>${drawingBedMove(o)}
      <rect x="${cx - 82}" y="${bedY + 10}" width="164" height="5" rx="1.5" fill="#2f3439"/>
      ${drawingPlate(o, cx, bedY, 172)}
      ${obj}
    </g>
    ${drawingHead(uid, o, cx, beamY, 30, drawingSweep(ow, 6), { h: headH, r: 3, face: acc, strand: drawingStrand(o, shown, tip - beamY - 36) })}
    ${drawingFeed(o, 33, 110, cx, beamY.toFixed(1), -20)}
    <rect x="252" y="266" width="38" height="46" rx="4" fill="#1d2024"/>${drawingScreen(o, 256, 272, 30, 22)}<circle cx="271" cy="303" r="5" fill="#0f1113"/>
    ${drawingName(240, 302, m.label || m.name)}
    ${drawingFeet(44, 224, 310)}
  </svg>`;
}

// Selection by model (o.model = ID, e.g. 'X1C'); the default is the H2C
// Drawing per build type (DRAWING_MODELS[].kind); everything else (kind 'h2') is drawn by printerTypeH2 from gfx.js
const DRAWING_TYPE_BY_KIND = {
  mk: printerTypeMk, prmini: printerTypePrMini, xl: printerTypeXl, voron: printerTypeVoron, ender: printerTypeEnder,
  h3: printerTypeH3, box: printerTypeBox, cfs: drawingTypeCfs, pro2: drawingTypePro2, open: printerTypeOpen, slinger: printerTypeSlinger, mini: printerTypeSlinger,
};
/**
 * Drawing of the printer matching the build type of its model (o.model = ID, default H2C).
 * @param {PrKindState} o
 * @returns {string} SVG
 */
function printerType(o) {
  const m = drawingModel(o.model);
  const withLabel = { ...o, model: m.label || m.id, heats: !!(m.hot && (o.chamberTgt ?? 0) > 0) };
  const drawKind = DRAWING_TYPE_BY_KIND[m.kind];
  return drawKind ? drawKind(withLabel, m) : printerTypeH2(withLabel);
}
