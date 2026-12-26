// Window „Update verfügbar“ through the real server: stand-in for GitHub → check → data per account and role → „Später“,
// „Diese Version überspringen“ → restart → a newer release. Nothing goes to the internet.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { fakeGithub, programCopy, release, REPO } from './update-fake.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';

const BODY = '## Kurz gesagt\n- **Proben** mit 50 g\n- <script>alert(1)</script>Zweiter Punkt\n- [Link](https://evil.example/x) weg\n\n## Alles\n- später';
const fake = await fakeGithub(release('v2026.12.24', BODY));
const app = programCopy('2026-12-10 (abc1234)');
const env = { LAYERHOLM_UPDATE_URL: fake.url };
let S = await startServer({ dir: app, env });
const call = client(S.H);
/** A random password. */
const password = () => crypto.randomBytes(9).toString('hex');
try {
  const chef = password();
  await call('POST', 'auth/setup', { name: 'chef', password: chef });
  const others = [['bench', 'workshop'], ['viewer', 'view'], ['second', 'admin']];
  for (const [name, role] of others) {
    const pw = password();
    await call('POST', 'users', { name, password: pw, role });
    ok((await call('POST', 'auth/login', { name, password: pw }, role)).status === 200, `${role} angemeldet`);
  }
  ok((await call('GET', 'update')).body.available === false, 'vor der ersten Prüfung: nichts');
  ok(fake.requests.length === 0, 'kein Zeitgeber im Testserver, noch keine Anfrage');

  const checked = (await call('POST', 'update/check')).body;
  ok(fake.requests.length === 1 && checked.checked === true, '„Jetzt prüfen“ fragt die Attrappe einmal');
  const allowed = ['accept', 'accept-encoding', 'accept-language', 'connection', 'host', 'sec-fetch-mode', 'user-agent'];
  const sent = fake.requests[0];
  ok(sent.method === 'GET' && Object.keys(sent.headers).every((h) => allowed.includes(h)) && !JSON.stringify(sent).includes('abc1234'),
    `die Anfrage enthält nur die üblichen Kopfzeilen: ${Object.keys(sent.headers).join(', ')}`);
  ok(checked.show && checked.tag === 'v2026.12.24' && checked.current === '2026-12-10 (abc1234)' && checked.date === '2026-12-24', 'neue und laufende Version, Datum');
  ok(JSON.stringify(checked.notes) === JSON.stringify(['**Proben** mit 50 g', 'alert(1)Zweiter Punkt', 'Link weg']), `Neuerungen gereinigt: ${JSON.stringify(checked.notes)}`);
  ok(checked.url === `${REPO}/releases/tag/v2026.12.24` && ['linux', 'linux-manual', 'windows-folder', 'docker', 'ha'].includes(checked.install.kind),
    `Verweis und Installationsart (${checked.install.kind})`);
  ok(checked.printing === false, 'kein Druck läuft');

  for (const who of ['workshop', 'view']) {
    for (const [m, p] of [['GET', 'update'], ['POST', 'update/check'], ['POST', 'update/later'], ['POST', 'update/skip']]) {
      const r = await call(m, p, m === 'POST' ? {} : undefined, who);
      ok(r.status === 403, `${who}: ${m} ${p} gesperrt (${r.status})`);
    }
  }
  const out = await call('GET', 'update', undefined, 'niemand');
  ok(out.status === 401, `ohne Anmeldung gesperrt (${out.status})`);
  ok(fake.requests.length === 1, 'gesperrte Aufrufe fragen GitHub nicht');

  ok((await call('POST', 'update/later')).body.show === false, '„Später“: heute nicht mehr');
  ok((await call('GET', 'update', undefined, 'admin')).body.show === true, 'der zweite Admin sieht es noch');
  S = await S.restartServer();
  ok((await call('GET', 'update')).body.show === false, 'nach dem Neustart gemerkt');
  ok((await call('POST', 'update/skip', { tag: 'v2026.12.24' }, 'admin')).body.show === false, '„Diese Version überspringen“');
  const status = (await call('GET', 'status')).body.updates;
  ok(status.available === true && /v2026\.12\.24/.test(status.text), 'unter Status weiter sichtbar');

  fake.answer = release('v2026.12.24-2', '- Nachschlag');
  await call('POST', 'update/check');
  const next = (await call('GET', 'update', undefined, 'admin')).body;
  ok(next.show === true && next.tag === 'v2026.12.24-2', 'zweites Release des Tages meldet sich trotz Überspringen');

  fake.answer = release('v2026.12.01', '- alt');
  await call('POST', 'update/check');
  ok((await call('GET', 'update')).body.available === false, 'älteres Release ist nie neu');
  fake.answer = { ...release('v2027.1.1', '- x'), prerelease: true };
  await call('POST', 'update/check');
  ok((await call('GET', 'update')).body.available === false, 'Vorabversion nie');

  fake.answer = release('v2026.12.25', '- neu');
  await call('POST', 'update/check');
  fake.status = 429;
  fake.headers = { 'retry-after': '7200' };
  await call('POST', 'update/check');
  const before = fake.requests.length;
  ok((await call('POST', 'update/check')).body.checked === false && fake.requests.length === before, '429: auch „Jetzt prüfen“ wartet');
  ok((await call('GET', 'update', undefined, 'admin')).body.tag === 'v2026.12.25', 'das bekannte Release bleibt');

  const printer = await startFakeMoonraker('P');
  printer.progress = 0.3;
  await addFakePrinter(call, 'Voron', printer);
  ok(await waitUntil(async () => (await call('GET', 'update', undefined, 'admin')).body.printing === true, 30000, 250), 'läuft ein Druck, sagt die Antwort das');
  printer.progress = null;
  ok(await waitUntil(async () => (await call('GET', 'update', undefined, 'admin')).body.printing === false, 30000, 250), 'Druck fertig: kein Hinweis mehr');
  printer.srv.close();
  printer.srv.closeAllConnections();

  await setFeatures(call, { update_check: false });
  ok((await call('GET', 'update')).body.available === false, 'ausgeschaltet: kein Fenster');
  S = await S.restartServer();
  ok((await call('GET', 'status')).body.updates.an === false, 'ausgeschaltet bleibt aus, auch nach Neustart');
  ok((await call('POST', 'update/check')).body.checked === false && fake.requests.length === before, 'ausgeschaltet: keine Anfrage');
} finally {
  await S.stop();
  fake.close();
}
