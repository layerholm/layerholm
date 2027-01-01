// @ts-check
'use strict';
/* Result of a test button ("Verbindung testen", "Testetikett" …): it stays below the button until the next test.
   A short notice at the bottom of the screen is gone before a long sentence is read.
   Needs basics.js (withBusy, errorText, esc). */
// Prefix: tres (test result) – global names of this file are called tres… (tools/global-names.mjs checks this)

/** The line below the row of the button, created on the first test. @param {HTMLElement} button @returns {HTMLElement} */
function tresLine(button) {
  const row = /** @type {HTMLElement} */ (button.closest('.btn-row') || button), next = /** @type {HTMLElement|null} */ (row.nextElementSibling);
  if (next?.classList.contains('test-result')) return next;
  row.insertAdjacentHTML('afterend', '<p class="small test-result" role="status"></p>');
  return /** @type {HTMLElement} */ (row.nextElementSibling);
}
/**
 * Show the state of a test. A section that was redrawn meanwhile has a new button with the same id.
 * @param {HTMLElement} button
 * @param {'busy'|'ok'|'bad'|'none'} state
 * @param {string} [text]
 * @returns {void}
 */
function tresShow(button, state, text = '') {
  const now = button.isConnected ? button : document.getElementById(button.id);
  if (!now) return;
  const clock = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  tresLine(now).innerHTML = { none: '', busy: '<span class="muted">Test läuft …</span>',
    ok: `<span class="good-txt">✓ <b>Hat geklappt:</b> ${esc(text)}</span> <span class="muted">(${clock} Uhr)</span>`,
    bad: `<span class="bad-txt">✗ <b>Hat nicht geklappt:</b> ${esc(text)}</span> <span class="muted">(${clock} Uhr)</span>` }[state];
}
/**
 * Run a test: the button is locked meanwhile, the result or the error stays below it.
 * @param {HTMLButtonElement} button
 * @param {() => Promise<string|false|void>} action answers the sentence for success; nothing = no line (cancelled, or the section shows it itself)
 * @returns {Promise<void>}
 */
const tresRun = (button, action) => withBusy(button, async () => {
  tresShow(button, 'busy');
  try {
    const text = await action();
    tresShow(button, text ? 'ok' : 'none', text || '');
  } catch (e) { tresShow(button, 'bad', errorText(e.message)); }
});
