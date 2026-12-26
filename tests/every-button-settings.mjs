// The settings pages of the sweep: one page per area (only that area's buttons are clicked there).
import { sweep } from './every-button.mjs';

/**
 * Sweep over some areas of the settings. @param {string[]} groups data-grp of the areas
 * @returns {Promise<void>}
 */
export const settingsSweep = (groups) => sweep(groups.map((g) => ({ route: `#settings?g=${g}`, root: `#view [data-grp="${g}"]` })));
