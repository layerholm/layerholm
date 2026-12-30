// Terms that server and UI must write the same way: the name of the multicolor unit per device and the hint
// not tested on a real device. The UI has the same values in public/terms.js (a test compares both).

/** Neutral name where no device is determined (settings, help, overviews). */
export const MULTICOLOR_NEUTRAL = 'Mehrfarb-Einheit';

/** The one hint for everything that did not run on a real device. */
export const UNTESTED_TEXT = 'Nicht an echtem Gerät geprüft.';
// The hint with its subject, where the switch or text covers more than the untested part
export const UNTESTED_OUTLETS = `Tasmota, FRITZ!DECT und Home Assistant als Steckdose: ${UNTESTED_TEXT}`;
export const UNTESTED_IDLE_OFF = `Automatisches Ausschalten nach Leerlauf: ${UNTESTED_TEXT}`;
export const UNTESTED_SCALE_CHIP = `Wiegen mit Chip ab Firmware 2.8: ${UNTESTED_TEXT}`;
export const UNTESTED_BLUETOOTH_SCANNER = `Bluetooth-Scanner: ${UNTESTED_TEXT}`;
export const UNTESTED_OWN_DRYER = `Eigene Filamenttrockner an einer Steckdose: ${UNTESTED_TEXT}`;
export const UNTESTED_EMERGENCY = `Notfall-Knopf „Alle Drucker aus“: ${UNTESTED_TEXT}`;
// The owner used the button to switch a Bambu Lab H2C off (27.12.2026); switching on and other printers are open
export const UNTESTED_POWER_BUTTON = `Am echten Gerät lief bisher nur das Ausschalten eines Bambu Lab H2C. ` +
  `Einschalten über den Knopf und andere Drucker: ${UNTESTED_TEXT}`;
/** Invoices, quotes and reminders ran in automatic tests only (owner 26.12.2026); never printed on a document. */
export const BILLING_BETA_TEXT = 'Beta: Rechnungen, Angebote und Mahnungen liefen bisher nur in automatischen Tests. Prüfe deine Belege, im Zweifel mit dem Steuerberater.';

/**
 * Devices the owner has checked on real hardware. Everything else counts as unchecked.
 * Printers by model ID (lib/printers/printer-types.js 'DRUCKERMODELLE'), multicolor units by type, sockets by kind.
 */
export const CHECKED = Object.freeze({
  printers: Object.freeze(['H2C']),
  units: Object.freeze(['AMS HT', 'AMS 2 Pro']),
  outlets: Object.freeze(['shelly']),
  scale: true,
});

/** Unit type the app gives the slots a printer without AMS reports (kind of the printer adapter). */
export const SLOT_KIND_TYPES = Object.freeze({ cfs: 'CFS', mmu: 'MMU', tools: 'Toolchanger' });
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/**
 * Mark of the n-th AMS as Bambu Studio and the printer write it: A, B, C … (beyond Z the number). Creality CFS and MMU keep numbers.
 * @param {number} n from 1
 * @returns {string}
 */
export const amsLetter = (n) => LETTERS[n - 1] || String(n);
const STANDARD_UNIT = /^(AMS|CFS|MMU|Toolchanger)\b/i;
const OTHER_UNIT = /HT|3H|3P/i;

/**
 * Is a unit of this type matched in order with the four-slot units the printer reports? (not HT, big or external)
 * @param {string|null|undefined} type type of the unit
 * @returns {boolean}
 */
export function isStandardUnit(type) { return STANDARD_UNIT.test(String(type || '')) && !OTHER_UNIT.test(String(type || '')); }

/** Choice under settings (multicolor_name): automatic by the printers or fixed. */
export const MULTICOLOR_CHOICE = Object.freeze(['auto', 'ams', 'cfs', 'neutral']);
// Bambu models (lib/printers/printer-types.js 'DRUCKERMODELLE' up to P3C) have an AMS, the Creality K2 a CFS, everything else has no multicolor unit.
// public/printer-drawings.js (brand, ams) says the same; tests/unit/terms.test.mjs compares both.
export const BAMBU_MODELS = Object.freeze(['A1M', 'A1', 'A2L', 'P1P', 'P1S', 'P2S', 'X1C', 'X1E', 'X2D', 'H2S', 'H2D', 'H2C', 'H3C', 'P3C']);
const CFS_MODELS = Object.freeze(['K2', 'K2PLUS', 'K2PRO']);

/** The large AMS on top of a printer: which one fits which model. No other Bambu model carries one. */
export const LARGE_UNITS = Object.freeze({ H3C: Object.freeze({ type: 'AMS 3H', slots: 9 }), P3C: Object.freeze({ type: 'AMS 3P', slots: 7 }) });

/**
 * The large AMS of a model: null = the model carries none, undefined = unknown or no model (the report decides).
 * @param {string|null|undefined} model model ID
 * @returns {{ type: string, slots: number }|null|undefined}
 */
export function largeUnitOf(model) {
  const m = String(model || '').toUpperCase();
  return Object.hasOwn(LARGE_UNITS, m) ? LARGE_UNITS[/** @type {keyof typeof LARGE_UNITS} */ (m)] : BAMBU_MODELS.includes(m) ? null : undefined;
}

