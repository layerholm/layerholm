// Status light (WLED, feature status_light): off by default and sends nothing; the address is checked (home network only, expected port);
// admin only; the test colour reaches a fake lamp; printer states become colours; a lamp that is down does not break the app.
import crypto from 'node:crypto';
import { loginTestAccounts } from './roles-fixture.mjs';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { startFakeWled, colorOf } from './fake-wled.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';

const lamp = await startFakeWled();
const printer = await startFakeMoonraker('P');
const S = await startServer({ keepData: false, env: { LAYERHOLM_SCAN_PORTS: String(lamp.port) } });
const call = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Last colour the lamp got. @returns {string} */
const last = () => colorOf(lamp.got[lamp.got.length - 1]);
/** Wait until the lamp shows a colour (the timer runs every 5 seconds). @param {string} want @returns {Promise<boolean>} */
const lampShows = (want) => waitUntil(() => last() === want, 20000, 200);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await loginTestAccounts(call, PW);
  const printerRow = await addFakePrinter(call, 'Voron', printer);
  const host = `127.0.0.1:${lamp.port}`;

  // default: off, nothing is saved or sent
  ok((await call('GET', 'statuslight/config')).body.on === false, 'off by default');
  ok((await call('PUT', 'statuslight/config', { host })).status === 400, 'feature off: saving the address is refused');
  ok((await call('POST', 'statuslight/test', {})).status === 400, 'feature off: the test is refused');
  await setFeatures(call, { status_light: true });
  printer.progress = 0.3;
  await new Promise((resolve) => setTimeout(resolve, 7000)); // longer than one round of the light (5 s), which shows nowhere without an address
  ok(lamp.got.length === 0, 'feature on but no address: the lamp gets nothing');

  // roles
  ok((await call('PUT', 'statuslight/config', { host }, 'v')).status === 403, 'view-only role cannot save the address');
  ok((await call('PUT', 'statuslight/config', { host }, 'w')).status === 403, 'workshop role cannot save the address');
  ok((await call('POST', 'statuslight/test', {}, 'w')).status === 403, 'workshop role cannot send a test');
  ok((await call('GET', 'statuslight/config', undefined, 'v')).status === 200, 'view-only role can read the state');

  // the address is checked
  const refused = [['8.8.8.8', 'public address'], [`127.0.0.1:${lamp.port + 1}`, 'unexpected port'], ['not an address', 'no address'],
    ['nonexistent-host.invalid', 'unresolvable name']];
  for (const [bad, why] of refused) {
    ok((await call('PUT', 'statuslight/config', { host: bad })).status === 400, `${why} refused`);
  }
  ok(lamp.got.length === 0, 'refused addresses sent nothing');

  // save, test colour, then printer states
  ok((await call('PUT', 'statuslight/config', { host })).status === 200, 'address saved');
  ok((await call('POST', 'statuslight/test', {})).status === 200 && last() === '255,255,255', 'the test colour (white) reaches the lamp');
  ok(await lampShows('0,0,255'), 'a printing printer turns the lamp blue');
  printer.progress = null; printer.state = 'error';
  ok(await lampShows('255,0,0'), 'a failed printer turns the lamp red');
  printer.state = 'complete';
  ok(await lampShows('0,255,0'), 'a finished print turns the lamp green');
  const log = JSON.stringify((await call('GET', 'log?limit=200')).body);
  ok(/Statuslicht/.test(log) && /Adresse der Lampe gespeichert/.test(log), 'the log names the address and the colours');

  // lamp down: the app keeps running and reports it
  await new Promise((resolve) => lamp.srv.close(resolve));
  printer.state = ''; printer.progress = 0.5;
  ok(await waitUntil(async () => !!(await call('GET', 'statuslight/config')).body.error, 20000, 300), 'lamp down: the error is shown');
  ok((await call('GET', 'printers')).status === 200, 'lamp down: the app still answers');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'no programming errors in the log');
  ok(printerRow.id > 0, 'printer exists');
} catch (e) { ok(false, e.stack); }
await S.stop();
printer.srv.close();
lamp.srv.close();
