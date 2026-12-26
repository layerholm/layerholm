// Paged loading of large lists: print archive, model history, projects (sums + selection), customers.
// Own instance (startServer: free port, throwaway data), many records directly into the database; checked:
// pages without gaps and without duplicates, search/filter/sorting on the server, without parameters everything as before,
// single fetch (?id=), slim fields, limits of limit/offset, role "view only".
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
import { localDay } from './local-day.mjs';

const N_PROJECTS = 1300, N_CUSTOMERS = 260, N_PRINTS = 4000, N_MODELS = 700, PAGE = 100;
const s = await startServer();
const { data } = s;
const call = client(s.H, { whoFirst: true, strictMode: true });
const get = (p, who = 'admin') => call(who, 'GET', p);

/** fetch all pages; checks along the way that total stays the same */
async function allPages(base, who = 'admin') {
  const sep = base.includes('?') ? '&' : '?';
  const items = []; let total = -1, pages = 0;
  for (let offset = 0; ; offset += PAGE) {
    const r = await get(`${base}${sep}limit=${PAGE}&offset=${offset}`, who);
    if (total < 0) total = r.total; else if (r.total !== total) throw new Error(`${base}: total wechselt`);
    items.push(...r.items); pages++;
    if (!r.items.length || items.length >= total) break;
    if (pages > 200) throw new Error('zu viele Seiten');
  }
  return { items, total, pages };
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const noDup = (keys) => new Set(keys).size === keys.length;

/**
 * Write many customers, projects, models and archive entries directly into the database.
 * @returns {void}
 */
function seed() {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  db.exec('BEGIN');
  const insC = db.prepare('INSERT INTO customers (name, customer_no, city, email) VALUES (?, ?, ?, ?)');
  for (let i = 1; i <= N_CUSTOMERS; i++) insC.run(`Kunde ${i}${i % 50 === 0 ? ' Oddball' : ''}`, `K${String(i).padStart(4, '0')}`, i % 3 ? 'Musterstadt' : 'Sampletown', `k${i}@example.org`);
  // many projects with the same creation time: paging must still be unambiguous
  const insP = db.prepare('INSERT INTO projects (name, closed, created_at, customer_id, notes, quote_for, margin_pct) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= N_PROJECTS; i++) insP.run(`${i % 7 ? 'Auftrag' : 'Series'} ${i}`, i % 4 === 0 ? 1 : 0, `2025-0${1 + (i % 9)}-01 10:00:00`, i % 2 ? 1 + (i % N_CUSTOMERS) : null, 'x'.repeat(200), 'Langer Text für das Angebot', i % 5 ? null : 30);
  db.exec("UPDATE projects SET invoice_no = 'RE-SONDER-77', due_date = '2026-12-01', price_agreed = 123, customer_id = 50, closed = 0 WHERE id = 3"); // invoice number search, calendar day
  const insD = db.prepare('INSERT INTO prints (name, date, duration_s, success, project_id, grams, cost_total, file_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= N_PRINTS; i++) {
    const m = 1 + (i * 7919) % N_MODELS; // models printed with different frequency
    insD.run(`Model ${m}${m % 25 === 0 ? ' Holder' : ''}`, `202${1 + (i % 5)}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, 1800 + i, i % 6 ? 1 : 0, i % 3 ? 1 + (i % N_PROJECTS) : null, 12.5, 1.25, `model-${m}.3mf`);
  }
  db.exec('COMMIT');
  db.close();
}

/**
 * Archive: pages together make up the full list.
 * @returns {Promise<void>}
 */
async function testArchive() {
  const full = await get('archive');
  ok(Array.isArray(full) && full.length === N_MODELS, `Archiv ohne Parameter: ganze Liste wie bisher (${full.length} Modelle)`);
  const pg = await allPages('archive');
  const keys = pg.items.map((g) => g.key);
  ok(pg.total === full.length && noDup(keys) && same(keys, full.map((g) => g.key)), `Archiv: ${pg.pages} Seiten lückenlos, ohne Doppelte, gleiche Reihenfolge`);
  const q = await allPages('archive?q=holder');
  const expect = full.filter((g) => `${g.name} ${g.projects.join(' ')}`.toLowerCase().includes('holder'));
  ok(q.total === expect.length && q.total > 0 && q.items.every((g) => /holder/i.test(g.name)), `Archiv-Suche serverseitig (${q.total} Treffer)`);
  const byCount = await allPages('archive?sort=count');
  ok(byCount.items.every((g, i, a) => !i || a[i - 1].count >= g.count) && noDup(byCount.items.map((g) => g.key)), 'Archiv nach Häufigkeit, Seiten ohne Doppelte');
  const byName = (await get('archive?sort=name&limit=5')).items.map((g) => g.name);
  ok(same(byName, [...full].sort((a, b) => a.name.localeCompare(b.name, 'de')).slice(0, 5).map((g) => g.name)), 'Archiv nach Name');
  ok((await get('archive?sort=constructor&limit=3')).items.length === 3, 'unbekannte Sortierung = zuletzt gedruckt');
}

/**
 * Models: pages together make up the full list.
 * @returns {Promise<void>}
 */
async function testModels() {
  const full = await get('printplus/models');
  ok(Array.isArray(full) && full.length === N_MODELS && Array.isArray(full[0].history), `Modelle ohne Parameter: ganze Liste wie bisher (${full.length})`);
  const pg = await allPages('printplus/models');
  const names = pg.items.map((m) => m.name);
  ok(pg.total === full.length && noDup(names) && same(names, full.map((m) => m.name)), `Modelle: ${pg.pages} Seiten lückenlos, ohne Doppelte`);
  ok(JSON.stringify(pg.items[0]) === JSON.stringify(full[0]), 'Modell der Seite gleich wie in der ganzen Liste (Verlauf, Profil)');
  const q = await allPages('printplus/models?q=HOLDER');
  ok(q.total === full.filter((m) => /holder/i.test(m.name)).length && q.total > 0, `Modell-Suche (${q.total} Treffer)`);
}

/**
 * Projects: pages, order and search.
 * @returns {Promise<void>}
 */
async function testProjects() {
  const full = await get('projectsummary');
  ok(Array.isArray(full) && full.length === N_PROJECTS && 'notes' in full[0], `Projekt-Summen ohne Parameter: alle mit allen Feldern (${full.length})`);
  const pg = await allPages('projectsummary');
  const ids = pg.items.map((p) => p.id);
  ok(pg.total === N_PROJECTS && noDup(ids) && same(ids, full.map((p) => p.id)), `Projekte: ${pg.pages} Seiten lückenlos, ohne Doppelte (gleiche Anlegezeit)`);
  ok(!('notes' in pg.items[0]) && !('quote_for' in pg.items[0]) && 'price_suggestion' in pg.items[0], 'Seite mit schlanken Zeilen (ohne Notiz/Kalkulation)');
  const open = await allPages('projectsummary?closed=0');
  ok(open.total === full.filter((p) => !p.closed).length && open.items.every((p) => !p.closed), `Filter offen (${open.total})`);
  const q = await allPages('projectsummary?q=series&closed=1');
  ok(q.total === full.filter((p) => p.closed && /series/i.test(p.name)).length && q.total > 0, `Suche + Filter abgeschlossen (${q.total})`);
  const byCustomer = await get('projectsummary?q=oddball&limit=500');
  ok(byCustomer.total > 0 && byCustomer.items.every((p) => p.customer_id && p.customer_id % 50 === 0), `Suche über den Kundennamen (${byCustomer.total})`);
  const one = await get(`projectsummary?id=${full[10].id}`);
  ok(one.length === 1 && JSON.stringify(one[0]) === JSON.stringify(full[10]), 'Einzelabruf ?id= = Zeile der ganzen Liste (alle Felder)');
  ok((await get('projectsummary?id=999999')).length === 0 && (await get('projectsummary?id=abc')).length === 0, 'unbekannte/ungültige id: leere Liste');
  const pick = await get('projects?fields=pick');
  ok(pick.length === N_PROJECTS && same(Object.keys(pick[0]).sort(), ['closed', 'id', 'margin_pct', 'name']), 'Auswahlliste: alle Projekte, nur id/name/closed/margin_pct');
  const all = await get('projects');
  ok(all.length === N_PROJECTS && 'notes' in all[0] && same(all.map((p) => p.id), pick.map((p) => p.id)), 'projects ohne Parameter: alle Felder wie bisher, gleiche Reihenfolge');
}

/**
 * Customers (sales): pages together make up the full list.
 * @returns {Promise<void>}
 */
async function testCustomers() {
  const full = await get('sales/customers');
  ok(Array.isArray(full) && full.length === N_CUSTOMERS && Array.isArray(full[0].projects), `Kunden ohne Parameter: alle mit Projekten (${full.length})`);
  const pg = await allPages('sales/customers');
  const ids = pg.items.map((c) => c.id);
  ok(pg.total === N_CUSTOMERS && noDup(ids) && same(ids, full.map((c) => c.id)), `Kunden: ${pg.pages} Seiten lückenlos, ohne Doppelte`);
  const c0 = full.find((c) => c.projects.length);
  const s0 = pg.items.find((c) => c.id === c0.id);
  ok(!('projects' in s0) && s0.project_count === c0.projects.length && s0.invoice_count === c0.invoices.length && s0.revenue === c0.revenue, 'Kundenzeile schlank (Anzahlen statt Listen, gleiche Summen)');
  const q = await allPages('sales/customers?q=sampletown');
  ok(q.total === full.filter((c) => c.city === 'Sampletown').length && q.total > 0, `Kunden-Suche über den Ort (${q.total})`);
  const one = await get(`sales/customers?id=${c0.id}`);
  ok(one.length === 1 && JSON.stringify(one[0]) === JSON.stringify(c0), 'Kunde mit ?id= vollständig (Projekte, Belege)');
}

/** First archive page (5 groups, most recently printed first). @returns {Promise<any>} */
const archiveFront = () => get('archive?limit=5');

/**
 * Archive cache (lib/printing/prints-archive.js): after every change via the app the next page shows the new state:
 * create a print, change it, rename a project, delete a print. Runs last (changes the number of models in between).
 * @returns {Promise<void>}
 */
async function testArchiveFresh() {
  const a = await archiveFront(), b = await archiveFront();
  ok(JSON.stringify(a) === JSON.stringify(b) && a.total === N_MODELS, 'Archiv: zweimal dieselbe Seite, gleicher Inhalt');
  const project = await call('admin', 'POST', 'projects', { name: 'Frisch Projekt' });
  const fresh = await call('admin', 'POST', 'prints', { name: 'Frisch Neu', date: localDay(), duration_s: 60, items: [], project_id: project.id });
  let s1 = await archiveFront();
  ok(s1.total === N_MODELS + 1 && s1.items[0].name === 'Frisch Neu' && s1.items[0].projects.includes('Frisch Projekt'),
    `Archiv nach neuem Druck: sofort vorn (${s1.items[0].name}, ${s1.total})`);
  await call('admin', 'PUT', `prints/${fresh.id}`, { name: 'Frisch Umbenannt' });
  s1 = await archiveFront();
  ok(s1.items[0].name === 'Frisch Umbenannt' && s1.total === N_MODELS + 1, `Archiv nach geändertem Druck: neuer Name (${s1.items[0].name})`);
  await call('admin', 'PUT', `projects/${project.id}`, { name: 'Frisch Projekt B' });
  s1 = await archiveFront();
  ok(s1.items[0].projects.includes('Frisch Projekt B'), `Archiv nach umbenanntem Projekt: neuer Projektname (${s1.items[0].projects.join(', ')})`);
  await call('admin', 'DELETE', `prints/${fresh.id}`);
  s1 = await archiveFront();
  ok(s1.total === N_MODELS && s1.items[0].name !== 'Frisch Umbenannt', `Archiv nach gelöschtem Druck: wieder ${s1.total} Modelle`);
}

/**
 * Archive cache: changes that bypass the app: another connection writes directly into the database,
 * a file lands in the archive folder (no change in the database).
 * @returns {Promise<void>}
 */
async function testArchiveFromOutside() {
  // another connection (the app's total_changes does not see that, data_version does)
  const front = (await archiveFront()).items[0];
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  db.prepare('UPDATE prints SET name = ? WHERE id = ?').run('Frisch von außen', front.last_id);
  db.close();
  const s1 = await archiveFront();
  ok(s1.items[0].key === front.key && s1.items[0].name === 'Frisch von außen', `Archiv nach Schreiben einer anderen Verbindung: neuer Stand (${s1.items[0].name})`);
  /** Group "Model 7" (file model-7.3mf) fetch from a page. @returns {Promise<any>} */
  const model7 = async () => (await get('archive?q=model%207&limit=500')).items.find((g) => g.key === 'model 7');
  const before = await model7();
  fs.mkdirSync(path.join(data, 'archive'), { recursive: true });
  fs.writeFileSync(path.join(data, 'archive', 'model-7.3mf'), 'kein echtes 3MF');
  const after = await model7();
  ok(before && !before.file && after && after.file === 'model-7.3mf' && after.sliced === false,
    `Archiv: neu abgelegte Datei sofort sichtbar (${after && after.file})`);
}

/**
 * Limits: too large or invalid page parameters.
 * @returns {Promise<void>}
 */
async function testLimits() {
  const big = await get('projectsummary?limit=99999');
  ok(big.items.length === 500 && big.limit === 500, 'Seitengröße höchstens 500');
  const past = await get('archive?limit=50&offset=999999');
  ok(past.items.length === 0 && past.total === N_MODELS, 'Versatz hinter dem Ende: leere Seite, total stimmt');
  const odd = await get('printplus/models?limit=abc&offset=1e400');
  ok(odd.items.length === 100 && odd.offset === 0, 'unsinnige Zahlen: Vorgaben statt Fehler');
  const empty = await get('projectsummary?limit=');
  ok(empty.items.length === 100 && empty.limit === 100, `leeres ?limit= → Vorgabe 100 statt 1 Eintrag (${empty.items.length})`);
  ok((await get('printplus/models?limit=&offset=')).items.length === 100, 'leeres ?limit=&offset= auch bei Modellen → Vorgabe');
  ok((await get('prints?limit=20')).length === 20, 'Drucke: limit wie bisher (MCP „recent_prints“ holt nur so viele)');
}

/**
 * Role "view only" when paging.
 * @returns {Promise<void>}
 */
async function testViewer() {
  await call('admin', 'POST', 'users', { name: 'watcher', password: 'watcher-password-1', role: 'view' });
  await call('viewer', 'POST', 'auth/login', { name: 'watcher', password: 'watcher-password-1' });
  const page = await get('projectsummary?limit=10', 'viewer');
  ok(page.items.length === 10 && page.items.every((p) => !('customer_id' in p) && !('price_suggestion' in p)), 'nur ansehen: Seite ohne Kunde und Preis');
  const viaCustomer = await get('projectsummary?q=oddball&limit=10', 'viewer');
  ok(viaCustomer.total === 0, 'nur ansehen: keine Suche über Kundennamen');
  const viaInvoice = await get('projectsummary?q=RE-SONDER-77&limit=10', 'viewer'), adminInvoice = await get('projectsummary?q=RE-SONDER-77&limit=10');
  ok(viaInvoice.total === 0 && adminInvoice.total === 1, `nur ansehen: keine Suche über die Rechnungsnummer (Ansicht ${viaInvoice.total}, Admin ${adminInvoice.total})`);
  const dayV = await get('sales/calendar/day?date=2026-12-01', 'viewer'), dayA = await get('sales/calendar/day?date=2026-12-01');
  const itV = dayV.items.find((i) => i.id === 3), itA = dayA.items.find((i) => i.id === 3);
  ok(itV && itV.customer === null && itV.price === null && itA && itA.customer && itA.price === 123, `nur ansehen: Kalender-Tagesansicht ohne Kunde und Preis (Admin: ${itA && itA.customer})`);
  const pick = await get('projects?fields=pick', 'viewer');
  ok(pick.length === N_PROJECTS && !('margin_pct' in pick[0]), 'nur ansehen: Auswahlliste ohne Marge');
}

try {
  await call('admin', 'POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const st = await get('settings');
  await call('admin', 'PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), customers: true, board: true } } });
  seed();
  await testArchive();
  await testModels();
  await testProjects();
  await testCustomers();
  await testLimits();
  await testViewer();
  await testArchiveFresh();
  await testArchiveFromOutside();
  const errs = s.log().split('\n').filter((l) => /TypeError|ReferenceError|SyntaxError|SQLITE_ERROR/.test(l));
  ok(!errs.length, `keine Server-Fehler${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  console.log('FEHLER ', e.message); process.exitCode = 1;
} finally {
  await s.stop();
}
