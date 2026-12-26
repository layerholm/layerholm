// `node --import=<this file> server.js`: renaming a file whose name starts with "cross-device" fails like a move between two drives (EXDEV).
import fs from 'node:fs';
import path from 'node:path';

const rename = fs.renameSync;
/** renameSync that reports another drive for the marked files. @param {any} from @param {any} to */
fs.renameSync = (from, to) => {
  if (path.basename(String(from)).startsWith('cross-device')) throw Object.assign(new Error('EXDEV: cross-device link not permitted'), { code: 'EXDEV' });
  rename(from, to);
};
