// Reprint of missing parts for the print wish of a guest, app against a real gateway: the finished pieces go down by the missing ones, the guest reads the
// honest state (7 of 10), an edit of the colour keeps the reprint, a second incomplete reprint and a deleted reprint entry stay honest, and the wish is
// printed again only when the reprint really is. Also two rows of different colour and two plates of one sliced file.
// Usage: node tests/reprint-wish-gateway-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { guestInvite, setupConnected, startWithApp } from './gateway-helpers.mjs';

const h = await startWithApp('lh-gateway-rp-');
const { call, app } = h;
const today = new Date().toISOString().slice(0, 10);

/** Run SQL on the app's database. @param {string} text @param {...any} values */
function sql(text, ...values) {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  try { return db.prepare(text).all(...values); } finally { db.close(); }
}
/** A wish as the workshop sees it. @param {number} id @returns {Promise<any>} */
const wish = async (id) => (await call('GET', 'wishes')).body.items.find((x) => x.id === id);
/** Rows as [qty, done]. @param {any} w */
const rows = (w) => JSON.stringify(w.parts.map((r) => [r.qty, r.done_qty]));
/** Entries of the queue that belong to the wish. @param {number} id @returns {any[]} */
const queued = (id) => sql('SELECT id, qty, ticked_qty, done, wish_part_id FROM planned_prints WHERE wish_id = ? ORDER BY id', id);
/** Open entries. @param {number} id */
const open = (id) => queued(id).filter((e) => !e.done);

/** A lost print of this name, answered with yes. @param {string} name @param {number} good @param {number} total */
async function lose(name, good, total) {
  const r = await call('POST', 'prints', { name, date: today, items: [], result: 'partial', parts_ok: good, parts_total: total });
  ok(r.status === 200 || r.status === 201, `Druck erfasst (${r.status})`);
  const a = await call('POST', `reprints/${r.body.id}`, { again: true });
  ok(a.status === 200, `Ja, nachdrucken (${a.status} ${a.text})`);
}

