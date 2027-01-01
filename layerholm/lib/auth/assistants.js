// Sign-in for AI assistants (OAuth for /mcp): puts the parts together. Feature `mcp_oauth` under `mcp`, off by default.
import { errorText } from '../util/util.js';
import { createAssistantStore } from './assistant-store.js';
import { createFlows } from './assistant-flows.js';
import { createAssistantOauth } from './assistant-oauth.js';
import { createAssistantApi } from './assistant-consent.js';

/**
 * The assistant sign-in as server.js uses it.
 * @param {{ db: import('../core/types.js').Db, featOn: (name: string) => boolean, secure: (req: any) => boolean, userCount: () => number,
 *   send: import('../core/types.js').SendFn, readBody: import('../core/types.js').ReadBodyFn, HttpError: import('../core/types.js').HttpErrorClass,
 *   logEvent: (level: string, area: string, text: string, user?: string) => void }} deps
 */
export function createAssistants({ db, featOn, secure, userCount, send, readBody, HttpError, logEvent }) {
  const store = createAssistantStore(db);
  const flows = createFlows();
  /** Switched on and set up with an account? @returns {boolean} */
  const offered = () => featOn('mcp') && featOn('mcp_oauth') && userCount() > 0;
  /** Line in the log. @param {string} level @param {string} text @returns {void} */
  const log = (level, text) => logEvent(level, 'Schnittstelle', text);
  const oauth = createAssistantOauth({ store, flows, offered, secure, log });
  const api = createAssistantApi({ store, flows, offered, secure, send, readBody, HttpError, logEvent });

  /**
   * After a change in the app: switched off ends every connection, and so does an account that lost its right (role, password, deleted).
   * @returns {void}
   */
  function tidy() {
    try {
      if (offered()) store.connections.list();
      else for (const grant of db.prepare('SELECT * FROM auth_assistant_grants').all()) store.drop(grant);
    } catch (e) {
      console.error('Verbundene Assistenten prüfen:', errorText(e)); // e.g. database just replaced by a restore; each use checks again
    }
  }

  return { ...oauth, api, tidy };
}
