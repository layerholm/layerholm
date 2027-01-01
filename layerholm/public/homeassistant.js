// Prefix: ha (Home Assistant) – global names in this file are called ha… or HA_… (tools/global-names.mjs checks this)
/* ================= Settings › Spoolman interface ================= */
// Klipper/Moonraker, OctoPrint-Spoolman, OrcaSlicer and others talk to Layerholm like a Spoolman server.

/** Without user management (isAdmin missing) everyone counts as admin @returns {boolean} */
const haViewerIsAdmin = () => isAdmin();

/**
 * List of devices that most recently reported via the Spoolman interface.
 * @param {{ ip: string, what: string, at: string }[]|undefined} clients
 * @returns {string} HTML
 */
function haSmClientsHtml(clients) {
  if (!clients || !clients.length) return '';
  const when = (iso) => fmtDateTime(iso, { withoutYear: true });
  return `<div class="section-title"><span>Zuletzt gemeldet</span></div><div class="card">${clients.map((c) =>
    `<div class="item" data-css="padding:6px 10px"><span class="grow"><code>${esc(c.ip)}</code><div class="line2 small muted">${esc(
      c.what)}</div></span><span class="small muted">${when(c.at)}</span></div>`).join('')}</div>`;
}

/**
 * Form for the Spoolman interface (on/off, allowed addresses, recent accesses).
 * @param {{ enabled: boolean, allow?: string[], clients?: { ip: string, what: string, at: string }[] }} settings
 * @returns {string} HTML
 */
function haSmFormHtml(settings) {
  const address = location.origin;
  return `<form class="card card-pad" id="sm-form">
    <p class="muted small" data-css="margin-top:0">` +
      `Programme mit Spoolman-Anbindung können Layerholm statt eines Spoolman-Servers nutzen: Rollen mit Rest, Farbe und Material anzeigen und den Verbrauch während des ` +
        `Drucks melden. Layerholm zieht ihn von der Rolle ab (gesammelt einmal pro Minute).</p>
    <label class="check" data-css="margin-bottom:8px"><input type="checkbox" name="enabled"${settings.enabled ? ' checked' : ''}> Schnittstelle einschalten</label>
    <div class="form-grid"><label class="field full">Nur diese Geräte <small class="muted">(IP-Adressen, leer = alle im Heimnetz)</small><input name="allow" value="${esc((
      settings.allow || []).join(', '))}" placeholder="z. B. 192.168.178.60, 192.168.178.61" spellcheck="false"></label></div>
    ${haViewerIsAdmin() ? '<div class="btn-row" data-css="margin-top:8px"><button class="btn primary" type="submit">Speichern</button></div>' : ''}
    <div class="section-title"><span>Einrichten</span></div>
    <p class="small" data-css="margin:0 0 4px"><b>Klipper / Moonraker</b> in <code>moonraker.conf</code>: ${termsUncheckedHtml('always')}</p>
    <pre data-css="white-space:pre-wrap;user-select:all">[spoolman]\nserver: ${esc(address)}\nsync_rate: 5</pre>
    <p class="small" data-css="margin:8px 0 4px"><b>OctoPrint</b> (Plugin „Spoolman“), <b>OrcaSlicer</b> (Einstellungen › Spoolman), <b>Home Assistant</b>` +
      ` (Integration „Spoolman“): als Adresse <code>${esc(address)}</code> eintragen.</p>
    <p class="muted small">Die Rollen-Nummer in Klipper (<code>SET_ACTIVE_SPOOL ID=…</code>` +
      `) ist die Nummer der Rolle in Layerholm. Läuft auf demselben Drucker gerade ein Druck, den Layerholm selbst gebucht hat, zieht Layerholm den gemeldeten ` +
        `Verbrauch nicht noch einmal ab. Nur Heimnetz-Adressen haben Zugriff.</p>
    ${haSmClientsHtml(settings.clients)}
  </form>`;
}

