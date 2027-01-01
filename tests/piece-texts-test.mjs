// Texts and numbers per piece (lib/printing/piece-texts.js): off by default, ticked per piece, on the job slip, never for "view only",
// gone with the project or the customer and back from the trash.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/** One statement on the database of the test server. @param {string} text @param {...any} args @returns {any} */
function sql(text, ...args) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const row = db.prepare(text).get(...args);
  db.close();
  return row;
}
/** The stored texts of a queue entry. @param {number} id @returns {string} */
const stored = (id) => String(sql('SELECT piece_texts FROM planned_prints WHERE id = ?', id)?.piece_texts ?? '');
/** A project with one planned print. @param {string} name @param {Record<string, any>} [more] */
async function order(name, more = {}) {
  const project = (await api('POST', 'projects', { name, ...more })).body.id;
  const item = Number(sql("INSERT INTO planned_prints (project_id, name, qty, filaments, created_at) VALUES (?, 'Sign', 2, ?, '2026-12-01') RETURNING id",
    project, JSON.stringify([{ type: 'PLA', color: '#ff0000', used_g: 5 }])).id);
  return { project, item };
}
/** @param {number} id @param {any} body @param {string} [who] */
const put = (id, body, who) => api('PUT', `planned/${id}/pieces`, body, who);
/** The entry as the parts list of the project shows it. @param {number} project @param {string} [who] */
const listed = async (project, who) => (await api('GET', `planned?project_id=${project}`, undefined, who)).body.items[0].piece_texts;

/** Off by default, the list and the ticks, and what is refused. @param {number} item @param {number} project */
async function writes(item, project) {
  ok((await put(item, { texts: ['Anna'], before: [] })).status === 403, 'ab Werk aus → 403');
  await setFeatures(api, { piece_texts: true, job_slip: true });
  ok((await put(item, { texts: [' Anna ', '', 'VS-001'], before: [] })).status === 200, 'Texte gespeichert');
  ok((await listed(project)).map((p) => p.t).join('|') === 'Anna|VS-001', 'ohne Leerzeilen, in der Stückliste');
  ok((await put(item, { index: 1, text: 'VS-001', done: true })).status === 200 && (await listed(project))[1].done_by === 'chef', 'abgehakt mit Person');
  ok((await put(item, { index: 1, text: 'other', done: false })).status === 409, 'Haken auf veralteter Liste → 409');
  ok((await put(item, { texts: ['x'], before: [] })).status === 409, 'veraltete Liste überschreibt nichts');
  ok((await put(item, { texts: ['x'.repeat(61)], before: ['Anna', 'VS-001'] })).status === 400, 'zu lang → 400');
  await put(item, { texts: ['Anna', 'VS-001', 'Ben'], before: ['Anna', 'VS-001'] });
  ok((await listed(project)).map((p) => !!p.done_at).join() === 'false,true,false', 'Haken bleibt bei gleichem Text');
}

/** Job slip with the texts, and nothing of them for "view only". @param {number} item @param {number} project */
async function seen(item, project) {
  ok((await api('GET', `slips/${project}`)).body.parts[0].piece_texts.length === 3, 'Auftragszettel nennt sie');
  ok((await api('GET', `slips/print.html?ids=${project}`)).text.includes('VS-001'), 'auch auf Papier');
  await api('POST', 'users', { name: 'visitor', password: PW, role: 'view' });
  await api('POST', 'auth/login', { name: 'visitor', password: PW }, 'v');
  const theirs = [await listed(project, 'v'), (await api('GET', `slips/${project}`, undefined, 'v')).body,
    (await api('GET', `slips/print.html?ids=${project}`, undefined, 'v')).text, (await api('GET', 'queue/fit', undefined, 'v')).body];
  ok(!/Anna|VS-001/.test(JSON.stringify(theirs)), 'Nur ansehen: nirgends ein Text');
  ok((await api('GET', `planned/${item}/pieces`, undefined, 'v')).status === 403, 'Nur ansehen: Liste → 403');
}

/** The texts leave with the project and with the customer. @param {number} item @param {number} project */
async function goes(item, project) {
  await api('DELETE', `projects/${project}`);
  ok(stored(item) === '', 'Projekt gelöscht: Texte weg');
  const entry = (await api('GET', 'trash')).body.find((t) => t.label.includes('Taufe'));
  await api('POST', `trash/${entry.id}/restore`);
  ok(stored(item).includes('Anna'), 'Papierkorb bringt sie zurück');
  await setFeatures(api, { customers: true });
  const customer = (await api('POST', 'customers', { name: 'Erika Beispielfrau' })).body.id;
  const theirs = await order('Becher', { customer_id: customer });
  await put(theirs.item, { texts: ['Für Enkel Tom'], before: [] });
  const info = await api('GET', `sales/gdpr/${customer}`);
  ok(info.status === 200 && info.text.includes('Für Enkel Tom') && !info.text.includes('done_by'), 'Auskunft nennt die Texte');
  await api('POST', `sales/gdpr/${customer}`, { confirm: 'ANONYMISIEREN' });
  ok(stored(theirs.item) === '', 'Anonymisieren: Texte weg');
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(api, { queue: true });
  const { project, item } = await order('Taufe');
  await writes(item, project);
  await seen(item, project);
  await goes(item, project);
} finally {
  await S.stop();
}
