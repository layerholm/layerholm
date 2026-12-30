// Where reports about Layerholm go: the project page on GitHub and the project mail address. Both are read from package.json (`repository`, `bugs.email`),
// for tests and forks overridable with LAYERHOLM_REPO and LAYERHOLM_REPORT_MAIL. Without a mail address there is no way to report by mail.
import fs from 'node:fs';
import { environment } from './environment.js';

const GITHUB_PAGE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/;
// only characters that need no escaping in a mailto link
const MAIL = /^[\w.+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** package.json of the program, {} if unreadable. @returns {Record<string, any>} */
function packageFields() {
  try { return JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')); } catch { return {}; }
}

/**
 * Project page for "report a problem" and the update check.
 * @param {Record<string, any>} fields package.json
 * @param {string|undefined} override LAYERHOLM_REPO
 * @returns {string|null}
 */
export function projectPage(fields, override) {
  if (override && GITHUB_PAGE.test(override)) return override;
  const repository = fields.repository;
  const address = String(repository?.url || repository || '').replace(/^git\+/, '').replace(/\.git$/, '');
  return GITHUB_PAGE.test(address) && !address.endsWith('/') ? address : null;
}

/**
 * Project mail address for reports. An override that is set but invalid counts as none.
 * @param {Record<string, any>} fields package.json
 * @param {string|undefined} override LAYERHOLM_REPORT_MAIL
 * @returns {string|null}
 */
export function projectMail(fields, override) {
  const address = String(override || fields.bugs?.email || '').trim();
  return MAIL.test(address) ? address : null;
}

export const REPO_URL = projectPage(packageFields(), environment('REPO'));
export const REPORT_MAIL = projectMail(packageFields(), environment('REPORT_MAIL'));
