// Stand-in for a signed release on GitHub, only for the block "helper" of setup-check.ps1 in the throwaway Windows VM. Creates a key that lives as long
// as this program, puts its public part and this address into the installed update helper, signs the given setup and serves the release on 127.0.0.1.
//   node setup-check-release.mjs <folder update-helper> <Layerholm-Setup.exe> <release name> <port> [damaged]
// damaged: the signature does not fit. Prints "ready" when the release can be asked for.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const PROJECT = 'https://github.com/layerholm/layerholm';
const NAMESPACE = 'layerholm-release';
const KEY_BYTES = 32;
const [helper, setup, tag, port, damaged] = process.argv.slice(2);

/** A field of an SSH structure: length, then content. @param {Buffer|string} value @returns {Buffer} */
function packed(value) {
  const data = Buffer.from(value), length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, data]);
}

const pair = crypto.generateKeyPairSync('ed25519');
const publicKey = Buffer.concat([packed('ssh-ed25519'), packed(pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-KEY_BYTES))]);

/** Signature file as "ssh-keygen -Y sign" writes it. @param {string} text @returns {string} */
function signature(text) {
  const head = [packed(NAMESPACE), packed(''), packed('sha512')];
  const digest = crypto.createHash('sha512').update(text).digest();
  const raw = crypto.sign(null, Buffer.concat([Buffer.from('SSHSIG'), ...head, packed(digest)]), pair.privateKey);
  const blob = Buffer.concat([Buffer.from('SSHSIG'), Buffer.from([0, 0, 0, 1]), packed(publicKey), ...head, packed(Buffer.concat([packed('ssh-ed25519'), packed(raw)]))]);
  return `-----BEGIN SSH SIGNATURE-----\n${(blob.toString('base64').match(/.{1,70}/g) || []).join('\n')}\n-----END SSH SIGNATURE-----\n`;
}

const data = fs.readFileSync(setup);
const manifest = `layerholm-setup 1\nrelease=${tag}\nsha256=${crypto.createHash('sha256').update(data).digest('hex')}\nsize=${data.length}\n`;
const files = { 'layerholm-setup.txt': manifest, 'layerholm-setup.txt.sig': signature(damaged ? `${manifest} ` : manifest), 'Layerholm-Setup.exe': data };
const assets = Object.keys(files).map((name) => ({ name, browser_download_url: `${PROJECT}/releases/download/${tag}/${name}` }));
const release = JSON.stringify({ tag_name: tag, draft: false, prerelease: false, html_url: `${PROJECT}/releases/tag/${tag}`, body: '- Test', assets });

http.createServer((req, res) => {
  const url = String(req.url), name = url.slice(url.lastIndexOf('/') + 1);
  const body = url.startsWith('/api/') ? release : url.startsWith('/repo/') && Object.hasOwn(files, name) ? files[name] : null;
  res.writeHead(body === null ? 404 : 200);
  res.end(body || '');
}).listen(Number(port), '127.0.0.1', () => {
  const base = `http://127.0.0.1:${port}`;
  fs.writeFileSync(path.join(helper, 'release-signers'), `${NAMESPACE} namespaces="${NAMESPACE}" ssh-ed25519 ${publicKey.toString('base64')}\n`);
  fs.writeFileSync(path.join(helper, 'source.mjs'), `export const SOURCE = { repo: '${base}/repo', api: '${base}/api', protocol: 'http:' };\n`);
  console.log('ready');
});
