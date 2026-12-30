// Power history: after every query of the outlets, the difference of the meter readings per outlet is distributed over the hours
// (table power_log; also across gaps, e.g. after a restart). Including: share while printing, share from the grid
// (with a PV system) and - during a print - the consumption of the running job.
import { ageMs } from '../util/clock.js';

const HOUR_MS = 3600000;
/** Readings older than this no longer count for the history */
const OUTLET_LIVE_MS = 30000;
/** larger jump between two meter readings = meter reset or implausible */
const MAX_STEP_WH = 20000;

/** Write the power history. @param {import('./power.js').PowerContext} ctx @returns {{ logEnergy: () => void }} */
export function createPowerHistory({ db, transaction, pv, pidOfRole, runtimes, ACTIVE, jobByKey, outlets, powerConfig }) {
  /**
   * Printer outlet → is a print running right now, and which job?
   * @param {string} role assignment of the outlet
   * @returns {{ printing: boolean, job: any }}
   */
  function jobOfRole(role) {
    const pid = /^printer(:\d+)?$/.test(role) ? pidOfRole(role) : null;
    const rt = pid ? runtimes.get(pid) : null;
    if (!rt || !ACTIVE.has(rt.lastSeen.state)) return { printing: false, job: null };
    return { printing: true, job: rt.lastSeen.key ? jobByKey(rt.lastSeen.key) : null };
  }

  /** Prepared statements for one pass. @returns {Record<string, any>} */
  function energyStatements() {
    return {
      getMeter: db.prepare('SELECT wh, ts FROM power_meter WHERE key = ?'),
      setMeter: db.prepare('INSERT INTO power_meter (key, wh, ts) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET wh = excluded.wh, ts = excluded.ts'),
      addHour: db.prepare(`INSERT INTO power_log (hour, key, role, wh, printing_wh, grid_wh) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(hour, key) DO UPDATE SET wh = wh + excluded.wh, printing_wh = printing_wh + excluded.printing_wh, role = excluded.role,
        grid_wh = COALESCE(grid_wh, wh) + excluded.grid_wh`),
      addJobGrid: db.prepare('UPDATE printer_jobs SET grid_wh = COALESCE(grid_wh, 0) + ?, metered_wh = COALESCE(metered_wh, 0) + ? WHERE id = ?'),
    };
  }

  /**
   * Distribute the consumption between two meter readings proportionally over the hours it spans.
   * @param {any} addHour prepared statement
   * @param {{ key: string, role: string, fromTs: number, toTs: number, wh: number, printing: boolean, share: number }} part
   * @returns {void}
   */
  function spreadOverHours(addHour, { key, role, fromTs, toTs, wh, printing, share }) {
    const span = toTs - fromTs;
    for (let t = fromTs; t < toTs;) {
      const end = Math.min(toTs, (Math.floor(t / HOUR_MS) + 1) * HOUR_MS);
      const part = (wh * (end - t)) / span;
      addHour.run(new Date(t).toISOString().slice(0, 13), key, role, part, printing ? part : 0, part * share);
      t = end;
    }
  }

  /** With a tariff the job keeps the price of its energy as it flowed. @param {number} jobId @param {number} gridWh @param {number} fromTs @param {number} toTs */
  function addJobPrice(jobId, gridWh, fromTs, toTs) {
    const price = gridWh > 0 ? pv.tariff?.average(fromTs, toTs) ?? null : null;
    if (price === null) return;
    db.prepare('UPDATE printer_jobs SET price_wh = COALESCE(price_wh, 0) + ?, priced_wh = COALESCE(priced_wh, 0) + ? WHERE id = ?').run(gridWh * price, gridWh, jobId);
  }

  /**
   * Remember the new meter reading of an outlet and book the difference to the previous one.
   * @param {Record<string, any>} statements
   * @param {string} key outlet
   * @param {import('./power.js').Outlet} outlet reading
   * @param {string} role assignment
   * @param {number} share share from the grid (0 ... 1)
   * @returns {void}
   */
  function logOutletEnergy(statements, key, outlet, role, share) {
    if (ageMs(outlet.ts, outlet.mono) > OUTLET_LIVE_MS || outlet.wh === null || !Number.isFinite(outlet.wh)) return;
    const prev = statements.getMeter.get(key);
    if (prev && outlet.ts <= prev.ts) return;
    statements.setMeter.run(key, outlet.wh, outlet.ts);
    if (!prev) return;
    const wh = outlet.wh - prev.wh;
    if (wh <= 0 || wh > MAX_STEP_WH) return; // meter reset or implausible
    const { printing, job } = jobOfRole(role);
    if (printing && job && !job.ended_at && job.energy_start_wh != null) {
      statements.addJobGrid.run(wh * share, wh, job.id);
      addJobPrice(job.id, wh * share, prev.ts, outlet.ts);
    }
    spreadOverHours(statements.addHour, { key, role, fromTs: prev.ts, toTs: outlet.ts, wh, printing, share });
  }

  /** Book all fresh readings (one transaction). @returns {void} */
  function logEnergy() {
    const { map } = powerConfig();
    const statements = energyStatements();
    // PV: share from the grid for all measured devices together (without PV or without reading: all grid)
    const ownW = [...outlets.values()].filter((o) => ageMs(o.ts, o.mono) < OUTLET_LIVE_MS).reduce((s, o) => s + Math.max(0, o.w ?? 0), 0);
    const share = pv.gridShare(ownW) ?? 1;
    transaction(() => {
      for (const [key, outlet] of outlets) logOutletEnergy(statements, key, outlet, map[key] || '', share);
    });
  }

  return { logEnergy };
}
