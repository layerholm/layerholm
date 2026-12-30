// Unit tests: update check (lib/core/update-check.js, update-release.js) – when switched off it queries nothing, twice a day, reports a newer
// version once, takes only links from the project page and sends nothing except the request itself. Queries go only to a
// fake server on 127.0.0.1, never to the internet. Run: node --test tests/unit/
import { iconHtml } from './browser-source.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createUpdateCheck, repoAddress, versionsDate, isNew, releaseRead, retryAfterMs, updateTimers, UPDATE_GAP_MS,
  UPDATE_SPREAD_MS } from '../../layerholm/lib/core/update-check.js';
import { notesExtract, noteClean, tagValid } from '../../layerholm/lib/core/update-release.js';
import { FEATURES, isOn } from '../../layerholm/lib/core/features.js';

const REPO = 'https://github.com/test/app';
const RELEASE = { tag_name: 'v2026.12.20', html_url: `${REPO}/releases/tag/v2026.12.20`, draft: false, prerelease: false,
  assets: [{ name: 'Layerholm-Setup.exe', browser_download_url: `${REPO}/releases/download/v2026.12.20/Layerholm-Setup.exe` }] };

/** Check with an in-memory cache, countable queries and an adjustable clock. */
function build({ an = true, version = '2026-12-07 (abc1234)', answer: answer = RELEASE, repo = REPO } = {}) {
  /** Feature on? @returns {boolean} */
  function anQuery() { return z.an; }
  /** Last state. @returns {any} */
  function read() { return z.state; }
  /** Remember the state. @param {any} s */
  function write(s) { z.state = s; }
  /** Remember the message. @param {string} tag */
  function reported(tag) { z.reportedList.push(tag); }
  /** Clock of the check. @returns {number} */
  function clock() { return z.time; }
  /** Count the query and deliver the prepared response. @returns {Promise<any>} */
  async function query() { z.polls++; if (z.answer instanceof Error) throw z.answer; return z.answer; }
  const z = { state: /** @type {any} */ (null), reportedList: /** @type {string[]} */ ([]), polls: 0, time: Date.UTC(2026, 11, 8), an, answer: answer };
  const p = createUpdateCheck({ repo, version, an: anQuery, load: read, save: write, report: reported, now: clock,
    address: 'http://attrappe/releases/latest', fetchUrl: query });
  return { z, p };
}

test('Projektseite aus Umgebung oder package.json', () => {
  assert.equal(repoAddress('https://github.com/a/b/', ''), 'https://github.com/a/b');
  assert.equal(repoAddress(undefined, '{"repository":{"url":"git+https://github.com/x/y.git"}}'), 'https://github.com/x/y');
  assert.equal(repoAddress('https://evil.example/a/b', ''), null);
  assert.equal(repoAddress(undefined, 'broken'), null);
});

test('Versionsdatum und Vergleich: nur mit zwei Daten, sonst nie ein falscher Alarm', () => {
  assert.equal(versionsDate('2026-12-07 (abc1234)'), '2026-12-07');
  assert.equal(versionsDate('v2026.12.7'), '2026-12-07');
  assert.equal(versionsDate('Entwicklung'), null);
  assert.ok(isNew('v2026.12.20', '2026-12-07 (abc)'));
  assert.ok(!isNew('v2026.12.07', '2026-12-07 (abc)'));
  assert.ok(!isNew('v2026.12.01', '2026-12-07 (abc)'));
  assert.ok(!isNew('v2026.12.20', 'Entwicklung'));
  assert.ok(!isNew('beta', '2026-12-07'));
});

test('zwei Releases am selben Tag: die Nummer des Tages zählt, ein älteres ist nie neu', () => {
  assert.ok(isNew('v2026.12.10-2', '2026-12-10 (abc)'));
  assert.ok(isNew('v2026.12.10-10', '2026-12-10-2 (abc)'), 'Zahlen, nicht Zeichen vergleichen');
  assert.ok(!isNew('v2026.12.10', '2026-12-10-2 (abc)'));
  assert.ok(!isNew('v2026.12.10-2', '2026-12-10-2 (abc)'));
  assert.ok(!isNew('v2026.12.10-1', '2026-12-10 (abc)'), '-1 ist dasselbe wie ohne Nummer');
  assert.ok(!isNew('v2026.12.10-9', '2026-12-11 (abc)'));
  assert.ok(!isNew('v2026.9.30', '2026-10-01 (abc)'), 'Monate als Zahlen');
});

