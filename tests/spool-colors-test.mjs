// Filament with two or three colours: the first colour stays color_hex, the further ones (spools.more_colors) are checked, travel with
// the sort, the export files, the Spoolman interface and the trash, and old values stay untouched when nothing is sent.
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { freshInstall, previewFile } from './fresh-install.mjs';
import { readTable } from '../layerholm/lib/util/importer.js';
import { labelSvg } from '../layerholm/lib/labels/spool-labels.js';

const servers = [];
const S = await startServer({ noPrinter: true });
servers.push(S);
const call = client(S.H, { strictMode: true });
const PASSWORD = 'x-'.repeat(8);
/** Create a roll. @param {object} [fields] */
const create = (fields = {}) => call('POST', 'spools', { manufacturer: 'Testhaus', material: 'PLA', color: 'Blau-Rot', weight_g: 1000, ...fields });
/** One roll as the app lists it. @param {number} id */
const spoolById = async (id) => (await call('GET', 'spools')).find((s) => s.id === id);

/** Stored form, limits and nonsense. */
async function checked() {
  const a = await create({ color_hex: '#0000FF', more_colors: 'F00, #00ff00ff' });
  ok((await spoolById(a.id)).more_colors === '#ff0000,#00ff00', `normalised like color_hex (${(await spoolById(a.id)).more_colors})`);
  const b = await create({ color: 'Liste', color_hex: '#000000', more_colors: ['#ffffff80'] });
  ok((await spoolById(b.id)).more_colors === '#ffffff80', 'a list works too, transparency is kept');
  for (const [value, why] of [['#111,#222,#333', /Höchstens zwei/], ['rot', /Farbcode/], ['#12', /Farbcode/]]) {
    const r = await create({ color: 'Nein', more_colors: value }).then(() => null, (e) => e);
    ok(r && why.test(r.message), `refused: ${value} (${r?.message})`);
  }
  await call('PUT', `spools/${a.id}`, { notes: 'ohne Farbfelder' });
  ok((await spoolById(a.id)).more_colors === '#ff0000,#00ff00', 'an edit without the field keeps the colours');
  await call('PUT', `spools/${a.id}`, { more_colors: '' });
  ok((await spoolById(a.id)).more_colors === null, 'an empty value means one colour again');
}

/** Rolls of one sort take the colours over, at creation and with „für alle“. */
async function sorts() {
  const first = await create({ color: 'Duo', color_hex: '#112233', more_colors: '#445566' });
  const second = await create({ color: 'Duo' });
  ok((await spoolById(second.id)).more_colors === '#445566' && (await spoolById(second.id)).color_hex === '#112233', 'a new roll of the sort takes both fields');
  const other = await create({ color: 'Duo', color_hex: '#999999' });
  ok(!(await spoolById(other.id)).more_colors, 'another first colour takes nothing over');
  await call('PUT', `spools/${first.id}`, { more_colors: '#778899,#aabbcc', apply_to_group: true });
  ok((await spoolById(second.id)).more_colors === '#778899,#aabbcc', 'for all rolls of the sort');
  ok((await spoolById(second.id)).color_hex === '#112233', 'the first colour stays when only the further ones are sent');
}

/** CSV export and import, and the columns of a Spoolman file. */
async function files() {
  const id = (await create({ color: 'Export', color_hex: '#010203', more_colors: '#040506,#070809' })).id;
  const text = String(await call('GET', 'export/stock.csv'));
  const [head, ...rows] = readTable(Buffer.from(text), 'x.csv');
  const col = head.indexOf('Weitere Farben');
  ok(col >= 0 && rows.some((r) => r[col] === '#040506, #070809'), `column in the export (${col})`);
  const target = await freshInstall(servers);
  const preview = await previewFile(target, 'stock', text);
  await target.call('POST', 'import/run', { token: preview.token, mapping: preview.mapping });
  const back = (await target.call('GET', 'spools')).find((s) => s.color === 'Export');
  ok(back?.color_hex === '#010203' && back.more_colors === '#040506,#070809', `read back (${back?.more_colors})`);
  const spoolman = await previewFile(target, 'spools', 'filament.vendor.name,filament.material,filament.name,filament.multi_color_hexes,filament.weight\n'
    + 'Fremd,PLA,Drei,"AA0000,00BB00,0000CC",1000\n');
  await target.call('POST', 'import/run', { token: spoolman.token, mapping: spoolman.mapping });
  const foreign = (await target.call('GET', 'spools')).find((s) => s.manufacturer === 'Fremd');
  ok(foreign?.color_hex === '#aa0000' && foreign.more_colors === '#00bb00,#0000cc', `Spoolman columns (${foreign?.color_hex} ${foreign?.more_colors})`);
  return id;
}

/** Both kinds of labels show one part of the bar per colour. @param {number} id */
async function labels(id) {
  await setFeatures(call, { labels: true });
  const sheet = String(await call('GET', `labels/bogen.html?kind=spool&ids=${id}`));
  const fills = ['#010203', '#040506', '#070809'].filter((c) => sheet.includes(`fill="${c}" stroke="#000"`));
  ok(fills.length === 3, `label sheet: one bar part per colour (${fills})`);
  const sticker = labelSvg(await spoolById(id), 'http://example.test');
  ok(['#010203', '#040506', '#070809'].every((c) => sticker.includes(c)), 'sticker: a stripe per colour');
}

/** „Ware einbuchen“ stores them with each roll of the line. */
async function goodsReceipt() {
  await call('POST', 'receipt', { date: '2026-12-01', shop: 'Testshop', items: [
    { kind: 'spool', manufacturer: 'Kauf', material: 'PLA', color: 'Zwei', color_hex: '#aa0000', more_colors: '#00aa00', qty: 2, price: '20', price_mode: 'unit' }] });
  const bought = (await call('GET', 'spools')).filter((s) => s.manufacturer === 'Kauf');
  ok(bought.length === 2 && bought.every((s) => s.more_colors === '#00aa00'), `goods receipt (${bought.map((s) => s.more_colors)})`);
}

/** The trash brings the colours back, and the Spoolman interface names all of them. @param {number} id */
async function trashAndSpoolman(id) {
  const gone = await call('DELETE', `spools/${id}`);
  await call('POST', `trash/${gone.trash_id}/restore`);
  ok((await spoolById(id))?.more_colors === '#040506,#070809', 'back from the trash');
  await setFeatures(call, { spoolman: true });
  await call('PUT', 'spoolmanapi', { enabled: true, allow: '' });
  const spool = await (await fetch(`${S.H}/api/v1/spool/${id}`)).json();
  ok(spool.filament.multi_color_hexes === '010203,040506,070809' && spool.filament.color_hex === '010203'
    && spool.filament.multi_color_direction === 'coaxial', `Spoolman interface (${spool.filament.multi_color_hexes})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
  await checked();
  await sorts();
  const id = await files();
  await labels(id);
  await goodsReceipt();
  await trashAndSpoolman(id);
} catch (e) { ok(false, `stopped: ${e.stack}`); } finally { for (const server of servers) await server.stop(); }
