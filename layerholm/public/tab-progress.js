'use strict';
/* Layerholm – progress in the title of the browser tab (function tab_progress): while a print runs, the page title gets a prefix such as
   "▶ 42 %". That way you see the state even when the tab is in the background. The numbers come from printer/list (the state the app knows,
   no query at the printer). The page title itself is set by router.js (routerSetTitle). */
// Prefix: tabp (tab progress) – global names of this file start with tabp… or TABP_… (tools/global-names.mjs checks that)

const TABP_POLL_MS = 20000;
const TABP_BUSY_STATES = ['RUNNING', 'PAUSE', 'PREPARE'];
/** Text before the page title while a print runs (empty = none). */
let tabpPrefix = '';

/**
 * Text for the title: "▶ 42 %", with several prints "▶ 42 % (+1)", when paused "⏸ 42 %". The print with the largest progress is shown.
 * @param {Array<{state?: string|null, percent?: number|null}>} printers printers from printer/list
 * @returns {string} text without the page title (empty if no print runs)
 */
function tabpPrefixFor(printers) {
  const busy = (printers || []).filter((p) => p && TABP_BUSY_STATES.includes(String(p.state)));
  if (!busy.length) return '';
  /** Progress as a number (NaN if the printer reports none). @param {{percent?: number|null}} p @returns {number} */
  const pct = (p) => (p.percent == null ? NaN : Number(p.percent));
  const lead = busy.reduce((a, b) => (pct(b) > pct(a) || Number.isNaN(pct(a)) ? b : a));
  const done = Number.isNaN(pct(lead)) ? 'läuft' : fmtPct(Math.round(pct(lead)));
  const more = busy.length > 1 ? ` (+${busy.length - 1})` : '';
  return `${lead.state === 'PAUSE' ? '⏸' : '▶'} ${done}${more}`;
}
/** Set the tab title again: progress before the page title. @returns {void} */
function tabpApply() {
  document.title = `${tabpPrefix ? `${tabpPrefix} · ` : ''}${routerBaseTitle}`;
}
/** Fetch the state and adjust the title. Without the function or on errors the title stays without a prefix. @returns {Promise<void>} */
async function tabpRefresh() {
  let next = '';
  if (feat('tab_progress')) {
    try { next = tabpPrefixFor(await api('GET', 'printer/list')); } catch { next = ''; } // no answer: show no progress
  }
  if (next !== tabpPrefix) { tabpPrefix = next; tabpApply(); }
}
/** Start the timer (also in the background; the browser slows it down there itself). @returns {void} */
function tabpStart() {
  tabpRefresh();
  setInterval(tabpRefresh, TABP_POLL_MS);
}
