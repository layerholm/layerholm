'use strict';
/* Layerholm – humidity (humidity page): humidity sensors (Home Assistant) per storage location and drying box. */
// Prefix: humidity – global names in this file are called humidity… or HUMIDITY_… (tools/global-names.mjs checks this)

/* ================= Humidity ================= */
// Rule of thumb: mark filament yellow from 40 % humidity, even without an own limit
const HUMIDITY_RH_WARN = 40;
// Minimum height of a bar (in %), so that very dry days stay visible too
const HUMIDITY_RH_BAR_MIN = 4;

/**
 * Traffic-light color of the reading: red above the own limit, yellow above 40 %.
 * @param {WbHumiditySensor} sensor
 * @returns {string} CSS color
 */
function humidityColor(sensor) {
  if (sensor.rh == null) return 'var(--muted)';
  if (sensor.max_rh != null && sensor.rh > sensor.max_rh) return CALIB_COLOR_BAD;
  return sensor.rh > HUMIDITY_RH_WARN ? CALIB_COLOR_WARN : CALIB_COLOR_GOOD;
}

/**
 * Bars of the daily averages of the last 14 days.
 * @param {WbHumiditySensor} sensor
 * @returns {string} HTML
 */
function humidityWeekHtml(sensor) {
  if (!sensor.week || !sensor.week.length) return '';
  /** Column of one day (red above the sensor's limit). */
  const bar = (w) => {
    const color = sensor.max_rh != null && w.max > sensor.max_rh ? CALIB_COLOR_BAD : 'var(--accent)';
    return `<i title="${fmtDate(w.day)}: Ø ${w.rh} %, max ${w.max} %" data-css="flex:1;background:${cssCol(color)};height:${Math.max(HUMIDITY_RH_BAR_MIN, Math.min(100,
      w.rh))}%;border-radius:3px 3px 0 0;opacity:.85"></i>`;
  };
  return `<div data-css="display:flex;gap:3px;align-items:flex-end;height:46px;margin-top:8px" title="Tagesmittel der letzten 14 Tage">${sensor.week.map(bar).join(
    '')}</div><div class="small muted">Tagesmittel, letzte 14 Tage</div>`;
}

/**
 * Card per hygrometer with value, limit and trend.
 * @param {WbHumiditySensor} sensor
 * @returns {string} HTML
 */
