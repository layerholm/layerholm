// Shared by the release tools: the public keys the update helper trusts (layerholm/helper/release-signers, format "allowed
// signers" of ssh-keygen) and the small signed file that goes with a release.
//   layerholm-release.txt      release name, SHA-256 and size of layerholm.tar.gz
//   layerholm-release.txt.sig  Ed25519 signature of that file (ssh-keygen -Y sign, namespace layerholm-release)
// The helper reads exactly these four lines (layerholm/helper/update-helper.sh, manifest_read). The Windows setup has a
// file of its own (tools/windows/update-helper/setup-manifest.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SIGNERS = path.join(ROOT, 'layerholm', 'helper', 'release-signers');
export const NAMESPACE = 'layerholm-release';
export const MANIFEST = 'layerholm-release.txt';
/** Git for Windows brings ssh-keygen and tar; SSH_KEYGEN overrides it */
export const KEYGEN = process.env.SSH_KEYGEN || gitTool('ssh-keygen');

/** A program that Git for Windows brings, otherwise the one on the PATH. @param {string} name @returns {string} */
function gitTool(name) {
  const file = `C:/Program Files/Git/usr/bin/${name}.exe`;
  return process.platform === 'win32' && fs.existsSync(file) ? file : name;
}

/** The key lines of a signers file (without comments and empty lines). @param {string} text @returns {string[]} */
export function keyLines(text) {
  return text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
}

/** Switch of build-packages.mjs that allows a release build without a key (the button update stays off in that package). */
export const WITHOUT_KEY = '--without-key';

/**
 * A build for a release (LAYERHOLM_RELEASE set) needs a public key in the package: without it the update helper of every installation refuses
 * every update.
 * @param {string|undefined} release
 * @param {string} signers content of release-signers
 * @param {string[]} args
 * @returns {string} why the build stops, or ''
 */
export function releaseKeyProblem(release, signers, args) {
  if (!release || keyLines(signers).length || args.includes(WITHOUT_KEY)) return '';
  return `No public key in layerholm/helper/release-signers, but LAYERHOLM_RELEASE=${release}: the package is not built.\n`
    + 'Create the key once (node tools/release-key.mjs <folder outside the repository>) and commit release-signers, '
    + `or build on purpose without a key: node tools/build-packages.mjs ${WITHOUT_KEY}`;
}

/** Line of a public key for the signers file. @param {string} publicKey content of the .pub file @returns {string} */
export function signerLine(publicKey) {
  const [type, key] = publicKey.trim().split(/\s+/);
  if (type !== 'ssh-ed25519' || !key) throw new Error('Not an Ed25519 public key');
  return `${NAMESPACE} namespaces="${NAMESPACE}" ${type} ${key}`;
}

/** Content of the signed file. @param {string} release @param {string} sha256 @param {number} size @returns {string} */
export function manifestText(release, sha256, size) {
  return `layerholm-release 1\nrelease=${release}\nsha256=${sha256}\nsize=${size}\n`;
}

/**
 * One file from a package, as text ('' if it is not in it). Run in the folder of the package: GNU tar would take "C:\…" for a
 * remote machine.
 * @param {string} file package
 * @param {string} entry path inside
 * @returns {string}
 */
export function packageEntry(file, entry) {
  try {
    return execFileSync('tar', ['-xzOf', path.basename(file), entry], { cwd: path.dirname(path.resolve(file)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return ''; /* not in the package */ }
}