/**
 * Name of the multicolor unit of a printer model: Bambu → AMS, Creality K2 → CFS, otherwise neutral.
 * @param {string|null|undefined} model model ID
 * @returns {string}
 */
export function multicolorNameFromModel(model) {
  const m = String(model || '');
  return BAMBU_MODELS.includes(m) ? 'AMS' : CFS_MODELS.includes(m) ? 'CFS' : MULTICOLOR_NEUTRAL;
}

/**
 * The name of the multicolor unit for the whole app: fixed choice, otherwise by the printers set up.
 * All printers Bambu → `AMS`, all with CFS → `CFS`, mixed or no printer → the neutral name.
 * @param {Array<string|null|undefined>} models model IDs of the printers set up
 * @param {unknown} [choice] setting multicolor_name (auto | ams | cfs | neutral)
 * @returns {string}
 */
export function multicolorNameDetermine(models, choice) {
  if (choice === 'ams') return 'AMS';
  if (choice === 'cfs') return 'CFS';
  if (choice === 'neutral') return MULTICOLOR_NEUTRAL;
  const names = new Set((models || []).map(multicolorNameFromModel));
  return names.size === 1 ? [...names][0] : MULTICOLOR_NEUTRAL;
}

// German inflection: whoever writes a sentence with `Mehrfarb-Einheit` gets it back with the chosen name; AMS and CFS are neuter
// (the neuter article forms apply), plural identical. The order of the rules counts (first preposition, then article).
const DATIVE = /** @type {Record<string, string>} */ ({ der: 'dem', dieser: 'diesem', jeder: 'jedem', einer: 'einem', keiner: 'keinem' });
const ACCUSATIVE = /** @type {Record<string, string>} */ ({ die: 'das', eine: 'ein', diese: 'dieses', jede: 'jedes', 'keine': 'kein', neue: 'neues', welche: 'welches' });
/** @param {string} w @param {string} to @returns {string} same capitalization as w */
const large = (w, to) => (w[0] === w[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to);
const CONTRACTIONS = /** @type {Record<string, string>} */ ({ 'in dem': 'im', 'von dem': 'vom', 'bei dem': 'beim', 'an dem': 'am', 'zu dem': 'zum' });

/**
 * Replaces `Mehrfarb-Einheit` in a text with the chosen name, with matching inflection.
 * @param {string} text text with the neutral word (plural and prepositions possible)
 * @param {string} name `AMS`, `CFS` or the neutral name (then the text stays as it is)
 * @returns {string}
 */
export function multicolorBend(text, name) {
  if (name === MULTICOLOR_NEUTRAL) return text;
  return String(text)
    // `in die Mehrfarb-Einheit` → `ins AMS`
    .replace(/\b(in|In) die Mehrfarb-Einheit\b/g, (_m, p) => p + 's ' + name)
    // Preposition + dative: the feminine article takes the neuter dative form, with contractions (see DATIVE and CONTRACTIONS)
    .replace(/\b(in|In|aus|Aus|von|Von|bei|Bei|an|An|mit|Mit|auf|nach|zu|Zu) (der|dieser|jeder|einer|keiner) Mehrfarb-Einheit\b/g, (_m, p, kind) => {
      const dative = DATIVE[kind];
      const z = CONTRACTIONS[p.toLowerCase() + ' ' + dative];
      return (z ? large(p, z) : p + ' ' + dative) + ' ' + name;
    })
    // remaining feminine genitive article becomes the neuter genitive of the chosen name
    .replace(/\bder Mehrfarb-Einheit\b/g, 'des ' + name)
    // accusative/nominative with article
    .replace(/\b(die|eine|diese|jede|keine|neue|welche|Die|Eine|Diese|Jede|Keine|Neue|Welche) Mehrfarb-Einheit\b/g,
      (_m, kind) => large(kind, ACCUSATIVE[kind.toLowerCase()]) + ' ' + name)
    .replace(/Mehrfarb-Einheit(en)?/g, name);
}

let source = /** @type {null | (() => { models: Array<string|null|undefined>, choice?: unknown })} */ (null);
/**
 * Registers where the name comes from (printers and setting from the database); set once at start.
 * @param {() => { models: Array<string|null|undefined>, choice?: unknown }} read
 * @returns {void}
 */
export function multicolorSource(read) { source = read; }

/**
 * The name of the multicolor unit now (setting and printers set up); without a source the neutral name.
 * @returns {string}
 */
export function multicolorNameNow() {
  if (!source) return MULTICOLOR_NEUTRAL;
  try { const q = source(); return multicolorNameDetermine(q.models, q.choice); } catch { return MULTICOLOR_NEUTRAL;
    } // messages must never fail on the name lookup: then neutral
}

/**
 * Text for messages: `Mehrfarb-Einheit` in the sentence becomes the current name (AMS, CFS, otherwise unchanged).
 * @param {string} text
 * @returns {string}
 */
export function multicolorText(text) { return multicolorBend(text, multicolorNameNow()); }

