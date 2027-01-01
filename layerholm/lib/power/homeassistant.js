// Home Assistant: Layerholm values as sensors (storage, AMS slots, printers, maintenance, storage space, NAS copy).
// Two ways (Settings › Home Assistant):
//  - mqtt: via the MQTT broker (e.g. Mosquitto add-on) with MQTT discovery - the sensors appear as a device
//          "Layerholm", can be renamed and survive a restart of Home Assistant.
//  - rest: directly via the already stored Home Assistant connection (address + token); without broker,
//          but without a device and only back after the next send when Home Assistant restarts.
// The MQTT password stays in the container and never goes back to the browser.

/** Entity ID of a sensor in Home Assistant. @param {Record<string, any>} sensor @param {string} base start ('layerholm') @returns {string} e.g. sensor.layerholm_... */
const haEntityId = (sensor, base) => `${sensor.binary ? 'binary_sensor' : 'sensor'}.${base}_${sensor.id}`;
import { strictNumber } from '../core/input-values.js';
import net from 'node:net';
import { errorText, fetchExplained, jsonExplained, brokenAddress } from '../util/util.js';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { haConnection } from './ha-connection.js';
import { isOn } from '../core/features.js';
import { mqttString, packet, publishPacket, subscribePacket, readRemainingLength } from '../printers/mqtt-packets.js';
import { settingSet, settingDelete } from '../core/setting-save.js';
import { plainError } from '../util/plain-error.js';

// ---------- small MQTT 3.1.1 client (only what we need: connect, publish, subscribe; packets: lib/printers/mqtt-packets.js) ----------
const KEEPALIVE = 60;
const RETRY_START_MS = 5000;
const RETRY_MAX_MS = 300000;
const MQTT_PINGREQ = Buffer.from([0xc0, 0]); // keeps the connection open
/** DISCONNECT packet: log off cleanly so the broker does not send the "last will" */
const MQTT_DISCONNECT = Buffer.from([0xe0, 0]);
/** Packet types (upper 4 bits of the first byte) */
const MQTT_TYPE_CONNACK = 2, MQTT_TYPE_PUBLISH = 3;
/** Default ports of the broker without or with TLS */
const MQTT_PORT = 1883, MQTTS_PORT = 8883;
/** Send ping this many seconds before KEEPALIVE expires */
const PING_MARGIN_S = 10;
/** Milliseconds per second */
const MS_PER_S = 1000;
/** Time limit for connecting to the broker and per REST request (ms) */
const CONNECT_TIMEOUT_MS = 10000;
/** Time limit for the connection test via REST (ms) */
const TEST_TIMEOUT_MS = 8000;
/** Send interval in seconds: default, smallest, largest value */
const DEFAULT_INTERVAL_S = 60, MIN_INTERVAL_S = 15, MAX_INTERVAL_S = 3600;
/** "Send now" waits this long so that several bookings in a row send only once (ms) */
const SOON_DELAY_MS = 3000;
/** First start shortly after the server start (ms) */
const START_DELAY_MS = 15000;
/** Check this often whether sending was switched on or off (ms) */
const FEATURE_CHECK_MS = 30000;

/**
 * CONNECT packet (MQTT 3.1.1, clean session, optionally with "last will" and login).
 * @param {{ clientId: string, user?: string, pass?: string, willTopic?: string|null, willMsg?: string }} options
 * @returns {Buffer}
 */
function connectPacket({ clientId, user, pass, willTopic, willMsg }) {
  let flags = 0x02; // clean session
  if (willTopic) flags |= 0x04 | 0x20; // Will, retained
  if (user) flags |= 0x80;
  if (user && pass) flags |= 0x40;
  const parts = [mqttString('MQTT'), Buffer.from([4, flags, 0, KEEPALIVE]), mqttString(clientId)];
  if (willTopic) parts.push(mqttString(willTopic), mqttString(willMsg));
  if (user) parts.push(mqttString(user));
  if (user && pass) parts.push(mqttString(pass));
  return packet(0x10, Buffer.concat(parts));
}
/** Plain text for the rejection codes in CONNACK */
const CONNACK_TXT = {
  1: 'Broker kennt diese MQTT-Version nicht', 2: 'Client-Kennung abgelehnt', 3: 'Broker nicht bereit', 4: 'Benutzer oder Passwort falsch',
  5: 'Nicht berechtigt: Benutzer im Broker freigeben',
};

