// Stock follow-ups: what a deleted print, a spool in the trash, a spool without a known remainder and a spool opened by hand keep
// right over the API. Stock and usage log are checked after every step.
import { ok, setFeatures, sharedServer } from './helpers.mjs';

const { admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'Test-Passwort-1' });
const call = peer();

/** The spool as the server holds it. @param {number} id */
const spool = async (id) => (await call('GET', 'spools')).body.find((s) => s.id === id);
/** A new spool, answer is the id. @param {Record<string, any>} [more] */
const make = async (more = {}) => (await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, ...more })).body.id;
/** A print of these grams on one spool. @param {number} id @param {number} grams */
const print = async (id, grams) => (await call('POST', 'prints', { name: 'Vase', items: [{ spool_id: id, grams }] })).body.id;
/** Lines of the usage log of one spool: what the variety page counts. @param {number} id */
const used = async (id) => (await call('GET', `spoolusage/${id}`)).body;
/** Id of the newest trash entry. */
const lastTrash = async () => (await call('GET', 'trash')).body[0].id;

{ // grams of an old print changed while its spool lies in the trash
  const id = await make({ status: 'opened', remaining_g: 500 });
  const p = await print(id, 50);
  await call('DELETE', `spools/${id}`);
  const trashed = await lastTrash();
  const item = (await call('GET', `prints`)).body.find((x) => x.id === p).items[0];
  await call('PUT', `prints/${p}`, { items: [{ id: item.id, spool_id: id, grams: 80 }] });
  await call('POST', `trash/${trashed}/restore`);
  ok((await spool(id)).remaining_g === 420, `spool back from the trash shows the new grams (${(await spool(id)).remaining_g} g, expected 420)`);
  ok((await used(id)).total_g === 80, 'the print counts with the new grams');
  await call('DELETE', `prints/${p}?restore=1`);
  ok((await spool(id)).remaining_g === 500, 'deleting the print gives exactly the 80 g back');
}

{ // "please weigh" goes although the spool lies in the trash
  const id = await make({ status: 'opened', remaining_g: 50 });
  const p = await print(id, 100);
  ok((await spool(id)).weigh_g === 50, 'the print needed more than the spool had');
  await call('DELETE', `spools/${id}`);
  const trashed = await lastTrash();
  await call('DELETE', `prints/${p}?restore=1`);
  await call('POST', `trash/${trashed}/restore`);
  const back = await spool(id);
  ok(back.remaining_g === 50 && back.weigh_g === null, `restored: 50 g and no request to weigh (${back.remaining_g} g, weigh ${back.weigh_g})`);
}

{ // a deleted print of a spool without a known remainder does not count when the spool is used up
  const id = await make({ status: 'opened' });
  const p = await print(id, 100);
  await call('DELETE', `prints/${p}?restore=1`);
  const gone = await lastTrash();
  await call('PUT', `spools/${id}`, { status: 'empty' });
  /** Grams counted as used up. */
  const sum = async () => (await used(id)).rows.filter((r) => r.kind === 'empty').reduce((s, r) => s - r.grams, 0);
  ok(await sum() === 1000, `used up: the whole spool is counted (${await sum()} g)`);
  await call('POST', `trash/${gone}/restore`);
  ok(await sum() === 900 && (await used(id)).total_g === 100, `print restored: 900 g by hand and 100 g by the print (${await sum()} g)`);
  await call('DELETE', `prints/${p}?restore=1`);
  ok(await sum() === 1000, `print deleted again: the whole spool once more (${await sum()} g)`);
}

{ // opened by hand today: deleting the print of today keeps it opened
  const byHand = await make({ status: 'new' });
  await call('PUT', `spools/${byHand}`, { status: 'opened', remaining_g: 1000 });
  const p = await print(byHand, 100);
  await call('DELETE', `prints/${p}?restore=1`);
  const s = await spool(byHand);
  ok(s.status === 'opened' && s.remaining_g === 1000, `opened by hand stays opened (${s.status}, ${s.remaining_g})`);
  const created = await make({ status: 'opened', remaining_g: 1000 });
  const q = await print(created, 100);
  await call('DELETE', `prints/${q}?restore=1`);
  ok((await spool(created)).status === 'opened', 'a spool entered as opened stays opened too');
  const byPrint = await make({ status: 'new' });
  const r = await print(byPrint, 100);
  await call('DELETE', `prints/${r}?restore=1`);
  ok((await spool(byPrint)).status === 'new', 'a spool only the print opened is new again');
}

{ // the first weighing of a spool without a known remainder is a line of the log
  const id = await make({ status: 'opened' });
  await call('PUT', `spools/${id}`, { remaining_g: 800 });
  ok((await used(id)).last_weighed !== null, 'the first weighing is remembered');
}

{ // "gone for good" from a page that still shows a spool which came back meanwhile
  const id = await make({ status: 'opened', remaining_g: 640 });
  await call('PUT', `spools/${id}`, { status: 'empty', missing_at: '2026-12-20', missing_prev: 'opened|640' });
  await call('POST', 'stocktaking/restore', { id });
  const answer = await call('POST', 'stocktaking/dismiss', { id });
  ok(answer.status === 409, `the spool is back in stock: refused (${answer.status})`);
}

{ // booking a bill of materials with too little in stock names what was missing
  await setFeatures(call, { library: true });
  const part = (await call('POST', 'parts', { name: 'Magnet', stock: 3 })).body.id;
  const stl = Buffer.from('solid box\nendsolid box\n');
  const model = (await call('POST', 'library/upload?name=box.stl', stl, 'a', 'application/octet-stream')).body.id;
  await call('PUT', `parts/bom/${model}`, { items: [{ part_id: part, qty: 2 }] });
  const after = (await call('POST', `parts/bom/${model}`, { times: 4 })).body;
  ok(after[0]?.stock === 0 && after[0]?.missing === 5, `stock 0 and 5 missing named (${JSON.stringify(after)})`);
}

{ // a spool back from the trash shows the name its AMS has now
  const unit = (await call('POST', 'ams_units', { name: 'Alt', type: 'AMS 2 Pro', slots: 4 })).body.id;
  const id = await make({ status: 'opened', remaining_g: 300 });
  await call('POST', 'ams/load', { unit_id: unit, slot: 2, spool_id: id });
  ok((await spool(id)).location === 'Alt · Fach 2', `in the slot (${(await spool(id)).location})`);
  await call('DELETE', `spools/${id}`);
  const trashed = await lastTrash();
  await call('PUT', `ams_units/${unit}`, { name: 'Neu' });
  await call('POST', `trash/${trashed}/restore`);
  ok((await spool(id)).location === 'Neu · Fach 2', `restored with the new name (${(await spool(id)).location})`);
}

{ // opening by hand after a print was deleted is no weighing: the restored print is charged again
  const id = await make({ status: 'new' });
  const p = await print(id, 100);
  await call('DELETE', `prints/${p}?restore=1`);
  const gone = await lastTrash();
  await call('PUT', `spools/${id}`, { status: 'opened', remaining_g: 1000 });
  await call('POST', `trash/${gone}/restore`);
  ok((await spool(id)).remaining_g === 900, `the print is charged again (${(await spool(id)).remaining_g} g)`);
}
