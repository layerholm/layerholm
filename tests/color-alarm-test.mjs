// Alarm by material and colour over all manufacturers: what counts (variants, goods on the way, shopping list), what does not (fibre filled, samples,
// lent spools), no second suggestion beside a minimum stock, and the entry in „Wartet auf dich“.
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { databaseOf } from './fresh-install.mjs';

const S = await startServer(), call = client(S.H), db = databaseOf(S);
/** Create a record. @param {string} table @param {Record<string, any>} body */
const make = async (table, body) => (await call('POST', table, body)).body;
/** A black spool with this remainder. @param {string} manufacturer @param {number} g @param {Record<string, any>} [more] */
const black = (manufacturer, g, more) => make('spools', { manufacturer, material: 'PLA', color: 'Schwarz', color_hex: '#000000', weight_g: 1000,
  status: 'opened', remaining_g: g, ...more });
/** The order suggestion. */
const items = async () => (await call('GET', 'order/suggest')).body.items;
/** Store the alarms. @param {Record<string, any>[]} list */
const alarms = (list) => call('PUT', 'settings', { color_alarms: list });
const ALARM = { material: 'PLA', color: 'Schwarz', unit: 'g', min: 500 };

/** What counts towards an alarm and what the list says. */
async function counting() {
  await black('Sunlu', 200);
  await black('eSun', 150, { material: 'PLA Matte' });
  await black('Extrudr', 900, { material: 'PLA CF' });
  await black('Creality', 900, { is_sample: 1 });
  await black('Prusament', 900, { lent_to: 'Kim' });
  ok((await items()).length === 0, 'without an alarm nothing is suggested');
  ok((await alarms([ALARM])).status === 200, 'alarm stored');
  const list = await items();
  ok(list.length === 1 && list[0].need === 1 && /unter 500 g, da sind 350 g/.test(list[0].reasons[0]), `short: ${list[0]?.reasons[0]}`);
  const waiting = (await call('GET', 'waiting')).body.items.find((i) => i.source === 'reorders');
  ok(waiting?.text.startsWith('PLA in Schwarz wird knapp (350 von 500 g). Bestell '), `waiting list: ${waiting?.text}`);
}

/** „PLA+“ and „PLA-HF“ are PLA, fibre filled stays out however it is written. */
async function spellings() {
  const plus = await black('Polymaker', 100, { material: 'PLA+' }), fast = await black('Polymaker', 30, { material: 'PLA-HF' });
  const fibre = await black('Polymaker', 900, { material: 'PLA-CF' }), other = await black('Polymaker', 900, { material: 'PLAX' });
  const list = await items();
  ok(/da sind 480 g/.test(list[0]?.reasons[0]), `spellings: ${list[0]?.reasons[0]}`);
  for (const s of [plus, fast, fibre, other]) db('DELETE FROM spools WHERE id = ?', s.id);
}

/** Goods on the way and on the shopping list cover the shortage. */
async function covered() {
  const entry = await make('shopping', { kind: 'spool', manufacturer: 'Sunlu', material: 'PLA', color: 'Schwarz', qty: 1 });
  ok((await items()).length === 0, 'a spool on the shopping list covers it');
  await call('DELETE', `shopping/${entry.id}`);
  db('INSERT INTO incoming (created_at, draft) VALUES (?, ?)', 'x', JSON.stringify({ items: [{ kind: 'spool', material: 'PLA', color: 'Schwarz', qty: 1 }] }));
  ok((await items()).length === 0, 'a spool on the way covers it');
  db('DELETE FROM incoming');
}

/** A minimum stock that already suggests buying: no second line. */
async function once() {
  await call('PUT', 'sorts', { manufacturer: 'Sunlu', material: 'PLA', color: 'Schwarz', min_stock: 3 });
  const list = await items();
  ok(list.length === 1 && /Mindestbestand 3/.test(list[0].reasons.join()), `the minimum stock alone: ${list.map((i) => i.reasons.join()).join(' / ')}`);
  const { key } = list[0];
  await call('POST', 'order/stopped', { key, stopped: true });
  const rest = await items();
  ok(rest.length === 1 && /Farb-Alarm/.test(rest[0].reasons.join()), `variety stopped, the colour still warns: ${rest.map((i) => i.reasons.join()).join(' / ')}`);
  await call('POST', 'order/stopped', { key, stopped: false });
  db('DELETE FROM sorts');
}