/**
 * Read packets from the data stream; incomplete remainders are buffered until the next chunk.
 * Invalid length field or too large packet (foreign broker): onError, instead of letting the buffer grow.
 * @param {(type: number, body: Buffer) => void} onPacket
 * @param {(err: unknown) => void} onError
 * @returns {(chunk: Buffer) => void} handler for "data"
 */
function reader(onPacket, onError) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      let header;
      try { header = readRemainingLength(buf); } catch (err) { onError(err); return; }
      if (!header) return;
      const { len, start } = header;
      if (buf.length < start + len) return;
      const type = buf[0] >> 4, body = buf.subarray(start, start + len);
      buf = buf.subarray(start + len);
      onPacket(type, body);
    }
  };
}

/**
 * @typedef {object} MqttConfig connection to the broker (from cfg())
 * @property {string} host
 * @property {number} port
 * @property {boolean} tls
 * @property {string} user
 * @property {string} pass
 * @property {string} base base topic and entity start ('layerholm')
 * @property {string} prefix discovery prefix
 */

/**
 * Error text for a socket error when connecting to the broker.
 * @param {MqttConfig} c connection
 * @param {NodeJS.ErrnoException} e error
 * @returns {string}
 */
const brokerErrorText = (c, e) => (e.code === 'ECONNREFUSED' ? `Broker ${c.host}:${c.port} lehnt die Verbindung ab. Läuft Mosquitto? Port richtig?`
  : e.code === 'ENOTFOUND' ? `Broker-Adresse ${c.host} unbekannt`
  : ['EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'EAI_AGAIN'].includes(e.code || '') ? `Broker ${c.host}:${c.port} nicht erreichbar`
  : e.code === 'ECONNRESET' || e.code === 'EPIPE' ? `Broker ${c.host}:${c.port} hat die Verbindung beendet`
  : `Broker ${c.host}:${c.port}: keine Verbindung${c.tls ? ', stimmt die Einstellung für die Verschlüsselung?' : ''} (${e.code || e.message})`);

/**
 * Connect to the broker.
 * @param {MqttConfig} c
 * @param {{ onPublish?: ((topic: string, msg: string) => void)|null, will?: boolean }} [options] will: set "offline" as last will
 * @returns {Promise<import('node:net').Socket>} socket after a successful CONNACK
 */
function mqttConnect(c, { onPublish = null, will = true } = {}) {
  return new Promise((resolve, reject) => {
    const connectOptions = { host: c.host, port: c.port, timeout: CONNECT_TIMEOUT_MS };
    const s = c.tls ? tls.connect({ ...connectOptions, rejectUnauthorized: false }) : net.connect(connectOptions);
    let done = false;
    /** End the connection with an error (only the first time counts). @param {string} msg error text */
    const fail = (msg) => { if (!done) { done = true; reject(new Error(msg)); } try { s.destroy(); } catch { /* socket already closed - nothing to do */ } };
    s.on(c.tls ? 'secureConnect' : 'connect', () => s.write(connectPacket({
      clientId: `layerholm-${crypto.randomBytes(3).toString('hex')}`, user: c.user, pass: c.pass,
      willTopic: will ? `${c.base}/status` : null, willMsg: 'offline',
    })));
    s.on('data', reader((type, body) => {
      if (type === MQTT_TYPE_CONNACK) {
        if (body[1] !== 0) return fail(CONNACK_TXT[body[1]] || `Broker lehnt ab (Code ${body[1]})`);
        if (!done) { done = true; s.setTimeout(0); resolve(s); }
      } else if (type === MQTT_TYPE_PUBLISH && onPublish) { // QoS 0: topic, then content
        const topicLength = body.readUInt16BE(0);
        onPublish(body.subarray(2, 2 + topicLength).toString('utf8'), body.subarray(2 + topicLength).toString('utf8'));
      }
    }, (err) => fail(`Broker ${c.host}:${c.port}: ${errorText(err)}`)));
    s.on('timeout', () => fail(`Broker ${c.host}:${c.port} antwortet nicht`));
    s.on('error', (/** @type {NodeJS.ErrnoException} */ e) => fail(brokerErrorText(c, e)));
    s.on('close', () => fail('Verbindung zum Broker beendet'));
  });
}

/** Identifier for sensor IDs: lowercase, umlauts spelled out, otherwise only a-z, 0-9 and _. @param {unknown} s @returns {string} */
const slug = (s) => String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/**
 * Read and write the "Home Assistant" setting (table settings).
 * @param {{ db: import('../core/types.js').Db, getSettings: () => Record<string, any> }} deps
 */
function createHaSettings({ db, getSettings }) {
  /**
   * Save setting.
   * @param {string} key key
   * @param {unknown} value value (as JSON)
   */
  const setKey = (key, value) => settingSet(db, key, value);
  /**
   * Current setting including password and Home Assistant connection (only for the server).
   * @returns setting: enabled, configured, mode, host, port, tls, user, prefix, base, interval, pass, haUrl, haToken
   */
  const cfg = () => {
    const settings = getSettings();
    const stored = settings.ha_export && typeof settings.ha_export === 'object' ? settings.ha_export : {};
    // only if "Home Assistant" is also on under Settings › Features
    const featureOn = isOn(settings, 'homeassistant');
    return { enabled: !!stored.enabled && featureOn, configured: !!stored.enabled, mode: stored.mode === 'rest' ? 'rest' : 'mqtt', host: stored.host || '',
      port: Number(stored.port) > 0 ? Number(stored.port) : (stored.tls ? MQTTS_PORT : MQTT_PORT),
      tls: !!stored.tls, user: stored.user || '', prefix: stored.prefix || 'homeassistant', base: 'layerholm',
      interval: Math.min(MAX_INTERVAL_S, Math.max(MIN_INTERVAL_S, Number(stored.interval) || DEFAULT_INTERVAL_S)),
      pass: typeof settings.ha_mqtt_pass === 'string' ? settings.ha_mqtt_pass : '',
      haUrl: haConnection(settings).url, haToken: haConnection(settings).token };
  };
  return { setKey, cfg };
}

/**
 * Details of a sensor that Home Assistant gets equally via MQTT (discovery) and REST (attributes) - only those set.
 * @param {Record<string, any>} sensor sensor from collect()
 * @returns {Record<string, any>} unit_of_measurement, icon, device_class, state_class
 */
const sensorDetails = (sensor) => ({
  ...(sensor.unit ? { unit_of_measurement: sensor.unit } : {}), ...(sensor.icon ? { icon: sensor.icon } : {}),
  ...(sensor.device_class ? { device_class: sensor.device_class } : {}), ...(sensor.state_class ? { state_class: sensor.state_class } : {}),
});

/**
 * Describe sensors for MQTT: discovery message and state as text.
 * @param {string} version Layerholm version for the device info ('' = without)
 */
function createHaSensorText(version) {
  // ---------- describe sensors ----------
  // collect() returns [{ id, name, state, unit?, icon?, device_class?, state_class?, attrs?, binary? }]
  /**
   * Discovery message of a sensor (topic and JSON content).
   * @param {Record<string, any>} c setting
   * @param {Record<string, any>} sensor sensor from collect()
   * @returns {{ topic: string, payload: string }}
   */
  function discovery(c, sensor) {
    const kind = sensor.binary ? 'binary_sensor' : 'sensor';
    const configMessage = {
      name: sensor.name, unique_id: `${c.base}_${sensor.id}`,
      default_entity_id: `${kind}.${c.base}_${sensor.id}`, object_id: `${c.base}_${sensor.id}`, // newer Home Assistant reads the first, older the second
      state_topic: `${c.base}/${sensor.id}/state`, json_attributes_topic: `${c.base}/${sensor.id}/attr`,
      availability_topic: `${c.base}/status`,
      ...sensorDetails(sensor),
      ...(sensor.binary ? { payload_on: 'ON', payload_off: 'OFF' } : {}),
      device: { identifiers: [c.base], name: 'Layerholm', manufacturer: 'Layerholm', model: 'Filament- und Druckverwaltung',
        ...(version ? { sw_version: version } : {}) },
    };
    return { topic: `${c.prefix}/${kind}/${c.base}/${sensor.id}/config`, payload: JSON.stringify(configMessage) };
  }
  /** State as MQTT text (None = unknown). @param {Record<string, any>} sensor @returns {string} */
  const stateText = (sensor) => (sensor.binary ? (sensor.state ? 'ON' : 'OFF') : sensor.state == null ? 'None' : String(sensor.state)); // None = unknown
  return { discovery, stateText };
}

/**
 * Connection test (REST or broker), independent of the running send.
 * @param {{ HttpError: import('../core/types.js').HttpErrorClass, collect: () => object[], cfg: ReturnType<typeof createHaSettings>['cfg'] }} deps
 */
function createHaConnectionTest({ HttpError, collect, cfg }) {
  /**
   * Check the REST connection (without disturbing live operation).
   * @param {Record<string, any>} c setting
   * @returns {Promise<{ ok: boolean, message: string }>}
   */
  async function testRest(c) {
    if (!(c.haUrl && c.haToken)) throw new HttpError(400, 'Erst unter Einstellungen › Strom & Steckdosen die Home-Assistant-Adresse und den Token eintragen');
    try {
      const r = await fetchExplained('Home Assistant', `${c.haUrl}/api/`, {
        headers: { Authorization: `Bearer ${c.haToken}` }, signal: AbortSignal.timeout(TEST_TIMEOUT_MS), redirect: 'error' });
      if (!r.ok) throw new Error(r.status === 401 ? 'Token abgelehnt' : `HTTP ${r.status}`);
      if ((await jsonExplained('Home Assistant', r))?.message !== 'API running.') throw new Error('Unter der Adresse antwortet kein Home Assistant');
      return { ok: true, message: `Home Assistant erreichbar. Die App sendet ${collect().length} Sensoren (sensor.${c.base}_…).` };
    } catch (e) { throw new HttpError(400, e.message.startsWith('Home Assistant') ? e.message : `Home Assistant: ${e.message}`); }
  }
  /** Check the connection (REST or broker), without disturbing live operation. @returns {Promise<{ ok: boolean, message: string }>} */
  async function test() {
    const c = cfg();
    if (c.mode === 'rest') return testRest(c);
    if (!c.host) throw new HttpError(400, 'Adresse des MQTT-Brokers eintragen');
    try {
      const s = await mqttConnect(c, { will: false });
      try { s.write(MQTT_DISCONNECT); s.end(); } catch { /* socket already closed - nothing to do */ }
      return { ok: true, message: `Mit dem Broker ${c.host}:${c.port} verbunden. ${collect().length} Sensoren erscheinen als Gerät „Layerholm“.` };
    } catch (e) { throw new HttpError(400, e.message); }
  }
  return { test };
}


/** Request for POST /api/states/<entity>. @param {string} token @param {object} body @returns {RequestInit} */
function statePost(token, body) {
  return { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS), redirect: 'error' };
}

