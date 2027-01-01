'use strict';
/* Layerholm – the link with the set-up code behind "#" (Windows setup, install.sh): read it, clear the address bar, hand it to the first step.
   Part of auth-ui.js: names and prefix auth stay (partial file, partial-files list in tools/global-names.mjs). Loads before it, so that the
   address is clean before anything else looks at it. */
// Prefix: auth – global names in this file are called auth… or AUTH_… (tools/global-names.mjs checks this)

/**
 * Code from a link `#setup-code=XXXX-XXXX-XXXX` (Windows setup, install.sh). Whatever stands there leaves the address bar at once,
 * only the form of a code is taken over. The part behind # never reaches the server.
 * @returns {string} the code, '' = none
 */
function authTakeLinkCode() {
  if (!location.hash.startsWith('#setup-code=')) return '';
  const code = /^#setup-code=([2-9A-HJKMNP-Z]{4}(?:-[2-9A-HJKMNP-Z]{4}){2})$/i.exec(location.hash)?.[1] ?? '';
  history.replaceState(history.state, '', location.pathname + location.search);
  return code.toUpperCase();
}
/** Code from the link, waiting for the first step (memory only, used once) */
let authLinkCode = authTakeLinkCode();

/** Puts the code from the link into the shown first step and sends it off. @returns {void} */
function authUseLinkCode() {
  const form = /** @type {HTMLFormElement|null} */ ($('#auth-code-step'));
  if (!form || !authLinkCode) return;
  inputEl('#auth-setup-code').value = authLinkCode;
  form.requestSubmit();
}

// the link pasted into an open tab changes only the part behind #: no reload, and the router must not see it (capture runs before it)
window.addEventListener('hashchange', (ev) => {
  if (!location.hash.startsWith('#setup-code=')) return;
  ev.stopImmediatePropagation();
  authLinkCode = authTakeLinkCode();
  authUseLinkCode();
}, true);

const AUTH_LINK_CODE_WRONG = 'Der Code aus dem Link stimmt nicht mehr. Gib den aktuellen Code ein.';

/**
 * The server refused the code: say why. An outdated or wrong code from a link leaves the field empty.
 * @param {Element} errorBox
 * @param {boolean} fromLink the code came from the address
 * @param {number} status
 * @param {string|undefined} message text of the server
 * @returns {void}
 */
function authSetupCodeRefused(errorBox, fromLink, status, message) {
  const old = fromLink && status === 403;
  if (old) inputEl('#auth-setup-code').value = '';
  errorBox.textContent = old ? AUTH_LINK_CODE_WRONG : message || `Fehler ${status}`;
}
