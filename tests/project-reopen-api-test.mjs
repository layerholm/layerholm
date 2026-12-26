// Audit run 19 (p19l): an API key changes "Fertig bis" of a project on an app that never had a gateway (no gateway_* columns: was a 500),
// and a project moved back out of "Abgeholt / verschickt" is open again, whether the board or the project window moves it.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), call = client(S.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { board: true, customers: true, api_keys: true });
  const id = (await call('POST', 'projects', { name: 'Halter' })).body.id;
  const key = (await call('POST', 'interface/keys', { name: 'calendar', rights: 'write' })).body.key;
  const answer = await fetch(`${S.H}/api/projects/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ due_date: '2027-01-15' }) });
  ok(answer.status === 200, `an API key sets "Fertig bis" without a gateway (${answer.status} ${(await answer.text()).slice(0, 120)})`);

  /** The project as it is stored. @returns {Promise<any>} */
  const project = async () => (await call('GET', `projects/${id}`)).body;
  /** Send a change like the board or the window does. @param {object} body */
  const put = (body) => call('PUT', `projects/${id}`, body);
  await put({ stage: 'delivered', closed: true });
  await put({ notes: 'x' });
  ok(!!(await project()).closed, 'another change leaves a delivered project closed');
  await put({ stage: 'finished' });
  let now = await project();
  ok(!now.closed && now.stage === 'finished', `moved back from "Abgeholt / verschickt": open again (closed ${now.closed})`);
  await put({ stage: 'delivered', closed: true });
  await put({ stage: 'finished', closed: true });
  ok(!!(await project()).closed, 'a "closed" sent along decides itself');
  await put({ stage: 'request' });
  ok(!!(await project()).closed, 'closed by hand before delivery: another stage does not reopen it');
  await put({ closed: false, stage: '' });
  await put({ closed: true });
  await put({ stage: 'finished' });
  now = await project();
  ok(!now.closed, `closed without a stage (shown as delivered), moved on the board: open (closed ${now.closed})`);
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
