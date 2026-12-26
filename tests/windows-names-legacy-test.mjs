// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Upload paths and reserved Windows names (a3cd3-03): print file (workshop), model library, wish attachment (workshop) – CON/AUX/NUL… are saved with "_".
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const PW = 'test-passwort-123';
const STL = 'solid teil\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid teil\n';
const s = await startServer();
const call = client(s.H);
/**
 * Upload a file (raw data).
 * @param {string} path
 * @param {string} who account
 * @param {string} [content]
 * @returns {Promise<{ status: number, body: any }>}
 */
const high = (path, who, content = STL) => call('POST', path, content, who, 'application/octet-stream');
try {
  await call('POST', 'auth/setup', { name: 'admin', password: PW }, 'a');
  const st = (await call('GET', 'settings', undefined, 'a')).body;
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), wishes: true } } }, 'a');
  await setFeatures(call, { library: true }, 'a');

  const r1 = await high('printfiles/upload?name=AUX.3mf', 'a');
  ok(r1.status === 201 && r1.body.name === '_AUX.3mf', `Druckdatei AUX.3mf wird als _AUX.3mf gespeichert (${r1.status} ${JSON.stringify(r1.body)})`);
  const r2 = await high('printfiles/upload?name=CON.gcode.3mf', 'a');
  ok(r2.status === 201 && r2.body.name === '_CON.gcode.3mf', `CON.gcode.3mf → ${r2.body.name}`);
  const r3 = await high('printfiles/upload?name=teil.gcode.3mf', 'a');
  ok(r3.status === 201 && r3.body.name === 'teil.gcode.3mf', `Gegenprobe: gewöhnlicher Name bleibt (${r3.body.name})`);
  for (const n of ['_AUX.3mf', '_CON.gcode.3mf', 'teil.gcode.3mf']) await call('DELETE', `printfiles/${encodeURIComponent(n)}`, undefined, 'a');

  const m1 = await high('library/upload?name=NUL.stl', 'a');
  ok(m1.status === 201 && /^_NUL\.stl$/.test(m1.body.file || ''), `Bibliothek NUL.stl → ${m1.body.file} (${m1.status})`);
  const m2 = await high('library/upload?name=Dose.stl', 'a');
  ok(m2.status === 201 && m2.body.file === 'Dose.stl', `Gegenprobe Bibliothek: Dose.stl bleibt (${m2.body.file})`);

  const w = (await call('POST', 'wishes', { title: 'Haken' }, 'a')).body;
  const w1 = await high(`wishes/${w.id}/file?name=CON.stl`, 'a');
  ok(w1.status === 200 && w1.body.file_name === '_CON.stl', `Wunsch-Anhang CON.stl → ${w1.body.file_name} (${w1.status})`);
} catch (err) { ok(false, `Fehler: ${err.stack}`); }
await s.stop();
