// Layer preview on a real server: the three places a file lies, plates, who may see it, the switches, messages for files that cannot be shown.
// Run: node tests/layer-preview-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { bambu, cura, sliced3mf, square } from './layer-files.mjs';
import { zipBuild } from './zip-build.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
const RAW = 'application/octet-stream';

/** GET the preview. @param {string} query @param {string} [who] */
const look = (query, who = 'a') => call('GET', `layers?${query}`, undefined, who);
/** GET one layer. @param {string} query @param {string} [who] */
const layer = (query, who = 'a') => call('GET', `layers/data?${query}`, undefined, who);
/** Plan a file into the queue and return the id of the entry. @param {string} name @param {string|Buffer} content */
async function plan(name, content) {
  const before = (await call('GET', 'queue/fit')).body.map((e) => e.id);
  const added = await call('POST', `planned/upload?name=${name}`, Buffer.from(content), 'a', RAW);
  ok(added.status < 300, `${name} planned (${added.status}) ${added.status < 300 ? "" : added.text}`);
  return (await call('GET', 'queue/fit')).body.map((e) => e.id).find((id) => !before.includes(id));
}

try {
  ok((await call('POST', 'auth/setup', { name: 'chef', password: PW })).status === 200, 'admin');
  for (const [name, role] of [['work', 'workshop'], ['viewer', 'view']]) {
    ok((await call('POST', 'users', { name, password: PW, role })).status < 300, `account ${role}`);
    await call('POST', 'auth/login', { name, password: PW }, name[0]);
  }
  await setFeatures(call, { queue: true, library: true, archive: true });

  // ---- queue: a sliced 3MF with two plates ----
  const two = await plan('two.gcode.3mf', sliced3mf([bambu(3), cura()]));
  const q = `src=queue&id=${two}`;
  const first = (await look(q)).body;
  ok(first.plates?.join() === '1,2' && first.plate === 1 && first.layers.join() === '0.2,0.4,0.6', `plate 1: ${JSON.stringify(first).slice(0, 200)}`);
  ok(first.colors.join() === '#FF0000,#00FF00' && first.types === true && first.bed.join() === '0,0,256,256' && first.step === 0.05, 'colours, kinds, bed');
  const second = (await look(`${q}&plate=2`)).body;
  ok(second.plate === 2 && second.layers.join() === '0.27,0.47', 'plate 2 on request');
  const data = await layer(`${q}&plate=1&n=1`);
  ok(data.status === 200 && data.headers.get('content-type') === RAW && data.buf.length > 20 && data.headers.get('x-content-type-options') === 'nosniff', 'one layer as bytes');
  for (const n of ['3', '-1', 'x', '1.5', '__proto__', 'length']) ok((await layer(`${q}&plate=1&n=${n}`)).status === 404, `layer „${n}“ does not exist`);

  // ---- who may see it ----
  for (const [who, label] of [['w', 'workshop'], ['v', 'view only']]) ok((await look(q, who)).status === 200 && (await layer(`${q}&n=0`, who)).status === 200, `${label} sees it`);
  for (const way of ['layers?', 'layers/data?']) ok((await fetch(`${s.H}/api/${way}${q}&n=0`)).status === 401, `not signed in: ${way} closed`);
  ok((await call('POST', `layers?${q}`, {})).status >= 400, 'read only: no POST');

  // ---- library ----
  const up = await call('POST', 'library/upload?name=part.gcode.3mf', sliced3mf([bambu(2)]), 'a', RAW);
  const model = (await look(`src=library&id=${up.body.id}`)).body;
  ok(up.status < 300 && model.layers?.length === 2 && model.name.endsWith('.3mf'), `library (${up.status}) ${JSON.stringify(model).slice(0, 150)}`);

  // ---- print archive ----
  fs.mkdirSync(path.join(s.data, 'archive'), { recursive: true });
  fs.writeFileSync(path.join(s.data, 'archive', 'old.gcode'), cura());
  fs.writeFileSync(path.join(s.data, 'secret.gcode'), cura());
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  /** A print with this archived file name. @param {string} file */
  const print = (file) => Number(db.prepare('INSERT INTO prints (name, date, duration_s, success, grams, cost_total, file_name) VALUES (?, ?, 600, 1, 5, 1, ?)')
    .run(file, '2026-12-01', file).lastInsertRowid);
  const [old, gone, trick] = [print('old.gcode'), print('gone.gcode'), print('../secret.gcode')];
  db.close();
  ok((await look(`src=archive&id=${old}`)).body.layers?.length === 2, 'archived file');
  for (const [what, query] of [['file gone', `src=archive&id=${gone}`], ['path in the database', `src=archive&id=${trick}`], ['no such entry', 'src=queue&id=99999'],
    ['unknown source', `src=__proto__&id=${two}`], ['path as id', 'src=queue&id=../secret.gcode'], ['no source', `id=${two}`]]) {
    ok((await look(query)).status === 404, `${what}: 404`);
  }

  // ---- files that cannot be shown (the queue refuses most of them at upload: here they lie in the archive) ----
  /** A print whose archived file has this content. @param {string} name @param {string|Buffer} content */
  const archived = (name, content) => {
    fs.writeFileSync(path.join(s.data, 'archive', name), content);
    const d = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    try {
      return Number(d.prepare('INSERT INTO prints (name, date, duration_s, success, grams, cost_total, file_name) VALUES (?, ?, 600, 1, 5, 1, ?)')
        .run(name, '2026-12-01', name).lastInsertRowid);
    } finally { d.close(); }
  };
  for (const [name, content, words] of [['empty.gcode', '; only a comment\n', /keine Druckbahnen/], ['project.3mf', zipBuild([['3D/3dmodel.model', '<m/>']]), /nicht geslict/],

    ['bomb.gcode.3mf', zipBuild([['Metadata/plate_1.gcode', Buffer.alloc(40 * 1024 * 1024)]]), /Zip-Bombe/],
    ['cut.gcode.3mf', sliced3mf([bambu(2)]).subarray(0, 300), /Keine gültige 3MF/]]) {
    const got = await look(`src=archive&id=${archived(name, content)}`);
    ok(got.status === 422 && words.test(got.body.error), `${name}: ${got.status} ${got.body.error}`);
  }
  const nan = await look(`src=archive&id=${archived('nan.gcode', `M83\n;LAYER:0\n${square(0, 0)}\nG1 XNaN E1\n${'y'.repeat(2_000_000)}\n`)}`);
  ok(nan.status === 200 && nan.body.layers.length === 1, 'endless line and NaN: the rest is shown');
  ok((await call('GET', 'queue/fit')).status === 200, 'the server answers as before');

  // ---- a file that changed is read anew ----
  fs.appendFileSync(path.join(s.data, 'archive', 'old.gcode'), ';LAYER:2\nG1 Z0.67\nG1 X40 Y40 E9\n');
  ok((await look(`src=archive&id=${old}`)).body.layers?.length === 3, 'changed file: three layers now');

  // ---- switches ----
  for (const [key, query] of [['queue', q], ['library', `src=library&id=${up.body.id}`], ['archive', `src=archive&id=${old}`]]) {
    await setFeatures(call, { [key]: false });
    ok((await look(query)).status >= 400 && (await layer(`${query}&n=0`)).status >= 400, `${key} off: its files stay closed`);
    await setFeatures(call, { [key]: true });
  }
  await setFeatures(call, { layer_preview: false });
  const off = await look(q);
  ok(off.status === 403 && /ausgeschaltet/.test(off.body.error) && (await layer(`${q}&n=0`)).status === 403, `feature off: ${off.status}`);
} finally { s.srv.kill(); }
