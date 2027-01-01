'use strict';
/* Layerholm – own line icons for menus, headings, tiles and buttons. Drawn on a 24 grid like the bottom bar:
   one stroke width, round ends, colour of the text (style.css .line-ic). The areas of the bottom bar keep their drawing in tabbar.js.
   Provides: iconHtml, ICON_PATHS.
   Depends on: tabbar.js (TOOLBAR_CHOICE, only at runtime). */
// Prefix: icon – global names in this file are called icon… or ICON_… (tools/global-names.mjs checks this)

/** Name → content of the svg. A name not listed here is looked up in the bottom bar. @type {Record<string, string>} */
const ICON_PATHS = {
  gear: '<path d="M10.3 3h3.4l.5 2.6 1.6.9 2.5-.9 1.7 3-2 1.7v1.8l2 1.7-1.7 3-2.5-.9-1.6.9-.5 2.6h-3.4l-.5-2.6-1.6-.9-2.5.9-1.7-3 2-1.7v-1.8l-2-1.7 1.7-3 2.5.9 1.6-.9z"/>'
    + '<circle cx="12" cy="12" r="2.8"/>',
  status: '<path d="M2.5 12H7l2.5-6.5 4.5 13 2.5-6.5h5"/>',
  bug: '<path d="M8 10a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0zM12 10v9M9.5 6.5 8 4.5M14.5 6.5 16 4.5M8 10.5 4.5 8.5M16 10.5l3.5-2M8 13.5H4M16 13.5h4M8.3 16.5 5 19M15.7 16.5 19 19"/>',
  glance: '<rect x="3.5" y="3.5" width="7" height="9" rx="1"/><rect x="13.5" y="3.5" width="7" height="5" rx="1"/><rect x="3.5" y="15.5" width="7" height="5" rx="1"/>'
    + '<rect x="13.5" y="11.5" width="7" height="9" rx="1"/>',
  waiting: '<path d="M6.5 3h11M6.5 21h11M8 3v3.5l4 5.5 4-5.5V3M8 21v-3.5l4-5.5 4 5.5V21"/>',
  guests: '<path d="M6 21V4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21M3.5 21h17"/><path d="M14.5 12v.1"/>',
  repairs: '<path d="m9 7.5 4.5-4.5L21 10.5 16.5 15zM11.3 11.3 3.8 18.8a1.5 1.5 0 0 0 2.1 2.1l7.5-7.5"/>',
  labels: '<path d="M3.5 12V4.5a1 1 0 0 1 1-1H12l8.5 8.5-8.5 8.5z"/><circle cx="8" cy="8" r="1.4"/>',
  toolbox: '<path d="M3.5 9h17v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1zM8.5 9V5.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1V9M3.5 13.5h17M9 12v3M15 12v3"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8.5 11.5h.1M12 11.5h.1M15.5 11.5h.1M8.5 14.7h.1M12 14.7h.1M15.5 14.7h.1M8.5 17.8h.1'
    + 'M12 17.8h.1M15.5 17.8h.1"/>',
  dunnings: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM12 7v6M12 16.2v.1"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0M15.5 5a3.2 3.2 0 0 1 0 6.2M17 14.3a6 6 0 0 1 4 5.7"/>',
  contribution: '<circle cx="14.5" cy="7" r="4"/><path d="M3 14h3.5l3.5 1.5h3a1.5 1.5 0 0 1 0 3H9.5M13 18.500l5.5-2.500a1.5 1.5 0 0 1 1.5 2.500l-6.5 3.5-7-2H3"/>',
  wall: '<rect x="3" y="4.5" width="18" height="12.5" rx="1.5"/><path d="M8 21h8M12 17v4"/>',
  companion: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14 4.5v15M16.5 8.5H18M16.5 12H18"/>',
  switchover: '<path d="M12 3v11.5M7.5 10l4.5 4.5 4.5-4.5M4 15.5V19a1.5 1.5 0 0 0 1.5 1.500h13A1.5 1.5 0 0 0 20 19v-3.5"/>',
  pdfs: '<path d="M12 6.5C10 4.8 7 4.5 3.5 5v13.500c3.5-.5 6.5-.2 8.5 1.5 2-1.7 5-2 8.5-1.500V5C17 4.5 14 4.8 12 6.500zM12 6.500V20"/>',
  guide: '<path d="M6 18.5V5a1.5 1.5 0 0 1 1.5-1.500H18v17H8a2 2 0 0 1-2-2 2 2 0 0 1 2-2h10M10 3.5V11l2-1.6 2 1.6V3.5"/>',
  scaling: '<rect x="3.5" y="11.5" width="9" height="9" rx="1"/><path d="m13 11 7-7M14.5 4H20v5.5"/>',
  balance: '<path d="M12 4v16M7.5 20h9M5 6.500h14M5 6.5 2.5 13h5zM19 6.5 16.5 13h5zM2.5 13a2.5 2.5 0 0 0 5 0M16.5 13a2.5 2.5 0 0 0 5 0"/>',
  trash: '<path d="M4 6.500h16M9.5 6V4h5v2M6 6.500l1 13A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.500l1-13M10 10.500v6M14 10.500v6"/>',
  'goods-receipt': '<path d="M3 12.500h5l1.5 2.500h5l1.5-2.500h5V20H3zM12 3v7.500M8.5 7.5 12 11l3.5-3.5"/>',
  mail: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6.500L20.5 7"/>',
  truck: '<path d="M2.5 6h11v11.500M2.5 6v11.500h2M13.5 10h4l3.5 3.500v4h-2M8.5 17.500h7"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17" cy="17.5" r="2"/>',
  nfc: '<path d="M6 8.500a5 5 0 0 1 0 7M9.5 6a9 9 0 0 1 0 12M13 3.500a13 13 0 0 1 0 17"/><circle cx="3.5" cy="12" r="1"/>',
  nozzle: '<path d="M8 3h8v5H8zM6.5 8h11L16 12.500H8zM8.5 12.500l2.5 4h2l2.5-4M12 19v2"/>',
  plate: '<path d="m12 5.5 9.5 5-9.5 5-9.5-5zM2.5 10.500V14l9.5 5 9.5-5v-3.5"/>',
  // an empty spool seen from the front: the flange with its hub and three holes, nothing wound on it
  'empty-spool': '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.200"/><path d="M12 6.400h.01M16.850 14.800h.01M7.150 14.800h.01" stroke-width="3.400"/>',
  drawers: '<rect x="4" y="3.5" width="16" height="17" rx="1.5"/><path d="M4 9.200h16M4 14.800h16M10 6.400h4M10 12h4M10 17.600h4"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12v.1"/>',
  drop: '<path d="M12 3.500c3.5 4.2 6 7.4 6 10.800a6 6 0 0 1-12 0c0-3.4 2.5-6.6 6-10.800z"/>',
  reuse: '<path d="M5 10a7.2 7.2 0 0 1 12.8-3M18.5 3v4.500H14M19 14a7.2 7.2 0 0 1-12.8 3M5.5 21v-4.500H10"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  'color-search': '<circle cx="10.5" cy="10.5" r="6.5"/><circle cx="10.5" cy="10.5" r="2.5"/><path d="m15.5 15.5 5 5"/>',
  compare: '<path d="M4 8h14M14.5 4.5 18 8l-3.5 3.500M20 16H6M9.5 12.5 6 16l3.5 3.5"/>',
  broom: '<path d="M20.5 3.5 12 12M8.5 9.500l6 6-3.5 5.500c-3.5-.5-6.5-2.8-8-6.500zM6.5 16.5 9 15"/>',
  trend: '<path d="M4 4v16h16M7 15l4-4 3 2.5 5-6M15.5 7.500H19V11"/>',
  lend: '<circle cx="8" cy="12" r="5.5"/><circle cx="8" cy="12" r="1.5"/><path d="M15.5 12H22M19 9l3 3-3 3"/>',
  sliders: '<path d="M4 6.500h8M17 6.500h3M4 12h3M12 12h8M4 17.500h9M18 17.500h2"/><circle cx="14.5" cy="6.5" r="2"/><circle cx="9.5" cy="12" r="2"/>'
    + '<circle cx="15.5" cy="17.5" r="2"/>',
  queue: '<path d="M10 6h10M10 12h10M10 18h10M4 4.5 5.5 4v4.500M4 14.500c0-1.8 2.6-1.8 2.6 0L4 18h2.8"/>',
  offer: '<path d="M6 3h8.500L19 7.500V21H6zM14 3v5h5M15 12.200a3.2 3.2 0 1 0 0 4.800M8.5 13.800h4M8.5 15.600h4"/>',
  trophy: '<path d="M8 3.500h8V9a4 4 0 0 1-8 0zM8 5.500H4.500c0 3 1.5 4.5 4 4.500M16 5.500h3.500c0 3-1.5 4.5-4 4.500M12 13v4M8.5 20.500h7l-1-3.500h-5z"/>',
  month: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M7.5 13.500h.1M12 13.500h.1M16.5 13.500h.1M7.5 16.700h.1M12 16.700h.1"/>',
  medal: '<path d="m8 3 3 6.500M16 3l-3 6.500M8 3h8"/><circle cx="12" cy="15" r="5.5"/><path d="m10 15 1.5 1.500L14.5 13.5"/>',
  pie: '<path d="M10.5 4.500a8 8 0 1 0 9 9h-9zM14 3v7h7a7 7 0 0 0-7-7z"/>',
  bolt: '<path d="M13.5 2.5 5 13.500h6l-1 8 8.5-11h-6z"/>',
  logout: '<path d="M14 4h4.500A1.5 1.5 0 0 1 20 5.500v13a1.5 1.5 0 0 1-1.5 1.500H14M8 8l-4 4 4 4M4 12h11"/>',
  go: '<path d="M4.5 12h14M13 6.500l5.5 5.5-5.5 5.5"/>',
  switch: '<rect x="2.5" y="7" width="19" height="10" rx="5"/><circle cx="16.5" cy="12" r="2.5"/>',
  alert: '<path d="M12 4 2.8 20h18.4zM12 10v4.5M12 17.3v.1"/>',
  airtight: '<path d="M6 8h12l-1 12H7zM5 8V5h14v3M9.5 13.5h5"/>',
  back: '<path d="M19.5 12h-14M11 6.5 5.5 12l5.5 5.5"/>',
  bell: '<path d="M6 17v-6a6 6 0 0 1 12 0v6M4 17h16M10 20.500h4"/>',
  bulb: '<path d="M9 17c0-2-3-3.5-3-7.500a6 6 0 0 1 12 0c0 4-3 5.5-3 7.500zM9.500 20.500h5"/>',
  camera: '<path d="M4 8h3.500l2-3h5l2 3H20v11.500H4z"/><circle cx="12" cy="13.500" r="3.500"/>',
  chat: '<path d="M4 4.500h16v11.500h-9L6 20v-4H4zM8 8.500h8M8 12h5"/>',
  checkbox: '<rect x="4" y="4" width="16" height="16" rx="2.500"/><path d="m8 12.500 2.800 2.800L16 9"/>',
  clip: '<path d="m20 11.500-8 8a5 5 0 0 1-7-7l8.500-8.500a3.3 3.3 0 0 1 4.700 4.700l-8.500 8.500a1.7 1.7 0 0 1-2.400-2.400l7.700-7.700"/>',
  clipboard: '<path d="M9 4.500H6V21h12V4.500h-3M9 3h6v3.500H9zM9 11.500h6M9 15.500h6"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>',
  compass: '<circle cx="12" cy="12" r="8.500"/><path d="m15.500 8.500-2 5-5 2 2-5z"/>',
  copy: '<rect x="8.500" y="8.500" width="12" height="12" rx="2"/><path d="M15.500 8.500v-4a1 1 0 0 0-1-1h-10a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h4"/>',
  disk: '<path d="M4 4h13l3 3v13H4zM8 4v5h7V4M7.500 20v-6h9v6"/>',
  download: '<path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M4.500 20h15"/>',
  eject: '<path d="m12 5 7 9H5zM5 18.500h14"/>',
  file: '<path d="M6 3h8.500L19 7.500V21H6zM14 3v5h5M9 12.500h7M9 16.500h7"/>',
  'file-off': '<path d="M6 3h8.500L19 7.500V21H6zM14 3v5h5M3.500 3.500l17 17"/>',
  film: '<rect x="3.500" y="4" width="17" height="16" rx="1.500"/><path d="M7.500 4v16M16.500 4v16M3.500 9h4M3.500 15h4M16.500 9h4M16.500 15h4M7.500 12h9"/>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2.500 1.500-4 2.500-5 .5 1.500 1 2 2 2.500C10 8.500 11 5 12 3z"/>',
  flask: '<path d="M9 3h6M10 3v6.500L4.500 19a1.3 1.3 0 0 0 1.100 2h12.800a1.3 1.3 0 0 0 1.100-2L14 9.500V3M7.500 15h9"/>',
  globe: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c-5 5-5 12 0 17 5-5 5-12 0-17z"/>',
  home: '<path d="m3.500 11 8.500-7.500 8.500 7.500M6 9.500V20h12V9.500M10 20v-5.500h4V20"/>',
  image: '<rect x="3.500" y="4.500" width="17" height="15" rx="2"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="m4 17.500 5-4.500 3.500 3 3-2.500 5 4.500"/>',
  key: '<circle cx="7.500" cy="12" r="4"/><path d="M11.500 12H21v3.500M17.500 12v3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>',
  layers: '<path d="M12 3.500 21 8l-9 4.500L3 8zM3 12.500 12 17l9-4.500M3 16.500 12 21l9-4.500"/>',
  lock: '<rect x="5" y="10.500" width="14" height="10" rx="1.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
  moon: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>',
  next: '<path d="m5 5.500 9 6.500-9 6.500zM18.500 5.500v13"/>',
  pause: '<path d="M8.500 5v14M15.500 5v14"/>',
  pencil: '<path d="M4 20h4L19.500 8.500l-4-4L4 16zM13.500 6.500l4 4"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10.500 17.800h3"/>',
  pin: '<path d="M12 21c-4-4.500-6.500-7.800-6.500-11.500a6.500 6.500 0 0 1 13 0C18.500 13.200 16 16.500 12 21z"/><circle cx="12" cy="9.500" r="2.300"/>',
  play: '<path d="m7.500 5 11 7-11 7z"/>',
  plug: '<path d="M9 3v5M15 3v5M6.500 8h11v3a5.500 5.500 0 0 1-11 0zM12 16.500V21"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  products: '<path d="M4 13h7v7H4zM13 13h7v7h-7zM8.500 4h7v7h-7z"/>',
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM19.500 14h.5M17.500 17.500H20V20h-2.500zM14 20h.5"/>',
  radar: '<path d="M12 12v.1M8.500 15.500a5 5 0 0 1 0-7M15.500 8.500a5 5 0 0 1 0 7M5.500 18.500a9 9 0 0 1 0-13M18.500 5.500a9 9 0 0 1 0 13"/>',
  robot: '<rect x="4.500" y="8" width="15" height="12" rx="2"/><path d="M12 8V4.500M12 4v.1M9 13v.1M15 13v.1M9 16.500h6M2.500 12.500v3M21.500 12.500v3"/>',
  scissors: '<circle cx="6" cy="7" r="2.500"/><circle cx="6" cy="17" r="2.500"/><path d="M8 8.500 20 17M8 15.500 20 7"/>',
  sparkle: '<path d="M11 3.500 13 9l5.500 2-5.500 2-2 5.500L9 13l-5.500-2L9 9zM18.500 15.500v5M16 18h5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.500"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300 7 7M17 17l1.700 1.700M18.700 5.300 17 7M7 17l-1.700 1.700"/>',
  thermo: '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8"/>',
  unlock: '<rect x="5" y="10.500" width="14" height="10" rx="1.500"/><path d="M8 10.500V7a4 4 0 0 1 7.800-1.300"/>',
  upload: '<path d="M12 15.500V4M7.500 8.500 12 4l4.500 4.500M4.500 20h15"/>',
};

/**
 * One icon as svg. A name without a drawing (a sign from elsewhere) is shown as it is.
 * @param {string} name key of ICON_PATHS or of an area of the bottom bar
 * @returns {string} HTML
 */
function iconHtml(name) {
  const paths = ICON_PATHS[name] || TOOLBAR_CHOICE.find(([key]) => key === name)?.[2];
  return paths ? `<svg class="line-ic" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>` : name;
}
