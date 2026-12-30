// A fresh app with an admin and the monthly report switched on, for tests that read the same figures from several pages.
import assert from 'node:assert/strict';
import { client, startServer, setFeatures } from '../helpers.mjs';

/** A fresh app with an admin; `must` fails on an error answer. @returns {Promise<any>} */
export async function reviewApp() {
  const app = await startServer({});
  const call = client(app.H);
  /** @param {string} method @param {string} route @param {any} [body] */
  const must = async (method, route, body) => {
    const answer = await call(method, route, body);
    assert.ok(answer.status < 300, `${method} ${route}: ${answer.status} ${answer.text}`);
    return answer.body;
  };
  await must('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { monthly_report: true });
  return { app, must, call };
}
