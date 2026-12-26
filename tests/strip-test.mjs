// Own bottom bar per account (feature "bottom_bar"): two users with different choices, roles "view"/"workshop"
// see only what is allowed, feature off → default, invalid entries rejected. Own server via startServer().
import fs from 'node:fs';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { STRIP_AREAS, STRIP_MAX, stripCheck } from '../layerholm/lib/core/toolbar.js';
import { APP, ok, startServer, client } from './helpers.mjs';
import { routeNew } from '../layerholm/lib/core/route-names.js';

// ---------- UI and server know the same areas ----------
const ui = fs.readFileSync(`${APP}/public/tabbar.js`, 'utf8');
const block = ui.slice(ui.indexOf('const TOOLBAR_CHOICE'), ui.indexOf('const TOOLBAR_MORE_TILE'));
const uiKeys = [...block.matchAll(/^\s+\['([\w-]+)', '/gm)].map((m) => m[1]);
// source guard: contract of page and server. Both keep a list of the areas of the strip; keys and order have to agree
ok(uiKeys.length > 10 && uiKeys.join() === Object.keys(STRIP_AREAS).join(), `areas equal in public/tabbar.js and lib/core/toolbar.js (${uiKeys.length})`);
// Feature list: one source for server and browser (lib/core/features.js, sent to the browser via GET settings → features)
const { FEATURES: FEATURES } = await import('../layerholm/lib/core/features.js');
const routeFeat = Object.fromEntries(FEATURES.flatMap((f) => (f.routes || []).map((r) => [r, f.key])));
const wrongFeat = Object.entries(STRIP_AREAS).filter(([k, f]) => (routeFeat[k] || '') !== f);
ok(!wrongFeat.length, `feature per area as routes in lib/core/features.js${wrongFeat.length ? `: ${wrongFeat.map(([k]) => k).join(', ')}` : ''}`);
const stripFeat = FEATURES.find((f) => f.key === 'bottom_bar');
ok(!!stripFeat && stripFeat.defaultOn !== false, 'feature "bottom_bar" can be switched off, default on');
const allOn = () => true;
ok(stripCheck(['stock', 'stock'], 'admin', allOn).error, 'doppelt abgelehnt (Prüffunktion)');
ok(stripCheck(Array(STRIP_MAX + 1).fill(0).map((_, i) => Object.keys(STRIP_AREAS)[i]), 'admin', allOn).error, `more than ${STRIP_MAX} rejected (check function)`);
ok(stripCheck(['__proto__'], 'admin', allOn).error && stripCheck(['constructor'], 'admin', allOn).error, '__proto__/constructor rejected');

// ---------- server ----------
const s = await startServer();
const { B } = s;
const call = client(s.H, { whoFirst: true });
/**
 * Switch features on or off in the settings (the others stay).
 * @param {Record<string, boolean>} f features
 * @returns {Promise<void>}
 */
async function setFeatures(f) {
  const st = (await call('admin', 'GET', 'settings')).body;
  await call('admin', 'PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), ...f } } });
}
/**
 * Create an account and log in with it.
 * @param {string} name name
 * @param {string} role role
 * @returns {Promise<number>} status of the login
 */
async function newUser(name, role) {
  const pw = crypto.randomBytes(9).toString('hex');
  await call('admin', 'POST', 'users', { name, password: pw, role });
  return (await call(name, 'POST', 'auth/login', { name, password: pw })).status;
}
try {
  await call('admin', 'POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  ok((await call('admin', 'GET', 'comfort/tabbar')).body.tabs === null, 'without an own choice: default (tabs null)');
  await setFeatures({ invoicing: true, customers: true, board: true, tablet: true });
  ok(await newUser('anna', 'workshop') === 200 && await newUser('bert', 'workshop') === 200 && await newUser('zoe', 'view') === 200, 'accounts anna, bert (workshop) and zoe (view) logged in');

  // two users, different choices
  const a = await call('anna', 'PUT', 'comfort/tabbar', { tabs: ['printer', 'projects', 'board', 'invoices'] });
  const b = await call('bert', 'PUT', 'comfort/tabbar', { tabs: ['stock', 'calendar', 'tablet'] });
  ok(a.status === 200 && b.status === 200, `both saved (${a.status}/${b.status})`);
  ok((await call('anna', 'GET', 'comfort/tabbar')).body.tabs.join() === 'printer,projects,board,invoices', 'anna gets her bar in her order');
  ok((await call('bert', 'GET', 'comfort/tabbar')).body.tabs.join() === 'stock,calendar,tablet', 'bert gets his own');
  ok((await call('admin', 'GET', 'comfort/tabbar')).body.tabs === null, 'admin stays with the default');
  const st = (await call('anna', 'GET', 'settings')).body;
  ok(!('tab_bars' in st), 'the choice of the others does not leave via GET settings');

  // role "view": no customers/invoices, otherwise allowed
  ok((await call('zoe', 'PUT', 'comfort/tabbar', { tabs: ['stock', 'invoices'] })).status === 400, 'Ansicht: Rechnungen abgelehnt');
  ok((await call('zoe', 'PUT', 'comfort/tabbar', { tabs: ['customers'] })).status === 400, 'Ansicht: Kunden abgelehnt');
  const z = await call('zoe', 'PUT', 'comfort/tabbar', { tabs: ['ams', 'printer', 'analysis'] });
  ok(z.status === 200 && (await call('zoe', 'GET', 'comfort/tabbar')).body.tabs.join() === 'ams,printer,analysis', 'view may save its own bar (only what is allowed)');
  ok((await call('anna', 'PUT', 'comfort/tabbar', { tabs: ['printer', 'customers', 'invoices'] })).status === 200, 'Werkstatt darf Kunden und Rechnungen');
  await call('anna', 'PUT', 'comfort/tabbar', { tabs: ['printer', 'projects', 'board', 'invoices'] });

  // invalid input
  for (const [tabs, what] of [[['stock', 'no-such'], 'unbekannter Bereich'], [['stock', 'stock'], 'duplicate'], [['stock', 'ams', 'printer', 'purchase', 'library', 'projects'], 'sechs Bereiche'],
    ['stock', 'keine Liste'], [[1, 2], 'Zahlen'], [['more'], '„Mehr“ selbst'], [['__proto__'], '__proto__']]) {
    ok((await call('anna', 'PUT', 'comfort/tabbar', { tabs })).status === 400, `rejected: ${what}`);
  }
  ok((await call('anna', 'GET', 'comfort/tabbar')).body.tabs.length === 4, 'unchanged after rejections');

  // feature of an area off → drops out of the bar, saving it is rejected
  await setFeatures({ invoicing: false });
  ok((await call('anna', 'GET', 'comfort/tabbar')).body.tabs.join() === 'printer,projects,board', 'invoices switched off → drops out of anna\'s bar');
  ok((await call('anna', 'PUT', 'comfort/tabbar', { tabs: ['invoices'] })).status === 400, 'ausgeschalteter Bereich abgelehnt');
  await setFeatures({ tablet: false, calendar: false });
  ok((await call('bert', 'GET', 'comfort/tabbar')).body.tabs.join() === 'stock', 'bert: Tablet und Kalender aus → nur Lager übrig');
  await setFeatures({ tablet: true, calendar: true, invoicing: true });

  // feature "bottom_bar" off → everyone default, saving blocked; on again → the choice is still there
  await setFeatures({ bottom_bar: false });
  const off = (await call('anna', 'GET', 'comfort/tabbar')).body;
  ok(off.tabs === null && off.on === false, 'feature off → default for everyone');
  ok((await call('anna', 'PUT', 'comfort/tabbar', { tabs: ['stock'] })).status === 403, 'feature off → saving rejected (403, the bar itself stays readable)');
  await setFeatures({ bottom_bar: true });
  ok((await call('anna', 'GET', 'comfort/tabbar')).body.tabs.length === 4, 'feature on again → own choice is back');

  // restore the default
  ok((await call('bert', 'PUT', 'comfort/tabbar', { tabs: null })).body.tabs === null && (await call('bert', 'GET', 'comfort/tabbar')).body.tabs === null, 'bert: default restored');
  ok((await call('anna', 'GET', 'comfort/tabbar')).body.tabs.length === 4, 'anna not affected');
  ok((await call('guest', 'GET', 'comfort/tabbar')).status === 401, 'no access without login');

  // body is no object → 400 instead of a server error (bar and start page)
  for (const body of [null, 5, 'text']) {
    ok((await call('anna', 'PUT', 'comfort/tabbar', body)).status === 400 && (await call('anna', 'PUT', 'comfort/startpage', body)).status === 400, `body ${JSON.stringify(body)} → 400 (bar, start page)`);
  }
  // API key with read right: reading yes, setting bar/start page no
  await setFeatures({ api_keys: true });
  const key = (await call('admin', 'POST', 'interface/keys', { name: 'read', rights: 'read' })).body.key;
  const viaKey = async (m, p, body) => (await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: body === undefined ? undefined : JSON.stringify(body) })).status;
  ok(await viaKey('GET', 'comfort/tabbar') === 200, 'key: GET bar allowed');
  const kl = await viaKey('PUT', 'comfort/tabbar', { tabs: ['stock'] }), ks = await viaKey('PUT', 'comfort/startpage', { page: 'stock' });
  ok(kl === 403 && ks === 403, `key (read right): setting bar/start page forbidden (${kl}/${ks})`);
  // save at the same time: neither overwrites the other (read the state only after the load)
  for (let i = 0; i < 5; i++) {
    const want = [['printer', 'stock'], ['ams', 'calendar']];
    await Promise.all([call('anna', 'PUT', 'comfort/tabbar', { tabs: want[i % 2] }), call('bert', 'PUT', 'comfort/tabbar', { tabs: want[(i + 1) % 2] })]);
    const [ga, gb] = [(await call('anna', 'GET', 'comfort/tabbar')).body.tabs, (await call('bert', 'GET', 'comfort/tabbar')).body.tabs];
    if (!(ga && gb && ga.join() === want[i % 2].join() && gb.join() === want[(i + 1) % 2].join())) { ok(false, `saved at the same time, round ${i}: ${ga} / ${gb}`); break; }
    if (i === 4) ok(true, 'saving by two accounts at the same time: both choices stay (5 rounds)');
  }
} catch (e) { console.log('ERROR', e.message); process.exitCode = 1; }
finally {
  const errs = s.log().split('\n').filter((l) => /error|exception/i.test(l)); if (errs.length) console.log('Log:', errs.slice(0, 8).join('\n'));
  await s.stop();
}
