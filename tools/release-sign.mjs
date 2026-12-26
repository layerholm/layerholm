// Sign a built package for the update helper. Run it after build-packages.mjs, on the computer that holds the private key:
//   node tools/release-sign.mjs --key <private key> --release v2026.12.24 [--package layerholm.tar.gz]
// Writes layerholm-release.txt and layerholm-release.txt.sig next to the package. Upload all three files to the release.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tagValid, versionParts } from '../layerholm/lib/core/update-release.js';
import { ROOT, KEYGEN, NAMESPACE, MANIFEST, keyLines, manifestText, packageEntry } from './release-keys.mjs';

/** @param {string} message @returns {never} */
function stop(message) {
  console.error(message);
  process.exit(1);
}

/** Value after a switch. @param {string[]} args @param {string} name @returns {string} */
const value = (args, name) => (args.includes(name) ? args[args.indexOf(name) + 1] || '' : '');

/** The package must carry the version of this release. @param {string} file @param {string} release */
function versionMatches(file, release) {
  const version = packageEntry(file, 'layerholm/VERSION').trim();
  if (String(versionParts(version)) !== String(versionParts(release))) {
    stop(`The package has version "${version}", not ${release}. Build it with LAYERHOLM_RELEASE=${release}.`);
  }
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

/** Check the arguments, then do the work of this tool. @param {string[]} args */
function run(args) {
  const key = value(args, '--key'), release = value(args, '--release');
  const file = path.resolve(value(args, '--package') || path.join(ROOT, 'layerholm.tar.gz'));
  if (!key || !release) stop('Usage: node tools/release-sign.mjs --key <private key> --release v2026.12.24 [--package layerholm.tar.gz]');
  if (!tagValid(release)) stop(`"${release}" is not a release name (v2026.12.24 or v2026.12.24-2)`);
  if (!fs.existsSync(file)) stop(`${file} is missing (node tools/build-packages.mjs)`);
  versionMatches(file, release);
  const data = fs.readFileSync(file);
  const manifest = path.join(path.dirname(file), MANIFEST);
  fs.rmSync(`${manifest}.sig`, { force: true });
  fs.writeFileSync(manifest, manifestText(release, crypto.createHash('sha256').update(data).digest('hex'), data.length));
  if (spawnSync(KEYGEN, ['-Y', 'sign', '-f', key, '-n', NAMESPACE, manifest], { stdio: 'inherit' }).status !== 0) stop('Signing failed');
  checkAgainstPackage(file, manifest);
  console.log(`Signed: ${manifest} and ${manifest}.sig`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run(process.argv.slice(2));