test('Release-Namen: nur ein Datum mit Nummer, Vorabnamen und Unsinn nie', () => {
  for (const good of ['v2026.12.24', '2026-12-24', 'v2026.1.7', 'v2026.12.24-2']) assert.ok(tagValid(good), good);
  for (const bad of ['v2026.12.24-rc1', 'v2026.12.24-beta', 'v2026.13.01', 'v2026.12.32', 'v1.2.3', 'x2026.12.24', 'v2026.12.24;rm -rf /',
    'v2026.12-24', '', null, 7, `v2026.12.24-${'9'.repeat(100)}`]) assert.ok(!tagValid(bad), String(bad).slice(0, 30));
  assert.equal(releaseRead({ ...RELEASE, tag_name: 'v2026.12.24-rc1' }, REPO), null);
  assert.equal(releaseRead({ ...RELEASE, tag_name: undefined, name: 'v2026.12.24' }, REPO), null, 'der Titel ist freier Text, nur der Tag zählt');
});

test('Antwort lesen: nur Links von der Projektseite, keine Entwürfe und Vorabversionen', () => {
  assert.deepEqual(releaseRead(RELEASE, REPO), { tag: 'v2026.12.20', url: RELEASE.html_url, setup: RELEASE.assets[0].browser_download_url, setup_signed: false,
    package: false, signed: false, sha256: '', published: '', notes: [] });
  const pack = { name: 'layerholm.tar.gz', browser_download_url: `${REPO}/releases/download/v2026.12.20/layerholm.tar.gz`, digest: `sha256:${'a1'.repeat(32)}` };
  const full = releaseRead({ ...RELEASE, assets: [pack], published_at: '2026-12-21T10:00:00Z', body: '- Eins' }, REPO);
  assert.deepEqual([full?.package, full?.sha256, full?.published, full?.notes], [true, 'a1'.repeat(32), '2026-12-21', ['Eins']]);
  assert.equal(releaseRead({ ...RELEASE, assets: [{ ...pack, digest: 'sha256:abc"; rm -rf /' }] }, REPO)?.sha256, '', 'kaputte Prüfsumme zählt nicht');
  assert.equal(releaseRead({ ...RELEASE, html_url: `${REPO}/releases/tag/"><script>` }, REPO)?.url, `${REPO}/releases/latest`);
  const foreign = releaseRead({ ...RELEASE, html_url: 'https://evil.example/x',
    assets: [{ name: 'Layerholm-Setup.exe', browser_download_url: 'https://evil.example/Setup.exe' }] }, REPO);
  assert.equal(foreign?.url, `${REPO}/releases/latest`);
  assert.equal(foreign?.setup, '');
  assert.equal(releaseRead({ ...RELEASE, prerelease: true }, REPO), null);
  assert.equal(releaseRead({ ...RELEASE, draft: true }, REPO), null);
  assert.equal(releaseRead({ tag_name: 'ohne Datum' }, REPO), null);
  assert.equal(releaseRead(null, REPO), null);
});

test('ausgeschaltet: keine Abfrage, Status sagt es', async () => {
  const { z, p } = build({ an: false });
  assert.equal(await p.check(), false);
  assert.equal(await p.check(true), false);
  assert.equal(z.polls, 0);
  assert.equal(p.state().an, false);
  assert.match(p.state().text, /aus/);
});

test('ohne Projektseite: keine Abfrage', async () => {
  const { z, p } = build({ repo: null });
  assert.equal(await p.check(true), false);
  assert.equal(z.polls, 0);
});

test('neuere Version: einmal melden, Stand mit Links, höchstens eine Abfrage am Tag', async () => {
  const { z, p } = build();
  assert.equal(await p.check(), true);
  assert.deepEqual(z.reportedList, ['v2026.12.20']);
  const s = p.state();
  assert.equal(s.available, true);
  assert.equal(s.setup_url, RELEASE.assets[0].browser_download_url);
  assert.match(s.text, /Neue Version v2026\.12\.20/);
  assert.equal(UPDATE_GAP_MS, 12 * 3600000, 'zweimal am Tag');
  z.time += UPDATE_GAP_MS - 1000;
  assert.equal(await p.check(), false, 'vor zwölf Stunden keine zweite Abfrage');
  assert.equal(z.polls, 1);
  z.time += UPDATE_SPREAD_MS + 2000;
  assert.equal(await p.tick(), true, 'nach zwölf Stunden (plus Streuung) wieder');
  assert.equal(z.polls, 2);
});

