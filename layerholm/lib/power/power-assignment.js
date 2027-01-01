// Power settings: which strips/sources are queried and which device is plugged into which outlet.
// Assignment per outlet ("ip#channel") → "printer:<id>", "ams:<app unit>", "dryer" or "other"; "printer:ask" = printer not certain
// (old value "printer", see outlet-owner.js).
// Installations that only stored power_ip/power_ch (= outlet of the printer) are reinterpreted on reading,
// so that they keep working without a new setup; the old keys disappear on the next save.
import { parseSource, multiCh } from './powersrc.js';
import { cleanMac } from './power-strips-search.js';
import { settingInstruction, settingDelete, settingSet } from '../core/setting-save.js';
import { brokenAddress } from '../util/util.js';
import { isSample } from '../db/sample-marks.js';
import { SAMPLE_REFUSAL } from '../printers/sample-printer.js';

/** store at most this many strips/sources */
const MAX_POWER_STRIPS = 16;
const FIXED_ROLES = ['printer:ask', 'other', 'dryer'];

/** Known assignment of an outlet? @param {string} role @returns {boolean} */
const isKnownRole = (role) => FIXED_ROLES.includes(role) || /^ams:\d+$/.test(role) || /^printer:\d+$/.test(role);

/** Remove an assignment from all outlets. @param {Record<string, string>} map @param {string} role @returns {void} */
const removeRole = (map, role) => { for (const [key, value] of Object.entries(map)) if (value === role) delete map[key]; };

/**
 * Stored strips and assignment from the settings (assignments only for stored strips).
 * @param {Record<string, any>} settings
 * @returns {{ strips: string[], map: Record<string, string> }}
 */
export function readPowerConfig(settings) {
  const s = settings;
  let strips = Array.isArray(s.power_strips) ? s.power_strips.map(String).filter(Boolean) : [];
  let map = s.power_map && typeof s.power_map === 'object' ? { ...s.power_map } : {};
  const oldIp = String(s.power_ip || '').trim();
  if (oldIp && !strips.length) strips = [oldIp];
  if (oldIp && !Object.values(map).includes('printer')) map[`${oldIp}#${Number(s.power_ch ?? 0) || 0}`] = 'printer';
  map = Object.fromEntries(Object.entries(map).filter(([k, v]) => v && strips.includes(k.split('#')[0])));
  return { strips, map };
}

/**
 * Carry over the outlet assignments from the old to the new IP, as long as the new outlet is not already occupied by hand.
 * @param {Record<string, string>} map target
 * @param {Record<string, string>} prevMap previous assignment
 * @param {string} oldIp
 * @param {string} newIp
 * @param {Record<string, string>} bodyMap assignment from the form
 * @returns {void}
 */
function copyOldMapping(map, prevMap, oldIp, newIp, bodyMap) {
  for (const [key, role] of Object.entries(prevMap)) {
    const [ip, ch] = key.split('#');
    if (ip === oldIp && role && !bodyMap[`${newIp}#${ch}`]) map[`${newIp}#${ch}`] = role;
  }
}

/**
 * Save the power settings.
 * @param {import('./power.js').PowerContext} ctx
 * @param {{ powerMacs: () => Record<string, string>, moveStripData: (oldIp: string, newIp: string, mac: string) => void }} search
 * @returns {{ savePowerConfig: (body: Record<string, any>) => Promise<{ moved: { from: string, to: string }[] }>,
 *   splitSources: (value: unknown) => string[] }}
 */
