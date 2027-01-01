// The trash and the rows that the database deletes along with a record (ON DELETE CASCADE): every such table has to come back with it.
// The tables are read from the database, so a new one that nobody put into the trash fails here. Run: node tests/trash-children-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, sharedServer } from './helpers.mjs';
import { put } from './legacy/old-commit.mjs';

const { s, peer } = await sharedServer();
const call = peer({ strictMode: true });
await call('POST', 'auth/setup', { name: 'chef', password: 'trash-children-password' });

/** @param {(db: DatabaseSync) => any} work */
function withDb(work) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { return work(db); } finally { db.close(); }
}

/** @type {{ child: string, parent: string, column: string }[]} */
const cascades = withDb((db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().flatMap((t) => db
  .prepare(`PRAGMA foreign_key_list("${t.name}")`).all().filter((k) => k.on_delete === 'CASCADE')
  .map((k) => ({ child: String(t.name), parent: String(k.table), column: String(k.from) }))));

/** A new roll. @returns {Promise<number>} */
const spool = () => call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20 }).then((r) => r.id);
/** Every way a record with such children goes into the trash: make one, then delete it. @type {Record<string, [string, () => Promise<[number, () => Promise<any>]>][]>} */
const WAYS = {
  spools: [
    ['roll deleted', async () => { const id = await spool(); return [id, () => call('DELETE', `spools/${id}`)]; }],
    ['purchase deleted', async () => {
      const id = await spool();
      const purchase = withDb((db) => {
        put(db, 'purchases', { shop: 'Laden', date: '2026-12-01' });
        const no = Number(db.prepare('SELECT MAX(id) AS n FROM purchases').get()?.n);
        db.prepare('UPDATE spools SET purchase_id = ? WHERE id = ?').run(no, id);
        return no;
      });
      return [id, () => call('DELETE', `purchases/${purchase}`)];
    }],
  ],
  projects: [['project deleted', async () => {
    const id = (await call('POST', 'projects', { name: 'Regal' })).id;
    return [id, () => call('DELETE', `projects/${id}`)];
  }]],
  prints: [['print deleted', async () => {
    const used = await spool();
    const id = (await call('POST', 'prints', { name: 'Teil', items: [{ spool_id: used, grams: 10 }] })).id;
    return [id, () => call('DELETE', `prints/${id}`)];
  }]],
};

ok(cascades.length >= 6, `tables that go along: ${cascades.map((c) => c.child).join(', ')}`);
for (const { child, parent } of cascades.filter((c) => !WAYS[c.parent])) ok(false, `${child} goes along with ${parent}: say here how ${parent} is deleted`);
for (const [parent, ways] of Object.entries(WAYS)) {
  for (const [label, make] of ways) {
    const [id, remove] = await make();
    const children = cascades.filter((c) => c.parent === parent);
    /** Rows of every child table of this record. */
    const rows = () => withDb((db) => children.map((c) => `${c.child}:${db.prepare(`SELECT COUNT(*) AS n FROM "${c.child}" WHERE "${c.column}" = ?`).get(id)?.n}`));
    withDb((db) => {
      for (const { child, column } of children) {
        if (db.prepare(`SELECT 1 FROM "${child}" WHERE "${column}" = ?`).get(id)) continue; // the app made one itself
        put(db, child, { [column]: id });
      }
    });
    const before = String(rows());
    const gone = await remove();
    ok(String(rows()) === String(children.map((c) => `${c.child}:0`)), `${label}: gone together (${rows()})`);
    await call('POST', `trash/${gone.trash_id}/restore`, {});
    ok(String(rows()) === before, `${label}: all come back (${before} -> ${rows()})`);
  }
}
