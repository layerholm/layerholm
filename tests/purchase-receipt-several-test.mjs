// Test purchase receipts for several devices and repair with ticket (28.11.2026):
//  1. existing 1:1 receipts (old table 'kaufbelege', old file names) are taken over at start
//  2. one receipt for printer + AMS ("im Lieferumfang" (included in delivery) 0 €), warranty applies to both
//  3. invoice with several items (e-invoice): item "AMS HT" instead of the total amount
//  4. edit a receipt afterwards (without a new file), reassign/detach devices, delete – costs never twice
//  5. permissions ("Nur ansehen" (view only), "Werkstatt" (workshop))
//  6. Repair: ticket number and link (only http/https, javascript: rejected), change, clear
// Made-up test data only, own server with an empty temp data folder on 127.0.0.1.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { OLD_RECEIPT_TABLE, OLD_RECEIPT_FIELDS } from './legacy/german-data.mjs';
import { APP_URL, ok, startServer, client, tempDir } from './helpers.mjs';
import { localDay } from './local-day.mjs';

const { setupSchema } = await import(`${APP_URL}/lib/db/schema.js`);
const { addMonths } = await import(`${APP_URL}/lib/billing/purchase-receipt-data.js`);

/** Purchase days some months before today, so the warranties are still running whenever the test runs. */
const PRINTER_DAY = localDay(-290), AMS_DAY = localDay(-225), AMS_DAY_EDITED = localDay(-224), NEW_DAY = localDay(-200);
/** End of the warranty, as the app counts it. @param {string} day @param {number} months @returns {string} */
const until = (day, months) => addMonths(day, months);

// ---------- 1. prepare a data folder with the "old" state ----------
const data = tempDir('lh-receipts-several-');
const oldFile = `printer-1-${'a1'.repeat(8)}.pdf`;
const oldPdf = Buffer.concat([Buffer.from('%PDF-1.4\n% alter Testbeleg\n'), crypto.randomBytes(300)]);
{
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  setupSchema(db);
  db.exec('DROP TABLE purchase_receipt_devices; DROP TABLE purchase_receipt_docs;'); // state before the conversion
  db.exec(`CREATE TABLE ${OLD_RECEIPT_TABLE} (kind TEXT NOT NULL, ref_id INTEGER NOT NULL, shop TEXT, price REAL, purchase_date TEXT,
    warranty_months INTEGER, file TEXT, file_name TEXT, file_type TEXT, file_size INTEGER, updated_at TEXT, receipt_no TEXT, PRIMARY KEY (kind, ref_id))`);
  db.prepare("INSERT INTO printers (id, name, model, price, purchase_date) VALUES (1, 'H2C Test', 'H2C', 1549, ?)").run(PRINTER_DAY);
  db.prepare("INSERT INTO ams_units (id, name, type, slots, sort, printer_id) VALUES (11, 'AMS links', 'AMS 2 Pro', 4, 1, 1), (12, 'AMS HighTemp', 'AMS HT', 1, 2, 1)").run();
  db.prepare(`INSERT INTO ${OLD_RECEIPT_TABLE} (kind, ref_id, shop, price, warranty_months, file, file_name, file_type, file_size, receipt_no)
    VALUES ('printer', 1, 'Testshop GmbH', NULL, 24, ?, 'Rechnung H2C.pdf', 'application/pdf', ?, 'RE-1001')`).run(oldFile, oldPdf.length);
  db.prepare(`INSERT INTO ${OLD_RECEIPT_TABLE} (kind, ref_id, shop, price, purchase_date, warranty_months) VALUES ('ams', 12, 'Testshop GmbH', 389.97, ?, 24)`).run(AMS_DAY);
  db.close();
  fs.mkdirSync(path.join(data, OLD_RECEIPT_TABLE));
  fs.writeFileSync(path.join(data, OLD_RECEIPT_TABLE, oldFile), oldPdf);
}

const S = await startServer({ data });
const call = client(S.H, { whoFirst: true, short: true });
/** Costs per printer (evaluation) for the test printer. */
const costsH2C = async () => (await call('admin', 'GET', 'insights')).j.by_printer.printers.find((p) => p.id === 1);

