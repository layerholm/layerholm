// Is there a network share to the print folder? The interface only speaks of a "Freigabe" where one exists (GET version, field share).
import fs from 'node:fs';
import path from 'node:path';

/** Samba's configuration; install.sh writes the share `druckdateien` into it. */
const SMB_CONF = '/etc/samba/smb.conf';

/** Real path of a folder, or the path as written when it cannot be read. @param {string} folder @returns {string} */
function realFolder(folder) {
  try { return fs.realpathSync(folder); } catch { return path.resolve(folder); } // not there (yet): compare the path as written
}

/** Folder of the share `druckdateien` in smb.conf, '' without the file or the share. @param {string} smbConf @returns {string} */
function sambaSharePath(smbConf) {
  let text;
  try { text = fs.readFileSync(smbConf, 'utf8'); } catch { return ''; } // no Samba, or unreadable: the app knows of no share
  const section = text.split(/^(?=[ \t]*\[)/m).find((part) => /^[ \t]*\[druckdateien\]/i.test(part));
  return /^[ \t]*path[ \t]*=[ \t]*(.+?)[ \t]*$/im.exec(section || '')?.[1] || '';
}

/**
 * The network share the app knows of. Home Assistant: the print folder lies in /share (not with the private inbox). Linux: smb.conf has the
 * share of install.sh and it points at the folder the app uses. Windows, Docker and everything unknown: none.
 * @param {string} platform kind of installation (Windows, Docker, Home Assistant, Linux)
 * @param {string} shareDir folder of the print files (PRINTFILES_DIR)
 * @param {{ env?: Record<string, string|undefined>, smbConf?: string }} [options] environment and Samba configuration
 * @returns {'samba'|'ha'|'none'}
 */
export function printShare(platform, shareDir, { env = process.env, smbConf = SMB_CONF } = {}) {
  if (platform === 'Home Assistant') return env.PRINTFILES_PRIVATE !== '1' && String(shareDir).startsWith('/share/') ? 'ha' : 'none';
  if (platform !== 'Linux') return 'none';
  const shared = sambaSharePath(smbConf);
  return shared && realFolder(shared) === realFolder(shareDir) ? 'samba' : 'none';
}
