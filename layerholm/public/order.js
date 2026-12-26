// Project status for friends and customers (status link /a/<token>). Own file because of the security policy (CSP).
// Own page without the scripts from index.html (order.html) – hence its own small helpers. The names carry the prefix "auf" so that they
// never collide with the app's names if the file is ever loaded together with it.

/**
 * Response of GET /api/public/order/<token>
 * @typedef {object} OrderQueueEntry
 * @property {string} name
 * @property {string} from  sender (workshop)
 * @property {string} stage  current stage (key)
 * @property {Array<[string, string]>} stages  [key, label] in order
 * @property {string|null} [due_date]  ISO date
 * @property {{ ready: number, total: number }|null} [progress]  printed parts
 * @property {string} updated  ISO date of the latest state
 * @property {string|null} [note]  note (follow-up question or answer on a print wish)
 * @property {string} [error]
 */

/** Escape text for HTML – like esc in basics.js, also ' (this page does not load the app helpers). @param {*} s @returns {string} */
const orderEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** ISO date as TT.MM.JJJJ. @param {string} isoDate @returns {string} */
const orderFmtDate = (isoDate) => isoDate.split('-').reverse().join('.');

/**
 * Status as a list: completed stages with a check mark, the current one highlighted.
 * @param {OrderQueueEntry} order
 * @returns {string} HTML of the list entries
 */
function orderStagesHtml(order) {
  const currentIndex = order.stages.findIndex(([key]) => key === order.stage);
  const itemClass = (i) => (i < currentIndex ? 'done' : i === currentIndex ? 'now done' : '');
  return order.stages.map(([, label], i) => `<li class="${itemClass(i)}"><i>${i <= currentIndex ? '✓' : ''}</i>${orderEsc(label)}</li>`).join('');
}
/**
 * Whole page for an order.
 * @param {OrderQueueEntry} order
 * @returns {string} HTML
 */
function orderPageHtml(order) {
  const hasProgress = order.progress && order.progress.total;
  return `<div class="muted">${orderEsc(order.from)}</div><h1>${orderEsc(order.name)}</h1>
      ${order.due_date ? `<div class="muted">Termin: ${orderFmtDate(order.due_date)}</div>` : ''}
     ${hasProgress ? `<div class="prog">${order.progress.ready} von ${order.progress.total} ${
      order.progress.total === 1 ? 'Teil' : 'Teilen'} gedruckt<div class="bar"><b></b></div></div>` : ''}
      ${order.note ? `<p class="note">${orderEsc(order.note)}</p>` : ''}
      <ol>${orderStagesHtml(order)}</ol>
      <div class="muted as-of">Stand ${orderFmtDate(order.updated)}</div>`;
}
/** Fetch the order for the token; throws with the server's message if the link is no longer valid. @param {string} token @returns {Promise<OrderQueueEntry>} */
async function orderLoadOrder(token) {
  const response = await fetch(`/api/public/order/${encodeURIComponent(token)}`);
  const order = await response.json();
  if (!response.ok) throw new Error(order.error || 'Link ungültig');
  return order;
}
/** Show the order and set the progress bar. @param {HTMLElement} box @param {OrderQueueEntry} order @returns {void} */
function orderShowOrder(box, order) {
  box.innerHTML = orderPageHtml(order);
  // width via script instead of an inline style (CSP does not allow style attributes in the HTML)
  const bar = /** @type {HTMLElement} */ (box.querySelector('.bar b'));
  const percent = order.progress && order.progress.total ? Math.round((order.progress.ready / order.progress.total) * 100) : 0;
  if (bar) bar.style.width = `${percent}%`;
  document.title = `${order.name} · Projektstand`;
}
/** Start the page: /a/<token> → load and show the order, otherwise the error message. @returns {Promise<void>} */
async function orderStart() {
  const box = document.getElementById('box');
  const token = location.pathname.split('/').filter(Boolean)[1];
  try {
    orderShowOrder(box, await orderLoadOrder(token));
  } catch (e) { box.innerHTML = `<p>${orderEsc(e.message)}</p>`; } // link invalid or server gone: message instead of an empty page
}
orderStart();
