'use strict';
/* Layerholm browser: appearance choices this device saved before the English words. Loaded before early.js (which runs first), so it is
   written like early.js in old JavaScript (var, function). Data only here: the German words are what the old browser storage holds.
   Prefix: legacy */

/** Old saved word -> current word, per field of the saved appearance (uiPref, uiStyleDefault). */
var LEGACY_PREF_VALUES = {
  style: { werkstatt: 'workshop', kompakt: 'compact', kontrast: 'contrast', papier: 'paper', nacht: 'night', glas: 'glass' },
  accent: { bild: 'image', rolle: 'spool', eigene: 'own' },
  theme: { zeit: 'time' },
  aurora: { eigene: 'own', ozean: 'ocean', wald: 'forest', lila: 'purple', sonne: 'sunset', graphit: 'graphite' },
};
/** Old browser storage key -> current key, per storage (early.js moves a saved value once, before anything reads it). */
var LEGACY_BROWSER_KEYS = {
  local: { dsDevice: 'deviceView' },
  session: { dsDeviceLater: 'deviceViewLater', dsLiabilityAsked: 'liabilityAsked', dw_wizard: 'setupWizard' },
};
/** Old saved device view -> current word. */
var LEGACY_DEVICE_VALUES = { handy: 'phone' };
/** Old field name of the saved appearance -> current name. */
var LEGACY_PREF_FIELDS = { lhGlas: 'lhGlass' };

/**
 * One saved word in its current spelling (a current or unknown word stays).
 * @param {'style'|'accent'|'theme'|'aurora'} field field of the saved appearance
 * @param {any} value saved value
 * @returns {any}
 */
function legacyPrefValue(field, value) {
  var words = LEGACY_PREF_VALUES[field];
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(words, value) ? words[value] : value;
}

/**
 * The saved appearance with current field names and words (anything that is no object comes back as it is).
 * @param {any} saved parsed uiPref
 * @returns {any}
 */
function legacyUiPref(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return saved;
  var out = {};
  Object.keys(saved).forEach(function (key) {
    var name = Object.prototype.hasOwnProperty.call(LEGACY_PREF_FIELDS, key) ? LEGACY_PREF_FIELDS[key] : key;
    if (name !== key && Object.prototype.hasOwnProperty.call(saved, name)) return;
    out[name] = Object.prototype.hasOwnProperty.call(LEGACY_PREF_VALUES, name) ? legacyPrefValue(name, saved[key]) : saved[key];
  });
  return out;
}