function humiditySensorHtml(sensor) {
  const value = sensor.rh != null ? fmtPct(fmtNum(sensor.rh, 0)) : '–';
  const temperature = sensor.temp != null ? `${fmtNum(sensor.temp, 1)} °C · ` : '';
  const limit = sensor.max_rh != null ? `Grenze ${fmtPct(fmtNum(sensor.max_rh, 0))}` : 'ohne Grenze';
  const time = sensor.at ? ` · ${new Date(sensor.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : '';
  const error = sensor.error ? `<div class="small bad-txt">${esc(sensor.error)}</div>` : '';
  return `<div class="card card-pad" data-hloc="${esc(sensor.location)}" data-css="margin-bottom:10px"><div class="row" data-css="gap:10px;align-items:center">
        <span data-css="font-size:2rem;font-weight:800;color:${cssCol(humidityColor(sensor))}">${value}</span>
        <span class="grow"><b>${esc(sensor.location)}</b><div class="small muted">${temperature}${limit} · <code>${esc(sensor.entity)}</code>${time}</div>${error}</span></div>
        ${humidityWeekHtml(sensor)}</div>`;
}

/**
 * Form: assign a hygrometer to a storage location (admin only).
 * @param {StorageLocation[]} locations
 * @returns {string} HTML
 */
function humidityFormHtml(locations) {
  return `<div class="section-title"><span>Hygrometer zuordnen</span></div><form class="card card-pad" id="hum-form"><div class="form-grid">
        <label class="field">Lagerort<select name="location">${locations.map((l) => `<option>${esc(l.name)}</option>`).join('')}</select></label>
        <label class="field">Sensor in Home Assistant<input name="entity" placeholder="sensor.trockenbox_humidity" spellcheck="false"></label>
        <label class="field">Meldung ab (% Luftfeuchte)<input name="max_rh" inputmode="numeric" placeholder="z. B. 30"></label></div>
        <p class="muted small" data-css="margin:6px 0">Du kannst jedes Hygrometer nehmen, das Home Assistant kennt (Zigbee, Bluetooth, Xiaomi, SwitchBot …). Die App fragt alle 10
          Minuten nach. Sensor leer lassen = Zuordnung entfernen. Filament mag es trocken: PLA/PETG unter 40 %, Nylon/TPU unter 20–30 %.</p>
        <div class="btn-row"><button class="btn primary" type="submit">Speichern</button><button class="btn" type="button" id="hum-now">↻ Jetzt abfragen</button></div></form>`;
}

/**
 * Whole page humidity.
 * @param {{ ha_ready: boolean, sensors: WbHumiditySensor[], locations: StorageLocation[] }} humidity
 * @param {boolean} admin
 * @returns {string} HTML
 */
function humidityPageHtml(humidity, admin) {
  const haHint = humidity.ha_ready
    ? '' : `<div class="notice warn">Home Assistant ist noch nicht verbunden. Adresse und Zugangs-Token ${byRole('trägst du', 'trägt ein Admin')} unter
      <a href="#settings?g=power&amp;f=pw-access">Einstellungen › Strom &amp; Steckdosen › Zugänge</a> ein.</div>`;
  const sensors = humidity.sensors.length ? humidity.sensors.map(humiditySensorHtml).join('') : '<div class="empty">Noch kein Hygrometer zugeordnet.</div>';
  return `${haHint}
    ${sensors}
    ${admin ? humidityFormHtml(humidity.locations) : ''}`;
}

/** The fields show the sensor of the chosen location, so saving unchanged keeps it (an empty field removes it). @param {WbHumiditySensor[]} sensors */
function humidityWireStored(sensors) {
  const form = /** @type {HTMLFormElement|null} */ ($('#hum-form'));
  if (!form) return;
  /** Fill both fields for the chosen location. */
  const show = () => {
    const stored = sensors.find((s) => s.location === form.location.value);
    form.entity.value = stored?.entity || '';
    form.max_rh.value = stored?.max_rh ?? '';
  };
  form.location.addEventListener('change', show);
  show();
}
/** Sensor and limit of a location as one comparable value. @param {string} entity @param {any} limit @returns {string[]} */
const humidityPair = (entity, limit) => [String(entity || '').trim(), limit === null || limit === undefined || limit === '' ? '' : String(Number(limit))];
/** Saves the assignment; asks first if another device changed it meanwhile. @param {HTMLFormElement} form @param {WbHumiditySensor[]} sensors */
async function humiditySave(form, sensors) {
  const body = Object.fromEntries(new FormData(form));
  /** Sensor of the chosen location in a list. @param {WbHumiditySensor[]} list @returns {string[]} */
  const of = (list) => { const s = list.find((x) => x.location === body.location); return humidityPair(s?.entity || '', s?.max_rh); };
  const seen = of(sensors);
  /** The value as the server holds it now. @returns {Promise<string[]>} */
  const load = async () => of((await api('GET', 'humidity')).sensors);
  const typed = humidityPair(String(body.entity), String(body.max_rh).replace(',', '.'));
  if (!await formChangesList(typed, { page: seen, stored: seen }, load, `Hygrometer für ${body.location}`)) return;
  await api('PUT', 'humidity/sensors', body);
  toast('Gespeichert');
  renderHumidity();
}
/** Page humidity in the stock. @returns {Promise<void>} */
async function renderHumidity() {
  routerSetTitle('Luftfeuchte im Lager');
  const humidity = await calibLoadPage(() => api('GET', 'humidity'));
  if (!humidity) return;
  const admin = isAdmin();
  view.innerHTML = humidityPageHtml(humidity, admin);
  humidityWireStored(humidity.sensors);
  $('#hum-form')?.addEventListener('submit', lockedSubmit(async (e) => {
    e.preventDefault();
    try { await humiditySave(/** @type {HTMLFormElement} */ (e.target), humidity.sensors); } catch (err) { fail(err); }
  }));
  $('#hum-now')?.addEventListener('click', lockedClick(async () => {
    try {
      await api('POST', 'humidity/refresh');
      renderHumidity();
    } catch (e) { fail(e); }
  }));
}
ROUTES.humidity = renderHumidity;
