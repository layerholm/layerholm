// p16f B3/B4: each CSV the app writes, read into an empty installation and written again, gives the same rows. What the import
// does not take over is named in the preview. Edge values: comma, quote, line break, empty, 0, negative, long, transparent color.
import { ok, setFeatures } from './helpers.mjs';
import { freshInstall, previewFile } from './fresh-install.mjs';
import { readTable, guessMapping } from '../layerholm/lib/util/importer.js';

const servers = [];
/** A fresh installation, stopped at the end. */
const fresh = () => freshInstall(servers);
/** Insert a row. */
const add = (at, table, row) => at.db(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row));
/** The export of one kind. */
const csv = async (at, kind) => String(await at.call('GET', `export/${kind}.csv`));
/** Rows of a CSV without the header, as sorted texts; the roll number is new after an import. */
const rows = (text) => {
  const [header, ...list] = readTable(Buffer.from(text), 'x.csv');
  return list.map((r) => JSON.stringify(r.filter((_, i) => header[i] !== 'Rollennummer'))).sort();
};

/** Import a file and return the preview. */
async function load(at, kind, text) {
  const p = await previewFile(at, kind, text);
  await at.call('POST', 'import/run', { token: p.token, mapping: p.mapping });
  return p;
}
/** Export of the source, imported into an empty installation and exported again. `before` are kinds read in first, `printer` exists in both. */
async function roundTrip(source, kind, before = [], printer = '') {
  const target = await fresh(), first = await csv(source, kind);
  if (printer) add(target, 'printers', { name: printer });
  for (const other of before) await load(target, other, await csv(source, other));
  const p = await load(target, kind, first), second = await csv(target, kind);
  const [a, b] = [rows(first), rows(second)];
  const lost = a.filter((r) => !b.includes(r)), gained = b.filter((r) => !a.includes(r));
  ok(a.length === b.length && !lost.length && !gained.length, `${kind}: ${a.length} Zeilen hin und zurück\nfehlt: ${lost.join('\n')}\nneu: ${gained.join('\n')}`);
  return { target, preview: p, first };
}

/** Export columns the import takes under no name of their own, each with the reason */
const NOT_IMPORTED = {
  // the number belongs to this installation (an import gives new ones); a loan is not carried over, only its name would be left without the dates
  stock: ['Rollennummer', 'Verliehen an'],
  // waste per filament of a print (feature "waste"): an import books one filament text per print and no waste; the preview names these columns
  prints: ['Spülung g', 'Wischturm g', 'Abfall €'],
};
/** A column added to an export needs a name in the import (lib/util/importer.js) or a reason in NOT_IMPORTED. */
async function everyColumnHasAName() {
  const at = await fresh();
  await setFeatures(at.call, { purchase_vat: true, waste: true });
  for (const [kind, importKind] of [['stock', 'spools'], ['costs', 'costs'], ['prints', 'prints']]) {
    const header = readTable(Buffer.from(await csv(at, kind)), 'x.csv')[0];
    const taken = new Set(Object.values(guessMapping(header, importKind)));
    const open = header.filter((name, i) => !taken.has(i) && !NOT_IMPORTED[kind]?.includes(name));
    ok(!open.length, `${kind}: jede Spalte des Exports hat einen Namen im Import (ohne: ${open.join(', ')})`);
  }
}

