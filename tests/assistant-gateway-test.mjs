// The guest gateway hands none of the sign-in for AI assistants to the outside: neither /mcp nor /oauth/… nor the metadata, not even for a
// signed request on its internal port (the gateway answers on its own and passes nothing on to the app).
// Run: node tests/assistant-gateway-test.mjs
import { ok } from './helpers.mjs';
import { tempDir } from '../tools/temp-run.mjs';
import { start, run } from './gateway-helpers.mjs';

const data = tempDir('lh-gw-assist-');
run(data, {}, '--create-key');
const gateway = await start(data);
try {
  ok(gateway.running, 'the gateway runs');
  const paths = ['/mcp', '/oauth/authorize', '/oauth/token', '/oauth/register', '/.well-known/oauth-protected-resource/mcp',
    '/.well-known/oauth-authorization-server', '/api/oauth/connections'];
  for (const address of paths) {
    for (const [port, base] of [['guest', gateway.G], ['internal', gateway.I]]) for (const method of ['GET', 'POST']) {
      const guest = await fetch(`${base}${address}`, { method, redirect: 'manual', headers: { 'x-forwarded-proto': 'https' } });
      const text = await guest.text();
      ok(guest.status >= 400 && !/authorization_endpoint|access_token|"tools"/.test(text), `${method} ${address} on the ${port} port: ${guest.status}`);
    }
  }
} finally {
  await gateway.stop();
}
