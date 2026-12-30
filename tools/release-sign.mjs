// Sign a built package and the Windows setup for the update helpers. Run it after the builds, on the computer that holds the private key:
//   node tools/release-sign.mjs --key <private key> --release v2026.12.24 [--package layerholm.tar.gz] [--without-setup]
// Writes layerholm-release.txt and layerholm-setup.txt, each with its .sig, next to the package. Layerholm-Setup.exe must lie there too.
// Upload all of them to the release. Both files are signed in one call, so the password of the key is asked for once.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tagValid, versionParts } from '../layerholm/lib/core/update-release.js';
import { ROOT, KEYGEN, NAMESPACE, MANIFEST, keyLines, manifestText, packageEntry } from './release-keys.mjs';
import { SETUP_FILE, SETUP_MANIFEST, setupManifestText, setupVersion } from './windows/update-helper/setup-manifest.mjs';

const USAGE = 'Usage: node tools/release-sign.mjs --key <private key> --release v2026.12.24 [--package layerholm.tar.gz] [--without-setup]';
/** Switch for a release that has no Windows setup on purpose */
const WITHOUT_SETUP = '--without-setup';

/** @param {string} message @returns {never} */
function stop(message) {
  console.error(message);
  process.exit(1);
}

/** Value after a switch. @param {string[]} args @param {string} name @returns {string} */
const value = (args, name) => (args.includes(name) ? args[args.indexOf(name) + 1] || '' : '');

/** Do both name the same release? @param {string} version @param {string} release @returns {boolean} */
const sameRelease = (version, release) => !!versionParts(version) && String(versionParts(version)) === String(versionParts(release));

/** The package must carry the version of this release. @param {string} file @param {string} release */
function versionMatches(file, release) {
  const version = packageEntry(file, 'layerholm/VERSION').trim();
  if (!sameRelease(version, release)) stop(`The package has version "${version}", not ${release}. Build it with LAYERHOLM_RELEASE=${release}.`);
}

/**
 * The Windows setup next to the package, checked for this release.
 * @param {string} folder
 * @param {string} release
 * @param {string[]} args
 * @returns {string} '' = signed without a setup on purpose
 */
function setupBeside(folder, release, args) {
  if (args.includes(WITHOUT_SETUP)) return '';
  const setup = path.join(folder, SETUP_FILE);
  if (!fs.existsSync(setup)) stop(`${setup} is missing. Build it (tools/windows/build.ps1), or sign without it on purpose: ${WITHOUT_SETUP}`);
  const version = setupVersion(fs.readFileSync(setup));
  if (!sameRelease(version, release)) stop(`${SETUP_FILE} has version "${version}", not ${release}. Build it with LAYERHOLM_RELEASE=${release}.`);
  return setup;
}

/** Does the signature fit a key that the package brings along? @param {string} file package @param {string} manifest */
function checkAgainstPackage(file, manifest) {
  const signers = packageEntry(file, 'layerholm/helper/release-signers');
  if (!keyLines(signers).length) stop('The package carries no public key (run tools/release-key.mjs, then build again).');
  const temp = `${manifest}.signers`;
  fs.writeFileSync(temp, signers);
  const r = spawnSync(KEYGEN, ['-Y', 'verify', '-f', temp, '-I', NAMESPACE, '-n', NAMESPACE, '-s', `${manifest}.sig`], { input: fs.readFileSync(manifest) });
  fs.rmSync(temp, { force: true });
  if (r.status !== 0) console.warn('Warning: the key used is NOT in the package. Intended only when the key is being replaced.');
}

/**
 * Write the small text file that vouches for one file of the release.
 * @param {string} file
 * @param {string} manifest text file to write
 * @param {(sha256: string, size: number) => string} text
 * @returns {string} manifest
 */
function manifestFor(file, manifest, text) {
  const data = fs.readFileSync(file);
  fs.rmSync(`${manifest}.sig`, { force: true });
  fs.writeFileSync(manifest, text(crypto.createHash('sha256').update(data).digest('hex'), data.length));
  return manifest;
}

/** Check the arguments, then do the work of this tool. @param {string[]} args */
function run(args) {
  const key = value(args, '--key'), release = value(args, '--release');
  const file = path.resolve(value(args, '--package') || path.join(ROOT, 'layerholm.tar.gz'));
  if (!key || !release) stop(USAGE);
  if (!tagValid(release)) stop(`"${release}" is not a release name (v2026.12.24 or v2026.12.24-2)`);
  if (!fs.existsSync(file)) stop(`${file} is missing (node tools/build-packages.mjs)`);
  versionMatches(file, release);
  const folder = path.dirname(file);
  const setup = setupBeside(folder, release, args);
  const manifests = [manifestFor(file, path.join(folder, MANIFEST), (sha256, size) => manifestText(release, sha256, size))];
  if (setup) manifests.push(manifestFor(setup, path.join(folder, SETUP_MANIFEST), (sha256, size) => setupManifestText(release, sha256, size)));
  if (spawnSync(KEYGEN, ['-Y', 'sign', '-f', key, '-n', NAMESPACE, ...manifests], { stdio: 'inherit' }).status !== 0) stop('Signing failed');
  for (const manifest of manifests) {
    checkAgainstPackage(file, manifest);
    console.log(`Signed: ${manifest} and ${manifest}.sig`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run(process.argv.slice(2));