/** The Spoolman settings under the names of the fields. @param {Object<string, any>} o @returns {{ enabled: boolean, allow: string }} */
const haSmValues = (o) => ({ enabled: !!o.enabled, allow: (o.allow || []).join(', ') });
/**
 * Saves the Spoolman settings and redraws the section.
 * @param {Event} e form submit
 * @param {HTMLFormElement} form
 * @param {HTMLElement} box section
 * @param {Object<string, any>} seen values as drawn
 * @returns {Promise<void>}
 */
async function haSmSave(e, form, box, seen) {
  e.preventDefault();
  try {
    const saved = await formChangesSave(form, { seen, build: (d) => ({ ...d, enabled: d.enabled === 'on' }),
      load: async () => haSmValues(await api('GET', 'spoolmanapi')), send: async (values) => haSmValues(await api('PUT', 'spoolmanapi', values)) });
    if (!saved) return;
    toast('Gespeichert');
    haSpoolmanSettingsSection(box);
  } catch (err) { fail(err); }
}

/**
 * Load and show section „Spoolman-Schnittstelle“.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function haSpoolmanSettingsSection(box) {
  let settings;
  try { settings = await api('GET', 'spoolmanapi'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  box.innerHTML = haSmFormHtml(settings);
  const form = formEl('#sm-form', box);
  const seen = haSmValues(settings);
  form.addEventListener('submit', lockedSubmit((e) => haSmSave(e, form, box, seen)));
}

/* ================= Settings › Home Assistant ================= */
// Layerholm values as sensors in Home Assistant: via MQTT (device "Layerholm") or directly via the HA connection.
/** @type {Intl.DateTimeFormatOptions} */
const HA_TIME_FORMAT = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' };
const HA_MODES = [['mqtt', 'Über MQTT (empfohlen)'], ['rest', 'Direkt (HA-Token)']];
// The server restarts the connection after saving – wait briefly so the new status is already there
const HA_RELOAD_AFTER_SAVE_MS = 1500;
const HA_SLOT_SENSOR = /ams|fach|slot/i;

/**
 * Types for the Home Assistant connection.
 * @typedef {{ id: string, name: string, entity_id?: string, binary?: boolean, state: any, unit?: string, attrs?: { role?: string } }} HaSensor
 * @typedef {{ enabled: boolean, mode: string, host?: string, port?: number, user?: string, pass_set?: boolean, prefix?: string,
 *   tls?: boolean, interval?: number, rest_ready?: boolean, ha_url?: string,
 *   status?: { ok?: boolean, sensors?: number, at?: string, error?: string } }} HaSettings settings from GET homeassistant
 */

/**
 * Status line of the Home Assistant connection (off, sent, error, starting).
 * @param {HaSettings} settings
 * @returns {string} HTML
 */
function haStatusLine(settings) {
  const status = settings.status || {};
  if (!settings.enabled) return '<span class="muted">Aus.</span>';
  if (status.ok) return `<span class="ok-txt">✓ ${status.sensors} Sensoren gesendet</span> · zuletzt ${new Date(status.at).toLocaleString('de-DE', HA_TIME_FORMAT)}`;
  if (status.ok === false) return `<span class="bad-txt">✗ ${esc(status.error || 'Fehler')}</span>`;
  return '<span class="muted">Startet …</span>';
}

/**
 * Switcher MQTT / direct.
 * @param {string} mode chosen mode
 * @returns {string} HTML
 */
function haModeButtonsHtml(mode) {
  return HA_MODES.map(([key, label]) => `<button type="button" data-hamode="${key}" class="${mode === key ? 'on' : ''}">${label}</button>`).join('');
}

/**
 * Fields for the MQTT broker including setup notes.
 * @param {HaSettings} settings
 * @returns {string} HTML
 */
