// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Unit test: table of old API field names (lib/http/field-aliases.tsv, R32 package P0c): parse, match routes, rename in body and query,
// count and log. The real table has no renames yet, so every rule here is a probe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fieldAliasParse, fieldAliasPlan, fieldAliasBegin, fieldAliasBody, fieldAliasLogger, FIELD_ALIASES } from '../../layerholm/lib/http/field-aliases.js';
import { DEVICE_PATHS } from '../../layerholm/lib/util/device-routes.js';
import { legacyUseReport } from '../../layerholm/lib/core/legacy-use.js';

const TABLE = fieldAliasParse([
  '# comment', '',
  'POST probe/*\told_state\tstate\tbody\tpermanent',
  'POST probe/*\told_kind\tkind\tdeep\tuebergang',
  'GET probe\told_from\tfrom\tquery\tuebergang',
  '**\told_global\tglobal_new\tbody\tuebergang',
  'PUT probe/**\told_rest\trest_new\tbody,query\tuebergang',
  'broken line', 'POST x\tsame\tsame\tbody', 'POST x\t__proto__\tok\tbody', 'POST x\ta\tb\telsewhere',
].join('\n'));

test('fieldAliasParse: comments and empty lines are skipped, invalid lines are dropped', () => {
  assert.equal(TABLE.length, 5);
  assert.deepEqual([TABLE[0].method, TABLE[0].segs, TABLE[0].lasting, TABLE[0].body, TABLE[0].deep], ['POST', ['probe', '*'], true, true, false]);
  assert.equal(TABLE[1].deep && TABLE[1].body, true, 'deep implies body');
  assert.equal(TABLE[3].segs.length, 0, 'a lone ** is every route');
});

test('fieldAliasPlan: method, segments, * and ** decide which rules apply', () => {
  /** Old fields of the body plan, sorted. @param {string} m method @param {string[]} parts path parts @returns {string} */
  const olds = (m, parts) => [...(fieldAliasPlan(m, parts, TABLE)?.body.keys() ?? [])].sort().join(',');
  assert.equal(olds('POST', ['probe', '7']), 'old_global,old_kind,old_state');
  assert.equal(olds('GET', ['probe', '7']), 'old_global');
  assert.equal(olds('POST', ['probe']), 'old_global', '* needs exactly one segment');
  assert.equal(olds('PUT', ['probe', 'a', 'b']), 'old_global,old_rest');
  assert.equal(olds('PUT', ['probe']), 'old_global,old_rest', 'a trailing ** also fits no further segment');
  assert.equal(fieldAliasPlan('GET', ['other'], TABLE.slice(0, 3)), null, 'no rule, no plan');
});

test('fieldAliasPlan: for one old field the more specific rule wins', () => {
  const t = fieldAliasParse('**\tf\tglobal\tbody\tuebergang\nPOST a\tf\tmine\tbody\tuebergang\nPOST a/**\tf\trest\tbody\tuebergang');
  assert.equal(fieldAliasPlan('POST', ['a'], t).body.get('f').new, 'mine');
  assert.equal(fieldAliasPlan('POST', ['a', 'b'], t).body.get('f').new, 'rest');
  assert.equal(fieldAliasPlan('GET', ['a'], t).body.get('f').new, 'global');
});

/**
 * Run a body through the plan of a request, like the chain and readBody do.
 * @param {string} method method
 * @param {string[]} parts path parts
 * @param {any} body body
 * @returns {any} the rewritten body
 */
function through(method, parts, body) {
  const req = {};
  fieldAliasBegin(req, method, parts, new URL('http://x/'), TABLE);
  return fieldAliasBody(req, body);
}

test('fieldAliasBody: old field becomes new, values stay, others stay; when both are sent the new one wins', () => {
  assert.deepEqual(through('POST', ['probe', '1'], { old_state: 'a', other: 1 }), { state: 'a', other: 1 });
  assert.deepEqual(through('POST', ['probe', '1'], { old_state: 'old', state: 'new' }), { state: 'new' });
  assert.deepEqual(through('POST', ['probe', '1'], { state: 'new' }), { state: 'new' }, 'new names pass untouched');
  assert.deepEqual(through('POST', ['probe', '1'], { old_state: null }), { state: null });
});

