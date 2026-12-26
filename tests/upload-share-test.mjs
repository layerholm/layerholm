// Library uploads and the share: an empty or cut-off model file is refused, real variants are accepted; putting a file into the
// share never overwrites another one and never claims a copy that did not happen (model library and print archive); a folder name
// with a slash is refused; the link on a colour-swatch chip (…/T3) opens the variety instead of counting as an unknown chip.
// Invented test data only, own server with an empty temp data folder on 127.0.0.1.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { zipFiles } from '../layerholm/lib/util/zip.js';

const s = await startServer();
const call = client(s.H);
const share = path.join(s.data, 'printfiles', 'Drucke'), archive = path.join(s.data, 'archive');
/** Binary STL with one triangle. @param {number} extra bytes behind it @returns {Buffer} */
const binaryStl = (extra = 0) => { const b = Buffer.alloc(84 + 50 + extra); b.writeUInt32LE(1, 80); return b; };
/** Upload into the library. @param {string} name @param {Buffer} data */
const upload = (name, data) => call('POST', `library/upload?name=${name}`, data, 'a', 'application/octet-stream');
/** Read a file of the share. @param {string} name */
const inShare = (name) => fs.readFileSync(path.join(share, name), 'utf8');

/** Empty and cut-off files. */
async function refused() {
  const tmf = zipFiles([['3D/3dmodel.model', Buffer.from('<model/>')]]);
  const cases = [['empty.stl', Buffer.alloc(0), /leer/], ['empty.obj', Buffer.alloc(0), /leer/], ['cut.stl', binaryStl().subarray(0, 100), /STL/],
    ['text.3mf', Buffer.from('not a zip'), /3MF/], ['cut.3mf', tmf.subarray(0, tmf.length - 30), /3MF/]];
  for (const [name, data, sentence] of cases) {
    const answer = await upload(String(name), /** @type {Buffer} */ (data));
    ok(answer.status === 400 && /** @type {RegExp} */ (sentence).test(answer.body.error), `${name}: refused (${answer.status} ${answer.body.error})`);
  }
  ok((await call('GET', 'library')).body.items.length === 0, 'a refused upload leaves no model behind');
  for (const [name, data] of [['ok.3mf', tmf], ['exact.stl', binaryStl()], ['trailer.stl', binaryStl(2)], ['ascii.stl', Buffer.from('\ufeffsolid a\nendsolid a\n')]]) {
    ok((await upload(String(name), /** @type {Buffer} */ (data))).status === 201, `${name}: accepted`);
  }
}

/** Two models of the same file name with different content. */
async function library() {
  const first = (await upload('part.stl', Buffer.from('solid one\nendsolid one\n'))).body.id;
  const second = (await upload('part.stl', Buffer.from('solid two\nendsolid two\n'))).body.id;
  const a = (await call('POST', `library/${first}/share`)).body, again = (await call('POST', `library/${first}/share`)).body;
  ok(a.file === 'part.stl' && !a.present && again.present && again.file === 'part.stl', 'same content: named as already there');
  const b = (await call('POST', `library/${second}/share`)).body;
  ok(b.file === 'part (2).stl' && b.renamed && !b.present && inShare('part (2).stl').includes('two') && inShare('part.stl').includes('one'),
    `another content: new name, nothing overwritten (${JSON.stringify(b)})`);
  ok((await call('POST', `library/${second}/share`)).body.file === 'part (2).stl' && !fs.existsSync(path.join(share, 'part (3).stl')), 'and only once');
}

/** The same for the print archive. */
async function fromArchive() {
  fs.mkdirSync(archive, { recursive: true });
  fs.writeFileSync(path.join(archive, 'x.gcode.3mf'), 'archived');
  fs.writeFileSync(path.join(share, 'x.gcode.3mf'), 'newer!!!'); // same size, other content
  const r = (await call('POST', 'archive/restore', { file: 'x.gcode.3mf' })).body;
  ok(r.file === 'x (2).gcode.3mf' && inShare(r.file) === 'archived' && inShare('x.gcode.3mf') === 'newer!!!', `archive: new name (${JSON.stringify(r)})`);
}

/** Folder rename and the chip link. */
async function namesAndLinks() {
  await call('POST', 'library/folders', { action: 'create', name: 'Werkzeug' });
  const renamed = await call('POST', 'library/folders', { action: 'rename', from: 'Werkzeug', name: 'A/B' });
  ok(renamed.status === 400 && /Schrägstrich/.test(renamed.body.error), `slash refused (${renamed.status} ${renamed.body.error})`);
  const tag = (await call('POST', 'nfc/resolve', { uid: '04A1B2C3D4', url: 'http://lager.local/T3' })).body;
  ok(tag.known === true && tag.hash === '#variety?id=3', `variety link known (${JSON.stringify(tag)})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { library: true, nfc: true });
  await refused();
  await library();
  await fromArchive();
  await namesAndLinks();
} catch (err) {
  ok(false, `stopped: ${err.stack}`);
} finally {
  await s.stop();
}