/** A variety nobody wants to buy again is named nowhere: the alarm takes another one, else only material and colour. */
async function stopped() {
  db('UPDATE spools SET purchase_date = ? WHERE manufacturer = ?', '2026-02-01', 'eSun');
  db('UPDATE spools SET purchase_date = ? WHERE manufacturer = ?', '2026-01-01', 'Sunlu');
  await alarms([ALARM]);
  /** Stop or suggest again. @param {string} key @param {boolean} [on] */
  const stop = (key, on = true) => call('POST', 'order/stopped', { key, stopped: on });
  /** The varieties listed as stopped. */
  const stoppedNow = async () => (await call('GET', 'order/suggest')).body.stopped.map((x) => `${x.manufacturer} ${x.material}`);
  const keys = [];
  for (let next = (await items())[0]; next?.manufacturer; next = (await items())[0]) {
    keys.push(next.key);
    ok((await stop(next.key)).status === 200, `stopped from the alarm: ${next.manufacturer} ${next.material}`);
    ok(!(await stoppedNow()).some((x) => x.startsWith('undefined')), 'listed by name');
  }
  const [rest] = await items();
  ok(keys.length >= 2 && rest?.material === 'PLA' && rest.color === 'Schwarz' && !rest.manufacturer && !rest.best, `only material and colour: ${JSON.stringify(rest)}`);
  const waiting = (await call('GET', 'waiting')).body.items.find((i) => i.source === 'reorders');
  ok(/Bestell PLA Schwarz nach/.test(waiting?.text), `waiting list names no stopped variety: ${waiting?.text}`);
  ok((await stoppedNow()).length === keys.length, 'each of them is listed as stopped');
  for (const key of keys) await stop(key, false);
  ok((await items())[0]?.manufacturer, 'suggested again');
  db("INSERT OR REPLACE INTO settings (key, value) VALUES ('order_stopped', ?)", JSON.stringify({ 'color:PLA|Schwarz': {} })); // an earlier version
  ok((await items()).length === 0, 'an alarm stopped earlier stays quiet');
  await stop('color:PLA|Schwarz', false);
}

/** The mark goes along when the colour is renamed or merged and when the spools get another manufacturer or material. */
async function renamed() {
  await call('PUT', 'sorts', { manufacturer: 'Geeetech', material: 'PLA', color: 'Rot', min_stock: 3 });
  const red = [];
  for (let i = 0; i < 2; i++) red.push(await make('spools', { manufacturer: 'Geeetech', material: 'PLA', color: 'Rot', weight_g: 1000, status: 'new' }));
  const key = (await items()).find((i) => i.manufacturer === 'Geeetech').key;
  await call('POST', 'order/stopped', { key, stopped: true });
  /** Is the variety of this name suggested? @param {string} manufacturer */
  const suggested = async (manufacturer) => (await items()).some((i) => i.manufacturer === manufacturer);
  await call('POST', 'sorts/rename', { manufacturer: 'Geeetech', material: 'PLA', color: 'Rot', new_color: 'Feuerrot' });
  ok(!(await suggested('Geeetech')), 'colour renamed: still stopped');
  ok((await call('GET', 'sorts')).body.find((s) => s.manufacturer === 'Geeetech')?.stopped === true, 'the stock page learns that it is stopped');
  for (const s of red) await call('PUT', `spools/${s.id}`, { manufacturer: 'Geeetech Pro', material: 'PLA+' });
  await call('PUT', 'sorts', { manufacturer: 'Geeetech Pro', material: 'PLA+', color: 'Feuerrot', min_stock: 3 });
  ok(!(await suggested('Geeetech Pro')), 'manufacturer and material renamed spool by spool: still stopped');
  const other = await make('spools', { manufacturer: 'Jayo', material: 'PLA', color: 'Rot', weight_g: 1000, status: 'new' });
  await make('spools', { manufacturer: 'Anycubic', material: 'PLA', color: 'Rot', weight_g: 1000, status: 'new' });
  await call('PUT', 'sorts', { manufacturer: 'Anycubic', material: 'PLA', color: 'Rot', min_stock: 3 });
  await call('PUT', 'sorts', { manufacturer: 'Jayo', material: 'PLA', color: 'Rot', min_stock: 3 });
  await call('POST', 'order/stopped', { key: (await items()).find((i) => i.manufacturer === 'Jayo').key, stopped: true });
  await call('PUT', `spools/${other.id}`, { manufacturer: 'Anycubic' });
  ok(await suggested('Anycubic'), 'a spool corrected into another variety does not stop that one');
  db("DELETE FROM spools WHERE manufacturer IN ('Geeetech Pro', 'Jayo', 'Anycubic')");
  db('DELETE FROM sorts');
  db("DELETE FROM settings WHERE key = 'order_stopped'");
}

/** Alarm in spools, broken input, and the switch. */
async function units() {
  await alarms([{ ...ALARM, unit: 'spools', min: 5 }]);
  const list = await items();
  ok(list[0]?.need === 3 && /da sind 2 Rollen/.test(list[0].reasons[0]), `in spools: ${list[0]?.need}, ${list[0]?.reasons[0]}`);
  for (const bad of [[{ ...ALARM, color: 'Sonnenuntergang' }], [{ ...ALARM, material: '' }], [{ ...ALARM, min: -1 }], 'x']) {
    ok((await alarms(bad)).status === 400, `refused: ${JSON.stringify(bad)}`);
  }
  await setFeatures(call, { shopping: false });
  ok(!(await call('GET', 'waiting')).body.items.some((i) => i.source === 'reorders'), 'shopping switched off: nothing waits');
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { waiting_list: true, lent: true, shopping: true });
  await counting();
  await spellings();
  await covered();
  await once();
  await stopped();
  await renamed();
  await units();
} finally {
  await S.stop();
}