test('fieldAliasBody: top level only unless the rule is deep; deep reaches objects and lists, not beyond 12 levels', () => {
  assert.deepEqual(through('POST', ['probe', '1'], { old_state: 1, inner: { old_state: 2 } }), { state: 1, inner: { old_state: 2 } });
  assert.deepEqual(through('POST', ['probe', '1'], { rows: [{ old_kind: 'x' }, { kind: 'y', old_kind: 'z' }], o: { p: { old_kind: 1 } } }),
    { rows: [{ kind: 'x' }, { kind: 'y' }], o: { p: { kind: 1 } } });
  assert.deepEqual(through('POST', ['probe', '1'], [{ old_state: 1 }, { old_state: 2 }]), [{ state: 1 }, { state: 2 }], 'a top level list counts per entry');
  let deep = { old_kind: 'bottom' };
  for (let i = 0; i < 20; i++) deep = { n: deep };
  const out = JSON.stringify(through('POST', ['probe', '1'], deep));
  assert.ok(out.includes('old_kind') && !out.includes('"kind"'), 'too deep is left alone');
  let nest = [];
  for (let i = 0; i < 100000; i++) nest = [nest];
  assert.doesNotThrow(() => through('POST', ['probe', '1'], { nest }), 'endless nesting does not overflow the stack');
});

test('fieldAliasBody: without a plan nothing changes (not signed in, no rule, wrong method); __proto__ is never a name', () => {
  const req = {};
  assert.deepEqual(fieldAliasBody(req, { old_state: 1 }), { old_state: 1 }, 'no fieldAliasBegin = refused or anonymous request');
  assert.deepEqual(through('GET', ['probe', '1'], { old_state: 1 }), { old_state: 1 }, 'POST rule does not fire on GET');
  assert.deepEqual(through('POST', ['probe', '1'], JSON.parse('{"__proto__": 1, "old_state": 2}')).state, 2);
  assert.equal(({}).state, undefined, 'Object.prototype is clean');
});

test('fieldAliasBegin: query fields are renamed (all values), the new one wins, req.url follows', () => {
  const url = new URL('http://x/api/probe?old_from=1&old_from=2&keep=3');
  const req = { url: '/api/probe?old_from=1&old_from=2&keep=3' };
  assert.equal(fieldAliasBegin(req, 'GET', ['probe'], url, TABLE), true);
  assert.deepEqual(url.searchParams.getAll('from'), ['1', '2']);
  assert.equal(url.searchParams.has('old_from'), false);
  assert.equal(req.url, '/api/probe?keep=3&from=1&from=2');
  const both = new URL('http://x/api/probe?old_from=1&from=9');
  fieldAliasBegin({ url: '' }, 'GET', ['probe'], both, TABLE);
  assert.deepEqual([...both.searchParams], [['from', '9']]);
  assert.equal(fieldAliasBegin({ url: '' }, 'GET', ['probe'], new URL('http://x/api/probe?from=1'), TABLE), false);
});

test('use of an old field is counted for Mehr > Status > Alte Namen, a new field is not', () => {
  const key = 'Feld POST probe/*: old_state';
  /** Count of the probe field on the status page. @returns {number} */
  const count = () => legacyUseReport().api_paths.find((p) => p.old === key)?.count ?? 0;
  const before = count();
  through('POST', ['probe', '1'], { state: 'new' });
  assert.equal(count(), before, 'new name: no count');
  through('POST', ['probe', '1'], { old_state: 'x' });
  through('POST', ['probe', '2'], { old_state: 'y' });
  assert.equal(count(), before + 2);
  assert.equal(legacyUseReport().api_paths.find((p) => p.old === key).new, 'state');
});

test('fieldAliasLogger: one line per field and hour, capped per period', () => {
  const lines = [];
  let at = 0;
  const log = fieldAliasLogger({ log: lines.push.bind(lines), everyMs: 1000, now: () => at, maxLines: 3 });
  assert.equal(log(TABLE[0]), true);
  assert.equal(log(TABLE[0]), false, 'same field, same period');
  assert.equal(log(TABLE[1]), true);
  assert.equal(log(TABLE[2]), true);
  assert.equal(log(TABLE[3]), false, 'cap reached');
  at = 1500;
  assert.equal(log(TABLE[0]), true, 'next period');
  assert.match(lines[0], /^Hinweis: Altes API-Feld old_state \(POST probe\/\*\) ist veraltet, bitte state verwenden/);
});

/** Scale routes that only the browser calls (a device key is refused there); every other scale route is a device way and stays frozen. */
const BROWSER_ONLY_SCALE = ['scale/config', 'scale/rest'];

test('real table: no device way is aliased (scale, spooltag, v1), the browser-only scale routes are', () => {
  for (const r of FIELD_ALIASES) {
    const path = `/api/${r.route.replace(/^[A-Z]+ /, '')}`;
    const hit = DEVICE_PATHS.some((w) => (typeof w.path === 'string' ? w.path === path : w.path.test(path)));
    assert.equal(hit, false, `${r.route} is a device way: the firmware sends its own names there`);
  }
  assert.ok(FIELD_ALIASES.some((r) => r.route === 'PUT scale/config'), 'B2 rows exist');
});

