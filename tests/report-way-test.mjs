// How an account reports problems (GET/PUT comfort/report-way) and where the project mail address comes from. Without an address there is no way by
// e-mail. Every account keeps its own choice, "view only" and API keys cannot set one, the settings answer does not carry other people's choices.
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { projectMail, projectPage } from '../layerholm/lib/core/project-contact.js';

const PASSWORD = 'report-way-1234';
ok(projectMail({ bugs: { email: '' } }, undefined) === null && projectMail({}, undefined) === null, 'no address in package.json: none');
ok(projectMail({ bugs: { email: 'reports@example.org' } }, undefined) === 'reports@example.org', 'address from package.json');
ok(projectMail({ bugs: { email: 'reports@example.org' } }, 'other@example.org') === 'other@example.org', 'the environment variable goes first');
ok(projectMail({}, 'a@example.org?bcc=x@example.org') === null && projectMail({}, 'no address') === null, 'nothing that could add headers to the link');
ok(projectPage({ repository: { url: 'git+https://github.com/a/b.git' } }, undefined) === 'https://github.com/a/b', 'project page from package.json');
ok(projectPage({ repository: 'https://example.org/a/b' }, undefined) === null, 'only GitHub');

/** Admin, workshop and view-only account of one server. @param {Awaited<ReturnType<typeof startServer>>} s */
async function accounts(s) {
  const admin = client(s.H);
  await admin('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
  const others = [];
  for (const userRole of ['workshop', 'view']) {
    await admin('POST', 'users', { name: userRole, password: PASSWORD, role: userRole });
    const call = client(s.H);
    await call('POST', 'auth/login', { name: userRole, password: PASSWORD });
    others.push(call);
  }
  return { admin, workshop: others[0], view: others[1] };
}

const bare = await startServer({ env: { LAYERHOLM_REPORT_MAIL: 'off' } });
try {
  const { admin } = await accounts(bare);
  const got = (await admin.plain('GET', 'comfort/report-way')).body;
  ok(got.way === 'ask' && got.mail === null, `without an address there is no mail (${JSON.stringify(got)})`);
  ok((await admin.plain('PUT', 'comfort/report-way', { way: 'mail' })).status === 400, 'mail cannot be chosen without an address');
  ok((await admin.plain('PUT', 'comfort/report-way', { way: 'github' })).status === 200, 'GitHub can');
} finally { await bare.stop(); }

const plain = await startServer();
try {
  const { admin } = await accounts(plain);
  ok((await admin.plain('GET', 'comfort/report-way')).body.mail === 'layerholm@gmail.com', 'the address of the project is in the package');
} finally { await plain.stop(); }

const S = await startServer({ env: { LAYERHOLM_REPORT_MAIL: 'reports@example.org' } });
try {
  const { admin, workshop, view } = await accounts(S);
  const first = (await workshop.plain('GET', 'comfort/report-way')).body;
  ok(first.way === 'ask' && first.mail === 'reports@example.org', 'asks at first and names the address');
  ok((await workshop.plain('PUT', 'comfort/report-way', { way: 'mail' })).status === 200, 'the workshop keeps its own choice');
  ok((await workshop.plain('GET', 'comfort/report-way')).body.way === 'mail', 'remembered');
  ok((await admin.plain('GET', 'comfort/report-way')).body.way === 'ask', 'other accounts are not touched');
  ok((await workshop.plain('PUT', 'comfort/report-way', { way: 'fax' })).status === 400, 'unknown way');
  ok((await view.plain('PUT', 'comfort/report-way', { way: 'github' })).status === 403, 'view only reports nothing and sets nothing');
  await admin.plain('PUT', 'comfort/report-way', { way: 'github' });
  ok(!('report_ways' in (await workshop.plain('GET', 'settings')).body), 'the choices of all accounts stay on the server');
  await workshop.plain('PUT', 'comfort/report-way', { way: 'ask' });
  ok((await workshop.plain('GET', 'comfort/report-way')).body.way === 'ask', 'back to asking');
  await workshop.plain('PUT', 'comfort/report-way', { way: 'mail' });
  await setFeatures(admin, { api_keys: true });
  const made = await admin.plain('POST', 'interface/keys', { name: 'script', rights: 'write' });
  const byKey = await fetch(`${S.B}comfort/report-way`, { method: 'PUT', headers: { authorization: `Bearer ${made.body.key}`, 'content-type': 'application/json' },
    body: '{"way":"github"}' });
  ok(!!made.body.key && byKey.status === 403, `an API key sets no choice (${made.status}, ${byKey.status})`);

  // the address goes away ("off" is no address) and comes back: a remembered e-mail is forgotten, the window asks again
  const without = await S.restartServer({ LAYERHOLM_REPORT_MAIL: 'off' });
  const gone = client(without.H);
  await gone('POST', 'auth/login', { name: 'workshop', password: PASSWORD });
  const lost = (await gone.plain('GET', 'comfort/report-way')).body;
  ok(lost.way === 'ask' && lost.mail === null, `without the address nothing is left of the choice (${JSON.stringify(lost)})`);
  const back = await without.restartServer({ LAYERHOLM_REPORT_MAIL: 'reports@example.org' });
  const again = client(back.H);
  await again('POST', 'auth/login', { name: 'workshop', password: PASSWORD });
  ok((await again.plain('GET', 'comfort/report-way')).body.way === 'ask', 'with the address again it asks again');
  await back.stop();
} catch (e) { await S.stop(); throw e; }