function haMqttFieldsHtml(settings) {
  return `<div id="ha-mqtt"${settings.mode === 'mqtt' ? '' : ' hidden'}>
      <div class="form-grid">
        <label class="field">Adresse des MQTT-Servers (Broker)<input name="host" value="${esc(settings.host)}" placeholder="192.168.178.50"
          autocomplete="off" spellcheck="false"></label>
        <label class="field">Port <small class="muted">meist 1883</small><input type="number" inputmode="numeric" name="port" value="${esc(settings.port)}"></label>
        <label class="field">Benutzer<input name="user" value="${esc(settings.user)}" autocomplete="off" spellcheck="false"></label>
        <label class="field">Passwort<input type="password" name="pass" placeholder="${settings.pass_set ? 'gespeichert, leer lassen' : ''}" autocomplete="new-password"></label>
        <label class="field">Discovery-Präfix <small class="muted">(meist so lassen)</small><input name="prefix" value="${esc(settings.prefix)}" spellcheck="false"></label>
        <label class="check" data-css="align-self:end"><input type="checkbox" name="tls"${settings.tls ? ' checked' : ''}> verschlüsselt (TLS)</label>
      </div>
      <p class="muted small">MQTT ist ein Meldedienst, über den Geräte Werte austauschen. In Home Assistant: <i>Einstellungen › Apps</i> (früher <i>Add-ons</i>)
        › <b>Mosquitto broker</b> installieren und starten, unter <i>` +
        `Einstellungen › Personen › Benutzer</i> einen Benutzer z. B. „layerholm“ anlegen und hier eintragen. Die Sensoren erscheinen dann unter <i>` +
          `Geräte › MQTT › Layerholm</i>.</p>
      <p class="muted small">Mit TLS verschlüsselt Layerholm die Verbindung, prüft aber das Zertifikat des Servers nicht. Trag deshalb nur einen Server in deinem Heimnetz ein.</p>
    </div>`;
}

/**
 * Notes for the direct connection via the HA token.
 * @param {HaSettings} settings
 * @returns {string} HTML
 */
function haRemainingFieldsHtml(settings) {
  const remainingHint = settings.rest_ready
    ? `Nutzt die Verbindung zu <b>${esc(settings.ha_url)}</b> (Einstellungen › Strom &amp; Steckdosen).`
    : '<span class="warn-txt">Erst unter ' +
      '<a href="#settings?g=power&amp;f=pw-access">Einstellungen › Strom &amp; Steckdosen</a> die Adresse von Home Assistant und einen Zugangsschlüssel (Token) eintragen.</span>';
  return `<div id="ha-rest"${settings.mode === 'rest' ? '' : ' hidden'}>
      <p class="small" data-css="margin-top:0">${remainingHint}</p>
      <p class="muted small">Das geht ohne MQTT-Server. Die Sensoren (sensor.layerholm_…) gehören dann aber
        zu keinem Gerät und fehlen nach einem Neustart von Home Assistant, bis Layerholm das nächste Mal sendet.</p>
    </div>`;
}

/**
 * Form "Home Assistant" with status and buttons.
 * @param {HaSettings} settings
 * @returns {string} HTML
 */
function haFormHtml(settings) {
  return `<form class="card card-pad" id="ha-form">
    <p class="muted small" data-css="margin-top:0">Layerholm meldet Lager, jedes Fach
    ${terms('der Mehrfarb-Einheit')} (Rest in g, Farbe, Material), Druckerstatus mit Fortschritt und Restzeit,
      fällige Wartung, freien Speicher und die NAS-Kopie an Home Assistant, für Dashboards und Automationen (z. B. „Licht rot, wenn Wartung fällig“).</p>
    <label class="check" data-css="margin-bottom:8px"><input type="checkbox" name="enabled"${settings.enabled ? ' checked' : ''}> An Home Assistant senden</label>
    <span class="seg block-seg" data-css="margin:4px 0 10px">${haModeButtonsHtml(settings.mode)}</span>
    <input type="hidden" name="mode" value="${esc(settings.mode)}">
    ${haMqttFieldsHtml(settings)}
    ${haRemainingFieldsHtml(settings)}
    <div class="form-grid"><label class="field">Senden alle … Sekunden<input type="number" inputmode="numeric" min="15" max="3600" name="interval" value="${esc(
      settings.interval)}"></label></div>
    <p class="small" data-css="margin:8px 0">${haStatusLine(settings)}</p>
    ${haViewerIsAdmin()
      ? `<div class="btn-row"><button class="btn primary" type="submit">Speichern</button><button class="btn" type="button" id="ha-test">Verbindung testen</button>` +
        `<button class="btn" type="button" id="ha-prev">Sensoren ansehen</button><button class="btn" type="button" id="ha-card">Statuskarte für HA</button>` +
        `${secretDeleteHtml('mqtt-pass', 'MQTT-Passwort löschen', settings.pass_set)}</div>` : ''}
    <div id="ha-list"></div>
  </form>`;
}

