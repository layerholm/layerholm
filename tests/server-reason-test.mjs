// p19a M1, N3: the app decides by the field `reason`, never by the wording of a message. Every answer it asks back on carries one.
// Own server with an empty temp data folder on 127.0.0.1.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { client, ok, startServer } from './helpers.mjs';

const app = await startServer({});
const call = client(app.H);
const account = { name: 'chef', password: 'admin-password-1234' };
await call('POST', 'auth/setup', account);
await call('PUT', 'settings', { ui: { features: { queue: true, spare_parts: true, wishes: true } } });

const second = await client(app.H)('POST', 'auth/setup', { name: 'late', password: 'admin-password-1234' });
ok(second.status === 409 && second.body.reason === 'account_exists', `second device: ${second.status} ${second.body.reason}`);

const part = (await call('POST', 'parts', { name: 'Schraube', stock: 10 })).body;
const gcode = '; estimated printing time (normal mode) = 1h 0m 0s\n; filament used [g] = 10\n; filament_type = PLA\nG28\n';
const upload = (await call('POST', 'planned/upload?name=model.gcode', gcode, 'a', 'application/octet-stream')).body;
const planned = Number(upload.ids?.[0] ?? upload.id);
await call('PUT', `planned/${planned}/parts`, { items: [{ part_id: part.id, qty: 1 }] });
await call('POST', `planned/${planned}/parts-use`, {});
const again = await call('POST', `planned/${planned}/parts-use`, {});
ok(again.status === 409 && again.body.reason === 'already_booked', `parts booked before: ${again.status} ${again.body.reason}`);

const wish = (await call('POST', 'wishes', { title: 'Vase' })).body;
const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
db.exec('PRAGMA busy_timeout = 5000');
db.prepare("UPDATE wishes SET file_name = 'Vase.stl', file_kind = 'stl', file_state = 'unchecked' WHERE id = ?").run(wish.id);
db.close();
const library = await call('POST', `wishes/${wish.id}/library`, {});
ok(library.status === 409 && library.body.reason === 'file_unchecked', `unchecked file into the library: ${library.status} ${library.body.reason}`);
const open = await call('GET', `wishes/${wish.id}/file`);
ok(open.status === 409 && open.body.reason === 'file_unchecked', `unchecked file opened: ${open.status} ${open.body.reason}`);

await app.stop();
