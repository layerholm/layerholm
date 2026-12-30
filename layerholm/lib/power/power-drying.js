import { ageMs, monoMs } from '../util/clock.js';
import { settingSet, settingMap } from '../core/setting-save.js';
// Drying in the AMS: measure power per drying run (meter reading at the end minus at the start) and detect the outlet of an AMS
// automatically - if exactly one unit without an assigned outlet is drying, the outlet whose power
// rises clearly afterwards is its outlet.

const MINUTE_MS = 60000;
/** Readings older than this do not count as current */
const OUTLET_FRESH_MS = 60000;
/** Detection: measure at the earliest 1 minute, at most 10 minutes after the start */
const DETECT_AFTER_MS = MINUTE_MS;
const DETECT_UNTIL_MS = 10 * MINUTE_MS;
/** the power of the outlet must rise this much while drying */
const DETECT_MIN_RISE_W = 40;
/** more than 20 kWh for one drying run is a measurement error */
const MAX_DRY_WH = 20000;

/** Consumption in kWh as text ("1,23 kWh"). @param {number} wh @returns {string} */
export const kwhText = (wh) => `${(wh / 1000).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kWh`;

/**
 * Power while drying.
 * @param {import('./power.js').PowerContext} ctx
 * @returns {{ dryStart: Function, dryAutoDetect: () => void, dryEnd: (a: any, pid: number) => number|null, amsPower: Function }}
 */
export function createPowerDrying({ db, getSettings, notify, getAms, mainPrinterId, allLastAms, amsToApp, outlets, powerConfig, fresh, keyOf, outletName }) {
  /** "printer:AMS" → { key, wh0 } - meter reading at the start, stored so that it survives a restart */
  const dryEnergy = settingMap(db, 'ams_drying_meters');
  /** { pid, amsId, unitId, t0, base: Map(key → { w, wh }) } - as long as exactly one unit without an outlet is drying */
  let dryProbe = null;

  /**
   * Drying begins: remember the meter reading - or, without an assigned outlet, start the detection.
   * @param {{ id: number }} a AMS according to the printer
   * @param {{ id: number }|null} unit app unit
   * @param {number} pid printer
   * @returns {void}
   */
  function dryStart(a, unit, pid) {
    const key = unit ? keyOf(`ams:${unit.id}`) : null;
    dryEnergy.delete(`${pid}:${a.id}`); // a new run never inherits an old meter reading
    const o = fresh(key);
    if (o && o.wh !== null) dryEnergy.set(`${pid}:${a.id}`, { key, wh0: o.wh });
    else if (unit && !key && !dryProbe && [...outlets.values()].some((x) => x.w !== null && ageMs(x.ts, x.mono) < OUTLET_FRESH_MS)) {
      // only measuring outlets can be recognized by rising power
      const base = new Map([...outlets].filter(([, x]) => x.w !== null).map(([k, x]) => [k, { w: x.w, wh: x.wh }]));
      dryProbe = { pid, amsId: a.id, unitId: unit.id, t0: monoMs(), base };
    }
  }

  /**
   * Save the detected outlet, start the measurement and report.
   * @param {string} key outlet
   * @param {{ id: number, name: string }} unit
   * @param {Record<string, string>} map previous assignment
   * @returns {void}
   */
  function adoptDetectedOutlet(key, unit, map) {
    const p = dryProbe;
    const s = getSettings();
    const newMap = { ...map, [key]: `ams:${unit.id}` };
    settingSet(db, 'power_map', newMap);
    if (!Array.isArray(s.power_strips)) {
      settingSet(db, 'power_strips', powerConfig().strips);
    }
    dryEnergy.set(`${p.pid}:${p.amsId}`, { key, wh0: p.base.get(key).wh });
    dryProbe = null;
    console.log(`Strom: ${unit.name} hängt an ${outletName(key)} (beim Trocknen erkannt)`);
    // no key: it happens once per stored change, and a key would silence it for good the next time
    notify('power', null, { title: '🔌 Steckdose erkannt', formerly: 'dry', hash: '#settings?g=power&f=pw-outlets',
      text: `${unit.name} hängt an ${outletName(key)} (beim Trocknen erkannt). Ab jetzt misst Layerholm den Strom fürs Trocknen.` });
  }

  /**
   * After every query: can the outlet of the drying unit be identified clearly? Only if this unit dries alone
   * and exactly one unassigned outlet draws clearly more power 1-10 minutes after the start.
   * @returns {void}
   */
  function dryAutoDetect() {
    if (!dryProbe) return;
    const p = dryProbe;
    const all = allLastAms();
    const still = all.find((a) => a.pid === p.pid && a.id === p.amsId && a.drying);
    if (!still || all.filter((a) => a.drying).length !== 1 || monoMs() - p.t0 > DETECT_UNTIL_MS) { dryProbe = null; return; }
    if (monoMs() - p.t0 < DETECT_AFTER_MS) return;
    const { map } = powerConfig();
    const rose = [...outlets].filter(([k, x]) => !map[k] && p.base.has(k) && x.w !== null && x.w - p.base.get(k).w >= DETECT_MIN_RISE_W);
    if (rose.length !== 1) return;
    const [key] = rose[0];
    const unit = getAms().find((u) => u.id === p.unitId);
    if (!unit) { dryProbe = null; return; }
    adoptDetectedOutlet(key, unit, map);
  }

  /**
   * Drying ends: consumption in Wh (null without measurement or with an implausible value).
   * @param {{ id: number }} a AMS according to the printer
   * @param {number} pid
   * @returns {number|null}
   */
  function dryEnd(a, pid) {
    const e = dryEnergy.get(`${pid}:${a.id}`);
    dryEnergy.delete(`${pid}:${a.id}`);
    if (dryProbe && dryProbe.pid === pid && dryProbe.amsId === a.id) dryProbe = null;
    const o = e && fresh(e.key);
    const wh = o && o.wh !== null ? o.wh - e.wh0 : null;
    return wh !== null && wh >= 0 && wh < MAX_DRY_WH ? wh : null;
  }

  /**
   * Current power per printer AMS (for the live view).
   * @param {any[]} ams AMS according to the printer
   * @param {number} [pid]
   * @returns {Record<number, number>} AMS → watts
   */
  function amsPower(ams, pid = mainPrinterId()) {
    const m = amsToApp(ams, pid);
    /** @type {Record<number, number>} */
    const out = {};
    for (const a of ams) { const u = m.get(a.id); const o = u && fresh(keyOf(`ams:${u.id}`)); if (o && o.w !== null) out[a.id] = o.w; }
    return out;
  }

  return { dryStart, dryAutoDetect, dryEnd, amsPower };
}
