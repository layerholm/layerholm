// Settings of review run 17 over the API: address of the app, impossible times of day, MQTT port 0, broken mail files.
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'secret-pass-1' });
await setFeatures(call, { order_mail: true, homeassistant: true });
/** @returns {Promise<number>} status */
const status = async (method, path, body) => (await call(method, path, body)).status;

for (const value of ['192.168.1.50:3000', 'javascript:alert(1)', 'http://a:b@192.168.1.50']) {
  ok(await status('PUT', 'notify/config', { app_url: value }) === 400, `Adresse der App ${value}: abgelehnt`);
}
ok(await status('PUT', 'notify/config', { app_url: 'http://192.168.1.50:3000/' }) === 200, 'Adresse der App mit http: gespeichert');
ok((await call('GET', 'notify/config')).body.app_url === 'http://192.168.1.50:3000', 'Adresse der App steht da');

for (const value of ['99:99-99:99', '99:00-77:77', '24:00-07:00']) {
  ok(await status('PUT', 'settings', { pv_window: value }) === 400, `PV-Fenster ${value}: abgelehnt`);
  ok(await status('PUT', 'settings', { quiet_hours: { all: value } }) === 400, `Ruhezeit ${value}: abgelehnt`);
}
ok(await status('PUT', 'settings', { pv_window: '10:00-16:00', quiet_hours: { all: '22:00-24:00, 0:00-7:30' } }) === 200, 'echte Uhrzeiten: gespeichert');

ok(await status('PUT', 'homeassistant', { host: '127.0.0.1', port: 0 }) === 400, 'MQTT-Port 0: abgelehnt');
ok(await status('PUT', 'homeassistant', { host: '127.0.0.1', port: 1884 }) === 200, 'MQTT-Port 1884: gespeichert');

const head = Buffer.from('d0cf11e0a1b11ae1', 'hex');
for (const file of [head, Buffer.concat([head, Buffer.alloc(600, 1)])]) {
  const res = await call('POST', 'ai/jobs', { name: 'broken.msg', file_b64: file.toString('base64') });
  ok(res.status === 422 && /^Datei nicht lesbar\. Sie ist beschädigt/.test(res.body.error), `kaputte .msg: deutscher Satz (${res.status} ${res.body.error})`);
}
await s.stop();
