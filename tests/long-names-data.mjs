// Sample data with long names for the layout tests of one page each, and the page probes they share. Imported by the *-look-edge tests.
import { setFeatures } from './helpers.mjs';
import { ownerServer } from './edge-page.mjs';

/** One long word and several long ones, as people type them */
export const PRODUCT = 'Ersatzteilhalterung für die Küchenmaschine meiner Großtante Hildegard-Friederike';
export const PRINTER = 'P1S im Keller neben der Waschmaschine (Leihgerät von Sebastian)';
export const PROJECT = 'Weihnachtsdekoration für die Nachbarschaftsversammlung im Gemeinschaftshaus an der Kirchenallee';

/** A server with the demo data plus long names and three open print requests. */
export async function longNamesServer() {
  const { S, call } = await ownerServer();
  await call('POST', 'demo/seed', { mixed: true });
  await setFeatures(call, { wishes: true, queue: true, projects: true, product_stock: true, library: true, small_parts: true, printing: true, color_search: true });
  const printers = await call('GET', 'printers');
  await call('PUT', `printers/${printers[printers.length - 1].id}`, { ...printers[printers.length - 1], name: PRINTER });
  await call('POST', 'products', { name: PRODUCT });
  const project = await call('POST', 'projects', { name: PROJECT });
  for (const title of ['Kabelclip', 'Blumentopf', 'Haken']) await call('POST', 'wishes', { title });
  return { S, call, project: project.id };
}

/** In the page: words of an element that a line break cuts in two. @param {string} selector @returns {string} */
export const cutWords = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].flatMap((root) => {
  const out = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) for (const m of node.data.matchAll(/\\p{L}{4,}/gu)) {
    const range = document.createRange(); range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
    if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push(m[0]);
  }
  return out;
})`;

/**
 * The colours of a part of the page as the screen shows them.
 * @param {any} edge connection
 * @param {{ x: number, y: number, width: number, height: number }} box in page coordinates
 * @returns {Promise<number[][]>} one [r, g, b] per pixel
 */
export async function pixelsOf(edge, box) {
  const png = await edge.dispatch('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...box, scale: 1 } });
  return edge.evalInPage(`(async () => {
    const bytes = Uint8Array.from(atob('${png.data}'), (c) => c.charCodeAt(0)), image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d'); canvas.drawImage(image, 0, 0);
    const all = canvas.getImageData(0, 0, image.width, image.height).data, out = [];
    for (let i = 0; i < all.length; i += 4) out.push([all[i], all[i + 1], all[i + 2]]);
    return out;
  })()`);
}

/** In the page: the box of the first match, in page coordinates. @param {string} selector @returns {string} */
export const boxOf = (selector) => `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
  return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()`;
