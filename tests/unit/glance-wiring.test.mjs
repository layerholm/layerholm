// A new tile of the dashboard or a new source of „Wartet auf dich“ is complete: its function keys exist, the page can draw it and the server can fill it.
// An unknown function key counts as "on", a tile without a body is left out silently, so only this test reports it.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { FEATURES } from '../../layerholm/lib/core/features.js';
import { GLANCE_TILES } from '../../layerholm/lib/core/glance.js';
import { createTileLoaders } from '../../layerholm/lib/core/glance-tiles.js';
import { WAITING_SOURCES } from '../../layerholm/lib/core/waiting-sources.js';
import { glanceSources } from '../../layerholm/lib/guests/friends.js';
import { loadScripts } from './browser-source.mjs';

const KEYS = new Set(FEATURES.map((f) => f.key));
/** Tiles the page fills itself: the server has no loader for them. */
const FILLED_BY_PAGE = ['what_costs', 'next_print'];

test('tiles and waiting sources only name functions that exist', () => {
  const named = [...GLANCE_TILES.flatMap((t) => [...t.feats, ...(t.also || [])].map((k) => `tile ${t.id}: ${k}`)),
    ...WAITING_SOURCES.flatMap((s) => s.feats.map((k) => `waiting source ${s.id}: ${k}`))];
  assert.ok(named.length > GLANCE_TILES.length, 'keys found');
  assert.deepEqual(named.filter((line) => !KEYS.has(line.split(': ')[1])), []);
});

test('every tile has a title, a link, a body in public/glance.js and data from the server', () => {
  const page = loadScripts(['glance.js'], { ROUTES: {} });
  const titles = vm.runInContext('GLANCE_TITLES', page), links = vm.runInContext('GLANCE_LINKS', page), bodies = vm.runInContext('GLANCE_BODY', page);
  const loaders = createTileLoaders(/** @type {any} */ ({ db: new DatabaseSync(':memory:') }));
  for (const { id } of GLANCE_TILES) {
    assert.ok(titles[id], `${id}: title in GLANCE_TITLES`);
    assert.equal(typeof links[id], 'string', `${id}: link in GLANCE_LINKS ('' for none)`);
    assert.equal(typeof bodies[id], 'function', `${id}: drawing in GLANCE_BODY`);
    if (!FILLED_BY_PAGE.includes(id)) assert.equal(typeof loaders[id], 'function', `${id}: loader in lib/core/glance-tiles.js`);
  }
});

test('every waiting source belongs to a section of the page', () => {
  const page = loadScripts(['waiting.js'], { ROUTES: {} });
  const sorted = vm.runInContext('WAITING_KINDS.flatMap((k) => k.sources)', page);
  assert.deepEqual(WAITING_SOURCES.map((s) => s.id).filter((id) => !sorted.includes(id)), []);
});

test('help and function description name the tiles that came later', () => {
  const overview = FEATURES.find((f) => f.key === 'overview')?.description || '';
  const help = loadScripts(['search-words.js', 'terms.js', 'help-data.js', 'help-faq-1.js', 'help-faq-2.js'], { terms: String });
  const answer = String(vm.runInContext("HELP_DATA.faq.find((q) => q[1] === 'Wie stelle ich die Startübersicht ein?')[2]", help));
  for (const tile of ['Wartet auf dich', 'Nächster Druck', 'Fertige Teile']) {
    assert.ok(overview.includes(tile), `description of „Startübersicht“: ${tile}`);
    assert.ok(answer.includes(tile), `help: ${tile}`);
  }
});

test('a printer that is not connected brings no last state to the dashboard: the tile says „Nicht verbunden“, not „bereit“ or „druckt“', () => {
  const print = { state: 'RUNNING', state_label: 'last report', remaining_min: 40 };
  const core = { printersOverview: () => [{ id: 1, name: 'Prusa', connected: false, state: 'RUNNING', percent: 50 },
    { id: 2, name: 'Voron', connected: true, state: 'RUNNING', percent: 50 }],
  runtimes: new Map([1, 2].map((id) => [id, { conn: { live: () => ({ print }) } }])) };
  const [off, on] = glanceSources(/** @type {any} */ (core)).printers();
  assert.deepEqual([off.state_label, off.percent, off.remaining_min], [null, null, null]);
  assert.deepEqual([on.state_label, on.percent, on.remaining_min], ['last report', 50, 40]);
});
