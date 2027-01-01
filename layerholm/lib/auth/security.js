// Outlet functions: filament dryer with timer, emergency "all printers off", smoke/temperature detectors from Home Assistant.
// Switching goes only through the metering outlets that are already set up (power settings, assignment per outlet).
//   GET  safety/status                     dryer (runs until …), smoke detector setting, whether outlets are assigned
//   POST safety/dryer { spool_ids, hours, temp }   dryer outlet on, off after the time is up, drying log + "dried"
//   POST safety/dryer/stop                 off immediately (log with the time actually run)
//   POST safety/emergency-stop             all printer (and dryer) outlets off - without the other locks
//   PUT  safety/smoke { entities, states }   detectors from Home Assistant (e.g. binary_sensor.smoke_detector_workshop)
import { strictNumber } from '../core/input-values.js';
import { haConnection } from '../power/ha-connection.js';
import { spoolLabel, errorText, fetchExplained, jsonExplained, plural, counted, withoutEndDot } from '../util/util.js';
import { settingSet, settingDelete } from '../core/setting-save.js';
import { createOutageWatch, readDetector } from './detector-outage.js';
import { createRunningAlarm } from './running-alarm.js';
import { createAlarmGuard } from './alarm-guard.js';
import { cutText } from '../../shared/cut-text.js';
import { plainError } from '../util/plain-error.js';

/** Milliseconds per minute or hour */
const MS_PER_MINUTE = 60000, MS_PER_HOUR = 3600000;
/** every outlet of a printer, also one whose printer is still to be chosen: the emergency stop cuts them all */
const PRINTER_ROLE = /^printer(:|$)/;
/** Watt-hours per kilowatt-hour */
const WH_PER_KWH = 1000;
/** At most this many spools per dryer run */
const MAX_DRYER_SPOOLS = 12;
/** Longest drying time in hours */
const MAX_DRYER_HOURS = 48;
/** How often to check whether the drying time has elapsed (ms) */
const DRYER_CHECK_MS = 30000;
/** Timeout per query to Home Assistant (ms) */
const HA_TIMEOUT_MS = 8000;
/** How often to query the detectors (ms) */
const SMOKE_POLL_MS = 20000;
/** Maximum number of registered detectors */
const MAX_SMOKE_ENTITIES = 10;
/** Maximum length of the list of alarm states */
const MAX_SMOKE_STATES_LENGTH = 200;
/** States in which a detector counts as triggered, as long as nothing else is configured */
const DEFAULT_SMOKE_STATES = 'on, detected, smoke, alarm, triggered';
/**
 * Only detectors/sensors - no locks, alarm systems, trackers (the query runs with the Home Assistant token).
 * Without the g flag, so it can be reused.
 */
const SENSOR_ENTITY_PATTERN = /^(binary_sensor|sensor)\.[a-z0-9_]+$/;

/**
 * Dependencies from the server.
 * @typedef {object} SecurityDeps
 * @property {import('../core/types.js').Db} db
 * @property {() => Record<string, any>} getSettings
 * @property {(kind: string, key: string, msg: { title: string, text: string, urgent?: boolean, hash?: string, formerly?: string }) => void} notify
 * @property {(name: string) => boolean} featOn
 * @property {() => { map: Record<string, string> }} powerConfig assignment outlet → purpose (printer:<id>, printer:ask, dryer)
 * @property {(key: string, on: boolean) => Promise<void>} powerSwitch
 * @property {Map<string, { wh?: number|null }>} outlets measured values per outlet
 * @property {(spoolId: number, entry: object) => void} dryLogAdd
 * @property {(table: string, id: number) => object|undefined} getRow
 * @property {() => string} today date YYYY-MM-DD
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {(res: import('node:http').ServerResponse, status: number, body: any) => void} send
 * @property {(req: import('node:http').IncomingMessage) => Promise<any>} readBody
 */

/** Options of a reading request to Home Assistant. @param {string} token @returns {RequestInit} */
function haRequest(token) {
  return { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(HA_TIMEOUT_MS), redirect: 'error' };
}

