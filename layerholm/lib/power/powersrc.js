// Power sources for the measurement per printer/AMS. A source is an entry in the list under Settings › Power:
//   192.168.1.50               Shelly (Gen2 or newer, several outlets per strip)
//   tasmota:192.168.178.140    Tasmota outlet with power measurement
//   ha:sensor.drucker_power    Home Assistant: power sensor (W); optionally |sensor.x_energy (kWh) and |switch.x for switching
//   ha:switch.drucker          Home Assistant: only switching, nothing is measured (switch, light or input_boolean)
//   fritz:11630 0123456        FRITZ!DECT 200/210 (AIN); "fritz" alone = all outlets of the FRITZ!Box
// Each source delivers outlets { ch, w, wh, on }. The key of an outlet stays "<source>#<channel>".
// An outlet without measurement (Shelly or Tasmota without meter, Home Assistant switch) has w = null and wh = null, never 0.
import { monoMs } from '../util/clock.js';
import crypto from 'node:crypto';
import { haConnection } from './ha-connection.js';
import { fetchExplained, jsonExplained, readWithLimit, haNumber } from '../util/util.js';
import { HA_MEASURE_WORDS, HA_PERIOD_WORDS, HA_PLUG_WORDS, HA_TOTAL_NAME_RE } from './ha-words.js';

// wait time for Home Assistant and FRITZ!Box
const HTTP_TIMEOUT_MS = 5000;
// wait time for an outlet in the home network (Shelly, Tasmota)
const DEVICE_TIMEOUT_MS = 4000;
/** Every entity of a Home Assistant in one answer; a large one has a few MB */
const HA_ALL_STATES_BYTES = 30 * 1024 * 1024;
/** A page of the FRITZ!Box (login, AHA command) is a few KB */
const FRITZ_ANSWER_BYTES = 1024 * 1024;
const MS_PER_HOUR = 3600000;
// conversion kW → W, kWh → Wh, mW → W
const W_PER_KW = 1000, WH_PER_KWH = 1000, MW_PER_W = 1000;
// sum up power without an energy sensor: longer gaps (e.g. after a restart) are counted with at most 2 minutes
const HA_MAX_INTEGRATION_GAP_MS = 120000;
// without a switch entity, an outlet counts as switched on above 1 W
const ON_THRESHOLD_W = 1;
// FRITZ!Box login version 2: PBKDF2-SHA256 with 32 byte key length
const PBKDF2_KEY_BYTES = 32;
// entities that can switch (switch, light, input helper)
const HA_SWITCHABLE_RE = /^(switch|light|input_boolean)\./;
const HA_ENTITY_RE = /^(sensor|switch|light|input_boolean)\.[a-z0-9_]+$/;

/** @typedef {{ ch: number, w: number|null, wh: number|null, on: boolean }} Reading one outlet; w and wh are null without measurement */

/**
 * @typedef {object} PowerSource detected power source
 * @property {'shelly'|'tasmota'|'ha'|'fritz'|'fritzall'} type
 * @property {string} id address, AIN or entities (separated by |)
 * @property {string} key key of the source
 * @property {string[]} [ents] Home Assistant entities
 */

/**
 * Interpret an entry from the list of power sources.
 * @param {unknown} raw e.g. "tasmota:192.168.1.5"
 * @returns {PowerSource|null} null for an empty entry
 * @throws {Error} for an unknown format or invalid Home Assistant entities
 */
export function parseSource(raw) {
  const entry = String(raw || '').trim();
  if (!entry) return null;
  let match;
  if ((match = /^tasmota:([\w.-]+(?::\d+)?)$/i.exec(entry))) return { type: 'tasmota', id: match[1], key: `tasmota:${match[1]}` };
  if ((match = /^ha:(.+)$/i.exec(entry))) {
    const entities = match[1].split('|').map((part) => part.trim().toLowerCase()).filter(Boolean);
    if (!entities.length || !entities.every((e) => HA_ENTITY_RE.test(e))) {
      throw new Error(`Home Assistant: Entitäts-IDs wie sensor.drucker_leistung erwartet (${entry})`);
    }
    return { type: 'ha', id: entities.join('|'), ents: entities, key: `ha:${entities.join('|')}` };
  }
  if (/^fritz$/i.test(entry)) return { type: 'fritzall', id: '', key: 'fritz' };
  if ((match = /^fritz:([\d\s-]{5,20})$/i.exec(entry))) { const ain = match[1].replace(/[\s-]/g, ''); return { type: 'fritz', id: ain, key: `fritz:${ain}` }; }
  if (/^[\w.-]+(:\d+)?$/.test(entry)) return { type: 'shelly', id: entry, key: entry };
  throw new Error(`Unbekannte Strom-Quelle: ${entry}`);
}
/** Like parseSource, but invalid entries give null instead of an error (for displays). @param {unknown} key @returns {PowerSource|null} */
function parseSourceOrNull(key) {
  try { return parseSource(key); } catch { return null; } // invalid entry: shown raw
}

