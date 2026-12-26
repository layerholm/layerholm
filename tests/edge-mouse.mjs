// Real mouse input for the browser tests: a click lands only where the element is drawn and nothing lies on top of it.
import { ok, waitUntil } from './helpers.mjs';

/** So many looks in a row (100 ms apart) must find the element at the same place */
const CALM_LOOKS = 4;

/**
 * Where a finger would hit an element: null when something else lies on top.
 * @param {any} page helpers of the page
 * @param {string} selector
 * @returns {Promise<number[]|null>}
 */
export const spotOf = (page, selector) => page.inPage(`(() => { const e = document.querySelector('${selector}'); if (!e) return null;
  e.scrollIntoView({ block: 'center', behavior: 'instant' });
  const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, hit = document.elementFromPoint(x, y);
  return hit && e.contains(hit) ? [x, y] : null; })()`);

/**
 * Click with the mouse where the element is drawn; says so when it cannot be reached.
 * @param {any} page helpers of the page (edge-page.mjs)
 * @param {any} edge the DevTools connection
 * @param {string} selector element to click
 * @param {string} what step named in the log
 * @returns {Promise<void>}
 */
export async function mouseClick(page, edge, selector, what) {
  let at = null, before = '', calm = 0;
  // content that arrives late moves the buttons: click only where the element has stayed for a while
  await waitUntil(async () => {
    at = await spotOf(page, selector);
    calm = at && String(at) === before ? calm + 1 : 0;
    before = String(at);
    return calm >= CALM_LOOKS;
  }, 8000, 100);
  ok(!!at, `${what}: ${selector} ist mit der Maus erreichbar`);
  if (!at) return;
  for (const type of ['mousePressed', 'mouseReleased']) await edge.dispatch('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await page.settled();
}
