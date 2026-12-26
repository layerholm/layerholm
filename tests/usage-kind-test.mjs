// Usage kind and capability check (lib/core/features.js, lib/core/settings.js): switching sets the toggle defaults,
// existing users keep their toggles, downgrading keeps old receipts readable; plus "What does it cost?", "At a
// glance", cost contribution and the progress on the status link (open → printed → handed over).
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
/**
 * Feature toggles from the settings.
 * @returns {Promise<Record<string, boolean>>}
 */
const toggle = async () => ((await call('GET', 'settings')).body.ui || {}).features || {};

try {
  const pw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: pw });

  // ---- Script for the browser: the same capability check ----
  const gen = await (await fetch(`${s.H}/gen/features.js`)).text();
  ok(/function usageDefaults\(/.test(gen) && /function usageKindOf\(/.test(gen) && /const USAGE_KINDS = /.test(gen), 'gen/features.js enthält die gemeinsamen Funktionen');

  // ---- Existing users: changing toggles without a usage kind → no usage kind stored, nothing else changed ----
  await call('PUT', 'settings', { ui: { features: { customers: true, dunning: true } } });
  let st = (await call('GET', 'settings')).body;
  ok(st.usage_type === undefined && st.ui.features.customers === true && !('invoicing' in st.ui.features), 'Bestandsnutzer: nichts ungefragt gesetzt');

  // ---- Only for me ----
  let r = await call('PUT', 'settings', { usage_type: 'personal' });
  let f = r.body.ui.features;
  ok(r.status === 200 && r.body.usage_type === 'personal', 'Nutzungsart „Nur für mich“ gespeichert');
  ok(f.customers === false && f.invoicing === false && f.dunning === false && f.yearly_list === false && f.receipt_archive === false,
    'Nur für mich: Verkaufsfunktionen aus');
  ok(f.wishes === false && f.guest_link === false && f.what_costs === false, 'Nur für mich: Freunde-Funktionen aus');
  ok(f.board === true && f.calendar === true, 'Nur für mich: Tafel und Kalender an (Konzept: ab „Nur für mich“)');
  ok(f.quotation === true && f.projects === true && f.calculator === true && f.overview === true, 'Nur für mich: Kalkulation, Projekte, Kostenrechner, Auf einen Blick an');
  ok((await call('POST', 'what-costs', { grams: 50, seconds: 3600 })).status === 404, 'Nur für mich: „Was kostet das?“ gesperrt (404)');
  const glance = await call('GET', 'glance');
  ok(glance.status === 200 && glance.body.tiles.low_spools && 'print' in glance.body.tiles.last_print && glance.body.available.includes('last_print'),
    'Auf einen Blick: Rollen, letzter Druck');
  const sNames = (await call('GET', 'settings')).body;
  ok(sNames.material_help_default && typeof sNames.material_help_default === 'object',
    'Einstellungen: Vorgabe der Material-Hilfe heißt material_help_default');
  const suggest = (await call('GET', 'suggest')).body;
  ok(Array.isArray(suggest.accessory_location), 'Vorschläge: accessory_location');

  // ---- For friends and acquaintances ----
  await call('PUT', 'settings', { ui: { features: { board: false } } }); // default: switching turns the board back on
  f = (await call('PUT', 'settings', { usage_type: 'friends' })).body.ui.features;
  ok(f.wishes && f.guest_link && f.per_person && f.what_costs && f.expense_share && f.progress, 'Freunde: Wünsche, Person, Was kostet das?, Unkosten an');
  ok(f.customers === false && f.invoicing === false, 'Freunde: Verkaufsfunktionen weiter aus');
  ok(f.board === true, 'Freunde: Tafel an');
  const wk = await call('POST', 'what-costs', { grams: 50, seconds: 7200, rounding: 'up_1' });
  ok(wk.status === 200 && /^ca\. \d+ €$/.test(wk.body.text) && wk.body.rounded >= wk.body.sum, `Was kostet das?: ${wk.body.text} (genau ${wk.body.sum})`);
  const withoutPower = await call('POST', 'what-costs', { grams: 50, seconds: 7200, power: false, failed_prints: false, rounding: 'exact' });
  ok(withoutPower.body.parts.power === 0 && withoutPower.body.parts.failed_prints === 0, 'Schalter Strom/Fehldrucke abschaltbar');
  const proto = await Promise.all(['__proto__', 'constructor'].map((r) => call('POST', 'what-costs', { grams: 50, seconds: 7200, rounding: r })));
  ok(proto.every((r) => r.status === 400), `Rundung „__proto__“/„constructor“ → 400 statt 500 (${proto.map((r) => r.status).join(', ')})`);
  ok(['parts', 'sum', 'rounded', 'grams', 'seconds', 'euro_per_kg', 'printer', 'defaults'].every((n) => n in wk.body), 'Was kostet das?: Antwort mit neuen Namen');
  const wkOptions = (await call('GET', 'what-costs/options')).body;
  ok(['roundings', 'power_price', 'failure_markup_pct', 'hourly_rate'].every((n) => n in wkOptions),
    'Was kostet das?: Optionen mit neuen Namen');

  // ---- cost contribution ----
  const u = await call('POST', 'overhead_contributions', { date: '2026-11-20', amount: '4,50', person: 'Anna', note: 'Halter' });
  ok(u.status === 201 && u.body.amount === 4.5, `Unkostenbeitrag notiert (${u.status})`);
  ok((await call('GET', 'overhead_contributions')).body.length === 1, 'Unkostenbeiträge lesbar');

  // ---- Progress on the status link ----
  const pj = (await call('POST', 'projects', { name: 'Halter für Anna', person: 'Anna' })).body;
  const link = (await call('POST', `sales/link/${pj.id}`)).body;
  await call('PUT', `projects/${pj.id}`, { name: 'Halter für Anna', stage: 'delivered', handover: 'shipped' });
  const pub = await (await fetch(`${s.H}/api/public/order/${link.token}`)).json();
  ok(pub.stage === 'handed_over' && pub.stages.length === 3 && /verschickt/.test(pub.stages[2][1]), `Stand-Link: offen → gedruckt → übergeben (${pub.stage})`);
  ok((await call('GET', `projectsummary?id=${pj.id}`)).body[0].person === 'Anna', 'Person am Projekt gespeichert');

  // ---- 'Ich verkaufe' (I sell): everything as before, then downgrade ----
  f = (await call('PUT', 'settings', { usage_type: 'selling' })).body.ui.features;
  ok(f.customers && f.invoicing && f.dunning && f.yearly_list && f.receipt_archive === false, 'Ich verkaufe: Kunden, Rechnungen, Mahnwesen, Jahresliste an (Belegarchiv frei)');
  const pubV = await (await fetch(`${s.H}/api/public/order/${link.token}`)).json();
  ok(pubV.stages.length === 5, 'Ich verkaufe: Stand-Link mit den Spalten der Tafel wie bisher');
  await call('PUT', 'settings', { biz_name: 'Werkstatt', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '11/111/11111', biz_small: '1' });
  const customer = (await call('POST', 'customers', { name: 'Kunde A', street: 'Str. 2', zip: '12345', city: 'Ort' })).body;
  const pj2 = (await call('POST', 'projects', { name: 'Auftrag' })).body;
  await call('PUT', `projects/${pj2.id}`, { name: 'Auftrag', customer_id: customer.id, price_agreed: 30 });
  const inv = await call('POST', `invoices/project/${pj2.id}`, { service_date: '2026-11-01' });
  ok(inv.status === 201 || inv.status === 200, `Rechnung gestellt (${inv.status})`);
  await call('PUT', 'settings', { usage_type: 'personal' });
  ok((await call('GET', `invoices/${inv.body.id}`)).status === 200, 'Heruntergestuft: alte Rechnung bleibt lesbar');
  ok((await call('GET', `invoices/${inv.body.id}/pdf`)).status === 200, 'Heruntergestuft: PDF der alten Rechnung bleibt abrufbar');
  ok((await call('POST', `invoices/${inv.body.id}/cancel`, { reason: 'x' })).status === 404, 'Heruntergestuft: Storno gesperrt');
  ok((await call('POST', `invoices/project/${pj2.id}`, { service_date: '2026-11-01' })).status === 404, 'Heruntergestuft: neue Rechnung gesperrt');

  // ---- Phase-out mode: keep booking open invoices as paid and send reminders (admin only, only existing open invoices) ----
  ok((await call('GET', 'invoices/open')).body.count === 1, 'Heruntergestuft: 1 offene Rechnung gemeldet');
  const pw2 = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'maker', password: pw2, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'maker', password: pw2 }, 'w');
  ok((await call('POST', `invoices/${inv.body.id}/payment`, { amount: 5, date: '2026-11-20' }, 'w')).status === 404, 'Auslauf: Werkstatt darf nicht buchen');
  const dbA = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  dbA.prepare("UPDATE invoices SET due_date = '2026-01-01' WHERE id = ?").run(inv.body.id);
  dbA.close();
  ok((await call('GET', 'invoices/reminder-list')).status === 200, 'Auslauf: Admin sieht die Mahnliste');
  const dunning = await call('POST', `invoices/${inv.body.id}/reminder`, { level: 1 });
  ok(dunning.status === 201, `Auslauf: offene Rechnung gemahnt (${dunning.status} ${JSON.stringify(dunning.body).slice(0, 120)})`);
  const part = await call('POST', `invoices/${inv.body.id}/payment`, { amount: 10, date: '2026-11-20' });
  ok(part.status === 201, `Auslauf: Teilzahlung gebucht (${part.status})`);
  const rest = await call('POST', `invoices/${inv.body.id}/payment`, { amount: 20, date: '2026-11-21' });
  ok(rest.status === 201 && (await call('GET', 'invoices/open')).body.count === 0, 'Auslauf: Rest gebucht, nichts mehr offen');
  ok((await call('POST', `invoices/${inv.body.id}/payment`, { amount: 1, date: '2026-11-22' })).status === 404, 'Auslauf: bezahlte Rechnung wieder gesperrt');
  ok((await call('GET', 'invoices/reminder-list')).status === 404, 'Auslauf: ohne offene Rechnungen kein Mahnwesen');
  // revert an accidentally booked payment: admin only, only payments for an invoice
  const zid = rest.body.at(-1).id;
  const wr = await call('POST', `invoices/payment/${zid}`, { reason: 'x' }, 'w');
  ok(wr.status === 403 || wr.status === 404, 'Auslauf: Werkstatt darf keine Zahlung zurücknehmen');
  const back = await call('POST', `invoices/payment/${zid}`, { reason: 'by mistake' });
  ok(back.status === 200 && (await call('GET', 'invoices/open')).body.count === 1, `Auslauf: Zahlung zurückgenommen, Rechnung wieder offen (${back.status})`);
  ok((await call('POST', `invoices/payment/${zid}`, { reason: 'x' })).status !== 200, 'Auslauf: dieselbe Zahlung nicht zweimal');
  ok((await call('POST', 'invoices/payment/999999', { reason: 'x' })).status === 404, 'Auslauf: unbekannte Zahlung gesperrt');
  await call('POST', `invoices/${inv.body.id}/payment`, { amount: 20, date: '2026-11-23' });
  ok((await call('GET', 'customers')).status === 404 && (await call('GET', `projectsummary?id=${pj2.id}`)).body.length === 1, 'Daten bleiben (Projekt da)');

  // ---- Single toggles stay after switching, unknown kind rejected ----
  await call('PUT', 'settings', { ui: { features: { customers: true } } });
  st = (await call('GET', 'settings')).body;
  ok(st.usage_type === 'personal' && st.ui.features.customers === true, 'Einzelschalter weicht ab („angepasst“), Nutzungsart bleibt');
  ok((await call('PUT', 'settings', { usage_type: 'level9' })).status === 400, 'Unbekannte Nutzungsart abgelehnt');
  ok((await toggle()).customers === true, '… und nichts geändert');
} catch (err) {
  ok(false, `Abbruch: ${err.stack}`);
} finally {
  const errs = s.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError/.test(x));
  ok(!errs.length, `keine Programmfehler im Log${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
  s.stop();
}