/**
 * MQTT / direct toggle: sets the hidden field and shows the matching fields.
 * @param {HTMLElement} box section
 * @param {HTMLFormElement} form
 * @returns {void}
 */
function haWireModeButtons(box, form) {
  $$('[data-hamode]', box).forEach((button) => button.addEventListener('click', () => {
    const mode = button.dataset.hamode;
    form.mode.value = mode;
    $$('[data-hamode]', box).forEach((x) => x.classList.toggle('on', x === button));
    $('#ha-mqtt', box).hidden = mode !== 'mqtt';
    $('#ha-rest', box).hidden = mode !== 'rest';
  }));
}

/** Form data with checkboxes as booleans. @param {Object<string, any>} d @returns {Object<string, any>} */
const haFields = (d) => ({ ...d, enabled: d.enabled === 'on', tls: d.tls === 'on' });
/** Saves the changed fields of Home Assistant. @param {HTMLFormElement} form @param {Object<string, any>} settings as drawn @returns {() => Promise<boolean>} */
function haSaver(form, settings) {
  const seen = { ...settings };
  formChangesRemember(form); // the mode sits in a hidden field, which only remembers its first value this way
  return () => formChangesSave(form, { seen, build: haFields, load: () => api('GET', 'homeassistant'), send: (values) => api('PUT', 'homeassistant', values) });
}


/**
 * Display of a sensor value as in Home Assistant (binary sensors: "problem"/"OK")
 * @param {HaSensor} sensor
 * @returns {string} HTML
 */
function haSensorValue(sensor) {
  if (sensor.binary) return sensor.state ? 'Problem' : 'OK';
  if (sensor.state == null) return '–';
  const value = typeof sensor.state === 'number' ? fmtNum(sensor.state, Number.isInteger(sensor.state) ? 0 : 1) : esc(sensor.state);
  return `${value}${sensor.unit ? ` ${esc(sensor.unit)}` : ''}`;
}

/** Entity ID of the sensor in Home Assistant. @param {HaSensor} sensor @returns {string} */
const haEntityId = (sensor) => sensor.entity_id || `${sensor.binary ? 'binary_sensor' : 'sensor'}.layerholm_${sensor.id}`;

/**
 * Row of the sensor preview with entity ID and value.
 * @param {HaSensor} sensor
 * @returns {string} HTML
 */
function haSensorRowHtml(sensor) {
  return `<div class="item" data-css="padding:6px 10px"><span class="grow">${esc(sensor.name)}
      <div class="line2 small muted"><code>${esc(haEntityId(sensor))}</code>${sensor.attrs && sensor.attrs.role ? ` · ${esc(
        sensor.attrs.role)}` : ''}</div></span><b>${haSensorValue(sensor)}</b></div>`;
}

/**
 * Shows the sensors that would be sent right now.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function haShowSensors(box) {
  const sensors = await api('GET', 'homeassistant/preview');
  $('#ha-list', box).innerHTML = `<div class="card" data-css="margin-top:10px">${sensors.map(haSensorRowHtml).join('')}</div>`;
}

/** Entity list as YAML for a Lovelace card. @param {HaSensor[]} sensors @returns {string} */
const haYamlEntities = (sensors) => sensors.map((s) => `      - entity: ${haEntityId(s)}\n        name: ${JSON.stringify(s.name)}`).join('\n');