/**
 * Send Layerholm values to Home Assistant (MQTT discovery or REST).
 * @param {{ db: import('../core/types.js').Db, getSettings: () => Record<string, any>, HttpError: import('../core/types.js').HttpErrorClass,
 *   collect: () => object[], version?: string }} deps collect: current sensors
 * @returns {{ publicConfig: () => object, save: (body: object) => object, test: () => Promise<{ ok: boolean, message: string }>,
 *   restart: () => void, stop: () => void, soon: () => void, slug: (s: unknown) => string,
 *   entityId: (sensor: Record<string, any>) => string }}
 */
export function createHomeAssistant({ db, getSettings, HttpError, collect, version = '' }) {
  const { setKey, cfg } = createHaSettings({ db, getSettings });
  const { discovery, stateText } = createHaSensorText(version);
  const { test } = createHaConnectionTest({ HttpError, collect, cfg });
  let status = { ok: null, at: null, error: /** @type {string|null} */ (null), sensors: 0 };
  /** Setting for the browser (without password and token) including status. @returns {object} */
  const publicConfig = () => {
    const c = cfg();
    return { enabled: c.configured, mode: c.mode, host: c.host, port: c.port, tls: c.tls, user: c.user, prefix: c.prefix, interval: c.interval,
      pass_set: !!c.pass, rest_ready: !!(c.haUrl && c.haToken), ha_url: c.haUrl, entity_basis: c.base, status };
  };
  /**
   * Check and save the setting from the form, then restart. Password "-" deletes it, empty leaves it unchanged.
   * @param {import('../core/types.js').JsonBody} body form
   * @returns {object} new setting (like publicConfig)
   */
  function save(body) {
    const c = cfg(), sent = { enabled: c.configured, tls: c.tls, mode: c.mode, ...body };
    const mode = sent.mode === 'rest' ? 'rest' : 'mqtt';
    const host = String(body.host ?? c.host).trim();
    if (brokenAddress(host, c.host) || (host && !/^[\w.\-:[\]]{1,253}$/.test(host))) throw new HttpError(400, 'Broker-Adresse ungültig (Beispiel: homeassistant.local)');
    const port = strictNumber(body.port ?? c.port, 'Port', { whole: true }) ?? null;
    if (port !== null && (port < 1 || port > 65535)) throw new HttpError(400, 'Port 1 bis 65535');
    const user = String(body.user ?? c.user).trim();
    if (user && !/^[\w.@-]{1,64}$/.test(user)) throw new HttpError(400, 'Benutzername ungültig');
    const prefix = String(body.prefix ?? c.prefix).trim() || 'homeassistant';
    if (!/^[\w-]{1,40}$/.test(prefix)) throw new HttpError(400, 'Discovery-Präfix ungültig (meist „homeassistant“)');
    const interval = strictNumber(body.interval ?? c.interval, 'Senden alle (Sekunden)', { whole: true }) ?? DEFAULT_INTERVAL_S;
    if (interval < MIN_INTERVAL_S || interval > MAX_INTERVAL_S) throw new HttpError(400, 'Senden alle 15 bis 3600 Sekunden');
    if (sent.enabled && mode === 'mqtt' && !host) throw new HttpError(400, 'Adresse des MQTT-Brokers eintragen');
    if (sent.enabled && mode === 'rest' && !(c.haUrl && c.haToken)) {
      throw new HttpError(400, 'Erst unter Einstellungen › Strom & Steckdosen die Home-Assistant-Adresse und den Token eintragen');
    }
    setKey('ha_export', { enabled: !!sent.enabled, mode, host, port, tls: !!sent.tls, user, prefix, interval });
    if (typeof body.pass === 'string' && body.pass) {
      if (body.pass === '-') settingDelete(db, 'ha_mqtt_pass');
      else setKey('ha_mqtt_pass', body.pass);
    }
    restart();
    return publicConfig();
  }


  // ---------- MQTT operation ----------
  /** @type {any} */ let socket = null, ping = null, timer = null, retry = null, firstStart = null, lastSent = new Map(), stopped = true, backoff = RETRY_START_MS, generation = 0;
  /** Stop sending: timers off, report "offline", log off cleanly. */
  function stop() {
    stopped = true; generation += 1;
    clearInterval(ping); clearInterval(timer); clearTimeout(retry); clearTimeout(firstStart);
    if (socket) {
      try { socket.write(publishPacket(`${cfg().base}/status`, 'offline', true)); socket.write(MQTT_DISCONNECT); socket.end(); } catch { /* socket already closed */ }
    }
    socket = null;
  }
  /**
   * Register all sensors and delete vanished ones (e.g. AMS removed) in Home Assistant.
   * @param {Record<string, any>} c setting
   * @param {Record<string, any>[]} list sensors
   */
  function sendDiscovery(c, list) {
    const known = new Set(Array.isArray(getSettings().ha_export_ids) ? getSettings().ha_export_ids : []);
    const now = new Set(list.map((sensor) => `${sensor.binary ? 'b' : 's'}:${sensor.id}`));
    for (const sensor of list) { const d = discovery(c, sensor); socket.write(publishPacket(d.topic, d.payload, true)); }
    // delete vanished sensors (e.g. AMS removed) in Home Assistant
    for (const key of known) {
      if (now.has(key)) continue;
      const [kindLetter, id] = [key.slice(0, 1), key.slice(2)];
      socket.write(publishPacket(`${c.prefix}/${kindLetter === 'b' ? 'binary_sensor' : 'sensor'}/${c.base}/${id}/config`, '', true));
    }
    setKey('ha_export_ids', [...now]);
    lastSent = new Map();
  }
  /**
   * Send states and attributes - only changed ones, unless force.
   * @param {Record<string, any>} c setting
   * @param {Record<string, any>[]} list sensors
   * @param {boolean} [force] send all
   */
  function sendStates(c, list, force = false) {
    for (const sensor of list) {
      const state = stateText(sensor), attrs = JSON.stringify(sensor.attrs || {});
      const prev = lastSent.get(sensor.id);
      if (!force && prev && prev.st === state && prev.at === attrs) continue;
      socket.write(publishPacket(`${c.base}/${sensor.id}/state`, state, true));
      socket.write(publishPacket(`${c.base}/${sensor.id}/attr`, attrs, true));
      lastSent.set(sensor.id, { st: state, at: attrs });
    }
  }
  /**
   * Home Assistant restarted (reports "online") → register sensors again.
   * @param {Record<string, any>} c setting
   * @param {string} topic topic
   * @param {string} msg content
   */
  function onBrokerMessage(c, topic, msg) {
    if (topic !== `${c.prefix}/status` || msg !== 'online') return;
    try { const sensors = collect(); sendDiscovery(c, sensors); sendStates(c, sensors, true); } catch (e) { console.error('Home Assistant:', errorText(e)); }
  }
  /**
   * Connection to the broker lost → try again later (unless deliberately replaced or stopped).
   * @param {import('node:net').Socket} s lost connection
   */
  function onBrokerClose(s) {
    if (socket !== s) return; // old connection (deliberately replaced)
    socket = null; clearInterval(ping); clearInterval(timer);
    if (stopped) return;
    status = { ...status, ok: false, error: 'Verbindung zum Broker getrennt, neuer Versuch' };
    retry = setTimeout(() => startMqtt(cfg()), backoff);
  }
  /** Regularly: register new sensors (count changed) and send changed values. */
  function refreshStates() {
    try {
      const sensors = collect();
      if (sensors.length !== status.sensors) sendDiscovery(cfg(), sensors);
      sendStates(cfg(), sensors);
      status = { ok: true, at: new Date().toISOString(), error: null, sensors: sensors.length };
    } catch (e) { status = { ...status, ok: false, error: plainError(e.message) }; }
  }
  /**
   * Start MQTT operation: connect, report online, register sensors, ping and clock; on error retry with a growing pause.
   * @param {ReturnType<typeof cfg>} c setting
   * @returns {Promise<void>}
   */
  async function startMqtt(c) {
    const attempt = generation;
    try { const s = await mqttConnect(c, { onPublish: (topic, msg) => onBrokerMessage(c, topic, msg) });
      if (attempt !== generation) { s.destroy(); return; }
      socket = s; backoff = RETRY_START_MS;
      s.on('close', () => onBrokerClose(s));
      s.on('error', () => { /* close follows and takes care of the new attempt */ });
      s.write(publishPacket(`${c.base}/status`, 'online', true));
      s.write(subscribePacket(1, `${c.prefix}/status`));
      const list = collect();
      sendDiscovery(c, list);
      sendStates(c, list, true);
      status = { ok: true, at: new Date().toISOString(), error: null, sensors: list.length };
      ping = setInterval(() => { try { s.write(MQTT_PINGREQ); } catch { /* socket is closing - close cleans up */ } }, (KEEPALIVE - PING_MARGIN_S) * MS_PER_S);
      timer = setInterval(refreshStates, c.interval * MS_PER_S);
    } catch (e) {
      if (attempt !== generation) return; status = { ok: false, at: new Date().toISOString(), error: plainError(e.message), sensors: 0 };
      if (!stopped) { retry = setTimeout(() => startMqtt(cfg()), backoff); backoff = Math.min(backoff * 2, RETRY_MAX_MS); }
    }
  }

  // ---------- REST operation (POST /api/states/<entity>) ----------
  /** Attributes of a sensor for the REST interface. @param {Record<string, any>} sensor @returns {Record<string, any>} */
  const restAttributes = (sensor) => ({
    friendly_name: `Layerholm ${sensor.name}`, ...sensorDetails(sensor), ...(sensor.attrs || {}),
  });
  /**
   * Send changed sensors to Home Assistant via REST.
   * @param {Record<string, any>} c setting
   * @param {Record<string, any>[]} list sensors
   * @returns {Promise<number>} number of values sent
   */
  async function restPush(c, list) {
    let n = 0;
    for (const sensor of list) {
      const entity = haEntityId(sensor, c.base);
      const state = sensor.binary ? (sensor.state ? 'on' : 'off') : sensor.state == null ? 'unknown' : String(sensor.state);
      const attributes = restAttributes(sensor);
      const key = JSON.stringify([state, attributes]);
      if (lastSent.get(sensor.id) === key) continue;
      const r = await fetchExplained('Home Assistant', `${c.haUrl}/api/states/${entity}`, statePost(c.haToken, { state, attributes }));
      if (r.status === 401) throw new Error('Home Assistant: Token abgelehnt');
      if (!r.ok) throw new Error(`Home Assistant: HTTP ${r.status}`);
      lastSent.set(sensor.id, key);
      n++;
    }
    return n;
  }
  // Lock: if Home Assistant answers slowly (up to 10 s per sensor), the next tick would otherwise overtake the running run -
  // the runs piled up and sent the same values several times. If one is already running, this tick is skipped.
  let restRunning = false;
  /**
   * REST send only if no other run is sending right now.
   * @param {Record<string, any>} c settings
   * @param {object[]} list sensors
   * @returns {Promise<number|null>} values sent; null = skipped (another run active)
   */
  async function restPushOnce(c, list) {
    if (restRunning) return null;
    restRunning = true;
    try { return await restPush(c, list); } finally { restRunning = false; }
  }
  /**
   * Start REST operation: send once right away, then in the configured clock.
   * @param {Record<string, any>} c settings
   * @returns {void}
   */
  function startRest(c) {
    /** One REST run including status; on error send everything again next time. @returns {Promise<void>} */
    const run = async () => {
      if (restRunning) return;
      try {
        const sensors = collect(); await restPushOnce(cfg(), sensors); status = { ok: true, at: new Date().toISOString(), error: null, sensors: sensors.length };
      } catch (e) {
        const error = e.cause && e.cause.code === 'ECONNREFUSED' ? 'Home Assistant nicht erreichbar' : plainError(e.message);
        status = { ok: false, at: new Date().toISOString(), error, sensors: 0 }; lastSent = new Map();
      }
    };
    run();
    timer = setInterval(run, c.interval * MS_PER_S);
  }

  /** Stop sending and restart with the current setting (or leave it off). */
  function restart() {
    stop();
    lastSent = new Map();
    const c = cfg();
    if (!c.enabled) { status = { ok: null, at: null, error: null, sensors: 0 }; return; }
    stopped = false;
    if (c.mode === 'rest') startRest(c); else startMqtt(c);
  }
  let soonTimer = null;
  /** Send now (e.g. after booking a print), not only at the next tick. */
  function soon() {
    if (stopped) return;
    clearTimeout(soonTimer);
    soonTimer = setTimeout(() => {
      const c = cfg();
      try {
        const sensors = collect();
        if (c.mode === 'rest') restPushOnce(c, sensors).catch(() => {}); // error does not matter: the next tick sends again and sets the status
        else if (socket) sendStates(c, sensors);
      } catch { /* next tick */ }
    }, SOON_DELAY_MS);
    soonTimer.unref?.();
  }


  firstStart = setTimeout(restart, START_DELAY_MS); firstStart.unref?.();
  // feature or switch toggled → start or stop sending
  setInterval(() => { const on = cfg().enabled; if (on === stopped) restart(); }, FEATURE_CHECK_MS).unref?.();
  return { publicConfig, save, test, restart, stop, soon, slug, entityId: (sensor) => haEntityId(sensor, cfg().base) };
}
export { slug };
