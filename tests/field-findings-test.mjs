// Field test findings (L13): server rules and texts that need no browser.
//  - a new roll with a remainder clearly below full counts as opened (same limits as on the scale), also on import,
//  - "what is new": the app knows what came after the installation; entries only for the person who runs it are marked,
//  - a printer with a missing field names exactly that field,
//  - colours offered to guests get a code from their name; a request for advice does not replace the chosen purpose.
// Run: node tests/field-findings-test.mjs
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { ok, startServer, client, waitUntil, APP_URL } from './helpers.mjs';
import { nameKeyRegister } from '../layerholm/lib/util/name-key.js';

const { toSpools } = await import(`${APP_URL}/lib/util/importer.js`);
const { hexFromColorName } = await import(`${APP_URL}/lib/inventory/color-names.js`).catch(() => ({ hexFromColorName: () => 'missing' }));
const { offerOutStock } = await import(`${APP_URL}/lib/gateway/gateway-wish-form.js`);

const s = await startServer();
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'Chefin', password: 'secret-secret-1' });

/** Create a roll and answer its stored status. @param {object} fields @returns {Promise<string>} */
async function statusOfNew(fields) {
  const made = await call('POST', 'spools', { manufacturer: 'Bambu', material: 'PLA', color: 'Rot', ...fields });
  return made.body.status ?? (await call('GET', `spools/${made.body.id}`)).body.status;
}
ok(await statusOfNew({ weight_g: 1000, remaining_g: 600 }) === 'opened', 'L13-8: neue Rolle mit 600 von 1000 g ist angebrochen');
ok(await statusOfNew({ weight_g: 1000, remaining_g: 960 }) === 'new', 'L13-8: 40 g fehlen (unter 5 %): bleibt neu');
ok(await statusOfNew({ weight_g: 1000, remaining_g: 940 }) === 'opened', 'L13-8: 60 g fehlen: angebrochen');
ok(await statusOfNew({ weight_g: 250, remaining_g: 232 }) === 'new', 'L13-8: 250 g, 18 g fehlen (über 5 %, unter 20 g): bleibt neu');
ok(await statusOfNew({ weight_g: 50, remaining_g: 44 }) === 'opened', 'L13-8: Probe 50 g, 6 g fehlen: angebrochen');
ok(await statusOfNew({ weight_g: 50, remaining_g: 46 }) === 'new', 'L13-8: Probe 50 g, 4 g fehlen: neu');
const later = (await call('POST', 'spools', { manufacturer: 'Bambu', material: 'PETG', color: 'Blau', weight_g: 1000 })).body.id;
await call('PUT', `spools/${later}`, { remaining_g: 500 });
ok((await call('GET', `spools/${later}`)).body.status === 'opened', 'L13-8: später eingetragener Rest macht die neue Rolle angebrochen');

const rows = [['Bambu', 'PLA', '1 kg', '970 g'], ['Bambu', 'PLA', '1 kg', '600 g']];
const imported = toSpools(rows, { manufacturer: 0, material: 1, weight_g: 2, remaining_g: 3 }, { today: () => '2026-12-24' }).spools.map((x) => x.status);
ok(imported.join() === 'new,opened', `L13-8: Import nach derselben Regel (${imported.join()})`);

// ---------- what is new ----------
const first = (await call('GET', 'changelog')).body;
ok(first.new_since_install === 0, `L13-14: direkt nach der Installation ist nichts neu (${first.new_since_install})`);
const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
nameKeyRegister(db); // like the server's own connection
db.prepare("UPDATE settings SET value = ? WHERE key = 'changelog_baseline'").run(JSON.stringify(first.entries.length - 2));
ok((await call('GET', 'changelog')).body.new_since_install === 2, 'L13-14: zwei Einträge nach der Installation');
db.prepare("DELETE FROM settings WHERE key = 'changelog_baseline'").run();
ok((await call('GET', 'changelog')).body.new_since_install === null, 'L13-14: alte Installation ohne Merker: wie bisher');
ok(first.entries.some((e) => e.operators_only) && first.entries.every((e) => !e.title.includes('<!--')), 'L13-14: Betreiber-Einträge sind markiert, ohne Kommentar im Titel');

// ---------- printer: name the missing field ----------
const printer = (await call('GET', 'printers')).body[0] || (await call('POST', 'printers', { name: 'A' })).body;
await call('PUT', 'printer/config', { id: printer.id, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: '', code: 'c0ffee12' });
let live = {};
await waitUntil(async () => { live = (await call('GET', `printer/live?id=${printer.id}`)).body; return !!live.error; }, 10000);
ok(live.error === 'Es fehlt noch: Seriennummer', `L13-15: nur das fehlende Feld (${live.error})`);

// ---------- colours for guests ----------
ok(/^#[0-9a-f]{6}$/.test(String(hexFromColorName('Verkehrsrot'))), 'L13-6: Farbcode aus dem Namen');
ok(hexFromColorName('Phantasie 7') === null, 'L13-6: ohne Treffer keine Farbe');
const offer = offerOutStock(db).colors;
ok(offer.find((c) => c.name === 'Blau')?.hex?.startsWith('#'), 'L13-6: Angebot für Gäste hat den Code zu „Blau“');

// ---------- request for advice ----------
await call('PUT', 'settings', { ui: { features: { wishes: true } } });
await call('POST', 'wishes', { title: 'Berate mich', purpose: 'advice' });
await call('POST', 'wishes', { title: 'Für draußen', purpose: 'outdoor' });
const wishes = (await call('GET', 'wishes')).body;
const list = wishes.items;
ok(list.find((w) => w.title === 'Berate mich')?.purpose_text === null, 'L13-7: „bitte beraten“ erscheint nicht als Einsatzzweck');
ok(!!list.find((w) => w.title === 'Für draußen')?.purpose_text, 'L13-7: ein gewählter Zweck bleibt stehen');
db.close();
await s.stop();
