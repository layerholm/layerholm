// Model library: folders (create, rename, dissolve) and the multi-selection. Dissolving a folder never deletes models; deleting removes
// exactly the chosen models together with their files.
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const app = await startServer();
const call = client(app.H);

/** STL upload, answers the new id. @param {string} name */
const upload = async (name) => {
  const answer = await call('POST', `library/upload?name=${name}`, Buffer.from(`solid ${name}\nendsolid ${name}\n`), 'a', 'application/octet-stream');
  ok(answer.status === 201, `${name} uploaded (${answer.status})`);
  return Number(answer.body.id);
};
/** All models of the library. */
const models = async () => (await call('GET', 'library', undefined, 'a')).body.items;
/** Model by id. @param {number} id */
const model = async (id) => { const all = await models(); return (all.models || all.items || all).find((m) => m.id === id); };
/** Folder of the model on disk. @param {number} id */
const onDisk = (id) => fs.existsSync(path.join(app.data, 'library', String(id)));

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'Test-Passwort-1' }, 'a');
  await setFeatures(call, { library: true }, 'a');
  const [a, b, c] = [await upload('a.stl'), await upload('b.stl'), await upload('c.stl')];
  /** Folder action. @param {object} body */
  const folders = (body) => call('POST', 'library/folders', body, 'a');
  /** Multi-selection. @param {object} body */
  const batch = (body) => call('POST', 'library/batch', body, 'a');

  await folders({ action: 'create', name: 'Werkzeug' });
  await folders({ action: 'create', name: 'Halter', parent: 'Werkzeug' });
  await batch({ ids: [a], action: 'move', folder: 'Werkzeug' });
  await batch({ ids: [b], action: 'move', folder: 'Werkzeug/Halter' });
  const renamed = await folders({ action: 'rename', from: 'Werkzeug', name: 'Tools' });
  ok(renamed.status === 200 && (await model(a)).folder === 'Tools' && (await model(b)).folder === 'Tools/Halter' && !(await model(c)).folder,
    'rename: models and subfolders follow, others stay');
  ok((await folders({ action: 'delete', from: 'Tools/Halter' })).status === 200 && (await model(b)).folder === 'Tools' && onDisk(b),
    'dissolve subfolder: the model moves up and keeps its file');
  await folders({ action: 'delete', from: 'Tools' });
  ok(!(await model(a)).folder && !(await model(b)).folder && onDisk(a) && onDisk(b), 'dissolve top folder: models have no folder, files stay');
  ok((await folders({ action: 'rename', from: 'x', name: '' })).status === 400 && (await folders({ action: 'nope', from: 'x' })).status === 400,
    'empty name and unknown action: 400');

  await batch({ ids: [a, b], action: 'tag', tag: 'alpha,Probe' });
  await batch({ ids: [a], action: 'untag', tag: 'probe' });
  ok(String((await model(a)).tags) === 'alpha' && /probe/i.test((await model(b)).tags), `tags set and removed (${(await model(a)).tags} | ${(await model(b)).tags})`);
  ok((await batch({ ids: [], action: 'delete' })).status === 400 && (await batch({ ids: [a], action: 'nope' })).status === 400, 'no selection, unknown action: 400');

  const gone = await batch({ ids: [a, b, 999999], action: 'delete' });
  ok(gone.status === 200 && gone.body.n === 2, `two models deleted (${gone.body.n})`);
  ok(!(await model(a)) && !(await model(b)) && !onDisk(a) && !onDisk(b), 'deleted models and their files are gone');
  ok(!!(await model(c)) && onDisk(c), 'the model that was not chosen stays');
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await app.stop();
}