test('Streuung: der nächste Zeitpunkt liegt 12 bis 13 Stunden später und ist nicht überall gleich; ein Neustart fragt nicht früher', async () => {
  const gaps = [];
  for (let i = 0; i < 20; i++) {
    const { z, p } = build();
    await p.check();
    gaps.push(z.state.next_ms - z.state.checked_ms);
  }
  assert.ok(gaps.every((g) => g >= UPDATE_GAP_MS && g < UPDATE_GAP_MS + UPDATE_SPREAD_MS), String(gaps));
  assert.ok(new Set(gaps).size > 1, 'gestreut');
  const { z, p } = build();
  await p.check();
  const again = build();
  again.z.state = z.state; again.z.time = z.time + UPDATE_GAP_MS - 1;
  assert.equal(await again.p.check(), false, 'Neustart: gespeicherter Zeitpunkt gilt');
  assert.equal(again.z.polls, 0);
});

test('Stand einer früheren Fassung (ohne next_ms) und zurückgestellte Uhr', async () => {
  const { z, p } = build();
  z.state = { checked_ms: z.time - UPDATE_GAP_MS + 5000, checked_at: 'x', tag: '' };
  assert.equal(await p.check(), false);
  z.time += 6000;
  assert.equal(await p.check(), true);
  z.time -= 40 * 86400000;
  assert.equal(await p.check(), true, 'Uhr zurückgestellt: nicht wochenlang stumm');
});

test('gleiche oder ältere Version: keine Meldung', async () => {
  const { z, p } = build({ version: '2026-12-20 (def)' });
  await p.check();
  assert.deepEqual(z.reportedList, []);
  assert.equal(p.state().available, false);
});

test('Fehler der Projektseite: Text im Status, keine Meldung, nächste Abfrage erst am nächsten Tag', async () => {
  const { z, p } = build({ answer: new Error('Projektseite oder Release nicht gefunden (nicht öffentlich?)') });
  assert.equal(await p.check(), true);
  assert.deepEqual(z.reportedList, []);
  assert.equal(p.state().available, null);
  assert.match(p.state().text, /nicht öffentlich/);
  assert.equal(await p.check(), false);
});

test('Fehler nach einem Treffer: das bekannte Release bleibt, gemeldet wird nicht noch einmal', async () => {
  const { z, p } = build();
  await p.check();
  z.answer = new Error('Antwort 500');
  assert.equal(await p.check(true), true);
  assert.deepEqual(z.reportedList, ['v2026.12.20']);
  assert.equal(p.release()?.tag, 'v2026.12.20');
  assert.match(p.state().text, /Neue Version.*ohne Antwort: Antwort 500\./); // a full stop, further sentences follow
});

test('kaputte Antwort, Entwurf und Vorabversion werden nie gemeldet', async () => {
  for (const answer of [null, 'text', [], {}, { ...RELEASE, draft: true }, { ...RELEASE, prerelease: true }, { ...RELEASE, tag_name: 'latest' }]) {
    const { z, p } = build({ answer });
    await p.check();
    assert.deepEqual(z.reportedList, [], JSON.stringify(answer).slice(0, 40));
    assert.equal(p.release(), null);
  }
});

test('403/429: GitHubs Wartezeit gilt auch für „Jetzt prüfen“', async () => {
  const now = Date.UTC(2026, 11, 8);
  /** Headers of an answer. @param {Record<string, string>} h */
  const head = (h) => ({ get: (n) => h[n] ?? null });
  assert.equal(retryAfterMs(head({ 'retry-after': '7200' }), now), 7200000);
  assert.equal(retryAfterMs(head({}), now), 3600000, 'ohne Angabe mindestens eine Stunde');
  assert.equal(retryAfterMs(head({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(now / 1000 + 10800) }), now), 10800000);
  assert.equal(retryAfterMs(head({ 'retry-after': new Date(now + 2 * 86400000).toUTCString() }), now), 2 * 86400000);
  assert.equal(retryAfterMs(head({ 'retry-after': '999999999' }), now), 7 * 86400000, 'höchstens sieben Tage');
  const { z, p } = build({ answer: Object.assign(new Error('GitHub lässt gerade keine Abfrage zu.'), { retryMs: 20 * 3600000 }) });
  await p.check();
  z.time += 19 * 3600000;
  assert.equal(await p.check(), false);
  assert.equal(await p.check(true), false, 'auch der Knopf fragt nicht');
  assert.equal(z.polls, 1);
  z.time += 2 * 3600000;
  assert.equal(await p.check(), true);
});

test('gleichzeitige Prüfungen fragen nur einmal', async () => {
  const { z, p } = build();
  assert.deepEqual(await Promise.all([p.check(true), p.check(true), p.check()]), [true, true, true]);
  assert.equal(z.polls, 1);
});

