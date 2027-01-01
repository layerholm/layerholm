// What the two design test scripts of audit run pr2 share: the page in a size, a style, light or dark, and its pictures.
import { screenShot, screenSize, APP_STARTED } from './edge-page.mjs';

export const STYLES = ['', 'compact', 'contrast', 'glass', 'layerholm', 'mac', 'material', 'night', 'paper', 'win', 'workshop'];

/**
 * Helpers for one Edge page.
 * @param {ReturnType<typeof import('./edge-page.mjs').pageHelpers>} page
 * @param {any} edge
 */
export function designPage(page, edge) {
  /** A screen of this size. @param {number} width @param {number} [height] */
  const screen = (width, height = 900) => screenSize(edge, width, height);
  /** A page that has been drawn. @param {string} route @param {string} ready */
  const shown = (route, ready) => page.open(route, `${APP_STARTED} && ${ready}`);
  /** Light or dark, in a style. @param {string} style @param {boolean} dark */
  const look = (style, dark) => page.inPage(`(() => { const r = document.documentElement; if ('${style}') r.dataset.style = '${style}'; else delete r.dataset.style;
    r.dataset.theme = '${dark ? 'dark' : 'light'}'; if (${dark}) r.dataset.dark = '1'; else delete r.dataset.dark; return 1; })()`);
  /** Pictures of what is on screen, light and dark. @param {string} name @param {string} [style] */
  const pictures = async (name, style = '') => {
    for (const dark of [false, true]) { await look(style, dark); await screenShot(edge, `${name}-${dark ? 'd' : 'l'}`); }
    await look('', false);
  };
  return { screen, shown, look, pictures };
}
