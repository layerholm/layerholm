'use strict';
/* Layerholm – storage places named after a multi-color unit ("AMS 2 Pro A", "CFS-1"): the app keeps the slots itself, so a note appears at the
   name and saving asks once. Nothing is refused (a shelf "next to the AMS" is fine).
   Depends on: basics.js ($$, esc), forms.js (formAppModalHtml), terms.js (terms); at runtime the feature switch "ams" and state.amsUnits.
   Provides: locationsNamesUnit, locationsUnitWire, locationsUnitConfirmed.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: locations – global names in this file are called locations… or LOCATIONS_… (tools/global-names.mjs checks this)

/** Words that name a multi-color unit; the names of the units that exist count as well */
const LOCATIONS_UNIT_WORDS = ['AMS', 'CFS', 'MMU', 'ACE'];

/**
 * Does the name of a storage place name a multi-color unit ("H2D, AMS: C-4", "ams1")? As a word of its own, not inside one ("Amsterdam").
 * A number may follow a word ("ams1"), but not the name of a unit (unit "Box 1" is not in "Box 12").
 * @param {string} name
 * @returns {boolean}
 */
function locationsNamesUnit(name) {
  if (!feat('ams')) return false;
  const own = (state.amsUnits || []).map((u) => String(u.name || '').trim()).filter(Boolean)
    .map((n) => `${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{N})`);
  return new RegExp(`(?<!\\p{L})(${[...LOCATIONS_UNIT_WORDS, ...own].join('|')})(?!\\p{L})`, 'iu').test(String(name || ''));
}

/** What to know before a place is named after a unit, with the way there. @returns {string} HTML */
function locationsUnitText() {
  const view = esc(terms('Mehrfarb-Einheiten'));
  const way = (state.amsUnits || []).length ? `Die App führt die Fächer selbst unter <a href="#ams">${view}</a>.`
    : 'Die App führt die Fächer selbst, sobald du die Einheit unter <a href="#settings?g=printer">Einstellungen › Drucker</a> angelegt hast.';
  return `Für AMS und CFS brauchst du keinen Lagerort. ${way}`;
}

/**
 * Show the note while one of the names to be created names a unit.
 * @param {HTMLElement} note
 * @param {() => string[]} names the names as they would be created now
 * @param {...HTMLElement} inputs fields whose changes count
 * @returns {void}
 */
function locationsUnitWire(note, names, ...inputs) {
  /** Fill or hide the note. */
  const show = () => {
    const hit = names().some(locationsNamesUnit);
    note.hidden = !hit;
    note.innerHTML = hit ? locationsUnitText() : ''; // the link leads away: open windows then close themselves and ask before (forms.js)
  };
  for (const input of inputs) for (const type of ['input', 'change']) input.addEventListener(type, show);
  show();
}

/**
 * Ask before places named after a unit are saved; own window above the open one.
 * @param {string[]} names
 * @param {string} [yes] the button that goes on
 * @returns {Promise<boolean>} true = go on (also without such a name)
 */
function locationsUnitConfirmed(names, yes = 'Trotzdem anlegen') {
  if (!names.some(locationsNamesUnit)) return Promise.resolve(true);
  return new Promise((done) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal';
    dlg.id = 'loc-unit-dlg';
    dlg.innerHTML = formAppModalHtml(`${yes}?`, `<p data-css="margin-top:0">${locationsUnitText()}</p>`, false, yes, 'Abbrechen');
    $$('a', dlg).forEach((a) => a.replaceWith(a.textContent));
    let answer = false;
    $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
    dlg.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); answer = true; dlg.close(); });
    dlg.addEventListener('close', () => { dlg.remove(); done(answer); });
    document.body.appendChild(dlg);
    dlg.showModal();
  });
}
