'use strict';
/* Layerholm – electricity price by time of day or from a Home Assistant sensor (settings › print costs; server:
   lib/power/tariff.js). The base price is the field "Strompreis" of the print costs form above.
   Classic script: all top-level names are global – do not rename. */
// Prefix: tariff – global names in this file start with tariff… or TARIFF_… (tools/global-names.mjs checks this)

const TARIFF_DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const TARIFF_MODES = [['single', 'Ein Preis (Standard)'], ['time', 'Nach Uhrzeit'], ['ha', 'Aus Home Assistant']];
const TARIFF_MAX_ROWS = 12;
const TARIFF_PRICE_DECIMALS = 4;

/** Euros per kWh with two to four decimals. @param {number} price @returns {string} */
const tariffPriceText = (price) => `${price.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: TARIFF_PRICE_DECIMALS })} €/kWh`;

/** Which price a print preview used (only with a tariff). @param {{ power_price?: number, power_price_basis?: string }} c @returns {string} */
function tariffPriceHint(c) {
  if (c.power_price === undefined) return '';
  return `, ${c.power_price_basis === 'base' ? 'Grundpreis' : 'Preis der Druckzeit'} ${tariffPriceText(c.power_price)}`;
}

/** One time window: from, to, price, weekdays. @param {{ from?: string, to?: string, price?: number, days?: number[] }} w @returns {string} HTML */
function tariffRowHtml(w) {
  const days = TARIFF_DAYS.map((label, i) => `<label class="check"><input type="checkbox" data-tariff-day="${i + 1}"${w.days?.includes(i + 1)
    ? ' checked' : ''}> ${label}</label>`).join('');
  return `<div class="card card-pad" data-tariff-row data-css="margin-top:6px">
    <div class="form-grid">
      <label class="field">Von<input type="time" data-tariff-from value="${esc(w.from || '')}"></label>
      <label class="field">Bis<input type="time" data-tariff-to value="${esc(w.to === '24:00' ? '00:00' : w.to || '')}"></label>
      <label class="field">Preis (€/kWh)<input type="text" inputmode="decimal" data-tariff-price value="${esc(String(w.price ?? '').replace('.', ','))}"></label>
    </div>
    <div class="small" data-css="display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:6px">${days}</div>
    <div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn" data-tariff-remove>Zeitfenster entfernen</button></div>
  </div>`;
}

/** Section for the time windows. @param {Record<string, any>} st settings @returns {string} HTML */
function tariffWindowsHtml(st) {
  return `<div data-tariff-part="time">
    <p class="muted small">Trag die Zeiten ein, in denen ein anderer Preis gilt. Für den Rest gilt der Strompreis oben. Ein Fenster darf über Mitternacht
      gehen (22:00 bis 06:00) und gehört zu dem Tag, an dem es beginnt. Ohne angehakten Tag gilt es jeden Tag. Überschneiden sich Fenster, gilt das erste.</p>
    <div id="tariff-rows">${(st.power_windows || []).map(tariffRowHtml).join('')}</div>
    <div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn" id="tariff-add">Zeitfenster hinzufügen</button></div></div>`;
}

/** Section for the Home Assistant sensor. @param {Record<string, any>} st settings @returns {string} HTML */
function tariffSensorHtml(st) {
  return `<div data-tariff-part="ha">
    <p class="muted small">Die App liest den Sensor alle 15 s und merkt sich jeden neuen Preis mit seiner Zeit. Der Sensor misst in €/kWh oder ct/kWh, auch
      negative Preise. Antwortet er länger als 2 Stunden nicht, rechnet die App mit dem Strompreis oben. Adresse und Zugangsschlüssel trägst du unter
      <a href="#settings?g=power&amp;f=pw-access">Einstellungen › Strom &amp; Steckdosen</a> ein. ${tariffUnchecked()}</p>
    <label class="field">Sensor mit dem aktuellen Preis<input type="text" name="ha_price_entity" value="${esc(st.ha_price_entity || '')}" `
    + `placeholder="sensor.strompreis" autocomplete="off" spellcheck="false"></label>
    <div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn" id="tariff-test">Sensor testen</button></div></div>`;
}

/** Mark of what has not run on a real device. @returns {string} */
const tariffUnchecked = () => `<br>⚠ ${TERMS_UNCHECKED}`;

