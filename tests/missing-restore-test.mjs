// Missing stock: a spool that was booked out comes back as it was, whatever way booked it out, or leaves the list for good.
// One server for all parts; each part works on the spools it creates.
import { ok, setFeatures, sharedServer } from './helpers.mjs';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'Test-Passwort-1' });

// ---------- missing-spool-restore ----------
// Missing stock: a spool that was booked out by mistake comes back with its state and weight, the consumption booking goes away;
// "done" takes it off the list for good.
{
  const call = peer({ strictMode: true });

  /** Spool with this id. @param {number} id */
  const spool = async (id) => (await call('GET', 'spools')).find((s) => s.id === id);
  /** Book out the way the stocktaking page does it (public/stocktaking.js). @param {any} s */
  const bookOut = (s) => call('PUT', `spools/${s.id}`, { status: 'empty', missing_at: '2026-12-20', missing_prev: `${s.status}|${s.remaining_g ?? ''}` });
  /** Status of the error a call ends with (0 = no error). @param {() => Promise<unknown>} fn */
  const refused = async (fn) => { try { await fn(); return 0; } catch (e) { return Number(/: (\d{3}) /.exec(e.message)?.[1] || -1); } };

  try {
    const made = await call('POST', 'spools', { material: 'PLA', color: 'Rot', manufacturer: 'Test', total_g: 1000, price: 20, status: 'opened', remaining_g: 640 });
    const id = made.id ?? made.ids?.[0] ?? (await call('GET', 'spools'))[0].id;
    const before = await spool(id);
    await bookOut(before);
    const listed = (await call('GET', 'stocktaking/missing')).find((s) => s.id === id);
    ok(before.remaining_g === 640 && listed && listed.status === 'empty', 'booked out: listed as missing');

    const back = await call('POST', 'stocktaking/restore', { id, location: 'Regal 2' });
    ok(back.status === before.status && back.remaining_g === before.remaining_g && back.location === 'Regal 2' && !back.emptied_at,
      `restored with state and weight (${back.status}, ${back.remaining_g} g, ${back.location})`);
    ok(!(await call('GET', 'stocktaking/missing')).some((s) => s.id === id), 'no longer listed as missing');
    ok(await refused(() => call('POST', 'stocktaking/restore', { id })) === 409, 'a spool that is not booked out: 409');

    await call('PUT', `spools/${id}`, { airtight_since: '2026-12-01' });
    const packed = await spool(id);
    await bookOut(packed);
    const again = await call('POST', 'stocktaking/restore', { id });
    ok(packed.airtight_since === '2026-12-01' && again.airtight_since === '2026-12-01' && Number(again.airtight_days || 0) === Number(packed.airtight_days || 0),
      `packed airtight again since the same day (${again.airtight_since}, ${again.airtight_days} days added up)`);

    await bookOut(await spool(id));
    await call('POST', 'stocktaking/dismiss', { id });
    ok((await spool(id)).status === 'empty' && !(await call('GET', 'stocktaking/missing')).some((s) => s.id === id), '"done": stays booked out, leaves the list');
    ok(await refused(() => call('POST', 'stocktaking/dismiss', { id: 999999 })) === 404, 'unknown spool: 404');
  } catch (e) {
    ok(false, `stopped: ${e.stack}`);
  }
}

