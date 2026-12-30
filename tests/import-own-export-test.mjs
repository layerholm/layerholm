// p17e: what the app writes itself. Read into the same app, its exports are "already there"; the raw tables of "All as ZIP" and other lists
// are refused with the right way; undo takes the projects and storage locations of the import with it; texts read German.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { databaseOf } from './fresh-install.mjs';
import { readZipEntries } from '../layerholm/lib/util/zip3mf.js';

const S = await startServer(), call = client(S.H, { strictMode: true });
const db = databaseOf(S);
/** Rows of a table. */
const count = (table) => db(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
/** Preview of a file. */
const preview = (kind, data, name = 'x.csv') => call('POST', `import/file?name=${name}&kind=${kind}`, Buffer.from(data), 'a', 'application/octet-stream');
/** Import a file. */
async function load(kind, data) {
  const p = await preview(kind, data);
  return call('POST', 'import/run', { token: p.token, mapping: p.mapping });
}
/** Message with which a file is refused, '' if it is accepted. */
const refusal = async (kind, data, name) => preview(kind, data, name).then(() => '', (e) => e.message);
/** Text of an export. */
const csv = async (kind) => String(await call('GET', `export/${kind}.csv`));

/** M1: each export read into the same app creates nothing. */
async function ownExports() {
  // odd values: a duration the export rounds, a formula start, a roll of the stock with its cost line
  db("INSERT INTO prints (name, date, duration_s, grams) VALUES ('-Hook', '2026-03-01', 3173, 10), ('Ring', '2026-03-02', 1234, 1)");
  db("INSERT INTO spools (manufacturer, material, color, weight_g, price, purchase_date, shop, status) VALUES ('A', 'PLA', 'Rot', 1000, 19.995, '2026-02-01', 'S', 'new')");
  for (const [kind, importAs] of [['prints', 'prints'], ['stock', 'spools'], ['costs', 'costs']]) {
    const p = await preview(importAs, await csv(kind));
    ok(p.count === 0 && p.duplicates > 0 && !p.skipped, `${kind}: eigener Export ist schon da (${p.count} neu, ${p.duplicates} Dubletten, ${p.skipped} übersprungen)`);
  }
  const other = await preview('prints', 'Datum;Name;Dauer h\r\n2026-03-01;-Hook;2,00');
  ok(other.count === 1 && !other.duplicates, 'gleicher Name und Tag mit anderer Dauer bleibt neu');
  const stockLine = 'Datum;Beschreibung;Betrag €\r\n2026-05-05;Shop: 2 Rollen;40,00';
  const fresh = await preview('costs', stockLine);
  ok(fresh.notes.some((n) => /zählt ihr Preis doppelt/.test(n) && /schon in deinem Lager/.test(n)), `Lagerzeile: die Vorschau sagt, was doppelt zählt (${fresh.notes})`);
}

/** The printer of a cost survives export and import: the export names it, the import finds it by name. */
async function costPrinter() {
  db("INSERT INTO printers (name, active) VALUES ('Bench', 1)");
  db("INSERT INTO expenses (date, category, description, price, printer_id) SELECT '2026-04-04', 'Filament', 'Belt', 7.5, id FROM printers WHERE name = 'Bench'");
  const out = await csv('costs');
  ok(/;Drucker;/.test(out.split('\r\n')[0]) && /;Bench;/.test(out), 'the cost export names the printer');
  db("DELETE FROM expenses WHERE description = 'Belt'");
  await load('costs', out);
  const back = db("SELECT p.name FROM expenses e JOIN printers p ON p.id = e.printer_id WHERE e.description = 'Belt'");
  ok(back.length === 1 && back[0].name === 'Bench', `after the import the cost belongs to its printer again (${JSON.stringify(back)})`);
}

/** Files of the ZIP that are not refused. @param {Record<string, Buffer>} files @returns {Promise<string[]>} */
async function acceptedFiles(files) {
  const read = [];
  const tries = Object.entries(files).flatMap(([name, data]) => ['prints', 'spools', 'costs', 'printers'].map((kind) => ({ name, data, kind })));
  for (const { name, data, kind } of tries) {
    const message = await refusal(kind, data, name.split('/').pop());
    // an empty table has only its headings
    if (!/„Alles als ZIP“|Nur eine Überschriftzeile|keine Daten|leer/.test(message)) read.push(`${name} als ${kind}: ${message || 'accepted'}`);
  }
  return read;
}

/** M2: no table of "All as ZIP" is read, neither as CSV nor as the Excel workbook. */
async function zipTables() {
  await call('POST', 'demo/seed', { mixed: true });
  const answer = await fetch(`${S.B}comfort/all.zip`, { headers: { cookie: call.jar.a } });
  const files = readZipEntries(Buffer.from(await answer.arrayBuffer()), (n) => /\.(csv|xlsx)$/.test(n), true);
  const names = Object.keys(files);
  ok(names.filter((n) => n.startsWith('csv/')).length > 10, `ZIP has tables (${names.length})`);
  for (const [kind, importAs] of [['prints', 'prints'], ['stock', 'spools'], ['costs', 'costs']]) {
    const p = await preview(importAs, await csv(kind));
    ok(p.count === 0 && !p.skipped, `sample data, ${kind}: its export is already there (${p.count} neu, ${p.duplicates} Dubletten, ${p.skipped} übersprungen)`);
  }
  const read = await acceptedFiles(files);
  ok(!read.length, `every table of the ZIP is refused\n${read.join('\n')}`);
  const prints = await refusal('prints', files['csv/Drucke.csv'], 'Drucke.csv');
  ok(/Knopf „Drucke“/.test(prints), `the right export is named (${prints})`);
  const older = await refusal('prints', 'id;name;date;duration_s\r\n1;A;2026-01-01;1800');
  ok(/„Alles als ZIP“/.test(older), `an older or shortened table too (${older})`);
  const cut = await preview('prints', 'name;date;duration_s;project_id;extra\r\nA;2026-01-01;1800;1;x');
  ok(cut.mapping.duration === undefined && cut.mapping.project === undefined, 'a foreign file: seconds and record numbers are not guessed');
  ok(!(await refusal('printers', 'name;price\r\nMK4;800')), 'a hand-made file with two plain headings is read');
}

/** The other lists of the app. */
async function otherLists() {
  const year = await call('GET', 'sales/year.csv?year=2026');
  ok(/Einnahmen & Ausgaben/.test(await refusal('costs', year)), 'the annual list is not read as costs');
  const ledger = await call('GET', 'invoices/ledger.csv');
  ok(/Rechnungsausgangsbuch/.test(await refusal('costs', ledger)), 'the ledger is refused');
  ok(/Farbpalette/.test(await refusal('spools', 'Hersteller;Sorte;Farbe;Hex\r\n"A";"PLA";"Rot";"#FF0000"')), 'the color palette is no stock list');
}

/** N2: undo takes the projects and locations of the import with it, unless something hangs on them. */
async function undo() {
  await load('prints', 'Datum;Name;Projekt\r\n2026-04-01;U1;Nur Import\r\n2026-04-01;U2;Used');
  const used = db("SELECT id FROM projects WHERE name = 'Used'")[0].id;
  db('INSERT INTO prints (name, date, project_id) VALUES (?, ?, ?)', 'own', '2026-04-02', used);
  const before = count('projects');
  const prints = await call('POST', 'import/undo');
  ok(count('projects') === before - 1 && JSON.stringify(prints.kept_projects) === '["Used"]', `projects (${JSON.stringify(prints)})`);
  await load('spools', 'Hersteller;Material;Lagerort\r\nU;PLA;Shelf Import\r\nU;ABS;Shelf Keep');
  db("INSERT INTO spools (manufacturer, material, location) VALUES ('x', 'PLA', 'Shelf Keep')");
  const spools = await call('POST', 'import/undo');
  const left = db("SELECT name FROM locations WHERE name LIKE 'Shelf %' ORDER BY name").map((r) => r.name);
  ok(JSON.stringify(left) === '["Shelf Keep"]' && JSON.stringify(spools.kept_locations) === '["Shelf Keep"]', `locations (${left}, ${JSON.stringify(spools)})`);
}

/** N3 and N4: decimal comma and German date. */
async function germanTexts() {
  const p = await preview('prints', 'Datum;Name\r\n2026-12-16;Datumsprobe');
  ok(p.view[0].sub.startsWith('16.12.2026'), `preview shows the German date (${p.view[0].sub})`);
  const made = await call('POST', 'expenses', { date: '2026-01-01', category: 'Sonstiges', description: 'Kommaprobe', price: 39.99 });
  await call('DELETE', `expenses/${made.id}`);
  const list = await call('GET', 'trash');
  const text = JSON.stringify(list);
  ok(text.includes('Kommaprobe · 39,99 €') && !text.includes('39.99 €'), 'recycle bin shows a decimal comma');
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await ownExports();
  await costPrinter();
  await undo();
  await germanTexts();
  await zipTables();
  await otherLists();
} finally { await S.stop(); }