test('Zeitgeber: erste Prüfung kurz nach dem Start, ohne Konto wird nichts gefragt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let users = 0, runs = 0;
  const db = /** @type {any} */ ({ prepare: () => ({ get: () => (users ? { 1: 1 } : undefined) }) });
  updateTimers(db, async () => { runs++; });
  t.mock.timers.tick(60000 - 1);
  assert.equal(runs, 0, 'nicht sofort');
  t.mock.timers.tick(5 * 60000 + 1);
  await new Promise((r) => setImmediate(r));
  assert.equal(runs, 0, 'ohne Konto (Erstinstallation) nichts');
  users = 1;
  t.mock.timers.tick(10 * 60000);
  await new Promise((r) => setImmediate(r));
  assert.ok(runs >= 1, 'mit Konto spätestens zehn Minuten später');
});

test('Neuerungen: „Kurz gesagt“ genau, höchstens sechs; sonst die ersten sechs Punkte; sonst keine', () => {
  const eight = Array.from({ length: 8 }, (_, i) => `- Punkt ${i + 1}`).join('\n');
  assert.deepEqual(notesExtract(`# Titel\n- davor\n\n## Kurz gesagt\n- **Neu:** AMS\n- Zwei\n  weiter in der nächsten Zeile\n\n## Alles\n- danach`),
    ['**Neu:** AMS', 'Zwei weiter in der nächsten Zeile']);
  assert.equal(notesExtract(`## Kurz gesagt\n${eight}`).length, 6);
  assert.deepEqual(notesExtract(`Text\n\n### Fehler\n1. one\n* two\n+ three`), ['one', 'two', 'three']);
  assert.equal(notesExtract(eight).length, 6);
  assert.deepEqual(notesExtract('## Kurz gesagt\nNur Fließtext.\n## Mehr\n- x'), [], 'der Abschnitt gilt, auch wenn er keine Punkte hat');
  assert.deepEqual(notesExtract('Nur Text ohne Punkte.'), []);
  for (const bad of [undefined, null, 5, {}, '']) assert.deepEqual(notesExtract(bad), []);
});

test('Neuerungen: fremder Text wird auf reinen Text mit Fettschrift zurückgeschnitten', () => {
  const body = ['## Kurz gesagt', '- <script>alert(1)</script> Skript', '- <img src=x onerror=alert(1)> Bild ![b](https://evil.example/p.png)',
    '- [Klick mich](javascript:alert(1)) und https://evil.example/x', '- **offen und `code`', '- Steuer\u0007zeichen \u202Eumgedreht\u200B', '<!--',
    '- im Kommentar', '-->', '- ```', '```', '- im Codeblock', '```'].join('\r\n');
  const notes = notesExtract(body);
  assert.deepEqual(notes, ['alert(1) Skript', 'Bild', 'Klick mich und', 'offen und code', 'Steuer zeichen umgedreht']);
  for (const n of notes) assert.ok(!/[<>\u0000-\u001f\u202e\u200b]|https?:|javascript:/.test(n), n);
  assert.equal(noteClean('x'.repeat(5000)).length, 200);
  assert.equal(noteClean('!!! ---'), '');
});

test('Neuerungen: riesiger und bösartiger Text kostet keine Zeit', () => {
  const start = Date.now();
  for (const body of ['<!--'.repeat(200000), `- ${'['.repeat(100000)}`, `- ${'!['.repeat(50000)}\n`.repeat(20), '- a\n'.repeat(500000), `- ${'<'.repeat(100000)}`,
    '#'.repeat(1000000), ' '.repeat(1000000)]) assert.ok(notesExtract(body).length <= 6);
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
});

/**
 * Stub of the project page on 127.0.0.1: delivers the release and remembers what was requested.
 * @param {Record<string, any>} seen is filled with method, address, header lines and content length
 * @returns {Promise<{ server: http.Server, port: number }>}
 */
