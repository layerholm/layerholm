// Dashboard "at a glance" (lib/core/glance.js, lib/core/glance-tiles.js): tiles with data from what already exists, only tiles whose function is on and which
// the role may see; order and selection saved per user; plus the remembered chart type per user (comfort/charttypes).
// Run: node tests/glance-dashboard-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import vm from 'node:vm';
import { localDay } from './local-day.mjs';
import { loadScripts } from './unit/browser-source.mjs';
import { allowed } from '../layerholm/lib/auth/auth.js';
import { GLANCE_TILES } from '../layerholm/lib/core/glance.js';

const S = await startServer();
const call = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
const ALL_ON = { printing: true, shopping: true, maintenance: true, wishes: true, delivery_date: true, queue: true, humidity: true, scale: true, what_costs: true,
  product_stock: true, overview: true, next_print: true };
let db;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'work', password: PW, role: 'workshop' });
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'work', password: PW }, 'w');
  await call('POST', 'auth/login', { name: 'viewer', password: PW }, 'v');
  await setFeatures(call, ALL_ON);

  // ---- Data as the app already holds it ----
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const low = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, status: 'opened', remaining_g: 40, price: 20 })).body;
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Blau', weight_g: 1000, status: 'new', price: 22 });
  const todayStr = localDay();
  const project = (await call('POST', 'projects', { name: 'Gehäuse' })).body;
  db.prepare('UPDATE projects SET due_date = ? WHERE id = ?').run(todayStr, project.id);
  db.prepare("INSERT INTO planned_prints (name, duration_s, qty, created_at) VALUES ('Lid', 7200, 2, datetime('now'))").run();
  const sensors = db.prepare('INSERT INTO loc_sensors (location, entity, max_rh) VALUES (?, ?, ?)');
  sensors.run('Trockenbox', 'sensor.box_humidity', 30);
  db.prepare("INSERT INTO humidity_log (location, ts, rh, temp) VALUES ('Trockenbox', ?, 41, 22)").run(new Date().toISOString());
  db.prepare("INSERT INTO scale_log (ts, grams, spool_id, booked) VALUES (datetime('now'), 512, ?, 1)").run(low.id);

  // ---- Admin: all tiles with data ----
  const a = (await call('GET', 'glance')).body;
  ok(a.available.length === GLANCE_TILES.length && Object.keys(a.tiles).length === GLANCE_TILES.length, `Admin: alle ${GLANCE_TILES.length} Kacheln da
    (${a.available.join(',')})`);
  ok(a.tiles.low_spools.count === 1 && a.tiles.low_spools.items[0].id === low.id && a.tiles.low_spools.items[0].rest === 40, 'Rollen fast leer: die Rolle mit 40 g');
  ok(a.tiles.queue.count === 1 && a.tiles.queue.hours === 4, `Warteschlange: 1 Eintrag, 4 h (${JSON.stringify(a.tiles.queue.hours)})`);
  ok(a.tiles.appointments.today.length === 1 && a.tiles.appointments.today[0].name === 'Gehäuse' && !('customer' in a.tiles.appointments.today[0]),
    'Termine: Projekt heute, ohne Kunde');
  ok(a.tiles.humidity.items[0].rh === 41 && a.tiles.humidity.items[0].over === true, 'Trockenbox: 41 % über der Grenze 30 %');
  ok(a.tiles.scale.items[0].grams === 512 && a.tiles.scale.items[0].spool_id === low.id, 'Waage: letzte Messung 512 g mit Rolle');
  ok(a.tiles.stock_total.count === 2 && a.tiles.stock_total.value === 42 && a.tiles.stock_total.rest_g === 1040, `Lager: 2 Rollen, 42 €, 1040 g
    (${JSON.stringify(a.tiles.stock_total)})`);
  ok(Array.isArray(a.tiles.printers.items) && Array.isArray(a.tiles.reorders.items) && Array.isArray(a.tiles.maintenance.items) && typeof a.tiles.wishes.count === 'number',
    'Drucker, Nachbestellungen, Wartung, Wünsche liefern Daten (auch leer)');
  ok(JSON.stringify(a.layout.order) === JSON.stringify(a.available) && !a.layout.hidden.length, 'ohne eigene Wahl: Standardreihenfolge, nichts versteckt');
  ok(a.available[0] === 'printers' && a.available[1] === 'waiting' && a.layout.own === false, 'ohne eigene Wahl: Drucker zuerst, dann „Wartet auf dich“');

  // ---- Permissions per role: same check as the page ----
  const w = (await call('GET', 'glance', undefined, 'w')).body, v = (await call('GET', 'glance', undefined, 'v')).body;
  ok(w.available.includes('what_costs') && !v.available.includes('what_costs'), 'Werkstatt sieht „Was kostet das?“, „Nur ansehen“ nicht (die Seite schreibt)');
  ok(v.available.length === GLANCE_TILES.length - 2 && v.tiles.low_spools && !('what_costs' in v.tiles) && !('waiting' in v.tiles),
    '„Nur ansehen“: alle lesbaren Kacheln, nichts zusätzlich');
  for (const tile of GLANCE_TILES) {
    ok(!allowed({ role: 'guest' }, tile.method || 'GET', [tile.area]), `Gast: Kachel ${tile.id} nie (Gäste haben in der App keine Route)`);
    ok(v.available.includes(tile.id) === allowed({ role: 'view' }, tile.method || 'GET', [tile.area]), `„Nur ansehen“: Kachel ${tile.id} folgt der Rechteprüfung der Seite`);
  }

  // ---- Function off: tile gone, also on the server ----
  await setFeatures(call, { queue: false, humidity: false });
  const off = (await call('GET', 'glance')).body;
  ok(!off.available.includes('queue') && !('queue' in off.tiles) && !off.available.includes('humidity') && !('humidity' in off.tiles),
    'Funktion aus: Warteschlange und Trockenbox fehlen');
  ok(!off.available.includes('next_print'), 'Warteschlange aus: auch „Nächster Druck“ fehlt');
  ok(off.available.includes('low_spools') && off.tiles.queue === undefined, 'andere Kacheln bleiben');
  await setFeatures(call, { queue: true, humidity: true });

  // ---- save order and selection, per user ----
  const flipped = [...a.available].reverse();
  const saved = await call('PUT', 'glance/layout', { order: flipped, hidden: ['stock_total'] });
  ok(saved.status === 200 && JSON.stringify(saved.body.order) === JSON.stringify(flipped) && saved.body.hidden[0] === 'stock_total' && saved.body.own === true,
    'Admin: Reihenfolge und Versteckt gespeichert');
  const again = (await call('GET', 'glance')).body;
  ok(JSON.stringify(again.layout.order) === JSON.stringify(flipped) && !('stock_total' in again.tiles) && again.tiles.last_print,
    'Admin: Reihenfolge gilt beim nächsten Laden, versteckte Kachel wird nicht geladen');
  const wAgain = (await call('GET', 'glance', undefined, 'w')).body;
  ok(JSON.stringify(wAgain.layout.order) === JSON.stringify(w.available) && 'stock_total' in wAgain.tiles, 'Werkstatt-Konto bleibt unberührt (Wahl gilt je Benutzer)');
  ok((await call('PUT', 'glance/layout', { order: ['nope'], hidden: [] })).status === 400, 'unbekannte Kachel → 400');
  ok((await call('PUT', 'glance/layout', { order: 'x' })).status === 400, 'Reihenfolge keine Liste → 400');
  ok((await call('PUT', 'glance/layout', { order: ['what_costs'], hidden: [] }, 'v')).status === 400, '„Nur ansehen“ kann keine Kachel wählen, die sie nicht sehen darf → 400');
  const vSave = await call('PUT', 'glance/layout', { order: ['last_print'], hidden: ['low_spools'] }, 'v');
  ok(vSave.status === 200 && vSave.body.order[0] === 'last_print', '„Nur ansehen“ darf die eigene Reihenfolge speichern');
  ok(!(await call('GET', 'glance', undefined, 'v')).body.layout.order.includes('what_costs'), 'gespeicherte Wahl bringt keine verbotene Kachel zurück');
  ok((await call('POST', 'glance/layout', { order: [] })).status !== 200, 'POST auf die Auswahl geht nicht');
  const st = (await call('GET', 'settings')).body;
  ok(!('glance_layout' in st) && !('chart_types' in st), 'die Wahl steht nicht in GET settings');
  await setFeatures(call, { queue: false });
  ok(!(await call('GET', 'glance')).body.layout.order.includes('queue'), 'gespeicherte Reihenfolge nennt eine abgeschaltete Kachel: sie wird ausgeblendet');
  await setFeatures(call, { overview: false });
  ok((await call('GET', 'glance')).status === 404 && (await call('PUT', 'glance/layout', { order: [] })).status === 404, 'Funktion „Auf einen Blick“ aus: 404');
  await setFeatures(call, { overview: true, queue: true });

  // ---- chart type per user ----
  ok(JSON.stringify((await call('GET', 'comfort/charttypes')).body.types) === '{}', 'Diagrammart: anfangs nichts gewählt');
  const put = await call('PUT', 'comfort/charttypes', { chart: 'spend_period', type: 'line' });
  ok(put.status === 200 && put.body.types.spend_period === 'line', 'Diagrammart „Linie“ gespeichert');
  ok((await call('GET', 'comfort/charttypes')).body.types.spend_period === 'line', 'Diagrammart bleibt beim Neuladen');
  ok(JSON.stringify((await call('GET', 'comfort/charttypes', undefined, 'w')).body.types) === '{}', 'anderes Konto sieht die Wahl nicht');
  ok((await call('PUT', 'comfort/charttypes', { chart: 'spend_period', type: 'pie3d' })).status === 400, 'unbekannte Art → 400');
  ok((await call('PUT', 'comfort/charttypes', { chart: '../x', type: 'bar' })).status === 400, 'ungültiger Diagrammname → 400');
  ok((await call('PUT', 'comfort/charttypes', { chart: 'usage_material', type: 'pie' }, 'v')).status === 200, '„Nur ansehen“ darf die eigene Diagrammart wählen');
  ok((await call('GET', 'comfort/charttypes')).body.types.usage_material === undefined, 'die Wahl von „Nur ansehen“ landet nicht beim Admin');
  ok((await call('PUT', 'comfort/charttypes', { chart: 'spend_period', type: '' })).body.types.spend_period === undefined, 'leere Art löscht die Wahl');

  // ---- an opened spool without a remainder: named at both stock tiles, from the server to the drawn tile ----
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Grün', weight_g: 1000, status: 'opened' });
  const tiles = (await call('GET', 'glance', undefined, 'w')).body.tiles; // the admin has hidden the stock tile
  ok(tiles.stock_total.unknown === 1 && tiles.stock_total.rest_g === 1040 && tiles.low_spools.unknown === 1, `ohne Rest gezählt: ${JSON.stringify(tiles.stock_total)}`);
  const page = loadScripts(['glance.js'], { ROUTES: {}, esc: (t) => t, plural: (n, one, many) => (n === 1 ? one : many), fmtNum: String, fmtWeight: String, fmtEur: String,
    dot: () => '' });
  const drawn = vm.runInContext('GLANCE_BODY', page);
  ok(drawn.stock_total(tiles.stock_total).includes('1 Rolle ohne eingetragenen Rest, beim Rest nicht mitgerechnet.'), 'Kachel Lager nennt die Rolle ohne Rest');
  ok(drawn.low_spools(tiles.low_spools).includes('1 Rolle ohne eingetragenen Rest, hier nicht geprüft.'), 'Kachel „fast leer“ nennt sie auch');
  ok(drawn.low_spools({ count: 0, items: [], limit: 100, unknown: 0 }) === '<div class="small good-txt">✓ Keine Rolle unter 100 g</div>', 'ohne solche Rolle: wie bisher');
} finally {
  if (db) db.close();
  await S.stop();
}
