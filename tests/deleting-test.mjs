// Deleting: what goes with the deleted item and what stays (linked library folders, queue, AI jobs, print archive, stock).
// One server for all parts; "chef" is the admin and "v" the view-only account. Run in this order: the queue part inserts small part 1.
import { ok, startServer, client, setFeatures, tempDir } from './helpers.mjs';
import { signInWithViewer, database } from './delete-helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';

const app = await startServer();
const call = client(app.H);
await signInWithViewer(call);

// ---------- delete-library-links ----------
// Linked library folders: deleting a linked model removes its file in that folder and nothing else; removing the link drops the models
// but keeps every file. "View only" and unknown ids change nothing.
{
  /** STL text. @param {string} name */
  const stl = (name) => `solid ${name}\nendsolid ${name}\n`;
  /** Write an STL file that looks finished (a just written one is left for the next pass). @param {string} dir @param {string} name */
  const put = (dir, name) => {
    const file = path.join(dir, `${name}.stl`);
    fs.writeFileSync(file, stl(name));
    const past = new Date(Date.now() - 3600000);
    fs.utimesSync(file, past, past);
  };
  /** Folder with two STL files. @param {string} label */
  const folderWith = (label) => {
    const dir = tempDir(`lh-links-${label}-`);
    for (const n of ['one', 'two']) put(dir, `${label}-${n}`);
    return dir;
  };
  /** All models of the library. */
  const models = async () => (await call('GET', 'library')).body.items;
  /** Model of a file name. @param {string} name */
  const named = async (name) => (await models()).find((m) => m.file === name || m.name === name);
  /** Cache folder of a model. @param {number} id */
  const cache = (id) => path.join(app.data, 'library', String(id));

  try {
    await setFeatures(call, { library: true });
    const own = Number((await call('POST', 'library/upload?name=own.stl', Buffer.from(stl('own')), 'a', 'application/octet-stream')).body.id);
    const nameless = await call('PUT', `library/${own}`, { name: '  ' });
    ok(nameless.status === 400 && nameless.body.error === 'Gib dem Modell einen Namen', 'model without a name is refused with a message', JSON.stringify(nameless.body));
    const [first, second] = [folderWith('first'), folderWith('second')];
    const source = (await call('POST', 'library/sources', { path: first })).body.id;
    const other = (await call('POST', 'library/sources', { path: second })).body.id;
    for (let i = 0; i < 100 && (await models()).length < 5; i++) await new Promise((r) => setTimeout(r, 100)); // step between two looks
    ok((await models()).length === 5, `five models: one uploaded, two per linked folder (${(await models()).length})`);

    const gone = await named('first-one');
    ok((await call('DELETE', `library/${gone.id}`, undefined, 'v')).status === 403 && fs.existsSync(path.join(first, 'first-one.stl')), 'linked file: view only refused');
    ok((await call('DELETE', 'library/999999')).status === 404, 'linked file: unknown model 404');
    ok((await call('DELETE', `library/${gone.id}`)).status === 200 && !fs.existsSync(path.join(first, 'first-one.stl')) && !(await named('first-one')),
      'linked file: model and its file gone');
    ok(fs.existsSync(path.join(first, 'first-two.stl')) && fs.existsSync(path.join(second, 'second-one.stl')), 'linked file: the other files stay');
    const late = await named('first-two');
    fs.rmSync(path.join(first, 'first-two.stl'));
    ok((await call('DELETE', `library/${late.id}`)).status === 200 && !(await named('first-two')), 'linked file already gone: the model still goes');

    put(first, 'first-three');
    await call('POST', `library/sources/${source}/scan`);
    const third = await named('first-three');
    fs.mkdirSync(cache(third.id), { recursive: true });
    ok((await call('DELETE', `library/sources/${source}`, undefined, 'v')).status === 403 && !!(await named('first-three')), 'link: view only refused');
    ok((await call('DELETE', 'library/sources/999999')).status === 404 && (await models()).length === 4, 'link: unknown id 404');
    const removed = await call('DELETE', `library/sources/${source}`);
    ok(removed.status === 200 && removed.body.sources.length === 1 && removed.body.sources[0].id === other, 'link removed, the other link stays');
    ok(!(await named('first-three')) && !fs.existsSync(cache(third.id)), 'link: its model and cache folder gone');
    ok(fs.existsSync(path.join(first, 'first-three.stl')), 'link: the file in the folder stays');
    ok(!!(await named('second-one')) && !!(await named('second-two')) && (await models()).some((m) => m.id === own), 'link: other models stay');
  } catch (e) {
    ok(false, `stopped: ${e.stack}`);
  }
}

