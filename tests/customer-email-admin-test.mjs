// Only the admin sets and changes the email address of a customer (audit sec13, finding 2): the workshop role and an API key with write access
// may create and save customers, but no way of theirs stores an address. Receipts only go to stored addresses, so this closes the free recipient.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer();
const admin = client(S.H);
/** A random password. @returns {string} */
const password = () => crypto.randomBytes(9).toString('hex');
/** Stored customer. @param {number} id @returns {Promise<any>} */
const stored = async (id) => (await admin.plain('GET', `customers/${id}`)).body;

try {
  await admin.plain('POST', 'auth/setup', { name: 'inhaber', password: password() });
  await setFeatures(admin, { customers: true, board: true, invoicing: true, api_keys: true });
  const secret = password();
  await admin.plain('POST', 'users', { name: 'shop', password: secret, role: 'workshop' });
  const shop = client(S.H);
  await shop.plain('POST', 'auth/login', { name: 'shop', password: secret });
  const key = (await admin.plain('POST', 'interface/keys', { name: 'script', rights: 'write' })).body.key;
  /** Call with the write key. @type {(m: string, p: string, body: unknown) => Promise<{ status: number, body: any }>} */
  const withKey = async (m, p, body) => {
    const r = await fetch(`${S.H}/api/${p}`, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };

  const made = (await admin.plain('POST', 'customers', { name: 'Oma Muster', email: 'oma@example.org', city: 'Musterstadt' })).body;
  ok(made.email === 'oma@example.org', 'Admin legt einen Kunden mit Adresse an');
  ok((await admin.plain('PUT', `customers/${made.id}`, { email: 'neu@example.org' })).status === 200, 'Admin ändert die Adresse');

  for (const [who, call] of /** @type {const} */ ([['Werkstatt', (m, p, b) => shop.plain(m, p, b)], ['API-Schlüssel', withKey]])) {
    const fresh = await call('POST', 'customers', { name: `Fremd ${who}`, email: 'fremd@example.com' });
    ok(fresh.status === 403 && /Admin/.test(fresh.body.error), `${who}: Anlegen mit Adresse abgelehnt (${fresh.status})`);
    for (const [method, email] of /** @type {const} */ ([['PUT', 'fremd@example.com'], ['PATCH', 'fremd@example.com'], ['PUT', ''], ['PUT', null]])) {
      const r = await call(method, `customers/${made.id}`, { email });
      ok(r.status === 403, `${who}: ${method} mit ${JSON.stringify(email)} abgelehnt (${r.status})`);
    }
    ok((await stored(made.id)).email === 'neu@example.org', `${who}: die gespeicherte Adresse ist unverändert`);
    const kept = await call('PUT', `customers/${made.id}`, { name: 'Oma Muster', city: `Stadt ${who}`, email: 'neu@example.org' });
    ok(kept.status === 200 && kept.body.city === `Stadt ${who}`, `${who}: mit unveränderter Adresse speichert der Kunde (${kept.status})`);
    const without = await call('POST', 'customers', { name: `Ohne ${who}`, email: '' });
    ok(without.status === 201 && !without.body.email, `${who}: ohne Adresse anlegen geht (${without.status})`);
    ok((await call('PUT', `customers/${without.body.id}`, { notes: 'x', email: '' })).status === 200, `${who}: leere Adresse bleibt leer und speichert`);
  }
  ok((await admin.plain('GET', 'customers')).body.every((c) => c.email !== 'fremd@example.com'), 'keine fremde Adresse in der Datenbank');

  // the trash gives back what was stored, nothing new
  const gone = (await shop.plain('DELETE', `customers/${made.id}`)).body;
  await shop.plain('POST', `trash/${gone.trash_id}/restore`);
  ok((await stored(made.id)).email === 'neu@example.org', 'Papierkorb: die Adresse des Admins kommt zurück');
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
} finally {
  await S.stop();
}
