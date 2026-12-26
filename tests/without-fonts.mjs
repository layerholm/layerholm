// Simulates a machine without system fonts (Linux without fonts-dejavu-core, Windows without Arial) – for tests only.
// Loaded via NODE_OPTIONS=--import=… (set by tests/all.mjs with LAYERHOLM_TEST_NO_FONTS=1 or `--no-fonts`).
// Hides only the fixed system folders; LAYERHOLM_FONT_DIR and the folder "schriften" (fonts) in the data folder stay visible.
import fs from 'node:fs';

const SYSTEM = /^(?:[A-Za-z]:)?[\\/](?:usr[\\/]share[\\/]fonts|Windows[\\/]Fonts)[\\/]/i;
const real = fs.existsSync;
/**
 * existsSync that hides system fonts.
 * @param {import('node:fs').PathLike} p path
 * @returns {boolean}
 */
fs.existsSync = (p) => (typeof p === 'string' && SYSTEM.test(p) ? false : real(p));
