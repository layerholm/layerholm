// A socket that does not answer: saving keeps its device, the emergency stop names every printer that is not off, and switching
// says what is wrong instead of "internal error". Tasmota sockets and Klipper printers are stand-ins, no real devices.
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';
import { startFakeTasmota } from './fake-tasmota.mjs';

const a = await startFakeTasmota(), b = await startFakeTasmota(), c = await startFakeTasmota();
const moon = await startFakeMoonraker('second');
const s = await startServer();
const call = client(s.H);
const strips = `${a.address}\n${b.address}`;
/** Key of its only socket. @param {{ address: string }} plug @returns {string} */
const at = (plug) => `${plug.address}#0`;
/** Stored assignment. @returns {Promise<Record<string, string>>} */
const stored = async () => (await call('GET', 'power/config')).body.map;
/** Save the settings with these fields. @param {Record<string, string>} map @param {string} [list] @returns {Promise<any>} */
const save = (map, list = strips) => call('PUT', 'power/config', { strips: list, map });

try {
  await call('POST', 'auth/setup', { name: 'test', password: 'secret-123456' });
  await setFeatures(call, { emergency_stop: true, power_button: true, power_meter: true, dryer: true });
  const one = (await call('GET', 'printers')).body[0].id;
  const two = (await addFakePrinter(call, 'Zwei', moon)).id;
  await save({ [at(a)]: `printer:${one}`, [at(b)]: `printer:${two}` });
  b.plug.dead = true;

  await save({}); // a page from before the update: it sends no empty and no silent field
  ok((await stored())[at(b)] === `printer:${two}`, 'a field that is not sent keeps its printer');
  await save({ [at(a)]: `printer:${two}` });
  ok((await stored())[at(a)] === `printer:${two}` && !(await stored())[at(b)], 'one printer, one socket: it leaves the silent one');
  await save({ [at(a)]: `printer:${one}`, [at(b)]: `printer:${two}` });
  await save({ [at(b)]: '' });
  ok(!(await stored())[at(b)] && (await stored())[at(a)] === `printer:${one}`, 'an empty field clears exactly that socket');
  await save({ [at(b)]: `printer:${two}` });
  await save({}, a.address);
  ok(Object.keys(await stored()).join() === at(a), 'a removed strip loses its entries');
  await save({ [at(b)]: `printer:${two}` });

  const off = await call('POST', 'printer/power', { on: false, id: two, anyway: true });
  ok(off.status === 409 && /Tasmota .*nicht erreichbar/.test(off.body.error), `socket button: the reason, no 500 (${off.status} ${off.body.error})`);
  const stop = (await call('POST', 'safety/emergency-stop')).body;
  ok(stop.off === 1 && stop.failed.length === 1 && stop.unswitched.join() === 'Zwei (Steckdose hat nicht geschaltet)', `stop names printer 2 (${JSON.stringify(stop)})`);
  await save({ [at(b)]: '' });
  const bare = (await call('POST', 'safety/emergency-stop')).body;
  ok(!bare.failed.length && bare.unswitched.join() === 'Zwei (keine Steckdose zugeordnet)', `stop names the printer without socket (${JSON.stringify(bare)})`);

  c.plug.dead = true;
  await save({ [at(c)]: 'dryer' }, `${strips}\n${c.address}`);
  const start = await call('POST', 'safety/dryer', { hours: 1 });
  ok(start.status === 409 && /nicht erreichbar/.test(start.body.error), `dryer start: the reason (${start.status} ${start.body.error})`);
  c.plug.dead = false;
  ok((await call('POST', 'safety/dryer', { hours: 1 })).status === 200, 'dryer starts once the socket answers');
  c.plug.dead = true;
  const stopped = await call('POST', 'safety/dryer/stop');
  ok(stopped.status === 409 && /nicht erreichbar/.test(stopped.body.error), `dryer stop: the reason (${stopped.status} ${stopped.body.error})`);
  b.plug.dead = false;
  await save({ [at(b)]: `printer:${two}` }, `${strips}\n${c.address}`);
  c.plug.dead = false;
  const all = (await call('POST', 'safety/emergency-stop')).body;
  ok(all.off === 3 && !all.failed.length && !all.unswitched.length, `all sockets answer: nothing left (${JSON.stringify(all)})`);
} catch (e) { ok(false, `error: ${e.stack}`); } finally {
  for (const x of [a, b, c, moon]) x.srv.close();
  await s.stop();
}
