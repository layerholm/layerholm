'use strict';
// Prefix: guestPage
// Page /datenschutz: the gateway's whole privacy notice (wording in privacy-text.js), without login. The workshop's details come from /api/auth/info.
const guestPageApp = document.getElementById('app');

/** Fetch the workshop's details. @returns {Promise<{ info: any, netz: boolean }>} netz false: no connection, the defaults apply */
async function guestPageInfo() {
  try {
    const r = await fetch('/api/auth/info', { headers: GUEST_DIALECT_HEADERS });
    return { info: r.status === 200 ? JSON.parse(await r.text()) : {}, netz: true };
  } catch { return { info: {}, netz: false }; }
}

/** Load and show the notice; without a response with fallback values and a notice. @returns {Promise<void>} */
async function guestPageStart() {
  const { info, netz } = await guestPageInfo();
  const card = document.createElement('div');
  card.className = 'card privacy-text';
  const h = document.createElement('h1');
  h.textContent = 'Datenschutz';
  card.append(h);
  if (!netz) {
    const p = document.createElement('p');
    p.className = 'error';
    p.textContent = 'Keine Verbindung zum Gast-Zugang. Die Angaben der Werkstatt (Name, Kontakt, Fristen) fehlen deshalb; es gelten die Vorgaben.';
    card.append(p);
  }
  privacyFull(card, info);
  const footer = privacyFooter(info);
  if (footer) card.append(footer);
  const back = document.createElement('a');
  back.className = 'button-link';
  back.href = '/guest';
  back.textContent = 'Zurück zur Anmeldung';
  card.append(back);
  guestPageApp.replaceChildren(card);
}

guestPageStart();
