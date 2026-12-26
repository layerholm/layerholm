// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Old request field names of the renamed database columns (stock: block D2, wishes: block D3 of lib/http/field-aliases.tsv).
// One server for both parts; each counts its own fields on the status page.
import { ok, ok as expect, guestCreate, sharedServer } from './helpers.mjs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { localDay } from './local-day.mjs';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'column-alias-password' });
const PW = 'column-alias-password';

// ---------- field-aliases-d2 ----------
// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D2: the old field names of the twelve stock columns still work as request fields (lib/http/field-aliases.tsv, block "D2"); the answers carry the
// new names only. An alias never passes a check: the admin-only customer type stays admin-only when it is sent under the old name, role "view" and
// anonymous callers are refused before anything is rewritten, and a refused request is neither saved nor counted.
// Counter-check: without the D2 lines in the table the old fields are ignored (the new field does not appear, the answer shows the default).
{
  const call = peer();

  /**
   * How often the status page counted this old field.
   * @param {string} label name on the status page
   * @returns {Promise<number>}
   */
  async function counted(label) {
    return (await call('GET', 'status')).body.legacy_use.api_paths.find((/** @type {any} */ p) => p.old === label)?.count ?? 0;
  }

  try {
    const st = (await call('GET', 'settings')).body;
    const wanted = { extra_camera: true, purchase_receipts: true, invoicing: true, customers: true };
    await call('PUT', 'settings', { ui: { ...st.ui, features: { ...st.ui?.features, ...wanted } } });
    for (const [name, role] of [['werk', 'workshop'], ['blick', 'view']]) {
      await call('POST', 'users', { name, password: PW, role });
      await call('POST', 'auth/login', { name, password: PW }, name);
    }

    // customers: the customer type under its old name
    const viaOld = await call('POST', 'customers', { name: 'Musterverein', kundenart: 'club' });
    ok(viaOld.status === 201 && viaOld.body.customer_type === 'club' && !('kundenart' in viaOld.body),
      `POST customers mit kundenart: Antwort mit customer_type (${viaOld.status} ${viaOld.body.customer_type})`);
    const both = await call('POST', 'customers', { name: 'Beide', kundenart: 'club', customer_type: 'authority' });
    ok(both.body.customer_type === 'authority', 'alt und neu zugleich: neu gilt');
    const putOld = await call('PUT', `customers/${viaOld.body.id}`, { name: 'Musterverein', kundenart: 'company' });
    ok(putOld.status === 200 && putOld.body.customer_type === 'company', `PUT customers/<id> mit kundenart (${putOld.status})`);
    ok(await counted('Feld POST customers: kundenart') === 2 && await counted('Feld PUT customers/*: kundenart') === 1, 'Status › Alte Namen zählt die Nutzung');
    const asShop = await call('PUT', `customers/${viaOld.body.id}`, { name: 'Musterverein', notes: 'Notiz', kundenart: 'private' }, 'werk');
    ok(asShop.status === 200 && asShop.body.customer_type === 'company', `Werkstatt: der alte Name umgeht die Admin-Sperre der Kundenart nicht (${asShop.body.customer_type})`);
    const anon = await call('POST', 'customers', { name: 'Anonym', kundenart: 'club' }, 'anon');
    ok(anon.status === 401 || anon.status === 403, `anonym: abgewiesen (${anon.status})`);
    const view = await call('POST', 'customers', { name: 'Zuschauer', kundenart: 'club' }, 'blick');
    ok(view.status === 403, `„Nur ansehen“: abgewiesen (${view.status})`);
    const names = (await call('GET', 'customers')).body.map((/** @type {any} */ c) => c.name);
    ok(!names.includes('Anonym') && !names.includes('Zuschauer'), 'abgewiesene Anfragen legen nichts an');
    ok(await counted('Feld POST customers: kundenart') === 2, 'und werden nicht gezählt');
    ok(!JSON.stringify((await call('GET', 'customers')).body).includes('kundenart'), 'die Liste trägt keinen alten Feldnamen');

    // hotends: tool slot, changer, compartment
    const hot = await call('POST', 'hotends', { name: 'Hotend A', platz: 1, wechsler: true, platz_fach: 2 });
    ok(hot.status === 201 && hot.body.tool_slot === 1 && hot.body.changer === 1 && hot.body.slot_compartment === 2 && !('platz' in hot.body),
      `POST hotends mit platz, wechsler, platz_fach (${hot.status})`);
    const hotPut = await call('PUT', `hotends/${hot.body.id}`, { name: 'Hotend A', platz: 0, wechsler: false, platz_fach: null });
    ok(hotPut.status === 200 && hotPut.body.tool_slot === 0 && hotPut.body.changer === 0 && hotPut.body.slot_compartment === null,
      `PUT hotends/<id> mit den alten Namen (${hotPut.status})`);
    ok(!('missing' in hotPut.body) || hotPut.body.missing === null, 'hotends.missing kommt nur aus der Erkennung (kein Eingabefeld)');

    // locations: rules and accessories kind
    const place = await call('POST', 'locations', { name: 'Box PLA', nur_status: 'opened', materialien: 'PLA, PETG' });
    ok(place.status === 201 && place.body.only_status === 'opened' && place.body.materials === 'PLA, PETG', `POST locations mit nur_status und materialien (${place.status})`);
    const drawer = await call('POST', 'locations', { name: 'Schublade', nur_zubehoer: true });
    ok(drawer.status === 201 && drawer.body.only_accessories === 1 && !('nur_zubehoer' in drawer.body), `POST locations mit nur_zubehoer (${drawer.status})`);
    const putPlace = await call('PUT', `locations/${place.body.id}`, { name: 'Box PLA', nur_status: 'refill_new' });
    ok(putPlace.status === 200 && putPlace.body.only_status === 'refill_new', 'PUT locations/<id> mit nur_status');

    // printer config: the extra camera
    const pid = (await call('GET', 'printers')).body[0].id;
    const cam = await call('PUT', 'printer/config', { id: pid, kamera_url: 'http://192.0.2.77/snap' });
    ok(cam.status === 200 && cam.body.camera_url === 'http://192.0.2.77/snap' && !('kamera_url' in cam.body), `PUT printer/config mit kamera_url (${cam.status})`);
    ok((await call('PUT', 'printer/config', { id: pid, kamera_url: 'http://192.0.2.78/snap' }, 'blick')).status === 403, '„Nur ansehen“ darf die Kamera nicht setzen');
    ok((await call('GET', `printer/config?id=${pid}`)).body.camera_url === 'http://192.0.2.77/snap', 'und die Adresse blieb, wie sie war');

    // receipt devices: `included` inside the list `geraete`
    const links = [{ kind: 'printer', id: pid, amount: '100', inklusive: false }];
    const doc = await call('POST', 'purchase-receipts/receipt', { shop: 'Testshop', receipt_no: 'RE-1', total: '100', devices: links });
    ok(doc.status === 201 || doc.status === 200, `POST purchase-receipts/receipt (${doc.status} ${doc.text.slice(0, 100)})`);
    const bid = doc.body.id;
    const edit = await call('PUT', `purchase-receipts/receipt/${bid}`, { devices: [{ kind: 'printer', id: pid, inklusive: true }] });
    const dev = (edit.body.devices || []).find((/** @type {any} */ g) => g.kind === 'printer');
    ok(edit.status === 200 && dev && dev.included === true && !('inklusive' in dev), `PUT purchase-receipts/receipt/<id> mit inklusive in geraete (${edit.status})`);
    ok(!JSON.stringify(edit.body).includes('beleg_id') && !JSON.stringify(edit.body).includes('inklusive'), 'die Antwort trägt beleg_id nicht mehr');
    const one = (await call('GET', `purchase-receipts/printer/${pid}`)).body;
    ok(one.receipt_id === bid && one.included === true && !('beleg_id' in one) && !('inklusive' in one), 'GET purchase-receipts/printer/<id>: receipt_id und included');
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- field-aliases-d3 ----------
// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D3: the old field names of the wish columns still work as request fields (lib/http/field-aliases.tsv, block "D3"); the answers carry the new names
// only. An alias never passes a check: a bad date is refused under the old name too, "Gesehen" stays limited to changed wishes, anonymous callers are
// refused before anything is rewritten, and a refused request is neither saved nor counted.
// Counter-check: without the D3 lines in the table the old fields are ignored (purpose, colours and date do not arrive, the answer shows the defaults).
{
  const call = peer();
  /** A day in the future as ISO date. @param {number} n days from today @returns {string} */
  const day = (n) => localDay(n);

  /** How often the status page counted this old field (label = name on the status page). @type {(label: string) => Promise<number>} */
  const counted = (label) => call('GET', 'status').then((r) => (r.body.legacy_use.api_paths.find((/** @type {any} */ p) => p.old === label) || { count: 0 }).count);

  try {
    const st = (await call('GET', 'settings')).body;
    await call('PUT', 'settings', { ui: { ...st.ui, features: { ...st.ui?.features, wishes: true, wish_dates: true } } });
    await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });

    // POST wishes: purpose, further colours and the date under their old names
    const viaOld = await call('POST', 'wishes', { title: 'Wappen', material: 'PLA', color: 'Rot', color_hex: '#ff0000', zweck: 'deko', wunsch_bis: day(12),
      farben_mehr: [{ color: 'Blau', hex: '#0000ff' }] });
    const w = viaOld.body;
    expect((viaOld.status === 201 || viaOld.status === 200) && w.purpose === 'decor' && w.wanted_by === day(12) && w.more_colors?.[0]?.color === 'Blau',
      `POST wishes mit zweck, wunsch_bis, farben_mehr: Antwort mit den neuen Namen (${viaOld.status} ${w.purpose} ${w.wanted_by})`);
    expect(!['zweck', 'wunsch_bis', 'farben_mehr', 'gesehen', 'gast_hinweis', 'pforte_ref'].some((k) => k in w), 'die Antwort trägt keinen alten Feldnamen');
    const both = await call('POST', 'wishes', { title: 'Beide', zweck: 'deko', purpose: 'outdoor' });
    expect(both.body.purpose === 'outdoor', `alt und neu zugleich: neu gilt (${both.body.purpose})`);
    expect(await counted('Feld POST wishes: zweck') === 2 && await counted('Feld POST wishes: wunsch_bis') === 1 && await counted('Feld POST wishes: farben_mehr') === 1,
      'Status › Alte Namen zählt die Nutzung');
    const badDate = await call('POST', 'wishes', { title: 'x', wunsch_bis: '2026-02-30' });
    expect(badDate.status === 400, `ein unechtes Datum unter dem alten Namen wird wie unter dem neuen abgelehnt (${badDate.status})`);
    const anon = await call('POST', 'wishes', { title: 'Anonym', zweck: 'deko' }, 'anon');
    expect(anon.status === 401 || anon.status === 403, `anonym: abgewiesen (${anon.status})`);
    const titles = (await call('GET', 'wishes')).body.items.map((/** @type {any} */ x) => x.title);
    expect(!titles.includes('Anonym') && !titles.includes('x'), 'abgewiesene Anfragen legen nichts an');
    expect(!JSON.stringify((await call('GET', 'wishes')).body).match(/"(zweck|wunsch_bis|farben_mehr|gesehen|gast_hinweis)"/), 'die Liste trägt keinen alten Feldnamen');

    // PUT wishes/<id>: "seen" under its old name, only for a changed wish
    const guest = guestCreate(s.data, 'anna', [{ title: 'Vase' }, { title: 'Dose' }]);
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    db.exec(`UPDATE wishes SET status = 'changed', guest_hint = 'answer', seen = 0 WHERE id = ${guest.wishIds[0]}`);
    db.close();
    const seen = await call('PUT', `wishes/${guest.wishIds[0]}`, { gesehen: true });
    expect(seen.status === 200 && seen.body.seen === 1 && seen.body.guest_hint === null && !('gesehen' in seen.body),
      `PUT wishes/<id> mit gesehen (${seen.status} ${seen.body.seen})`);
    expect((await call('PUT', `wishes/${guest.wishIds[1]}`, { gesehen: true })).status === 400, 'der alte Name umgeht „nur an geänderten Wünschen“ nicht');
    expect(await counted('Feld PUT wishes/*: gesehen') === 2, 'Status › Alte Namen zählt „gesehen“ (die abgewiesene Anfrage zählt mit: sie war gültig geformt)');
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

await s.stop();
