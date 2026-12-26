// ZUGFeRD: documents of all kinds (invoice 19 %, credit note, cancellation, small business, intra-community, export)
// → generate CII XML and PDF, write files to OUT (then KoSIT validation) and check the PDF structure.
// Usage: node tests/zugferd-test.mjs [output folder]  (without it: a temp folder, cleared beforehand).
// The fixed examples for the document reader test live in tests/data/zf – renew them by hand from here when the format changes.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { APP, ok, startServer, client, fontsMissing, pdfBody, tempDir } from './helpers.mjs';
const OUT = process.argv[2] || tempDir('lh-zugferd-');
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const WITHOUT_FONT = await fontsMissing('PDF-Belege (ZUGFeRD, Angebot als PDF); die E-Rechnung als XML wird geprüft');
const s = await startServer();
const { B } = s;
const call = client(s.H, { strictMode: true });
const raw = async (p) => { const r = await fetch(B + p, { headers: { cookie: call.jar.a } }); return { status: r.status, type: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer()) }; };
// 1×1 PNG with alpha as logo
const png1 = `data:image/png;base64,${fs.readFileSync(`${APP}/public/icon-192.png`).toString('base64')}`;
/**
 * Check PDF/A-3 features (header, ID, XMP, fonts, color spaces), optionally with embedded invoice XML.
 * @param {Buffer} buf PDF
 * @param {string} name label for the message
 * @param {boolean} withXml with ZUGFeRD XML?
 * @returns {any} check result
 */
const pdfCheck = (buf, name, withXml) => {
  const s = buf.toString('latin1');
  const streams = [...s.matchAll(/\/FlateDecode \/Length (\d+) >>\nstream\n/g)].map((m) => { const st = m.index + m[0].length; try { return zlib.inflateSync(buf.subarray(st, st + Number(m[1]))).toString('latin1'); } catch { return ''; } });
  const xmp = (s.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/) || [''])[0];
  const okBase = s.startsWith('%PDF-1.7') && /%%EOF\n$/.test(s) && /\/ID \[<[0-9a-f]{32}>/.test(s) && /pdfaid:part>3</.test(xmp) && /pdfaid:conformance>B</.test(xmp)
    && /\/FontFile2/.test(s) && /\/ToUnicode/.test(s) && !/DeviceRGB/.test(s + streams.join('')) && !/DeviceGray/.test(s.replace(/\/SMask \d+ 0 R/g, '').replace(/\/Subtype \/Image \/Width \d+ \/Height \d+ \/ColorSpace \/DeviceGray/g, '')) && !/\/Encrypt/.test(s);
  const xmlOk = !withXml || (/\/AFRelationship \/Alternative/.test(s) && /\/AF \[/.test(s) && /\/EmbeddedFiles/.test(s) && /fx:ConformanceLevel>EN 16931</.test(xmp) && /fx:DocumentFileName>factur-x\.xml</.test(xmp));
  // cross-reference table correct?
  const sx = Number((s.match(/startxref\n(\d+)/) || [])[1]);
  const xrefOk = s.slice(sx, sx + 4) === 'xref';
  const offs = [...s.slice(sx).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
  const objOk = offs.every((o, i) => s.slice(o, o + 12).startsWith(`${i + 1} 0 obj`));
  ok(okBase && xmlOk && xrefOk && objOk, `${name}: PDF/A-3-Aufbau (${buf.length} Bytes${withXml ? ', mit factur-x.xml' : ''})${okBase ? '' : ' BASIS'}${xmlOk ? '' : ' XML'}${xrefOk && objOk ? '' : ' XREF'}`);
  // extract the embedded XML again
  if (withXml) {
    const m = s.match(/\/Type \/EmbeddedFile[^>]*>> \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/);
    const x = m ? zlib.inflateSync(buf.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))).toString('utf8') : '';
    return x;
  }
  return null;
};
/**
 * Paid before the invoice, odd cents (BR-CO-17) at 19 and 7 %, a cancellation at 7 %. One invoice of the app has one rate and one line:
 * no mixed rates, no discount and no shipping line to check.
 * @param {Array<[string, number]>} cases
 * @param {(name: string, price: number, qty: number, cust: any) => Promise<any>} mk
 * @param {any} cust
 */
