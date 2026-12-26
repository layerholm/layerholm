// Profile name without the "@printer …" suffix: server (lib/profiles/profiles.js) and browser (public/profile.js) use the same function
// (test run 7, J7-6: it existed twice). The browser gets the source text through /gen/rules.js (server.js).

/**
 * Sort name without printer/nozzle ("My PLA @BBL H2C" → "My PLA"). Via indexOf instead of /\s*@.*$/ because that pattern ran quadratically on long
 * runs of spaces (test run 6, A2-17).
 * @param {unknown} name profile name
 * @returns {string}
 */
export function profileBaseName(name) {
  const s = String(name ?? ''), at = s.indexOf('@');
  return at < 0 ? s : s.slice(0, at).trimEnd();
}

/** Source text for the browser (part of /gen/rules.js). @returns {string} */
export function profileNameScript() {
  return `${profileBaseName}\n`;
}
