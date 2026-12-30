// Routes /api/comfort/…: puts together four small, independent areas.
//   report       → lib/billing/monthly-report.js   (view / send the monthly report; automatic dispatch on the first of the month)
//   all.zip      → lib/backup/data-export.js     („Alles als ZIP“: Excel + CSV, admin only, without credentials)
//   label        → lib/labels/label-photo.js    (AI reads the label of a filament spool)
//   startpage    → lib/core/custom-view.js  (start page per user)
//   tabbar       → lib/core/custom-view.js  (own bottom bar per user, rules in lib/core/toolbar.js)
//   charttypes   → lib/core/custom-view.js  (chosen chart type per chart and user)
//   report-way   → lib/core/report-way.js   (how this account reports problems: GitHub or e-mail)
import { createReportWay } from './report-way.js';
import { createMonthlyReport } from '../billing/monthly-report.js';
import { createDataExport } from '../backup/data-export.js';
import { createLabelPhoto } from '../labels/label-photo.js';
import { createOwnView } from './custom-view.js';

/**
 * Comfort routes (monthly report, data export, label photo, start page, bar).
 * @param {{ db: import('./types.js').Db, HttpError: import('./types.js').HttpErrorClass, send: import('./types.js').SendFn,
 *   readBody: import('./types.js').ReadBodyFn, notify: Function, featOn: (key: string) => boolean, kiConfig: () => any }} deps
 * @returns {Record<string, any>} { handle }
 */
export function createComfortRoutes({ db, HttpError, send, readBody, notify, featOn, kiConfig: aiConfig }) {
  const { handleReport } = createMonthlyReport({ db, HttpError, send, notify, featOn });
  const { sendExportZip } = createDataExport({ db, HttpError, featOn });
  const { handleLabelPhoto } = createLabelPhoto({ HttpError, send, readBody, featOn, kiConfig: aiConfig });
  const { handleStartPage, handleTabBar, handleChartTypes } = createOwnView({ db, HttpError, send, readBody, featOn });

  const { handleReportWay } = createReportWay({ db, HttpError, send, readBody });

  /**
   * Routes /api/comfort/<action>.
   * @param {any} req request
   * @param {any} res response
   * @param {string} resource always „comfort“ (passed along by the dispatcher)
   * @param {string} action part after /comfort/
   * @param {string} method HTTP method
   * @param {URL} url address
   * @returns {Promise<boolean>} true if answered
   */
  async function handle(req, res, resource, action, method, url) {
    if (action === 'report' && await handleReport(req, res, method, url)) return true;
    if (action === 'label' && method === 'POST') { await handleLabelPhoto(req, res); return true; }
    if (action === 'startpage' && await handleStartPage(req, res, method, url)) return true;
    if (action === 'tabbar' && await handleTabBar(req, res, method)) return true;
    if (action === 'charttypes' && await handleChartTypes(req, res, method)) return true;
    if (action === 'report-way' && await handleReportWay(req, res, method)) return true;
    if (action === 'all.zip' && method === 'GET') { sendExportZip(req, res); return true; }
    return false;
  }
  return { handle };
}