async function stub(seen) {
  const server = http.createServer((req, res) => {
    seen.httpMethod = req.method; seen.url = req.url; seen.head = req.headers;
    let n = 0; req.on('data', (c) => { n += c.length; }).on('end', () => { seen.length_ = n; });
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(RELEASE));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
  return { server, port: /** @type {import('node:net').AddressInfo} */ (server.address()).port };
}

test('Anfrage: nur Lesen, keine Version und keine Daten, allgemeine Kennung', async () => {
  const seen = /** @type {Record<string, any>} */ ({});
  const { server, port } = await stub(seen);
  try {
    const z = { state: /** @type {any} */ (null), reportedList: /** @type {string[]} */ ([]) };
    /** Remember the state. @param {any} s */
    function write(s) { z.state = s; }
    /** Remember the message. @param {string} t */
    function reported(t) { z.reportedList.push(t); }
    const p = createUpdateCheck({ repo: REPO, version: '2026-12-07 (secret123)', an: () => true, load: () => z.state,
      save: write, report: reported, address: `http://127.0.0.1:${port}/releases/latest` });
    assert.equal(await p.check(), true);
    assert.equal(seen.httpMethod, 'GET');
    assert.equal(seen.url, '/releases/latest');
    assert.equal(seen.length_, 0);
    assert.equal(seen.head?.['user-agent'], 'Layerholm-Update-Pruefung');
    const known = ['accept', 'accept-encoding', 'accept-language', 'connection', 'host', 'sec-fetch-mode', 'user-agent'];
    assert.deepEqual(Object.keys(seen.head).filter((k) => !known.includes(k)), [], 'keine weiteren Kopfzeilen');
    assert.equal(seen.head?.['accept-language'] ?? '*', '*', 'keine Sprache des Rechners');
    assert.ok(!JSON.stringify(seen.head).includes('secret123'), 'die laufende Version geht nicht mit');
    assert.ok(!seen.head?.cookie && !seen.head?.authorization);
    assert.deepEqual(z.reportedList, ['v2026.12.20']);
  } finally { server.close(); }
});

test('riesige Antwort der Projektseite wird abgebrochen', async () => {
  const server = http.createServer((req, res) => { res.setHeader('Content-Type',
    'application/json'); res.end(`{"tag_name":"v2026.12.20","body":"${'x'.repeat(3 * 1024 * 1024)}"}`); });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
  const state = { s: /** @type {any} */ (null) };
  try {
    /** Remember the state. @param {any} s */
    function save(s) { state.s = s; }
    /** Nothing to report here. */
    function report() {}
    const p = createUpdateCheck({ repo: REPO, version: '2026-12-07 (a)', an: () => true, load: () => state.s, save, report,
      address: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/r` });
    await p.check(true);
    assert.match(state.s.error, /zu groß/);
    assert.equal(p.release(), null);
  } finally { server.close(); }
});

test('Funktion „Update-Prüfung“ ist ab Werk an; wer sie ausgeschaltet hat, bei dem bleibt sie aus', () => {
  const f = FEATURES.find((x) => x.key === 'update_check');
  assert.ok(f);
  assert.equal(isOn({}, 'update_check'), true);
  assert.equal(isOn({ ui: { features: {} } }, 'update_check'), true);
  assert.equal(isOn({ ui: { features: { update_check: false } } }, 'update_check'), false);
});

test('Statusseite: Links nur bei neuer Version und nur von github.com', async () => {
  const fs = await import('node:fs'), vm = await import('node:vm');
  const q = fs.readFileSync(new URL('../../layerholm/public/status.js', import.meta.url), 'utf8');
  const from = q.indexOf('function statusUpdateLinksHtml'), until = q.indexOf(String.fromCharCode(10) + '}' + String.fromCharCode(10), from) + 3;
  /** Mask HTML characters (like esc of the UI). @param {string} t @returns {string} */
  function esc(t) { return String(t).replace(/"/g, '&quot;'); }
  const who = { admin: true };
  const ctx = vm.createContext({ iconHtml, esc, isAdmin: () => who.admin });
  vm.runInContext(q.slice(from, until), ctx);
  /** @type {(u: object) => string} */
  const html = vm.runInContext('statusUpdateLinksHtml', ctx);
  assert.equal(html({ available: false, url: `${REPO}/x` }), '');
  assert.equal(html({ available: null }), '');
  const fresh = html({ available: true, url: `${REPO}/releases/tag/v1`, setup_url: `${REPO}/releases/download/v1/Layerholm-Setup.exe` });
  assert.match(fresh, /st-update-setup/);
  assert.match(fresh, /st-update-page/);
  assert.ok(!/href=/.test(html({ available: true, url: 'https://evil.example/a', setup_url: 'javascript:alert(1)' })), 'keine fremden Links');
  assert.ok(!/st-update-setup/.test(html({ available: true, url: `${REPO}/x` })), 'ohne Setup kein Download-Knopf');
  assert.match(fresh, /st-update-show/);
  who.admin = false;
  assert.ok(!/st-update-show/.test(html({ available: true, url: `${REPO}/x` })), 'nur Admins öffnen das Fenster');
});