async function addRateCases(cases, mk, cust) {
  /** Invoice for a new project. @param {string} label @param {number} price @param {object} body @param {boolean} [paid] */
  const bill = async (label, price, body, paid) => {
    const p = await mk(label, price, 3, cust);
    if (paid) await call('PUT', `projects/${p.id}`, { name: label, paid: true });
    const inv = await call('POST', `invoices/project/${p.id}`, { service_date: '2026-11-21', ...body });
    cases.push([label, inv.id]);
    return inv;
  };
  const prepaid = await bill('G-prepaid', 23.8, {}, true);
  const due = (await raw(`invoices/${prepaid.id}/cii`)).body.toString();
  ok(due.includes('<ram:TotalPrepaidAmount>23.80<') && due.includes('<ram:DuePayableAmount>0.00<'), 'G-prepaid: 23.80 received, 0.00 due');
  await bill('H-odd-cent-19', 10.05, {});
  await bill('I-odd-cent-prepaid-7', 10.16, { vat: 7 }, true);
  const seven = await bill('J-invoice-7', 100.11, { vat: 7 });
  cases.push(['K-cancellation-7', (await call('POST', `invoices/${seven.id}/cancel`, { reason: 'Falscher Preis' })).id]);
}
/**
 * Sender with a tax number only (no VAT ID), small business and 19 %: invoice, credit note, cancellation. The names start with T.
 * @param {Array<[string, number]>} cases
 * @param {(name: string, price: number, qty: number, cust: any) => Promise<any>} mk
 * @param {any} cust
 */