/** Name of an outlet for people: the printer on it, the dryer or its address. @param {any} db @param {string} outletRole @param {string} key @returns {string} */
function outletLabel(db, outletRole, key) {
  if (outletRole === 'dryer') return 'Filamenttrockner';
  const id = /^printer:(\d+)$/.exec(outletRole)?.[1];
  const printer = id ? db.prepare('SELECT name FROM printers WHERE id = ?').get(Number(id)) : null;
  return printer ? String(printer.name) : key;
}
/** Save a setting, or delete it when there is nothing to keep. @param {any} db @param {string} key @param {unknown} value */
const keepSetting = (db, key, value) => (value ? settingSet(db, key, value) : settingDelete(db, key));
/** The body of a start, once the alarm lock lets it through. @param {Function} guard @param {any} user @param {Promise<any>} read */
const checked = async (guard, user, read) => { const body = await read; guard(user, body); return body; };
const NO_OUTLET = '(keine Steckdose zugeordnet)';
/**
 * Printers that are not off for sure: their outlet did not switch, or an active one has no outlet at all.
 * @param {any} db
 * @param {Record<string, string>} map outlet assignment
 * @param {string[]} done outlets that switched off
 * @returns {string[]} name and reason
 */
function stillOn(db, map, done) {
  return db.prepare('SELECT id, name, active FROM printers ORDER BY id').all().flatMap((/** @type {any} */ p) => {
    const key = Object.keys(map).find((k) => map[k] === `printer:${p.id}`);
    if (key) return done.includes(key) ? [] : [`${p.name} (Steckdose hat nicht geschaltet)`];
    return p.active ? [`${p.name} ${NO_OUTLET}`] : [];
  });
}
/**
 * Switch outlets off, all at once.
 * @param {any} db
 * @param {(key: string, on: boolean) => Promise<any>} powerSwitch
 * @param {Record<string, string>} map outlet assignment
 * @param {string[]} keys outlets
 * @returns {Promise<{ done: string[], failed: string[], unswitched: string[] }>} failed = name and reason, unswitched = printers not off
 */
async function switchOff(db, powerSwitch, map, keys) {
  const done = /** @type {string[]} */ ([]), failed = /** @type {string[]} */ ([]);
  await Promise.all(keys.map(async (key) => {
    try { await powerSwitch(key, false); done.push(key); } catch (e) { failed.push(`${outletLabel(db, map[key] || '', key)}: ${withoutEndDot(e.message)}`); }
  }));
  return { done, failed, unswitched: stillOn(db, map, done) };
}
/** What a message lists as not off: outlets that did not switch, then printers without an outlet. @param {string[]} unswitched @param {string[]} failed */
const notOffList = (unswitched, failed) => [...failed, ...unswitched.filter((u) => u.endsWith(NO_OUTLET))].join('; ');
/**
 * The running alarm still has outlets to switch off: one did not answer before, or has been assigned to a printer since.
 * @param {{ db: any, powerSwitch: (key: string, on: boolean) => Promise<any>, map: Record<string, string>, notify: SecurityDeps['notify'],
 *   keys: string[], switched: Set<string> }} deps keys = every outlet an alarm switches off, switched = those this alarm has switched off
 * @returns {Promise<string[]>} outlets switched off now
 */
async function switchOffRest({ db, powerSwitch, map, notify, keys, switched }) {
  const rest = keys.filter((k) => !switched.has(k));
  if (!rest.length) return [];
  const { done } = await switchOff(db, powerSwitch, map, rest);
  if (!done.length) return done;
  done.forEach((k) => switched.add(k));
  const names = done.map((k) => outletLabel(db, map[k] || '', k)).join(', ');
  notify('safety', `smoke:retry:${Date.now()}`, { title: '🔥 Jetzt auch ausgeschaltet', urgent: true, hash: '#power',
    text: `${names}: jetzt aus. Der Alarm läuft noch. Sofort nachsehen!` });
  return done;
}
/**
 * Dryer timer, emergency shutdown and smoke detectors (routes under /api/safety/…).
 * @param {SecurityDeps} deps
 * @returns {{ handle: Function, status: () => object, emergencyOff: Function, dryerStop: Function, alarmGuard: Function }}
 */
