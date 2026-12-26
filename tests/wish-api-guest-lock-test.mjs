// s13a-2: an API key decides nothing and writes nothing that reaches a guest of the gateway. A real gateway and app run; every route on one wish
// (WISH_ID_ROUTES) is called with a write key and then the guest looks at their wish: nothing may have changed. A route that is new in the table has no
// line in EXPECTED and turns this test red. Also: "Fertig bis" over the generic project route, the gateway routes and the MCP tools.
// Counter-check: the same calls of the workshop change what the guest sees; without the lock in print-wishes.js the key's answer reaches the guest.
// Usage: node tests/wish-api-guest-lock-test.mjs
import fs from 'node:fs';
import { setFeatures, ok } from './helpers.mjs';
import { guestInvite, setupConnected, startWithApp, syncRounds } from './gateway-helpers.mjs';
import { WISH_ID_ROUTES } from '../layerholm/lib/printing/print-wishes.js';

const DAY = 24 * 3600 * 1000;
/** Date n days from now. @param {number} n */
const later = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const SECRET = 'VOM-SCHLUESSEL-7Q';
/** The decision per route (the table in print-wishes.js must match) and a body that would change something for the guest. */
const EXPECTED = {
  'GET file': { api: 'read' }, 'GET thumb': { api: 'read' }, 'GET mesh': { api: 'read' }, 'GET image': { api: 'read' }, 'GET photo': { api: 'read' },
  'GET appointment': { api: 'read' },
  'PUT ': { api: 'locked', bodies: [{ answer: SECRET }, { status: 'rejected', reason: SECRET }, { status: 'accepted' }, { status: 'collected' },
    { status: 'query', answer: SECRET }] },
  'DELETE ': { api: 'locked' },
  'POST appointment': { api: 'locked', bodies: [{ done_by: later(9) }, { done_by: null }] },
  'POST plan': { api: 'locked' }, 'POST project': { api: 'locked' },
  'POST question': { api: 'locked', bodies: [{ text: SECRET }, { text: SECRET, kind: 'info' }] },
  'POST material': { api: 'locked', bodies: [{ material: 'PETG' }] },
  'POST parts': { api: 'locked', bodies: [{ parts: [{ qty: 1, material: 'PETG', color: SECRET }] }] },
  'POST file': { api: 'open' }, 'POST scan': { api: 'open' }, 'POST library': { api: 'open' }, 'POST printfile': { api: 'open', bodies: [{ planned_ids: [1] }] },
};

