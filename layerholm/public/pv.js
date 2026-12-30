'use strict';
/* Layerholm – PV system via Home Assistant (settings › power): form, test and measurement status.
   Prefix: pv */
/**
 * Response of GET pv/status
 * @typedef {{ enabled: boolean, configured?: boolean, error?: string|null, w: number|null, name?: string, age_s?: number }} FeatPvStatus
 */

// ---------- PV via Home Assistant ----------
/**
 * Number field with comma as decimal separator.
 * @param {string} k field name
 * @param {string} l label
 * @param {unknown} v value
 * @param {string} [hint] small hint after it
 * @returns {string} HTML
 */
const pvNumberField = (k, l, v, hint = '') => `<label class="field">${l}${hint ? ` <small class="muted">${hint}</small>` : ''}`
  + `<input type="text" inputmode="decimal" name="${k}" value="${esc(String(v ?? '').replace('.', ','))}">${settingsUnreadableHtml(k)}</label>`;
/**
 * Form for the PV system via Home Assistant.
 * @param {{ pv_enabled?: number, feed_in_price?: number, power_price?: number, ha_url?: string, ha_token_set?: boolean, ha_grid_entity?: string, ha_grid_invert?: number }}
 *   st state.settings
 * @returns {string} HTML
 */
function pvSettingsHtml(st) {
  const num = pvNumberField, forget = secretDeleteHtml('pv-token', 'Schlüssel löschen', st.ha_token_set);
  return (`<form id="pv-form">
    <p class="muted small" data-css="margin-top:0">Mit PV-Anlage kostet nur der Strom, der gerade aus dem Netz kommt, den vollen Preis. `
      + `Die App rechnet eigenen Strom mit der Einspeisevergütung, denn die bekommst du dafür nicht mehr. Sie fragt alle 15 s den Netzbezug in Home Assistant ab.</p>
    <label class="check" data-css="margin-bottom:10px"><input type="checkbox" name="pv_enabled"${Number(st.pv_enabled) ? ' checked' : ''}> Ich habe eine PV-Anlage</label>
    <div class="form-grid">
      ${num('feed_in_price', 'Einspeisevergütung (€/kWh)', st.feed_in_price ?? 0.08)}
      <div class="field">Strompreis Netz<span class="muted" data-css="padding:10px 0;font-weight:400">${fmtNum(Number(st.power_price) || 0,
        2)} €/kWh, oben bei „Preise für die Berechnung“</span></div>
      <label class="field full">Home Assistant: Adresse<input type="text" name="ha_url" value="${esc(st.ha_url ||
        '')}" placeholder="http://192.168.178.50:8123" autocomplete="off" spellcheck="false"></label>
      <label class="field full">Langlebiger Zugangsschlüssel <small class="muted">(HA › Profil › Sicherheit › „Token erstellen“)</small><input type="password" name="ha_token"`
        + ` autocomplete="new-password" placeholder="${st.ha_token_set ? 'gespeichert, leer lassen' : 'eyJhbGciOi…'}"></label>
      <label class="field full">Sensor Netzbezug in Watt <small class="muted">(Entitäts-ID)</small><input type="text" name="ha_grid_entity" value=`
        + `"${esc(st.ha_grid_entity || '')}" placeholder="sensor.netzbezug" autocomplete="off" spellcheck="false"></label>
      <label class="check full"><input type="checkbox" name="ha_grid_invert"${Number(st.ha_grid_invert) ? ' checked' :
        ''}> Vorzeichen umdrehen <small class="muted">(falls dein Sensor beim Bezug negativ ist)</small></label>
      <p class="full muted small" data-css="margin:0">Du brauchst einen Sensor, der positiv ist, solange Strom aus dem Netz kommt (z. B. vom Stromzähler-Lesekopf oder `
        + `Wechselrichter). Negative Werte bedeuten Einspeisung.</p>
    </div>
    <div id="pv-state" class="small" data-css="margin-top:8px"></div>
    <div class="btn-row" data-css="margin-top:10px"><button class="btn" type="button" id="pv-test">Testen</button><button class="btn primary" type="submit">Speichern</button>
      ${forget}</div></form>`);
}
// The server polls Home Assistant every 15 s – shortly afterwards the first reading with the new settings is available
const PV_STATUS_RECHECK_MS = 16000;
/**
 * Line showing the PV measurement status below the form
 * @param {FeatPvStatus} status
 * @returns {string} HTML
 */
