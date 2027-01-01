// Own kinds under „Nur für“: names, rights, links to places and spools by id, delete and restore, bulk change with undo, export and import.
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { databaseOf } from './fresh-install.mjs';

const S = await startServer(), call = client(S.H), db = databaseOf(S);
const PW = crypto.randomBytes(9).toString('hex');
/** Create a record and return it. @param {string} table @param {Record<string, any>} body @returns {Promise<any>} */
const make = async (table, body) => (await call('POST', table, body)).body;
/** Names of the kinds. @returns {Promise<string>} */
const kinds = async () => (await call('GET', 'own_kinds')).body.map((k) => k.name).join('|');
/** A spool as stored. @param {number} id @returns {Record<string, any>} */
const stored = (id) => db('SELECT * FROM spools WHERE id = ?', id)[0];
/** The list of a place as stored. @param {number} id @returns {string} */
const listOf = (id) => db('SELECT custom_kinds FROM locations WHERE id = ?', id)[0].custom_kinds;

/** Sign in a new account with these rights as `who`. @param {string} userRole @param {string} who */
async function account(userRole, who) {
  const login = { name: `${userRole}-user`, password: PW };
  await call('POST', 'users', { ...login, role: userRole });
  await call('POST', 'auth/login', login, who);
}
/** Owner, a viewer (v) and a workshop account (w). */
async function accounts() {
  await call('POST', 'auth/setup', { name: 'inhaber', password: PW });
  await account('view', 'v');
  await account('workshop', 'w');
  await setFeatures(call, { storage_rules: true });
}

/** Names: trimmed, once, not like a fixed tick, not too long; a comma and HTML do no harm. @returns {Promise<any[]>} */
async function names() {
  const scraps = await make('own_kinds', { name: '  Reste  ' }), customers = await make('own_kinds', { name: 'Für Kunden, extra' });
  ok(scraps.name === 'Reste' && await kinds() === 'Für Kunden, extra|Reste', `angelegt: ${await kinds()}`);
  for (const [name, status, why] of [['RESTE', 409, 'Groß/klein'], ['für kunden, extra', 409, 'Umlaut'], ['Proben', 400, 'fester Haken'],
    ['ANGEBROCHENE ROLLEN', 400, 'fester Haken groß'], ['neue Rollen, auch Refills', 400, 'Wortlaut im Fenster'], ['   ', 400, 'nur Leerzeichen'],
    ['x'.repeat(31), 400, 'zu lang']]) {
    const answer = await call('POST', 'own_kinds', { name });
    ok(answer.status === status, `${why} („${name}“): ${answer.status} ${answer.body.error}`);
  }
  ok((await call('PUT', `own_kinds/${scraps.id}`, { name: 'Für Kunden, extra' })).status === 409, 'Umbenennen auf einen vergebenen Namen');
  ok((await call('PUT', `own_kinds/${scraps.id}`, { name: '' })).status === 400, 'Umbenennen auf leer');
  ok((await call('PUT', `own_kinds/${scraps.id}`, { name: 'RESTE' })).status === 200, 'nur die Schreibweise ändern geht');
  await call('PUT', `own_kinds/${scraps.id}`, { name: 'Reste' });
  const markup = await make('own_kinds', { name: '<img src=x>' });
  ok(markup.name === '<img src=x>', 'Spitze Klammern bleiben Text');
  await call('DELETE', `own_kinds/${markup.id}`);
  return [scraps, customers];
}

/** Rights like a storage location. @param {any} scraps */
async function rights(scraps) {
  ok((await call('GET', 'own_kinds', undefined, 'v')).status === 200, '„Nur ansehen“ liest');
  for (const [method, url, body] of [['POST', 'own_kinds', { name: 'Neu' }], ['PUT', `own_kinds/${scraps.id}`, { name: 'Neu' }], ['DELETE', `own_kinds/${scraps.id}`]]) {
    ok((await call(method, url, body, 'v')).status === 403, `„Nur ansehen“: ${method} abgelehnt`);
  }
  const made = await call('POST', 'own_kinds', { name: 'Werkstatt-Art' }, 'w');
  const removed = await call('DELETE', `own_kinds/${made.body.id}`, undefined, 'w');
  ok(made.status === 201 && removed.status === 200, `Werkstatt legt an und löscht wie bei Lagerorten: ${made.status}, ${removed.status}`);
}

