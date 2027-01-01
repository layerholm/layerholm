// Load sample data, remove it (own data stays), reset everything (accounts stay, backup first)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { localDay } from './local-day.mjs';
const S = await startServer();
const call = client(S.H);
/**
 * p14c M2: the answer to the tax question („Ich verkaufe“, a rate) survives loading and removing the sample data; a sender entered by hand gets
 * no made-up details mixed in.
 * @returns {Promise<void>}
 */
async function answeredTaxStays() {
  for (const rate of [19, 7.55]) {
    await call('PUT', 'settings', { biz_small: '', quote_vat_pct: rate, biz_name: 'Meine Werkstatt', biz_taxno: '' });
    await call('POST', 'demo/seed', { mixed: true });
    const loaded = (await call('GET', 'settings')).body;
    ok(!loaded.biz_small && loaded.quote_vat_pct === rate, `Satz ${rate} %: nach dem Laden kein Kleinunternehmer (${JSON.stringify(loaded.biz_small)})`);
    ok(loaded.biz_name === 'Meine Werkstatt' && !loaded.biz_taxno && !loaded.biz_email, `Satz ${rate} %: eigener Absender ohne Beispielangaben`);
    await call('POST', 'demo/remove', {});
    const removed = (await call('GET', 'settings')).body;
    ok(!removed.biz_small && removed.quote_vat_pct === rate && removed.biz_name === 'Meine Werkstatt', `Satz ${rate} %: nach dem Entfernen unverändert`);
  }
  await call('PUT', 'settings', { biz_small: '1', quote_vat_pct: 0, biz_name: '' });
  await call('POST', 'demo/seed', { mixed: true });
  await call('POST', 'demo/remove', {});
  ok((await call('GET', 'settings')).body.biz_small === '1', 'Kleinunternehmer beantwortet: bleibt nach Laden und Entfernen');
}
try {
  const pw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: pw });
  const wpw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'worker', password: wpw, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'worker', password: wpw }, 'w');
  ok((await call('POST', 'demo/seed', {}, 'w')).status === 403, 'Werkstatt darf keine Beispieldaten einspielen');
  // own spool from before
  const own = (await call('POST', 'spools', { manufacturer: 'Eigen', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20 })).body;
  let st = (await call('GET', 'demo')).body;
  ok(st.active === false && st.own.spools === 1, `Status vorher: ${JSON.stringify(st)}`);
  // own data present: without explicit confirmation no loading
  const refused = await call('POST', 'demo/seed', {});
  ok(refused.status === 409 && /1 eigenen/.test(refused.body.error) && (await call('GET', 'spools')).body.length === 1, `mit eigenen Daten abgelehnt: ${refused.body.error}`);
  ok(refused.body.reason === 'own_entries', `p19a M1: auch bei einem Eintrag erkennt die App die Rückfrage am Feld reason (${refused.body.reason})`);
  const ownPrinter = (await call('POST', 'printers', { name: 'Mein echter Drucker' })).body;
  const sd = await call('POST', 'demo/seed', { mixed: true });
  ok(sd.status === 200 && sd.body.spools >= 10 && sd.body.prints >= 20 && !sd.body.fails.length, `eingespielt: ${JSON.stringify({ ...sd.body, fails: sd.body.fails && sd.body.fails.slice(0, 3) })}`);
  ok((await call('POST', 'demo/seed', { mixed: true })).status === 409, 'zweites Einspielen abgelehnt');
  const printers = (await call('GET', 'printers')).body;
  const demoPrinters = printers.filter((p) => /\(Beispiel\)/.test(p.name));
  ok(sd.body.printers === 3 && demoPrinters.length === 3 && demoPrinters.every((p) => !p.ip), `3 Attrappen-Drucker ohne Adresse: ${demoPrinters.map((p) => p.name)}`);
  ok(demoPrinters.every((p) => !p.notes), 'Attrappen haben keinen Notizzettel zum Abhaken'); // printers.notes is the note slip
  // f13n-3: the dummies keep their model; suggestions of a Prusa and of a printer nobody set up have nothing Bambu in them
  const models = [];
  for (const p of demoPrinters) models.push((await call('GET', `printer/config?id=${p.id}`)).body.model);
  const listed = (await call('GET', 'printers')).body.filter((p) => /\(Beispiel\)/.test(p.name)).map((p) => p.model);
  ok(listed.join() === 'X1C,A1M,MK4', `Beispieldrucker behalten ihr Modell: ${listed} / ${models}`);
  for (const [who, pid] of [['Prusa MK4', demoPrinters[2].id], ['Drucker ohne Angaben', ownPrinter.id]]) {
    await call('PUT', 'settings', { ui: { features: { maintenance: true } } });
    await call('POST', 'maintenance/suggest', { printer_id: pid });
    const tasks = (await call('GET', 'maintenance')).body.find((x) => x.printer.id === pid).tasks.map((t) => t.title);
    ok(tasks.length > 3 && !tasks.some((t) => /AMS|PTFE|Kammerfilter/.test(t)), `${who}: keine Bambu-Aufgaben (${tasks.join(', ')})`);
  }
  const sampleSpools = (await call('GET', 'spools')).body.filter((s) => s.notes === 'Beispiel');
  const early = sampleSpools.filter((s) => s.opened_at && s.opened_at < s.purchase_date);
  ok(sampleSpools.some((s) => s.opened_at) && !early.length, `keine Beispielrolle vor dem Kauf angebrochen: ${JSON.stringify(early.map((s) => [s.purchase_date, s.opened_at]))}`);
  const wishes = (await call('GET', 'wishes')).body;
  ok(Array.isArray(wishes) ? wishes.length === 3 : JSON.stringify(wishes).includes('Handyhalter'), 'drei Druckwünsche');
  const demoPrints = (await call('GET', 'prints')).body.filter((p) => /\(Beispiel\)/.test(p.name));
  ok(demoPrints.length > 15 && demoPrints.every((p) => demoPrinters.some((d) => d.id === p.printer_id)), 'Beispiel-Drucke laufen auf den Attrappen-Druckern');

  st = (await call('GET', 'demo')).body;
  ok(st.active && st.own.spools === 1, `Status: ${st.rows} Beispielzeilen, eigene Rollen ${st.own.spools}`);
  const set1 = (await call('GET', 'settings')).body;
  ok(/Beispiel/.test(set1.biz_name) && set1.ui.features.customers === true, 'Beispiel-Firma und Funktionen gesetzt');
  // p19a N4: the counter counts rows that exist; one sample wish deleted by hand (as „Richtig starten“ does with sample customers)
  const demoWish = (await call('GET', 'wishes')).body;
  await call('DELETE', `wishes/${(demoWish.items || demoWish)[0].id}`);
  const rowsAfter = (await call('GET', 'demo')).body.rows;
  ok(rowsAfter === st.rows - 1, `Zähler folgt dem Bestand: ${st.rows} → ${rowsAfter}`);
  // while trying out, issue an invoice for a sample project + own print with a sample spool
  const pj = (await call('GET', 'projects')).body.find((p) => /Vereinsschilder/.test(p.name));
  const seeded = (await call('GET', `invoices/project/${pj.id}`)).body;
  const invoices = (await call('GET', `invoices/ledger`)).body.list;
  const inv = { body: invoices.find((i) => i.project_id === pj.id) || seeded };
  ok(invoices.length === 3 && invoices.every((i) => /^BEISPIEL-\d{4}-\d{3}$/.test(i.no)), `drei Beispielrechnungen im eigenen Nummernbereich: ${invoices.map((i) => i.no)}`);
  const dsp = (await call('GET', 'spools')).body.find((s) => s.notes === 'Beispiel');
  const myPrint = (await call('POST', 'prints', { name: 'Mein Druck', date: localDay(), duration_s: 600, items: [{ spool_id: dsp.id, grams: 5 }, { spool_id: own.id, grams: 7 }] })).body;
  // own change to a setting that the sample data set → stays
  await call('PUT', 'settings', { biz_owner: 'Ich selbst' });
  const rm = await call('POST', 'demo/remove', {});
  const printersLeft = (await call('GET', 'printers')).body;
  ok(printersLeft.some((p) => p.id === ownPrinter.id) && !printersLeft.some((p) => /Beispiel/.test(p.name)), `nur der eigene Drucker bleibt (${printersLeft.map((p) => p.name)})`);
  ok(JSON.stringify((await call('GET', 'wishes')).body).indexOf('Beispiel') < 0, 'Beispiel-Wünsche entfernt');
  ok(rm.status === 200 && rm.body.removed > 30, `entfernt: ${JSON.stringify(rm.body)}`);
  const sp = (await call('GET', 'spools')).body;
  ok(sp.length === 1 && sp[0].id === own.id, `nur die eigene Rolle bleibt (${sp.length})`);
  const pr = (await call('GET', 'prints')).body;
  const mp = pr.find((p) => p.id === myPrint.id);
  ok(pr.length === 1 && mp, `nur der eigene Druck bleibt (${pr.length})`);
  // p19a M2: the answer of GET prints holds the positions; the share of the sample roll is gone, grams and costs follow
  ok(mp.items.length === 1 && mp.items[0].spool_id === own.id && mp.items[0].grams === 7, `eigener Druck: nur der Anteil der eigenen Rolle bleibt (${JSON.stringify(mp.items)})`);
  const parts = ['cost_material', 'cost_depreciation', 'cost_consumables', 'cost_power', 'cost_parts', 'cost_markup'].reduce((sum, k) => sum + (mp[k] || 0), 0);
  ok(mp.grams === 7 && mp.cost_material === mp.items[0].cost && Math.abs(parts - mp.cost_total) < 0.02,
    `Gramm und Kosten folgen: ${mp.grams} g, Material ${mp.cost_material} €, Summe ${mp.cost_total} €`);
  // Function "customers" is off again after removal (settings back) → customer route 404; checked below with the function on
  ok((await call('GET', 'customers')).status === 404 && (await call('GET', 'projects')).body.length === 0, 'Beispielprojekte weg, Kunden-Route mit Funktion aus gesperrt');
  const book = (await call('GET', `invoices/ledger?year=${new Date().getFullYear()}`)).body;
  // Invoice for the sample project goes along (decision 01.12.), its number stays blocked (F8-1, below)
  ok(!JSON.stringify(book).includes(inv.body.no), `Rechnung zum Beispielprojekt weg ${JSON.stringify(book).slice(0, 300)}`);
  const set2 = (await call('GET', 'settings')).body;
  ok(!set2.biz_name && set2.biz_owner === 'Ich selbst' && !((set2.ui || {}).features || {}).customers,
    `Einstellungen zurück, eigene Änderung bleibt (${set2.biz_name || '–'}, ${set2.biz_owner})`);
  await call('PUT', 'settings', { ui: { ...(set2.ui || {}), features: { ...((set2.ui || {}).features || {}), customers: true, board: true, invoicing: true } }, biz_name: 'Ich', biz_street: 'Weg 1', biz_zip: '11111', biz_city: 'Ort', biz_taxno: '1/2/3', biz_small: '1' });
  ok((await call('GET', 'customers')).body.length === 0, 'Beispielkunden weg (Funktion kunden wieder an)');
  const c = (await call('POST', 'customers', { name: 'Echt' })).body;
  ok(c.customer_no === 'K0001', `Kundennummer beginnt wieder bei K0001 (${c.customer_no})`);
  const p2 = (await call('POST', 'projects', { name: 'Echt' })).body;
  await call('PUT', `projects/${p2.id}`, { name: 'Echt', customer_id: c.id, price_agreed: 10 });
  const inv2 = (await call('POST', `invoices/project/${p2.id}`, {})).body;
  ok(/^\d{4}-001$/.test(inv2.no), `erste echte Rechnung bekommt die 001 (${inv.body.no} → ${inv2.no})`);
  // Reset everything
  ok((await call('POST', 'demo/reset', { password: 'wrong', confirm: 'ZURÜCKSETZEN' })).status === 403, 'falsches Passwort abgelehnt');
  ok((await call('POST', 'demo/reset', { password: pw })).status === 400, 'ohne Bestätigungswort abgelehnt');
  ok((await call('POST', 'demo/reset', { password: pw, confirm: 'ZURÜCKSETZEN' }, 'w')).status === 403, 'Werkstatt darf nicht zurücksetzen');
  const r409 = await call('POST', 'demo/reset', { password: pw, confirm: 'zurücksetzen' });
  ok(r409.status === 409 && /Rechnung/.test(r409.body.error), 'mit eigener Rechnung nur mit Haken');
  // the dialogs say: API keys are gone after a reset, and restoring the backup does not bring them back
  await call('PUT', 'settings', { ui: { features: { api_keys: true } } });
  ok((await call('POST', 'interface/keys', { name: 'Skript' })).status === 201, 'API-Schlüssel angelegt');
  const rs = await call('POST', 'demo/reset', { password: pw, confirm: 'zurücksetzen', delete_invoices: true });
  ok(rs.status === 200 && /^before-/.test(rs.body.backup), `zurückgesetzt, Sicherung vorher: ${rs.body.backup}`);
  ok((await call('GET', 'spools')).body.length === 0 && (await call('GET', 'prints')).body.length === 0 && (await call('GET', 'customers')).body.length === 0, 'alle Daten weg');
  const us = (await call('GET', 'users')).body;
  ok(JSON.stringify(us).includes('worker') && JSON.stringify(us).includes('chef'), 'Konten bleiben');
  const set3 = (await call('GET', 'settings')).body;
  ok(set3.biz_owner === 'Ich selbst', 'Einstellungen bleiben (Standard)');
  const bk = (await call('GET', 'backups/pre')).body;
  ok(JSON.stringify(bk).includes(rs.body.backup), `Sicherung vorher steht in der Liste ${JSON.stringify(bk).slice(0, 300)}`);
  /** The API keys as the admin sees them. */
  const keys = async () => { await call('PUT', 'settings', { ui: { features: { api_keys: true } } }); return (await call('GET', 'interface/keys')).body; };
  ok(!JSON.stringify(await keys()).includes('Skript'), 'Zurücksetzen löscht API-Schlüssel');
  const back = await call('POST', `backups/${encodeURIComponent(rs.body.backup)}/restore`, {});
  ok(back.status === 200, `Stand vorher zurückgespielt: ${JSON.stringify(back.body).slice(0, 200)}`);
  await call('POST', 'auth/login', { name: 'chef', password: pw });
  ok(!JSON.stringify(await keys()).includes('Skript'), 'auch nach dem Zurückspielen fehlt der API-Schlüssel');
  await call('POST', 'demo/reset', { password: pw, confirm: 'zurücksetzen', delete_invoices: true });
  console.log('   Dateien:', fs.readdirSync(path.join(S.data, 'backups')).join(', '));
  const c2 = (await call('POST', 'customers', { name: 'Neu' })).body;
  // Number ranges continue (audit run 7, F7-2): no number twice, the delete list does not hit a new customer
  ok(c2.customer_no > c.customer_no, `Kundennummer nach Zurücksetzen läuft weiter (${c.customer_no} → ${c2.customer_no})`);
  // after that, loading works again
  ok((await call('POST', 'demo/seed', { mixed: true })).status === 200, 'nach dem Zurücksetzen wieder einspielbar');
  const rs2 = await call('POST', 'demo/reset', { password: pw, confirm: 'ZURÜCKSETZEN', keep_settings: false });
  ok(rs2.status === 200 && !(await call('GET', 'settings')).body.biz_owner, 'Zurücksetzen ohne Einstellungen');
  ok((await call('GET', 'demo')).body.active === false, 'danach keine Beispieldaten mehr vermerkt');
  await answeredTaxStays();
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'keine Programmfehler im Log');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(S.log().slice(-2500)); await S.stop(); }
