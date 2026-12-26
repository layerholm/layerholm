// Create the key that signs releases. The owner runs this once; the private key stays outside the repository and is protected
// with a password (ssh-keygen asks for it).
//   node tools/release-key.mjs <folder outside the repository> [--add]
// The public key is written into layerholm/helper/release-signers (commit that file). --add keeps the keys that are there
// (change of key: see docs/operations-and-packages.md). --signers <file> writes somewhere else (tests).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, SIGNERS, KEYGEN, keyLines, signerLine } from './release-keys.mjs';

const KEY_NAME = 'layerholm-release-key';

/** @param {string} message @returns {never} */
function stop(message) {
  console.error(message);
  process.exit(1);
}

/** Is the folder inside the repository? @param {string} folder @returns {boolean} */
export function insideRepository(folder) {
  const rel = path.relative(ROOT, path.resolve(folder));
  return !rel || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Does the key open without a password? @param {string} key @returns {boolean} */
function withoutPassword(key) {
  return spawnSync(KEYGEN, ['-y', '-P', '', '-f', key], { stdio: 'ignore', env: { ...process.env, SSH_ASKPASS_REQUIRE: 'never' } }).status === 0;
}

/** Add the public line to the signers file. @param {string} file @param {string} line @param {boolean} add */
function signersWrite(file, line, add) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (keyLines(text).length && !add) stop(`${file} already has a key. Use --add to keep it and add the new one.`);
  fs.writeFileSync(file, `${text.replace(/\n*$/, '')}\n${line}\n`);
}

/** Check the arguments, then do the work of this tool. @param {string[]} args */
function run(args) {
  const signersAt = args.indexOf('--signers');
  const signers = signersAt >= 0 ? args[signersAt + 1] : SIGNERS;
  const folder = args.find((a, i) => !a.startsWith('--') && (signersAt < 0 || i !== signersAt + 1));
  if (!folder) stop('Usage: node tools/release-key.mjs <folder outside the repository> [--add]');
  if (insideRepository(folder)) stop('The private key must not be inside the repository.');
  if (keyLines(fs.existsSync(signers) ? fs.readFileSync(signers, 'utf8') : '').length && !args.includes('--add')) {
    stop(`${signers} already has a key. Use --add to keep it and add the new one.`);
  }
  const key = path.join(folder, KEY_NAME);
  if (fs.existsSync(key) || fs.existsSync(`${key}.pub`)) stop(`${key} exists already, nothing is overwritten.`);
  fs.mkdirSync(folder, { recursive: true });
  console.log('Choose a password for the key (twice). Without it nobody can sign.');
  if (spawnSync(KEYGEN, ['-t', 'ed25519', '-a', '100', '-C', 'layerholm-release', '-f', key], { stdio: 'inherit' }).status !== 0) stop('ssh-keygen failed');
  if (withoutPassword(key)) {
    for (const f of [key, `${key}.pub`]) fs.rmSync(f, { force: true });
    stop('A key without password is not accepted; it has been deleted again.');
  }
  signersWrite(signers, signerLine(fs.readFileSync(`${key}.pub`, 'utf8')), args.includes('--add'));
  console.log(`Private key: ${key}  (keep it offline, make a copy in a second place, never upload it)`);
  console.log(`Public key written to ${signers} (commit this file).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run(process.argv.slice(2));
