// A large AMS from the trash keeps the rule of a new one: only on its model, one per printer, with the same message.
// Run: node tests/ams-trash-model-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
/** Set the model of the printer. @param {string} m */
const model = async (m) => (await api('PUT', 'printer/config', { id: 1, iface: 'bambu', model: m })).status;
/** Put a removed unit back. @param {string} name @returns {Promise<{ status: number, body: any }>} */
async function back(name) {
  const entry = (await api('GET', 'trash')).body.find((t) => t.kind === 'ams_units' && t.label === name);
  return api('POST', `trash/${entry.id}/restore`);
}
try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  ok((await model('P3C')) === 200, 'Drucker ist ein P3C');
  await api('POST', 'ams_units', { name: 'AMS 3P', type: 'AMS 3P', printer_id: 1 });
  ok((await model('H3C')) === 200, 'auf H3C gestellt, das 3P liegt im Papierkorb');
  const wrong = await back('AMS 3P');
  ok(wrong.status === 400 && wrong.body.error === 'AMS 3P passt nur zum P3C.', `falsches Modell (${wrong.status} ${JSON.stringify(wrong.body)})`);
  await model('P3C');
  const next = await api('POST', 'ams_units', { name: 'AMS 3P neu', type: 'AMS 3P', printer_id: 1 });
  const second = await back('AMS 3P');
  ok(second.status === 400 && /schon ein großes AMS/.test(second.body.error), `nur eines je Drucker (${second.status} ${JSON.stringify(second.body)})`);
  await api('DELETE', `ams_units/${next.body.id}`);
  ok((await back('AMS 3P')).status === 200 && (await api('GET', 'ams_units')).body.length === 1, 'am passenden Modell kommt es zurück');
} finally {
  await S.stop();
}
