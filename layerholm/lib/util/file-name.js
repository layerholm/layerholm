// File names for Windows hosts: CON, PRN, AUX, NUL, COM1–9 and LPT1–9 (also with an extension, in any letter case) are device names there.
// A file with such a name can no longer be deleted in Explorer (audit run 10 pass 3, a3cd3-03). We put an underscore in front of them.
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/**
 * File name without Windows device names: "CON.stl" becomes "_CON.stl", all other names stay unchanged.
 * @param {string} name file name without path
 * @returns {string}
 */
export function windowsFileName(name) {
  return WINDOWS_DEVICE.test(name) ? `_${name}` : name;
}
