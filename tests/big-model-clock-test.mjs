// Audit BT13B-3 and BT13B-4. A 3MF that is small on disk but huge unpacked must neither stop the server while it is read nor be parsed beyond the
// limit; the 3D view then says why. The status page must not report a backup whose time lies in the future as fine. A large G-code file is
// read at its start and end only. Counter-check: the old code parses on the main thread, has no limit and shows "vor -… min" with a green light.
// Run: node tests/big-model-clock-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const MB = 1024 * 1024;
const MESH_LIMIT = 200 * MB, BUSY_VERTICES = 700000;

/** ZIP with one deflated entry, enough for a 3MF model part. @returns {Buffer} */
function zipOne(name, data) {
  const packed = zlib.deflateRawSync(data, { level: 1 }), label = Buffer.from(name);
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(label.length, 26);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(label.length, 28);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + label.length, 12);
  end.writeUInt32LE(local.length + label.length + packed.length, 16);
  return Buffer.concat([local, label, packed, central, label, end]);
}

/** A 3MF with `count` vertices and triangles, padded to at least `pad` unpacked bytes. */
function model3mf(count, pad = 0) {
  const points = [], faces = [];
  for (let i = 0; i < count; i++) {
    points.push(`<vertex x="${i % 997}.5" y="${i % 991}.25" z="${i % 89}"/>`);
    faces.push(`<triangle v1="${i}" v2="${(i + 1) % count}" v3="${(i + 2) % count}"/>`);
  }
  const xml = `<model><resources><object id="1"><mesh><vertices>${points.join('')}</vertices><triangles>${faces.join('')}</triangles></mesh></object>`
    + '</resources><build><item objectid="1"/></build></model>';
  // padding that packs about 30:1, so the file does not count as a zip bomb (random text, repeating only beyond the deflate window)
  const block = Buffer.alloc(128 * 1024, ' ');
  block.write(crypto.randomBytes(3072).toString('base64'));
  return zipOne('3D/3dmodel.model', Buffer.concat([Buffer.from(xml), Buffer.alloc(Math.max(0, pad - xml.length), block)]));
}

const s = await startServer();
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'Password-for-the-test-9' });
await setFeatures(call, { library: true });
/** Upload a model file. @returns {Promise<Response>} */
const upload = (name, body) => fetch(`${s.H}/api/library/upload?name=${name}`, { method: 'POST', body,
  headers: { Cookie: call.jar.a, 'Content-Type': 'application/octet-stream', Origin: s.H } });

// ---- 1. the server keeps answering while a mesh is read
let done = false, longest = 0;
const busy = model3mf(BUSY_VERTICES);
const pings = (async () => {
  let last = Date.now();
  while (!done) {
    await fetch(`${s.H}/api/auth/me`, { headers: { Connection: 'close' } }).then((r) => r.arrayBuffer());
    longest = Math.max(longest, Date.now() - last);
    last = Date.now();
    await new Promise((r) => setTimeout(r, 20));
  }
})();
const started = Date.now();
const answer = await upload('busy.3mf', busy);
const took = Date.now() - started;
done = true;
await pings;
ok(answer.status === 200 || answer.status === 201, `upload of a busy 3MF works (${answer.status})`);
ok(longest < took / 2, `the server answers while the mesh is read (longest gap ${longest} ms of ${took} ms)`);
const busyId = (await answer.json()).id;
const view = await fetch(`${s.H}/api/library/${busyId}/mesh`, { headers: { Cookie: call.jar.a } });
ok(view.status === 200 && (await view.arrayBuffer()).byteLength > 0, 'its 3D view is there');

// ---- 2. beyond the limit on the unpacked size: no parsing, a sentence instead of the view
const huge = await upload('huge.3mf', model3mf(3, MESH_LIMIT + MB));
ok(huge.status === 200 || huge.status === 201, `upload of a huge 3MF still works (${huge.status})`);
const refused = await call('GET', `library/${(await huge.json()).id}/mesh`);
ok(refused.status === 422, `no 3D view for it (${refused.status})`);
ok(/zu groß/.test(refused.body?.error || '') && /Slicer/.test(refused.body?.error || ''), `the sentence says why (${refused.body?.error})`);

// ---- 3. a backup from the future is no good backup
const backups = path.join(s.data, 'backups');
const made = await call('POST', 'backups', {});
ok(made.status < 300, `a backup is written (${made.status})`);
const future = new Date(Date.now() + 7 * 365 * 24 * 3600 * 1000);
for (const file of fs.readdirSync(backups)) fs.utimesSync(path.join(backups, file), future, future);
const status = (await call('GET', 'status')).body;
const line = JSON.stringify(status).match(/\{[^{}]*"Nächtliche Sicherung"[^{}]*\}/)?.[0] || '';
ok(/Zukunft/.test(line) && !/vor -/.test(line), `the status says the time lies in the future (${line})`);
ok(/"warn"/.test(line), 'and does not show it as fine');

await s.stop();
process.exit(process.exitCode || 0);
