// Job slip per project (lib/billing/job-slip-routes.js, page '#slip'): off by default, own copy of the steps, "printed" against the parts list,
// ticks from two devices, handing over and back through the project itself, printout with 0, 1 and 40 parts, roles, trash, anonymizing.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
const TRACKING = 'PARCEL-0042';
let booked = 0;

/** Run one statement on the database of the test server. @param {string} sql @param {...any} args @returns {any[]} */
function sql(sql, ...args) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const rows = db.prepare(sql).all(...args);
  db.close();
  return rows;
}
/** The slip as the server answers it. @param {number} id @param {string} [who] @returns {Promise<any>} */
const slip = async (id, who) => (await api('GET', `slips/${id}`, undefined, who)).body;
/** A step of a slip by name. @param {any} view @param {string} name @returns {any} */
const step = (view, name) => view.steps.find((s) => s.name === name);
/** Tick or untick. @param {number} project @param {number} id @param {boolean} done @param {string} [who] */
const mark = (project, id, done, who) => api('PUT', `slips/${project}/steps/${id}`, { done }, who);
/** A planned file in the parts list of a project. @param {number} project @param {string} name @param {number} qty */
const plan = (project, name, qty) => sql("INSERT INTO planned_prints (project_id, name, qty, filaments, created_at) VALUES (?, ?, ?, ?, '2026-12-01') RETURNING id",
  project, name, qty, JSON.stringify([{ type: 'PLA', color: '#ff0000', used_g: 5 }]));
/** A successful print booked in a project. @param {number} project @param {string} name */
const print = async (project, name) => (await api('POST', 'prints', { name, project_id: project, date: '2026-12-02', success: true,
  duration_s: 60 + booked++, items: [] })).body.id; // another duration each time, otherwise it counts as the same booking sent twice