const h = await startWithApp('lh-api-lock-');
const { call } = h;
try {
  await setupConnected(h, setFeatures);
  await setFeatures(call, { api_keys: true, wish_dates: true, mcp: true, delivery_date: true, wish_progress: true, library: true });
  const anna = await guestInvite(call, h.guest, 'Anna');
  await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 2, wanted_by: later(20) }, anna.cookie);
  ok(await h.waitUntil(async () => !!(await h.appWish('Vase'))), 'the wish reaches the app');
  const id = (await h.appWish('Vase')).id;
  const key = (await call('POST', 'interface/keys', { name: 'script', rights: 'write' })).body.key;
  ok(!!key, 'write key created');
  /** Request with the API key. */
  const api = async (m, p, body) => {
    const r = await fetch(`${h.app.H}/api/${p}`, { method: m, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, text: await r.text() };
  };
  const wishRef = (await h.appWish('Vase')).gateway_ref;
  /** What the guest sees, without timestamps. */
  const guestView = async () => {
    await syncRounds(call);
    const data = await h.gatewayWish(anna.cookie, wishRef);
    return JSON.stringify(data, (k, v) => (/_at$|^rev$|unread|^read/.test(k) ? undefined : v));
  };

  const got = Object.keys(EXPECTED).sort(), table = Object.keys(WISH_ID_ROUTES).sort();
  ok(JSON.stringify(got) === JSON.stringify(table), `every wish route has a decision in this test (${table.join(', ')})`);
  ok(table.every((k) => WISH_ID_ROUTES[k] === EXPECTED[k]?.api), 'the table and this test decide alike');

  const before = await guestView();
  const locked = [];
  for (const [route, rule] of Object.entries(EXPECTED)) {
    if (rule.api !== 'locked') continue;
    const [method, sub] = route.split(' ');
    for (const body of rule.bodies || [{}]) {
      const r = await api(method, `wishes/${id}${sub ? `/${sub}` : ''}`, method === 'DELETE' ? undefined : body);
      if (r.status !== 403 || !/beim Gast ankommt/.test(r.text)) locked.push(`${route} ${JSON.stringify(body)} -> ${r.status} ${r.text.slice(0, 80)}`);
    }
  }
  ok(!locked.length, `every locked route answers the write key with 403 and the reason${locked.length ? `: ${locked.join(' | ')}` : ''}`);
  ok((await guestView()) === before, 'the guest sees no change after all attempts of the key');
  // open routes: not refused because of the guest
  const stl = 'solid a\nfacet normal 0 0 1\n outer loop\n  vertex 0 0 0\n  vertex 1 0 0\n  vertex 0 1 0\n endloop\nendfacet\nendsolid a\n';
  const upload = await fetch(`${h.app.H}/api/wishes/${id}/file?name=a.stl`,
    { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/octet-stream' }, body: stl });
  ok(upload.status !== 403, `open route file upload works for the key (${upload.status})`);
  for (const sub of ['scan', 'library', 'printfile']) {
    const r = await api('POST', `wishes/${id}/${sub}`, EXPECTED[`POST ${sub}`].bodies?.[0] || {});
    ok(r.status !== 403, `open route ${sub} is not refused (${r.status})`);
  }
  ok((await guestView()) === before, 'the open routes change nothing for the guest');
  // read state and "seen" go on: they do not reach the guest
  ok((await api('PUT', `wishes/${id}`, { read_until: true })).status === 200, 'the read state may be set by the key');

  // the workshop (counter-check) accepts and answers: the guest sees it, and the project gets a date
  ok((await call('POST', `wishes/${id}/plan`, {})).status === 200, 'the workshop accepts');
  ok((await call('POST', `wishes/${id}/appointment`, { done_by: later(10) })).status === 200, 'the workshop sets "Fertig bis"');
  ok((await guestView()) !== before, 'counter-check: the changes of the workshop reach the guest');
  const project = (await call('GET', 'wishes')).body.items.find((w) => w.id === id).project_id;
  const current = (await call('GET', `projects/${project}`)).body;
  const moved = await api('PUT', `projects/${project}`, { name: current.name, due_date: later(30) });
  ok(moved.status === 403 && /beim Gast ankommt/.test(moved.text), `"Fertig bis" over the project route is refused (${moved.status})`);
  ok((await api('PUT', `projects/${project}`, { name: current.name, due_date: null })).status === 403, 'clearing it is refused too');
  ok((await api('PUT', `projects/${project}`, { name: current.name, due_date: current.due_date })).status === 200, 'the unchanged date stays allowed');
  ok((await call('GET', `projects/${project}`)).body.due_date === later(10), 'the date is unchanged');
  ok((await api('PUT', `projects/${project}`, { name: current.name, stage: 'finished' })).status === 200, 'the stage of the project stays open to the key');
  ok(await h.waitUntil(async () => (await h.appWish('Vase')).status === 'printed'), 'and the wish follows it ("gedruckt")');

  // gateway routes: all writing is refused to a key
  const gatewayWrites = [['PUT', `gateway/wish/${id}/pickup`], ['PUT', `gateway/wish/${id}/photo`], ['DELETE', `gateway/wish/${id}/photo`], ['POST', 'gateway/wishes'],
    ['PUT', 'gateway/catalog'], ['POST', 'gateway/guests']];
  for (const [m, p] of gatewayWrites) ok((await api(m, p, {})).status === 403, `key: ${m} ${p} refused`);
  // MCP: the only tool that writes is the shopping list; a new tool needs a decision here
  const rpc = await fetch(`${h.app.H}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  const tools = (await rpc.json()).result.tools.map((t) => t.name).sort();
  const known = ['print_queue', 'printer_status', 'recent_prints', 'shopping_list', 'shopping_list_add', 'stock_overview', 'stock_search'];
  ok(JSON.stringify(tools) === JSON.stringify(known), `MCP tools are known, none touches a wish (${tools.join(', ')})`);
} finally { await h.stopServers(); }