/**
 * Small UBL invoice with items (net, 19 %).
 * @param {Array<[string, number]>} lines
 * @returns {Buffer}
 */
function ubl(lines) {
  const net = lines.reduce((s, [, v]) => s + v, 0);
  const rows = lines.map(([n, v], i) => `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">${v.toFixed(2)}</cbc:LineExtensionAmount><cac:Item><cbc:Name>${n}</cbc:Name>
    <cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item></cac:InvoiceLine>`).join('');
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
    xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
    <cbc:ID>RE-2002</cbc:ID><cbc:IssueDate>${AMS_DAY}</cbc:IssueDate><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
    <cac:AccountingSupplierParty><cac:Party><cac:PartyName><cbc:Name>Testshop GmbH</cbc:Name></cac:PartyName></cac:Party></cac:AccountingSupplierParty>
    <cac:LegalMonetaryTotal><cbc:TaxInclusiveAmount currencyID="EUR">${(net * 1.19).toFixed(2)}</cbc:TaxInclusiveAmount></cac:LegalMonetaryTotal>${rows}</Invoice>`);
}

try {
  await call('admin', 'POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const pwV = crypto.randomBytes(9).toString('hex'), pwW = crypto.randomBytes(9).toString('hex');
  await call('admin', 'POST', 'users', { name: 'worker', password: pwW, role: 'workshop' });
  await call('admin', 'POST', 'users', { name: 'watcher', password: pwV, role: 'view' });
  await call('work', 'POST', 'auth/login', { name: 'worker', password: pwW });
  await call('view', 'POST', 'auth/login', { name: 'watcher', password: pwV });
  const st = (await call('admin', 'GET', 'settings')).j;
  const ui = st.ui || {}; ui.features = { ...(ui.features || {}), purchase_receipts: true, repairs: true };
  await call('admin', 'PUT', 'settings', { ui });

  // ---------- 1. Taking over the existing receipts ----------
  const p1 = (await call('admin', 'GET', 'purchase-receipts/printer/1')).j;
  ok(p1.receipt_id && p1.shop === 'Testshop GmbH' && p1.receipt_no === 'RE-1001' && p1.price === 1549 && p1.purchase_date === PRINTER_DAY,
    `Übernahme Drucker: Beleg mit Händler, Nummer, Preis aus printers.price (${p1.price}), Kaufdatum`);
  ok(p1.file && p1.file.name === 'Rechnung H2C.pdf', 'Übernahme Drucker: Datei bleibt zugeordnet');
  const dlOld = await call('work', 'GET', 'purchase-receipts/printer/1/file');
  ok(dlOld.s === 200 && Buffer.compare(dlOld.j, oldPdf) === 0, 'alte Datei (alter Dateiname) lässt sich weiter laden');
  const a12 = (await call('admin', 'GET', 'purchase-receipts/ams/12')).j;
  ok(a12.receipt_id && a12.receipt_id !== p1.receipt_id && a12.price === 389.97 && a12.total === 389.97 && a12.warranty_until === until(AMS_DAY, 24),
    `Übernahme AMS: eigener Beleg mit bisherigem Betrag ${a12.price}`);
  const a11 = (await call('admin', 'GET', 'purchase-receipts/ams/11')).j;
  ok(a11.receipt_id === null && a11.purchase_date === null, 'AMS ohne bisherigen Beleg: kein Beleg');
  const k0 = await costsH2C();
  ok(k0.price === 1549 && k0.ams_price === 389.97, `Kosten je Drucker: Drucker ${k0.price} + AMS ${k0.ams_price} (vorher zählte das AMS nirgends)`);

  // ---------- 2. One receipt for printer + AMS (included in delivery) ----------
  const bid = p1.receipt_id;
  const d1 = await call('admin', 'PUT', `purchase-receipts/receipt/${bid}`, { purchase_date: PRINTER_DAY, receipt_no: 'RE-1001', shop: 'Testshop GmbH', total: '1.549,00',
    warranty_months: 24, devices: [{ kind: 'printer', id: 1, amount: '1549,00' }, { kind: 'ams', id: 11, included: true }] });
  ok(d1.s === 200 && d1.j.devices.length === 2 && d1.j.total === 1549 && d1.j.rest === 0, `Beleg mit 2 Geräten gespeichert (Rest ${d1.j.rest})`);
  const a11b = (await call('admin', 'GET', 'purchase-receipts/ams/11')).j;
  ok(a11b.receipt_id === bid && a11b.included === true && a11b.price === 0 && a11b.file && a11b.other_devices.some((g) => g.kind === 'printer' && g.id === 1),
    'AMS hängt am Beleg des Druckers: im Lieferumfang (0 €), Datei sichtbar, „mit H2C“');
  const all = (await call('admin', 'GET', 'purchase-receipts')).j;
  ok(Array.isArray(all.receipts) && !(OLD_RECEIPT_FIELDS.receipts in all) && all.items.every((x) => !(OLD_RECEIPT_FIELDS.other in x))
    && all.items.some((x) => Array.isArray(x.other_devices)),
    'GET purchase-receipts: receipts und other_devices, keine alten Namen');
  ok(a11b.warranty_until === until(PRINTER_DAY, 24), `Garantie des Belegs gilt auch für das AMS (${a11b.warranty_until})`);
  const dlAms = await call('work', 'GET', 'purchase-receipts/ams/11/file');
  ok(dlAms.s === 200 && Buffer.compare(dlAms.j, oldPdf) === 0, 'Beleg-Datei auch über das AMS abrufbar');
  const rep = await call('work', 'POST', 'repairs', { device_kind: 'ams', device_id: 11, title: 'zieht nicht ein' });
  ok(rep.j.warranty === true && rep.j.receipt && rep.j.receipt.has_file, 'Reparatur am mitgelieferten AMS: Garantie und Beleg aus dem gemeinsamen Beleg');
  ok((await costsH2C()).price === 1549, 'Drucker-Kaufpreis unverändert 1549 (AMS mit 0 € zählt nichts dazu)');

  // ---------- 3. Invoice with several items ----------
  const xml = ubl([['Bambu Lab AMS HT', 299], ['PLA Basic Schwarz 1 kg', 19.99], ['Düsen-Set 0,4 mm', 25]]);
  const before = await call('admin', 'POST', 'purchase-receipts/parse', xml, 'application/xml');
  const pos = before.j.positions || [];
  ok(before.s === 200 && pos.length === 3 && pos[0].text === 'Bambu Lab AMS HT' && pos[0].amount === 355.81 && before.j.total === 409.35,
    `Belegleser: 3 Positionen brutto (AMS HT ${pos[0] && pos[0].amount}), Gesamt ${before.j.total}`);
  const doc2 = await call('admin', 'PUT', `purchase-receipts/receipt/${a12.receipt_id}`, { purchase_date: before.j.date, receipt_no: before.j.number, shop: before.j.vendor, total:
    before.j.total,
    warranty_months: 24, positions: pos, devices: [{ kind: 'ams', id: 12, amount: pos[0].amount, position: 0 }] });
  ok(doc2.s === 200 && doc2.j.devices[0].amount === 355.81 && doc2.j.devices[0].position_text === 'Bambu Lab AMS HT' && doc2.j.rest === 53.54,
    `AMS HT: Betrag der Position statt Gesamtbetrag, Rest ${doc2.j.rest} nicht zugeordnet`);
  const up = await call('admin', 'PUT', `purchase-receipts/receipt/${a12.receipt_id}/file?name=invoice-ht.xml`, xml, 'application/xml');
  ok(up.s === 200 && up.j.file && up.j.file.type === 'application/xml', 'E-Rechnung am Beleg gespeichert');
  const again = await call('admin', 'POST', `purchase-receipts/receipt/${a12.receipt_id}/parse`);
  ok(again.s === 200 && again.j.positions.length === 3, 'gespeicherte Datei erneut auslesen → Positionen');
  ok((await costsH2C()).ams_price === 355.81, 'Kosten je Drucker: AMS HT mit dem Positionsbetrag, nicht mit dem Gesamtbetrag');

  // ---------- 4. Edit, reassign, detach, delete ----------
  const ed = await call('admin', 'PUT', `purchase-receipts/receipt/${a12.receipt_id}`, { purchase_date: AMS_DAY_EDITED, receipt_no: 'RE-2002b', shop: 'Testshop', total: '409,38',
    warranty_months: 36, devices: [{ kind: 'ams', id: 12, amount: '350', position: 0 }] });
  ok(ed.s === 200 && ed.j.shop === 'Testshop' && ed.j.receipt_no === 'RE-2002b' && ed.j.warranty_until === until(AMS_DAY_EDITED, 36) && ed.j.file
    && ed.j.devices[0].amount === 350, 'Beleg nachträglich bearbeitet (Händler, Nummer, Datum, Garantie, Betrag) – Datei bleibt');
  const solo = await call('admin', 'PUT', `purchase-receipts/receipt/${bid}`, { devices: [{ kind: 'printer', id: 1, amount: '1549' }, { kind: 'ams', id: 11, included: true },
    { kind: 'ams', id: 12, amount: '1' }] });
  ok(solo.s === 409, `einziges Gerät eines anderen Belegs wird nicht weggenommen (${solo.s})`);
  const known = await call('admin', 'POST', 'purchase-receipts/receipt', { purchase_date: NEW_DAY, shop: 'Testshop', receipt_no: 'RE-2002b', total: '5',
    devices: [{ kind: 'ams', id: 12, amount: '5' }] });
  ok(known.s === 409 && !known.j.duplicate && /einzige Gerät/.test(known.j.error), 'bekannte Nummer, Gerät nicht frei: gleich der Grund statt einer Rückfrage, die nichts bringt');
  const both = (await call('admin', 'GET', `purchase-receipts/receipt/${bid}`)).j.devices.map((d) => ({ kind: d.kind, id: d.id, amount: '1' }));
  const taking = await call('admin', 'POST', 'purchase-receipts/receipt', { purchase_date: NEW_DAY, shop: 'Zweitshop', total: '2', devices: both });
  ok(both.length > 1 && taking.s === 409 && /alle Geräte/.test(taking.j.error), `ein neuer Beleg nimmt einem anderen nicht alle Geräte (${taking.s})`);
  const fresh = await call('admin', 'POST', 'purchase-receipts/receipt', { purchase_date: NEW_DAY,
    shop: 'Zweitshop', total: '1200', devices: [{ kind: 'printer', id: 1, amount:
    '1200' }] });
  ok(fresh.s === 201 && fresh.j.devices.length === 1, 'neuer Beleg, Drucker umgehängt');
  const k1 = await costsH2C();
  const old = (await call('admin', 'GET', `purchase-receipts/receipt/${bid}`)).j;
  ok(k1.price === 1200 && old.devices.length === 1 && old.devices[0].kind === 'ams', `Umhängen: Drucker zählt nur noch mit 1200 (nicht 1549 + 1200), alter Beleg behält das AMS`);
  ok(k1.total === 1200 + 350 + k1.extras + k1.material + k1.power, `Summe je Drucker = Drucker + AMS + Posten (${k1.total})`);
  const empty = await call('admin', 'PUT', `purchase-receipts/receipt/${fresh.j.id}`, { devices: [] });
  ok(empty.s === 400, 'Beleg ohne Gerät wird abgelehnt');
  const neg = await call('admin', 'PUT', `purchase-receipts/receipt/${fresh.j.id}`, { devices: [{ kind: 'printer', id: 1, amount: '-5' }] });
  ok(neg.s === 400, 'negativer Betrag abgelehnt');
  const foreign = await call('admin', 'PUT', `purchase-receipts/receipt/${fresh.j.id}`, { devices: [{ kind: 'printer', id: 999, amount: '5' }] });
  ok(foreign.s === 404, 'unbekanntes Gerät abgelehnt');
  // purchase price changed in the printer form → receipt shows the same value (one source)
  await call('admin', 'PUT', 'printers/1', { price: 1250 });
  ok((await call('admin', 'GET', `purchase-receipts/receipt/${fresh.j.id}`)).j.devices[0].amount === 1250,
    'Drucker-Betrag kommt aus printers.price (Formular und Beleg stimmen überein)');
  const del = await call('admin', 'DELETE', `purchase-receipts/receipt/${fresh.j.id}`);
  ok(del.s === 200 && (await costsH2C()).price === 0 && (await call('admin', 'GET', 'purchase-receipts/printer/1')).j.receipt_id === null,
    'Beleg gelöscht: Drucker ohne Beleg und ohne Kaufpreis (zählt nicht weiter)');
  const delHt = await call('admin', 'DELETE', `purchase-receipts/receipt/${a12.receipt_id}`);
  const files = fs.readdirSync(path.join(data, 'purchase-receipts'));
  ok(delHt.s === 200 && !files.some((f) => f.endsWith('.xml')) && (await costsH2C()).ams_price === 0, 'Beleg mit Datei gelöscht: Datei weg, AMS zählt nicht mehr');

  // ---------- 5. Permissions ----------
  const vl = (await call('view', 'GET', 'purchase-receipts')).j;
  ok(!('receipts' in vl) && !(OLD_RECEIPT_FIELDS.receipts in vl) && vl.items.every((x) => !('price' in x) && !('other_devices' in x)
    && !(OLD_RECEIPT_FIELDS.other in x)), '„Nur ansehen“: keine Belege, keine Beträge');
  ok((await call('view', 'GET', `purchase-receipts/receipt/${bid}`)).s === 403 && (await call('view', 'GET',
    'purchase-receipts/receipt')).s === 403, '„Nur ansehen“: Beleg-Routen gesperrt');
  ok((await call('work', 'PUT', `purchase-receipts/receipt/${bid}`, { shop: 'x' })).s === 403 && (await call('work',
    'POST', 'purchase-receipts/receipt', { devices: [] })).s === 403
    && (await call('work', 'DELETE', `purchase-receipts/receipt/${bid}`)).s === 403, 'Werkstatt darf Belege nicht ändern, anlegen, löschen');
  ok((await call('work', 'GET', `purchase-receipts/receipt/${bid}`)).s === 200, 'Werkstatt sieht den Beleg');

  // ---------- 6. Repair with ticket ----------
  const t1 = await call('work', 'POST', 'repairs', { device_kind: 'printer', device_id: 1, title: 'Lüfter laut', ticket_no: '  BL-123456 ',
    ticket_url: 'https://support.example.test/ticket/123456' });
  ok(t1.s === 201 && t1.j.ticket_no === 'BL-123456' && t1.j.ticket_url === 'https://support.example.test/ticket/123456', 'Ticketnummer und Link gespeichert');
  for (const evil of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'ftp://example.test/x', 'support.example.test/1', ' vbscript:x']) {
    const r = await call('work', 'POST', 'repairs', { device_kind: 'printer', device_id: 1, title: 'x', ticket_url: evil });
    ok(r.s === 400, `Link „${evil}“ abgelehnt (${r.s})`);
  }
  const t2 = await call('work', 'PUT', `repairs/${t1.j.id}`, { ticket_no: 'BL-999', ticket_url: 'http://support.example.test/999' });
  ok(t2.s === 200 && t2.j.ticket_no === 'BL-999' && t2.j.ticket_url === 'http://support.example.test/999', 'Ticket geändert (http geht auch)');
  ok((await call('work', 'PUT', `repairs/${t1.j.id}`, { ticket_url: 'javascript:alert(1)' })).s === 400, 'Ändern auf javascript:-Link abgelehnt');
  const t3 = await call('work', 'PUT', `repairs/${t1.j.id}`, { status: 'checking' });
  ok(t3.j.ticket_no === 'BL-999', 'Ticket bleibt, wenn es nicht mitgeschickt wird');
  const t4 = await call('work', 'PUT', `repairs/${t1.j.id}`, { ticket_no: '', ticket_url: '' });
  ok(t4.j.ticket_no === null && t4.j.ticket_url === null, 'Ticket leeren geht');
  const list = (await call('view', 'GET', 'repairs')).j.items;
  ok(list.some((r) => r.id === t1.j.id && 'ticket_no' in r), 'Ticket-Felder in der Liste');
} catch (e) { ok(false, `Ausnahme ${e.stack}`); }
finally {
  if (process.exitCode) console.log(S.log().slice(-3000));
  await S.stop();
}
