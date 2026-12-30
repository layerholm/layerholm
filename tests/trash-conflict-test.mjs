// "Zurückholen" from the trash when someone else has meanwhile taken the name, lid, chip or place, and prints and spools brought back in any
// order (audit run 19, p19c M2, M3, M5, N2, N3).
import { ok } from './helpers.mjs';
import { trashServer } from './trash-helpers.mjs';

const world = await trashServer({ undo: true, sealed: true });
const { add, spool, inDb, must, call } = { add: world.add.bind(world), spool: world.spool.bind(world), inDb: world.inDb.bind(world), must: world.must, call: world.call };
/** @param {number} id @param {number} [grams] */
const print = (id, grams = 100) => must('POST', 'prints', { name: 'Halter', items: [{ spool_id: id, grams }] });
/** Delete and answer the trash id. @param {string} what */
const drop = async (what) => (await must('DELETE', what)).trash_id;
/** @param {number} trashId */
const back = (trashId) => call('POST', `trash/${trashId}/restore`);
/** Write straight into the database (things the app sets through devices). @param {string} sql @param {...any} args */
const sql = (sql, ...args) => inDb((db) => db.prepare(sql).run(...args));

/** A storage location whose name is in use again. */
async function location() {
  const old = await must('POST', 'locations', { name: 'Kiste Ö' });
  const trashId = await drop(`locations/${old.id}`);
  const fresh = await must('POST', 'locations', { name: 'kiste ö' });
  const answer = await back(trashId);
  ok(answer.status === 409 && /gibt es schon wieder/.test(answer.body.error), `taken location name: ${answer.status} ${answer.body.error}`);
  await must('DELETE', `locations/${fresh.id}`);
  ok((await back(trashId)).status === 200, 'after the new one is gone the old one comes back');
}

/** Used up or weighed while the print was gone: bringing it back counts nothing twice. */
async function countedOnce() {
  for (const [what, body, gone] of [['used up', { status: 'empty' }, 600], ['weighed', { remaining_g: 300 }, 300]]) {
    const s = await add({ remaining_g: 600 }), p = await print(s.id);
    const trashId = await drop(`prints/${p.id}?restore=1`);
    await must('PUT', `spools/${s.id}`, body);
    await back(trashId);
    const used = inDb((db) => db.prepare('SELECT ROUND(-SUM(delta_g), 2) AS g FROM usage_log WHERE spool_id = ?').get(s.id).g);
    ok(used === gone, `${what} while the print was gone: ${used} g consumed, expected ${gone}`);
  }
}

/** A print whose credit was capped at the size of the spool. */
async function capped() {
  const s = await add({ remaining_g: 1000 });
  const p = await print(s.id, 200);
  await must('PUT', `spools/${s.id}`, { remaining_g: 950 });
  const trashId = await drop(`prints/${p.id}?restore=1`);
  ok((await spool(s.id)).remaining_g === 1000, 'credit is capped at the full spool');
  await back(trashId);
  ok((await spool(s.id)).remaining_g === 950, `capped credit comes back exactly: ${(await spool(s.id)).remaining_g} g`);
}

/** Print and spool deleted and brought back in every order. */
async function orders() {
  for (const [name, first] of [['print first', 'print'], ['spool first', 'spool']]) {
    const s = await add(), p = await print(s.id);
    const printTrash = await drop(`prints/${p.id}?restore=1`), spoolTrash = await drop(`spools/${s.id}`);
    for (const id of first === 'print' ? [printTrash, spoolTrash] : [spoolTrash, printTrash]) await back(id);
    ok((await spool(s.id)).remaining_g === 500, `deleted print then spool, ${name} back: ${(await spool(s.id)).remaining_g} g`);
  }
  for (const first of ['print', 'spool']) {
    const s = await add(), p = await print(s.id);
    const spoolTrash = await drop(`spools/${s.id}`), printTrash = await drop(`prints/${p.id}?restore=1`);
    if (first === 'spool') { await back(spoolTrash); ok((await spool(s.id)).remaining_g === 600, `credit reaches the deleted spool: ${(await spool(s.id)).remaining_g} g`); }
    await back(printTrash);
    if (first === 'print') await back(spoolTrash);
    ok((await spool(s.id)).remaining_g === 500, `deleted spool then print, ${first} back first: ${(await spool(s.id)).remaining_g} g`);
  }
}

/** Two prints used a spool up; deleted and brought back the other way round it is used up again. */
async function emptiedAgain() {
  const s = await add({ remaining_g: 300 }), a = await print(s.id, 200), b = await print(s.id, 100);
  await must('PUT', `spools/${s.id}`, { status: 'empty' });
  const day = (await spool(s.id)).emptied_at;
  const ta = await drop(`prints/${a.id}?restore=1`), tb = await drop(`prints/${b.id}?restore=1`);
  await back(ta); await back(tb);
  const now = await spool(s.id);
  ok(now.status === 'empty' && now.emptied_at === day, `used up again: ${now.status} ${now.remaining_g} g ${now.emptied_at}`);
}