/** Display name of a source, e.g. "Shelly 192.168.1.50"; invalid entries unchanged. @param {string} key @returns {string} */
export const sourceLabel = (key) => {
  const source = parseSourceOrNull(key);
  if (!source) return key;
  if (source.type === 'ha') return `Home Assistant ${source.ents[0]}`;
  return { shelly: `Shelly ${source.id}`, tasmota: `Tasmota ${source.id}`, fritz: `FRITZ!DECT ${source.id}`, fritzall: 'FRITZ!Box' }[source.type];
};

// ---------- Suggestions from Home Assistant (choose instead of typing) ----------
// The word lists (HA_MEASURE_WORDS, HA_PERIOD_WORDS, HA_PLUG_WORDS, HA_TOTAL_NAME_RE) come from ha-words.js:
// measure words only name the measured quantity in an entity ID, without them the device name remains, by which power, energy and switch of an outlet are matched
// ("today" does not belong there: a daily counter is not a total counter). Period words mark counters that reset themselves, such energy sensors are never suggested.
// Plug words only mean "outlet/switch": printer_outlet and printer are the same device, printer_2 or dryer_light are other devices (no suggestion there).
const HA_SWITCH_DOMAINS = ['switch'];

/**
 * @typedef {object} HaSwitchSuggestion switch without power sensor, only for switching
 * @property {string} name display name (from Home Assistant)
 * @property {string} entity entity ID
 * @property {string} source ready entry for the list, e.g. "ha:switch.x"
 * @property {boolean|null} on null = not reachable
 */

/**
 * @typedef {object} HaState an entry from GET /api/states
 * @property {string} entity_id
 * @property {string} state
 * @property {{ unit_of_measurement?: string, device_class?: string, state_class?: string, friendly_name?: string }} [attributes]
 */
/**
 * @typedef {object} HaOutletSuggestion suggestion for an outlet from Home Assistant
 * @property {string} name display name (from Home Assistant)
 * @property {string} power power sensor (W)
 * @property {string|null} energy energy sensor (kWh), if found
 * @property {string|null} switch switch, if found
 * @property {number|null} watts current power
 * @property {string} source ready entry for the list, e.g. "ha:sensor.x|switch.x"
 */

/**
 * Unit of a state.
 * @param {HaState} state
 * @returns {string} unit in lowercase
 */
const haUnit = (state) => String((state.attributes && state.attributes.unit_of_measurement) || '').toLowerCase();
/**
 * Power sensor?
 * @param {HaState} state
 * @returns {boolean} power sensor in W/kW
 */
const isHaPower = (state) => state.entity_id.startsWith('sensor.') && (haUnit(state) === 'w' || haUnit(state) === 'kw');
/**
 * Energy sensor?
 * @param {HaState} state
 * @returns {boolean} energy sensor in kWh/Wh, but not a daily/monthly counter
 */
const isHaEnergy = (state) => state.entity_id.startsWith('sensor.') && (haUnit(state) === 'kwh' || haUnit(state) === 'wh')
  && !HA_PERIOD_WORDS.test(state.entity_id.split('.')[1]);
/**
 * Switchable?
 * @param {HaState} state
 * @returns {boolean} switchable entity
 */
const isHaSwitch = (state) => HA_SWITCH_DOMAINS.includes(state.entity_id.split('.')[0]);
/**
 * Device name of an entity.
 * @param {string} entityId
 * @returns {string} device name without domain and measured quantity, e.g. "printer_plug"
 */
const haBaseName = (entityId) => entityId.split('.')[1].replace(HA_MEASURE_WORDS, '');

/**
 * Device name without outlet words.
 * @param {string} base
 * @returns {string} e.g. 'printer_plug' → 'drucker'
 */
const haDeviceKey = (base) => base.split('_').filter((word) => word && !HA_PLUG_WORDS.has(word)).join('_');
/**
 * Rank of a candidate (smaller = better): real total counter (state_class total_increasing) before names like
 * "total/energy" before the rest. For switches all are equal - then the order from Home Assistant applies.
 * @param {HaState} state
 * @returns {number}
 */
const haRank = (state) => ((state.attributes && state.attributes.state_class) === 'total_increasing' ? 0 : 2)
  + (HA_TOTAL_NAME_RE.test(state.entity_id.split('.')[1]) ? 0 : 1);

