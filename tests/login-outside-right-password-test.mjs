// Sign-in from outside with the right password but without two-factor (audit run 13, s13a-3): the answer tells the owner what is
// missing, so it also tells a stranger that the password was right. The attempt therefore counts like a wrong one (guessing gets no
// cheaper) and leaves a line in the log. It locks out nothing that a wrong password would not lock out too.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, ok } from './helpers.mjs';

const PASSWORD = 'secret-123456';
const s = await startServer();
try {
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'Chefin', password: PASSWORD });
  await call('POST', 'users', { name: 'worker', password: PASSWORD, role: 'workshop' });
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('external_access', ?)").run(JSON.stringify({ enabled: true, proxies: [] }));
  db.close();

  /** Sign in as a browser outside (documentation address) or at home. */
  const signIn = async (password, address, name = 'Chefin') => {
    const outside = address ? { 'x-forwarded-for': address, 'x-forwarded-proto': 'https' } : {};
    const answer = await fetch(`${s.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', ...outside },
      body: JSON.stringify({ name, password }) });
    return { status: answer.status, text: await answer.text() };
  };

  const first = await signIn(PASSWORD, '203.0.113.50');
  ok(first.status === 401 && first.text.includes('Zwei-Faktor'), `the owner still learns what is missing (${first.status} ${first.text})`);
  ok(/richtiges Passwort für „Chefin“ von 203\.0\.113\.\S+ \(von außen\) abgelehnt/.test(s.log()), 'the log names account and address of the hit');
  ok(!s.log().includes(PASSWORD), 'the password is not in the log');
  let tries = 1, blocked = false;
  while (tries < 30 && !blocked) { blocked = (await signIn(PASSWORD, '203.0.113.50')).status === 429; tries++; }
  ok(blocked, `the right password counts for the throttle: blocked after ${tries} tries`);
  ok((await signIn('wrong-wrong-12', '203.0.113.50')).status === 429, 'the blocked address gets no further answer about a password');
  // the account is throttled for sign-ins from outside, exactly as after wrong passwords; another account and the home network are not
  const other = await signIn(PASSWORD, '203.0.113.51', 'worker');
  ok(other.status === 401 && other.text.includes('Zwei-Faktor'), `another account is not locked out (${other.status})`);
  ok((await signIn(PASSWORD, null)).status === 200, 'at home the owner still signs in');
} finally {
  await s.stop();
}