const AWKWARD = 'Grau, "matt"\nzweite Zeile; Ende';
/** Texts that start like a formula come back as written; the export guards them with ' and the import takes only that off. */
async function signsSurvive() {
  const source = await fresh();
  add(source, 'spools', { ...spool, manufacturer: '+Y', color: '-', location: '-1. Keller', shop: '@home', notes: '-20 °C lagern' });
  add(source, 'spools', { ...spool, manufacturer: '=Marke', color: '- neu getrocknet', notes: '=1+1', location: '-5' });
  add(source, 'expenses', { date: '2025-01-02', category: '+Zubehör', description: '- Düsen', price: -5, shop: '=Shop', notes: '-20 °C', order_no: '-12,5' });
  add(source, 'projects', { name: '-Projekt' });
  add(source, 'printers', { name: '+Printer' });
  add(source, 'plates', { name: '=Plate' });
  add(source, 'prints', { name: '- Halter', date: '2025-05-01', duration_s: 60, success: 1, grams: 0, notes: '=1+1', project_id: 1, plate_id: source.db(
    "SELECT id FROM plates WHERE name = '=Plate'")[0].id, printer_id: source.db("SELECT id FROM printers WHERE name = '+Printer'")[0].id });
  const stock = await roundTrip(source, 'stock'), prints = await roundTrip(source, 'prints', [], '+Printer');
  ok(!/;[=+@]/.test(stock.first) && !/;[=+@]/.test(prints.first), 'the export still guards every formula start');
  const costs = await fresh();
  await load(costs, 'costs', await csv(source, 'costs'));
  /** The same rows in the source and after the import. */
  const same = (target, sql, what) => ok(JSON.stringify(target.db(sql)) === JSON.stringify(source.db(sql)), `${what}: ${JSON.stringify(target.db(sql))}`);
  same(stock.target, 'SELECT manufacturer, color, location, shop, notes FROM spools ORDER BY manufacturer', 'Rollen');
  same(prints.target, 'SELECT p.name, p.notes, j.name AS project, pl.name AS plate FROM prints p JOIN projects j ON j.id = p.project_id '
    + 'JOIN plates pl ON pl.id = p.plate_id', 'Drucke');
  same(costs, "SELECT category, description, price, shop, notes, order_no FROM expenses", 'Ausgaben');
}
const PRINTER = 'Links, "H2D"';
const spool = { manufacturer: 'Müller, "M"', material: 'PLA', color: AWKWARD, weight_g: 1000, price: 0, status: 'new' };
try {
  const A = await fresh();
  add(A, 'spools', { ...spool, color_hex: '#ff000080', location: 'Regal, A', shop: 'Shop "X"', notes: AWKWARD, list_price: 0, purchase_date: '2025-02-03' });
  add(A, 'spools', { manufacturer: 'B', material: 'PETG', color: null, weight_g: 5, price: 1.5, status: 'opened', remaining_g: 0, purchase_date: '2025-02-04' });
  add(A, 'spools', { ...spool, color: 'Rot', status: 'opened', remaining_g: 812.35, opened_at: '2025-03-01', dried_at: '2025-03-02', list_price: 24.99,
    purchase_date: '2025-02-05' });
  add(A, 'spools', { ...spool, color: 'Blau', status: 'empty', remaining_g: 0, emptied_at: '2025-04-01', opened_at: '2025-03-01', purchase_date: '2025-02-06' });
  add(A, 'spools', { ...spool, color: 'Gelb', status: 'empty', remaining_g: 0 });
  add(A, 'spools', { ...spool, color: 'n'.repeat(190), remaining_g: 1000, notes: 'x'.repeat(1900), shop: 's'.repeat(150) });
  const stock = await roundTrip(A, 'stock');
  ok(stock.target.db("SELECT COUNT(*) AS n FROM spools WHERE status = 'opened' AND opened_at IS NULL")[0].n === 1,
    'angebrochen ohne Datum bekommt keines aus dem Kaufdatum');
  ok(!(stock.preview.notes || []).length, `Lager: nichts geht verloren (${stock.preview.notes})`);

  add(A, 'expenses', { date: '2025-01-02', category: 'Zubehör', description: AWKWARD, price: 0, shop: 'A, B', notes: AWKWARD, order_no: '00012', warranty_until: '2027-01-02' });
  add(A, 'expenses', { date: '2025-01-03', category: 'Gutschrift', description: 'd'.repeat(1500), price: -4.5 });
  const costs = await previewFile(await fresh(), 'costs', await csv(A, 'costs'));
  ok(costs.notes.some((n) => /negativ/.test(n)) && costs.notes.some((n) => /Lager/.test(n)), `Kosten: Vorschau nennt Gutschrift und Lagerzeilen (${costs.notes})`);
  // a roll without a purchase date is a cost line without a date: it gets today, and the preview says so
  A.db("UPDATE spools SET purchase_date = '2025-02-07' WHERE purchase_date IS NULL");
  // the cost lines for rolls come with the stock file, so a move reads both (p18f N1)
  await roundTrip(A, 'costs', ['stock']);

  add(A, 'plates', { name: 'Smooth, "PEI"' });
  const plate = A.db("SELECT id FROM plates WHERE name LIKE 'Smooth%'")[0].id;
  add(A, 'projects', { name: 'Werkstatt, Keller' });
  add(A, 'printers', { name: PRINTER });
  const printer = A.db('SELECT id FROM printers WHERE name = ?', PRINTER)[0].id;
  add(A, 'prints', { printer_id: printer, name: AWKWARD, date: '2025-05-01', duration_s: 5400, success: 0,
    plate_id: plate, project_id: A.db('SELECT id FROM projects')[0].id, grams: 93.5,
    cost_material: 1.2, cost_depreciation: 0.3, cost_consumables: 0.1, cost_power: 0.05, cost_markup: 0.4, cost_total: 2.05 });
  const printed = A.db('SELECT id FROM prints')[0].id;
  add(A, 'print_items', { print_id: printed, label: 'Bambu Lab PLA Basic Grau, matt', grams: 89, cost: 1.14 });
  add(A, 'print_items', { print_id: printed, label: 'eSun PETG 1,75 g Probe', grams: 4.5, cost: 0.06 });
  add(A, 'prints', { name: 'zero', date: '2025-05-02', duration_s: 0, success: 1, grams: 0 });
  add(A, 'prints', { name: 'unrated', date: '2025-05-03', duration_s: 60, success: 1, review: 1, open_outcome: 1, grams: 0 });
  const prints = await roundTrip(A, 'prints', [], PRINTER);
  ok(prints.target.db("SELECT COUNT(*) AS n FROM prints WHERE name = 'unrated' AND review = 1 AND open_outcome = 1")[0].n === 1,
    'ein noch nicht bewerteter Druck bleibt nach Export und Import unbewertet');
  const items = prints.target.db('SELECT label, grams FROM print_items ORDER BY grams DESC');
  ok(JSON.stringify(items.map((i) => [i.label, i.grams])) === JSON.stringify([['Bambu Lab PLA Basic Grau, matt', 89], ['eSun PETG 1,75 g Probe', 4.5]]),
    `Filamente wieder einzeln: ${JSON.stringify(items)}`);
  ok(!prints.preview.notes.some((n) => /Drucker/.test(n)), `Drucke: kein Hinweis, wenn es den Drucker gibt (${prints.preview.notes})`);
  const alone = await previewFile(await fresh(), 'prints', prints.first);
  ok(alone.notes.some((n) => /gibt es in der App nicht: „Links, "H2D"“\. Die Zeilen kommen ohne Drucker an/.test(n)),
    `Drucke: Vorschau nennt den fehlenden Drucker (${alone.notes})`);
  // an export of an older version has no printer column
  const old = await previewFile(await fresh(), 'prints', 'Datum;Name;Gesamt €\r\n01.02.2025;Halter;1,75\r\n');
  ok(old.notes.some((n) => /nennt keinen Drucker/.test(n)), `Drucke: alte Datei ohne Druckerspalte (${old.notes})`);
  await prints.target.call('POST', 'import/undo');
  ok(!prints.target.db("SELECT 1 FROM plates WHERE name LIKE 'Smooth%'").length, 'Zurücknehmen entfernt die neu angelegte Platte');

  // a column "Kleinteile €" (small parts) is taken over; an older file without the cost columns still gets total = material
  const B = await fresh();
  await load(B, 'prints', 'Datum;Name;Material €;Kleinteile €;Aufschlag €;Gesamt €\r\n01.02.2025;Halter;1,00;0,50;0,25;1,75\r\n');
  await load(B, 'prints', 'Datum;Name;Material €\r\n02.02.2025;Vase;0,90\r\n');
  const got = B.db('SELECT cost_material, cost_parts, cost_markup, cost_total FROM prints ORDER BY date').map((r) => Object.values(r).join('/'));
  ok(got.join(' ') === '1/0.5/0.25/1.75 0.9//0/0.9', `Kostenspalten: ${got}`);
  const other = await previewFile(B, 'prints', 'Name;Lieblingsfarbe;Leer\r\nA;rot;\r\n');
  ok(other.notes.length === 1 && /„Lieblingsfarbe“/.test(other.notes[0]) && !/Leer/.test(other.notes[0]), `Vorschau nennt fremde Spalten: ${other.notes}`);
  const dry = await B.call('POST', 'import/run', { token: other.token, mapping: other.mapping, dry: true });
  ok(dry.notes.join() === other.notes.join(), 'auch nach dem Ändern der Zuordnung');
  const signs = await previewFile(B, 'costs', `Beschreibung;Notiz\r\n-10 Prozent;${'y'.repeat(2100)}\r\n`);
  ok(signs.notes.some((n) => /gekürzt/.test(n)) && !signs.notes.some((n) => /Zeichen = \+ - @/.test(n)), `gekürzt genannt, keine Zeichen gestrichen: ${signs.notes}`);
  await signsSurvive();
  await everyColumnHasAName();
} catch (e) { ok(false, e.stack); } finally { for (const S of servers) await S.stop(); }
