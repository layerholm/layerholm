// The add-on option guest_proxy: what docker-entrypoint.sh sets from it, the hint line of the gateway for an unregistered proxy, and why the
// gateway never tells a guest "only in the home network" (or "without it at home too") when it cannot tell the home network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { environment, run, SKIP } from './docker-entrypoint.helpers.mjs';
import { proxyHint } from '../../layerholm/gateway/lib/guest-api.js';
import { forUnknownHome } from '../../layerholm/gateway/lib/access-rules.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';

const PRINT = 'echo "P=${GATEWAY_PROXY:-unset} L=${GATEWAY_PROXY_ADDRESSES:-unset} C=${GATEWAY_COOKIE_SECURE:-unset}"';
const UNCHANGED = 'P=unset L=unset C=unset';

/**
 * Run the gateway part of the entrypoint with these add-on options.
 * @param {string} options content of options.json
 * @param {NodeJS.ProcessEnv} [extra] further environment
 * @returns {string} output
 */
function start(options, extra = {}) {
  const u = environment();
  fs.writeFileSync(path.join(u.tmp, 'options.json'), options);
  const r = run(u, PRINT, { GATEWAY_ENABLED: '1', GATEWAY_PROXY: '', GATEWAY_PROXY_ADDRESSES: '', GATEWAY_COOKIE_SECURE: '', ...extra });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout;
}

test('option empty, missing or broken options.json: nothing is set, no warning', SKIP, () => {
  for (const options of ['{}', '{"guest_proxy": ""}', '{"guest_proxy": "  "}', 'broken']) {
    const out = start(options);
    assert.ok(out.includes(UNCHANGED), `${options}: ${out}`);
    assert.doesNotMatch(out, /guest_proxy|eingetragen/, options);
  }
});

test('option with addresses: proxy on, these addresses only, secure cookie', SKIP, () => {
  const out = start('{"guest_proxy": " 172.30.33.5, 192.168.178.5 "}');
  assert.ok(out.includes('P=1 L=172.30.33.5,192.168.178.5 C=1'), out);
  assert.match(out, /Gast-Zugang: HTTPS-Proxy eingetragen: 172\.30\.33\.5,192\.168\.178\.5/);
});

test('unusable option: a clear line, and the gateway stays as closed as without it', SKIP, () => {
  for (const value of ['172.30.33.0/24', 'nginxproxymanager', '172.30.33.5, x', '172.30.32.1', '::ffff:172.30.32.1', ',', '$(echo 1)']) {
    const out = start(JSON.stringify({ guest_proxy: value }));
    assert.ok(out.includes(UNCHANGED), `${value}: ${out}`);
    assert.match(out, /Warnung: Die Option guest_proxy ist ungültig/, value);
  }
});

test('values already in the environment stay, and a gateway that is off gets nothing', SKIP, () => {
  const options = '{"guest_proxy": "172.30.33.5"}';
  assert.ok(start(options, { GATEWAY_PROXY_ADDRESSES: '10.0.0.9' }).includes('P=unset L=10.0.0.9 C=unset'));
  assert.ok(start(options, { GATEWAY_ENABLED: '0' }).includes(UNCHANGED));
});

// source guard: Home Assistant reads the option, its schema and the text of the configuration page from these files and does not run here
test('the add-on offers the option, empty from the start, with a German label, and no option for inner networks or plain http', () => {
  const root = new URL('../../homeassistant/layerholm/', import.meta.url);
  const config = fs.readFileSync(new URL('config.yaml', root), 'utf8').replace(/\r\n/g, '\n');
  assert.match(config, /^ {2}guest_proxy: ""$/m);
  assert.match(config, /^ {2}guest_proxy: str\?$/m);
  assert.doesNotMatch(config, /inner|allow_http/i);
  assert.match(fs.readFileSync(new URL('translations/de.yaml', root), 'utf8'), /^ {2}guest_proxy:\r?\n {4}name: /m);
});

/**
 * The lines the hint prints for requests from these addresses.
 * @param {Array<[string, Record<string, string>]>} requests address and headers
 * @returns {string[]}
 */
function hints(requests) {
  /** @type {string[]} */
  const lines = [];
  const hint = proxyHint(['172.30.33.5'], (line) => lines.push(line));
  for (const [remoteAddress, headers] of requests) hint(/** @type {any} */ ({ socket: { remoteAddress }, headers }));
  return lines;
}

test('hint line: once per unregistered address at home, never for an address of the internet, the registered proxy or a plain request', () => {
  const forwarded = { 'x-forwarded-for': '198.51.100.7', 'x-forwarded-proto': 'https' };
  const lines = hints([['::ffff:172.30.33.9', forwarded], ['172.30.33.9', forwarded], ['203.0.113.4', forwarded], ['172.30.33.5', forwarded], ['192.168.1.2', {}]]);
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /kommt von 172\.30\.33\.9\..*guest_proxy/);
  assert.doesNotMatch(lines[0], /198\.51\.100\.7/, 'the address of the guest is not logged');
  assert.match(hints([['172.30.32.1', forwarded]])[0], /trag sie nicht ein/);
  assert.equal(hints(Array.from({ length: 40 }, (_, i) => /** @type {[string, any]} */ ([`10.0.0.${i}`, forwarded]))).length, 8, 'bounded');
});

test('only the refusal "only in the home network" is reworded, every other error stays', () => {
  const home = new RequestError(403, 'Die Anmeldung ist im Moment nur im Heimnetz möglich.');
  assert.match(/** @type {Error} */ (forUnknownHome(home)).message, /auch nicht im WLAN zu Hause/);
  const other = new RequestError(403, 'etwas anderes');
  assert.equal(forUnknownHome(other), other);
});
