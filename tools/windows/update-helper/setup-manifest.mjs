// The signed text file for Layerholm-Setup.exe and the version a setup carries. Shared by the release tool and the update helper.
//   layerholm-setup.txt      release name, SHA-256 and size of Layerholm-Setup.exe (exactly four lines)
//   layerholm-setup.txt.sig  signature of that file
// Its first line differs from layerholm-release.txt (Linux package), so neither file can stand in for the other. The Linux file
// stays as it is: helpers that are already installed accept exactly its four lines.
export const SETUP_FILE = 'Layerholm-Setup.exe';
export const SETUP_MANIFEST = 'layerholm-setup.txt';
const FIRST_LINE = 'layerholm-setup 1';
/** Largest setup the helper loads */
const SETUP_MAX = 300 * 1024 * 1024;

/** Content of the signed file. @param {string} release @param {string} sha256 @param {number} size @returns {string} */
export function setupManifestText(release, sha256, size) {
  return `${FIRST_LINE}\nrelease=${release}\nsha256=${sha256}\nsize=${size}\n`;
}

/**
 * Read the signed file: exactly the four lines, and for this release.
 * @param {string} text
 * @param {string} release
 * @returns {{ sha256: string, size: number }|null}
 */
export function setupManifestRead(text, release) {
  const found = /^layerholm-setup 1\nrelease=([\w.-]{1,40})\nsha256=([0-9a-f]{64})\nsize=([1-9]\d{0,9})\n$/.exec(text);
  if (!found || found[1] !== release || Number(found[3]) > SETUP_MAX) return null;
  return { sha256: found[2], size: Number(found[3]) };
}

/**
 * The product version in the file properties of a Windows program. The setup carries the version line of the program there
 * (VersionInfoProductTextVersion in layerholm.iss), so a setup can be told apart without starting it.
 * @param {Buffer} exe
 * @returns {string} '' if there is none
 */
export function setupVersion(exe) {
  const name = Buffer.from('ProductVersion\0', 'utf16le');
  const at = exe.indexOf(name);
  if (at < 0) return '';
  // zero characters fill up to the value, which ends with one again
  const rest = exe.subarray(at + name.length, at + name.length + 200).toString('utf16le');
  return (/^\0*([^\0]*)\0/.exec(rest)?.[1] || '').trim();
}