// ---------- missing-restore-ways ----------
// "Restore" brings back state and weight from before the booking out, whatever way booked the spool out: status field (print form, bulk action),
// AMS slot "empty", merging partial spools, import of past consumption. "done" only lasts while the spool stays empty.
{
  const call = peer();

  /** Spool with this id. @param {number} id */
  const spool = async (id) => (await call('GET', 'spools')).body.find((s) => s.id === id);
  /** New spool, answer is the id. @param {Record<string, any>} [more] */
  const make = async (more = {}) => {
    const made = await call('POST', 'spools', { material: 'PLA', color: 'Rot', manufacturer: 'Test', status: 'opened', remaining_g: 640, ...more });
    return made.body.id ?? made.body.ids?.[0];
  };
  /** Restore and compare with "status|remaining". @param {number} id @param {string} want @param {string} way */
  const restores = async (id, want, way) => {
    const gone = await spool(id);
    const back = (await call('POST', 'stocktaking/restore', { id })).body;
    const got = `${back.status}|${back.remaining_g ?? ''}`;
    ok(gone.status === 'empty' && gone.remaining_g === 0 && got === want, `${way}: comes back as ${want} (got ${got}, booked out ${gone.status})`);
  };

  try {
    await setFeatures(call, { merge_partial: true });
    const [one, two, fresh, none, bystander] = [await make(), await make(), await make({ status: 'new', remaining_g: undefined }), await make({ remaining_g: 0 }), await make()];
    await call('PUT', `spools/${one}`, { status: 'empty' });
    await restores(one, 'opened|640', 'status field');
    await call('POST', 'spools/bulk', { items: [{ id: two, body: { status: 'empty' } }, { id: fresh, body: { status: 'empty' } }] });
    await restores(two, 'opened|640', 'bulk action');
    await restores(fresh, 'new|', 'new spool');
    await call('PUT', `spools/${none}`, { status: 'empty' });
    await restores(none, 'opened|0', 'spool that was at 0 g');
    const other = await spool(bystander);
    ok(other.status === 'opened' && other.remaining_g === 640 && !other.missing_prev, 'the neighbouring spool is untouched');

    const unit = (await call('POST', 'ams_units', { name: 'Box', slots: 4 })).body.id;
    await call('POST', 'ams/load', { unit_id: unit, slot: 1, spool_id: one });
    const unload = await call('POST', 'ams/unload', { unit_id: unit, slot: 1, action: 'empty' });
    ok(unload.status === 200, `AMS slot reported empty (${unload.status})`);
    await restores(one, 'opened|640', 'AMS slot');

    const merged = await call('POST', 'partial-spools', { target_id: bystander, source_ids: [two] });
    ok(merged.status === 200 && (await spool(bystander)).remaining_g === 1280, `merged (${merged.status})`);
    await restores(two, 'opened|0', 'merged source (its filament is on the target)');

    await call('PUT', `spools/${fresh}`, { status: 'opened', remaining_g: 300, manufacturer: 'Import', purchase_date: '2026-01-01' });
    const imported = await call('POST', 'import?force=1', { consumption: [{ date: '2026-12-01', manufacturer: 'Import', material: 'PLA', color: 'Rot' }] });
    ok(imported.body.consumed === 1, `import booked one spool out (${imported.body.consumed})`);
    const row = await spool(fresh);
    ok(row.missing_prev === 'opened|300', `import: state kept (${row.missing_prev})`);

    // "done" holds only while the spool stays empty: opened again by hand, every way of emptying remembers state and weight anew
    await call('PUT', `spools/${one}`, { status: 'empty' });
    await call('POST', 'stocktaking/dismiss', { id: one });
    await call('PUT', `spools/${one}`, { status: 'empty' });
    ok((await spool(one)).missing_prev === 'done' && !(await call('GET', 'stocktaking/missing')).body.some((s) => s.id === one),
      'done: saving the empty spool again changes nothing, it stays off the list');
    /** Booked out, marked done, opened again by hand with this remainder. @param {number} id @param {number} rest */
    const again = async (id, rest) => {
      await call('PUT', `spools/${id}`, { status: 'empty', missing_at: '2026-01-05' });
      await call('POST', 'stocktaking/dismiss', { id });
      await call('PUT', `spools/${id}`, { status: 'opened', remaining_g: rest });
    };
    await again(one, 100);
    await call('PUT', `spools/${one}`, { status: 'empty' });
    ok((await spool(one)).missing_at === null, 'the date of the earlier stocktaking is gone');
    await restores(one, 'opened|100', 'status field after done');
    await again(one, 90);
    await call('POST', 'spools/bulk', { items: [{ id: one, body: { status: 'empty' } }] });
    await restores(one, 'opened|90', 'bulk action after done');
    await again(one, 80);
    await call('POST', 'ams/load', { unit_id: unit, slot: 1, spool_id: one });
    await call('POST', 'ams/unload', { unit_id: unit, slot: 1, action: 'empty' });
    await restores(one, 'opened|80', 'AMS slot after done');
    await again(one, 0);
    await call('PUT', `spools/${one}`, { status: 'empty' });
    await restores(one, 'opened|0', 'at 0 g after done');
    const late = await make({ manufacturer: 'Late', remaining_g: 70, purchase_date: '2026-01-01' });
    await again(late, 60);
    await call('POST', 'import?force=1', { consumption: [{ date: '2026-12-02', manufacturer: 'Late', material: 'PLA', color: 'Rot' }] });
    await restores(late, 'opened|60', 'import of past consumption after done');

    await call('POST', 'users', { name: 'viewer', password: 'Test-Passwort-1', role: 'view' });
    await call('POST', 'auth/login', { name: 'viewer', password: 'Test-Passwort-1' }, 'v');
    await call('PUT', `spools/${fresh}`, { status: 'opened', remaining_g: 50 });
    await call('PUT', `spools/${fresh}`, { status: 'empty' });
    const refused = await call('POST', 'stocktaking/restore', { id: fresh }, 'v');
    ok(refused.status === 403 && (await spool(fresh)).status === 'empty', `view only: refused (${refused.status})`);
    ok((await call('POST', 'stocktaking/restore', { id: 999999 })).status === 404, 'unknown spool: 404');
  } catch (e) {
    ok(false, `stopped: ${e.stack}`);
  }
}

await s.stop();
