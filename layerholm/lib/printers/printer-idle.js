// Printer idle time: if a printer stays switched on for a long time after printing, a hint is sent
// (with an "off" button); on request the app switches the socket off itself after a waiting time.
// It is never switched off while printing or drying or while any heater is hot (nozzles, bed, chamber, extra heaters). By itself
// the app switches it off only if the printer reports a complete, current state; by hand it asks back when the state is unknown.
import { MINUTE_MS } from '../bot/assist-shared.js';
import { errorText, withoutEndDot } from '../util/util.js';
import { ageMs, monoMs } from '../util/clock.js';
import { hotHeater, hotText, heatersComplete } from './heaters.js';

// check every minute, idle time does not need to be measured more precisely
const IDLE_TICK_MS = MINUTE_MS;
// Hint after idle_min minutes (default 30, at least 5), switch off after idle_off_min (default 60, at least 10)
const IDLE_NOTE_DEFAULT_MIN = 30;
const IDLE_NOTE_LOWEST_MIN = 5;
const IDLE_OFF_DEFAULT_MIN = 60;
const IDLE_OFF_LOWEST_MIN = 10;
// below 2 W the printer is practically off (standby of the socket)
const STANDBY_W = 2;
// after a switch-off that did not work, the next try
const AUTO_OFF_RETRY_MS = 5 * MINUTE_MS;
// by itself and by hand: states in which the printer surely has no job, and how old the last report may be
const IDLE_PRINT_STATES = new Set(['IDLE', 'FINISH', 'FAILED']);
const STATE_FRESH_MS = 5 * MINUTE_MS;
// the first report of a connection may carry a time a moment before "connected since"
const SINCE_SLACK_MS = 1000;
const HOURS_PER_DAY = 24;
const WH_PER_KWH = 1000;

/** Was the connection made after the last report? By the monotonic clock where both have it. @param {Record<string, any>} live @returns {boolean} */
function connectedAfterReport(live) {
  if (live.since_mono !== undefined && live.msg_mono !== undefined) return live.since_mono - live.msg_mono > SINCE_SLACK_MS;
  return Date.parse(live.since || '') - Date.parse(live.last_msg_at || '') > SINCE_SLACK_MS;
}

/** Did the printer report since the connection was made, and not too long ago? @param {Record<string, any>} live @returns {boolean} */
function isCurrent(live) {
  return ageMs(Date.parse(live.last_msg_at || ''), live.msg_mono) < STATE_FRESH_MS && !connectedAfterReport(live);
}

/**
 * Why is the printer state too thin to say that it is safe to cut its power?
 * Needs a connection, a report not older than 5 minutes, a state without a job and every heater temperature.
 * @param {Record<string, any>|null|undefined} live live data of the printer
 * @returns {string|null} reason; null = the state is complete
 */
export function unknownStateReason(live) {
  if (!live || (live.status && live.status !== 'connected')) return 'Der Drucker ist für die App gerade nicht erreichbar, sein Zustand ist unbekannt';
  const idle = !!live.print && IDLE_PRINT_STATES.has(live.print.state);
  if (isCurrent(live) && idle && heatersComplete(live)) return null;
  const partial = live.heaters_partial ? ' (über diese Verbindung kommt nur eine Düsentemperatur)' : '';
  return `Der Drucker meldet seinen Zustand gerade nicht vollständig${partial}`;
}

/**
 * Idle hint and automatic switch-off.
 * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @param {Record<string, any>} shared shared helpers (createAssistShared)
 * @returns {{ idleConfig: Function, offBlocked: Function, switchPrinter: Function }}
 */