// ---------- delete-queue-entry ----------
// Queue entry, AI job and print archive: deleting an entry takes its material with it and leaves the neighbour; a job goes with its id
// only; "restore from archive" copies the file into the share and never overwrites what lies there.
{
  /** Query or run on the app database. @param {(db: import('node:sqlite').DatabaseSync) => any} fn */
  const db = database(app);
  /** Rows of a query as text. @param {string} sql */
  const rows = (sql) => db((d) => d.prepare(sql).all().map((r) => Object.values(r).join(':')).join(','));

  /** Queue entry and its small parts. */
  async function queueEntry() {
    const [a, b] = ['Vase', 'Lampe'].map((name) => db((d) =>
      Number(d.prepare("INSERT INTO planned_prints (name, created_at) VALUES (?, '2026-12-01')").run(name).lastInsertRowid)));
    db((d) => d.exec(`INSERT INTO parts (id, name, created_at, updated_at) VALUES (1, 'Schraube', '2026-12-01', '2026-12-01');
      INSERT INTO planned_parts (planned_id, part_id, qty) VALUES (${a}, 1, 2), (${b}, 1, 4)`));
    /** Number of queue entries. */
    const entries = () => rows('SELECT id FROM planned_prints ORDER BY id');
    /** Number of material rows. */
    const parts = () => rows('SELECT planned_id, qty FROM planned_parts ORDER BY planned_id');
    ok((await call('DELETE', `planned/${a}`, undefined, 'v')).status === 403 && entries() === `${a},${b}`, 'queue: view only refused');
    await call('DELETE', 'planned/999999');
    ok(entries() === `${a},${b}` && parts() === `${a}:2,${b}:4`, 'queue: unknown id deletes nothing');
    ok((await call('DELETE', `planned/${a}`)).status === 200 && entries() === `${b}` && parts() === `${b}:4`, 'queue: entry and its material gone, the other one stays');
  }

  /** AI jobs (the parser needs Python, so the rows are written directly). */
  async function aiJobs() {
    db((d) => d.exec("INSERT INTO ai_jobs (status, mail, created_at) VALUES ('done', 'a', '2026-12-01'), ('error', 'b', '2026-12-02')"));
    const [a, b] = db((d) => d.prepare('SELECT id FROM ai_jobs ORDER BY id').all().map((r) => r.id));
    /** Number of AI jobs. */
    const jobs = () => rows('SELECT mail FROM ai_jobs ORDER BY id');
    ok((await call('DELETE', `ai/jobs/${a}`, undefined, 'v')).status === 403 && jobs() === 'a,b', 'job: view only refused');
    ok((await call('DELETE', 'ai/jobs/999999')).status === 404 && jobs() === 'a,b', 'job: unknown id 404');
    ok((await call('DELETE', `ai/jobs/${a}`)).status === 200 && jobs() === 'b' && db((d) => d.prepare('SELECT id FROM ai_jobs').get().id) === b,
      'job: only the named one gone');
  }

  /** Print archive back into the share. */
  async function archive() {
    const dir = path.join(app.data, 'archive'), share = path.join(app.data, 'printfiles', 'Drucke');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'part.gcode'), 'archived');
    /** Restore one archived file. */
    const restore = (file, who) => call('POST', 'archive/restore', { file }, who);
    ok((await restore('part.gcode', 'v')).status === 403 && !fs.existsSync(path.join(share, 'part.gcode')), 'archive: view only refused');
    ok((await restore('missing.gcode')).status === 404 && (await restore('../layerholm.db')).status >= 400 && !fs.existsSync(path.join(share, 'layerholm.db')),
      'archive: unknown file 404, a path out of the archive refused');
    const done = await restore('part.gcode');
    ok(done.status === 200 && done.body.file === 'part.gcode' && fs.readFileSync(path.join(share, 'part.gcode'), 'utf8') === 'archived', 'archive: file copied into the share');
    fs.writeFileSync(path.join(share, 'part.gcode'), 'newer');
    await restore('part.gcode');
    ok(fs.readFileSync(path.join(share, 'part.gcode'), 'utf8') === 'newer' && fs.readFileSync(path.join(dir, 'part.gcode'), 'utf8') === 'archived',
      'archive: a file of the same name in the share is kept');
  }

  try {
    await queueEntry();
    await aiJobs();
    await archive();
  } catch (e) {
    ok(false, `stopped: ${e.stack}`);
  }
}

