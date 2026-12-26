// Unit test: failures of the GitHub release query and of the Spoolman import, with a stand-in for fetch: the reason in words, nothing lost.
// GitHub answers: https://docs.github.com/en/rest/releases/releases#get-the-latest-release ,
// https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
// Spoolman GET /api/v1/spool answers a list: https://donkie.github.io/Spoolman/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUpdateCheck } from '../../layerholm/lib/core/update-check.js';
import { fetchSpoolmanSpools } from '../../layerholm/lib/util/import-helpers.js';
import { HttpError } from './http-fakes.mjs';

const realFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = realFetch; });
/** The answer takes too long. */
const timeout = () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
/** The host name cannot be resolved. */
const offline = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }));
/** Something else answers: a login page. */
const page = () => new Response('<html>Anmelden</html>');
const ENGLISH = /fetch failed|aborted|Unexpected|JSON/;

for (const [what, answer, words] of [['not reachable', offline, /GitHub nicht erreichbar/], ['too slow', timeout, /zu lange/],
  ['wrong access', () => new Response('{}', { status: 401 }), /Antwort 401/], ['login page', page, /nicht lesbar/]]) {
  test(`GitHub releases: ${what} → said in words, the known release stays`, async () => {
    globalThis.fetch = async () => answer();
    let state = { tag: 'v2999.01.01', url: 'https://github.com/o/r/releases/tag/v2999.01.01' };
    const reported = [];
    const check = createUpdateCheck({ repo: 'https://github.com/o/r', version: '2026.01.01', an: () => true, load: () => state,
      /** Keep the new state. */
      save: (s) => { state = s; }, report: (tag) => reported.push(tag) });
    await check.check(true);
    assert.match(state.error, words);
    assert.doesNotMatch(state.error, ENGLISH);
    assert.equal(state.tag, 'v2999.01.01');
    assert.deepEqual(reported, []);
  });
}

for (const [what, answer, words] of [['not reachable', offline, /ENOTFOUND/], ['too slow', timeout, /vorgegebenen Zeit/],
  ['login in front', () => new Response('', { status: 401 }), /Anmeldung/], ['login page', page, /nicht lesbar/],
  ['something else than a list', () => Response.json({ detail: 'Not Found' }), /keine Rollenliste/]]) {
  test(`Spoolman: ${what} → 400 with the reason, no spools`, async () => {
    globalThis.fetch = async () => answer();
    await assert.rejects(fetchSpoolmanSpools('http://192.168.1.9:7912', { HttpError, maxBytes: 1e6, timeoutMs: 100 }),
      (e) => e.status === 400 && words.test(e.message) && !ENGLISH.test(e.message));
  });
}
