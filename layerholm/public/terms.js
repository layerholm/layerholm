'use strict';
/* Layerholm – terms that read the same everywhere: name of the multicolor unit per device (AMS, CFS, neutral) and the one
   hint that it was not tested on a real device. Same values as lib/core/terms.js (tests/unit/terms.test.mjs compares both). */
// Prefix: terms – global names in this file are called terms… or TERMS_… (checked by tools/global-names.mjs)

/** Neutral name where no device is fixed (settings, help, overviews). */
const TERMS_NEUTRAL = 'Mehrfarb-Einheit';
/** The one hint for everything that did not run on a real device. */
const TERMS_UNCHECKED = 'Nicht an echtem Gerät geprüft.';
// The hint with its subject, and the billing beta note (same values as lib/core/terms.js)
const TERMS_UNCHECKED_OUTLETS = `Tasmota, FRITZ!DECT und Home Assistant als Steckdose: ${TERMS_UNCHECKED}`;
const TERMS_UNCHECKED_IDLE_OFF = `Automatisches Ausschalten nach Leerlauf: ${TERMS_UNCHECKED}`;
const TERMS_UNCHECKED_SCALE_CHIP = `Wiegen mit Chip ab Firmware 2.8: ${TERMS_UNCHECKED}`;
const TERMS_UNCHECKED_BLUETOOTH_SCANNER = `Bluetooth-Scanner: ${TERMS_UNCHECKED}`;
const TERMS_UNCHECKED_OWN_DRYER = `Eigene Filamenttrockner an einer Steckdose: ${TERMS_UNCHECKED}`;
const TERMS_UNCHECKED_EMERGENCY = `Notfall-Knopf „Alle Drucker aus“: ${TERMS_UNCHECKED}`;
const TERMS_UNCHECKED_POWER_BUTTON = `Am echten Gerät lief bisher nur das Ausschalten eines Bambu Lab H2C. ` +
  `Einschalten über den Knopf und andere Drucker: ${TERMS_UNCHECKED}`;
const TERMS_BILLING_BETA = 'Beta: Rechnungen, Angebote und Mahnungen liefen bisher nur in automatischen Tests. Prüfe deine Belege, im Zweifel mit dem Steuerberater.';
// Tested on real hardware: printers by model ID, units by type, outlets by kind; everything else is untested
const TERMS_CHECKED_PRINTER = ['H2C'];
const TERMS_CHECKED_UNITS = ['AMS HT', 'AMS 2 Pro'];
const TERMS_CHECKED_OUTLETS = ['shelly'];

/**
 * Is a unit of this type matched in order with the four-slot units the printer reports? Same rule as lib/core/terms.js.
 * @param {string|null|undefined} type type of the unit
 * @returns {boolean}
 */
function termsStandardUnit(type) { return /^(AMS|CFS|MMU|Toolchanger)\b/i.test(String(type || '')) && !/HT|3H|3P/i.test(String(type || '')); }
/** The large AMS on top of a printer: which one fits which model (same values as lib/core/terms.js). */
const TERMS_LARGE_UNITS = { H3C: { type: 'AMS 3H', slots: 9 }, P3C: { type: 'AMS 3P', slots: 7 } };
/**
 * The large AMS of a model: null = the model carries none, undefined = unknown or no model. Same rule as lib/core/terms.js.
 * @param {string|null|undefined} model model ID
 * @returns {{ type: string, slots: number }|null|undefined}
 */
function termsLargeUnitOf(model) {
  const m = String(model || '').toUpperCase();
  if (Object.hasOwn(TERMS_LARGE_UNITS, m)) return TERMS_LARGE_UNITS[/** @type {keyof typeof TERMS_LARGE_UNITS} */ (m)];
  return termsMulticolorOfModel(m) === 'AMS' ? null : undefined;
}
/**
 * Name of the multicolor unit of a printer model (ID from DRAWING_MODELS): Bambu → AMS, Creality K2 → CFS, otherwise neutral.
 * @param {string|null|undefined} model model ID
 * @returns {string}
 */