export function createPowerAssignment({ db, HttpError, transaction, getSettings, psrc, powerConfig }, { powerMacs, moveStripData }) {
  /** Check and normalize a source (IP, Shelly Cloud, Home Assistant ...). @param {string} ip @returns {string} */
  const okIp = (ip) => {
    if (!ip) return ip;
    let source;
    try { source = /** @type {NonNullable<ReturnType<typeof parseSource>>} */ (parseSource(ip)); } catch (e) { throw new HttpError(400, e.message); }
    const typed = (source.type === 'shelly' || source.type === 'tasmota') && !powerConfig().strips.includes(source.key);
    if (typed && brokenAddress(source.id)) throw new HttpError(400, `Steckdose „${ip}“: Adresse ungültig (Beispiel: 192.168.1.50)`);
    return source.key;
  };
  /** List of sources from form or address (separated by comma, semicolon or lines). @param {unknown} value @returns {string[]} */
  const splitSources = (value) => (Array.isArray(value) ? value : String(value || '').split(/[,;\n]+/)).map((x) => okIp(String(x).trim())).filter(Boolean);

  /**
   * MAC address of a Shelly strip (cleaned).
   * @param {string} ip
   * @returns {Promise<string|null>} null if it does not answer
   */
  async function stripMac(ip) {
    try { return cleanMac((await psrc.shellyGet(ip, 'Shelly.GetDeviceInfo')).mac); } catch { return null; /* not reachable */ }
  }

  /**
   * A new IP was entered by hand: is it the same strip (same MAC) behind it as under an IP that dropped out?
   * Takes over its assignment into map.
   * @param {string[]} strips new list
   * @param {Record<string, string>} bodyMap assignment from the form
   * @param {Record<string, string>} map target
   * @returns {Promise<[string, string, string][]>} [old IP, new IP, MAC] per moved strip
   */
  async function findRenamedStrips(strips, bodyMap, map) {
    const prev = powerConfig(), macs = powerMacs();
    /** @type {Array<[string, string, string]>} */
    const moved = [];
    const prevMap = getSettings().power_map || {};
    for (const ip of strips) {
      if (prev.strips.includes(ip) || !multiCh(ip)) continue;
      const mac = await stripMac(ip);
      const old = mac && Object.keys(macs).find((o) => macs[o] === mac && o !== ip && !strips.includes(o));
      if (!old) continue;
      moved.push([old, ip, mac]);
      copyOldMapping(map, prevMap, old, ip, bodyMap);
    }
    return moved;
  }

  /**
   * Take over the assignment from the form (only outlets of stored strips); "" clears an outlet, an outlet the form does not
   * mention keeps what it had. Each device hangs on at most one outlet - "other device" any number of times (it is only
   * excluded from the auto-detection while drying), and so does the open question which printer it is.
   * @param {Record<string, string>} map target
   * @param {string[]} strips
   * @param {Record<string, string>} bodyMap
   * @returns {void}
   */
  function applyManualMapping(map, strips, bodyMap) {
    for (const [key, sent] of Object.entries(bodyMap)) {
      const [ip, ch] = key.split('#'), role = sent === 'printer' ? 'printer:ask' : sent; // a page from before the update
      if (!strips.includes(ip) || !/^\d{1,2}$/.test(ch)) continue;
      const target = `${ip}#${Number(ch)}`;
      if (!role) { delete map[target]; continue; }
      if (!isKnownRole(role)) throw new HttpError(400, `Unbekannte Zuordnung: ${role}`);
      if (role.startsWith('printer:') && isSample(db, 'printers', role.slice('printer:'.length))) throw new HttpError(400, SAMPLE_REFUSAL);
      if (role !== 'other' && role !== 'printer:ask') removeRole(map, role);
      map[target] = role;
    }
  }

  /**
   * A removed Shelly or Tasmota entry forgets its meter reading: added again, it may be a model without meter.
   * @param {string[]} removed
   * @returns {void}
   */
  function forgetMeters(removed) {
    const drop = db.prepare('DELETE FROM power_meter WHERE substr(key, 1, ?) = ?');
    for (const strip of removed.filter((s) => multiCh(s) || s.startsWith('tasmota:'))) drop.run(strip.length + 1, `${strip}#`);
  }

  /**
   * The question which relay of a Tasmota device something hangs on is asked once: confirming it or choosing anew answers it.
   * @param {string[]} strips stored from now on
   * @param {unknown} confirmed source confirmed with the button
   * @param {Record<string, string>} bodyMap assignment from the form
   * @returns {void}
   */
  function rememberRelayAnswer(strips, confirmed, bodyMap) {
    const before = getSettings().tasmota_relays_ok || [];
    const answered = [...before, confirmed, ...Object.keys(bodyMap).map((k) => k.split('#')[0])];
    const list = strips.filter((s) => s.startsWith('tasmota:') && answered.includes(s));
    if (list.join() !== before.join()) settingSet(db, 'tasmota_relays_ok', list);
  }

  /**
   * Save strips and assignment; moved strips (same MAC under a new IP) take their history with them.
   * @param {Record<string, any>} body { strips, map }
   * @returns {Promise<{ moved: { from: string, to: string }[] }>}
   */
  async function savePowerConfig(body) {
    // start from what is stored for the strips that stay: a silent outlet has no field in the form and must not lose its device
    const { strips: before } = powerConfig();
    let strips;
    try { strips = (await psrc.expand(splitSources(body.strips ?? before))).slice(0, MAX_POWER_STRIPS); } catch (e) { throw new HttpError(400, e.message); }
    const bodyMap = body.map || {};
    rememberRelayAnswer(strips, body.relay_ok, bodyMap);
    /** @type {Record<string, string>} */
    const copied = {};
    const moved = await findRenamedStrips(strips, bodyMap, copied);
    // read only now: another device may have saved while the strips were asked
    const map = { ...Object.fromEntries(Object.entries(powerConfig().map).filter(([key]) => strips.includes(key.split('#')[0]))), ...copied };
    applyManualMapping(map, strips, bodyMap);
    const up = settingInstruction(db);
    up.run('power_strips', JSON.stringify(strips)); up.run('power_map', JSON.stringify(map));
    settingDelete(db, 'power_ip', 'power_ch');
    for (const [oldIp, newIp, mac] of moved) {
      transaction(() => moveStripData(oldIp, newIp, mac));
      console.log(`Strom: neue IP ${newIp} ist die Leiste von ${oldIp} (gleiche MAC). Zuordnung übernommen`);
    }
    forgetMeters(before.filter((s) => !strips.includes(s))); // after the moves: a moved strip keeps its reading under the new IP
    return { moved: moved.map(([o, n]) => ({ from: o, to: n })) };
  }

  return { savePowerConfig, splitSources };
}
