// History: a print marked as test or aborted on purpose counts in no rate but books as usual; a print without grams is counted, filtered and
// completed from its print file (from the archive, or read once more from the printer), never booked by itself and never twice.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, ok, setFeatures } from './helpers.mjs';
import { testGcode, addFakePrinter } from './fake-moonraker.mjs';
import { spoolCreate } from './mqtt-stub.mjs';

/** What the fake printer holds: its file list and the one file text. */
const held = { files: [{ path: 'Halter.gcode', modified: 1 }], asked: [] };
const fake = http.createServer((req, res) => {
  const url = req.url || '';
  held.asked.push(`${req.method} ${url}`);
  if (url.startsWith('/server/files/gcodes/')) return res.end(testGcode(0.4));
  /** Answer like Moonraker. @param {any} result */
  const answer = (result) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ result }));
  if (url.startsWith('/server/files/list')) return answer(held.files);
  if (url.startsWith('/printer/objects/list')) return answer({ objects: ['print_stats'] });
  if (url.startsWith('/printer/objects/query')) return answer({ status: { print_stats: { state: 'standby', filename: '' } } });
  return answer({});
});
await new Promise((resolve) => fake.listen(0, '127.0.0.1', () => resolve(undefined)));

const app = await startServer();
const api = client(app.H, { strictMode: true });
const raw = client(app.H);
await api('POST', 'auth/setup', { name: 'chef', password: 'secret-secret' });
raw.jar.a = api.jar.a;
/** Run a statement on the app's database. @param {string} sql @param {...any} args */
function db(sql, ...args) {
  const d = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  try { return d.prepare(sql).all(...args); } finally { d.close(); }
}
const spool = await spoolCreate(async (...a) => raw(...a), { manufacturer: 'Acme', color: 'Rot', color_hex: '#ff0000' });
/** Grams left on the spool. */
const rest = () => db('SELECT remaining_g FROM spools WHERE id = ?', spool.id)[0].remaining_g;
const day = new Date().toISOString().slice(0, 10), year = day.slice(0, 4), month = day.slice(0, 7);
/** Record a print. @param {string} name @param {object} extra @returns {Promise<number>} */
const record = async (name, extra = {}) => (await api('POST', 'prints', { name, date: day, duration_s: 3723, items: [{ spool_id: spool.id, grams: 100 }], ...extra })).id;

// ---------- Marked prints ----------
await record('Halter', { result: 'good' });
await record('Halter', { result: 'failed' });
const test = await record('Halter', { result: 'failed', mark: 'test' });
await record('Halter', { result: 'good', mark: 'aborted' });
ok(rest() === 600, `marked prints book their filament like any other (${rest()})`);
let st = await api('GET', 'prints/stats');
ok(st.count === 4 && st.ok === 1 && st.bad === 1 && st.marked === 2, `history counts ${JSON.stringify([st.count, st.ok, st.bad, st.marked])}`);
ok((await api('GET', 'prints?f=bad')).length === 1, 'filter „Fehldrucke“ leaves the marked one out');
const ins = await api('GET', 'insights');
ok(ins.prints.failed === 1 && ins.prints.marked === 2 && ins.prints.marked_g === 200, `evaluation ${ins.prints.failed}/${ins.prints.marked}/${ins.prints.marked_g}`);
const yr = await api('GET', `review?year=${year}`), mr = await api('GET', `monthreview?month=${month}`);
ok(yr.ok === 1 && yr.marked === 2 && mr.ok === 1 && mr.marked === 2, `year ${yr.ok}/${yr.marked}, month ${mr.ok}/${mr.marked}`);
const model = (await api('GET', 'printplus/models')).find((m) => m.name === 'Halter');
ok(model.ok === 1 && model.marked === 2 && model.times === 4, `model ${model.ok}/${model.marked}/${model.times}`);
const group = (await api('GET', 'archive')).find((g) => g.name === 'Halter');
ok(group.ok === 1 && group.marked === 2, `print archive ${group.ok}/${group.marked}`);
const csv = (await raw('GET', 'export/prints.csv')).text;
ok(/Markierung/.test(csv.split('\n')[0]) && /Testdruck/.test(csv) && /Absichtlich abgebrochen/.test(csv), 'CSV export carries the mark');
await api('PUT', `prints/${test}`, { mark: null });
ok((await api('GET', 'prints/stats')).bad === 2, 'mark taken off afterwards: the print counts again');
await api('PUT', `prints/${test}`, { mark: 'test' });
await api('PUT', `prints/${test}`, { mark: 'nonsense' });
ok(db('SELECT mark FROM prints WHERE id = ?', test)[0].mark === null, 'an unknown mark is stored as none');

