// Preview (SVG) of the visible side of a print part: the color layer (z = 0) as you will look at the part later –
// white with a black QR code and text, round for the lid; for the shelf clamp the struts behind are hinted.
// Entry point: previewSvg(parts, { round }). Used by lib/labels/compartment-labels.js (preview of compartment holder and QR lid).
import { formatNumber } from '../profiles/basic-shapes.js';

/** @typedef {import('../profiles/basic-shapes.js').Shape} Shape */

const PREVIEW_SCALE = 8; // pixels per mm
const PREVIEW_STRUT_BELOW = 4; // shelf clamp: this far (mm) the struts are hinted below the label

/**
  * One part of the color layer (z = 0) as an SVG rectangle or polygon; parts further back are skipped.
 * @param {Shape} s
 * @param {string} fill
 * @returns {string}
 */
function previewShapeSvg(s, fill) {
  if (s.kind === 'box') {
    const [x0, y0, z0, x1, y1] = s.v;
    if (z0 > 0.01) return '';
    return `<rect x="${formatNumber(x0)}" y="${formatNumber(y0)}" width="${formatNumber(x1 - x0)}" height="${formatNumber(y1 - y0)}" fill="${fill}"/>`;
  }
  const pts = s.V.filter((p) => Math.abs(p[2]) < 0.02);
  if (pts.length < 3) return '';
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const uniq = pts.filter((p, i) => pts.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-4) === i)
    .sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  return `<polygon points="${uniq.map((p) => `${formatNumber(p[0])},${formatNumber(p[1])}`).join(' ')}" fill="${fill}"/>`;
}

/**
  * Shelf clamp: strut(s) behind the label dashed, hinted in gray below the label (shows side and position).
 * @param {number[][]|undefined} struts [[x0, x1], …]
  * @param {number} h label height
 * @returns {string} SVG part, empty without a strut
 */
function previewStrutSvg(struts, h) {
  if (!struts) return '';
  const hh = formatNumber(h);
  return struts.map((strut) => {
    const [x0, x1] = strut.map(formatNumber), w = formatNumber(strut[1] - strut[0]);
    return `<rect x="${x0}" y="${hh}" width="${w}" height="${PREVIEW_STRUT_BELOW}" fill="#bbb" stroke="#888" stroke-width="0.15"/>`
      + `<path d="M${x0} 0V${hh}M${x1} 0V${hh}" stroke="#e08a00" stroke-width="0.35" stroke-dasharray="1 0.8" fill="none"/>`;
  }).join('');
}

/**
  * Draws the color layer as you will look at the part later: white with a black QR code and text.
  * For the shelf clamp the struts behind are hinted.
 * @param {{ size: number[], black: object[], struts?: number[][] }} parts
 * @param {{ round?: boolean }} [options] round = round lid instead of label
 * @returns {string} SVG
 */
export function previewSvg(parts, { round = false } = {}) {
  const [w, h] = parts.size;
  const background = round
    ? `<circle cx="${w / 2}" cy="${h / 2}" r="${w / 2}" fill="#fff" stroke="#999" stroke-width="0.3"/>`
    : `<rect width="${w}" height="${h}" rx="1" fill="#fff" stroke="#999" stroke-width="0.3"/>`;
  // draw black parts slightly enlarged (outline) so that no hairlines appear between the runs
  const darkShapes = parts.black.map((s) => previewShapeSvg(s, '#000')).join('');
  const viewH = h + (parts.struts ? PREVIEW_STRUT_BELOW : 0);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${formatNumber(w + 2)} ${formatNumber(viewH + 2)}" `
    + `width="${Math.round(w * PREVIEW_SCALE)}" height="${Math.round(viewH * PREVIEW_SCALE)}">`
    + `${background}<g stroke="#000" stroke-width="0.04">${darkShapes}</g>${previewStrutSvg(parts.struts, h)}</svg>`;
}