/**
 * Find the matching partner (energy or switch) for the device name. Better none than a wrong one: a wrongly
 * assigned switch would turn off another printer when switching off.
 * @param {HaState[]} list candidates
 * @param {string} base device name of the power sensor
 * @param {Set<string>} powerBases device names of all power sensors - their partners are taboo
 * @returns {string|null}
 */
function haPartner(list, base, powerBases) {
  const exact = list.filter((state) => haBaseName(state.entity_id) === base);
  if (exact.length) return exact.reduce((a, b) => (haRank(b) < haRank(a) ? b : a)).entity_id;
  const key = haDeviceKey(base);
  // same device name without "outlet" words - but never a partner that matches exactly another sensor
  const near = list.filter((state) => {
    const candidateBase = haBaseName(state.entity_id);
    return !!key && !powerBases.has(candidateBase) && haDeviceKey(candidateBase) === key;
  });
  return near.length === 1 ? near[0].entity_id : null; // several: unclear → none (then "measure only")
}

/**
 * Switches, lights and input helpers that no power sensor claims: they can only be switched.
 * @param {HaState[]} list all states
 * @param {Set<string|null>} taken switches already matched to a power sensor
 * @returns {HaSwitchSuggestion[]} sorted by name
 */
function haSwitchOnly(list, taken) {
  return list.filter((state) => HA_SWITCHABLE_RE.test(state.entity_id) && HA_ENTITY_RE.test(state.entity_id) && !taken.has(state.entity_id))
    .map((state) => ({ name: (state.attributes && state.attributes.friendly_name) || state.entity_id, entity: state.entity_id, source: `ha:${state.entity_id}`,
      on: state.state === 'on' ? true : state.state === 'off' ? false : null }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/**
 * Build outlet suggestions from all states of Home Assistant: one suggestion per power sensor,
 * plus - if the device name matches - energy sensor and switch.
 * @param {HaState[]} states answer of GET /api/states
 * @returns {{ outlets: HaOutletSuggestion[], plain: HaSwitchSuggestion[], switches: string[], energy: string[] }}
 */
export function suggestHaOutlets(states) {
  const list = Array.isArray(states) ? states.filter((state) => state && typeof state.entity_id === 'string' && state.entity_id.includes('.')) : [];
  const energy = list.filter(isHaEnergy), switches = list.filter(isHaSwitch);
  const powers = list.filter(isHaPower), powerBases = new Set(powers.map((power) => haBaseName(power.entity_id)));
  const outlets = powers.map((power) => {
    const base = haBaseName(power.entity_id);
    const entities = [power.entity_id, haPartner(energy, base, powerBases), haPartner(switches, base, powerBases)];
    const watts = haNumber(power.state);
    return { name: (power.attributes && power.attributes.friendly_name) || power.entity_id, power: entities[0], energy: entities[1], switch: entities[2],
      watts: watts === null ? null : watts * (haUnit(power) === 'kw' ? W_PER_KW : 1), source: `ha:${entities.filter(Boolean).join('|')}` };
  });
  outlets.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const plain = haSwitchOnly(list, new Set(outlets.map((outlet) => outlet.switch)));
  return { outlets, plain, switches: switches.map((state) => state.entity_id), energy: energy.map((state) => state.entity_id) };
}

/** Does the source have several outlets (Shelly strip)? @param {string} key @returns {boolean} */
export const multiCh = (key) => { const source = parseSourceOrNull(key); return !!source && source.type === 'shelly'; };

/**
 * Answer of the FRITZ!Box to the login challenge: version 2 (PBKDF2, "2$...") or the old MD5 variant.
 * @param {string} challenge challenge from login_sid.lua
 * @param {string} password password
 * @returns {string}
 */
function fritzChallengeResponse(challenge, password) {
  if (challenge.startsWith('2$')) {
    const [, iterations1, salt1, iterations2, salt2] = challenge.split('$');
    const hash1 = crypto.pbkdf2Sync(password, Buffer.from(salt1, 'hex'), Number(iterations1), PBKDF2_KEY_BYTES, 'sha256');
    return `${salt2}$${crypto.pbkdf2Sync(hash1, Buffer.from(salt2, 'hex'), Number(iterations2), PBKDF2_KEY_BYTES, 'sha256').toString('hex')}`;
  }
  // AVM: every character above U+00FF counts as "." in the old MD5 way
  // (https://fritz.com/fileadmin/user_upload/Global/Service/Schnittstellen/AVM_Technical_Note_-_Session_ID.pdf)
  const latin = password.replace(/[^\x00-\xff]/gu, '.');
  return `${challenge}-${crypto.createHash('md5').update(Buffer.from(`${challenge}-${latin}`, 'utf16le')).digest('hex')}`;
}

/**
 * Content of an XML element (simple, without nesting - enough for the answers of the FRITZ!Box).
 * @param {string} xml
 * @param {string} name element name
 * @returns {string} empty if not present
 */
const xmlTag = (xml, name) => (new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml) || [])[1] || '';

const LOST_METER = 'Diese Steckdose hat früher Strom gemessen, jetzt kommt keine Messung. Hast du sie gegen ein Modell ohne Messung getauscht? '
  + 'Dann entferne den Eintrag, speichere und trag ihn neu ein.';

/**
 * Reading of one Shelly channel. Without meter only the switch state counts (w, wh = null).
 * @param {string} ip
 * @param {Record<string, any>} value "switch:N" from Shelly.GetStatus
 * @param {Function} getMeter stored meter reading of an outlet (null = never measured); it outlives a restart
 * @returns {Reading|'lost'|null} 'lost' = measured before and the meter is gone; null = not usable
 */
function shellyChannel(ip, value, getMeter) {
  if (value.aenergy) return { ch: value.id, w: Number(value.apower) || 0, wh: Number(value.aenergy.total), on: !!value.output };
  if (value.apower !== undefined || typeof value.output !== 'boolean') return null;
  return getMeter(`${ip}#${value.id}`) !== null ? 'lost' : { ch: value.id, w: null, wh: null, on: value.output };
}
/**
 * Tasmota without meter: only the switch state of the first relay (the one "Power On/Off" switches).
 * @param {string} ip
 * @param {Record<string, any>} status answer of "Status 8"
 * @param {{ get: (ip: string, command: string) => Promise<Record<string, any>>, getMeter: Function }} tools
 * @returns {Promise<Reading[]>}
 * @throws {Error} if no switch state comes back or a former meter is gone
 */
async function readTasmotaSwitch(ip, status, { get, getMeter }) {
  const power = await get(ip, 'Power');
  const state = Object.entries(power || {}).find(([name, value]) => /^POWER1?$/.test(name) && /^(on|off)$/i.test(String(value)));
  if (!status || !status.StatusSNS || !state) throw new Error('Diese Tasmota-Steckdose liefert gerade keine Messwerte');
  if (getMeter(`tasmota:${ip}#0`) !== null) throw new Error(LOST_METER);
  return [{ ch: 0, w: null, wh: null, on: String(state[1]).toUpperCase() === 'ON' }];
}
/**
 * A source that only names switches: nothing is measured, the first switch (the one that gets switched) gives the state.
 * @param {PowerSource} source
 * @param {(entityId: string) => Promise<{ state: string }>} haState
 * @returns {Promise<Reading[]>}
 * @throws {Error} if the switch is not reachable
 */
async function readHaSwitch(source, haState) {
  const [entityId = ''] = source.ents || [];
  const state = await haState(entityId);
  if (state.state !== 'on' && state.state !== 'off') throw new Error(`Home Assistant: ${entityId} ist nicht erreichbar`);
  return [{ ch: 0, w: null, wh: null, on: state.state === 'on' }];
}
/**
 * RPC call to a Shelly (Gen2 or newer).
 * @param {string} ip address (with port if needed)
 * @param {string} method RPC method, e.g. "Shelly.GetStatus"
 * @returns {Promise<any>} JSON answer
 */
const shellyGet = async (ip, method) => {
  const response = await fetchExplained(`Shelly ${ip}`, `http://${ip}/rpc/${method}`, { signal: AbortSignal.timeout(DEVICE_TIMEOUT_MS) });
  // a Gen2 device with a password answers 401 with a Digest challenge (https://shelly-api-docs.shelly.cloud/gen2/General/Authentication)
  if (response.status === 401) throw new Error('Shelly verlangt ein Passwort. Schalte die Anmeldung am Gerät ab oder nutze Home Assistant');
  // the older generation (Gen1) has no /rpc: https://shelly-api-docs.shelly.cloud/gen1/
  if (response.status === 404) throw new Error(`Shelly ${ip}: Das ist keine Shelly ab Gen2. Eine ältere bindest du über Home Assistant ein.`);
  if (!response.ok) throw new Error(`Steckdose antwortet mit ${response.status}`);
  return jsonExplained(`Shelly ${ip}`, response);
};

/**
 * Tasmota command over HTTP.
 * @param {string} ip
 * @param {string} command
 * @returns {Promise<Record<string, any>>} Tasmota answer, structure differs per command
 */
const tasmotaGet = async (ip, command) => {
  const url = `http://${ip}/cm?cmnd=${encodeURIComponent(command)}`;
  const response = await fetchExplained(`Tasmota ${ip}`, url, { signal: AbortSignal.timeout(DEVICE_TIMEOUT_MS) });
  if (response.status === 401) throw new Error('Tasmota verlangt ein Passwort. Entferne das Web-Passwort in Tasmota oder nutze Home Assistant');
  if (!response.ok) throw new Error(`Tasmota antwortet mit ${response.status}`);
  return jsonExplained(`Tasmota ${ip}`, response);
};

/**
 * The relays of a Tasmota device: "State" names them POWER, or POWER1 to POWERn.
 * @param {string} ip
 * @returns {Promise<{ n: number, on: boolean }[]>} sorted by number
 */
async function tasmotaRelays(ip) {
  const state = await tasmotaGet(ip, 'State');
  return Object.entries(state || {}).flatMap(([name, value]) => {
    const n = /^POWER(\d*)$/.exec(name)?.[1];
    return n === undefined ? [] : [{ n: Number(n || 1), on: String(value).toUpperCase() === 'ON' }];
  }).sort((a, b) => a.n - b.n);
}
/** "Power" is relay 1, "Power3" relay 3. "Power0" would be all of them and is never sent. @param {boolean} on @param {number} ch */
const tasmotaCommand = (on, ch) => `Power${ch ? ch + 1 : ''} ${on ? 'On' : 'Off'}`;
/** Value or sum over all phases and channels. @param {unknown} value @returns {number} */
const sumValues = (value) => (Array.isArray(value) ? value.reduce((a, b) => a + (Number(b) || 0), 0) : Number(value) || 0);
/**
 * One outlet per relay. With a meter per relay each gets its own values; a single meter for the whole device stays with relay 1,
 * the others count as not measured.
 * @param {{ n: number, on: boolean }[]} relays
 * @param {Record<string, any>|undefined} energy ENERGY of the status answer (absent = no meter)
 * @returns {Reading[]}
 */
function tasmotaStrip(relays, energy) {
  const each = !!energy && [energy.Power, energy.Total].every((v) => Array.isArray(v) && v.length === relays.length);
  return relays.map(({ n, on }, i) => {
    const measured = energy && (each || n === 1);
    const w = measured ? sumValues(each ? energy.Power[i] : energy.Power) : null;
    return { ch: n - 1, on, w, wh: measured ? sumValues(each ? energy.Total[i] : energy.Total) * WH_PER_KWH : null };
  });
}
/**
 * Display name of one outlet of a Tasmota device or another source; relays are numbered once there are several.
 * @param {string} src source
 * @param {number|string} ch channel
 * @param {Map<string, unknown>} outlets outlets read
 * @returns {string}
 */
export const relayName = (src, ch, outlets) => (src.startsWith('tasmota:') && (Number(ch) > 0 || outlets.has(`${src}#1`))
  ? `${sourceLabel(src)}, Relais ${Number(ch) + 1}` : sourceLabel(src));
/** Text of an answer of the FRITZ!Box. @param {Response} response @returns {Promise<string>} */
const fritzText = async (response) => (await readWithLimit(response, FRITZ_ANSWER_BYTES, 'FRITZ!Box: Antwort')).toString('utf8');

/** Options of a reading request to Home Assistant. @param {string} token @returns {RequestInit} */
function haRequest(token) {
  return { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS), redirect: 'error' };
}

/** Switch state; null when Home Assistant cannot reach the switch, then the measured power tells. @param {string} state @returns {boolean|null} */
const switchState = (state) => (state === 'on' || state === 'off' ? state === 'on' : null);
/** The service call answers 200 even for a switch that is gone: only its state tells. @param {string} entity @param {{ state: string }} now */
function haStillThere(entity, { state }) {
  if (state === 'unavailable' || state === 'unknown') throw new Error(`Home Assistant: ${entity} ist nicht erreichbar`);
}
/** Tasmota answers 200 even when it refuses a command: the new state must come back. @param {string} ip @param {boolean} on @param {Record<string, any>} answer */
function switchedTasmota(ip, on, answer, ch) {
  const now = ch ? answer?.[`POWER${ch + 1}`] : Object.entries(answer || {}).find(([name]) => /^POWER1?$/.test(name))?.[1];
  if (String(now).toUpperCase() !== (on ? 'ON' : 'OFF')) throw new Error(`Tasmota ${ip}: Die Steckdose hat nicht geschaltet`);
  return answer;
}
/** The FRITZ!Box answers 0 or 1, or "inval" for an outlet it cannot reach. @param {string} ain @param {string} answer @returns {string} */
function switchedFritz(ain, answer) {
  if (!/^[01]$/.test(answer)) throw new Error(`FRITZ!DECT ${ain}: Die Steckdose hat nicht geschaltet (außer Reichweite?)`);
  return answer;
}
/**
 * Reading and switching the power sources (Shelly, Tasmota, Home Assistant, FRITZ!DECT).
 * @param {{ getSettings: () => Record<string, any>, getMeter: Function }} deps getMeter: stored meter reading of an outlet, null = never measured
 * @returns {{ read: Function, setSwitch: (key: string, ch: number, on: boolean) => Promise<any>, expand: (list: string[]) => Promise<string[]>,
 *   shellyGet: (ip: string, method: string) => Promise<any>, haOutlets: () => Promise<object> }}
 */
export function createPowerSources({ getSettings, getMeter }) {
  // ---------- Shelly (Gen2+ RPC) ----------
  /** Read all outlets of a Shelly. @param {string} ip @returns {Promise<Reading[]>} */
  async function readShelly(ip) {
    const status = await shellyGet(ip, 'Shelly.GetStatus');
    const channels = Object.entries(status || {}).filter(([name, value]) => /^switch:\d+$/.test(name) && value)
      .map(([, value]) => shellyChannel(ip, value, getMeter));
    const outlets = /** @type {Reading[]} */ (channels.filter((c) => c && c !== 'lost'));
    if (!outlets.length) throw new Error(channels.includes('lost') ? LOST_METER : 'Keine nutzbare Steckdose gefunden (Shelly Gen2 oder neuer nötig)');
    return outlets;
  }

  // ---------- Tasmota ----------
  /**
   * Read a Tasmota outlet (energy values from "Status 10", older devices "Status 8").
   * @param {string} ip
   * @returns {Promise<Reading[]>}
   */
  async function readTasmota(ip) {
    let status = await tasmotaGet(ip, 'Status 10');
    let energy = status && status.StatusSNS && status.StatusSNS.ENERGY;
    if (!energy) { status = await tasmotaGet(ip, 'Status 8'); energy = status && status.StatusSNS && status.StatusSNS.ENERGY; }
    const relays = await tasmotaRelays(ip);
    if (relays.length > 1) return tasmotaStrip(relays, energy);
    if (!energy) return readTasmotaSwitch(ip, status, { get: tasmotaGet, getMeter });
    const power = await tasmotaGet(ip, 'Power').catch(() => ({}));
    const on = Object.entries(power).some(([name, value]) => /^POWER\d*$/.test(name) && String(value).toUpperCase() === 'ON');
    return [{ ch: 0, w: sumValues(energy.Power), wh: sumValues(energy.Total) * WH_PER_KWH, on }];
  }

  // ---------- Home Assistant ----------
  /** Access to Home Assistant from the settings. @returns {any} */
  const haConfig = () => haConnection(getSettings());
  /**
   * Query the state of an entity.
   * @param {string} entityId
   * @returns {Promise<import('../core/types.js').HaEntityState>}
   * @throws {Error} without access, with an invalid key, unknown entity or error response
   */
  async function haState(entityId) {
    const config = haConfig();
    if (!config.url || !config.token) throw new Error(config.hint || 'Home Assistant: Adresse und Zugangsschlüssel unter Strom › Zugänge eintragen');
    const response = await fetchExplained('Home Assistant', `${config.url}/api/states/${entityId}`, haRequest(config.token));
    if (response.status === 401) throw new Error('Home Assistant: Zugangsschlüssel ungültig');
    if (response.status === 404) throw new Error(`Home Assistant: ${entityId} gibt es nicht`);
    if (!response.ok) throw new Error(`Home Assistant antwortet mit ${response.status}`);
    return /** @type {Promise<import('../core/types.js').HaEntityState>} */ (jsonExplained('Home Assistant', response));
  }
  const haIntegrated = new Map(); // source → { wh, ts } - without an energy sensor the power is summed up itself
  /**
   * Read a Home Assistant source: power, energy (otherwise summed up itself) and switch state.
   * @param {PowerSource} source
   * @returns {Promise<Reading[]>}
   */
  async function readHa(source) {
    if ((source.ents || []).every((e) => HA_SWITCHABLE_RE.test(e))) return readHaSwitch(source, haState);
    let watts = null, wattHours = null, on = null;
    for (const entityId of source.ents) {
      const state = await haState(entityId);
      const unit = haUnit(state);
      const value = haNumber(state.state);
      if (HA_SWITCHABLE_RE.test(entityId)) { on = switchState(state.state); continue; }
      if (value === null) continue;
      if (unit === 'w') watts = value; else if (unit === 'kw') watts = value * W_PER_KW;
      else if (unit === 'kwh') wattHours = value * WH_PER_KWH; else if (unit === 'wh') wattHours = value;
      else if (watts === null) watts = value;
    }
    if (watts === null) throw new Error(`Home Assistant: ${source.ents[0]} liefert keine Leistung in W`);
    if (wattHours === null) {
      const previous = haIntegrated.get(source.key) || { wh: getMeter(`${source.key}#0`) ?? 0, ts: monoMs() };
      const elapsedMs = Math.min(HA_MAX_INTEGRATION_GAP_MS, monoMs() - previous.ts);
      wattHours = previous.wh + (Math.max(0, watts) * elapsedMs) / MS_PER_HOUR;
      haIntegrated.set(source.key, { wh: wattHours, ts: monoMs() });
    }
    return [{ ch: 0, w: watts, wh: wattHours, on: on ?? watts > ON_THRESHOLD_W }];
  }
  /**
   * Outlet suggestions from Home Assistant (all power sensors with matching switch/energy sensor).
   * @returns {Promise<{ outlets: HaOutletSuggestion[], plain: HaSwitchSuggestion[], switches: string[], energy: string[], auto: boolean }>}
   */
  async function haOutlets() {
    const config = haConfig();
    if (!config.url || !config.token) throw new Error(config.hint || 'Home Assistant: Adresse und Zugangsschlüssel unter Strom › Zugänge eintragen');
    const response = await fetchExplained('Home Assistant', `${config.url}/api/states`, haRequest(config.token));
    if (response.status === 401) throw new Error('Home Assistant: Zugangsschlüssel ungültig');
    if (!response.ok) throw new Error(`Home Assistant antwortet mit ${response.status}`);
    return { ...suggestHaOutlets(/** @type {HaState[]} */ (await jsonExplained('Home Assistant', response, HA_ALL_STATES_BYTES))), auto: config.auto };
  }
  /**
   * Switch via Home Assistant (first switchable entity of the source).
   * @param {PowerSource} source
   * @param {boolean} on
   * @returns {Promise<void>}
   * @throws {Error} without a switch in the source or if Home Assistant refuses
   */
  async function switchHa(source, on) {
    const switchEntity = source.ents.find((e) => HA_SWITCHABLE_RE.test(e));
    if (!switchEntity) throw new Error('Zum Schalten in der Quelle einen Schalter angeben, z. B. ha:sensor.drucker_leistung|switch.drucker');
    const config = haConfig(), domain = switchEntity.split('.')[0];
    const response = await fetchExplained('Home Assistant', `${config.url}/api/services/${domain}/turn_${on ? 'on' : 'off'}`, {
      method: 'POST', headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entity_id: switchEntity }), signal: AbortSignal.timeout(HTTP_TIMEOUT_MS), redirect: 'error',
    });
    if (!response.ok) throw new Error(`Home Assistant schaltet nicht (${response.status})`);
    haStillThere(switchEntity, await haState(switchEntity));
  }

  // ---------- FRITZ!DECT (AHA HTTP interface of the FRITZ!Box) ----------
  let fritzSid = null;
  /** Access to the FRITZ!Box from the settings. @returns {{ host: string, user: string, pass: string }} */
  const fritzConfig = () => {
    const settings = getSettings();
    return { host: String(settings.fritz_host || 'fritz.box').trim(), user: String(settings.fritz_user || '').trim(), pass: String(settings.fritz_pass || '') };
  };
  /**
   * Log in to the FRITZ!Box (challenge-response) and remember the session ID.
   * @returns {Promise<string>} session ID
   * @throws {Error} without password, with an unexpected answer or a rejected login
   */
  async function fritzLogin() {
    const config = fritzConfig();
    if (!config.pass) throw new Error('FRITZ!Box: Benutzer und Passwort unter Strom › Zugänge eintragen');
    const base = `http://${config.host}/login_sid.lua?version=2`;
    const challengeXml = await fritzText(await fetchExplained('FRITZ!Box', base, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }));
    const challenge = xmlTag(challengeXml, 'Challenge');
    if (!challenge) throw new Error('FRITZ!Box antwortet nicht wie erwartet');
    const answer = fritzChallengeResponse(challenge, config.pass);
    const loginUrl = `${base}&username=${encodeURIComponent(config.user)}&response=${encodeURIComponent(answer)}`;
    const loginXml = await fritzText(await fetchExplained('FRITZ!Box', loginUrl, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }));
    const sid = xmlTag(loginXml, 'SID');
    if (!sid || /^0+$/.test(sid)) {
      const blockSeconds = Number(xmlTag(loginXml, 'BlockTime')) || 0;
      throw new Error(`FRITZ!Box: Anmeldung abgelehnt${blockSeconds ? ` (gesperrt für ${blockSeconds} s)` : ''}`
        + ': Benutzer und Passwort prüfen, der Benutzer braucht das Recht „Smart Home“');
    }
    fritzSid = sid;
    return sid;
  }
  /**
   * Command to the AHA interface; on an expired session log in once more and repeat.
   * @param {string} cmd switchcmd, e.g. "getswitchpower"
   * @param {string} [ain] outlet
   * @returns {Promise<string>} answer text without whitespace
   */
  async function aha(cmd, ain = '') {
    const config = fritzConfig();
    // two attempts: the second after a new login, in case the remembered session has expired
    for (let attempt = 0; attempt < 2; attempt++) {
      const sid = fritzSid || await fritzLogin();
      const url = `http://${config.host}/webservices/homeautoswitch.lua?sid=${sid}&switchcmd=${cmd}${ain ? `&ain=${encodeURIComponent(ain)}` : ''}`;
      const response = await fetchExplained('FRITZ!Box', url, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
      if (response.status === 403 || response.status === 401) { fritzSid = null; continue; }
      if (!response.ok) throw new Error(`FRITZ!Box: ${cmd} → ${response.status}`);
      return (await fritzText(response)).trim();
    }
    throw new Error('FRITZ!Box: Anmeldung abgelaufen');
  }
  /**
   * Read a FRITZ!DECT outlet (power in mW, energy in Wh, switch state).
   * @param {string} ain
   * @returns {Promise<Reading[]>}
   */
  async function readFritz(ain) {
    const [milliwatts, wattHours, state] = await Promise.all([aha('getswitchpower', ain), aha('getswitchenergy', ain), aha('getswitchstate', ain)]);
    // AHA answers a number or "inval"; anything else (a login page) must not become a reading
    if (![milliwatts, wattHours].every((value) => /^\d+$/.test(value))) throw new Error(`FRITZ!DECT ${ain}: keine Messwerte (Steckdose außer Reichweite?)`);
    return [{ ch: 0, w: Number(milliwatts) / MW_PER_W, wh: Number(wattHours), on: state === '1' }];
  }
  /** AINs of all outlets of the FRITZ!Box. @returns {Promise<string[]>} */
  const fritzList = async () => (await aha('getswitchlist')).split(',').map((ain) => ain.trim()).filter(Boolean);

  // ---------- shared ----------
  /**
   * Read the outlets of a source.
   * @param {string} key source from the list
   * @returns {Promise<Reading[]>}
   */
  async function read(key) {
    const source = parseSource(key);
    if (source.type === 'shelly') return readShelly(source.id);
    if (source.type === 'tasmota') return readTasmota(source.id);
    if (source.type === 'ha') return readHa(source);
    if (source.type === 'fritz') return readFritz(source.id);
    throw new Error('„fritz“ wird beim Speichern in die einzelnen Steckdosen aufgelöst');
  }
  /**
   * Switch an outlet of a source on or off.
   * @param {string} key source
   * @param {number} ch channel (Shelly strips only)
   * @param {boolean} on
   * @returns {Promise<any>} answer of the device
   */
  async function setSwitch(key, ch, on) {
    const source = /** @type {PowerSource} */ (parseSource(key));
    if (source.type === 'shelly') return shellyGet(source.id, `Switch.Set?id=${Number(ch)}&on=${on ? 'true' : 'false'}`);
    if (source.type === 'tasmota') return switchedTasmota(source.id, on, await tasmotaGet(source.id, tasmotaCommand(on, Number(ch))), Number(ch));
    if (source.type === 'ha') return switchHa(source, on);
    if (source.type === 'fritz') return switchedFritz(source.id, await aha(on ? 'setswitchon' : 'setswitchoff', source.id));
    throw new Error('Diese Quelle kann nicht schalten');
  }
  /**
   * Unify the list from the settings; "fritz" → all FRITZ!DECT outlets; duplicates are dropped.
   * @param {string[]} list entries
   * @returns {Promise<string[]>} keys of the sources
   */
  async function expand(list) {
    const out = [];
    for (const raw of list) {
      const source = parseSource(raw);
      if (!source) continue;
      if (source.type !== 'fritzall') { out.push(source.key); continue; }
      for (const ain of await fritzList()) out.push(`fritz:${ain}`);
    }
    return [...new Set(out)];
  }
  return { read, setSwitch, expand, shellyGet, haOutlets };
}
