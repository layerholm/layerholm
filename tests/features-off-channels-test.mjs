// Switched-off features on the ways past the app's pages: Telegram preview, MCP, Home Assistant sensors and /metrics.
import fs from 'node:fs';
import { ok, startServer, client, setFeatures, APP } from './helpers.mjs';
import { COMMAND_WORDS } from '../layerholm/lib/bot/bot.js';

// the published sensor ids are the old ones (lib/core/legacy/ha-sensors.json)
const wire = JSON.parse(fs.readFileSync(`${APP}/lib/core/legacy/ha-sensors.json`, 'utf8'));
const SHOPPING = wire.ids.shopping_list, DUE = wire.ids.maintenance_due, SPOOLS = wire.ids.stock_spools;
const off_ids = [wire.ids.shopping_list, wire.ids.reorder, wire.ids.maintenance_due];
const words = new Map(COMMAND_WORDS.de.map(([id, word]) => [id, word]));

const s = await startServer();
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'secret-pass-1' });
await call('POST', 'printer', {});
const off = { ams: false, shopping: false, queue: false, printer_link: false, maintenance: false };
await setFeatures(call, { api_keys: true, mcp: true, prometheus: true, homeassistant: true });
const key = (await call('POST', 'interface/keys', { name: 'mcp', rights: 'write' })).body.key;
const token = (await call('POST', 'metrics/token', {})).body.token;

/** @returns {Promise<string[]>} names of the MCP tools */
async function tools() {
  const res = await fetch(`${s.H}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  return (await res.json()).result.tools.map((t) => t.name);
}
/** Read one way past the pages. */
const sensors = async () => (await call('GET', 'homeassistant/preview')).body.map((x) => x.id);
/** Read one way past the pages. */
const metrics = async () => (await fetch(`${s.H}/metrics`, { headers: { Authorization: `Bearer ${token}` } })).text();
/** Read one way past the pages. */
const preview = async (c) => (await call('GET', `bot/preview?c=${encodeURIComponent(c)}`)).body.text;

const before = { tools: await tools(), sensors: await sensors(), metrics: await metrics() };
ok(before.tools.includes('shopping_list') && before.tools.includes('printer_status'), 'MCP: alle Werkzeuge bei eingeschalteten Funktionen');
// source guard: the published ids come from a data table of the app; the check is on the answer over HTTP
ok(before.sensors.includes(SHOPPING) && before.sensors.includes(DUE), 'HA: Sensoren für Einkaufszettel und Wartung da');
ok(before.metrics.includes('layerholm_shopping_open') && before.metrics.includes('layerholm_queue_items'), 'Messwerte: Einkaufszettel und Warteschlange da');

await setFeatures(call, off);
const names = await tools();
ok(!names.some((n) => ['shopping_list', 'shopping_list_add', 'printer_status', 'print_queue'].includes(n)), 'MCP: ausgeschaltete Werkzeuge fehlen');
ok(names.includes('stock_search'), 'MCP: Bestandssuche bleibt');
const ids = await sensors();
const gone = [...off_ids, ...ids.filter((id) => /^ams_/.test(id)), ...wire.patterns.filter(([now]) => !now.endsWith('maintenance')).map(([, old]) => old.replace('{id}', '1'))];
// source guard: the published ids come from a data table of the app; the check is on the answer over HTTP
ok(!ids.some((id) => gone.includes(id) || id === wire.patterns[3][1].replace('{id}', '1')), `HA: keine Sensoren ausgeschalteter Funktionen (${ids.join(', ')})`);
// source guard: the published ids come from a data table of the app; the check is on the answer over HTTP
ok(ids.includes(SPOOLS), 'HA: Lager-Sensoren bleiben');
const text = await metrics();
ok(!/layerholm_(shopping_open|queue_items|printer_)/.test(text), 'Messwerte: nichts von ausgeschalteten Funktionen');
ok(text.includes('layerholm_info'), 'Messwerte: Grundwerte bleiben');
for (const c of ['ams', 'cart', 'printer'].map((id) => words.get(id))) {
  ok((await preview(c)).includes('ist ausgeschaltet (Einstellungen › Funktionen).'), `Bot-Vorschau /${c}: ausgeschaltet`);
}
await s.stop();
