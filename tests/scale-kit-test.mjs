// Build the scale yourself: GET /api/scale-kit through the real server. Checked: permissions (not logged in, view-only, workshop, admin), area even with
// the scale feature switched off, content type and content disposition of the files, path tricks, never secrets.yaml, read only.
// Run: node tests/scale-kit-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, APP } from './helpers.mjs';

const server = await startServer();
const api = client(server.H);
const SECRET_WORD = 'NICHT-AUSLIEFERN';
const SOURCE = path.join(APP, '..', 'scale');
/**
 * File from scale/ as a buffer.
 * @param {string} rel path in scale/ with /
 * @returns {Buffer}
 */
function sourceFile(rel) { return fs.readFileSync(path.join(SOURCE, ...rel.split('/'))); }
/**
 * Make a request with a raw path (the client does not collapse %2e%2e).
 * @param {string} rest path behind /api/
 * @param {string} [who] account
 * @param {string} [method] HTTP method
 * @returns {Promise<{ status: number, headers: Headers, buf: Buffer, text: string }>}
 */
async function fetchKit(rest, who = 'a', method = 'GET') {
  const r = await fetch(`${server.H}/api/${rest}`, { method, headers: { cookie: api.jar[who] || '', origin: server.H } });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, headers: r.headers, buf, text: buf.toString('utf8') };
}
/**
 * Create accounts and log in.
 * @returns {Promise<void>}
 */
async function accounts() {
  const password = 'kit-test-password-17';
  ok((await api('POST', 'auth/setup', { name: 'chef', password })).status === 200, 'Admin angelegt');
  for (const [name, role, who] of [['shop', 'workshop', 'w'], ['viewer', 'view', 'v']]) {
    ok((await api('POST', 'users', { name, password, role })).status < 300, `Konto ${name} (${role})`);
    await api('POST', 'auth/login', { name, password }, who);
  }
}
/**
 * Area with the scale switched off, permissions of the accounts.
 * @returns {Promise<void>}
 */
async function rights() {
  const settings = await api('GET', 'settings');
  ok(!settings.body.ui?.features?.scale, 'Funktion Waage ist aus');
  ok((await fetchKit('scale/log')).status >= 400, 'Gegenprobe: die Waage selbst ist bei ausgeschalteter Funktion zu');
  const list = await fetchKit('scale-kit');
  const data = JSON.parse(list.text);
  ok(list.status === 200 && data.available && data.items.length >= 16, `Liste trotz ausgeschalteter Waage (${data.items?.length} Dateien)`);
  ok(!/printed-parts|secrets\.yaml/.test(list.text), 'Liste ohne Pfade und ohne secrets.yaml');
  ok((await fetch(`${server.H}/api/scale-kit/body-3mf`)).status === 401, 'ohne Anmeldung: 401');
  for (const [who, name] of [['a', 'Admin'], ['w', 'Werkstatt'], ['v', 'Nur ansehen']]) {
    const r = await fetchKit('scale-kit/body-3mf', who);
    // source guard: false hit. The bytes of the download from the running server are compared with the source file
    ok(r.status === 200 && r.buf.equals(sourceFile('printed-parts/scale-h2-body.3mf')), `${name}: lädt den Korpus`);
    ok((await fetchKit('scale-kit', who)).status === 200, `${name}: Liste`);
  }
  for (const method of ['POST', 'PUT', 'DELETE']) ok((await fetchKit('scale-kit/build', 'a', method)).status >= 400, `${method} abgewiesen`);
}
/**
 * Content-Type and Content-Disposition per file.
 * @returns {Promise<void>}
 */
async function headers() {
  const cases = [['body-3mf', 'printed-parts/scale-h2-body.3mf', /3dmanufacturing/, 'Waage-H2-Korpus.3mf'],
    ['ring-stl', 'printed-parts/scale-h2-round-cover-ring.stl', /^model\/stl/, 'Waage-H2-Abdeckring.stl'],
    ['soldering-plan', 'soldering-plan.pdf', /^application\/pdf/, 'soldering-plan.pdf'], ['firmware', 'firmware/layerholm-scale.yaml', /yaml/, 'layerholm-scale.yaml'],
    ['secrets-template', 'firmware/secrets.example.yaml', /yaml/, 'secrets.example.yaml'], ['build', 'BUILD.md', /markdown/, 'BUILD.md']];
  for (const [id, file, type, name] of cases) {
    const r = await fetchKit(`scale-kit/${id}`);
    const disposition = r.headers.get('content-disposition');
    // source guard: false hit. The bytes of the download from the running server are compared with the source file
    ok(r.status === 200 && r.buf.equals(sourceFile(file)), `${id}: Inhalt gleich der Quelle`);
    ok(type.test(r.headers.get('content-type') || ''), `${id}: Content-Type ${r.headers.get('content-type')}`);
    ok(disposition === `attachment; filename="${name}"` && r.headers.get('x-content-type-options') === 'nosniff', `${id}: Anhang ${name}, nosniff`);
  }
  ok(/^inline;/.test((await fetchKit('scale-kit/soldering-plan?view=1')).headers.get('content-disposition')), 'Lötplan mit ?view=1 zur Anzeige');
  ok(/^attachment;/.test((await fetchKit('scale-kit/body-stl?view=1')).headers.get('content-disposition')), 'STL bleibt auch mit ?view=1 ein Anhang');
}
/**
 * Path tricks and everything outside the list (with a real secrets.yaml in the folder).
 * @returns {Promise<void>}
 */
async function tricks() {
  const secret = path.join(SOURCE, 'firmware', 'secrets.yaml');
  const existed = fs.existsSync(secret);
  if (!existed) fs.writeFileSync(secret, `wifi_password: ${SECRET_WORD}\n`);
  const probes = ['secrets', 'secrets.yaml', 'firmware/secrets.yaml', 'test-paging', 'test-paging.mjs', '..%2Fserver.js', '%2e%2e%2fserver.js', '..%2f..%2fpackage.json',
    '..%5Cserver.js', '....//server.js', 'body-3mf/x', 'printed-parts/scale-h2-body.3mf', 'BUILD.md', 'build%00.md', '%00', 'constructor', '__proto__'];
  try {
    for (const probe of probes) {
      const r = await fetchKit(`scale-kit/${probe}`);
      ok(r.status >= 400 && !r.text.includes(SECRET_WORD) && !r.text.includes('createServer'), `Pfad-Trick ${probe}: nichts geliefert (${r.status})`);
    }
  } finally { if (!existed) fs.rmSync(secret, { force: true }); }
}

try {
  await accounts();
  await rights();
  await headers();
  await tricks();
} finally { await server.stop(); }
