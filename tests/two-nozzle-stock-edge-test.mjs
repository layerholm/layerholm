// Two printers, both with an "AMS C": the card and the list name the printer, the print form asks for the nozzle side and searches the spools.
import './offline.mjs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
const first = await call('POST', 'printers', { name: 'H2D', model: 'H2D' });
const second = await call('POST', 'printers', { name: 'P1S', model: 'P1S' });
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
/** A unit "AMS C" at this printer. @param {number} printer */
const unit = (printer) => Number(db.prepare("INSERT INTO ams_units (name, type, slots, sort, printer_id) VALUES ('AMS C', 'ams', 4, 3, ?)")
  .run(printer).lastInsertRowid);
const mine = unit(first.id);
unit(second.id);
const spools = [];
for (const [material, color] of [['ASA', 'Black'], ['PLA', 'White'], ['PETG', 'Orange']]) {
  spools.push(await call('POST', 'spools', { manufacturer: 'Acme Filament', material, color, weight_g: 1000, price: 20, location: 'Shelf' }));
}
await call('POST', 'ams/load', { unit_id: mine, slot: 3, spool_id: spools[0].id, old_action: 'stock' });
await call('POST', 'hotends', { name: 'Stahl', size: 0.4, status: 'installed', printer_id: first.id });
await call('POST', 'hotends', { name: 'Messing', size: 0.6, status: 'installed', printer_id: second.id });
db.close();

/** Card of the loaded spool and the spool choice of the print form. @param {any} page @param {any} edge @returns {Promise<void>} */
async function screens(page, edge) {
  await page.open('#stock', `state.spools.length && state.amsUnits.length && document.querySelector('#view > *')`);
  await eachScreen(edge, async ({ tag, width }) => {
    const name = tag.replaceAll(' ', '-');
    await page.inPage(`cardShow(state.spools.find((s) => s.id === ${spools[0].id}))`);
    await page.waitFor(`document.querySelector('#modal[open]')`);
    await page.settled();
    ok(/H2D · AMS C · Fach 3/.test(await page.inPage(`document.querySelector('#modal').innerText`)), `${tag}: the card names the printer`);
    await edgeClean(edge, ok, `${tag}: spool card`, width);
    await page.shot(`two-nozzle-card-${name}`);
    await page.inPage(`formModal.close(), pfPrintForm('save', null), true`);
    await page.waitFor(`document.querySelector('#view .spool-pick')`);
    await page.settled();
    await edgeClean(edge, ok, `${tag}: print form`, width);
    await page.shot(`two-nozzle-form-${name}`);
    await page.inPage(`document.querySelector('#view .spool-pick').click()`);
    await page.waitFor(`document.querySelector('#spool-pick-dlg[open]')`);
    await edgeClean(edge, ok, `${tag}: spool choice`, width);
    await page.shot(`two-nozzle-choice-${name}`);
    await page.inPage(`document.querySelector('#spool-pick-dlg').close(), true`);
  });
}

await edgeSession('edge-two-nozzle-', S, call, screens);