// source guard: contract on the shipped alias table: the app's parser is run on the whole file and must accept every line
test('real table: valid lines only, no duplicate (route, old), no old name that is also a new name on the same route', () => {
  const text = fs.readFileSync(new URL('../../layerholm/lib/http/field-aliases.tsv', import.meta.url), 'utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  assert.equal(fieldAliasParse(text).length, lines.length, 'every non-comment line of the file is a valid rule');
  const seen = new Set();
  for (const r of FIELD_ALIASES) {
    assert.equal(seen.has(`${r.route} ${r.old}`), false, `${r.route} ${r.old} twice`);
    seen.add(`${r.route} ${r.old}`);
    assert.equal(FIELD_ALIASES.some((o) => o.route === r.route && o.old === r.new), false, `${r.route}: ${r.new} is new and old at once (renamed twice)`);
    const path = r.route.replace(/^[A-Z]+ /, '');
    assert.doesNotMatch(path, /^(spooltag|v1)\b/, 'device routes are frozen (firmware keeps its names)');
    if (/^scale\b/.test(path)) assert.ok(BROWSER_ONLY_SCALE.includes(path), `${path}: only the browser-only scale routes may be aliased`);
  }
});

/** Real table: run a body through the plan of a signed-in request (real rules, no probe). @param {string} method @param {string[]} parts @param {any} body @returns {any} */
const real = (method, parts, body) => {
  const req = {};
  fieldAliasBegin(req, method, parts, new URL('http://x/'));
  return fieldAliasBody(req, body);
};

test('map rule: the field is renamed, an object inside is a free map keyed by data and keeps its keys; a list is still walked', () => {
  const t = fieldAliasParse('POST m\told_answers\tanswers\tdeep,map\tuebergang\nPOST m\told_kind\tkind\tdeep\tuebergang');
  /** Run a body through the probe table. @param {any} body @returns {any} */
  const run = (/** @type {any} */ body) => { const req = {}; fieldAliasBegin(req, 'POST', ['m'], new URL('http://x/'), t); return fieldAliasBody(req, body); };
  assert.deepEqual(run({ old_answers: { old_kind: 'a', other: 'b' } }), { answers: { old_kind: 'a', other: 'b' } }, 'old field name, keys of the map untouched');
  assert.deepEqual(run({ answers: { old_kind: 'a' } }), { answers: { old_kind: 'a' } }, 'new field name: the map is opaque as well');
  assert.deepEqual(run({ q: [{ old_answers: [{ old_kind: 1 }] }] }), { q: [{ answers: [{ kind: 1 }] }] }, 'a list under the same name is walked');
  assert.equal(fieldAliasParse('POST m\ta\tb\tmap\tuebergang')[0].body, true, 'map alone still renames the field at the top level');
});

test('real table, catalog: IDs spelled like an old field survive for a new and for an old client, a real old client is still translated', () => {
  const ids = { kurz: 'punkte', punkte: 'kurz', ausschluss: 'fragen' }; // question ID -> answer ID, spelled like old fields
  assert.deepEqual(real('POST', ['gateway', 'catalog', 'preview'], { answers: { ...ids } }), { answers: ids }, 'new client: question IDs stay');
  assert.deepEqual(real('POST', ['gateway', 'catalog', 'preview'], { antworten: { ...ids } }), { answers: ids }, 'old client: only the field is renamed, the IDs stay');
  const newCatalog = { catalog: { questions: [{ id: 'kurz', text: 'T', answers: [{ id: 'punkte', text: 'A', points: { PLA: 1 }, exclude: [], query: false, short: 'k' }] }] } };
  assert.deepEqual(real('PUT', ['gateway', 'catalog'], structuredClone(newCatalog)), newCatalog, 'new client saves a catalog with IDs kurz and punkte: unchanged');
  const old = { katalog: { fragen: [{ id: 'kurz', text: 'T', antworten: [{ id: 'punkte', text: 'A', punkte: { PLA: 1 }, ausschluss: [], rueckfrage: false, kurz: 'k' }] }] } };
  assert.deepEqual(real('PUT', ['gateway', 'catalog'], old), newCatalog, 'old client with katalog/fragen is translated as before');
  const preview = real('POST', ['gateway', 'catalog', 'preview'], { ...structuredClone(old), antworten: { kurz: 'punkte' } });
  assert.deepEqual(preview, { ...newCatalog, answers: { kurz: 'punkte' } }, 'old preview: catalog translated, answer map keeps the ID kurz');
});

test('real table: every deep rule names fixed fields; a free map (field with map) is only the preview answers', () => {
  const deep = FIELD_ALIASES.filter((r) => r.deep);
  assert.ok(deep.length > 0);
  assert.deepEqual(FIELD_ALIASES.filter((r) => r.map).map((r) => r.route + ' ' + r.old), ['POST gateway/catalog/preview antworten']);
});
