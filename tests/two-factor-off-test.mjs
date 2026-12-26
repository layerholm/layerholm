// Two-factor sign-in: new backup codes and switching it off need the password; afterwards the account signs in without a code.
// The emergency switch on the command line (node server.js --reset-2fa) does the same for every account.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { APP, ok, startServer, client, totp } from './helpers.mjs';

const app = await startServer({ keepData: true });
const call = client(app.H);
const PW = crypto.randomBytes(9).toString('hex');

/** Sign in without a code. @returns {Promise<number>} status */
const loginPlain = async () => (await call('POST', 'auth/login', { name: 'chef', password: PW }, 'x')).status;
/** Switch two-factor on for the signed-in admin. @returns {Promise<string[]>} backup codes */
async function twoFactorOn() {
  const setup = (await call('POST', 'auth/2fa/setup', {}, 'a')).body;
  const on = await call('POST', 'auth/2fa/enable', { password: PW, code: totp(setup.secret) }, 'a');
  ok(on.status === 200, `two-factor on (${on.status})`);
  return on.body.recovery;
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW }, 'a');
  const first = await twoFactorOn();
  ok(await loginPlain() === 401, 'with two-factor the password alone is refused');

  const wrong = await call('POST', 'auth/2fa/recovery', { password: 'wrong-wrong' }, 'a');
  ok(wrong.status >= 400 && !wrong.body.recovery, `new backup codes not without the password (${wrong.status})`);
  const fresh = (await call('POST', 'auth/2fa/recovery', { password: PW }, 'a')).body.recovery;
  ok(fresh?.length === first.length && !fresh.some((c) => first.includes(c)), 'new backup codes, none of the old ones');
  const old = await call('POST', 'auth/login', { name: 'chef', password: PW, code: first[0] }, 'y');
  const accepted = await call('POST', 'auth/login', { name: 'chef', password: PW, code: fresh[0] }, 'y');
  ok(old.status === 401 && accepted.status === 200, `old backup code refused, new one accepted (${old.status}/${accepted.status})`);

  const refused = await call('POST', 'auth/2fa/disable', { password: 'wrong-wrong' }, 'a');
  ok(refused.status >= 400 && await loginPlain() === 401, `not switched off with a wrong password (${refused.status})`);
  const off = await call('POST', 'auth/2fa/disable', { password: PW }, 'a');
  ok(off.status === 200 && await loginPlain() === 200, `switched off: sign-in without a code (${off.status})`);
  ok((await call('GET', 'auth/2fa', undefined, 'a')).body.on === false, 'state says off');
  ok((await call('POST', 'auth/2fa/recovery', { password: PW }, 'a')).status === 400, 'no backup codes while it is off');

  // emergency on the command line
  await twoFactorOn();
  ok(await loginPlain() === 401, 'two-factor on again');
  await app.srv.kill();
  const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(APP, 'server.js'), '--reset-2fa'],
    { env: { ...process.env, DATA_DIR: app.data, NO_BOT: '1' }, encoding: 'utf8', timeout: 60000 });
  ok(run.status === 0 && /abgeschaltet/.test(run.stdout), `--reset-2fa ends with a message (${run.status})`);
  const again = await startServer({ data: app.data });
  const after = await client(again.H)('POST', 'auth/login', { name: 'chef', password: PW }, 'x');
  ok(after.status === 200, `after --reset-2fa the password is enough (${after.status})`);
  await again.stop();
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await app.stop();
}