export function createPrinterIdle(deps, shared) {
  const { getSettings, notify, HttpError, ACTIVE, bambuLive, mainPrinterId, roleOf, printerIds, prTag, fresh, keyOf, powerSwitch } = deps;
  const { printerState, resetIdle } = shared;

  /** Idle settings (minutes until hint, switch-off on/off, minutes until switch-off). @returns {{ min: number, off: boolean, off_min: number }} */
  function idleConfig() {
    const settings = getSettings();
    return {
      min: Math.max(IDLE_NOTE_LOWEST_MIN, Number(settings.idle_min ?? IDLE_NOTE_DEFAULT_MIN) || IDLE_NOTE_DEFAULT_MIN),
      off: Number(settings.idle_off ?? 0) === 1,
      off_min: Math.max(IDLE_OFF_LOWEST_MIN, Number(settings.idle_off_min ?? IDLE_OFF_DEFAULT_MIN) || IDLE_OFF_DEFAULT_MIN),
    };
  }

  /**
   * What forbids switching off, whatever the person says?
   * @param {number} [pid] printer (default: main printer)
   * @returns {string|null} reason; null = nothing known speaks against it
   */
  function hardBlock(pid = mainPrinterId()) {
    const live = bambuLive(pid);
    if (!keyOf(roleOf(pid))) return 'Keine Steckdose als Drucker zugeordnet';
    if (live && live.print && ACTIVE.has(live.print.state)) return 'Drucker druckt';
    if (live && (live.ams || []).some((a) => a.drying)) return 'Ein AMS trocknet (braucht den Drucker-Strom)';
    const hot = hotHeater(live);
    return hot ? hotText(hot) : null;
  }

  /**
   * Why does the app not switch the printer off by itself right now?
   * @param {number} [pid] printer (default: main printer)
   * @returns {string|null} reason; null = may be switched off
   */
  function offBlocked(pid = mainPrinterId()) {
    return hardBlock(pid) || unknownStateReason(bambuLive(pid));
  }

  /**
   * Switch the socket of the printer. Switching off is refused while something speaks against it; with an unknown printer state
   * the error asks back (confirm) and `anyway` answers that question.
   * @param {boolean} on switch on?
   * @param {number} [pid] printer (default: main printer)
   * @param {boolean} [anyway] the person has confirmed switching off with an unknown state
   * @returns {Promise<{ ok: true }>}
   */
  async function switchPrinter(on, pid = mainPrinterId(), anyway = false) {
    const key = keyOf(roleOf(pid));
    if (!key) throw new HttpError(400, 'Keine Steckdose als Drucker zugeordnet');
    if (!on) refuseOff(pid, anyway);
    await powerSwitch(key, on);
    console.log(`Strom: Dose von Drucker ${pid} ${on ? 'ein' : 'aus'}geschaltet`);
    return { ok: true };
  }

  /** Throw if the printer must not be switched off (yet). @param {number} pid @param {boolean} anyway @returns {void} */
  function refuseOff(pid, anyway) {
    const hard = hardBlock(pid);
    if (hard) throw new HttpError(409, hard);
    const unsure = anyway ? null : unknownStateReason(bambuLive(pid));
    if (unsure) throw Object.assign(new HttpError(409, `${unsure}. Trotzdem ausschalten?`), { confirm: true });
  }

  /** Button data for Telegram: always with the printer, a button outlives a change of the main printer. @param {boolean} on @param {number} pid @returns {string} */
  const switchButtonData = (on, pid) => `${on ? 'on' : 'off'}:p:${pid}`;

  /**
   * Hint "printer idle" with consumption and, if applicable, a switch-off button.
   * @param {number} pid printer
   * @param {Record<string, any>} state state of the printer
   * @param {{ w: number|null }} outlet values of the socket (w = null: not measured)
   * @param {number} minutes duration of the idle time
   * @param {{ off: boolean, off_min: number }} config idle settings
   * @param {{ hard: string|null, unsure: string|null }} why hard = must not be switched off; unsure = state unknown
   * @returns {void}
   */
  function notifyIdle(pid, state, outlet, minutes, config, why) {
    state.idleNoted = true;
    const draw = outlet.w === null ? 'die Steckdose ist an (sie misst nicht).'
      : `er zieht ${Math.round(outlet.w)} W (≈ ${((outlet.w * HOURS_PER_DAY) / WH_PER_KWH).toLocaleString('de-DE', { maximumFractionDigits: 1 })} kWh am Tag).`;
    const stays = !why.hard ? 'Darum schaltet die App ihn nicht selbst aus.' : config.off ? 'Darum bleibt er vorerst an.' : 'Darum bleibt er an.';
    const blockedHint = why.hard || why.unsure ? `\n${why.hard || why.unsure}. ${stays}` : '';
    const when = why.hard ? `Spricht nichts mehr dagegen, schaltet die App ihn ab ${config.off_min} min Leerlauf aus.`
      : `Automatisch aus nach ${config.off_min} min Leerlauf.`;
    const autoOffHint = config.off && !why.unsure ? `\n${when}` : '';
    notify('idle', `idle:${pid}:${state.idleSince}`, { title: `💤 Drucker im Leerlauf${prTag(pid)}`, hash: '#power',
      text: `Seit ${Math.round(minutes)} min kein Druck, ${draw}${blockedHint}${autoOffHint}`,
      buttons: why.hard ? [] : [[{ text: '🔌 Drucker ausschalten', data: switchButtonData(false, pid) }]] });
  }

  /** How long the printer has been idle, in time that really passed. @param {Record<string, any>} state @returns {number} minutes */
  const idleMinutes = (state) => (state.idleMono === undefined ? Date.now() - state.idleSince : monoMs() - state.idleMono) / MINUTE_MS;

  /**
   * Switch off after a long idle time (once per idle period) and report. After a failure the next try comes later; the caller
   * checks every protection rule again before each one.
   * @param {number} pid printer
   * @param {Record<string, any>} state state of the printer
   * @returns {Promise<void>}
   */
  async function autoSwitchOff(pid, state) {
    if (monoMs() < (state.autoOffRetryAt ?? -Infinity)) return;
    const minutes = Math.round(idleMinutes(state));
    try {
      await switchPrinter(false, pid);
      state.autoOffDone = true;
      notify('idle', `idleoff:${pid}:${state.idleSince}`, { title: `🔌 Drucker ausgeschaltet${prTag(pid)}`, hash: '#power',
        text: `Nach ${minutes} min Leerlauf ausgeschaltet.`, buttons: [[{ text: '🔌 Wieder einschalten', data: switchButtonData(true, pid) }]] });
    } catch (e) { autoOffFailed(pid, state, e); }
  }

  /** Remember the failed try; from the second one on say it, once per idle period. @param {number} pid @param {Record<string, any>} state @param {unknown} e */
  function autoOffFailed(pid, state, e) {
    console.error('Leerlauf-Abschaltung:', errorText(e));
    state.autoOffRetryAt = monoMs() + AUTO_OFF_RETRY_MS;
    state.autoOffFails = (state.autoOffFails || 0) + 1;
    if (state.autoOffFails !== 2) return;
    notify('idle', `idlefail:${pid}:${state.idleSince}`, { title: `⚠ Drucker nicht ausgeschaltet${prTag(pid)}`, hash: '#power',
      text: `${withoutEndDot(errorText(e))}. Der Drucker ist vermutlich noch an. Die App versucht es weiter.`, buttons: [] });
  }

  /** May the app switch off now? @param {number} pid @param {Record<string, any>} state @param {{ off: boolean, off_min: number }} config @returns {boolean} */
  const offDue = (pid, state, config) => config.off && !state.autoOffDone && idleMinutes(state) >= config.off_min && !offBlocked(pid);

  /**
   * Minutely check of one printer: socket off = idle over; otherwise hint or switch-off when due.
   * @param {number} pid printer
   * @returns {Promise<void>}
   */
  async function idleTick(pid) {
    const state = printerState(pid);
    const key = keyOf(roleOf(pid));
    const outlet = key ? fresh(key) : null;
    if (outlet && !outlet.on) { resetIdle(state); return; }
    const live = bambuLive(pid);
    if (!key || !state.idleSince || !live || live.status !== 'connected') return;
    // a socket that stopped answering after a failed try is tried again, else the failure would never be reported
    if (!outlet) { if (state.autoOffFails && offDue(pid, state, idleConfig())) await autoSwitchOff(pid, state); return; }
    if (outlet.w !== null && outlet.w < STANDBY_W) return;
    const config = idleConfig();
    const minutes = idleMinutes(state);
    const hard = hardBlock(pid), why = { hard, unsure: hard ? null : unknownStateReason(live) };
    if (minutes >= config.min && !state.idleNoted) notifyIdle(pid, state, outlet, minutes, config, why);
    if (offDue(pid, state, config)) await autoSwitchOff(pid, state);
  }

  setInterval(() => { for (const pid of printerIds()) idleTick(pid).catch((e) => console.error('Leerlauf:', errorText(e))); }, IDLE_TICK_MS).unref();

  return { idleConfig, offBlocked, switchPrinter };
}