/** Places keep only kinds that exist; a spool takes none or one that exists. @param {any[]} two */
async function links([scraps, customers]) {
  const box = await make('locations', { name: 'Box', custom_kinds: `${customers.id},${scraps.id},999,x` });
  ok(box.custom_kinds === `${scraps.id},${customers.id}`, `Ort behält nur vorhandene Arten: ${box.custom_kinds}`);
  const spool = await make('spools', { manufacturer: 'A', material: 'PLA', custom_kind: scraps.id });
  ok(stored(spool.id).custom_kind === scraps.id, 'Rolle bekommt die Art beim Anlegen');
  ok((await call('PUT', `spools/${spool.id}`, { custom_kind: 999 })).status === 400 && stored(spool.id).custom_kind === scraps.id, 'unbekannte Art beim Ändern abgelehnt');
  await call('PUT', `spools/${spool.id}`, { custom_kind: '' });
  ok(stored(spool.id).custom_kind === null, 'leer = keine Art');
  await call('PUT', `spools/${spool.id}`, { custom_kind: scraps.id });
  const copied = await make('spools', { manufacturer: 'B', material: 'PLA', custom_kind: 999 });
  ok(stored(copied.id).custom_kind === null, 'eine mitkopierte alte Nummer legt die Rolle ohne Art an');
  return { box, spool };
}

/** Delete takes the kind off places and spools, the bin brings it back to them. */
async function deleteAndRestore([scraps, customers], { box, spool }) {
  const free = await make('spools', { manufacturer: 'C', material: 'PLA', custom_kind: scraps.id });
  const gone = (await call('DELETE', `own_kinds/${scraps.id}`)).body;
  ok(stored(spool.id).custom_kind === null && listOf(box.id) === String(customers.id), `Löschen nimmt die Art ab: ${listOf(box.id)}`);
  await call('PUT', `spools/${free.id}`, { custom_kind: customers.id });
  const again = await make('own_kinds', { name: 'RESTE' });
  const refused = await call('POST', `trash/${gone.trash_id}/restore`, {});
  ok(refused.status === 409 && /gibt es schon wieder/.test(refused.body.error), `Name wieder vergeben: ${refused.status} ${refused.body.error}`);
  await call('DELETE', `own_kinds/${again.id}`);
  ok((await call('POST', `trash/${gone.trash_id}/restore`, {})).status === 200, 'zurückgeholt');
  ok(stored(spool.id).custom_kind === scraps.id && listOf(box.id) === `${scraps.id},${customers.id}`, `Rolle und Ort haben sie wieder: ${listOf(box.id)}`);
  ok(stored(free.id).custom_kind === customers.id, 'eine inzwischen neu gewählte Art bleibt');
}

/** A place or spool from the bin whose kind is gone keeps the number: the kind brings it back later. */
async function restoreWithoutKind() {
  const kind = await make('own_kinds', { name: 'Kurz' });
  const place = await make('locations', { name: 'Weg', custom_kinds: String(kind.id) });
  const bin = (await call('DELETE', `locations/${place.id}`)).body;
  const kindBin = (await call('DELETE', `own_kinds/${kind.id}`)).body;
  ok((await call('POST', `trash/${bin.trash_id}/restore`, {})).status === 200, 'Ort ohne seine Art zurückgeholt');
  ok((await call('POST', `trash/${kindBin.trash_id}/restore`, {})).status === 200 && listOf(place.id) === String(kind.id), 'die Art passt wieder');
}

/** Bulk change and „Rückgängig“, also when the old kind was deleted meanwhile. */
async function bulkAndUndo([scraps, customers], { spool }) {
  const answer = (await call('POST', 'spools/bulk', { items: [{ id: spool.id, body: { custom_kind: customers.id, _undo: true } }] })).body;
  ok(stored(spool.id).custom_kind === customers.id && answer[0].undo.length === 1, `Mehrfach-Änderung mit Rückgängig: ${JSON.stringify(answer[0].undo)}`);
  const back = (await call('POST', 'spools/undo', { items: answer[0].undo })).body;
  ok(back.restored === 1 && stored(spool.id).custom_kind === scraps.id, `zurückgenommen: ${stored(spool.id).custom_kind}`);
  const temp = await make('own_kinds', { name: 'Zwischen' });
  await call('PUT', `spools/${spool.id}`, { custom_kind: temp.id });
  const next = (await call('PUT', `spools/${spool.id}`, { custom_kind: scraps.id, _undo: true })).body;
  await call('DELETE', `own_kinds/${temp.id}`);
  const late = await call('POST', 'spools/undo', { items: next.undo });
  ok(late.status === 200 && stored(spool.id).custom_kind === null, `alte Art gelöscht: Rückgängig setzt keine (${late.status})`);
  await call('PUT', `spools/${spool.id}`, { custom_kind: scraps.id });
}