async function addTaxNumberCases(cases, mk, cust) {
  for (const [label, small] of [['small-business', '1'], ['invoice-19', '']]) {
    await call('PUT', 'settings', { biz_small: small, biz_vatid: '' });
    const p = await mk(`T ${label}`, 200, 2, cust);
    const inv = await call('POST', `invoices/project/${p.id}`, { service_date: '2026-11-22' });
    const credit = await call('POST', `invoices/${inv.id}/credit-note`, { amount: 20, reason: 'Kratzer' });
    const cancel = await call('POST', `invoices/${inv.id}/cancel`, { reason: 'Zurückgegeben' });
    cases.push([`T-${label}`, inv.id], [`T-${label}-credit-note`, credit.id], [`T-${label}-cancellation`, cancel.id]);
  }
  await call('PUT', 'settings', { biz_small: '', biz_vatid: 'DE123456789' });
}
/** BR-CO-26: the seller has an identifier or a VAT ID; with a VAT ID nothing is added. @param {string} name @param {string} xml */
function sellerIdCheck(name, xml) {
  const seller = xml.split('<ram:SellerTradeParty>')[1].split('</ram:SellerTradeParty>')[0];
  if (name.startsWith('T-')) ok(seller.startsWith('<ram:ID>12/345/67890</ram:ID><ram:Name>'), `${name}: ohne USt-IdNr. steht die Steuernummer als Kennung im ZUGFeRD`);
  else ok(seller.startsWith('<ram:Name>'), `${name}: mit USt-IdNr. keine zusätzliche Kennung`);
}
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const s0 = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...(s0.ui || {}), features: { ...((s0.ui || {}).features || {}), invoicing: true, customers: true, board: true } }, quote_vat_pct: 19 });
  const biz = { biz_name: 'Muster 3D', biz_owner: 'Max Müller', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt', biz_taxno: '12/345/67890', biz_vatid: 'DE123456789',
    biz_email: 'rechnung@example.org', biz_phone: '01234 5678', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_bic: 'COBADEFFXXX', biz_pay_days: 14, biz_logo: png1, biz_footer: 'Danke für Ihren Auftrag!' };
  await call('PUT', 'settings', biz);
  const cDE = await call('POST', 'customers', { name: 'Kunde GmbH & Co. KG', street: 'Industriestraße 10', zip: '54321', city: 'Köln', email: 'einkauf@example.com', contact_person: 'Erika Ölmann' });
  const cAT = await call('POST', 'customers', { name: 'Wiener Teile GmbH', street: 'Ringstraße 1', zip: '1010', city: 'Wien', country: 'AT', vat_id: 'ATU12345678', email: 'office@example.at' });
  const cCH = await call('POST', 'customers', { name: 'Zürich AG', street: 'Bahnhofstr. 5', zip: '8001', city: 'Zürich', country: 'CH', email: 'info@example.ch' });
  const mk = async (name, price, qty, cust) => { const p = await call('POST', 'projects', { name }); await call('PUT', `projects/${p.id}`, { name, customer_id: cust.id, price_agreed: price, quote_qty: qty }); return p; };
  const cases = [];
  const pA = await mk('Halterungen „Spezial“', 595, 5, cDE);
  const A = await call('POST', `invoices/project/${pA.id}`, { service_date: '2026-11-20', note: 'Lieferung frei Haus' });
  cases.push(['A-invoice-19', A.id]);
  const G = await call('POST', `invoices/${A.id}/credit-note`, { amount: 95.2, reason: 'Preisnachlass wegen Kratzern' });
  cases.push(['B-credit-note', G.id]);
  const S = await call('POST', `invoices/${A.id}/cancel`, { reason: 'Auftrag zurückgegeben' });
  cases.push(['C-cancellation', S.id]);
  const pK = await mk('Ersatzteile', 300, 3, cAT);
  const K = await call('POST', `invoices/project/${pK.id}`, { service_date: '2026-11-21', tax_mode: 'K' });
  cases.push(['D-intra-community', K.id]);
  const pG = await mk('Prototyp', 120, 1, cCH);
  const Gx = await call('POST', `invoices/project/${pG.id}`, { service_date: '2026-11-21', tax_mode: 'G' });
  cases.push(['E-export', Gx.id]);
  await addRateCases(cases, mk, cDE);
  // small business: new invoice after the switch
  await call('PUT', 'settings', { biz_small: '1' });
  const pE = await mk('Schlüsselanhänger', 48, 12, cDE);
  const E = await call('POST', `invoices/project/${pE.id}`, { service_date: '2026-11-22' });
  cases.push(['F-small-business', E.id]);
  await addTaxNumberCases(cases, mk, cDE);
  // a note whose 120th and 121st unit are one emoji: the line text on the invoice never ends on half a character
  const pN = await mk('Lange Notiz', 30, 1, cDE);
  await call('PUT', `projects/${pN.id}`, { notes: `${'y'.repeat(119)}😀` });
  cases.push(['F-note-at-limit', (await call('POST', `invoices/project/${pN.id}`, { service_date: '2026-11-22' })).id]);
  for (const [name, id] of cases) {
    const x = await raw(`invoices/${id}/cii`);
    ok(x.status === 200 && /CrossIndustryInvoice/.test(x.body.toString()), `${name}: CII-XML`);
    fs.writeFileSync(path.join(OUT, `${name}.xml`), x.body);
    sellerIdCheck(name, x.body.toString());
    if (name === 'F-note-at-limit') ok(x.body.toString().includes(`${'y'.repeat(119)}<`), `${name}: Positionstext endet vor dem Zeichen, ohne Ersatzzeichen`);
    // XRechnung (UBL) alongside – for the KoSIT validator
    const u = await raw(`invoices/${id}/xml`);
    ok(u.status === 200 && /(Invoice|CreditNote)-2/.test(u.body.toString()), `${name}: XRechnung (UBL)`);
    if (u.status === 200) { fs.mkdirSync(path.join(OUT, 'ubl'), { recursive: true }); fs.writeFileSync(path.join(OUT, 'ubl', `${name}.xml`), u.body); }
    if (WITHOUT_FONT) continue;
    const p = await raw(`invoices/${id}/pdf?zugferd=1`);
    pdfBody(p);
    ok(p.status === 200 && p.type === 'application/pdf', `${name}: PDF geladen (${p.status})`);
    if (p.status !== 200) { console.log('   ', p.body.toString().slice(0, 300)); continue; }
    fs.writeFileSync(path.join(OUT, `${name}.pdf`), p.body);
    const emb = pdfCheck(p.body, name, true);
    ok(emb === x.body.toString(), `${name}: eingebettete XML = CII-XML`);
  }
  const plain = WITHOUT_FONT ? null : await raw(`invoices/${A.id}/pdf`);
  if (plain) { pdfCheck(pdfBody(plain), 'A-ohne-XML', false); fs.writeFileSync(path.join(OUT, 'A-without-xml.pdf'), plain.body); }
  const ang = WITHOUT_FONT ? null : await fetch(`${B}invoices/quote/${pA.id}?pdf=1`, { method: 'POST', headers: { cookie: call.jar.a, 'content-type': 'application/json',
    origin: `${s.H}` }, body: '{}' });
  const angB = ang ? Buffer.from(await ang.arrayBuffer()) : Buffer.alloc(0);
  if (ang) ok(ang.status === 200, `Angebot als PDF (${ang.status})`);
  if (ang && ang.status === 200) { pdfCheck(angB, 'Angebot', false); fs.writeFileSync(path.join(OUT, 'offer.pdf'), angB); }
  // only the XRechnung lacks something (no email of the customer): the message names the other forms, the send window learns it
  const noMail = await call('POST', 'customers', { name: 'Ohne Mail GmbH', street: 'Weg 2', zip: '54321', city: 'Ort', country: 'DE' });
  const pM = await mk('Ohne Mailadresse', 40, 1, noMail);
  const M = await call('POST', `invoices/project/${pM.id}`, { service_date: '2026-11-22' });
  const refused = (await raw(`invoices/${M.id}/xml`)).body.toString();
  // the other forms first; reissuing only for a customer who insists on the XRechnung
  const otherWay = /neue Angaben ändern ihn nicht mehr\. Nimm stattdessen die E-Rechnung \(ZUGFeRD\) oder das PDF\. Braucht dein Kunde die XRechnung,/.test(refused);
  ok(otherWay, `XRechnung ohne Kunden-E-Mail rät zur anderen Form (${refused.slice(0, 160)})`);
  ok((await raw(`invoices/${M.id}/cii`)).status === 200, 'ZUGFeRD geht für denselben Beleg');
  ok(JSON.stringify((await call('GET', `invoices/${M.id}`)).einvoice_blocked) === '["xrechnung"]', 'der Beleg nennt die Form, der etwas fehlt');
  ok(JSON.stringify((await call('GET', `invoices/${A.id}`)).einvoice_blocked) === '[]', 'vollständiger Beleg: keine Form gesperrt');
  // mandatory details missing → understandable message (new invoice without tax number, small amount)
  await call('PUT', 'settings', { biz_taxno: '', biz_vatid: '' });
  const pX = await mk('Kleinkram', 20, 1, cDE);
  const X = await call('POST', `invoices/project/${pX.id}`, {});
  const bad = await raw(`invoices/${X.id}/cii`);
  ok(bad.status === 400 && /Steuernummer/.test(bad.body.toString()), `fehlende Steuernummer → Hinweis (${bad.body.toString().slice(0, 90)})`);
  ok(!/TypeError|ReferenceError|SyntaxError/.test(s.log()), 'keine Programmfehler im Log');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(s.log().slice(-2000)); await s.stop(); process.exit(process.exitCode || 0); }
