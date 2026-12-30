// Merge partial spools, GDPR access/anonymization, traceability, Prometheus metrics, factory reset
import { salesAccess } from './legacy/old-gateway.mjs';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { jpeg } from './jpeg-fixture.mjs';
import { localDay } from './local-day.mjs';
import { ANONYMIZE_WORD } from '../layerholm/lib/billing/sales.js';
const s = await startServer();
const { H, B, data } = s;
const call = client(s.H);
try {
  const pw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: pw });
  const wpw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'worker', password: wpw, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'worker', password: wpw }, 'w');
  const set0 = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...(set0.ui || {}), features: { ...((set0.ui || {}).features || {}), customers: true, board: true, per_person: true } } });

  // ---- partial spools ----
  const mk = async (extra) => (await call('POST', 'spools', { manufacturer: 'eSun', material: 'PLA+', color: 'Rot', weight_g: 1000, price: 20, ...extra })).body;
  const s1 = await mk({}), s2 = await mk({}), s3 = await mk({}), other = await mk({ color: 'Blau' });
  await call('PUT', `spools/${s1.id}`, { status: 'opened', remaining_g: 300 });
  await call('PUT', `spools/${s2.id}`, { status: 'opened', remaining_g: 120 });
  await call('PUT', `spools/${s3.id}`, { status: 'opened', remaining_g: 80 });
  await call('PUT', `spools/${other.id}`, { status: 'opened', remaining_g: 50 });
  const g = (await call('GET', 'partial-spools')).body;
  ok(Array.isArray(g) && g.length === 1 && g[0].spools.length === 3 && g[0].total_g === 500 && g[0].spools[0].id === s1.id, `Teilrollen-Gruppen: ${JSON.stringify(g).slice(0, 200)}`);
  ok((await call('POST', 'partial-spools', { target_id: s1.id, source_ids: [other.id] })).status === 400, 'andere Sorte wird abgelehnt');
  const mg = await call('POST', 'partial-spools', { target_id: s1.id, source_ids: [s2.id, s3.id] }, 'w');
  ok(mg.status === 200 && mg.body.remaining_g === 500, `zusammengeführt (Werkstatt): ${JSON.stringify(mg.body).slice(0, 160)}`);
  const sp = (await call('GET', 'spools')).body;
  const by = (id) => sp.find((x) => x.id === id);
  ok(by(s1.id).remaining_g === 500 && by(s2.id).status === 'empty' && by(s3.id).status === 'empty'
    && /umgespult/.test(by(s2.id).notes || ''), 'Ziel 500 g, Quellen leer mit Notiz');
  const ana = (await call('GET', 'stats')).body;
  ok(!JSON.stringify(ana).includes('"kg":0.2'), 'Umspulen zählt nicht als Verbrauch (grob)');
  ok((await call('GET', 'partial-spools')).body.length === 0, 'danach keine Gruppe mehr');

  // ---- Traceability ----
  await call('PUT', `spools/${s1.id}`, { lot: 'L-4711' });
  const pr = (await call('POST', 'prints', { name: 'Halter', date: localDay(), duration_s: 1200, items: [{ spool_id: s1.id, grams: 12 }], })).body;
  await call('PUT', `prints/${pr.id}`, { person: 'Anna' });
  const tr = await call('GET', `traceback/${pr.id}`);
  ok(tr.status === 200 && tr.body.items[0].spool.lot === 'L-4711' && tr.body.print.person === 'Anna' && tr.body.print.result === 'good', `Rückverfolgung: ${JSON.stringify(tr.body).slice(0, 220)}`);
  ok((await call('GET', 'traceback/999999')).status === 404, 'unbekannter Druck → 404');

  // ---- DSGVO ----
  const cu = (await call('POST', 'customers', { name: 'Erika Muster', email: 'erika@example.org', street: 'Weg 1', zip: '12345', city: 'Ort', phone: '0123', notes: 'mag Blau' })).body;
  const pj = (await call('POST', 'projects', { name: 'Schild' })).body;
  await call('PUT', `projects/${pj.id}`, { name: 'Schild für Erika Muster', customer_id: cu.id, price_agreed: 25, notes: 'Abholung durch Erika', person: 'Erika' });
  await call('POST', `sales/link/${pj.id}`);
  // Audit run 8, K8-04: invoice with payment; recipient on the document and the payment belong in the access report
  const setR = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...(setR.ui || {}), features: { ...((setR.ui || {}).features || {}), invoicing: true } }, quote_vat_pct: 19,
    biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt', biz_taxno: '12/345/67890',
    biz_email: 'rechnung@example.org', biz_phone: '01234 5678', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_bic: 'COBADEFFXXX', biz_pay_days: 14 });
  const re = await call('POST', `invoices/project/${pj.id}`, { service_date: '2026-11-20' });
  ok(re.status === 201 && re.body.no, `Rechnung für Erika: ${re.status} ${JSON.stringify(re.body).slice(0, 120)}`);
  await call('POST', `invoices/${re.body.id}/payment`, { amount: '10,00', date: '2026-11-21', method: 'bar' });
  // k13b-04: the work for the customer is stored too, so it belongs in the report
  await setFeatures(call, { quote_photos: true });
  await call('POST', `quotephoto/save?project=${pj.id}`, { image: `data:image/jpeg;base64,${jpeg().toString('base64')}`, caption: 'Schild in Rot' });
  await call('POST', 'prints', { name: 'Schild Probedruck', date: localDay(), duration_s: 600, project_id: pj.id, notes: 'für die Abholung', items: [] });
  const gone = (await call('POST', 'prints', { name: 'Fehldruck Schild', date: localDay(), duration_s: 60, project_id: pj.id, items: [] })).body;
  await call('DELETE', `prints/${gone.id}`);
  const up = await fetch(`${H}/api/planned/upload?name=sign.gcode&project_id=${pj.id}`, { method: 'POST', headers: { cookie: call.jar.a, origin: H },
    body: '; estimated printing time (normal mode) = 1h 0m 0s\nG1 X0\n' });
  ok(up.status === 200 || up.status === 201, `Warteschlange: ${up.status}`);
  const logDb = new DatabaseSync(path.join(data, 'layerholm.db'));
  logDb.prepare("INSERT INTO app_log (ts, level, area, text) VALUES (?, 'info', 'project', ?)").run(new Date().toISOString(), 'Schild für Erika Muster fertig');
  logDb.close();
  const ak = await call('GET', `sales/gdpr/${cu.id}`);
  ok(ak.body.prints?.[0]?.name === 'Schild Probedruck' && ak.body.prints[0].notes === 'für die Abholung', `Auskunft: Drucke (${JSON.stringify(ak.body.prints)})`);
  ok(ak.body.queue?.[0]?.name === 'sign' && ak.body.queue[0].file, `Auskunft: Warteschlange (${JSON.stringify(ak.body.queue)})`);
  ok(ak.body.quote_photos?.count === 1 && ak.body.quote_photos.photos[0].caption === 'Schild in Rot', `Auskunft: Angebotsfotos (${JSON.stringify(ak.body.quote_photos)})`);
  ok(ak.body.trash?.some((t) => /Fehldruck/.test(t.label || '')), `Auskunft: Papierkorb (${JSON.stringify(ak.body.trash)})`);
  ok(ak.body.log?.some((l) => /Erika Muster/.test(l.text)), `Auskunft: Protokoll (${JSON.stringify(ak.body.log).slice(0, 200)})`);
  ok(ak.body.receipts?.[0]?.recipient?.email === 'erika@example.org' && ak.body.receipts[0].recipient.street === 'Weg 1',
    `Auskunft: Empfänger auf dem Beleg (${JSON.stringify(ak.body.receipts).slice(0, 200)})`);
  ok(ak.body.payments?.length === 1 && ak.body.payments[0].amount === 10 && ak.body.payments[0].receipt === re.body.no,
    `Auskunft: Zahlungen (${JSON.stringify(ak.body.payments)})`);
  ok(Array.isArray(ak.body.dunnings) && Array.isArray(ak.body.mails), 'Auskunft: Mahnungen und Mails als Listen');
  ok(ak.status === 200 && ak.body.customer.email === 'erika@example.org' && ak.body.orders.length === 1 && /attachment/.test(ak.headers.get('content-disposition') || ''), `Auskunft: ${JSON.stringify(ak.body).slice(0, 200)}`);
  // Art. 15 file: English keys, German labels for the reader; the old German keys are gone
  ok(ak.body.kind === 'Auskunft nach Art. 15 DSGVO' && ak.body.customer.customer_no === 'K0001' && ak.body.orders[0].progress,
    `Auskunft: Schlüssel englisch (${Object.keys(ak.body)})`);
  ok(JSON.stringify(Object.keys(ak.body)) === JSON.stringify(['kind', 'created', 'controller', 'customer', 'orders', 'receipts', 'payments', 'dunnings', 'mails',
    'prints', 'queue', 'quote_photos', 'shipping', 'Unkostenbeiträge', 'Buchungsnotizen', 'trash', 'log', 'notice']),
    `Auskunft: genau diese Schlüssel (${Object.keys(ak.body)})`);
  ok((await call('GET', `sales/gdpr/${cu.id}`, undefined, 'w')).status === 403, 'Auskunft nur Admin');
  ok((await call('POST', `sales/gdpr/${cu.id}`, { confirm: 'nein' })).status === 400, 'Anonymisieren ohne Bestätigung abgelehnt');
  const an = await call('POST', `sales/gdpr/${cu.id}`, { confirm: ANONYMIZE_WORD.toLowerCase() }); // typed in any case
  // source guard: contract between two files. The word the server demands (imported constant) has to be the word the dialog in sales.js asks the user to type
  ok(fs.readFileSync(new URL('../layerholm/public/sales.js', import.meta.url), 'utf8').includes(`<b>${ANONYMIZE_WORD}</b>`), 'the dialog asks for the word that the server checks');
  ok(an.status === 200 && /^Anonymisiert K0001/.test(an.body.name), `anonymisiert: ${JSON.stringify(an.body)}`);
  const cu2 = (await call('GET', `customers/${cu.id}`)).body;
  ok(!cu2.email && !cu2.street && !cu2.phone && !cu2.notes && cu2.customer_no === 'K0001', `Kundendaten geleert: ${JSON.stringify(cu2).slice(0, 200)}`);
  const pj2 = (await call('GET', `projects/${pj.id}`)).body;
  ok(pj2.customer_id === cu.id && !pj2.public_token, 'Projekt bleibt, Gäste-Link aus');
  ok(pj2.name === 'Schild für [Kunde]' && !pj2.notes && !pj2.person && !/erika|muster/i.test(JSON.stringify(pj2)),
    `Projekt ohne Namen (K8-03): „${pj2.name}“, Notiz ${pj2.notes}, für wen ${pj2.person}`);

  // ---- Prometheus ----
  ok((await fetch(`${H}/metrics`)).status === 404, '/metrics bei ausgeschalteter Funktion: 404');
  const set1 = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...set1.ui, features: { ...set1.ui.features, prometheus: true } } });
  ok((await fetch(`${H}/metrics`)).status === 401, 'ohne Schlüssel 401');
  ok((await call('POST', 'metrics/token', {}, 'w')).status === 403, 'Schlüssel nur Admin');
  const tk = (await call('POST', 'metrics/token', {})).body.token;
  ok(typeof tk === 'string' && tk.length >= 30, 'Schlüssel erzeugt');
  const setT = (await call('GET', 'settings')).body;
  ok(!('metrics_token' in setT) && setT.metrics_token_set === true, 'Schlüssel-Hash wird nicht ausgeliefert');
  ok((await fetch(`${H}/metrics`, { headers: { authorization: 'Bearer falsch-falsch-falsch-falsch' } })).status === 401, 'falscher Schlüssel 401');
  const mr = await fetch(`${H}/metrics`, { headers: { authorization: `Bearer ${tk}` } });
  const mt = await mr.text();
  ok(mr.status === 200 && /text\/plain; version=0\.0\.4/.test(mr.headers.get('content-type')), `Prometheus-Format (${mr.headers.get('content-type')})`);
  ok(/layerholm_spools\{status="empty"\} 2/.test(mt) && /layerholm_filament_remaining_grams\{material="PLA\+"\} 538/.test(mt) && /layerholm_prints_total\{result="good"\} 2/.test(mt), `Werte stimmen:\n${mt.split('\n').filter((l) => !l.startsWith('#')).slice(0, 12).join('\n')}`);
  ok(mt.split('\n').filter((l) => l && !l.startsWith('#')).every((l) => /^[a-z_]+(\{[^}]*\})? -?[\d.]+$/.test(l)), 'jede Zeile gültig');

  // ---- factory state ----
  ok((await call('POST', 'demo/reset', { password: pw, confirm: 'ZURÜCKSETZEN', delete_invoices: true, delete_accounts: true })).status === 400, 'Werkszustand ohne KONTEN LÖSCHEN abgelehnt');
  ok((await call('POST', 'demo/reset', { password: pw, confirm: 'ZURÜCKSETZEN', delete_invoices: true, delete_accounts: true, confirm_accounts: 'KONTEN LÖSCHEN' }, 'w')).status === 403, 'Werkstatt darf keinen Werkszustand');
  const fz = await call('POST', 'demo/reset', { password: pw, confirm: 'ZURÜCKSETZEN', delete_invoices: true, delete_accounts: true, confirm_accounts: 'konten löschen' });
  ok(fz.status === 200 && fz.body.factory === true && /^before-/.test(fz.body.backup), `Werkszustand: ${JSON.stringify(fz.body)}`);
  const stt = (await (await fetch(B + 'auth/state')).json());
  ok(stt.setup === true && !stt.user, 'danach Einrichtung (kein Konto, niemand angemeldet)');
  ok((await call('GET', 'spools')).status === 401, 'alte Sitzung gilt nicht mehr');
  ok(fs.readdirSync(path.join(data, 'backups')).some((f) => f.startsWith('before-')) || fs.readdirSync(path.join(data, 'backups', 'pre')).some((f) => f.startsWith('before-')), 'Sicherung vorher liegt da');
  await call('POST', 'auth/setup', { name: 'newcomer', password: pw });
  const set4 = (await call('GET', 'settings')).body;
  // after the factory reset "kunden" is off again (default) → customers route 404, so nothing can be retrieved any more
  ok((await call('GET', 'spools')).body.length === 0 && (await call('GET', 'customers')).status === 404 && !set4.biz_owner && !set4.metrics_token_set,
    'neues Admin-Konto, alles leer');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(s.log()), 'keine Programmfehler im Log');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(s.log().slice(-2500)); await s.stop(); }
