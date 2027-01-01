'use strict';
/* Layerholm – desiccant of a dry box (a dry storage location or a multi-colour unit): what is in it, when it was last changed or dried,
   and when to be reminded. The reminder itself is a row on „Wartet auf dich“ (server: lib/core/waiting-sources.js).
   Depends on: basics.js (feat, esc, api, toast, actionToast, today).
   Provides: desiccantFieldsHtml, desiccantValues, desiccantChanged.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: desiccant – global names in this file are called desiccant… or DESICCANT_… (tools/global-names.mjs checks this)

/** Columns a form sends */
const DESICCANT_FIELDS = ['desiccant', 'desiccant_g', 'desiccant_at', 'desiccant_days', 'desiccant_rh'];

/** The folded part of a form; the humidity value only where a sensor can belong to it. @param {Record<string, any>} rec @param {boolean} [humidity] @returns {string} HTML */
function desiccantFieldsHtml(rec, humidity = false) {
  if (!feat('desiccant')) return '';
  /** One field. @param {string} name @param {string} label @param {string} attrs @returns {string} HTML */
  const field = (name, label, attrs) => `<label class="field">${label}<input name="${name}" value="${esc(rec[name] ?? '')}" ${attrs}></label>`;
  const open = DESICCANT_FIELDS.some((k) => rec[k]) ? ' open' : '';
  return `<details class="full loc-nurfil" data-desiccant${open}><summary>Trockenmittel</summary>
    ${field('desiccant', 'Sorte', 'type="text" placeholder="z. B. Silicagel orange"')}
    ${field('desiccant_g', 'Menge in g', 'type="text" inputmode="numeric"')}
    ${field('desiccant_at', 'Zuletzt gewechselt oder getrocknet', `type="date" min="2000-01-01" max="${today()}"`)}
    ${field('desiccant_days', 'Erinnern nach Tagen <small class="muted">leer = nie</small>', 'type="text" inputmode="numeric"')}
    ${humidity ? field('desiccant_rh', 'Erinnern ab Luftfeuchte in % <small class="muted">braucht einen Sensor am Lagerort</small>', 'type="text" inputmode="numeric"') : ''}
  </details>`;
}

/** What the fields of a form say, for a request body that names its fields itself. @param {Record<string, any>} data @returns {Record<string, any>} */
const desiccantValues = (data) => Object.fromEntries(DESICCANT_FIELDS.filter((k) => k in data).map((k) => [k, data[k]]));

/**
 * Button „Gewechselt“ on „Wartet auf dich“: today's date, with „Rückgängig“.
 * @param {HTMLElement} button data-wdone = „locations/3“, data-before = the date until now
 * @param {() => any} again redraw
 * @returns {Promise<void>}
 */
async function desiccantChanged(button, again) {
  const { wdone, before } = button.dataset;
  await api('PUT', String(wdone), { desiccant_at: today() });
  actionToast('Trockenmittel als gewechselt vermerkt', 'Rückgängig', async () => {
    await api('PUT', String(wdone), { desiccant_at: before || null });
    await again();
  });
  await again();
}