/**
 * Ready-made card for the dashboard: printers first, then maintenance/stock, AMS slots as a separate card
 * @param {HaSensor[]} sensors
 * @returns {string} YAML
 */
function haCardYaml(sensors) {
  const isSlot = (s) => HA_SLOT_SENSOR.test(`${s.id} ${s.name}`);
  const mainSensors = sensors.filter((s) => !isSlot(s));
  const slotSensors = sensors.filter(isSlot);
  const slotCard = slotSensors.length ? `\n  - type: glance\n    title: ${terms('Mehrfarb-Einheit')}\n    columns: 4\n    entities:\n${haYamlEntities(slotSensors)}` : '';
  return `type: vertical-stack\ncards:\n  - type: entities\n    title: Layerholm\n    entities:\n${haYamlEntities(mainSensors)}${slotCard}\n`;
}

/**
 * Shows the ready-made status card to copy.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function haShowCard(box) {
  const yaml = haCardYaml(await api('GET', 'homeassistant/preview'));
  $('#ha-list', box).innerHTML = `<div class="card card-pad" data-css="margin-top:10px"><p class="small" data-css="margin-top:0">` +
    `In Home Assistant: Dashboard › Bearbeiten › <b>Karte hinzufügen</b> › unten <b>Manuell</b> › diesen Text einfügen.</p>
      <pre data-css="white-space:pre;overflow:auto;max-height:320px;user-select:all">${esc(yaml)}</pre>
      <button type="button" class="btn sm" id="ha-card-copy">Kopieren</button></div>`;
  // clipboard blocked: the text is selectable in the box
  $('#ha-card-copy', box).addEventListener('click', () => navigator.clipboard.writeText(yaml).then(() => toast('Kopiert')).catch(() => toast('Text markieren und kopieren')));
}

/** Test saves first so the server checks with the values just entered @param {() => Promise<boolean>} save @returns {Promise<string|false>} the result */
const haTestConnection = async (save) => await save() && (await api('POST', 'homeassistant/test')).message;

/**
 * Attaches saving, test, sensor preview and status card.
 * @param {HTMLElement} box section
 * @param {HTMLFormElement} form
 * @returns {void}
 */
function haWireButtons(box, form, settings) {
  const save = haSaver(form, settings);
  form.addEventListener('submit', lockedSubmit(async (e) => {
    e.preventDefault();
    try {
      if (!await save()) return;
      toast('Gespeichert');
      setTimeout(() => haSettingsSection(box), HA_RELOAD_AFTER_SAVE_MS);
    } catch (err) { fail(err); }
  }));
  const testButton = buttonEl('#ha-test', box);
  testButton?.addEventListener('click', () => tresRun(testButton, () => haTestConnection(save)));
  /** @type {Array<[string, () => Promise<void>]>} [button, action] */
  const actions = [['#ha-prev', () => haShowSensors(box)], ['#ha-card', () => haShowCard(box)]];
  for (const [selector, action] of actions) {
    const button = buttonEl(selector, box);
    if (button) button.addEventListener('click', () => withBusy(button, action));
  }
}

/**
 * Load and show section „Home Assistant“.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function haSettingsSection(box) {
  let settings;
  try { settings = await api('GET', 'homeassistant'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  box.innerHTML = haFormHtml(settings);
  const form = formEl('#ha-form', box);
  haWireModeButtons(box, form);
  haWireButtons(box, form, settings);
  secretDeleteWire(box, 'mqtt-pass', async () => { // the stored details, not the unsaved ones of the form; "-" deletes the password
    const { enabled, mode, host, port, tls, user, prefix, interval } = await api('GET', 'homeassistant'); // as it is now, not as drawn
    await api('PUT', 'homeassistant', { enabled, mode, host, port, tls, user, prefix, interval, pass: '-' });
    await haSettingsSection(box);
  });
}
