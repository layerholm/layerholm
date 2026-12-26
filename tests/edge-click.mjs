// A real mouse click (DevTools input events) on the middle of an element, for the tests of "what does saving change".
import { wait } from './edge-cdp.mjs';

/** Pause between two looks at where the element is */
const LOOK_MS = 300;

/**
 * Scroll to the element, wait until it lies still (a jump to a field may still be scrolling) and click it with the mouse.
 * @param {Awaited<ReturnType<typeof import('./edge-cdp.mjs').edgeConnect>>} edge connection
 * @param {string} selector CSS selector
 * @param {number} [again] how often to aim again when the click landed beside the element
 * @returns {Promise<void>}
 */
export async function clickOn(edge, selector, again = 3) {
  /** Middle of the element, null while something else lies on it. @returns {Promise<string|null>} */
  const middle = () => edge.evalInPage(`(() => { const el = document.querySelector(${JSON.stringify(selector)}), r = el.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2; return el.contains(document.elementFromPoint(x, y)) ? JSON.stringify([x, y]) : null; })()`);
  let at = null, before;
  for (let i = 0; i < 20 && (at === null || at !== before); i += 1) {
    if (at === null) await edge.evalInPage(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center', behavior: 'instant' })`);
    before = at;
    await wait(LOOK_MS);
    at = await middle();
  }
  const [x, y] = JSON.parse(at);
  await edge.evalInPage(`(() => { window.__clicked = false; document.addEventListener('click', (e) => { window.__clicked = true;
    window.__hit = !!e.target.closest(${JSON.stringify(selector)}); }, { capture: true, once: true }); })()`);
  // headless Edge now and then drops an input event right after a navigation: send it again until the page has seen it
  for (let i = 0; i < 5; i += 1) {
    for (const type of ['mousePressed', 'mouseReleased']) await edge.dispatch('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await wait(LOOK_MS);
    if (!await edge.evalInPage('window.__clicked !== false')) continue;
    // the page moved under the pointer (text that came late): aim again
    if (again > 0 && await edge.evalInPage('window.__hit === false')) return clickOn(edge, selector, again - 1);
    return;
  }
  throw new Error(`click did not arrive: ${selector}`);
}