/** Form "how is power priced?" below the print costs. @param {Record<string, any>} st settings @returns {string} HTML */
function tariffSettingsHtml(st) {
  const mode = st.power_price_mode || 'single';
  return `<form id="tariff-form" class="card card-pad" data-css="margin-top:8px">
    <div class="section-title" data-css="margin-top:0"><span>Strompreis nach Zeit</span></div>
    <label class="field">Strom rechnen mit<select name="power_price_mode">${TARIFF_MODES.map(([key, label]) => `<option value="${key}"${mode === key
      ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
    ${tariffWindowsHtml(st)}${tariffSensorHtml(st)}
    <p class="muted small">Schon gebuchte Drucke bleiben, wie sie sind. Rechner und Angebot nehmen immer den Strompreis oben, weil die Druckzeit noch nicht feststeht.</p>
    <div class="small" id="tariff-state" data-css="margin-top:8px"></div>
    <button class="btn primary block" type="submit" data-css="margin-top:10px">Strompreis-Art speichern</button>
  </form>`;
}

/** Shows the parts of the chosen mode only. @param {HTMLFormElement} form */
function tariffShowParts(form) {
  const mode = /** @type {HTMLSelectElement} */ (form.querySelector('[name=power_price_mode]')).value;
  $$('[data-tariff-part]', form).forEach((part) => { part.hidden = part.dataset.tariffPart !== mode; });
}

/** Time window of one row, as the server expects it. @param {HTMLElement} row @returns {Record<string, any>} */
function tariffRowValue(row) {
  /** Value of one input of the row. @param {string} name @returns {string} */
  const value = (name) => /** @type {HTMLInputElement} */ (row.querySelector(`[data-tariff-${name}]`)).value;
  const days = $$('[data-tariff-day]:checked', row).map((box) => Number(box.dataset.tariffDay));
  return { from: value('from'), to: value('to'), price: value('price'), days };
}

/** Body of the save request. @param {HTMLFormElement} form @returns {Record<string, any>} */
function tariffFormData(form) {
  return { power_price_mode: /** @type {HTMLSelectElement} */ (form.querySelector('[name=power_price_mode]')).value,
    power_windows: $$('[data-tariff-row]', form).map(tariffRowValue),
    ha_price_entity: /** @type {HTMLInputElement} */ (form.querySelector('[name=ha_price_entity]')).value.trim() };
}

/** What counts now, in words. @param {{ mode: string, price_now: number, source: string, error: string|null }} s @returns {string} HTML */
function tariffStatusHtml(s) {
  if (s.mode === 'single') return '';
  const now = `Jetzt gilt: <b>${esc(tariffPriceText(s.price_now))}</b>`;
  const problem = s.error ? `<br><span class="bad-txt">${esc(s.error)}</span>` : '';
  if (s.mode !== 'ha') return now;
  if (s.source === 'base') return `${now} (Strompreis oben, vom Sensor liegt kein aktueller Preis vor)${problem}`;
  return `${now} ${s.source === 'stale' ? '(letzter bekannter Preis des Sensors)' : '(vom Sensor)'}${problem}`;
}

/** Status line, display only. @returns {Promise<void>} */
const tariffRefreshStatus = () => api('GET', 'pv/price').then((s) => {
  const line = $('#tariff-state');
  if (line) line.innerHTML = tariffStatusHtml(s);
}).catch(() => {}); // display only, a failed query leaves the line empty

/** The three settings as stored. @param {Record<string, any>} st @returns {Record<string, any>} */
const tariffStored = (st) => ({ power_price_mode: st.power_price_mode || 'single', power_windows: st.power_windows || [],
  ha_price_entity: st.ha_price_entity || '' });

/** Save the mode, the windows and the sensor; asks if another device changed them. @param {HTMLFormElement} form @param {{ page: any, stored: any }} seen */
async function tariffSave(form, seen) {
  try {
    const now = tariffFormData(form);
    if (!await formChangesList(now, seen, async () => tariffStored(await api('GET', 'settings')), 'Strompreis nach Zeit')) return;
    state.settings = await api('PUT', 'settings', now);
    Object.assign(seen, { page: now, stored: tariffStored(state.settings) });
    toast('Gespeichert');
    await tariffRefreshStatus();
  } catch (e) { fail(e); }
}

/** Test button: read the sensor once with the entered name. @param {HTMLFormElement} form @param {HTMLButtonElement} button */
async function tariffTest(form, button) {
  await withBusy(button, async () => {
    try {
      const r = await api('POST', 'pv/price-test', tariffFormData(form));
      const out = $('#tariff-state'); if (!out) return; // the page was left meanwhile
      out.innerHTML = r.ok ? `<span class="good-txt">✓</span> ${esc(r.name)}: <b>${esc(tariffPriceText(r.price))}</b>`
        : `<span class="bad-txt">${esc(r.error)}</span>`;
    } catch (e) { fail(e); }
  });
}

/** Attaches the form. @returns {void} */
function tariffWireSettings() {
  const form = formEl('#tariff-form');
  if (!form) return;
  const seen = { page: tariffFormData(form), stored: tariffStored(state.settings) };
  tariffShowParts(form);
  tariffRefreshStatus();
  form.querySelector('[name=power_price_mode]').addEventListener('change', () => tariffShowParts(form));
  $('#tariff-add').addEventListener('click', () => {
    if ($$('[data-tariff-row]', form).length < TARIFF_MAX_ROWS) $('#tariff-rows').insertAdjacentHTML('beforeend', tariffRowHtml({}));
  });
  $('#tariff-rows').addEventListener('click', (ev) => {
    const button = /** @type {HTMLElement} */ (ev.target).closest('[data-tariff-remove]');
    if (button) button.closest('[data-tariff-row]').remove();
  });
  $('#tariff-test').addEventListener('click', (ev) => tariffTest(form, /** @type {HTMLButtonElement} */ (ev.target)));
  form.addEventListener('submit', lockedSubmit((ev) => {
    ev.preventDefault();
    return tariffSave(form, seen);
  }));
}
