// The emergency stop cuts the power whatever the printer does: the rules that keep a hot or printing printer on (idle switch-off, socket
// button) must not hold it back. Klipper printer and Tasmota socket are stand-ins, no real devices.
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';
import { startFakeTasmota } from './fake-tasmota.mjs';

const { plug, address, srv: socket } = await startFakeTasmota();
const klipper = await startFakeMoonraker('hot');
klipper.nozzle = 240;
const s = await startServer();
const call = client(s.H);

try {
  await call('POST', 'auth/setup', { name: 'test', password: 'secret-123456' });
  await setFeatures(call, { emergency_stop: true, power_button: true, power_meter: true });
  const { id } = await addFakePrinter(call, 'Klipper', klipper);
  await call('PUT', 'power/config', { strips: address, map: { [`${address}#0`]: `printer:${id}` } });
  for (const [what, progress, reason] of [['a hot nozzle', null, /erst abkühlen/], ['a running print', 0.4, /druckt/]]) {
    klipper.progress = /** @type {any} */ (progress);
    plug.on = true;
    /** The socket button refuses with the expected reason. @returns {Promise<boolean>} */
    const refused = async () => reason.test(JSON.stringify((await call('POST', 'printer/power', { on: false, id })).body));
    ok(await waitUntil(refused, 30000) && plug.on, `${what}: the socket button leaves the power on`);
    const stop = await call('POST', 'safety/emergency-stop');
    ok(stop.status === 200 && stop.body.off === 1 && !stop.body.failed.length && !plug.on, `${what}: the emergency stop cuts the power (${JSON.stringify(stop.body)})`);
  }
} catch (e) { console.log('ERROR', e.message); process.exitCode = 1; } finally {
  socket.close(); klipper.srv.close(); await s.stop();
}
