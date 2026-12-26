// Shared by the two tests of money and dates (tests/money-*-test.mjs): what the page scripts expect around them, and how the parts run.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';

/** Stands for a part of the page that does nothing here. */
export const none = () => {};

/** Stand-ins the page scripts expect. @param {Record<string, any>} more */
export const page = (more) => ({ esc: (v) => String(v ?? ''), fmtEur: (v) => `${Number(v || 0).toFixed(2).replace('.', ',')} €`, fmtNum: (v) => String(v),
  fmtDate: (v) => (v ? v.split('-').reverse().join('.') : '–'), plural: (n, a, b) => (n === 1 ? a : b), legacyValue: (_k, v) => v, feat: () => true,
  state: { settings: {} }, ROUTES: {}, MS_PER_DAY: 86400000, $: () => ({ addEventListener: none }), $$: () => [], ...more });

/**
 * Run the parts one by one (a broken part does not hide what the others find), then look for program errors in the server log.
 * @param {{ log: () => string }} server
 * @param {Array<() => Promise<any>|any>} parts
 */
export async function runParts(server, parts) {
  for (const part of parts) {
    try { await part(); } catch (e) { ok(false, `${part.name} broke off: ${e.message.slice(0, 160)}`); }
  }
  const crashes = server.log().match(/^.*(TypeError|ReferenceError|SyntaxError).*$/gm) ?? [];
  ok(!crashes.length, `no program errors in the log: ${crashes.slice(0, 3).join(' | ') || 'none'}`);
}

/**
 * What the money tests do on a running server: its database, texts of GET answers, customers and projects.
 * @param {{ B: string, data: string }} server
 * @param {any} call strict client of helpers.mjs
 */
export function serverTools(server, call) {
  /** Run on the database of the running server. @param {(db: DatabaseSync) => any} fn */
  const database = (fn) => { const db = new DatabaseSync(path.join(server.data, 'layerholm.db')); try { return fn(db); } finally { db.close(); } };
  /** Answer of a GET as bytes. @param {string} url */
  const raw = async (url) => Buffer.from(await (await fetch(`${server.B}${url}`, { headers: { cookie: call.jar.a } })).arrayBuffer());
  /** Text of a GET. @param {string} url */
  const text = async (url) => (await raw(url)).toString('utf8');
  /** A customer with an address. @param {string} name @param {Record<string, any>} [extra] */
  const customer = (name, extra = {}) => call('POST', 'customers', { name, street: 'Weg 1', zip: '12345', city: 'Ort', ...extra });
  /** A project with an agreed price for this customer. @param {string} name @param {number} customerId @param {number} price @param {object} [extra] */
  async function project(name, customerId, price, extra = {}) {
    const p = await call('POST', 'projects', { name });
    await call('PUT', `projects/${p.id}`, { name, customer_id: customerId, price_agreed: price, ...extra });
    return p.id;
  }
  return { database, raw, text, customer, project };
}
