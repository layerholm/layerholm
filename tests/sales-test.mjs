// Sales: customer, project with status/price/paid, board, guest link (public, without login), invoice number, person, annual list
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { localDay } from './local-day.mjs';
const s = await startServer();
const { B } = s;
const call = client(s.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const st = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), board: true, customers: true, guest_link: true, invoicing: true, per_person: true, yearly_list: true } }, biz_name: 'Test 3D', biz_footer: 'Danke', biz_small: '1', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '12/345/67890' });
  const c = await call('POST', 'customers', { name: 'Verein Muster', address: 'Hauptstr. 1\n12345 Ort' });
  const pj = await call('POST', 'projects', { name: 'Vereinsschilder' });
  await call('PUT', `projects/${pj.id}`, { name: 'Vereinsschilder', customer_id: c.id, stage: 'printing', price_agreed: '49,50', paid: true, due_date: '2026-12-01' });
  const t = await call('GET', 'sales/board');
  const tp = t.projects.find((x) => x.id === pj.id);
  ok(tp.stage === 'printing' && tp.customer === 'Verein Muster' && tp.price === 49.5 && tp.paid, `Tafel: ${JSON.stringify(tp)}`);
  const k = await call('GET', 'sales/customers');
  ok(k[0].revenue === 49.5, `Kunde Umsatz ${k[0].revenue}`);
  const l = await call('POST', `sales/link/${pj.id}`);
  // public without cookie
  const pubR = await fetch(`${s.H}/api/public/order/${l.token}`);
  const pub = await pubR.json();
  ok(pubR.ok && pub.name === 'Vereinsschilder' && pub.stage === 'printing' && pub.from === 'Test 3D'
    && pub.price === undefined, `Gäste-Link ohne Anmeldung: ${JSON.stringify(pub)}`);
  const page = await fetch(`${s.H}/a/${l.token}`);
  ok(page.ok && (await page.text()).includes('Projektstand'), 'Gäste-Seite /a/… erreichbar (heißt laut Glossar „Projektstand“)');
  const bad = await fetch(`${s.H}/api/public/order/xxxxxxxxxxxxxxxxxxxxxxx`);
  ok(bad.status === 404, 'falscher Schlüssel → 404');
  await call('DELETE', `sales/link/${pj.id}`);
  ok((await fetch(`${s.H}/api/public/order/${l.token}`)).status === 404, 'gelöschter Link → 404');
  const invR = await call('POST', `invoices/project/${pj.id}`, {}); const inv = { id: invR.id, invoice_no: invR.no, data: invR };
  let inv2 = inv;
  try { inv2 = { invoice_no: (await call('POST', `invoices/project/${pj.id}`, {})).no }; } catch (e) { ok(/409/.test(e.message), `zweite Rechnung abgelehnt (${e.message})`); }
  ok(/^\d{4}-001$/.test(inv.invoice_no) && inv2.invoice_no === inv.invoice_no, `Rechnungsnummer ${inv.invoice_no} (bleibt gleich)`);
  const pr = await call('POST', 'prints', { name: 'Schild', date: localDay(), duration_s: 3600, items: [] }).catch((e) => { ok(false, `Druck anlegen: ${e.message}`); return null; });
  if (pr && pr.id) { await call('PUT', `prints/${pr.id}`, { person: 'Max' }); const per = await call('GET', 'sales/people'); ok(per.some((x) => x.person === 'Max'), `Person: ${JSON.stringify(per)}`); } else console.log('   (Druck anlegen über API nicht möglich – Person-Test übersprungen)');
  // customer number, frozen invoice, lock
  ok(c.customer_no === 'K0001', `Kundennummer ${c.customer_no}`);
  ok(inv.data && inv.data.to.customer_no === 'K0001' && inv.data.total === 49.5 && /Hauptstr/.test(inv.data.to.street), 'Rechnung eingefroren (Kunde, Betrag)');
  let e1 = ''; try { await call('PUT', `projects/${pj.id}`, { name: 'Vereinsschilder', price_agreed: 60 }); } catch (x) { e1 = x.message; }
  ok(/409/.test(e1), 'Preis nach Rechnung gesperrt');
  let e2 = ''; try { await call('PUT', `projects/${pj.id}`, { name: 'Anderer Name' }); } catch (x) { e2 = x.message; }
  ok(/409/.test(e2), 'Name nach Rechnung gesperrt');
  await call('PUT', `projects/${pj.id}`, { name: 'Vereinsschilder', price_agreed: 49.5, paid: true, stage: 'delivered', notes: 'collected' });
  const changed = (await call('GET', 'projects')).find((x) => x.id === pj.id);
  ok(changed.stage === 'delivered' && changed.notes === 'collected',
    `bezahlt/Stand/Notiz ändern geht (${changed.stage}, ${changed.notes})`);
  await call('PUT', `customers/${c.id}`, { name: 'Verein Muster', address: 'Neue Str. 9\n99999 Woanders' });
  const re = { existing: true, data: await call('GET', `invoices/${inv.id}`) };
  ok(re.existing && /Hauptstr/.test(re.data.to.street), 'Nachdruck zeigt die alte Anschrift (eingefroren)');
  let e3 = ''; try { await call('DELETE', `projects/${pj.id}`); } catch (x) { e3 = x.message; }
  ok(/409/.test(e3), 'Projekt mit Rechnung nicht löschbar');
  let e4 = ''; try { await call('DELETE', `customers/${c.id}`); } catch (x) { e4 = x.message; }
  ok(/409/.test(e4), 'Kunde mit Rechnung nicht löschbar');
  const c2 = await call('POST', 'customers', { name: 'Zwei' });
  const c3 = await call('POST', 'customers', { name: 'Drei', customer_no: 'K0001' });
  await call('DELETE', `customers/${c3.id}`);
  const c4 = await call('POST', 'customers', { name: 'Vier' });
  ok(c2.customer_no === 'K0002' && c3.customer_no === 'K0003' && c4.customer_no === 'K0004', `fortlaufend, nicht frei wählbar, nie neu vergeben: ${c2.customer_no} ${c3.customer_no} ${c4.customer_no}`);
  const pNo = await call('POST', 'projects', { name: 'Ohne Preis' });
  let e5 = ''; try { await call('POST', `invoices/project/${pNo.id}`, {}); } catch (x) { e5 = x.message; }
  ok(/400/.test(e5), 'Rechnung ohne Preis abgelehnt');
  // Project was already marked paid before the invoice → booked as a payment when issuing, the invoice is paid
  const ib = await call('GET', `invoices/${inv.id}`);
  ok(ib.state.status === 'paid' && ib.payments.length === 1, `vorab „bezahlt“ als Zahlung übernommen: ${ib.state.status}`);
  const csv = await (await fetch(`${B}sales/year.csv?year=${new Date().getFullYear()}`, { headers: { cookie: call.jar.a } })).text();
  ok(csv.includes('Vereinsschilder') && csv.includes('49,5'), 'Jahresliste enthält den bezahlten Auftrag');
} catch (e) { console.log('FEHLER', e.message); process.exitCode = 1; }
finally { const errs = s.log().split('\n').filter((l2) => /error|exception/i.test(l2)); if (errs.length) console.log('Log:', errs.slice(0, 8).join('\n')); await s.stop(); }