// ---------- delete-stock-items ----------
// Deleting around the stock: shopping folder (with and without parts, trash and restore), found shop link with its price history,
// variety profile, compartment labels, printed lids. Every delete must hit only what it names, refuse "view only" and unknown ids.
{
  /** Query or run on the app database. @param {(db: import('node:sqlite').DatabaseSync) => any} fn */
  const db = database(app);
  /** Number of rows. @param {string} table @param {string} [where] */
  const count = (table, where = '1') => db((d) => Number(d.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get().n));
  /** Status of a call as view only. @param {string} method @param {string} url @param {any} [body] */
  const viewer = async (method, url, body) => (await call(method, url, body, 'v')).status;
  /** New shopping entry. @param {Record<string, any>} more */
  const shop = async (more) => (await call('POST', 'shopping', { kind: 'filament', manufacturer: 'Test', material: 'PLA', color: 'Rot', qty: 1, ...more })).body.id;

  /** Shopping folder: delete with parts (restorable) and keeping the parts. */
  async function folders() {
    const g1 = (await call('POST', 'shop_groups', { name: 'Vase' })).body.id, g2 = (await call('POST', 'shop_groups', { name: 'Lampe' })).body.id;
    const a = await shop({ group_id: g1 }), b = await shop({ group_id: g2 });
    ok(await viewer('DELETE', `shop_groups/${g1}?items=1`) === 403 && count('shop_groups') === 2 && count('shopping') === 2, 'folder: view only refused, nothing gone');
    ok((await call('DELETE', 'shop_groups/999999?items=1')).status === 404 && count('shopping') === 2, 'folder: unknown id 404');
    const gone = (await call('DELETE', `shop_groups/${g1}?items=1`)).body;
    ok(count('shop_groups', `id = ${g1}`) === 0 && count('shopping', `id = ${a}`) === 0 && count('shopping', `id = ${b} AND group_id = ${g2}`) === 1,
      'folder with parts: folder and its part gone, the other folder keeps its part');
    await call('POST', `trash/${gone.trash_id}/restore`);
    ok(count('shopping', `id = ${a} AND group_id = ${g1}`) === 1 && count('shop_groups', `id = ${g1}`) === 1, 'folder with parts: restored from the trash');
    const loose = (await call('DELETE', `shop_groups/${g1}`)).body;
    ok(count('shopping', `id = ${a} AND group_id IS NULL`) === 1 && count('shopping', `id = ${b} AND group_id = ${g2}`) === 1, 'folder only: the part stays, loose');
    await call('POST', `trash/${loose.trash_id}/restore`);
    ok(count('shopping', `id = ${a} AND group_id = ${g1}`) === 1, 'folder only: restoring puts the part back into it');
    return [a, b];
  }

  /** Shop link: its price history goes with it, others stay. @param {number} a @param {number} b */
  async function links(a, b) {
    for (const id of [a, b]) await call('POST', `shopping/${id}/links`, { links: [
      { url: `https://shop.invalid/${id}`, price: 10 }, { url: `https://other.invalid/${id}`, price: 12 }] });
    const link = db((d) => d.prepare('SELECT id FROM shop_links WHERE shopping_id = ? ORDER BY id').get(a)).id;
    const history = count('price_history');
    ok(await viewer('DELETE', `shopping/${a}/links/${link}`) === 403 && count('shop_links') === 4, 'link: view only refused');
    ok((await call('DELETE', `shopping/${b}/links/${link}`)).status === 404 && count('shop_links') === 4 && count('price_history') === history,
      'link: id of another entry 404, nothing gone');
    ok((await call('DELETE', `shopping/${a}/links/${link}`)).status === 200 && count('shop_links', `id = ${link}`) === 0 && count('shop_links') === 3,
      'link: only this link gone');
    ok(count('price_history', `shopping_id = ${a} AND link = ${100 + link}`) === 0 && count('price_history') === history - 1, 'link: only its price history gone');
  }

  /** Variety profile: only without spools in stock. */
  async function sorts() {
    db((d) => d.exec("INSERT INTO sorts (manufacturer, material, color) VALUES ('Alt', 'PLA', 'Green'), ('Alt', 'PETG', 'Green'), ('Full', 'PLA', 'Blau')"));
    await call('POST', 'spools', { manufacturer: 'Full', material: 'PLA', color: 'Blau' });
    const key = encodeURIComponent('Alt|PLA|Green');
    ok(await viewer('DELETE', `stockplus/sort?key=${key}`) === 403 && count('sorts', "manufacturer = 'Alt'") === 2, 'profile: view only refused');
    ok((await call('DELETE', `stockplus/sort?key=${encodeURIComponent('Full|PLA|Blau')}`)).status === 400 && count('sorts', "manufacturer = 'Full'") === 1,
      'profile: refused while a spool of the variety is in stock');
    await call('DELETE', `stockplus/sort?key=${encodeURIComponent('Gibt|es|nicht')}`);
    ok(count('sorts', "manufacturer IN ('Alt', 'Full')") === 3, 'profile: unknown key deletes nothing');
    ok((await call('DELETE', `stockplus/sort?key=${key}`)).status === 200 && count('sorts', "manufacturer = 'Alt' AND material = 'PLA'") === 0
      && count('sorts', "manufacturer = 'Alt' AND material = 'PETG'") === 1, 'profile: only the named one gone');
  }

  /** Compartment labels: print note and assignment go, the storage location stays. */
  async function labels() {
    await call('POST', 'locations', { name: 'Regal' });
    for (const code of ['A-1', 'A-2']) {
      await call('PUT', 'labels/map', { code, location: 'Regal' });
      db((d) => d.prepare("INSERT OR IGNORE INTO label_prints (mount, code, printed_at) VALUES ('flat', ?, '2026-12-01')").run(code));
    }
    ok(await viewer('POST', 'labels/delete', { codes: ['A-1'] }) === 403 && count('label_prints') === 2, 'labels: view only refused');
    ok((await call('POST', 'labels/delete', { codes: ['???'] })).status === 400 && count('label_map') === 2, 'labels: no valid code 400');
    ok((await call('POST', 'labels/delete', { codes: ['a-1', 'Z-9'] })).status === 200 && count('label_map', "code = 'A-1'") === 0 && count('label_prints', "code = 'A-1'") === 0,
      'labels: print note and assignment of the named code gone (case does not matter)');
    ok(count('label_map', "code = 'A-2'") === 1 && count('label_prints', "code = 'A-2'") === 1 && count('locations', "name = 'Regal'") === 1,
      'labels: the neighbour and the location stay');
  }

  /** Printed lids: numbers leave the spools, the counter goes back only past the highest ones. */
  async function lids() {
    const spools = [];
    for (let i = 0; i < 4; i++) spools.push((await call('POST', 'spools', { manufacturer: 'Lid', material: 'PLA', color: `F${i}` })).body.id);
    ok((await call('GET', 'labels/cap.3mf?count=4')).status === 200, 'lids: four printed');
    for (let i = 0; i < 4; i++) await call('POST', `caps/${i + 1}/assign`, { spool_id: spools[i] });
    /** Numbers of the lids. */
    const caps = () => db((d) => d.prepare("SELECT cap_no FROM spools WHERE manufacturer = 'Lid' ORDER BY id").all().map((r) => r.cap_no));
    ok(JSON.stringify(caps()) === '[1,2,3,4]', 'lids: assigned');
    ok(await viewer('POST', 'caps/delete', { nos: '2' }) === 403 && JSON.stringify(caps()) === '[1,2,3,4]', 'lids: view only refused');
    ok((await call('POST', 'caps/delete', { nos: 'xyz' })).status === 400 && JSON.stringify(caps()) === '[1,2,3,4]', 'lids: unreadable numbers 400');
    const middle = (await call('POST', 'caps/delete', { nos: '2' })).body;
    ok(JSON.stringify(caps()) === '[1,null,3,4]' && middle.last === 4, `lids: middle number off its spool only, counter stays (${middle.last})`);
    const top = (await call('POST', 'caps/delete', { nos: '3-4' })).body;
    ok(JSON.stringify(caps()) === '[1,null,null,null]' && top.last === 1, `lids: highest numbers give the counter back, the noted gap too (${top.last})`);
  }

  try {
    const [a, b] = await folders();
    await links(a, b);
    await sorts();
    await labels();
    await lids();
  } catch (e) {
    ok(false, `stopped: ${e.stack}`);
  }
}

await app.stop();
