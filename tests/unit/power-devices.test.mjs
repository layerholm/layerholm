// Unit test: how outlets and Home Assistant fail (not reachable, too slow, wrong login, unreadable answer), and the FRITZ!Box login as AVM describes it.
// The stand-in replaces fetch, so no packet leaves; the reading code is the real one. Sources of the answers:
//  - Shelly Gen2: Switch status with "output", "apower" (W), "aenergy.total" (Wh): https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Switch/
//    password set: HTTP 401 with a Digest challenge: https://shelly-api-docs.shelly.cloud/gen2/General/Authentication
//  - Tasmota: GET /cm?cmnd=…; wrong web password: HTTP 401 with a JSON warning (HandleHttpCommand,
//    https://github.com/arendst/Tasmota/blob/development/tasmota/tasmota_xdrv_driver/xdrv_01_9_webserver.ino)
//  - FRITZ!Box: login_sid.lua challenge/response (MD5 over UTF-16LE, characters above U+00FF as "."; "2$" = PBKDF2), switchcmd answers "inval":
//    https://fritz.com/fileadmin/user_upload/Global/Service/Schnittstellen/AVM_Technical_Note_-_Session_ID.pdf
//  - Home Assistant REST: 401 for a wrong token, 404 for an unknown entity: https://contributors.home-assistant.io/core/internals/rest-api/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createPowerSources } from '../../layerholm/lib/power/powersrc.js';

const realFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = realFetch; });
/** The device is not on the network. */
const unreachable = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'EHOSTUNREACH' } }));
/** The device takes too long. */
const slow = () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
/** Something else answers: a login page. */
const portal = () => new Response('<html>Anmelden</html>');

/** @param {Record<string, any>} [settings] @returns {ReturnType<typeof createPowerSources>} */
const sources = (settings = {}) => createPowerSources({ getSettings: () => settings, getMeter: () => null });
const HA = { ha_url: 'http://ha.invalid', ha_token: 't' };
const FRITZ = { fritz_host: 'box.invalid', fritz_user: 'u', fritz_pass: 's3cret' };
const SOURCES = [
  { name: 'Shelly', key: '192.0.2.5', settings: {}, words: 'Shelly', login: () => new Response('', { status: 401 }), loginWords: /Shelly verlangt ein Passwort/ },
  { name: 'Tasmota', key: 'tasmota:192.0.2.6', settings: {}, words: 'Tasmota', login: () => Response.json({ WARNING: 'x' }, { status: 401 }),
    loginWords: /Tasmota verlangt ein Passwort/ },
  { name: 'Home Assistant', key: 'ha:sensor.power', settings: HA, words: 'Home Assistant', login: () => new Response('401: Unauthorized', { status: 401 }),
    loginWords: /Zugangsschlüssel ungültig/ },
  { name: 'FRITZ!Box', key: 'fritz:11657 0272', settings: FRITZ, words: 'FRITZ!Box',
    login: () => new Response('<SessionInfo><SID>0000000000000000</SID><Challenge>1234abcd</Challenge><BlockTime>8</BlockTime></SessionInfo>'),
    loginWords: /Anmeldung abgelehnt \(gesperrt für 8 s\)/ },
];

for (const source of SOURCES) {
  const cases = [['not reachable', unreachable, /nicht erreichbar/], ['too slow', slow, /keine Antwort/], ['wrong login', source.login, source.loginWords],
    ['login page instead of an answer', portal, /unverständliche Antwort|nicht wie erwartet/]];
  for (const [name, answer, words] of cases) {
    test(`${source.name}: ${name} → says so, no reading`, async () => {
      globalThis.fetch = async () => answer();
      const error = await sources(source.settings).read(source.key).then(() => null, (e) => e);
      assert.ok(error, 'must not deliver a reading');
      assert.match(error.message, words);
      assert.doesNotMatch(error.message, /fetch failed|aborted|Unexpected token|s3cret/);
    });
  }
}

/** A FRITZ!Box as AVM describes it: checks the response to its challenge. @param {string} challenge @param {string} password @param {string[]} [values] */
function fritzBox(challenge, password, values = ['4200', '1234', '1']) {
  /** What the box expects as response. */
  const expected = () => {
    if (!challenge.startsWith('2$')) {
      const latin = [...password].map((c) => (/** @type {number} */ (c.codePointAt(0)) > 255 ? '.' : c)).join('');
      return `${challenge}-${crypto.createHash('md5').update(Buffer.from(`${challenge}-${latin}`, 'utf16le')).digest('hex')}`;
    }
    const [, n1, salt1, n2, salt2] = challenge.split('$');
    const first = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), Buffer.from(salt1, 'hex'), Number(n1), 32, 'sha256');
    return `${salt2}$${crypto.pbkdf2Sync(first, Buffer.from(salt2, 'hex'), Number(n2), 32, 'sha256').toString('hex')}`;
  };
  return async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/login_sid.lua') {
      const ok = url.searchParams.get('response') === expected();
      return new Response(`<SessionInfo><SID>${ok ? '1122334455667788' : '0000000000000000'}</SID><Challenge>${challenge}</Challenge></SessionInfo>`);
    }
    if (url.searchParams.get('sid') !== '1122334455667788') return new Response('', { status: 403 });
    const at = ['getswitchpower', 'getswitchenergy', 'getswitchstate'].indexOf(String(url.searchParams.get('switchcmd')));
    return new Response(`${values[at]}\n`);
  };
}

for (const challenge of ['1234abcd', '2$1000$5a1711$1000$5a1722']) {
  for (const password of ['s3cret', 'Ähre', 'Preis 5€ 😀']) {
    test(`FRITZ!Box: challenge ${challenge.startsWith('2$') ? 'PBKDF2' : 'MD5'} with "${password}" is answered right; mW become W`, async () => {
      globalThis.fetch = fritzBox(challenge, password);
      const [reading] = await sources({ ...FRITZ, fritz_pass: password }).read('fritz:11657 0272');
      assert.deepEqual([reading.w, reading.wh, reading.on], [4.2, 1234, true]);
    });
  }
}

test('FRITZ!DECT out of range ("inval") or a garbled value never becomes a number', async () => {
  for (const values of [['inval', 'inval', 'inval'], ['<html>', '12', '1'], ['', '', '0']]) {
    globalThis.fetch = fritzBox('1234abcd', 's3cret', values);
    await assert.rejects(() => sources(FRITZ).read('fritz:11657 0272'), /keine Messwerte/);
  }
});

test('Home Assistant: switching reports a missing connection instead of success', async () => {
  globalThis.fetch = async () => unreachable();
  await assert.rejects(() => sources(HA).setSwitch('ha:sensor.power|switch.plug', 0, true), /Home Assistant: nicht erreichbar/);
});