/** The printout. @param {string} ids @param {string} [who] */
const printout = async (ids, who) => api('GET', `slips/print.html?ids=${ids}`, undefined, who);
/** A new project. @param {string} name @param {Record<string, any>} [more] @returns {Promise<number>} */
const project = async (name, more = {}) => (await api('POST', 'projects', { name, ...more })).body.id;

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  const first = await project('Dosen', { notes: 'Bitte <b>matt</b>', due_date: '2026-12-31' });
  ok((await api('GET', `slips/${first}`)).status === 404, 'ab Werk aus: Zettel → 404');
  ok((await printout(String(first))).status === 404, 'ab Werk aus: Ausdruck → 404');
  ok((await api('GET', 'slips/defaults')).status === 404, 'ab Werk aus: Vorgabe → 404');
  await setFeatures(api, { job_slip: true, parts_list: true, delivery_date: true, customers: true });

  // ---------- default list and own copy ----------
  const start = (await api('GET', 'slips/defaults')).body.steps;
  ok(start.map((s) => s.name).join('|') === 'Gedruckt|Nachbearbeitet|Geprüft|Verpackt|Versendet oder abgeholt', 'Vorgabe: fünf Schritte');
  ok(sql('SELECT COUNT(*) AS n FROM slip_steps')[0].n === 0, 'ohne geöffneten Zettel keine Schritte');
  let view = await slip(first);
  ok(view.steps.length === 5 && view.done === 0 && view.note === 'Bitte <b>matt</b>' && view.project.due_date === '2026-12-31', 'erstes Öffnen: Kopie, Termin, Notiz');
  ok(!JSON.stringify(view).includes('price'), 'keine Preise in der Antwort');
  const own = [{ kind: 'packed', name: 'Eingepackt' }, { kind: 'own', name: 'Gewaschen' }, { kind: 'handover', name: 'Raus' }, { kind: 'packed', name: 'Doppelt' }];
  const saved = (await api('PUT', 'slips/defaults', { steps: own })).body.steps;
  ok(saved.map((s) => s.kind).join() === 'packed,own,handover,own', 'Vorgabe: Reihenfolge bleibt, besondere Art nur einmal');
  ok((await slip(first)).steps.length === 5, 'laufender Auftrag behält seine Liste');
  const later = await project('Haken');
  ok((await slip(later)).steps.map((s) => s.name).join('|') === 'Eingepackt|Gewaschen|Raus|Doppelt', 'neuer Zettel bekommt die neue Liste');
  for (const [body, why] of [[{ steps: [] }, 'ohne Schritte'],[{ steps: [{ name: ' ' }] }, 'ohne Name'], [{ steps: [{ name: 'x'.repeat(61) }] }, 'zu lang'],
    [{ steps: Array.from({ length: 21 }, () => ({ name: 'a' })) }, 'zu viele']]) {
    ok((await api('PUT', 'slips/defaults', body)).status === 400, `Vorgabe ${why} → 400`);
  }
  await api('PUT', 'slips/defaults', { steps: start });

  // ---------- own steps of one order ----------
  ok((await api('POST', `slips/${first}/steps`, { name: 'Rechnung beilegen' })).status === 201, 'Schritt ergänzt');
  view = await slip(first);
  ok(view.steps.map((s) => s.name).join('|') === 'Gedruckt|Nachbearbeitet|Geprüft|Verpackt|Rechnung beilegen|Versendet oder abgeholt', 'vor der Übergabe eingereiht');
  ok((await api('DELETE', `slips/${first}/steps/${step(view, 'Gedruckt').id}`)).status === 409, 'besonderer Schritt: nicht je Auftrag löschbar');
  ok((await api('DELETE', `slips/${first}/steps/${step(view, 'Rechnung beilegen').id}`)).status === 200, 'eigener Schritt gelöscht');
  ok((await mark(later, step(view, 'Geprüft').id, true)).status === 404, 'Schritt eines anderen Projekts → 404');

  // ---------- two devices ----------
  await api('POST', 'users', { name: 'hands', password: PW, role: 'workshop' });
  await api('POST', 'auth/login', { name: 'hands', password: PW }, 'w');
  const checked = step(view, 'Geprüft').id;
  const both = await Promise.all([mark(first, checked, true), mark(first, checked, true, 'w')]);
  ok(both.every((r) => r.status === 200), 'zwei Geräte haken gleichzeitig ab');
  const after = step(await slip(first), 'Geprüft');
  ok(after.done && ['chef', 'hands'].includes(after.done_by) && !!after.done_at, 'ein Haken mit Datum und Name');
  await mark(first, checked, true, after.done_by === 'chef' ? 'w' : undefined);
  ok(step(await slip(first), 'Geprüft').done_by === after.done_by, 'der erste Haken behält seinen Namen');
  await Promise.all([mark(first, step(view, 'Nachbearbeitet').id, true), mark(first, step(view, 'Verpackt').id, true, 'w')]);
  ok((await slip(first)).done === 3, 'zwei verschiedene Schritte: beide stehen');
  await mark(first, checked, false);
  const cleared = step(await slip(first), 'Geprüft');
  ok(!cleared.done && cleared.done_at === null && cleared.done_by === null, 'Haken zurück: ohne Datum und Name');

  // ---------- "printed" against the parts list ----------
  /** The counted step of the first project. */
  const printedOf = async () =>step(await slip(first), 'Gedruckt');
  ok(!(await printedOf()).done, 'ohne Stückliste hakt nichts von selbst');
  plan(first, 'Deckel', 2);
  const once = await print(first, 'Deckel');
  ok(!(await printedOf()).done && (await slip(first)).parts[0].ready === 1, '1 von 2: offen');
  const twice = await print(first, 'Deckel');
  let printed = await printedOf();
  ok(printed.done && printed.auto && printed.done_by === null && !!printed.done_at, '2 von 2: die App hakt ab');
  await api('DELETE', `prints/${twice}`);
  ok(!(await printedOf()).done, 'Druck gelöscht: Haken zurück');
  const again = await print(first, 'Deckel');
  ok((await printedOf()).done, 'wieder vollständig');
  await api('PUT', `prints/${again}`, { success: false });
  ok(!(await printedOf()).done, 'Druck umbewertet: Haken zurück');
  await api('PUT', `prints/${again}`, { success: true });
  ok((await printedOf()).done, 'wieder gut bewertet: Haken wieder da');
  sql('UPDATE planned_prints SET qty = 5 WHERE project_id = ?', first);
  ok(!(await printedOf()).done, 'Menge erhöht: Haken zurück');
  await mark(first, printed.id, true);
  printed = await printedOf();
  ok(printed.done && !printed.auto && printed.done_by === 'chef', 'selbst gesetzt');
  await api('DELETE', `prints/${once}`);
  ok((await printedOf()).done, 'selbst gesetzt bleibt bei geänderter Zählung');
  await mark(first, printed.id, false);
  ok(!(await printedOf()).done, 'selbst zurückgenommen');
  sql('UPDATE planned_prints SET qty = 1 WHERE project_id = ?', first);
  ok((await printedOf()).done, 'nach dem Zurücknehmen zählt die App wieder mit');
  await mark(first, printed.id, false);
  ok(!(await printedOf()).done, 'gegen die Zählung zurückgenommen: bleibt offen');
  await mark(first, printed.id, true);

  // ---------- board and list ----------
  /** Step count of the first project in the list. */
  const count = async () =>(await api('GET', 'projectsummary?limit=50')).body.items.find((p) => p.id === first).slip;
  ok((await count()).done === (await slip(first)).done && (await count()).total === 5, 'Projektliste: x von y Schritten wie im Zettel');
  await setFeatures(api, { board: true });
  const card = (await api('GET', 'sales/board')).body.projects.find((p) => p.id === first);
  ok(card.slip && card.slip.total === 5, 'Tafel: Schritte an der Karte');
  /** Projects the filter shows. @param {string} kind */
  const waiting = async (kind) =>(await api('GET', `projectsummary?limit=50&closed=0&slip=${kind}`)).body.items.map((p) => p.id);
  ok((await waiting('ship')).includes(first) && !(await waiting('pack')).includes(first) && (await waiting('pack')).includes(later), 'Filter verpacken / versenden');
  // an order whose slip nobody has opened yet must not be missing from the list of what is left to pack
  const buyer = (await api('POST', 'customers', { name: 'Kim' })).body.id;
  const untouched = (await api('POST', 'projects', { name: 'Neue Bestellung', customer_id: buyer })).body.id;
  const ownWork = (await api('POST', 'projects', { name: 'Eigenes' })).body.id;
  const open = await waiting('pack');
  ok(open.includes(untouched) && !open.includes(ownWork), 'Bestellung ohne geöffneten Zettel: noch zu verpacken, eigenes Projekt ohne Kunde nicht');

  // ---------- shipping ----------
  ok((await api('PUT', `slips/${first}`, { carrier: 'DPD', tracking_no: TRACKING, shipped_on: '2026-12-20' })).status === 200, 'Versand gespeichert');
  await api('PUT', `slips/${first}`, { carrier: 'GLS' });
  view = await slip(first);
  ok(view.shipping.carrier === 'GLS' && view.shipping.tracking_no === TRACKING && view.shipping.shipped_on === '2026-12-20', 'nur das Geänderte ändert sich');
  ok((await api('PUT', `slips/${first}`, { shipped_on: '2026-02-30' })).status === 400, 'falsches Datum → 400');
  ok((await api('PUT', `slips/${first}`, { tracking_no: 'x'.repeat(61) })).status === 400, 'zu lange Nummer → 400');

  // ---------- handover through the project ----------
  const out = step(view, 'Versendet oder abgeholt').id;
  ok((await mark(first, out, true)).status === 409, 'Haken allein übergibt nichts');
  await api('PUT', `projects/${first}`, { stage: 'delivered', handover: 'shipped', closed: true });
  await mark(first, out, true);
  view = await slip(first);
  ok(view.project.delivered && view.project.closed && step(view, 'Versendet oder abgeholt').done_by === 'chef', 'übergeben: Projekt abgeschlossen, wer und wann');
  ok(!(await waiting('ship')).includes(first), 'übergeben: nicht mehr zu versenden');
  ok((await mark(first, out, false)).status === 409, 'Haken allein nimmt nichts zurück');
  await api('PUT', `projects/${first}`, { stage: 'finished', handover: null });
  await mark(first, out, false);
  view = await slip(first);
  ok(!view.project.delivered && !view.project.closed && !step(view, 'Versendet oder abgeholt').done, 'zurück: offen, Haken weg');
  await api('PUT', `projects/${first}`, { stage: 'delivered', handover: 'collected', closed: true });
  view = await slip(first);
  ok(step(view, 'Versendet oder abgeholt').done && step(view, 'Versendet oder abgeholt').done_by === null, 'an der Tafel übergeben: Haken ohne Namen');
  await api('PUT', `projects/${first}`, { stage: 'printing' });
  ok(!step(await slip(first), 'Versendet oder abgeholt').done, 'an der Tafel zurückgeschoben: Haken weg');

  // ---------- printout ----------
  const nasty = await project('<script>alert(1)</script> & "Co"', { quote_for: '<i>Kunde</i>' });
  let page = await printout(String(nasty));
  ok(page.status === 200 && !page.text.includes('<script>alert') && !page.text.includes('<i>Kunde') && page.text.includes('&lt;script&gt;'), 'HTML in Namen bleibt Text');
  ok(page.text.includes('<thead>') && page.text.includes('<svg') && page.text.includes('Versendet oder abgeholt'), '0 Teile: Kopf, QR-Code und Schritte');
  ok(!page.text.includes('>Teile<') && !page.text.includes('€'), '0 Teile ohne Teile-Block, keine Preise');
  plan(nasty, 'Ein Teil', 1);
  ok(((await printout(String(nasty))).text.match(/von \d+ gedruckt/g) || []).length === 1, '1 Teil');
  const many = await project('Viele Teile', { price_agreed: 99 });
  for (let i = 1; i <= 40; i++) plan(many, `Teil Nummer ${i}`, 1);
  page = await printout(`${many},${first},${many},999999`);
  ok((page.text.match(/<thead>/g) || []).length === 2 && page.text.includes('Teil Nummer 40') && !page.text.includes('99,00'), 'Sammeldruck: je Auftrag ein Kopf, 40 Teile');
  ok((await printout('999999')).status === 400 && (await printout('abc')).status === 400, 'nichts Passendes → 400');
  ok(/style-src[^;]*'unsafe-inline'/.test(page.headers.get('content-security-policy') || ''), 'Druckseite darf ihr eigenes Stylesheet benutzen');

  // ---------- roles ----------
  await api('POST', 'users', { name: 'looker', password: PW, role: 'view' });
  await api('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
  view = await slip(first, 'v');
  ok(view.steps.length === 5 && !('note' in view) && !('customer' in view) && !('tracking_no' in view.shipping), 'Nur ansehen: ohne Notiz, Kunde, Sendungsnummer');
  ok(!JSON.stringify(view).includes(TRACKING) && !(await printout(String(first), 'v')).text.includes(TRACKING), 'auch nicht im Ausdruck');
  const unopened = await project('Nie geöffnet');
  ok((await slip(unopened, 'v')).steps.length === 5 && sql('SELECT COUNT(*) AS n FROM slip_steps WHERE project_id = ?', unopened)[0].n === 0, 'Ansehen legt nichts an');
  for (const [method, url, body] of [['PUT', `slips/${first}`, { carrier: 'x' }], ['POST', `slips/${first}/steps`, { name: 'x' }],
    ['PUT', `slips/${first}/steps/${out}`, { done: true }], ['PUT', 'slips/defaults', { steps: start }]]) {
    ok((await api(method, url, body, 'v')).status === 403, `Nur ansehen: ${method} ${url} → 403`);
  }
  ok((await api('PUT', 'slips/defaults', { steps: start }, 'w')).status === 403, 'Vorgabe nur für Admins');

  // free texts of the workshop can name people: "Nur ansehen" gets no shipping service and no step somebody wrote
  await api('PUT', `slips/${first}`, { carrier: 'an Gisela Gastmann' });
  await api('POST', `slips/${first}/steps`, { name: 'Gisela Gastmann anrufen' });
  view = await slip(first, 'v');
  ok(!('carrier' in view.shipping) && step(view, 'Eigener Schritt') && step(view, 'Geprüft') && step(view, 'Verpackt'), 'Nur ansehen: eigener Schritt ohne Text, Vorgaben bleiben');
  const paper = (await printout(String(first), 'v')).text;
  ok(!JSON.stringify(view).includes('Gastmann') && !paper.includes('Gastmann') && !paper.includes('Versanddienst') && paper.includes('Eigener Schritt'), 'auch nicht im Ausdruck');
  ok((await printout(String(first))).text.includes('Gisela Gastmann anrufen') && (await slip(first)).shipping.carrier === 'an Gisela Gastmann', 'die Werkstatt sieht beides');
  await api('PUT', 'slips/defaults', { steps: [{ kind: 'own', name: 'Gisela Gastmann fragen' }, { kind: 'packed', name: 'Für Gisela packen' }] });
  ok(!JSON.stringify((await api('GET', 'slips/defaults', undefined, 'v')).body).includes('Gisela'), 'Nur ansehen: Vorgabeliste ohne Namen');
  ok(!JSON.stringify(await slip(unopened, 'v')).includes('Gisela'), 'auch ein nie geöffneter Zettel');
  await api('PUT', 'slips/defaults', { steps: start });

  // ---------- trash ----------
  const gone = await project('Kurz');
  await mark(gone, step(await slip(gone), 'Verpackt').id, true);
  const del = await api('DELETE', `projects/${gone}`);
  ok(del.status === 200 && sql('SELECT COUNT(*) AS n FROM slip_steps WHERE project_id = ?', gone)[0].n === 0, 'Löschen nimmt die Schritte mit');
  const entry = (await api('GET', 'trash')).body.find((t) => t.label.includes('Kurz'));
  ok((await api('POST', `trash/${entry.id}/restore`)).status === 200 && step(await slip(gone), 'Verpackt').done, 'Papierkorb bringt den Zettel mit Haken zurück');

  // ---------- anonymizing ----------
  const customer = (await api('POST', 'customers', { name: 'Erika Beispielfrau' })).body.id;
  const theirs = await project('Schild für Beispielfrau', { customer_id: customer });
  await slip(theirs);
  await api('POST', `slips/${theirs}/steps`, { name: 'Bei Beispielfrau klingeln' });
  await api('PUT', `slips/${theirs}`, { carrier: 'Hermes', tracking_no: 'ERIKA-1' });
  const info = await api('GET', `sales/gdpr/${customer}`);
  ok(info.status === 200 && info.text.includes('ERIKA-1'), 'Auskunft nennt die Sendungsnummer');
  const anonymized = await api('POST', `sales/gdpr/${customer}`, { confirm: 'ANONYMISIEREN' });
  const left = JSON.stringify([sql('SELECT * FROM project_slips WHERE project_id = ?', theirs), sql('SELECT * FROM slip_steps WHERE project_id = ?', theirs)]);
  ok(anonymized.status === 200 && !left.includes('ERIKA-1') && !left.includes('Hermes') && !left.includes('Beispielfrau'), 'Anonymisieren: Nummer, Dienst, Name weg');

  // ---------- working steps of the quote ----------
  await setFeatures(api, { quotation: true, work_steps: true });
  const quoted = await project('Lackiert');
  ok((await api('PUT', `sales/steps/${quoted}`, { steps: [{ name: 'Lackieren', minutes: 20, qty: 4 }, { name: 'Schleifen', minutes: 5 }] })).status === 200, 'Arbeitsschritte');
  ok((await slip(quoted)).work.join('|') === 'Lackieren|Schleifen', 'der Zettel nennt die fehlenden Arbeitsschritte');
  ok((await api('POST', `slips/${quoted}/steps`, { work: true })).status === 201, 'Arbeitsschritte übernommen');
  const taken = await slip(quoted), names = taken.steps.map((s) => s.name);
  ok(names.indexOf('Lackieren') > 0 && names.indexOf('Schleifen') === names.indexOf('Lackieren') + 1 && names.indexOf('Verpackt') > names.indexOf('Schleifen'),
    `vor dem Verpacken eingereiht (${names.join('|')})`);
  await api('POST', `slips/${quoted}/steps`, { work: true });
  ok(!taken.work.length && (await slip(quoted)).steps.length === taken.steps.length, 'ein zweites Mal kommt nichts dazu');

  // ---------- switched off again ----------
  await setFeatures(api, { job_slip: false });
  ok((await api('GET', `slips/${first}`)).status === 404, 'ausgeschaltet → 404');
  ok((await api('GET', 'projectsummary?limit=50')).body.items.every((p) => p.slip === null), 'ausgeschaltet: keine Zählung in der Liste');
} finally {
  await S.stop();
}
