// The pages of the role sweeps: every page of the app as another account than the admin, split so that each test file stays well below the time limit.
import { allRoutes } from './edge-cdp.mjs';
import { sweep } from './every-button.mjs';

/**
 * Sweep one part of all pages.
 * @param {'v'|'w'|'n'} userRole "Nur ansehen", "Werkstatt" or "Werkstatt" with every area removed
 * @param {number} part 0 to parts - 1
 * @param {number} [parts=6] how many parts the pages are split into; the slow "Werkstatt" parts are halved
 * @returns {Promise<void>}
 */
export const userRoleSweep = (userRole, part, parts = 6) => sweep(['', ...allRoutes()].filter((_, i) => i % parts === part).map((r) => `#${r}`),
  { userRole, overflow: false });
