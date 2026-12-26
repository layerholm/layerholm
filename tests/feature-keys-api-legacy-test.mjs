// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// E1e: PUT /api/settings keeps accepting the old German feature keys (until the release after next) and always answers with the new ones.
// Old keys are counted on 'Mehr › Status › Alte Namen' (legacy_use.api_paths); the new keys are not. A key with a digit (raise3d) is kept.
// Both spellings in one request: the new one wins. Control check: without featureKeysNew in saveUi "wuensche" would stay and "wishes" would be missing.
// Run: node tests/feature-keys-api-legacy-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer({ env: { NO_BOT: '1' } });
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') }, 'a');
  /** PUT the switches. @param {Record<string, boolean>} features @returns {Promise<any>} */
  function put(features) { return call('PUT', 'settings', { ui: { features } }, 'a'); }
  /** The switches as stored. @returns {Promise<any>} */
  async function stored() { return (await call('GET', 'settings', undefined, 'a')).body.ui.features; }

  const r = await put({ wuensche: true, waage: true, inventur: true, raise3d: true });
  ok(r.status === 200, `PUT mit alten Schlüsseln wird angenommen (${r.status})`);
  const f = await stored();
  ok(f.wishes === true && f.scale === true && f.stocktake === true, `die Antwort nennt die neuen Schlüssel (${JSON.stringify(f)})`);
  ok(!('wuensche' in f) && !('waage' in f) && !('inventur' in f), 'die alten Schlüssel stehen nicht mehr in den Einstellungen');
  ok(f.raise3d === true, 'ein Schlüssel mit Ziffer (raise3d) bleibt erhalten');

  const legacy = (await call('GET', 'status', undefined, 'a')).body.legacy_use.api_paths;
  const w = legacy.find((/** @type {any} */ p) => p.old === 'Einstellung ui.features.wuensche');
  ok(w && w.new === 'ui.features.wishes' && w.count === 1, `alter Schlüssel wird gezählt: ${JSON.stringify(w)}`);

  await put({ wishes: false });
  const after = (await call('GET', 'status', undefined, 'a')).body.legacy_use.api_paths;
  ok(!after.some((/** @type {any} */ p) => p.new === 'ui.features.wishes' && p.count > 1), 'neue Schlüssel zählen nicht');
  ok((await stored()).wishes === false, 'der neue Schlüssel ändert den Wert');

  await put({ wuensche: true, wishes: false });
  ok((await stored()).wishes === false, 'beide Schreibweisen in einer Anfrage: der neue Schlüssel gewinnt');
} finally {
  await s.stop();
}
