// "Werkstatt" switches power and printers only as far as the app offers it a control (audit run 13, s13a-4): the idle switch-off and the
// socket switch without a button are for the admin, everything with a button on the printer, AMS, queue and drying pages stays.
import { startServer, client, setFeatures, ok } from './helpers.mjs';

const PASSWORD = 'secret-123456';
const s = await startServer();
try {
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'Chefin', password: PASSWORD }, 'admin');
  await setFeatures(call, { control: true, emergency_stop: true, power_button: true, drying: true }, 'admin');
  await call('POST', 'users', { name: 'worker', password: PASSWORD, role: 'workshop' }, 'admin');
  await call('POST', 'auth/login', { name: 'worker', password: PASSWORD }, 'w');

  const before = JSON.stringify((await call('GET', 'idle', undefined, 'admin')).body);
  for (const [method, route, body] of [['PUT', 'idle', { min: 10, off_min: 10, off: true }], ['POST', 'printer/power', { on: true, id: 1 }]]) {
    const answer = await call(method, route, body, 'w');
    ok(answer.status === 403, `workshop: ${method} ${route} is refused (${answer.status})`);
  }
  ok(JSON.stringify((await call('GET', 'idle', undefined, 'admin')).body) === before, 'the idle settings stay as they were');
  ok((await call('PUT', 'idle', { min: 45 }, 'admin')).status === 200, 'the admin still sets the idle times');
  ok((await call('POST', 'printer/power', { on: true, id: 1 }, 'admin')).status !== 403, 'the admin is not refused the socket switch');
  // counter-check: what the app offers workshop accounts a button for is not refused for its role (other answers are fine without devices)
  for (const route of ['printer/control', 'printer/ams-slot', 'printer/lock', 'safety/emergency-stop', 'safety/dryer', 'safety/dryer/stop', 'planned/1/send']) {
    const answer = await call('POST', route, {}, 'w');
    ok(!(answer.status === 403 && /Admin|Berechtigung|Rolle|darf/.test(JSON.stringify(answer.body))),
      `workshop keeps ${route} (${answer.status} ${JSON.stringify(answer.body).slice(0, 60)})`);
  }
} finally {
  await s.stop();
}
