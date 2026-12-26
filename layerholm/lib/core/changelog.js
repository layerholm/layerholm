// "Was ist neu?": CHANGELOG.md split into its sections. Entry points: changelogEntries and BASELINE_SETTING.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { settingSet } from './setting-save.js';

/** Setting: how many sections CHANGELOG.md had when the app was installed (the first account was created) */
export const BASELINE_SETTING = 'changelog_baseline';
const APP_FOLDER = fileURLToPath(new URL('../..', import.meta.url));
/** Mark in a heading: only the person who runs the app cares, the app does not show it on its own */
const OPERATORS_ONLY = '<!-- operators-only -->';

/** Called when the first account is created: "Was ist neu?" starts with what comes after this. @param {any} db @returns {void} */
export function changelogRemember(db) {
  settingSet(db, BASELINE_SETTING, changelogEntries(APP_FOLDER).length);
}

/** Number of sections at the installation. 0 = the app was installed before this was recorded. @param {any} db @returns {number} */
export function changelogBaseline(db) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(BASELINE_SETTING);
  return Number(row?.value) || 0;
}

/**
 * The sections (## …) of CHANGELOG.md, newest first.
 * @param {string} appDir program folder
 * @returns {{ title: string, md: string, operators_only?: true }[]}
 */
export function changelogEntries(appDir) {
  let text = '';
  try { text = fs.readFileSync(path.join(appDir, 'CHANGELOG.md'), 'utf8'); } catch { /* missing in the package, then no entries */ }
  return text.split(/^## /m).slice(1).map((section) => {
    const lineEnd = section.indexOf('\n');
    const heading = section.slice(0, lineEnd).trim();
    const entry = { title: heading.replace(OPERATORS_ONLY, '').trim(), md: section.slice(lineEnd + 1).trim() };
    return heading.includes(OPERATORS_ONLY) ? { ...entry, operators_only: /** @type {true} */ (true) } : entry;
  });
}
