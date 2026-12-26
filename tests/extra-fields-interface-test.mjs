// Extra fields, API keys + webhooks (fake receiver), MCP
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, startServer, client, waitUntil } from './helpers.mjs';
// Fake receiver for webhooks
const got = [];
const rx = http.createServer((req, res) => { const c = []; req.on('data', (x) => c.push(x)); req.on('end', () => { got.push({ h: req.headers, body: Buffer.concat(c).toString() }); res.end('ok'); }); });
await new Promise((r) => rx.listen(0, '127.0.0.1', r));
const RX = `http://127.0.0.1:${rx.address().port}/hook`;
const server = await startServer();
const { H, B } = server;
const api = client(server.H);
/**
 * API call, either logged in (through client()) or without login with own headers (API key).
 * @param {string} m HTTP method
 * @param {string} p path under /api/
 * @param {any} [body] body (sent as JSON)
 * @param {string} [who] account (key in the cookie store), empty = without login
 * @param {Record<string, string>} [extraH] additional headers (only without login)
 * @returns {Promise<{ status: number, body: any }>} status and response
 */
async function call(m, p, body, who = 'a', extraH = {}) {
  if (who) return api(m, p, body, who);
  const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', origin: H, ...extraH }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
const setFeat = async (k, v) => { const st = (await call('GET', 'settings')).body; await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), [k]: v } } }); };
try {
  const pw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: pw });
  const wpw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'worker', password: wpw, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'worker', password: wpw }, 'w');

  // ---- Extra fields ----
  ok((await call('PUT', 'extra-fields', { fields: [{ label: 'X' }] }, 'w')).status === 403, 'Zusatzfelder festlegen nur Admin');
  ok((await call('PUT', 'extra-fields', { fields: [{ label: 'Type', type: 'select', options: '' }] })).status === 400, 'Auswahl ohne Möglichkeiten abgelehnt');
  const defs = (await call('PUT', 'extra-fields', { fields: [
    { label: 'Source', type: 'text', on: 'spool' }, { label: 'Core', type: 'select', options: 'Cardboard, Plastic', on: 'spool' },
    { label: 'Weighed', type: 'number', on: 'spool' }, { label: 'Checked', type: 'check', on: 'spool' }, { label: 'Favorite', type: 'text', on: 'sort' }] })).body;
  ok(Array.isArray(defs) && defs.length === 5 && defs[0].key === 'source' && defs[1].options.length === 2, `Felder festgelegt: ${defs.map((d) => `${d.key}/${d.type}/${d.on}`).join(', ')}`);
  const s = (await call('POST', 'spools', { manufacturer: 'eSun', material: 'PLA+', color: 'Rot', weight_g: 1000, extra: { source: 'Messe Köln', core: 'Cardboard', weighed: '1012,5', checked: 'on', unknown: 'gone' } }, 'w')).body;
  const ex = JSON.parse(s.extra || '{}');
  ok(ex.source === 'Messe Köln' && ex.core === 'Cardboard' && ex.weighed === 1012.5 && ex.checked === true && !('unknown' in ex), `Rolle mit Zusatzfeldern: ${s.extra}`);
  ok((await call('PUT', `spools/${s.id}`, { extra: { core: 'Metal' } })).status === 400, 'Wert außerhalb der Auswahl abgelehnt');
  ok((await call('PUT', `spools/${s.id}`, { extra: { weighed: 'lots' } })).status === 400, 'keine Zahl abgelehnt');
  const s2 = (await call('PUT', `spools/${s.id}`, { notes: 'x' })).body;
  ok(s2.extra === s.extra, 'Speichern ohne „extra“ lässt die Felder stehen');
  const so = (await call('PUT', 'sorts', { manufacturer: 'eSun', material: 'PLA+', color: 'Rot', extra: { favorite: 'H2C', source: 'nicht für Sorten' } })).body;
  ok(JSON.parse(so.extra).favorite === 'H2C' && !JSON.parse(so.extra).source, `Sorte: ${so.extra}`);
  const so2 = (await call('PUT', 'sorts', { manufacturer: 'eSun', material: 'PLA+', color: 'Rot', notes: 'n' })).body;
  ok(so2.extra === so.extra, 'Steckbrief ohne „extra“ behält die Felder');

  // ---- API keys ----
  ok((await call('POST', 'interface/keys', { name: 'x' })).status === 404, 'Funktion aus: keine Schlüssel anlegen (Bereich wie nicht vorhanden)');
  await setFeat('api_keys', true);
  ok((await call('POST', 'interface/keys', { name: 'x' }, 'w')).status === 403, 'Schlüssel anlegen nur Admin');
  const kr = (await call('POST', 'interface/keys', { name: 'Skript lesen', rights: 'read' })).body;
  const kw = (await call('POST', 'interface/keys', { name: 'Skript schreiben', rights: 'write' })).body;
  ok(/^lh_/.test(kr.key) && kr.rights === 'read' && kw.rights === 'write', 'zwei Schlüssel angelegt');
  const list = (await call('GET', 'interface/keys')).body;
  ok(list.length === 2 && !JSON.stringify(list).includes(kr.key), `Liste zeigt die Schlüssel nicht im Klartext ${JSON.stringify(list).slice(0, 200)}`);
  const bear = (k) => ({ authorization: `Bearer ${k}` });
  const r1 = await call('GET', 'spools', undefined, null, bear(kr.key));
  ok(r1.status === 200 && r1.body.length === 1, `Lesen mit Schlüssel: ${r1.status}`);
  ok((await call('POST', 'spools', { manufacturer: 'A', material: 'PLA' }, null, bear(kr.key))).status === 403, 'Lese-Schlüssel darf nichts anlegen');
  { const w = await call('POST', 'spools', { manufacturer: 'A', material: 'PLA' }, null, bear(kw.key)); ok(w.status === 200 || w.status === 201, `Schreib-Schlüssel darf anlegen (${w.status} ${JSON.stringify(w.body).slice(0, 120)})`); }
  ok((await call('PUT', 'settings', { biz_name: 'x' }, null, bear(kw.key))).status === 403, 'Schreib-Schlüssel: keine Einstellungen');
  ok((await call('GET', 'users', undefined, null, bear(kw.key))).status === 403, 'Schreib-Schlüssel: keine Konten');
  ok((await call('GET', 'interface/keys', undefined, null, bear(kw.key))).status === 403, 'Schlüssel kann keine Schlüssel verwalten');
  ok((await call('POST', 'auth/password', { old: 'x', password: 'yyyyyyyyyy' }, null, bear(kw.key))).status === 403, 'Schlüssel: keine Anmelde-Funktionen');
  ok((await call('GET', 'spools', undefined, null, bear('lh_wrongwrongwrongwrongwrongwrongwrongw'))).status === 401, 'falscher Schlüssel → 401');
  await call('DELETE', `interface/keys/${kr.id}`);
  ok((await call('GET', 'spools', undefined, null, bear(kr.key))).status === 401, 'gelöschter Schlüssel gilt nicht mehr');
  await setFeat('api_keys', false);
  ok((await call('GET', 'spools', undefined, null, bear(kw.key))).status === 401, 'Funktion aus → Schlüssel gelten nicht');
  await setFeat('api_keys', true);

  // ---- Webhooks ----
  ok((await call('POST', 'interface/hooks', { name: 'x', url: 'ftp://x' })).status === 400, 'nur http/https');
  const hk = (await call('POST', 'interface/hooks', { name: 'Empfänger', url: RX, events: ['*'] })).body;
  ok(hk.secret && hk.events[0] === '*', 'Webhook angelegt');
  const t = (await call('POST', `interface/hooks/${hk.id}/test`, {})).body;
  ok(/^ok 200/.test(t.status) && got.length === 1 && JSON.parse(got[0].body).event === 'test', `Test kommt an (${t.status})`);
  const sig = crypto.createHmac('sha256', hk.secret).update(got[0].body).digest('hex');
  ok(got[0].h['x-layerholm-signature'] === `sha256=${sig}` && got[0].h['x-layerholm-event'] === 'test', 'Signatur stimmt');
  // a real notification (a print wish entered in the app) reaches the webhook, without names or texts of people
  await setFeat('wishes', true);
  const wish = await call('POST', 'wishes', { title: 'Geheimer Titel', material: 'PLA' });
  ok(wish.status === 200 || wish.status === 201, `Druckwunsch angelegt (${wish.status})`);
  await waitUntil(() => got.length > 1);
  const sent = got.slice(1).map((g) => JSON.parse(g.body));
  const notice = sent.find((m) => m.event === 'wish');
  ok(sent.length === 1 && notice && notice.key === `wish:${wish.body.id}` && /#wishes$|^null$/.test(String(notice.link)),
    `genau eine Meldung „wish“ am Webhook (${sent.map((m) => m.event).join(', ') || 'none'})`);
  ok(!/Geheimer|chef/.test(got[1]?.body || ''), 'Meldung ohne Namen und Wunschtitel');
  const hl = (await call('GET', 'interface/hooks')).body;
  ok(hl.hooks[0].last_status && /^ok/.test(hl.hooks[0].last_status) && !JSON.stringify(hl).includes(hk.secret), 'Liste: Status da, Geheimnis nicht');
  await call('PUT', `interface/hooks/${hk.id}`, { active: false });
  ok((await call('GET', 'interface/hooks')).body.hooks[0].active === false, 'Webhook ausschaltbar');
  // ---- MCP ----
  const mcp = async (body, key = kw.key) => { const r = await fetch(`${H}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j }; };
  ok((await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).status === 404, 'MCP aus (Standard) → 404');
  await setFeat('mcp', true);
  ok((await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, null)).status === 401, 'MCP ohne Schlüssel → 401');
  const ini = await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  ok(ini.status === 200 && ini.body.result.protocolVersion === '2025-03-26' && ini.body.result.capabilities.tools, `initialize: ${JSON.stringify(ini.body.result && ini.body.result.serverInfo)}`);
  ok((await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' })).status === 202, 'Benachrichtigung → 202 ohne Antwort');
  const tl = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  ok(tl.body.result.tools.length === 7, `Werkzeuge: ${tl.body.result.tools.map((t) => t.name).join(', ')}`);
  const tc = await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'stock_search', arguments: { query: 'esun rot', include_empty: true } } });
  const scc = tc.body.result && tc.body.result.structuredContent;
  ok(scc && scc.count === 1 && scc.spools[0].manufacturer === 'eSun', `stock_search: ${JSON.stringify(scc).slice(0, 160)}`);
  // Transition period: old input names still work, the response carries both names
  /**
   * Call an MCP tool.
   * @param {number} id JSON-RPC number
   * @param {string} name tool
   * @param {Record<string, any>} args inputs
   * @returns {Promise<any>} response
   */
  const tool = (id, name, args) => mcp({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
  // the old tool, input and answer names are covered by tests/unit/mcp-alias.test.mjs
  for (const n of ['stock_overview', 'printer_status', 'print_queue', 'recent_prints', 'shopping_list']) {
    const r = await mcp({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: n, arguments: {} } });
    ok(r.body.result && !r.body.result.isError, `${n}: ${JSON.stringify(r.body.result.structuredContent || r.body.result).slice(0, 120)}`);
  }
  const add = await tool(6, 'shopping_list_add', { manufacturer: 'Polymaker', material: 'PETG', color: 'Grau', count: 2 });
  const shop = (await call('GET', 'shopping')).body;
  ok(add.body.result && !add.body.result.isError && JSON.stringify(shop).includes('Polymaker'),
    `shopping_list_add (Schreib-Schlüssel): ${JSON.stringify(add.body.result.structuredContent || add.body.result).slice(0, 160)}`);
  const kr2 = (await call('POST', 'interface/keys', { name: 'nur lesen', rights: 'read' })).body;
  const tl2 = await mcp({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, kr2.key);
  ok(tl2.body.result.tools.length === 6, 'Lese-Schlüssel sieht das Schreib-Werkzeug nicht');
  const the = await mcp({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'shopping_list_add', arguments: { manufacturer: 'X', material: 'PLA' } } }, kr2.key);
  ok(the.body.result && the.body.result.isError, 'Lese-Schlüssel darf nichts auf den Einkaufszettel setzen');
  ok((await mcp({ jsonrpc: '2.0', id: 9, method: 'doesnotexist' })).body.error.code === -32601, 'unbekannte Methode → -32601');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(server.log()), 'keine Programmfehler im Log');
} catch (e) { ok(false, e.stack); }
finally { rx.close(); if (process.exitCode) console.log(server.log().slice(-2500)); await server.stop(); process.exit(process.exitCode || 0); }