function termsMulticolorOfModel(model) {
  const m = DRAWING_MODELS.find((x) => x.id === model);
  return m && m.brand !== 'other' ? 'AMS' : m && /^CFS/.test(m.ams) ? 'CFS' : TERMS_NEUTRAL;
}
/**
 * The name of the multicolor unit for the whole UI: fixed choice, otherwise based on the configured printers.
 * All printers Bambu → "AMS", all with CFS → "CFS", mixed or no printer → TERMS_NEUTRAL. Same rule as lib/core/terms.js.
 * @param {Array<string|null|undefined>} models model IDs of the configured printers
 * @param {unknown} [choice] setting multicolor_name (auto | ams | cfs | neutral)
 * @returns {string}
 */
function termsNameDetermine(models, choice) {
  if (choice === 'ams') return 'AMS';
  if (choice === 'cfs') return 'CFS';
  if (choice === 'neutral') return TERMS_NEUTRAL;
  const names = new Set((models || []).map(termsMulticolorOfModel));
  return names.size === 1 ? [...names][0] : TERMS_NEUTRAL;
}
/**
 * Models of the printers; the empty record of an old installation only counts while there is nothing else.
 * @returns {(string|null|undefined)[]}
 */
function termsModels() {
  const all = (typeof state === 'undefined' ? null : state.printers) || [], real = all.filter((p) => !p.empty);
  return (real.length ? real : all).map((p) => p.model);
}
/**
 * The name of the multicolor unit now, based on the printers (state.printers) and the setting (state.settings.multicolor_name).
 * @returns {string} "AMS", "CFS" or TERMS_NEUTRAL
 */
function termsName() {
  const st = typeof state === 'undefined' ? null : state;
  return termsNameDetermine(termsModels(), st && st.settings && st.settings.multicolor_name);
}
/**
 * Address of a folder in the network share to the print folder; '' where the app knows of no share (Windows, Docker, unknown).
 * The interface says "Druckordner" everywhere and names a share only with this address (state.share: samba, ha or none, from GET version).
 * @param {string} folder folder in the print folder
 * @returns {string}
 */
function termsShareAddress(folder) {
  const root = { samba: 'druckdateien', ha: 'share\\layerholm' }[/** @type {string} */ (state.share)];
  return root ? `\\\\${location.hostname}\\${root}\\${folder}` : '';
}
/** Where a folder of the print folder is found. @param {string} folder @returns {string} HTML after "in den Ordner" */
function termsPrintFolderHtml(folder) {
  const share = termsShareAddress(folder);
  return `<b>${esc(folder)}</b> im Druckordner${share ? ` (Netzlaufwerk <b>${esc(share)}</b>)` : ''}`;
}
/**
 * Do all configured printers have a known model without a multicolor unit (Prusa, Klipper, Raise3D …: spool on the printer)?
 * Printers without a model do not count; without a single model it does not apply.
 * @returns {boolean}
 */
function termsOnlySpoolAtPrinter() {
  const models = termsModels().filter(Boolean);
  return models.length > 0 && models.every((m) => {
    const z = DRAWING_MODELS.find((x) => x.id === m);
    return Boolean(z) && z.brand === 'other' && termsMulticolorOfModel(m) === TERMS_NEUTRAL;
  });
}
/**
 * Label of the tab: the name. Neutral (mixed printers, none configured) it is the combined AMS/CFS label, because the long multicolor-unit term does not
 * fit in the bar. With automatic mode and only printers without a multicolor unit (Prusa, Klipper) it is the slots label like the panel – no tab for devices
 * that do not exist here at all (review run 11 D2, ui2-7).
 * @returns {string}
 */
