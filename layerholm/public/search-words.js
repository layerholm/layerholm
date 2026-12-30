'use strict';
/* Layerholm – the words people type when they look for something, and the matching both searches share (settings search and the list of
   functions; the help search uses the normalized text too). The words belong to a feature key; a key without words is found by its title.
   Provides: SEARCH_WORDS, searchNorm, searchHaystack, searchMatches.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: search – global names of this file start with search… or SEARCH_… (tools/global-names.mjs checks this)

/** Words users type, per feature key (additional to title and description). */
const SEARCH_WORDS = {
  // names these pages had before (a page without a switch is listed by its address)
  inflow: 'zulauf im zulauf',
  goods_receipt: 'wareneingang eingang buchen',
  unpack_scan: 'zulauf karton',
  shipments: 'zulauf sendungsverfolgung',
  overview: 'auf einen blick startuebersicht',
  evaluation: 'uebersicht auswertung',
  costs: 'kosten ausgaben',
  calculator: 'kostenrechner preis ausrechnen schnell rechnen',
  quotation: 'kalkulation angebot preis ausrechnen für ein projekt',
  migration_helper: 'umsteigen umzug',
  guest_gateway: 'gast-pforte gäste-pforte',
  power_button: 'strom ausschalten einschalten steckdose vom handy drucker aus und an',
  emergency_stop: 'notfallknopf notaus not-aus alle drucker aus',
  power_meter: 'steckdose steckdosen verbrauch strom shelly tasmota',
  update_check: 'update updates neue version aktualisieren',
  self_update: 'update updates installieren neue version aktualisieren',
  ams_overview: 'rollen spulen unter dem drucker ams fächer kleine übersicht',
  report_issue: 'problem melden fehler bug wunsch',
  hotends: 'düse düsen duese nozzle hotends hotend',
  hotend_detect: 'düse düsen nozzle',
  guests: 'gast-pforte gäste-pforte gast-zugang freunde familie einladen link teilen',
  purchase: 'nachbestellen bestellen einkaufsliste',
  product_stock: 'lagerdruck vorrat vorproduktion markt shop lagerbestand verkaufen',
};

/** Lowercase without accents and with the sharp s folded to ss, so umlaut words match their plain spelling. @param {unknown} s @returns {string} */
const searchNorm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');

/** Words the app said before, by the word it says now: a search for the old one still finds the text. @type {[string, string][]} */
const SEARCH_RENAMED = [
  ['Gast-Zugang', 'Pforte'], ['Anteil Druckerpreis', 'Abschreibung'], ['Anteil am Druckerpreis', 'Abschreibung'], ['Anteil Druckerpreis', 'Anteil am Druckerpreis'],
  ['Weggegeben', 'Abgegeben'], ['Projekt', 'Aufträge'], ['GitHub', 'Issue'],
  ['Schnell rechnen', 'Kostenrechner'],
];

/** Normalized text plus its hyphen words written together ("Notfall-Knopf" also as "notfallknopf"). @param {unknown} text @returns {string} */
function searchHaystack(text) {
  const now = searchNorm(text);
  const plain = [now, ...SEARCH_RENAMED.filter(([word]) => now.includes(searchNorm(word))).map(([, old]) => searchNorm(old))].join(' ');
  return `${plain} ${(plain.match(/[a-z0-9]+(?:-[a-z0-9]+)+/g) || []).map((w) => w.replace(/-/g, '')).join(' ')}`;
}

/** Does the text hold every word of the search? @param {unknown} text @param {string} query @returns {boolean} */
function searchMatches(text, query) {
  const hay = searchHaystack(text);
  return searchNorm(query).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
