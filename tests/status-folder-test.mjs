// p14c question 3: the folder of the data on the computer is shown on the status page to admins only.
import crypto from 'node:crypto';
import path from 'node:path';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), call = client(S.H);
try {
  const password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password });
  await setFeatures(call, { library: true });
  for (const userRole of ['view', 'workshop']) {
    await call('POST', 'users', { name: userRole, password, role: userRole });
    await call('POST', 'auth/login', { name: userRole, password }, userRole);
  }
  const folder = path.basename(S.data), asText = async (who) => (await call('GET', 'status', undefined, who)).text;
  ok((await asText('a')).includes(folder), 'Admin sieht den Ordner');
  for (const userRole of ['view', 'workshop']) {
    const text = await asText(userRole);
    ok(text.includes('"drives"') && !text.includes(folder), `${userRole}: kein Ordner des Rechners (${text.slice(text.indexOf(folder) - 80, text.indexOf(folder) + 40)})`);
  }
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
