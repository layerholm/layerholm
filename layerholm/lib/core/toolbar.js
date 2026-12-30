// Own bottom bar per user account (feature „bottom_bar“): which areas appear at the bottom, and in which order
// (tablet: bar on the left, PC: top entries in the menu). „Mehr“ is always added and always comes last.
//   GET comfort/tabbar                → { tabs: string[]|null, on: boolean }   null = default as in public/index.html
//   PUT comfort/tabbar { tabs }       → save; tabs null or [] = restore default
// Stored in settings under „tab_bars“ as { "<user ID>": ["stock", "printer", …] }, so the choice applies on all
// devices of the account. The key is in ADMIN_PARTS (lib/core/settings.js), so nobody gets other people's choices delivered along.

import { routeNew, routeFromRequest } from './route-names.js';
import { cutText } from '../../shared/cut-text.js';

export const STRIP_MAX = 5;
export const STRIP_SETTING = 'tab_bars';
// Selectable areas (new page names; the old German names are read too, lib/core/route-names.js) → feature they depend on ('' = always there).
// Must match TOOLBAR_CHOICE in public/tabbar.js
// (the same features as routes: in lib/core/features.js).
export const STRIP_AREAS = Object.freeze({
  stock: '', ams: 'ams', printer: 'printing', purchase: 'shopping', library: 'library',
  projects: 'projects', board: 'board', calendar: 'calendar', customers: 'customers', invoices: 'invoicing',
  analysis: 'evaluation', costs: 'costs', maintenance: 'maintenance', stocktaking: 'stocktake', colors: '',
  'small-parts': 'small_parts', archive: 'archive', wishes: 'wishes', waiting: 'waiting_list', tablet: 'tablet', help: '',
});
// Role „Nur ansehen“ gets no customer and business data (like FEAT_VIEWER_OFF in public/feature-switches.js and viewerAllowed in lib/auth/auth.js)
const NOT_FOR_VIEW = new Set(['customers', 'invoices', 'waiting']);
// unknown area in the error message: truncated, so arbitrary inputs do not bloat the message
const MAX_NAME_IN_ERROR = 30;

/**
 * May this role put the area into its bar? (feature on, role may see the page)
 * @param {string} key area (route)
 * @param {string} role role of the account
 * @param {(k: string) => boolean} featOn feature switched on?
 * @returns {boolean}
 */
function stripAllowed(key, role, featOn) {
  if (!Object.hasOwn(STRIP_AREAS, key)) return false;
  if (role === 'view' && NOT_FOR_VIEW.has(key)) return false;
  const requiredFeature = STRIP_AREAS[key];
  return !requiredFeature || featOn(requiredFeature);
}

/**
 * Check the input: a list of 1 to TOOLBAR_MAX different, allowed areas.
 * @param {unknown} tabs input from the browser
 * @param {string} role role of the account
 * @param {(k: string) => boolean} featOn
 * @returns {{ tabs?: string[], error?: string }} tabs empty = restore default
 */
export function stripCheck(tabs, role, featOn) {
  if (tabs == null || (Array.isArray(tabs) && !tabs.length)) return { tabs: [] };
  if (!Array.isArray(tabs) || !tabs.every((t) => typeof t === 'string')) return { error: 'Liste von Bereichen senden' };
  if (tabs.length > STRIP_MAX) return { error: `Höchstens ${STRIP_MAX} Bereiche („Mehr“ kommt dazu)` };
  const named = tabs.map((t) => routeFromRequest(t, 'comfort/tabbar'));
  if (new Set(named).size !== named.length) return { error: 'Jeder Bereich nur einmal' };
  const notAllowed = named.find((t) => !stripAllowed(t, role, featOn));
  if (notAllowed != null) return { error: `„${cutText(String(notAllowed), MAX_NAME_IN_ERROR)}“ gibt es nicht, ist ausgeschaltet oder für dein Konto nicht freigegeben` };
  return { tabs: named };
}

/**
 * Saved choice for output: only what is still allowed today (feature switched off in the meantime → entry drops out).
 * @param {unknown} saved saved list
 * @param {string} role
 * @param {(k: string) => boolean} featOn
 * @returns {string[]|null} null = default
 */
export function stripOutput(saved, role, featOn) {
  if (!featOn('bottom_bar') || !Array.isArray(saved)) return null;
  const tabs = saved.map((t) => (typeof t === 'string' ? routeNew(t) : t)).filter((t) => typeof t === 'string' && stripAllowed(t, role, featOn)).slice(0, STRIP_MAX);
  return tabs.length ? tabs : null;
}
