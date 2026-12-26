// All files below a folder, without node_modules and legacy folders (shared by tests that read the source of the repository).
import fs from 'node:fs';
import path from 'node:path';

/**
 * All files below a folder, without node_modules and legacy folders.
 * @param {string} dir folder
 * @returns {string[]}
 */
export function walkSource(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (!e.isDirectory()) return [p];
    return e.name === 'node_modules' || e.name === 'legacy' ? [] : walkSource(p);
  });
}
