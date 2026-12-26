// german-all: allow legacy names (this test feeds the check with the old words and addresses it has to report)
// The checks of tools/guide-images.mjs find what made the script stale before: old pages, settings groups and styles, stored words of an
// old version, use of old addresses and sample data that was silently dropped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { databaseProblems, interfaceNames, seedProblems, shotProblems } from '../../tools/guide-images-check.mjs';

test('the names of the interface come from the source', () => {
  const names = interfaceNames();
  for (const page of ['stock', 'ams', 'printer', 'settings', 'projects', 'more', 'help', 'tablet']) assert.ok(names.pages.has(page), page);
  for (const group of ['others', 'features', 'printer', 'account', 'power', 'ki', 'backup']) assert.ok(names.groups.has(group), group);
  assert.ok(names.styles.has('workshop') && names.accents.has('own') && names.printerTabs.has('queue'));
});

test('old pages, groups, tabs, styles and accents in a shot are reported', () => {
  const stale = [
    { n: 'page', url: '/#lager' },
    { n: 'group', url: '/#settings?g=andere', clipD: 'details[data-grp="funk"]' },
    { n: 'tab', url: () => '/#printer?t=warteschlange' },
    { n: 'look', url: '/#stock', store: { uiPref: JSON.stringify({ style: 'werkstatt', accent: 'eigene', theme: 'zeit' }) } },
  ];
  const found = shotProblems(stale, {});
  for (const part of ['no page #lager', 'group andere', 'group funk', 'tab warteschlange', 'style werkstatt', 'choice eigene', 'theme zeit']) {
    assert.ok(found.some((p) => p.includes(part)), `${part}: ${found.join(' | ')}`);
  }
  assert.deepEqual(shotProblems([{ n: 'fine', url: '/#settings?g=others', clipD: 'details[data-grp="others"]' }], {}), []);
});

test('a stored word of an old version in the database is reported', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE wishes (purpose TEXT); INSERT INTO wishes VALUES ('draussen'), ('outdoor')");
  assert.deepEqual(databaseProblems(db), ['wishes.purpose holds the old word draussen']);
  db.close();
});

test('old addresses and dropped sample data are reported', async () => {
  /** The app after a run of the old script: one old address counted, every list empty. */
  const api = async (method, address) => (address === 'status' ? { legacy_use: { api_paths: [{ old: 'pforte/gaeste', new: 'gateway/guests' }], read: [] } } : []);
  const found = await seedProblems(api, ['/api/public/einladung/abc', '/api/wishes']);
  assert.ok(found.includes('old name used: pforte/gaeste (now gateway/guests)'), found.join('\n'));
  assert.ok(found.some((p) => p.startsWith('old gateway address: /api/public/einladung/')), found.join('\n'));
  assert.ok(!found.includes('old gateway address: /api/wishes'));
  assert.ok(found.some((p) => p.startsWith('sample data: two permanent guests')));
});
