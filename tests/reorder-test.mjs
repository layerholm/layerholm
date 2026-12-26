// Buying again: delivery time per type and dealer, shop links that are available again.
// One server for all parts, run in this order: the reorder suggestion needs a stock of its own.
import { ok, sharedServer } from './helpers.mjs';
import { localDay } from './local-day.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'reorder-password' });

// ---------- order-lead-times ----------
// Delivery time when reordering per type and per dealer: the type takes precedence over the dealer, the dealer over the lead time from the settings.
// The spool still lasts 25 days (250 g, 10 g a day). With a 21-day lead time there is no suggestion, with a longer delivery time there is.
{
  const app = s;
  const call = peer({ strictMode: true });
  const SORT = { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot' };
  /** Date this many days ago. @param {number} back @returns {string} YYYY-MM-DD */
  function daysAgo(back) {
    return localDay(-back);
  }
  /** Suggestion for the test type. @returns {Promise<any>} Entry or undefined */
  async function suggestion() {
    return (await call('GET', 'order/suggest')).items.find((i) => i.manufacturer === 'Sunlu');
  }
  /** Set the type's own delivery time (empty = none). @param {string|number} days @returns {Promise<any>} Type */
  function sortLead(days) {
    return call('PUT', 'sorts', { ...SORT, lead_days: days });
  }
  /** Set delivery times per dealer. @param {string} text @returns {Promise<any>} Settings */
  function shopLead(text) {
    return call('PUT', 'settings', { shop_lead_days: text });
  }
  try {
    await call('POST', 'spools', { ...SORT, weight_g: 1000, price: 20, status: 'opened', remaining_g: 250, shop: 'Bambu Shop', purchase_date: '2026-10-01' });
    const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
    const spoolId = db.prepare('SELECT id FROM spools LIMIT 1').get().id;
    db.prepare("INSERT INTO usage_log (spool_id, date, delta_g, source) VALUES (?, ?, -300, 'print')").run(spoolId, daysAgo(30));
    db.close();

    ok(await suggestion() === undefined, 'Vorlauf 21 Tage, Rolle reicht 25 Tage: kein Vorschlag');
    await shopLead('Bambu Shop: 30');
    const byShop = await suggestion();
    ok(byShop && byShop.lead_days === 30 && byShop.lead_source === 'shop', `Händler mit 30 Tagen Lieferzeit: Vorschlag (${byShop && byShop.lead_source})`);
    ok(byShop && /Lieferzeit 30 Tage/.test(byShop.reasons.join(' ')), 'Grund nennt die Lieferzeit');
    await sortLead(40);
    const bySort = await suggestion();
    ok(bySort && bySort.lead_days === 40 && bySort.lead_source === 'sort', 'Sorte mit 40 Tagen geht vor dem Händler');
    await sortLead(10);
    ok(await suggestion() === undefined, 'Sorte mit 10 Tagen geht vor dem Händler mit 30: kein Vorschlag');
    await sortLead('');
    ok((await suggestion()).lead_source === 'shop', 'Sorte leer: wieder der Händler');
    await shopLead('bambu SHOP = 5 Tage');
    ok(await suggestion() === undefined, 'Händler 5 Tage (Schreibweise egal): kein Vorschlag');
    await shopLead('');
    ok(await suggestion() === undefined, 'Händler leer: Vorlauf 21 Tage, kein Vorschlag');
    await call('PUT', 'settings', { order_lead_days: 30 });
    const global = await suggestion();
    ok(global && global.lead_source === 'default' && global.lead_days === 30, 'Vorlauf 30 Tage aus den Einstellungen bleibt der Rückfall');

    for (const wrong of ['abc', 0, 500]) {
      const r = await call.plain('PUT', 'sorts', { ...SORT, lead_days: wrong });
      ok(r.status === 400 && /Lieferzeit/.test(r.text), `Lieferzeit ${wrong}: abgewiesen statt still geleert (${r.status})`);
    }
    ok((await sortLead('12')).lead_days === 12, '12 Tage gespeichert');
    ok((await call('PUT', 'sorts', { ...SORT, notes: 'x' })).lead_days === 12, 'andere Änderung an der Sorte lässt die Lieferzeit stehen');
    const bad = await call.plain('PUT', 'settings', { shop_lead_days: 'Quatsch' });
    ok(bad.status === 400 && /Händler: Tage/.test(bad.text), 'Zeile ohne Tage wird abgewiesen');
    ok((await call.plain('PUT', 'settings', { shop_lead_days: 'Shop: 400' })).status === 400, '400 Tage werden abgewiesen');
    ok((await call.plain('PUT', 'settings', { shop_lead_days: 'x'.repeat(2100) })).status === 400, 'zu langer Text wird abgewiesen');
    ok((await shopLead('Bambu Shop = 5 Tage\n# Hinweis\n\nAmazon: 3')).shop_lead_days === 'Bambu Shop: 5\nAmazon: 3', 'Zeilen werden vereinheitlicht');
  } catch (err) {
    ok(false, `Fehler: ${err.message}`);
  }
}

// ---------- samples ----------
// A variety that exists only as a sample is no stock, so what a print takes from the sample is no reason to buy the type.
{
  const call = peer({ strictMode: true });
  try {
    const sample = await call('POST', 'spools', { manufacturer: 'Probenwerk', material: 'TPU', color: 'Orange', weight_g: 50, price: 2, is_sample: 1 });
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    db.prepare("INSERT INTO usage_log (spool_id, date, delta_g, source) VALUES (?, ?, -30, 'print')").run(sample.id, localDay(-30));
    db.close();
    const hit = (await call('GET', 'order/suggest')).items.find((i) => i.manufacturer === 'Probenwerk');
    ok(sample.is_sample === 1 && !hit, `sample only: no suggestion (${sample.is_sample}, ${hit?.reasons})`);
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- back-in-stock ----------
// The shopping list names a shop link as back in stock, whichever it is (here the second one). Counter-check: before, only the
// first link could be „wieder lieferbar“. No shop is called: the check results are written into the database.
{
  const call = peer();

  try {
    await call('POST', 'shopping', { kind: 'filament', manufacturer: 'X', material: 'PLA', url: 'https://first.example/a', url2: 'https://second.example/b' });
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    db.exec('UPDATE shopping SET shop_available = 0, prev_available = 0, shop_price = 20, shop2_available = 1, shop2_prev_available = 0, shop2_price = 21');
    db.close();
    const item = (await call('GET', 'shopping')).body[0];
    ok(item.back_link?.host === 'second.example' && item.back_link.price === 21, `second link is back (${JSON.stringify(item.back_link)})`);
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

await s.stop();
