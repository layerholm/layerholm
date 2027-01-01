// Who may start prints: the one place where this is decided, for the single start, the next print and the batch start (asked again before every
// single start of a run). A start needs both areas: it drives the printer and it records work.
import { holdsAll } from '../auth/rights.js';

/**
 * May this account start a print? Not without a signed-in person, not through an API key, not without the two areas.
 * @param {{ role?: string, api?: unknown, areas?: Record<string, boolean>|null }|null|undefined} user
 * @returns {boolean}
 */
export const mayStartPrints = (user) => !!user && !user.api && holdsAll(user, ['printers', 'prints']);