/** Goods receipt: the kind of a line goes onto the spool, a deleted one (old draft) is dropped. */
async function receipt([scraps]) {
  /** @param {string} maker @param {number} kind */
  const book = (maker, kind) => call('POST', 'receipt', { items: [{ kind: 'spool', manufacturer: maker, material: 'PLA', qty: 1, custom_kind: String(kind) }] });
  await book('H', scraps.id);
  await book('I', 9999);
  /** @param {string} maker */
  const kindOf = (maker) => db('SELECT custom_kind FROM spools WHERE manufacturer = ?', maker)[0]?.custom_kind;
  ok(kindOf('H') === scraps.id && kindOf('I') === null, `Wareneingang: ${kindOf('H')}, ${kindOf('I')}`);
}

/** Shopping list: the wanted kind stays on the entry, is not mixed with another one, and goes with the kind (delete and restore). */
async function shopping([scraps]) {
  const other = await make('own_kinds', { name: 'Einkauf' });
  const entry = { kind: 'spool', manufacturer: 'S', material: 'PLA', color: 'Rot', qty: 1 };
  const first = await make('shopping', { ...entry, custom_kind: other.id });
  const second = await make('shopping', { ...entry, custom_kind: scraps.id });
  const third = await make('shopping', { ...entry, custom_kind: other.id });
  /** The entry as stored. @param {number} id */
  const wanted = (id) => db('SELECT custom_kind, qty FROM shopping WHERE id = ?', id)[0];
  ok(first.custom_kind === other.id && second.id !== first.id, 'andere Art: eigene Zeile');
  ok(third.id === first.id && wanted(first.id).qty === 2, `gleiche Art: Menge erhöht (${wanted(first.id).qty})`);
  const plain = await make('shopping', entry);
  ok(plain.merged === true, 'ohne Art: zählt auf eine vorhandene Zeile');
  ok((await call('PUT', `shopping/${second.id}`, { custom_kind: 9999 })).status === 400, 'unbekannte Art abgelehnt');
  const removed = (await call('DELETE', `own_kinds/${other.id}`)).body;
  ok(wanted(first.id).custom_kind === null, 'Art gelöscht: Eintrag ohne Art');
  await call('POST', `trash/${removed.trash_id}/restore`);
  ok(wanted(first.id).custom_kind === other.id, 'Art zurück aus dem Papierkorb: Eintrag hat sie wieder');
}

/** Imports a CSV of spools. @param {string} text @returns {Promise<any>} */
async function importCsv(text) {
  const preview = (await call('POST', 'import/file?name=x.csv&kind=spools', Buffer.from(text), 'a', 'application/octet-stream')).body;
  return (await call('POST', 'import/run', { token: preview.token, mapping: preview.mapping })).body;
}

/** CSV: the column goes out, comes in (missing kinds are created, fixed names are not), and undo takes the new kind back. */
async function csvBothWays() {
  const csv = String((await call('GET', 'export/stock.csv')).body);
  const [head, ...lines] = csv.trim().split('\r\n').map((line) => line.split(';'));
  ok(head.includes('Eigene Art') && lines.some((cells) => cells[head.indexOf('Eigene Art')] === 'Reste'), 'Export nennt die Art in der Spalte „Eigene Art“');
  await importCsv('Hersteller;Material;Eigene Art\r\nD;PLA;reste\r\nE;PLA;Messe\r\nF;PLA;Proben\r\nG;PLA;\r\n');
  /** Kind name of the spool of this maker. @param {string} maker */
  const found = (maker) => db('SELECT k.name AS name FROM spools s LEFT JOIN own_kinds k ON k.id = s.custom_kind WHERE s.manufacturer = ?', maker)[0].name;
  ok(found('D') === 'Reste' && found('E') === 'Messe' && found('F') === null && found('G') === null, `Import: ${['D', 'E', 'F', 'G'].map(found)}`);
  ok((await kinds()).includes('Messe'), 'fehlende Art angelegt');
  await call('POST', 'import/undo', {});
  ok(!(await kinds()).includes('Messe') && (await kinds()).includes('Reste'), `Import zurücknehmen entfernt nur die neue Art: ${await kinds()}`);
}

try {
  await accounts();
  const two = await names();
  await rights(two[0]);
  const made = await links(two);
  await deleteAndRestore(two, made);
  await restoreWithoutKind();
  await bulkAndUndo(two, made);
  await csvBothWays();
  await receipt(two);
  await shopping(two);
} finally {
  await S.stop();
}
