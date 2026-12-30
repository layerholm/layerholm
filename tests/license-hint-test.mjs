// Feature "license_hint": the license a model names is found over the print, the project and the product; known short names are explained,
// unknown ones shown word for word, none means nothing, and nothing is blocked. All data made up.
// Run: node tests/license-hint-test.mjs
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { licenseKind } from '../layerholm/lib/library/license-hint.js';

const PW = crypto.randomBytes(9).toString('hex');

for (const [text, kind] of [['CC BY-NC-SA 4.0', 'noSale'], ['BY-NC', 'noSale'], ['BY-ND', 'unchanged'], ['BY', 'named'], ['CC-BY-SA', 'shareAlike'],
  ['CC0', null], ['Public Domain', null], ['', null], ['Standard Digital File License', 'unknown'], ['Gekauft bei Kim, nicht weitergeben', 'unknown'],
  ['by me', 'unknown']]) ok(licenseKind(text) === kind, `„${text}“ → ${licenseKind(text)} (erwartet ${kind})`);

const S = await startServer(), api = client(S.H);
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
/** Run SQL on the server's database. @param {string} text @param {...any} values */
const sql = (text, ...values) => db.prepare(text).run(...values);
/** The hints for a query. @param {string} query @returns {Promise<any>} */
const hints = async (query) => (await api('GET', `license-hints?${query}`)).body.hints;

/** A model with a license, and a print, project and product that lead to it. */
function sample() {
  for (const [id, name, file, license] of [[1, 'Vase', 'vase.3mf', 'BY-NC'], [2, 'Hook', 'hook.stl', 'BY'], [3, 'Free', 'free.stl', 'CC0']]) {
    sql('INSERT INTO models (id, name, file, license, designer) VALUES (?, ?, ?, ?, ?)', id, name, file, license, 'Alex');
  }
  sql("INSERT INTO projects (id, name, created_at) VALUES (1, 'Shelf', '2026-12-01')");
  sql("INSERT INTO prints (id, name, date, file_name, project_id) VALUES (1, 'Vase', '2026-12-01', 'Vase.gcode.3mf', 1)");
  sql("INSERT INTO planned_prints (project_id, name, created_at, model_id) VALUES (1, 'Hook', '2026-12-01', 2)");
  sql("INSERT INTO products (id, name, model_id, created_at) VALUES (1, 'Hook', 2, '2026-12-01')");
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(api, { library: true, projects: true });
  ok((await api('GET', 'license-hints?print=1')).status === 404, 'ab Werk aus');
  await setFeatures(api, { license_hint: true });
  sample();
  const print = await hints('print=1');
  ok(print.length === 1 && print[0].model === 'Vase' && print[0].kind === 'noSale' && print[0].text.includes('Verkauf aus'), `Druck: ${JSON.stringify(print)}`);
  const project = await hints('project=1');
  ok(project.map((h) => h.model).sort().join() === 'Hook,Vase', `Projekt: Druck und geplante Datei (${project.map((h) => h.model)})`);
  const product = await hints('product=1');
  ok(product.length === 1 && product[0].text.includes('Alex'), `Produkt nennt den Urheber (${JSON.stringify(product)})`);
  ok((await hints('file=free.stl')).length === 0 && (await hints('file=vas.3mf')).length === 0 && (await hints('file=')).length === 0,
    'CC0, fremder Name, leer: nichts');
  ok((await api('POST', 'license-hints', {})).status >= 400, 'nur Lesen');
} finally {
  db.close();
  await S.stop();
}
