'use strict';
// Prefix: guestLegal
// Pages /imprint and /privacy-statement: the workshop's texts, without login. They come from /api/auth/legal-texts and only appear if the workshop has
// switched on the guests-are-also-customers option. Displayed only as textContent with line breaks preserved (class recht-text), never as HTML.
const GUEST_LEGAL_APP = document.getElementById('app');
/** Path of the page → field of the response and heading */
const GUEST_LEGAL_PAGES = { '/imprint': ['imprint', 'Impressum'], '/privacy-statement': ['privacy_statement', 'Datenschutzerklärung'] };

/** Build an element with text. @param {string} day @param {string} [text] @param {string} [cssClass] @returns {HTMLElement} */
function guestLegalEl(day, text, cssClass) {
  const e = document.createElement(day);
  if (text) e.textContent = text;
  if (cssClass) e.className = cssClass;
  return e;
}

/** Fetch the workshop's texts. @returns {Promise<{ customers: boolean, imprint: string, privacy_statement: string }|null>} null: no connection */
async function guestLegalLoad() {
  try {
    const r = await fetch('/api/auth/legal-texts', { headers: GUEST_DIALECT_HEADERS });
    return r.status === 200 ? JSON.parse(await r.text()) : { customers: false, imprint: '', privacy_statement: '' };
  } catch { return null; /* without a connection the page shows a notice */ }
}

/** Draw the page. @returns {Promise<void>} */
async function guestLegalStart() {
  const [inputEl, title] = /** @type {Record<string, string[]>} */ (GUEST_LEGAL_PAGES)[location.pathname.replace(/\/+$/, '')] || ['imprint', 'Impressum'];
  const data = await guestLegalLoad();
  const card = guestLegalEl('div', '', 'card privacy-text');
  card.append(guestLegalEl('h1', title));
  const text = data && data.customers ? String(/** @type {Record<string, any>} */ (data)[inputEl] || '').trim() : '';
  if (data === null) card.append(guestLegalEl('p', 'Keine Verbindung zur Pforte. Versuche es später noch einmal.', 'error'));
  else if (text) card.append(guestLegalEl('div', text, 'legal-text'));
  else card.append(guestLegalEl('p', 'Dieser Text ist hier nicht hinterlegt.'));
  const back = /** @type {HTMLAnchorElement} */ (guestLegalEl('a', 'Zurück zur Anmeldung', 'button-link'));
  back.href = '/guest';
  card.append(back);
  GUEST_LEGAL_APP?.replaceChildren(card);
}

guestLegalStart();
