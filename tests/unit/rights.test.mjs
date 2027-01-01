// Areas per account (lib/auth/rights.js): every route of the app has an area or an explicit "role decides"; a table of write paths shows who may what.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AREAS, areaOf, storedRights, withRights } from '../../layerholm/lib/auth/rights.js';
import { allowed } from '../../layerholm/lib/auth/auth.js';
import { TABLES } from '../../layerholm/lib/db/tables.js';
import { serverRoutes } from '../../tools/route-callers.mjs';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
/** A file of the app as text. */
const read = (file) => fs.readFileSync(path.join(APP, file), 'utf8');

/** First path parts of the app, from the route tables, the tables and the comparisons with the first part. @returns {string[]} */
function firstParts() {
  const table = read('lib/http/routes-table.js');
  // the two route tables of routes-table.js (like tests/unit/access-rights.test.mjs)
  const keys = ['simpleRoutes', 'areaHandler'].flatMap((fn) => {
    const from = table.indexOf(`function ${fn}`);
    return [...table.slice(from, table.indexOf('\n}\n', from)).matchAll(/^ {4}('[a-z0-9_-]+'|[a-z_][a-z0-9_]*):/gm)].map((m) => m[1].replace(/'/g, ''));
  });
  // keys that share a line with other keys of the table
  keys.push(...[...table.matchAll(/'?\b([a-z][a-z0-9_-]*)'?: [A-Z_]+_ROUTES\b/g)].map((m) => m[1]));
  const lib = fs.readdirSync(path.join(APP, 'lib'), { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => read(`lib/${f.replace(/\\/g, '/')}`));
  const compared = lib.flatMap((t) => [...t.matchAll(/(?:resource|parts\[0\]|p\[0\]) ?[!=]== '([a-z][\w-]*)'/g)].map((m) => m[1]));
  return [...new Set([...keys, ...compared, ...Object.keys(TABLES)])].sort();
}

test('every first path part the source knows is classified (a new route needs a line in rights.js)', () => {
  const parts = firstParts();
  // source guard: a route without a line in rights.js is only visible in the code text
  assert.ok(parts.length > 80, `found ${parts.length}`);
  const unknown = parts.filter((p) => !areaOf(p));
  // source guard: the same inventory, the unclassified names
  assert.deepEqual(unknown, []);
  // source guard: the same for the routes that have a table
  const fromRoutes = [...serverRoutes(APP).keys()].map((r) => String(r).split('/')[0]).filter((p) => p in TABLES);
  assert.deepEqual(fromRoutes.filter((p) => !areaOf(p)), []);
});

/** May an account with this role and these areas? */
const may = (userRole, areas, method, url) => allowed({ id: 2, role: userRole, areas }, method, url.split('/'));

/** One typical write per area: path, and whether "view only" may get it by a grant. */
const WRITES = { printers: ['POST', 'printer/control'], prints: ['POST', 'prints'], stock: ['POST', 'spools'], buying: ['POST', 'shopping'],
  customers: ['POST', 'customers'], wishes: ['PUT', 'wishes/1'] };

/** A choice for one area changes nothing for the writes of the others. */
function onlyItsOwn(area) {
  for (const [other, [method, url]] of Object.entries(WRITES).filter(([name]) => name !== area)) {
    assert.equal(may('view', { [area]: true }, method, url), false, `grant ${area} does not open ${other}`);
    assert.equal(may('workshop', { [area]: false }, method, url), true, `removing ${area} keeps ${other}`);
  }
}

test('table of areas and writes: granted, removed, and only its own area', () => {
  for (const [area, [method, url]] of Object.entries(WRITES)) {
    assert.equal(may('view', undefined, method, url), false, `${area}: view only`);
    assert.equal(may('workshop', undefined, method, url), true, `${area}: workshop`);
    assert.equal(may('view', { [area]: true }, method, url), true, `${area}: granted`);
    assert.equal(may('workshop', { [area]: false }, method, url), false, `${area}: removed`);
    onlyItsOwn(area);
  }
  assert.deepEqual(Object.keys(AREAS).filter((a) => !WRITES[a]), ['prices'], 'prices only decides what is seen');
});

test('a grant never gives what only the admin may, and no key or unknown route', () => {
  const all = Object.fromEntries(Object.keys(AREAS).map((a) => [a, true]));
  for (const url of ['users', 'backup', 'backups', 'settings', 'printers', 'printer/config', 'printer/power', 'trash/1', 'import/run', 'gateway/guests',
    'offsite', 'homeassistant', 'interface/keys', 'invoices/1/cancel', 'power/config', 'idle', 'safety/smoke', 'update/install', 'storage/cleanup']) {
    const method = url === 'trash/1' ? 'DELETE' : 'POST';
    const expected = may('workshop', undefined, method, url);
    assert.equal(may('workshop', all, method, url), expected, `workshop ${method} ${url}`);
    assert.equal(may('view', all, method, url), false, `view ${method} ${url}`);
  }
  for (const url of ['users', 'backup', 'log', 'comfort/all.zip', 'diagnosis']) assert.equal(may('view', all, 'GET', url), false, `GET ${url}`);
  assert.equal(may('workshop', { stock: false }, 'POST', 'something-new'), false, 'unknown write is refused');
  assert.equal(allowed({ id: 2, role: 'view', areas: all, api: true }, 'POST', ['printer', 'control']), false, 'never a key');
});

test('removed customers or prices close the reading of them, also for the workshop', () => {
  const people = ['customers', 'customers/1', 'invoices', 'projectquote/1', 'export/x.csv',
    'sales/years', 'comfort/report', 'products/invoice', 'wishes/1/photo'];
  for (const url of people) assert.equal(may('workshop', { customers: false }, 'GET', url), false, url);
  /** May the workshop without this area read the address? */
  const reads = (area, url) => may('workshop', { [area]: false }, 'GET', url);
  for (const url of ['sales/board', 'sales/calendar', 'spools', 'projects']) assert.equal(reads('customers', url), true, url);
  for (const url of ['costs', 'costrates', 'invoices', 'export/x.csv', 'purchase-receipts/receipt/1']) assert.equal(reads('prices', url), false, url);
  assert.equal(may('workshop', { prices: false }, 'POST', 'mail/receipt'), false, 'no document by mail without amounts');
  assert.equal(may('workshop', { prices: false }, 'PUT', 'invoices/1'), false);
  assert.equal(may('view', { customers: true }, 'GET', 'customers'), true);
  assert.equal(may('view', { prices: true }, 'GET', 'customers'), false, 'prices alone opens no customers');
  assert.equal(may('view', { prices: true }, 'GET', 'costs'), true);
  assert.equal(may('view', { prices: true }, 'POST', 'costs'), false, 'seeing is not changing');
  assert.equal(may('view', { stock: true }, 'GET', 'labels/cap.3mf'), true);
  assert.equal(may('workshop', { stock: false }, 'GET', 'labels/cap.3mf'), false, 'this GET assigns numbers');
});

test('without areas of their own the three roles decide as before', () => {
  const urls = ['spools', 'customers', 'costs', 'export/x.csv', 'users'];
  const cases = urls.flatMap((url) => ['GET', 'POST', 'DELETE'].flatMap((method) => ['admin', 'workshop', 'view'].map((userRole) => [userRole, method, url])));
  for (const [userRole, method, url] of cases) {
    assert.equal(may(userRole, {}, method, url), may(userRole, undefined, method, url), `${userRole} ${method} ${url}`);
  }
});

test('stored form: a removed area leaves "view only" in the role, for versions without areas', () => {
  const taken = storedRights('workshop', { prices: false, nonsense: true, stock: 'yes' });
  assert.equal(taken.role, 'view');
  assert.deepEqual(withRights({ role: taken.role, rights: taken.rights }), { role: 'workshop', rights: taken.rights, areas: { prices: false } });
  assert.equal(storedRights('view', { stock: true }).role, 'view');
  assert.equal(storedRights('workshop', { stock: true }).role, 'workshop');
  assert.deepEqual(storedRights('admin', { stock: false }), { role: 'admin', rights: null }, 'the admin cannot be restricted');
  assert.deepEqual(storedRights('view', {}), { role: 'view', rights: null });
  // another version changed the role in between: what was stored is void
  assert.equal(withRights({ role: 'admin', rights: taken.rights }).areas, undefined);
  assert.equal(withRights({ role: 'workshop', rights: taken.rights }).areas, undefined);
  for (const rights of ['{', '{"at":"view","base":"admin","areas":{}}']) assert.equal(withRights({ role: 'view', rights }).role, 'view', rights);
});

test('without "Preise" every price per kilogram goes, what only counts stays', async () => {
  const { replacerFor } = await import('../../layerholm/lib/core/view-visibility.js');
  const me = { role: 'workshop', areas: { prices: false } };
  /** The answer of this path as the account reads it. @param {string} path @param {object} data */
  const read = (path, data) => JSON.parse(JSON.stringify(data, replacerFor(me, `/api/${path}`)));
  assert.deepEqual(read('stockplus/prices', { checked: [{ date: 'd', per_kg: 20 }], per_kg_avg: 3 }), { checked: [{ date: 'd' }] });
  const board = { projects: [{ progress: { done: 1, total: 3 }, price: 5 }], sums: { quote: { n: 2 } } };
  assert.deepEqual(read('sales/board', board), { projects: [{ progress: { done: 1, total: 3 } }], sums: { quote: { n: 2 } } });
  assert.deepEqual(read('planned', { progress: { ready: 0, total: 2 } }), { progress: { ready: 0, total: 2 } });
  const badges = { badges: [{ value: 3, earned: true }], total: 11, earned: 1 };
  assert.deepEqual(read('badges', badges), badges);
});
