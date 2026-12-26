// Parts list of a print wish (owner's request 15.12.), app against a real gateway:
// - a wish with four parts is split (2x PLA red + 2x PETG black), the guest sees the list, the change as a new message and the progress;
// - mark rows as printed: progress at the guest, all printed = wish printed; a new open row afterwards sets it back to accepted;
// - a wish with one row (like the wish itself) sends no list to the gateway (counter-check: guest view without the field);
// - the gateway's data export names the parts; deleting a guest removes rows, placeholder and history in the app and the gateway data.
// Usage: node tests/wish-parts-gateway-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { guestInvite, setupConnected, startWithApp } from './gateway-helpers.mjs';

const h = await startWithApp('lh-gateway-wp-');
const { call, app } = h;
/** A wish as the workshop sees it in the list. @param {number} id @returns {Promise<any>} */
const wish = async (id) => {
  const list = await call('GET', 'wishes');
  return list.body.items.find((item) => item.id === id);
};

try {
  await setupConnected(h, setFeatures);
  const anna = await guestInvite(call, h.guest, 'Anna');
  const made = await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 4 }, anna.cookie);
  const ref = made.data.ref;
  ok(await h.waitUntil(async () => !!(await h.appWish('Vase'))), 'Der Wunsch kommt in die App');
  const w = await h.appWish('Vase');
  /** Rows as short lists. @param {any} x @returns {any[][]} */
  const parts = (x) => (x.parts || []).map((r) => [r.qty, r.material, r.color, r.done_qty]);
  /** Change the workshop's list. @param {Record<string, any>} body @returns {Promise<any>} */
  const change = (body) => call('POST', `wishes/${w.id}/parts`, body);

  // ---- before acceptance: one derived row, no change ----
  ok(JSON.stringify(parts(await wish(w.id))) === '[[4,"PLA","Rot",0]]', 'vor der Annahme: eine Zeile aus dem Wunsch');
  ok((await change({ parts: [{ qty: 2, material: 'PLA', color: 'Rot' }, { qty: 2, material: 'PETG', color: 'Schwarz' }] })).status === 400,
    'Gegenprobe: vor der Annahme ändert nur der Gast');
  ok((await call('POST', `wishes/${w.id}/plan`)).status === 200, 'Angenommen (Merkposten)');
  const first = (await wish(w.id)).parts[0];
  ok(first.id > 0 && lineRead(app.data, 'SELECT COUNT(*) AS n FROM planned_prints WHERE wish_part_id = ?', first.id).n === 1, 'Der Merkposten gehört zur ersten Zeile');

  // ---- without a list: the gateway gets none ----
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).parts_total === 4), 'Fortschritt kommt an: 4 Teile');
  ok(!('parts' in (await h.gatewayWish(anna.cookie, ref))), 'Gegenprobe: eine Zeile wie der Wunsch: kein Feld parts beim Gast');

  // ---- split ----
  ok((await change({ parts: [{ id: 99999, qty: 4, material: 'PLA', color: 'Rot' }] })).status === 400, 'Gegenprobe: eine unbekannte Zeilennummer ist 400, die Liste bleibt');
  const r = await change({ parts: [{ id: first.id, qty: 2, material: 'PLA', color: 'Rot', color_hex: '#ff0000' }, { qty: 2, material: 'PETG', color: 'Schwarz',
    color_hex: '#111111' }],
    note: 'Rot war aus' });
  ok(r.status === 200 && r.body.qty === 4 && JSON.stringify(parts(r.body)) === '[[2,"PLA","Rot",0],[2,"PETG","Schwarz",0]]', `geteilt (${r.status}), Summe bleibt 4`);
  ok((await change({ parts: r.body.parts })).status === 400, 'Gegenprobe: dieselbe Liste noch einmal: 400, kein leerer Eintrag');
  // state (with the list) and entry go out as two requests: first wait until both are there
  /** Change entries in a guest view of the wish. @param {any} view @returns {any[]} */
  const changes = (view) => (view.messages || []).filter((m) => m.kind === 'change');
  ok(await h.waitUntil(async () => {
    const g = await h.gatewayWish(anna.cookie, ref);
    return !!g.parts && changes(g).length === 1;
  }), 'Die Liste und der Eintrag kommen beim Gast an');
  const seen = await h.gatewayWish(anna.cookie, ref);
  ok(JSON.stringify(parts(seen)) === '[[2,"PLA","Rot",0],[2,"PETG","Schwarz",0]]' && seen.quantity === 4, 'Gast: Zeilen und Summe');
  const entry = changes(seen)[0];
  ok(entry && entry.text === '2 Teile jetzt PETG Schwarz statt PLA Rot\nNotiz der Werkstatt: Rot war aus' && entry.unread === true && /^\d{4}-/.test(entry.day),
    'Gast: Eintrag mit der Änderung, neu, mit Tag und Notiz');
  ok((await h.guest('GET', '/api/wishes', undefined, anna.cookie)).data.wishes.find((x) => x.ref === ref).unread === 1, 'Gast-Liste: die vorhandene Marke „Neue Nachricht“');
  ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ?', w.id).n === 2, 'App: zwei Merkposten, einer je Zeile');

  // ---- mark as printed ----
  const rows = (await wish(w.id)).parts;
  ok((await change({ mark: rows[0].id })).status === 200, 'Erste Zeile gedruckt');
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).parts_done === 2), 'Gast: 2 von 4 Teilen gedruckt');
  ok((await wish(w.id)).status === 'accepted', 'Wunsch bleibt angenommen, eine Zeile ist offen');
  ok((await change({ mark: rows[0].id })).status === 400, 'Gegenprobe: schon gedruckt: 400');
  ok((await change({ mark: rows[1].id })).status === 200 && (await wish(w.id)).status === 'printed', 'Alle Zeilen gedruckt: der Wunsch ist gedruckt');
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).parts_done === 4), 'Gast: 4 von 4');

  // ---- Reprint after "Gedruckt" ----
  const reprint = await change({ parts: [...(await wish(w.id)).parts.map((x) => ({ ...x })), { qty: 1, material: 'PLA', color: 'Schwarz' }] });
  ok(reprint.status === 200 && reprint.body.status === 'accepted' && reprint.body.qty === 5, 'Neue offene Zeile nach „Gedruckt“: wieder angenommen, Summe 5');
  ok(await h.waitUntil(async () => {
    const g = await h.gatewayWish(anna.cookie, ref);
    return g.parts_total === 5 && changes(g).length === 2;
  }), 'Gast: 5 Teile, 4 gedruckt, zweiter Eintrag da');
  const again = await h.gatewayWish(anna.cookie, ref);
  ok(again.parts_done === 4 && again.parts.length === 3 && changes(again)[1].text === 'Hinzugefügt: 1× PLA Schwarz',
    'Gast: Liste mit drei Zeilen, Eintrag „Hinzugefügt“');
  ok(lineRead(app.data, "SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ? AND done = 0", w.id).n === 1, 'App: ein offener Merkposten');

  // ---- information ----
  const info = await call('GET', `wishes/data-info/${anna.id}`);
  const text = JSON.stringify(info.body);
  ok(info.status === 200 && text.includes('"parts"') && text.includes('Hinzugefügt: 1× PLA Schwarz'), 'Auskunft nennt die Teile und den Eintrag');

  // ---- Delete guest ----
  /** Rows of the list in the app. @returns {number} */
  const wishRowCount = () => lineRead(app.data, 'SELECT COUNT(*) AS n FROM wish_parts').n;
  ok(wishRowCount() > 0, 'vor dem Löschen: Zeilen da');
  ok((await call('DELETE', `gateway/guests/${anna.id}`)).status === 200, 'Anna gelöscht');
  ok(wishRowCount() === 0 && lineRead(app.data, "SELECT COUNT(*) AS n FROM wish_messages").n === 0, 'nach dem Löschen: keine Zeilen und kein Verlauf in der App');
  /** Is the wish gone at the guest? @returns {Promise<boolean>} */
  const gone = () => h.guest('GET', `/api/wishes/${ref}`, undefined, anna.cookie).then((r) => r.status !== 200);
  ok(await h.waitUntil(gone), 'und in der Pforte ist der Wunsch weg');
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  await h.stopServers();
}