function termsTab() {
  const n = termsName();
  if (n !== TERMS_NEUTRAL) return n;
  const st = typeof state === 'undefined' ? null : state;
  const choice = st && st.settings && st.settings.multicolor_name;
  return (!choice || choice === 'auto') && termsOnlySpoolAtPrinter() ? 'Fächer' : 'AMS/CFS';
}
/**
 * Name for the multicolor unit panel in tabs and titles: AMS for Bambu, CFS for Creality, otherwise the slots label (the multicolor unit name
 * setting applies; in automatic mode the configured printers decide).
 * @returns {string} "AMS", "CFS" or the slots label
 */
function termsCompartments() {
  const n = termsName();
  return n === TERMS_NEUTRAL ? 'Fächer' : n;
}
const TERMS_DATIVE = /** @type {Record<string, string>} */ ({ der: 'dem', dieser: 'diesem', jeder: 'jedem', einer: 'einem', keiner: 'keinem' });
const TERMS_ACCUSATIVE = /** @type {Record<string, string>} */ ({ die: 'das', eine: 'ein', diese: 'dieses', jede: 'jedes', 'keine': 'kein', neue: 'neues', welche: 'welches' });
const TERMS_TOGETHER = /** @type {Record<string, string>} */ ({ 'in dem': 'im', 'von dem': 'vom', 'bei dem': 'beim', 'an dem': 'am', 'zu dem': 'zum' });
/** @param {string} w @param {string} to @returns {string} same capitalization as w */
const termsCapitalizeAs = (w, to) => (w[0] === w[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to);
/**
 * Replaces the multicolor-unit term in a text with the chosen name, with the correct German inflection (AMS and CFS are neuter,
 * so articles and prepositions change; the plural is identical). With the neutral name the text stays as it is.
 * Same rules as the inflection function in lib/core/terms.js; order matters (preposition first, then article).
 * @param {string} text text with the neutral word
 * @param {string} [name] name instead of termsName() (tests)
 * @returns {string}
 */
function terms(text, name = termsName()) {
  if (name === TERMS_NEUTRAL) return text;
  return String(text)
    .replace(/\b(in|In) die Mehrfarb-Einheit\b/g, (_m, p) => p + 's ' + name)
    .replace(/\b(in|In|aus|Aus|von|Von|bei|Bei|an|An|mit|Mit|auf|nach|zu|Zu) (der|dieser|jeder|einer|keiner) Mehrfarb-Einheit\b/g, (_m, p, article) => {
      const dative = TERMS_DATIVE[article];
      const z = TERMS_TOGETHER[p.toLowerCase() + ' ' + dative];
      return (z ? termsCapitalizeAs(p, z) : p + ' ' + dative) + ' ' + name;
    })
    .replace(/\bder Mehrfarb-Einheit\b/g, 'des ' + name)
    .replace(/\b(die|eine|diese|jede|keine|neue|welche|Die|Eine|Diese|Jede|Keine|Neue|Welche) Mehrfarb-Einheit\b/g,
      (_m, article) => termsCapitalizeAs(article, TERMS_ACCUSATIVE[article.toLowerCase()]) + ' ' + name)
    .replace(/Mehrfarb-Einheit(en)?/g, name);
}
/**
 * Is a printer (model ID), a unit (type) or an outlet (kind) tested on real hardware?
 * @param {'printer'|'unit'|'outlet'} kind
 * @param {string|null|undefined} id printer model, unit type or outlet kind
 * @returns {boolean}
 */
function termsChecked(kind, id) {
  const k = String(id || '');
  const list = kind === 'printer' ? TERMS_CHECKED_PRINTER : kind === 'unit' ? TERMS_CHECKED_UNITS : TERMS_CHECKED_OUTLETS;
  return list.includes(k);
}
/**
 * Hint that it was not tested on a real device, as a small line; empty if the device is tested.
 * @param {'printer'|'unit'|'outlet'|'always'} kind 'always' = hint without a device choice (e.g. a feature)
 * @param {string} [id]
 * @returns {string} HTML or ''
 */
function termsUncheckedHtml(kind, id) {
  if (kind !== 'always' && termsChecked(kind, id)) return '';
  return `<span class="muted small">⚠ ${TERMS_UNCHECKED}</span>`;
}
