// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Page names of the own tab bar and the own start page: the server reads the old German names and the new English ones, stores and answers the new ones.
// An old stored value is read as the new one; the way back (names-rollback) is tested in tests/names-p4-legacy.test.mjs.
// Call: node tests/strip-legacy-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const dbFile = path.join(s.data, 'layerholm.db');
/** Stored text of a setting. @param {string} key @returns {string} */
/** Stored value of a setting. @param {string} key key @returns {string} */
const stored = (key) => { const d = new DatabaseSync(dbFile, { readOnly: true }); try {
    return String(d.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value);
  } finally { d.close(); } };
/** Overwrite the stored text of a setting (an old value as the previous version wrote it). @param {string} key @param {string} text @returns {void} */
const rewrite = (key, text) => { const d = new DatabaseSync(dbFile); try { d.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, key); } finally { d.close(); } };
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const put = await call('PUT', 'comfort/tabbar', { tabs: ['drucker', 'lager', 'auftraege'] });
  ok(put.status === 200 && put.body.tabs.join() === 'printer,stock,board', `Tab bar: old names in the request are answered as the new ones (${put.body.tabs})`);
  ok(/printer/.test(stored('tab_bars')) && !/drucker|lager|auftraege/.test(stored('tab_bars')), 'Tab bar: stored under the new names');
  const mixed = await call('PUT', 'comfort/tabbar', { tabs: ['lager', 'stock'] });
  ok(mixed.status === 400, 'Tab bar: an old and a new name of the same page count twice');
  rewrite('tab_bars', stored('tab_bars').replace('printer', 'drucker').replace('stock', 'lager').replace('board', 'auftraege'));
  ok((await call('GET', 'comfort/tabbar')).body.tabs.join() === 'printer,stock,board', 'Tab bar: an old stored value is read as the new names');

  const page = await call('PUT', 'comfort/startpage', { page: 'einkauf' });
  ok(page.status === 200 && page.body.page === 'purchase' && (await call('GET', 'comfort/startpage')).body.page === 'purchase', 'Start page: old name is answered as the new one');
  ok(/purchase/.test(stored('start_pages')) && !/einkauf/.test(stored('start_pages')), 'Start page: stored under the new name');
  rewrite('start_pages', stored('start_pages').replace('purchase', 'einkauf'));
  ok((await call('GET', 'comfort/startpage')).body.page === 'purchase', 'Start page: an old stored value is read as the new name');
  const all = (await call('GET', 'comfort/startpage?alle=1')).body;
  ok(all && Object.values(all).includes('purchase'), 'Start page: the admin overview also shows the new name');
  ok((await call('PUT', 'comfort/startpage', { page: 'order-mail' })).status === 200, 'Start page: a name with a hyphen is allowed');
  /** Status of the start page request. @param {string} page page name @returns {Promise<number>} */
  const putPage = async (page) => (await call('PUT', 'comfort/startpage', { page })).status;
  const bad = [await putPage('order--mail'), await putPage('-x'), await putPage('../x')];
  ok(bad.every((c) => c === 400), `Start page: a bad hyphen or a path is rejected (${bad})`);
} catch (e) { ok(false, `Error: ${e.message}`); }
finally { await s.stop(); }