function pvStatusHtml(status) {
  if (!status.enabled) return '<span class="muted">PV ist aus. Die App rechnet alles zum Netzpreis.</span>';
  if (!status.configured) return '<span class="muted">Noch nicht vollständig eingetragen.</span>';
  if (status.error) return `<span class="bad-txt">${esc(status.error)}</span>`;
  if (status.w === null) return '<span class="muted">Warte auf den ersten Messwert …</span>';
  const direction = status.w > 0 ? 'aus dem Netz' : 'Einspeisung (Drucken kostet gerade nur die Vergütung)';
  return `<span class="good-txt">●</span> ${esc(status.name || 'Sensor')}: <b>${fmtNum(status.w, 0)} W</b> ${direction} <span class="muted">· vor ${status.age_s} s</span>`;
}
/**
 * Result of the test button: reading or error.
 * @param {{ ok: boolean, error?: string, name?: string, w?: number, unit?: string }} result response of POST pv/test
 * @returns {string} HTML
 */
function pvTestResultHtml(result) {
  if (!result.ok) return `<span class="bad-txt">${esc(result.error)}</span>`;
  return `<span class="good-txt">✓</span> ${esc(result.name)}: <b>${fmtNum(result.w, 0)} W</b> ${result.w > 0 ? 'aus dem Netz' :
    'Einspeisung'} <span class="muted">(Einheit ${esc(result.unit)})</span>`;
}
/**
 * Form values as the server expects them (checkboxes as 1/0)
 * @param {Object<string, any>} d form data
 * @returns {{ pv_enabled: number, feed_in_price: string|number, ha_url: string, ha_grid_entity: string, ha_grid_invert: number, ha_token: string }}
 */
function pvFormData(d) {
  return { pv_enabled: d.pv_enabled === 'on' ? 1 : 0, feed_in_price: d.feed_in_price || 0, ha_url: d.ha_url, ha_grid_entity: d.ha_grid_entity,
    ha_grid_invert: d.ha_grid_invert === 'on' ? 1 : 0, ha_token: d.ha_token };
}
/** Shows the PV measurement status below the form. @param {FeatPvStatus} status @returns {void} */
const pvShowStatus = (status) => {
  const line = $('#pv-state');
  if (line) line.innerHTML = pvStatusHtml(status); // gone when the page was left meanwhile
};
/** Status is display only – if the query fails, the line simply stays empty @returns {Promise<void>} */
const pvRefreshStatus = () => api('GET', 'pv/status').then(pvShowStatus).catch(() => {}); // display only, see above
/** Saves the PV settings and queries the status again shortly afterwards. @param {HTMLFormElement} form @param {Object<string, any>} seen settings as drawn */
async function pvSave(form, seen) {
  try {
    const edit = await formChangesCheck(form, { build: pvFormData, seen, load: () => api('GET', 'settings'), force: state.settings.unreadable_settings });
    if (!edit) return;
    if (!Object.keys(edit.body).length) { toast('Nichts geändert'); return; }
    state.settings = await api('PUT', 'settings', edit.body);
    form.ha_token.value = '';
    secretDeleteShow(form, 'pv-token', state.settings.ha_token_set);
    form.ha_token.placeholder = state.settings.ha_token_set ? 'gespeichert, leer lassen' : form.ha_token.placeholder;
    formChangesRemember(form);
    Object.assign(seen, state.settings);
    toast('Gespeichert');
    setTimeout(pvRefreshStatus, PV_STATUS_RECHECK_MS);
    pvShowStatus({ ...(await api('GET', 'pv/status')), error: null, w: null });
  } catch (e) { fail(e); }
}
/**
 * Queries Home Assistant with the entered (not yet saved) settings.
 * @param {HTMLFormElement} form
 * @param {HTMLButtonElement} button disabled in the meantime
 * @returns {Promise<void>}
 */
async function pvTest(form, button) {
  $('#pv-state').textContent = 'Frage Home Assistant …';
  await withBusy(button, async () => {
    try {
      $('#pv-state').innerHTML = pvTestResultHtml(await api('POST', 'pv/test', pvFormData(formData(form))));
    } catch (e) { $('#pv-state').innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`; } // error shown in the section, not as a notice
  });
}
/** Attaches save and test to the PV form and shows the status. @returns {void} */
function pvWireSettings() {
  const form = formEl('#pv-form');
  if (!form) return;
  pvRefreshStatus();
  const seen = { ...state.settings };
  form.addEventListener('submit', lockedSubmit((ev) => {
    ev.preventDefault();
    return pvSave(form, seen);
  }));
  $('#pv-test').addEventListener('click', (ev) => pvTest(form, /** @type {HTMLButtonElement} */ (ev.target)));
}
