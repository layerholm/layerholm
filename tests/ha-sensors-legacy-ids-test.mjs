// german-all: allow legacy names (the sensors keep their first published German ids and attribute names)
// Home Assistant sensors: the code works with English ids, but the sensors are published under the ids of their first publication, so that
// histories, cards and automations of the users stay valid. The attributes carry the new and the old names side by side.
// Counter-check: without the mapping in lib/core/extra-modules.js (haWireId) the entity ids change and this test is red.
// Run: node tests/ha-sensors-legacy-ids-test.mjs
import { randomBytes } from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'owner', password: randomBytes(9).toString('hex') });
  await call('POST', 'printers', { name: 'Testdrucker' });
  /** @type {{ id: string, entity_id: string, attrs: Record<string, unknown> }[]} */
  const preview = await call('GET', 'homeassistant/preview');
  const ids = preview.map((e) => e.id);
  for (const id of ['lager_rollen', 'lager_kg', 'nachbestellen', 'einkaufszettel', 'wartung_faellig']) {
    ok(ids.includes(id), `Sensor ${id} bleibt unter seiner ersten Kennung (${ids.join(', ')})`);
  }
  ok(ids.some((id) => /^drucker_\d+_(status|fortschritt|restzeit|wartung)$/.test(id)), 'Druckersensoren: drucker_<Nr>_status … bleiben');
  ok(!ids.some((/** @type {string} */ id) => /^(stock_|printer_|reorder|shopping_list|maintenance_due|storage_free)/.test(id)),
    'die englischen Kennungen im Programm erscheinen nicht nach außen');
  const spoolSensor = preview.find((e) => e.id === 'lager_rollen');
  ok(spoolSensor?.entity_id.endsWith('_lager_rollen') && 'opened' in spoolSensor.attrs && 'angebrochen' in spoolSensor.attrs,
    'Entity-ID unverändert, Attribute neu und alt nebeneinander');
  // storage sensor: the new word in `level`, the old word in `stufe` (automations compare it); both stay side by side
  const storage = preview.find((e) => /speicher/.test(e.id));
  ok(!!storage && ['ok', 'low', 'full'].includes(String(storage.attrs.level)) && 'stufe' in storage.attrs, `Speichersensor: level und stufe nebeneinander (${JSON.stringify(storage?.attrs)})`);
  ok(!!storage && (storage.attrs.level === 'ok' ? storage.attrs.stufe === 'ok' : storage.attrs.stufe === (storage.attrs.level === 'low' ? 'knapp' : 'voll')),
    'Speichersensor: altes Wort passt zum neuen');
} finally { await s.stop(); }
