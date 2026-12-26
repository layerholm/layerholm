// View-only role without customer/business data + content security policy (CSP) + no embedded code in HTML
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { APP, ok, startServer, client } from './helpers.mjs';
const s = await startServer();
const call = client(s.H, { whoFirst: true });
try {
  await call('admin', 'POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const st = (await call('admin', 'GET', 'settings')).body;
  await call('admin', 'PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), invoicing: true, customers: true, board: true } },
    biz_name: 'Muster 3D', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_taxno: '12/345/67890' });
  const c = (await call('admin', 'POST', 'customers', { name: 'Geheim GmbH', street: 'Weg 1', zip: '11111', city: 'Ort' })).body;
  const p = (await call('admin', 'POST', 'projects', { name: 'Halter' })).body;
  await call('admin', 'PUT', `projects/${p.id}`, { name: 'Halter', customer_id: c.id, price_agreed: 99, quote_for: 'Geheim GmbH' });
  const pw = crypto.randomBytes(9).toString('hex');
  const u = await call('admin', 'POST', 'users', { name: 'onlooker', password: pw, role: 'view' });
  ok(u.status < 300, `Konto „nur ansehen“ angelegt (${u.status})`);
  const li = await call('view', 'POST', 'auth/login', { name: 'onlooker', password: pw });
  ok(li.status === 200 && call.jar.view, 'angemeldet als „nur ansehen“');
  // Customer type (controls dunning fees) is set by the admin only – workshop creates customers as private and does not change the type
  const pw3 = crypto.randomBytes(9).toString('hex');
  await call('admin', 'POST', 'users', { name: 'workbench', password: pw3, role: 'workshop' });
  await call('work', 'POST', 'auth/login', { name: 'workbench', password: pw3 });
  const wk = await call('work', 'POST', 'customers', { name: 'Werkstattkunde', customer_type: 'company' });
  ok(wk.status === 201 && wk.body.customer_type === 'private', `Werkstatt: neuer Kunde bleibt „privat“ (${wk.status} ${wk.body.customer_type})`);
  await call('admin', 'PUT', `customers/${wk.body.id}`, { name: 'Werkstattkunde', customer_type: 'company' });
  const wk2 = await call('work', 'PUT', `customers/${wk.body.id}`, { name: 'Werkstattkunde', notes: 'Notiz', customer_type: 'authority' });
  ok(wk2.status === 200 && wk2.body.customer_type === 'company' && wk2.body.notes === 'Notiz', 'Werkstatt: Notiz geändert, Kundenart bleibt „firma“');
  // Name/address of a business customer is changed by the admin only (otherwise company → private person with a company dunning fee, audit run 29.11. N2)
  const wk3 = await call('work', 'PUT', `customers/${wk.body.id}`, { name: 'Max Privat', street: 'Weg 2' });
  ok(wk3.status === 403, `Werkstatt: Name/Anschrift eines Firmenkunden gesperrt (${wk3.status})`);
  ok((await call('admin', 'PUT', `customers/${wk.body.id}`, { name: 'Werkstattkunde GmbH' })).status === 200, 'Admin darf Name ändern');
  const pk = await call('work', 'POST', 'customers', { name: 'Privat Anna' });
  ok((await call('work', 'PUT', `customers/${pk.body.id}`, { name: 'Privat Anna B.', city: 'Ort' })).status === 200, 'Werkstatt: Privatkunde bleibt änderbar');
  ok((await call('view', 'GET', 'customers')).status === 403, 'Kundenliste gesperrt');
  ok((await call('view', 'GET', `customers/${c.id}`)).status === 403, 'einzelner Kunde gesperrt');
  ok((await call('view', 'GET', 'invoices/ledger')).status === 403, 'Rechnungsbuch gesperrt');
  ok((await call('view', 'GET', 'sales/customers')).status === 403, 'Kundenkarte gesperrt');
  ok((await call('view', 'GET', 'sales/year.csv?year=2026')).status === 403, 'Jahresliste gesperrt');
  ok((await call('view', 'GET', 'comfort/report')).status === 403, 'Monatsbericht gesperrt');
  const pj = (await call('view', 'GET', 'projects')).body.find((x) => x.id === p.id);
  ok(pj && pj.name === 'Halter' && !('customer_id' in pj) && !('price_agreed' in pj) && !('quote_for' in pj), 'Projekte ohne Kunde und Preis');
  const one = (await call('view', 'GET', `projects/${p.id}`)).body;
  ok(!JSON.stringify(one).includes('Geheim'), 'einzelnes Projekt ohne Kundenname');
  const vs = (await call('view', 'GET', 'settings')).body;
  ok(!Object.keys(vs).some((k) => k.startsWith('biz_')), 'Einstellungen ohne Rechnungsangaben (IBAN, Steuernummer)');
  const as = (await call('admin', 'GET', 'settings')).body;
  ok(as.biz_iban, 'Admin sieht die Rechnungsangaben weiter');
  const tf = await call('view', 'GET', 'sales/board');
  ok(tf.status === 200 && tf.body.limited && !JSON.stringify(tf.body).includes('Geheim') && tf.body.projects.every((x) => x.price === null), 'Auftrags-Tafel ohne Kunde und Preis');
  const at = (await call('admin', 'GET', 'sales/board')).body;
  ok(at.projects.some((x) => x.customer === 'Geheim GmbH' && x.price === 99), 'Admin sieht Kunde und Preis auf der Tafel');
  ok((await call('view', 'GET', 'spools')).status === 200, 'Lager weiter lesbar');
  // Findings of the second audit
  const ps = (await call('view', 'GET', 'projectsummary')).body.find((x) => x.id === p.id);
  ok(ps && !('customer_id' in ps) && !('quote_for' in ps) && !('price_agreed' in ps) && !('public_token' in ps) && !('price_suggestion' in ps) && 'cost' in ps, 'Projektübersicht ohne Kunde/Preis/Gäste-Link');
  ok((await call('admin', 'GET', 'projectsummary')).body.find((x) => x.id === p.id).quote_for === 'Geheim GmbH', 'Admin: Projektübersicht vollständig');
  ok((await call('view', 'GET', `projectquote/${p.id}`)).status === 403 && (await call('view', 'GET', 'export/prints.csv')).status === 403, 'Kalkulation und Exporte gesperrt');
  const pv = (await call('view', 'GET', 'prints')).body;
  ok(Array.isArray(pv) && pv.every((x) => !('sale_price' in x) && !('margin_pct' in x)), 'Drucke ohne Verkaufspreis/Marge');
  ok((await call('admin', 'GET', 'prints?limit=10&offset=1e400')).status === 200, 'offset=1e400 ergibt keinen Serverfehler');
  // Bulk action: all or nothing
  const s1 = (await call('admin', 'POST', 'spools', { manufacturer: 'A', material: 'PLA', color: 'Rot', weight_g: 1000 })).body;
  const s2 = (await call('admin', 'POST', 'spools', { manufacturer: 'A', material: 'PLA', color: 'Blau', weight_g: 1000 })).body;
  const bulk = await call('admin', 'POST', 'spools/bulk', { items: [{ id: s1.id, body: { location: 'Regal 1' } }, { id: s2.id, body: { location: 'Regal 1' } }] });
  ok(bulk.status === 200 && bulk.body.length === 2 && bulk.body.every((x) => x.location === 'Regal 1'), 'Sammelaktion: beide Rollen umgelagert');
  const badB = await call('admin', 'POST', 'spools/bulk', { items: [{ id: s1.id, body: { location: 'Regal 2' } }, { id: 999999, body: { location: 'Regal 2' } }] });
  const s1b = (await call('admin', 'GET', `spools/${s1.id}`)).body;
  ok(badB.status >= 400 && s1b.location === 'Regal 1', `Sammelaktion mit Fehler: nichts geändert (${badB.status})`);
  ok((await call('view', 'POST', 'spools/bulk', { items: [{ id: s1.id, body: { location: 'X' } }] })).status === 403, 'Sammelaktion für „nur ansehen“ gesperrt');
  const tab = (await call('admin', 'GET', 'spools?ams=1')).body;
  ok(Array.isArray(tab) && tab.every((x) => x.ams_unit_id), 'Tablet: nur Rollen im AMS');
  // CSP
  const r = await fetch(`${s.H}/`);
  const csp = r.headers.get('content-security-policy') || '';
  ok(/script-src 'self'(;|$)/.test(csp) && !/unsafe-eval/.test(csp) && /object-src 'none'/.test(csp) && /frame-ancestors 'self'/.test(csp), `CSP gesetzt: ${csp.slice(0, 80)} …`);
  // no embedded code in the HTML files and no inline handlers in the scripts
  const pub = `${APP}/public`;
  const bad = [];
  for (const f of fs.readdirSync(pub).filter((x) => /\.(html|js)$/.test(x))) {
    const t = fs.readFileSync(path.join(pub, f), 'utf8');
    if (f.endsWith('.html') && /<script(?![^>]*\bsrc=)[^>]*>/i.test(t)) bad.push(`${f}: <script> ohne src`);
    if (f.endsWith('.js') && /<script>|\son(click|load|error|change|input|submit)=["']/i.test(t)) bad.push(`${f}: eingebetteter Code`);
    if (/href=["'`]?javascript:/i.test(t)) bad.push(`${f}: javascript:-Link`);
    if (/\sstyle=["']|<style[\s>]/i.test(t)) bad.push(`${f}: Inline-Stil (style= oder <style>)`);
  }
  ok(!bad.length, `kein eingebetteter Code ${bad.join(', ')}`);
  ok((await fetch(`${s.H}/order.js`)).ok && (await fetch(`${s.H}/early.js`)).ok, 'ausgelagerte Skripte werden ausgeliefert');
} catch (e) { ok(false, e.stack); console.log(s.log().slice(-2000)); } finally { await s.stop(); }
