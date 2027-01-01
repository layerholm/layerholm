// Size of the image files of tools/guide-images.mjs: how much a screenshot taken at double resolution is shrunk.

// Maximum width of the image file in pixels (setup/manual booklets; the sharp v* images stay untouched)
const MAX_WIDTH = { desk: 1550, tab: 1400, mob: 780 };
/** Whole PC and tablet pages: 1.6 instead of 2 pixels per CSS pixel */
const PAGE_SCALE = 0.8;

/**
 * Scale for the image excerpt: default per image kind, plus (with a shrinking run) the maximum width per device.
 * @param {any} shot image from SHOTS
 * @param {{ dk: string, dev: any, armed: boolean, rect: any, full: boolean }} o device key and size, sharp image for the booklet
 *   "presented", excerpt or null, run with --full
 * @returns {number}
 */
export function scale(shot, { dk, dev, armed, rect, full }) {
  // Rendering always uses deviceScaleFactor 2. Excerpts and phone images stay in full resolution; whole PC/tablet pages
  // are shrunk. Chrome embeds the JPEG data unchanged when printing to PDF (no second shrinking or compressing).
  const defaults = armed || rect || shot.bare || dk === 'mob' ? 1 : PAGE_SCALE;
  if (full || armed) return defaults;
  const kind = dev.tablet ? 'tab' : dev.mobile ? 'mob' : 'desk';
  return Math.min(defaults, (shot.maxWidth || MAX_WIDTH[kind]) / ((rect ? rect.width : dev.width) * 2));
}
