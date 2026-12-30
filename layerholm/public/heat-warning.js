'use strict';
/* Layerholm – settings of the heat warning (feature "heat_warning", server: lib/printers/heat-watch.js): from how many heating printers
   or from how many estimated watts the app warns. The app only warns. It does not switch or control any printer.
   Depends on: basics.js (state, $, api, toast, fail), feature feat(). */
// Prefix: heat – global names of this file are called heat… or HEAT_… (tools/global-names.mjs checks this)

/** Default: from this many heating printers (as on the server) */
const HEAT_DEFAULT_COUNT = 3;

/**
 * Form "Many printers heat at the same time" (only with feature "heat_warning").
 * @returns {string} HTML
 */
function heatSettingsHtml() {
  if (!feat('heat_warning')) return '';
  const s = state.settings || {};
  return `<form id="heat-form" class="card card-pad" data-css="margin-top:8px">
      <div class="section-title" data-css="margin-top:0"><span>${iconHtml('flame')} Warnung: viele Drucker heizen gleichzeitig</span></div>
      <p class="muted small" data-css="margin:0 0 6px">Beim Aufheizen ziehen Düse und Bett am meisten Strom. Heizen mehrere Drucker zugleich, kann eine Sicherung auslösen.
        Die App meldet das über deine Benachrichtigungen. Sie schaltet dabei keinen Drucker ab. ${TERMS_UNCHECKED}</p>
      <div class="form-grid">
        <label class="field">Warnen ab so vielen Druckern<input type="text" inputmode="numeric" name="heat_warn_count"
          value="${Number(s.heat_warn_count) || HEAT_DEFAULT_COUNT}"></label>
        <label class="field">Oder ab so vielen Watt (0 = aus)<input type="text" inputmode="numeric" name="heat_warn_watts"
          value="${Number(s.heat_warn_watts) || 0}"></label>
        <p class="full muted small" data-css="margin:0">Die Watt sind geschätzt: Hat ein Drucker eine Steckdose mit Messung, zählt der gemessene Wert,
          sonst die Leistung aus seinen Einstellungen. Du bekommst je Aufheizen eine Meldung. In der Ruhezeit kommt sie wie alle Meldungen später.</p>
      </div>
      <button class="btn block" type="submit" data-css="margin-top:10px">Heiz-Warnung speichern</button>
    </form>`;
}
/** Connect the heat-warning form. @returns {void} */
function heatWireSettings() {
  const form = /** @type {HTMLFormElement|null} */ ($('#heat-form'));
  if (!form) return;
  const seen = { ...state.settings };
  form.addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    try {
      if (!(await formChangesSettings(form, (d) => ({ heat_warn_count: d.heat_warn_count, heat_warn_watts: d.heat_warn_watts }), seen))) return;
      toast('Gespeichert');
    } catch (e) { fail(e); }
  }));
}
