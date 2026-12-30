// The app says what it does not know: a settings value that cannot be read is named at its field and saving takes the default, a wish with pieces
// nobody prints again reads 7 of 10, the queue names a colour instead of its code, the send dialog names a roll whose rest is unknown.
import './offline.mjs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, APP_STARTED, screenShot } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
/** Run one statement on the database of the server. @param {string} sql @param {...any} args @returns {any[]} */
function sql(text, ...args) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return db.prepare(text).all(...args); } finally { db.close(); }
}
/** The stored margin. @returns {unknown} */
const margin = () => JSON.parse(String(sql("SELECT value FROM settings WHERE key = 'failure_markup_pct'")[0].value));
const today = new Date().toISOString().slice(0, 10);

/** A wish of 10, printed, then 3 lost and not printed again; a queue entry of a colour without a spool. @returns {Promise<number>} the entry */
async function seed() {
  await setFeatures(call, { queue: true, reprint_missing: true, waiting_list: true, printing: true, wishes: true, projects: true });
  sql("INSERT OR REPLACE INTO settings (key, value) VALUES ('failure_markup_pct', '\"much\"')");
  await call('POST', 'wishes', { title: 'Hook', qty: 10 });
  const wish = (await call('GET', 'wishes')).items[0].id;
  await call('POST', `wishes/${wish}/plan`);
  const entry = sql('SELECT id FROM planned_prints WHERE wish_id = ?', wish)[0].id;
  sql("UPDATE planned_prints SET name = 'Hook' WHERE id = ?", entry);
  await call('PUT', `planned/${entry}`, { done: true });
  await call('GET', 'wishes');
  const lost = (await call('POST', 'prints', { name: 'Hook', date: today, items: [], result: 'partial', parts_ok: 7, parts_total: 10 })).id;
  await call('POST', `reprints/${lost}`, { again: false });
  return sql("INSERT INTO planned_prints (name, qty, filaments, created_at) VALUES ('Lid', 1, ?, ?) RETURNING id",
    JSON.stringify([{ type: 'PETG', color: '#FF0000', used_g: 20 }]), today)[0].id;
}

/** Open every folded group. */
const UNFOLD = "(document.querySelectorAll('details').forEach((d) => { d.open = true; }), true)";
const FIELD = `document.querySelector('#set-form [name="failure_markup_pct"]')`;

/** The note at the settings field. @param {any} page @param {any} edge @param {any} at screen @returns {Promise<void>} */
async function settingsNote(page, edge, { tag, width }) {
  await page.open('#settings', FIELD);
  await page.inPage(UNFOLD);
  ok((await page.inPage(`${FIELD}.closest('label').innerText`)).includes('Gespeicherter Wert unlesbar.'), `${tag}: the field says it`);
  await edgeClean(edge, ok, `${tag}: settings`, width);
  await page.inPage(`(${FIELD}.scrollIntoView({ block: 'center' }), true)`);
  await screenShot(edge, `honest-field-${tag.replaceAll(' ', '-')}`);
}

/** The wish with pieces nobody prints again. @param {any} page @param {any} edge @param {any} at screen @returns {Promise<void>} */
async function wishCard(page, edge, { tag, width }) {
  await page.open('#wishes', `${APP_STARTED} && !!document.querySelector('[data-wexpand]')`);
  await page.inPage(`(document.querySelector('.wm-parts') || document.querySelector('[data-wexpand]').click(), true)`);
  await page.waitFor(`document.querySelector('.wm-parts')`);
  ok((await page.inPage(`document.querySelector('.wm-parts').textContent`)).includes('7 von 10 gedruckt, 3 nicht nachgedruckt'), `${tag}: the wish reads 7 of 10`);
  await edgeClean(edge, ok, `${tag}: wishes`, width);
  await page.shot(`honest-wish-${tag.replaceAll(' ', '-')}`);
}

/** Queue and send dialog. @param {any} page @param {any} edge @param {any} at screen @param {number} entry @returns {Promise<void>} */
async function queuePage(page, edge, { tag, width }, entry) {
  await page.open('#printer?t=queue', `document.querySelector('[data-qdel]')`);
  const text = await page.inPage(`document.querySelector('#view').textContent`);
  ok(text.includes('PETG Rot') && !text.includes('#FF0000'), `${tag}: the queue names the colour`);
  await edgeClean(edge, ok, `${tag}: queue`, width);
  await page.shot(`honest-queue-${tag.replaceAll(' ', '-')}`);
  await page.inPage(`(queueSendDialog({ id: ${entry}, file: 'lid.gcode', filaments: [] },
    { id: 1, name: 'Werkbank', missing: [], unweighed: ['eSun PETG Rot'], iface: 'klipper' }), true)`);
  await page.waitFor(`document.querySelector('#modal [name="own_risk"]')`);
  ok((await page.inPage(`document.querySelector('#modal').textContent`)).includes('eSun PETG Rot: Den Rest kennt die App nicht'), `${tag}: the send dialog says it`);
  await page.shot(`honest-send-${tag.replaceAll(' ', '-')}`);
}

/** Saving the untouched field stores the default, the note goes away. @param {any} page @returns {Promise<void>} */
async function save(page) {
  await page.open('#settings', `document.querySelector('#set-form [name="failure_markup_pct"]')`);
  ok(margin() === 'much', 'looking changes nothing');
  await page.inPage(`(document.querySelector('#set-form').requestSubmit(), true)`);
  ok(await waitUntil(() => margin() !== 'much', 30000, 100), `saving stores the default (${margin()})`);
  ok(!(await call('GET', 'settings')).unreadable_settings.length, 'nothing is unreadable any more');
}

const entry = await seed();
await edgeSession('edge-honest-', S, call, async (page, edge) => {
  await eachScreen(edge, async (at) => {
    await settingsNote(page, edge, at);
    await wishCard(page, edge, at);
    await queuePage(page, edge, at, entry);
  });
  await save(page);
});