try {
  await setupConnected(h, setFeatures);
  await setFeatures(call, { queue: true, reprint_missing: true, waiting_list: true, pickup_reminder: true, guest_gateway_pickup: true });
  const anna = await guestInvite(call, h.guest, 'Anna');

  /** A wish of the guest, accepted and marked printed. @param {string} title @param {number} quantity */
  async function printedWish(title, quantity) {
    const made = await h.guest('POST', '/api/wishes', { title, material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity }, anna.cookie);
    ok(await h.waitUntil(async () => !!(await h.appWish(title))), `${title} kommt in die App`);
    const { id } = await h.appWish(title);
    ok((await call('POST', `wishes/${id}/plan`)).status === 200, 'the wish is accepted');
    return { id, ref: made.data.ref };
  }
  /** The guest reads this progress. @param {string} ref @param {number} done @param {string} state */
  const guestReads = (ref, done, state) => h.waitUntil(async () => {
    const g = await h.gatewayWish(anna.cookie, ref);
    return g.parts_done === done && g.state === state;
  });

  // ---- one row: 7 of 10, colour change, second reprint, finished ----
  const vase = await printedWish('Vase', 10);
  ok((await call('POST', `wishes/${vase.id}/parts`, { mark: 'all' })).status === 200 && (await wish(vase.id)).status === 'printed', 'alles gedruckt');
  ok(await guestReads(vase.ref, 10, 'finished'), 'Gast: fertig');
  ok((await call('PUT', `gateway/wish/${vase.id}/pickup`, { ready_for_pickup: true })).status === 200, 'abholbereit gesetzt');
  ok(await guestReads(vase.ref, 10, 'ready_for_pickup'), 'Gast: abholbereit');
  /** Does „Wartet auf dich“ ask for the pickup? */
  const pickupAsked = async () => (await call('GET', 'waiting')).body.items.some((i) => i.source === 'pickup');
  sql("UPDATE wishes SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = ?", vase.id);
  ok(await pickupAsked(), '„Wartet auf dich“: lange fertig, Abholung');
  await lose('Vase', 7, 10);
  let w = await wish(vase.id);
  ok(w.status === 'accepted' && rows(w) === '[[10,7]]', `7 von 10 gedruckt (${w.status} ${rows(w)})`);
  ok(open(vase.id).length === 1 && open(vase.id)[0].qty === 3 && open(vase.id)[0].ticked_qty === 7, `3 offen (${JSON.stringify(queued(vase.id))})`);
  ok(await guestReads(vase.ref, 7, 'partial'), `Gast: 7 von 10 (${JSON.stringify(await h.gatewayWish(anna.cookie, vase.ref))})`);
  ok((await h.gatewayWish(anna.cookie, vase.ref)).state_text === '7 von 10 Teilen gedruckt', 'Gast: in Worten');
  ok(!(await pickupAsked()), '„Wartet auf dich“: keine Abholung mehr');
  const plan = (await call('GET', 'planned')).body.items.find((i) => i.id === open(vase.id)[0].id);
  ok(plan.total === 10 && plan.ready === 7, `Warteschlange und Auftragszettel: ${plan.ready} von ${plan.total}`);
  const changed = await call('POST', `wishes/${vase.id}/parts`, { material: 'PLA', color: 'Blau' });
  ok(changed.status === 200 && changed.body.status === 'accepted' && rows(changed.body) === '[[10,7]]', `neue Farbe: weiter 7 von 10 (${changed.body.status})`);
  ok(open(vase.id).length === 1 && open(vase.id)[0].qty === 3, 'der Nachdruck bleibt in der Warteschlange');
  const entry = open(vase.id)[0].id;
  ok((await call('PUT', `planned/${entry}`, { tick: 1 })).status === 200 && rows(await wish(vase.id)) === '[[10,8]]', 'ein Teil nachgedruckt: 8');
  ok((await call('PUT', `planned/${entry}`, { done: true })).status === 200, 'Nachdruck fertig');
  w = await wish(vase.id);
  ok(w.status === 'printed' && rows(w) === '[[10,10]]', `erst jetzt gedruckt (${w.status} ${rows(w)})`);
  ok(await guestReads(vase.ref, 10, 'finished'), 'Gast: wieder fertig, aber noch nicht abholbereit');
  // one of the three reprinted pieces is bad again
  await lose('Vase', 2, 3);
  w = await wish(vase.id);
  ok(w.status === 'accepted' && rows(w) === '[[10,9]]' && open(vase.id)[0].qty === 1, `zweiter Nachdruck: 9 von 10 (${rows(w)})`);
  ok(await guestReads(vase.ref, 9, 'partial'), 'Gast: 9 von 10');
  ok((await call('PUT', `planned/${entry}`, { done: true })).status === 200 && (await wish(vase.id)).status === 'printed', 'zweiter Nachdruck fertig');

  // ---- a deleted reprint: the pieces stay missing ----
  await lose('Vase', 9, 10);
  ok((await call('DELETE', `planned/${open(vase.id)[0].id}`)).status === 200, 'Nachdruck gelöscht');
  w = await wish(vase.id);
  ok(w.status === 'accepted' && rows(w) === '[[10,9]]', `gelöscht: weiter 9 von 10 (${w.status} ${rows(w)})`);
  ok((await call('POST', `wishes/${vase.id}/parts`, { mark: 'all' })).status === 200 && (await wish(vase.id)).status === 'printed', 'von Hand als gedruckt');

  // ---- two rows: the reprint lowers the row of its entry only ----
  const box = await printedWish('Box', 4);
  const first = (await wish(box.id)).parts[0];
  await call('POST', `wishes/${box.id}/parts`, { parts: [{ id: first.id, qty: 2, material: 'PLA', color: 'Rot' }, { qty: 2, material: 'PETG', color: 'Grün' }] });
  await call('POST', `wishes/${box.id}/parts`, { mark: 'all' });
  const second = (await wish(box.id)).parts[1].id;
  const name = sql('SELECT name FROM planned_prints WHERE wish_part_id = ?', second)[0].name;
  await lose(name, 1, 2);
  ok(rows(await wish(box.id)) === '[[2,2],[2,1]]', `nur die zweite Zeile (${rows(await wish(box.id))})`);
  ok(open(box.id).length === 1 && open(box.id)[0].wish_part_id === second && open(box.id)[0].qty === 1, 'ihr Eintrag ist offen');
  ok(await guestReads(box.ref, 3, 'partial'), 'Gast: 3 von 4');

  // ---- first row finished, second open: a lost print under the name of the wish belongs to the open row, unless its spool says otherwise ----
  const holder = await printedWish('Holder', 12);
  const green = (await wish(holder.id)).parts[0].id;
  await call('POST', `wishes/${holder.id}/parts`, { parts: [{ id: green, qty: 8, material: 'PLA', color: 'Grün' }, { qty: 4, material: 'PETG', color: 'Schwarz' }] });
  ok((await call('PUT', `planned/${queued(holder.id).find((e) => e.wish_part_id === green).id}`, { done: true })).status === 200, 'erste Zeile abgehakt');
  const spools = {};
  for (const [material, color] of [['PLA Basic', 'GRÜN'], ['PETG', 'Schwarz']]) {
    spools[color] = (await call('POST', 'spools', { manufacturer: 'Test', material, color, weight_g: 1000, price: 20 })).body.id;
  }
  /** A lost print from this spool. @param {string|null} color @returns {Promise<boolean>} does the app ask for a reprint? */
  const lostAsks = async (color) => {
    const items = color ? [{ spool_id: spools[color], grams: 5 }] : [];
    const made = await call('POST', 'prints', { name: 'Holder', date: today, items, result: 'partial', parts_ok: 3, parts_total: 4 });
    return (await call('GET', 'reprints')).body.questions.some((q) => q.print_id === made.body.id);
  };
  ok(!(await lostAsks(null)) && !(await lostAsks('Schwarz')), 'the open row is still queued: no question');
  ok(rows(await wish(holder.id)) === '[[8,8],[4,0]]', `die fertige Zeile bleibt fertig (${rows(await wish(holder.id))})`);
  ok(await lostAsks('GRÜN'), 'a print from the green spool belongs to the green row, however the name is written: the app asks');

  // ---- two plates of one sliced file: the finished plate does not count the lost pieces as printed ----
  const set = await printedWish('Set', 10);
  sql('DELETE FROM planned_prints WHERE wish_id = ?', set.id);
  for (const plate of ['Set · Platte 1', 'Set · Platte 2']) {
    sql("INSERT INTO planned_prints (name, filaments, qty, done, created_at, wish_id) VALUES (?, '[]', 10, 1, 'x', ?)", plate, set.id);
  }
  ok((await wish(set.id)).status === 'printed', 'beide Platten fertig');
  await lose('Set', 7, 10);
  w = await wish(set.id);
  ok(w.status === 'accepted' && rows(w) === '[[10,7]]', `zwei Platten: 7 von 10 (${w.status} ${rows(w)})`);
  ok(await guestReads(set.ref, 7, 'partial'), 'Gast: 7 von 10');
  ok((await call('PUT', `planned/${open(set.id)[0].id}`, { done: true })).status === 200 && (await wish(set.id)).status === 'printed', 'Nachdruck fertig: gedruckt');

  // ---- a project made from the wish ----
  const lamp = await printedWish('Lampe', 2);
  const project = (await call('POST', `wishes/${lamp.id}/project`)).body.project_id;
  await call('POST', `wishes/${lamp.id}/parts`, { mark: 'all' });
  /** Stage of the project. */
  const stage = () => lineRead(app.data, 'SELECT stage FROM projects WHERE id = ?', project).stage;
  ok(stage() === 'finished', 'Projekt steht auf fertig');
  await lose('Lampe', 1, 2);
  w = await wish(lamp.id);
  ok(w.status === 'accepted' && rows(w) === '[[2,1]]' && stage() !== 'finished', `Projekt geht zurück, 1 von 2 (${w.status} ${rows(w)} ${stage()})`);
  ok(await guestReads(lamp.ref, 1, 'partial'), 'Gast: 1 von 2');
  ok((await call('PUT', `planned/${open(lamp.id)[0].id}`, { done: true })).status === 200 && (await wish(lamp.id)).status === 'printed' && stage() === 'finished',
    'Nachdruck fertig: Wunsch gedruckt, Projekt fertig');
} catch (err) {
  ok(false, `Fehler: ${err.stack}`);
} finally {
  await h.stopServers();
}