// ---------- Prints without grams ----------
const bare = await record('Halter', { items: [{ spool_id: spool.id, grams: 0 }] });
const none = await record('Deckel', { items: [] });
st = await api('GET', 'prints/stats');
ok(st.nograms === 2 && (await api('GET', 'prints?f=nograms')).length === 2, `two prints without grams (${st.nograms})`);
await api('PUT', `prints/${none}`, { no_grams_ok: true });
ok((await api('GET', 'prints/stats')).nograms === 1, '„Braucht keins“ takes a print out of the filter');
await api('PUT', `prints/${none}`, { no_grams_ok: false });
ok((await api('GET', 'prints/stats')).nograms === 2, 'and back');

// ---------- The file of the archive ----------
const archive = path.join(app.data, 'archive');
fs.mkdirSync(archive, { recursive: true });
fs.writeFileSync(path.join(archive, 'Halter.gcode'), testGcode(0.4));
db('UPDATE prints SET file_name = ? WHERE id = ?', 'Halter.gcode', bare);
ok((await api('GET', `prints?id=${bare}`))[0].file_from === 'archive', 'the list says the file is at hand, without the function for printers');
const before = rest();
const look = await api('POST', `prints/${bare}/file`, {});
ok(look.from === 'archive' && look.filaments.length === 1 && look.filaments[0].grams === 12.5, `suggests 12.5 g (${JSON.stringify(look.filaments)})`);
ok(look.checks.map((c) => c.key).join() === 'name,time,plate,duration' && look.checks.find((c) => c.key === 'name').ok, 'compares name, time, plate and print time');
ok(look.checks.find((c) => c.key === 'duration').ok && look.sure === look.checks.every((c) => c.ok), 'print time of the file fits');
ok(rest() === before, 'looking books nothing');
const booked = await api('POST', `prints/${bare}/grams`, { items: [{ spool_id: spool.id, grams: 12.5 }] });
ok(rest() === before - 12.5 && db('SELECT grams FROM prints WHERE id = ?', bare)[0].grams === 12.5, `booked once (${rest()})`);
ok(db('SELECT COUNT(*) AS n FROM print_items WHERE print_id = ?', bare)[0].n === 1, 'the waiting position took the grams, no second one');
const again = await raw('POST', `prints/${bare}/grams`, { items: [{ spool_id: spool.id, grams: 12.5 }] });
ok(again.status === 409 && rest() === before - 12.5, `no second booking (${again.status})`);
await api('PUT', `prints/${bare}`, { items: booked.booked.map((c) => (c.id ? { id: c.id, grams: 0 } : { spool_id: c.spool_id, remove: true, added_g: c.grams })) });
ok(rest() === before, `undone (${rest()})`);
ok((await api('GET', 'prints/stats')).nograms === 2, 'undone print is without grams again');

// ---------- Read from the printer ----------
const printer = await addFakePrinter(api, 'Voron', { port: /** @type {any} */ (fake.address()).port });
const lost = await record('Halter', { printer_id: printer.id, items: [], duration_s: 40000 });
/** The lost print as the history lists it. */
const row = async () => (await api('GET', `prints?id=${lost}`))[0];
ok((await row()).file_from === null, 'off by default: no offer to ask the printer');
held.asked.length = 0;
const off = await raw('POST', `prints/${lost}/file`, {});
ok(off.status === 404 && !held.asked.some((a) => a.includes('/server/files/')), `off: the printer is not asked (${off.status})`);
await setFeatures(raw, { print_refetch: true });
ok((await row()).file_from === 'printer', 'on: offered');
const other = await api('POST', `prints/${lost}/file`, {});
ok(other.from === 'printer' && !other.sure && other.checks.find((c) => c.key === 'duration').ok === false, 'another print time: not sure, and says so');
ok(held.asked.every((a) => a.startsWith('GET ')), 'the printer is only read');
ok(!fs.existsSync(path.join(app.data, '..', 'Drucke', 'Halter.gcode')), 'nothing lands in the share');
const at = rest();
await api('POST', `prints/${lost}/grams`, { items: [{ spool_id: spool.id, grams: 12.5 }] });
const kept = db('SELECT file_name, grams FROM prints WHERE id = ?', lost)[0];
ok(rest() === at - 12.5 && kept.grams === 12.5, 'booked from the printer file');
ok(!!kept.file_name && fs.existsSync(path.join(archive, kept.file_name)) && !fs.existsSync(path.join(app.data, 'refetch', String(lost))), 'file kept with the print');

await app.stop();
fake.close();