/** Lid and chip that another spool has now. */
async function lidAndChip() {
  const s = await add(), other = await add();
  await must('POST', 'caps/7/assign', { spool_id: s.id });
  sql('UPDATE spools SET rfid = ? WHERE id = ?', 'AABBCCDD', s.id);
  const trashId = await drop(`spools/${s.id}`);
  await must('POST', 'caps/7/assign', { spool_id: other.id });
  sql('UPDATE spools SET rfid = ? WHERE id = ?', 'AABBCCDD', other.id);
  const answer = await back(trashId), now = await spool(s.id);
  ok(answer.status === 200 && !now.cap_no && !now.rfid && (await spool(other.id)).cap_no === 7, `lid and chip stay with the new owner: ${now.cap_no} ${now.rfid}`);
  ok(/Deckel 7/.test(answer.body.notes.join(' ')) && /Chip/.test(answer.body.notes.join(' ')), `and it is said: ${answer.body.notes}`);
}

/** A slot that is taken, and a unit that is gone. */
async function slots() {
  const unit = await must('POST', 'ams_units', { name: 'AMS', type: 'ams', slots: 4 });
  const s = await add({ location: 'Regal' }), other = await add();
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: s.id });
  let trashId = await drop(`spools/${s.id}`);
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: other.id });
  let answer = await back(trashId);
  ok(!(await spool(s.id)).ams_unit_id && /Fach ist inzwischen belegt/.test(answer.body.notes.join(' ')), `taken slot is said: ${answer.body.notes}`);
  await must('POST', 'ams/unload', { unit_id: unit.id, slot: 1, action: 'stock' });
  await must('POST', 'ams/load', { unit_id: unit.id, slot: 2, spool_id: s.id });
  trashId = await drop(`spools/${s.id}`);
  await must('DELETE', `ams_units/${unit.id}`);
  answer = await back(trashId);
  ok(!(await spool(s.id)).ams_unit_id && /gibt es nicht mehr/.test(answer.body.notes.join(' ')), `a unit that is gone is said: ${answer.body.notes}`);
}

/** A nozzle whose place or serial number another one has now. */
async function nozzles() {
  const printer = await must('POST', 'printers', { name: 'P1', model: 'P1S' });
  /** @param {object} [more] */
  const nozzle = (more) => must('POST', 'hotends', { name: 'Düse', size: 0.4, status: 'installed', printer_id: printer.id, tool_slot: 0, ...more });
  const old = await nozzle();
  const trashId = await drop(`hotends/${old.id}`);
  const fresh = await nozzle();
  const answer = await back(trashId), now = await must('GET', `hotends/${old.id}`);
  ok(now.status === 'stock' && now.tool_slot === null && /Platz im Drucker/.test(answer.body.notes.join(' ')), `place taken: stock, said: ${now.status}`);
  ok(now.printer_id === printer.id, `it stays with its printer (${now.printer_id})`);
  ok((await must('GET', 'hotends/doubles')).length === 0, 'never two nozzles on one place');
  await must('DELETE', `hotends/${fresh.id}`);
  const marked = await nozzle({ serial: 'SN-1' });
  const gone = await drop(`hotends/${marked.id}`);
  await nozzle({ serial: 'SN-1', status: 'stock', tool_slot: null });
  const refused = await back(gone);
  ok(refused.status === 409 && /Seriennummer SN1/.test(refused.body.error), `taken serial number: ${refused.status} ${refused.body.error}`);
}

/** A plate that was in the printer while another one is there now. */
async function plates() {
  const printer = (await must('GET', 'printers'))[0];
  const old = await must('POST', 'plates', { name: 'Glatt', printer_id: printer.id, is_default: true });
  const trashId = await drop(`plates/${old.id}`);
  await must('POST', 'plates', { name: 'Rau', printer_id: printer.id, is_default: true });
  const answer = await back(trashId);
  const inPrinter = (await must('GET', 'plates')).filter((p) => p.is_default && p.printer_id === printer.id);
  ok(inPrinter.length === 1 && inPrinter[0].name === 'Rau' && answer.body.notes.length === 1, `one plate in the printer, said: ${answer.body.notes}`);
}

/** The credit of a print that was edited while its spool lay in the trash. */
async function rebookedInTrash() {
  const s = await add(), t = await add(), p = await print(s.id);
  const trashId = await drop(`spools/${s.id}`);
  const items = (await must('GET', 'prints')).find((x) => x.id === p.id).items;
  await must('PUT', `prints/${p.id}`, { items: [{ id: items[0].id, spool_id: t.id, grams: 100 }] });
  await back(trashId);
  ok((await spool(s.id)).remaining_g === 600 && (await spool(t.id)).remaining_g === 500, `position moved off a deleted spool: ${(await spool(s.id)).remaining_g} g`);
}

await location();
await countedOnce();
await capped();
await orders();
await emptiedAgain();
await lidAndChip();
await slots();
await nozzles();
await plates();
await rebookedInTrash();
await world.server.stop();
process.exit(process.exitCode || 0);
