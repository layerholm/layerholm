// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Names that carried the abbreviation of the former app name (browser storage, headers of the service worker, its caches,
// the beginning of API keys): producer and reader use the same new names, old keys are still accepted,
// and no key of either beginning reaches a log line or a diagnosis file readably.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createLog } from '../../layerholm/lib/util/log.js';
import { createRedactor } from '../../layerholm/lib/core/diagnosis-redact.js';
import { createInterface } from '../../layerholm/lib/core/interface.js';
import { KEY_PREFIX, BEARER_KEY_PATTERN } from '../../layerholm/lib/util/api-key-format.js';

const PUBLIC = fileURLToPath(new URL('../../layerholm/public/', import.meta.url));
/** Text of a file below public/. */
const read = (file) => fs.readFileSync(path.join(PUBLIC, file), 'utf8');

// source guard: contract between sw.js and the page. The header names are collected from the worker and then fed into the page's functions, which are run
test('offline markers: what sw.js writes the page understands', () => {
  const sw = read('sw.js');
  const written = [...new Set([...sw.matchAll(/'(x-[a-z-]+(?:offline|cached-at))'/g)].map((m) => m[1]))].sort();
  assert.deepEqual(written, ['x-layerholm-cached-at', 'x-layerholm-offline']);
  const shown = [];
  const ctx = vm.createContext({ offlineMark: (v) => shown.push(v) });
  const basics = read('basics.js');
  vm.runInContext(basics.slice(basics.indexOf('function apiMarkOffline'), basics.indexOf('\n}', basics.indexOf('function apiSwHeader')) + 2), ctx);
  /** What the page shows for an answer with these headers. */
  const mark = (headers) => { ctx.apiMarkOffline({ headers: new Headers(headers) }); return shown.at(-1); };
  assert.equal(mark({ [written[1]]: '1', [written[0]]: 'T1' }), 'T1');
  assert.equal(mark({}), null);
});

test('activating the service worker deletes every cache but the current one', async () => {
  const handlers = {};
  const gone = [];
  let done;
  const names = ['ds-offline-v1', 'lh-offline-v2', 'lh-offline-v1'];
  vm.runInNewContext(read('sw.js'), {
    self: {
      /** Keep the handler. */
      addEventListener: (n, f) => { handlers[n] = f; },
      clients: {
        /** Nothing to take over here. */
        claim: () => {} },
    },
    caches: { keys: async () => names, delete: async (n) => gone.push(n) },
  });
  handlers.activate({
    /** Keep the promise of the handler. */
    waitUntil: (p) => { done = p; } });
  await done;
  assert.deepEqual(gone, ['ds-offline-v1', 'lh-offline-v1']);
});

/** A key made by the app itself (producer). @returns {Promise<string>} */
async function madeKey() {
  let answer;
  const made = createInterface({ db: new DatabaseSync(':memory:'), HttpError: Error,
    /** Keep the answer. */
    send: (_r, _s, body) => { answer = body; },
    /** The request body. */
    readBody: async () => ({ name: 'test' }),
    /** Every feature is on. */
    featOn: () => true,
    /** No log. */
    logEvent: () => {},
    /** No message kinds. */
    notifyTypes: () => ({}),
    /** No address. */
    appUrl: () => '' });
  await made.handle({ method: 'POST' }, {}, ['interface', 'keys'], { role: 'admin', name: 'a' });
  return answer.key;
}

test('keys of both beginnings: accepted by the sign-in, unreadable in the log and in a diagnosis file', async () => {
  const fresh = await madeKey();
  assert.ok(fresh.startsWith(KEY_PREFIX) && KEY_PREFIX === 'lh_', fresh.slice(0, 3));
  const old = `ds_${fresh.slice(3)}`;
  for (const key of [fresh, old]) {
    assert.equal(BEARER_KEY_PATTERN.exec(`Bearer ${key}`)?.[1], key);
    const db = new DatabaseSync(':memory:');
    const log = createLog({ db });
    for (const line of [`Abruf mit Bearer ${key}`, `Fehler: ${key.slice(0, 24)} abgeschnitten`, `{"note":"${key}"}`]) log.event('change', 'Schnittstelle', line, `u ${key}`);
    const stored = JSON.stringify(db.prepare('SELECT * FROM app_log').all());
    assert.ok(!stored.includes(key.slice(3, 20)), `log: ${stored}`);
    assert.ok(stored.includes(`${key.slice(0, 3)}***`), 'the beginning stays, so the line still says what it was');
    const shown = JSON.stringify(createRedactor().redact({ note: `Kopfzeile Bearer ${key}`, nested: [key], [`k ${key}`]: 'x' }));
    assert.ok(!shown.includes(key.slice(3, 20)), `diagnosis: ${shown}`);
    assert.match(shown, /API_KEY_1/);
  }
  const db = new DatabaseSync(':memory:');
  createLog({ db }).event('info', null, `Liste: ${fresh.slice(0, 7)} und lh_run_1`);
  assert.match(String(db.prepare('SELECT text FROM app_log').get().text), new RegExp(`${fresh.slice(0, 7)} und lh_run_1`), 'the shown start of a key stays');
});
