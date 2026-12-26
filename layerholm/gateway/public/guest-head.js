'use strict';
// Prefix: guest
// Header of all gateway pages (guest, invitation, privacy): workshop name large and the small wordmark "layerholm", plus the tab title with the
// workshop name. The name comes from /api/auth/info (app text, only as textContent). Without a response the wordmark stands alone.
const GUEST_HEAD_NAME_MAX = 80;
/** Header of every request of the guest pages: the gateway answers with the English field names (a page loaded before the update has no header and gets the German ones). */
const GUEST_DIALECT_HEADERS = { 'X-Guest-Dialect': 'en2' };

/** Singular or plural word for a count: guestPlural(1, 'Tag', 'Tage') is 'Tag'; 0 takes the plural.
 * @param {unknown} n
 * @param {string} one
 * @param {string} many
 * @returns {string} */
const guestPlural = (n, one, many) => (Number(n) === 1 ? one : many);

/**
 * An old error message goes as soon as the guest types or chooses something in the box. Capture phase: it runs before the field's own handler,
 * so a message that handler sets stays.
 * @param {HTMLElement} box
 * @returns {void}
 */
function guestClearErrorsOnInput(box) {
  /** Empty every error line of the box. */
  const clear = () => { box.querySelectorAll('.error').forEach((e) => { e.textContent = ''; }); };
  box.addEventListener('input', clear, true);
  box.addEventListener('change', clear, true);
}

/** Build the header and put it before the page. @param {string} shopName Workshop name or empty @returns {HTMLElement} */
function guestHeadBuild(shopName) {
  const head = document.createElement('header');
  head.className = 'head';
  const inner = document.createElement('div');
  inner.className = 'head-inner';
  const mark = document.createElement('span');
  mark.className = 'head-mark';
  mark.textContent = 'layerholm';
  inner.append(mark);
  if (shopName) {
    const name = document.createElement('span');
    name.className = 'head-name';
    name.textContent = shopName;
    inner.append(name);
  }
  head.append(inner);
  return head;
}

/** Fetch the workshop name, insert the header and adjust the tab title. @returns {Promise<void>} */
async function guestHeadStart() {
  let shopName = '';
  try {
    const r = await fetch('/api/auth/info', { headers: GUEST_DIALECT_HEADERS });
    const d = r.status === 200 ? JSON.parse(await r.text()) : {};
    shopName = typeof d.workshop === 'string' ? [...d.workshop.trim()].slice(0, GUEST_HEAD_NAME_MAX).join('') : '';
  } catch { /* without a connection only the wordmark remains */ }
  document.body.prepend(guestHeadBuild(shopName));
  if (shopName) document.title = `${shopName}: ${document.title.replace(/^Layerholm: /, '')}`;
}

guestHeadStart();
