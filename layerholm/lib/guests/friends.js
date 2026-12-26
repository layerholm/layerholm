// Core › friends-and-acquaintances mode (stage 1 of the usage modes): creates the modules that belong to the usage mode "freunde"
// or, from the "only for me" mode on, to the slim interface –
// guest data (lib/guests/guest-data.js), the cost overview (lib/core/what-costs.js) and the at-a-glance page (lib/core/glance.js).
// Cost contributions run through the generic CRUD (TABLES.overhead_contributions in lib/db/tables.js), person and progress on the project through TABLES.projects.
import path from 'node:path';
import { createGuestData } from './guest-data.js';
import { createWhatCosts } from '../core/what-costs.js';
import { createGlance } from '../core/glance.js';

/** @typedef {import('../core/core.js').Core} Core */
/**
 * What createFriends registers in the core (for the areas see core in lib/core/core.js).
 * @typedef {object} CoreFriends
 * @property {ReturnType<typeof createGuestData>} guestData deleting a guest's data
 * @property {ReturnType<typeof createWhatCosts>} whatCosts 'Was kostet das?'
 * @property {ReturnType<typeof createGlance>} glance at-a-glance page
 */
/**
 * Create modules for friends and acquaintances.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createFriends(core) {
  const { db, HttpError, send, readBody, getSettings, functionAn, DATA_DIR } = core;
  /** Is the feature on? @type {(k: string) => boolean} */
  const featOn = (k) => functionAn(k);
  /** Places where a wish produces files (queue, archive, release, preview, library), read only at deletion time. @returns {Record<string, any>} */
  const places = () => ({ queueDir: core.QUEUE_DIR, archiveDir: core.ARCHIVE_DIR, printfilesDir: core.PRINTFILES_DIR, thumbDir: path.join(DATA_DIR, 'photos'),
    removeModel: core.library ? (/** @type {number} */ id) => core.library.removeItem(id) : undefined,
    modelOf: core.library ? (/** @type {number} */ id) => core.library.fileOf(id) : undefined,
    shareName: core.library ? (/** @type {string} */ file) => core.library.shareName(file) : undefined });
  const guestData = createGuestData({ db, DATA_DIR, places });
  const whatCostsOf = createWhatCosts({ db, HttpError, send, readBody, getSettings, featOn });
  const glance = createGlance({ db, HttpError, send, readBody, featOn, sources: glanceSources(core) });
  Object.assign(core, /** @satisfies {CoreFriends} */ ({ guestData, whatCosts: whatCostsOf, glance }));
}

/**
 * Data sources of the dashboard tiles; the slower parts of the core are looked up when used, because they are created later.
 * @param {Core} core
 * @returns {import('../core/glance-tiles.js').TileDeps}
 */
export function glanceSources(core) {
  return {
    db: core.db, effRemaining: core.effRemaining, spoolLabel: core.spoolLabel, notifyConfig: core.notifyConfig, maintenanceList: () => core.maintenance.list(),
    orderSuggest: () => core.orderSuggest(), today: () => core.today(), addDays: (date, days) => core.addDays(date, days),
    printers: () => core.printersOverview().map((p) => {
      const runtime = core.runtimes.get(p.id), print = ((runtime && runtime.conn.live()) || {}).print || null;
      const label = print ? print.state_label || null : null;
      const printing = !!print && ['RUNNING', 'PAUSE', 'PREPARE'].includes(print.state);
      return { id: p.id, name: p.name, connected: p.connected, silent: p.silent, defect: p.defect, locked: p.locked, state: p.state, state_label: label,
        percent: printing ? p.percent : null, remaining_min: printing ? print.remaining_min ?? null : null };
    }),
  };
}