export function createSecurity({ db, getSettings, notify, featOn, powerConfig, powerSwitch, outlets, dryLogAdd, getRow, today, HttpError, send, readBody }) {
  /**
   * Save a setting.
   * @param {string} key key
   * @param {unknown} value value (as JSON)
   */
  const setSetting = (key, value) => settingSet(db, key, value);
  /** Delete a setting. @param {string} key key */
  const deleteSetting = (key) => settingDelete(db, key);
  /** Outlets whose purpose passes the test. @param {(purpose: string) => boolean} test @returns {string[]} */
  const keysOf = (test) => Object.entries(powerConfig().map).filter(([, purpose]) => test(purpose)).map(([key]) => key);
  /** Outlet of the filament dryer (or null). @returns {string | null} */
  const dryerKey = () => keysOf((purpose) => purpose === 'dryer')[0] || null;
  /**
   * Meter reading (Wh) of an outlet or null.
   * @param {string | null} key outlet
   * @returns {number | null}
   */
  const whOf = (key) => { const outlet = key ? outlets.get(key) : null; return outlet && Number.isFinite(outlet.wh) ? outlet.wh : null; };

  // ---------- Dryer ----------
  let dryerStarting = false; // two quick clicks must not both get through (there is an await between checking and saving)
  /**
   * Start the dryer - never twice at the same time.
   * @param {import('../core/types.js').JsonBody} body { spool_ids, hours, temp }
   * @returns {Promise<object>} running dryer run
   */
  async function dryerStart(body) {
    if (dryerStarting) throw new HttpError(409, 'Der Trockner wird gerade eingeschaltet');
    dryerStarting = true;
    try { return await dryerStartRaw(body); } finally { dryerStarting = false; }
  }
  /**
   * Validate the input, switch the dryer outlet on and remember the run in the settings.
   * @param {import('../core/types.js').JsonBody} body { spool_ids, hours, temp }
   * @returns {Promise<object>} running dryer run
   */
  async function dryerStartRaw(body) {
    if (!featOn('dryer')) throw new HttpError(403, 'Trockner-Steuerung ist ausgeschaltet');
    const key = dryerKey();
    if (!key) throw new HttpError(400, 'Keine Steckdose als „Filamenttrockner“ zugeordnet (Einstellungen › Strom & Steckdosen)');
    if (getSettings().dryer_run) throw new HttpError(409, 'Der Trockner läuft schon');
    const ids = (Array.isArray(body.spool_ids) ? body.spool_ids : []).map(Number).filter((x) => x > 0 && getRow('spools', x)).slice(0, MAX_DRYER_SPOOLS);
    const hours = Number(String(body.hours ?? '').replace(',', '.'));
    if (!(hours > 0 && hours <= MAX_DRYER_HOURS)) throw new HttpError(400, 'Dauer: 0,5 bis 48 Stunden');
    const typedTemp = strictNumber(body.temp, 'Temperatur', { min: 0, max: 150 }), temp = typedTemp ? Math.round(typedTemp) : null;
    await powerSwitch(key, true);
    const run = { key, spool_ids: ids, start: new Date().toISOString(), until: new Date(Date.now() + hours * MS_PER_HOUR).toISOString(), temp, wh0: whOf(key) };
    setSetting('dryer_run', run);
    console.log(`Trockner: an für ${hours} h (${ids.length} ${plural(ids.length, 'Rolle', 'Rollen')})`);
    return run;
  }
  /**
   * Switch the dryer outlet off; if that fails, report urgently and pass the error on.
   * @param {Record<string, any>} run running dryer run
   * @returns {Promise<void>}
   */
  async function switchDryerOff(run) {
    try { await powerSwitch(run.key, false); } catch (e) {
      console.error('Trockner aus:', errorText(e));
      notify('safety', `dryer:off:${run.start}`, { title: '⚠ Trockner ließ sich nicht ausschalten', urgent: true, hash: '#power',
        text: `${withoutEndDot(e.message)}. Von Hand ausschalten!` });
      throw e;
    }
  }
  /**
   * Write the drying log per spool (energy shared proportionally) and mark the spools as dried.
   * @param {Record<string, any>} run dryer run
   * @param {number} minutes minutes run
   * @param {number | null} wh watt-hours consumed
   * @param {string} reason "done" or reason for the early end
   */
  function logDryRun(run, minutes, wh, reason) {
    const day = today();
    for (const id of run.spool_ids || []) {
      try {
        dryLogAdd(id, { date: day, minutes, temp: run.temp, source: 'dryer', place: 'Filamenttrockner',
          wh: wh != null && run.spool_ids.length ? Math.round(wh / run.spool_ids.length) : null, note: reason === 'done' ? null : 'vorzeitig beendet' });
        db.prepare('UPDATE spools SET dried_at = ? WHERE id = ?').run(day, id);
      } catch (e) { console.error('Trockner-Protokoll:', errorText(e)); }
    }
  }
  /**
   * Switch the dryer off, log the run and report it.
   * @param {string} [reason] reason: "done" (time elapsed) or the reason for the early end
   * @returns {Promise<object>} { ok, running: false, minutes?, wh? }
   */
  async function dryerStop(reason = 'done') {
    const run = getSettings().dryer_run;
    if (!run) return { ok: true, running: false };
    await switchDryerOff(run);
    deleteSetting('dryer_run');
    const minutes = Math.max(1, Math.round((Date.now() - Date.parse(run.start)) / MS_PER_MINUTE));
    const whNow = whOf(run.key);
    const wh = run.wh0 != null && whNow != null && whNow >= run.wh0 ? Math.round(whNow - run.wh0) : null;
    logDryRun(run, minutes, wh, reason);
    const names = (run.spool_ids || []).map((id) => getRow('spools', id)).filter(Boolean).map(spoolLabel);
    const kwhText = wh != null ? ` · ${(wh / WH_PER_KWH).toFixed(2).replace('.', ',')} kWh` : '';
    notify('dry', `dryer:done:${run.start}`, { title: reason === 'done' ? '💧 Trockner fertig' : '💧 Trockner ausgeschaltet', hash: '#stock', formerly: 'dryrec',
      text: `${String(Math.round(minutes / 6) / 10).replace('.', ',')} h${kwhText}${names.length ? `\n${names.join('\n')}` : ''}` });
    return { ok: true, running: false, minutes, wh };
  }
  setInterval(() => {
    const run = getSettings().dryer_run;
    if (run && Date.now() >= Date.parse(run.until)) dryerStop('done').catch(() => {}); // dryerStop has already reported the error
  }, DRYER_CHECK_MS).unref();

  // ---------- Emergency: all printers off ----------
  /** Outlets of all printers and of the dryer, also the one it runs on if the assignment has changed since. @returns {string[]} */
  const emergencyKeys = () => [...new Set([...keysOf((purpose) => PRINTER_ROLE.test(purpose) || purpose === 'dryer'),
    ...[getSettings().dryer_run?.key].filter(Boolean)])];
  /**
   * Switch off all printer and dryer outlets.
   * @param {string} who trigger (for the log; an alarm name also for the message)
   * @param {{ fromAlarm?: boolean, switched?: Set<string> }} [options] fromAlarm: triggered by the smoke detector - also switches off when
   *   the emergency BUTTON (feature "emergency_stop") is hidden, and sends no message of its own (the alarm names the result);
   *   switched: takes the outlets that did switch off
   * @returns {Promise<{ off: number, failed: string[], unswitched: string[] }>} unswitched = printers that are not off for sure
   */
  async function emergencyOff(who, { fromAlarm = false, switched } = {}) {
    if (!fromAlarm && !featOn('emergency_stop')) throw new HttpError(403, 'Notfall-Knopf ist ausgeschaltet');
    const keys = emergencyKeys();
    if (!keys.length) throw new HttpError(400, 'Keine Steckdose einem Drucker zugeordnet (Einstellungen › Strom & Steckdosen)');
    const { done, failed, unswitched } = await switchOff(db, powerSwitch, powerConfig().map, keys);
    done.forEach((k) => switched?.add(k));
    if (getSettings().dryer_run) { try { await dryerStop('emergency'); } catch { /* already reported */ } }
    const notOff = notOffList(unswitched, failed);
    console.log(`NOTAUS (${who}): ${done.length} ${plural(done.length, 'Dose', 'Dosen')} aus${failed.length ? `, Fehler: ${failed.join('; ')}` : ''}`);
    if (!fromAlarm) notify('safety', `notaus:${Date.now()}`, { title: notOff ? '⛔ Notaus: nicht alles ist aus' : '⛔ Alle Drucker ausgeschaltet', urgent: true, hash: '#power',
      text: `Ausgelöst: in der App. ${counted(done.length, 'Steckdose', 'Steckdosen')} aus.${notOff ? `\nNICHT aus: ${notOff}` : ''}` });
    return { off: done.length, failed, unswitched };
  }

  // ---------- Smoke/temperature detectors from Home Assistant ----------
  let lastError = null;
  const outage = createOutageWatch({ load: () => getSettings().smoke_outage || {}, notify,
    save: (value) => keepSetting(db, 'smoke_outage', Object.keys(value).length ? value : null) });
  /** Query the state of a detector from Home Assistant. @param {string} entity @returns {Promise<import('../core/types.js').HaEntityState>} */
  async function haGet(entity) {
    const { url, token } = haConnection(getSettings());
    if (!url || !token) throw new Error('Home Assistant ist nicht eingerichtet (Adresse und Token)');
    const r = await fetchExplained('Home Assistant', `${url}/api/states/${encodeURIComponent(entity)}`, haRequest(token));
    if (!r.ok) throw new Error(`Home Assistant: ${r.status === 404 ? `${entity} gibt es nicht` : `HTTP ${r.status}`}`);
    return /** @type {Promise<import('../core/types.js').HaEntityState>} */ (jsonExplained('Home Assistant', r));
  }
  /** Detector setting: valid entities and the states that count as an alarm. @returns {{ entities: string[], states: string }} */
  const smokeCfg = () => {
    const settings = getSettings();
    return {
      entities: (Array.isArray(settings.smoke_entities) ? settings.smoke_entities : []).filter((e) => SENSOR_ENTITY_PATTERN.test(String(e))),
      states: String(settings.smoke_states || DEFAULT_SMOKE_STATES),
    };
  };
  let smokeBusy = false; // a polling round can take longer than 20 s when Home Assistant hangs - do not overlap
  /** One detector round, if enabled and no other is running. @returns {Promise<void>} */
  async function smokeTick() {
    if (!featOn('smoke_alarm')) return forgetAlarm();
    if (smokeBusy) return;
    smokeBusy = true;
    try { await smokeRound(); } finally { smokeBusy = false; }
  }
  /**
   * Alarm: switch everything off and report only what really happened - fully, partly or not switched off.
   * @param {string} hit alarm text of the detector
   * @param {Set<string>} switched takes the outlets that switched off
   * @returns {Promise<void>}
   */
  async function raiseAlarm(hit, switched) {
    try {
      const r = await emergencyOff(`Melder ${hit}`, { fromAlarm: true, switched });
      const again = r.failed.length ? ' Die App versucht es weiter, solange der Alarm läuft.' : '';
      const notOff = notOffList(r.unswitched, r.failed), failedText = notOff ? `\n⚠ NICHT aus: ${notOff}. Von Hand ausschalten!${again}` : '';
      console.log(`Melder: ${hit}, ${r.off} aus`);
      notify('safety', `smoke:alarm:${Date.now()}`, { title: '🔥 Melder schlägt an', urgent: true, hash: '#power',
        text: `${hit}: ${r.off} ${plural(r.off, 'Steckdose', 'Steckdosen')} ausgeschaltet.${failedText} Sofort nachsehen!` });
    } catch (e) {
      notify('safety', `smoke:${Date.now()}`, { title: '🔥 Melder schlägt an, Abschalten fehlgeschlagen!', urgent: true, hash: '#power',
        text: `${hit}: ${withoutEndDot(e.message)}. Sofort von Hand ausschalten!` });
    }
  }
  /** Switch off what the running alarm has not switched off yet. @param {Set<string>} switched @returns {Promise<void>} */
  async function retryOff(switched) {
    const done = await switchOffRest({ db, powerSwitch, map: powerConfig().map, notify, keys: emergencyKeys(), switched });
    if (done.includes(getSettings().dryer_run?.key)) await dryerStop('emergency').catch(() => {}); // dryerStop has already reported the error
  }
  const running = createRunningAlarm({ raise: raiseAlarm, retry: retryOff, load: () => getSettings().smoke_running,
    store: (value) => keepSetting(db, 'smoke_running', value) });
  const alarmGuard = createAlarmGuard({ locked: () => featOn('smoke_alarm') && running.active(), HttpError }); // lib/auth/alarm-guard.js
  /** Nothing is watched (switched off, no detector): an alarm from before is forgotten, so the next one switches off again. @returns {void} */
  const forgetAlarm = () => { running.forget(); outage.clear(); };
  /** Query all detectors and act on the alarm. @returns {Promise<void>} */
  async function smokeRound() {
    const config = smokeCfg();
    if (!config.entities.length) return forgetAlarm();
    const alarmStates = config.states.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const readings = await Promise.all(config.entities.map((entity) => readDetector(haGet, entity, alarmStates)));
    outage.round(readings);
    lastError = readings.find((r) => r.error)?.error ?? null;
    await running.round(readings);
  }
  setInterval(() => { smokeTick().catch((e) => { lastError = e.message; }); }, SMOKE_POLL_MS).unref();

  /** State for the page: dryer run with spools, whether outlets are assigned, detector setting and state. @returns {object} */
  function status() {
    const run = getSettings().dryer_run || null;
    const dryer = run
      ? { ...run, spools: (run.spool_ids || []).map((id) => getRow('spools', id)).filter(Boolean).map((s) => ({ id: s.id, label: spoolLabel(s) })) }
      : null;
    return { dryer,
      dryer_outlet: !!dryerKey(), printer_outlets: keysOf((purpose) => PRINTER_ROLE.test(purpose)).length,
      smoke: { ...smokeCfg(), alarm: running.active(), error: lastError, outages: featOn('smoke_alarm') ? outage.list() : [] } };
  }

  /**
   * API /api/safety/… (see the list at the top of the file).
   * @param {string | undefined} action first path part after "safety"
   * @param {string | undefined} sub second path part
   * @param {string} method HTTP method
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {{ name: string, api?: boolean } | null | undefined} user signed-in user
   * @returns {Promise<boolean>} true = answered
   */
  async function handle(action, sub, method, req, res, user) {
    const m = method;
    if (m === 'GET' && action === 'status') return send(res, 200, status()), true;
    if (m === 'POST' && action === 'dryer' && !sub) return send(res, 200, await dryerStart(await checked(alarmGuard, user, readBody(req)))), true;
    if (m === 'POST' && action === 'dryer' && sub === 'stop') return send(res, 200, await dryerStop('cancelled')), true;
    if (m === 'POST' && action === 'emergency-stop') return send(res, 200, await emergencyOff(user ? `App (${user.name})` : 'App')), true;
    if (m === 'PUT' && action === 'smoke') {
      saveSmokeConfig(await readBody(req));
      return send(res, 200, status()), true;
    }
    if (m === 'POST' && action === 'smoke' && sub === 'test') return send(res, 200, await testSmokeSensors()), true;
    return false;
  }
  /**
   * Save the detector setting (validate entities).
   * @param {import('../core/types.js').JsonBody} body { entities, states }
   */
  function saveSmokeConfig(body) {
    const entities = String(body.entities ?? smokeCfg().entities.join(',')).split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    for (const e of entities) {
      if (!SENSOR_ENTITY_PATTERN.test(e)) throw new HttpError(400, `Ungültige Entität: ${e} (nur binary_sensor.… oder sensor.…, z. B. binary_sensor.rauchmelder_werkstatt)`);
    }
    setSetting('smoke_entities', entities.slice(0, MAX_SMOKE_ENTITIES));
    if (body.states !== undefined) setSetting('smoke_states', cutText(String(body.states), MAX_SMOKE_STATES_LENGTH));
  }
  /** Test query of all registered detectors (test button) - an error per detector instead of aborting. @returns {Promise<object[]>} */
  async function testSmokeSensors() {
    const out = [];
    for (const entity of smokeCfg().entities) {
      try {
        const state = await haGet(entity);
        out.push({ entity, state: state.state, name: state.attributes && state.attributes.friendly_name });
      } catch (err) { out.push({ entity, error: plainError(err.message) }); }
    }
    return out;
  }
  return { handle, status, emergencyOff, dryerStop, alarmGuard };
}
