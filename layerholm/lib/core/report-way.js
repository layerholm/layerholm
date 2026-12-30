// How an account reports problems (GET/PUT comfort/report-way): ask every time, on GitHub, or by e-mail to the project address.
// Stored in settings under report_ways as { "<user ID>": "github" | "mail" }, so the choice applies on all devices of the account.
// No entry = ask. No GitHub account data is stored, neither password nor token: the sign-in to GitHub stays in the browser.
import { requireObjectBody } from '../http/routes-helper.js';
import { settingSet } from './setting-save.js';
import { REPORT_MAIL } from './project-contact.js';

const SETTING = 'report_ways';
const WAYS = ['ask', 'github', 'mail'];

/**
 * Choice of the signed-in account.
 * @param {{ db: import('./types.js').Db, HttpError: import('./types.js').HttpErrorClass, send: import('./types.js').SendFn,
 *   readBody: import('./types.js').ReadBodyFn, mail?: string|null }} deps mail = project address, null = no way by e-mail
 * @returns {{ handleReportWay: (req: any, res: any, method: string) => Promise<boolean> }}
 */
export function createReportWay({ db, HttpError, send, readBody, mail = REPORT_MAIL }) {
  /** Stored choices; broken content counts as „nothing chosen“. @returns {Record<string, string>} */
  function readWays() {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTING);
    try { return row ? JSON.parse(String(row.value)) || {} : {}; } catch { return {}; }
  }

  /** Save the choice of one account ("ask" removes it). @param {string} ownId @param {string} way @returns {void} */
  function keep(ownId, way) {
    const ways = readWays();
    if (way === 'ask') delete ways[ownId]; else ways[ownId] = way;
    settingSet(db, SETTING, ways);
  }

  /**
   * Current choice. A remembered e-mail without a project address is forgotten: once there is an address again, the window asks again.
   * @param {string} ownId user ID
   * @returns {string}
   */
  function current(ownId) {
    const way = readWays()[ownId];
    if (way === 'mail' && !mail) keep(ownId, 'ask');
    else if (WAYS.includes(way)) return way;
    return 'ask';
  }

  /** PUT { way }. @param {any} req @param {any} res @param {string} ownId @returns {Promise<void>} */
  async function save(req, res, ownId) {
    if (req.me.api) throw new HttpError(403, 'Nur für angemeldete Benutzer');
    const way = requireObjectBody(await readBody(req), HttpError).way;
    if (!WAYS.includes(way) || (way === 'mail' && !mail)) throw new HttpError(400, 'Diesen Weg gibt es nicht');
    keep(ownId, way);
    send(res, 200, { way, mail });
  }

  /**
   * GET/PUT comfort/report-way, own account only.
   * @param {any} req request
   * @param {any} res response
   * @param {string} method HTTP method
   * @returns {Promise<boolean>} true if answered
   */
  async function handleReportWay(req, res, method) {
    if (!req.me) throw new HttpError(401, 'Bitte anmelden');
    const ownId = String(req.me.id);
    if (method === 'GET') { send(res, 200, { way: req.me.api ? 'ask' : current(ownId), mail }); return true; }
    if (method !== 'PUT') return false;
    await save(req, res, ownId);
    return true;
  }

  return { handleReportWay };
}
