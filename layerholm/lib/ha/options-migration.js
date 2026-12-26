// Home Assistant add-on: carry the values of renamed options over to the new option names.
//
// Why this exists: when an option is removed from the schema in config.yaml, the Supervisor still keeps the value the user stored. An update works
// and the add-on starts (the Supervisor only logs "Option ... does not exist in the schema"), but /data/options.json no longer holds the old key.
// The value would be lost silently, and for printfiles_private that means "back to writable for everyone". The stored value is still readable
// through the add-on API (GET /addons/self/info lists the stored options, GET /addons/self/options/config the validated ones).
// So at start the add-on reads the old values, applies them to the new names (table legacy/aliases-p1.tsv, kind ha-option) and stores the clean
// options once (POST /addons/self/options, only schema keys). The next start finds nothing to do and writes nothing.
//
// Usage from docker-entrypoint.sh:  node options-migration.js <alias table>   (needs SUPERVISOR_TOKEN; SUPERVISOR_URL defaults to http://supervisor)
// Stdout: the new option names that are on because of an old value, separated by spaces (the entrypoint reads options.json before the Supervisor
// has the stored change, so it takes these names into account in this start). Messages go to stderr. A failure never stops the start.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { jsonExplained } from '../util/util.js';

/** Seconds to wait for one Supervisor call */
const CALL_TIMEOUT_MS = 8000;
/** Names of options in the table: lower case letters and underscores only (the names end up in a shell word list) */
const OPTION_NAME = /^[a-z][a-z_]*$/;

/**
 * Pairs (old name, new name) of renamed add-on options from the alias table.
 * @param {string} tableText content of legacy/aliases-p1.tsv (columns: kind, old, new, note)
 * @returns {{ old: string, current: string }[]} pairs of kind ha-option
 */
export function optionRenames(tableText) {
  /** @type {{ old: string, current: string }[]} */
  const pairs = [];
  for (const line of tableText.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [kind, old, current] = line.split('\t');
    if (kind === 'ha-option' && OPTION_NAME.test(old || '') && OPTION_NAME.test(current || '')) pairs.push({ old, current });
  }
  return pairs;
}

/**
 * One call to the add-on API of the Supervisor.
 * @param {typeof fetch} fetchFn fetch implementation
 * @param {{ url: string, token: string }} api base address and add-on token
 * @param {string} method HTTP method
 * @param {string} route route below /addons/self
 * @param {unknown} [body] JSON body
 * @returns {Promise<any>} the data part of the answer
 */
async function call(fetchFn, api, method, route, body) {
  const answer = await fetchFn(`${api.url}/addons/self/${route}`, {
    method,
    headers: { Authorization: `Bearer ${api.token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  const json = /** @type {any} */ (await jsonExplained('Home Assistant', answer));
  if (!answer.ok || json.result !== 'ok') throw new Error(`${method} ${route}: ${json.message || answer.status}`);
  return json.data;
}

/**
 * Apply the stored values of old option names to the validated options.
 * @param {{ old: string, current: string }[]} found renamed options that have a stored old value
 * @param {Record<string, any>} stored options as stored (with old names)
 * @param {Record<string, any>} clean validated options (schema keys only), changed in place
 * @param {(message: string) => void} log message sink
 * @returns {string[]} new option names that are on because of an old value
 */
function carryOver(found, stored, clean, log) {
  /** @type {string[]} */
  const on = [];
  for (const r of found) {
    if (!Object.hasOwn(clean, r.current)) continue; // the new name is not in the schema: nothing to carry over to
    const wasOn = stored[r.old] === true;
    if (wasOn) {
      clean[r.current] = true;
      on.push(r.current);
    }
    log(`Hinweis: Die Option ${r.old} heißt jetzt ${r.current}. ${wasOn ? 'Das Add-on übernimmt den Wert „an“.' : 'Der Wert „aus“ bleibt.'}`);
  }
  return on;
}

/**
 * Take over the values of old option names and store the options without them.
 * @param {{ tableText: string, url: string, token: string, fetchFn?: typeof fetch, log?: (message: string) => void }} p
 * @returns {Promise<string[]>} new option names that are on because of an old value
 */
export async function migrateOptions({ tableText, url, token, fetchFn = fetch, log = () => {} }) {
  const renames = optionRenames(tableText);
  if (!renames.length || !token) return [];
  const api = { url, token };
  const stored = (await call(fetchFn, api, 'GET', 'info')).options || {};
  const found = renames.filter((r) => Object.hasOwn(stored, r.old));
  if (!found.length) return [];
  const clean = { ...(await call(fetchFn, api, 'GET', 'options/config')) };
  const on = carryOver(found, stored, clean, log);
  try {
    await call(fetchFn, api, 'POST', 'options', { options: clean });
  } catch (error) {
    // not stored: the values still count in this start, the next start tries again
    log(`Hinweis: Die neuen Optionen ließen sich nicht speichern (${/** @type {Error} */ (error).message}).`);
  }
  return on;
}

// Command line: print the names that are on
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.SUPERVISOR_TOKEN || '';
  try {
    const tableText = fs.readFileSync(process.argv[2] || '', 'utf8');
    const on = await migrateOptions({ tableText, url: process.env.SUPERVISOR_URL || 'http://supervisor', token, log: (m) => console.error(m) });
    console.log(on.join(' '));
  } catch (error) {
    console.error(`Hinweis: Das Add-on prüft die alten Optionen nicht (${/** @type {Error} */ (error).message}).`);
    console.log('');
  }
}
