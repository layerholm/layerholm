// Protection against DNS rebinding (rejectRebinding/normalizePath in server.js): a foreign site that points its name at our
// address must neither create an admin account nor import a migration before the first account exists - not even with
// a differently written path (trailing "/", "//", encoded letters, upper/lower case). With its own host name both work.
import http from 'node:http';
import { ok, startServer } from './helpers.mjs';
import { OLD_MIGRATION_AREA } from './legacy/german-data.mjs';

const s = await startServer();
const FOREIGN = `evil.example.com:${s.port}`;

/**
 * Raw request with a freely chosen host (fetch does not allow its own Host header) and unchanged path.
 * @param {string} method HTTP method
 * @param {string} path path exactly as it is sent
 * @param {string} host Host header
 * @param {unknown} [body] JSON body
 * @returns {Promise<{ status: number, text: string }>}
 */
function raw(method, path, host, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: s.port, method, path: path,
      headers: { host, origin: `http://${host}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode || 0, text }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

try {
  const account = { name: 'chef', password: 'secret-12345' };
  const setupWays = ['/api/auth/setup', '/api/auth/setup/', '/api//auth/setup', '/api/auth//setup', '//api/auth/setup',
    '/api/auth/%73etup', '/api/%61uth/setup/', '/api/Auth/Setup', '/API/auth/setup'];
  for (const p of setupWays) {
    const r = await raw('POST', p, FOREIGN, account);
    ok(r.status !== 200 && r.status !== 201, `Setup mit fremdem Host über ${p} nicht angenommen (${r.status})`);
  }
  // new path (migration) and old path ('umzug', alias): both need a known host name before the first account
  const importWays = ['/api/migration/import', '/api//migration/import', '/api/migration/import/', '/api/%6Digration/import'];
  for (const p of [...importWays, `/api/${OLD_MIGRATION_AREA}/import`, `/api//${OLD_MIGRATION_AREA}/import`, `/api/${OLD_MIGRATION_AREA}/import/`, '/api/%75mzug/import']) {
    const r = await raw('POST', p, FOREIGN, {});
    ok(r.status === 421, `Umzug vor dem ersten Konto mit fremdem Host über ${p} → 421 (${r.status})`);
  }
  for (const p of ['/api/v1/info', '/api//v1/info', '/api/v1/info/']) {
    ok((await raw('GET', p, FOREIGN)).status === 421, `Spoolman-Schnittstelle mit fremdem Host über ${p} → 421`);
  }
  // s12d2-4: reporting every rejected request individually fills the log; one line per minute is enough
  for (let i = 0; i < 60; i++) await raw('GET', '/api/v1/info', `flut${i}.example.com:${s.port}`);
  const warnLines = s.log().split('\n').filter((l) => /mit fremdem Host-Namen/.test(l)).length;
  ok(warnLines >= 1 && warnLines <= 2, `70 abgewiesene Anfragen ergeben höchstens zwei Protokollzeilen (${warnLines})`);
  const state = JSON.parse((await raw('GET', '/api/auth/state', `127.0.0.1:${s.port}`)).text);
  ok(state.setup === true, 'nach allen Versuchen gibt es weiter kein Konto');
  // "%2F" is part of a name, not a separator - must neither bypass nor turn into "auth/setup"
  const encoded = await raw('POST', '/api/auth%2Fsetup', FOREIGN, account);
  ok(encoded.status !== 200 && encoded.status !== 201, `„/api/auth%2Fsetup“ legt kein Konto an (${encoded.status})`);
  // own name: the normal way works, also with a trailing "/" (same path as the check)
  const own = await raw('POST', '/api/auth/setup/', `127.0.0.1:${s.port}`, account);
  ok(own.status === 200, `Setup mit eigener Adresse und „/“ am Ende klappt (${own.status})`);
  ok((await raw('GET', '/health/', `127.0.0.1:${s.port}`)).status === 200, '/health/ wie /health');
} finally {
  s.stop();
}
