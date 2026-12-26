// Shared rules for compartment labels (labels on shelf compartments with a QR code): valid compartment codes, mounts and their
// names, natural sorting of the codes. Used by lib/labels/compartment-labels.js and lib/inventory/own-clips.js.

/** Compartment code: letter/digit, then up to 7 letters, digits or "-" (e.g. 1-01, K-2) */
export const LABEL_CODE_RE = /^[A-Z0-9][A-Z0-9-]{0,7}$/;
/** Mounts of the compartment labels → word in the file name */
export const MOUNTS = { strut: 'Regal', handle: 'Panda', flat: 'Kallax', clip: 'Klemm', rod: 'Stange', own: 'Eigener-Clip' };
/** Labels without a print note: guess the mount from the first letter of the code (otherwise shelf strut) */
export const MOUNT_BY_PREFIX = { P: 'handle', K: 'flat', C: 'clip', S: 'rod', E: 'own' };
/** Fixings of a flat label */
export const FLAT_FIXINGS = ['adhesive', 'screw', 'magnet'];
/** Pad numbers in the code to this length for sorting */
const NATURAL_PAD = 6;

/**
  * Sort key "natural": K-2 before K-10 (pad numbers to the same length).
  * @param {string} code label code
 * @returns {string}
 */
const naturalKey = (code) => code.replace(/\d+/g, (digits) => digits.padStart(NATURAL_PAD, '0'));

/** Comparison for sort(): natural order of the codes. @param {{ code: string }} x @param {{ code: string }} y @returns {number} */
export const byNaturalCode = (x, y) => naturalKey(x.code).localeCompare(naturalKey(y.code));
