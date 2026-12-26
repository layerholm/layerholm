import { startServer, client } from './helpers.mjs';
﻿// Test: Home Assistant outlets - suggestions from /api/states, access in the add-on (Supervisor), route for admins only.
// Home Assistant is a dummy on 127.0.0.1 (port 0) - nothing goes to the network.
import http from 'node:http';
import { suggestHaOutlets } from '../layerholm/lib/power/powersrc.js';
import { haConnection, haTestToken, SUPERVISOR_CORE_URL } from '../layerholm/lib/power/ha-connection.js';

let good = 0, bad = 0;
const ok = (c, m) => { if (c) { good++; console.log('OK  ', m); } else { bad++; console.log('FEHLER', m); } };
/** Entity ID as Home Assistant derives it from the device name. @type {(domain: string, name: string, end?: string) => string} */
const idOf = (domain, name, end = '') => `${domain}.${name.toLowerCase().replace(/ /g, '_')}${end}`;
const PRINTER = 'Drucker Steckdose';
const LAMP_PLUG = 'Lamp Steckdose', MILL_PLUG = 'Mill Steckdose';
const st = (id, state, unit, name) => ({ entity_id: id, state: String(state), attributes: { unit_of_measurement: unit, friendly_name: name } });
const STATES = [
  st('sensor.printer_plug_power', 152.4, 'W', `${PRINTER} Leistung`),
  st('sensor.printer_plug_energy', 12.5, 'kWh', `${PRINTER} Energie`),
  st('switch.printer_plug', 'on', undefined, PRINTER),
  st('sensor.dryer_leistung', 0.05, 'kW', 'Trockner'),
  st('sensor.livingroom_temperature', 21, '°C', 'Temperatur'),
  st('light.hall', 'off', undefined, 'Flur'),
  { entity_id: 'broken' },
];

// 1) suggestions
const s = suggestHaOutlets(STATES);
const printer = s.outlets.find((o) => o.power === 'sensor.printer_plug_power');
ok(s.outlets.length === 2, `zwei Leistungssensoren erkannt (${s.outlets.map((o) => o.power).join(', ')})`);
ok(printer && printer.energy === 'sensor.printer_plug_energy' && printer.switch === 'switch.printer_plug', 'Energie und Schalter über den Gerätenamen zugeordnet');
ok(printer && printer.source === 'ha:sensor.printer_plug_power|sensor.printer_plug_energy|switch.printer_plug', `fertiger Eintrag (${printer && printer.source})`);
const dryer = s.outlets.find((o) => o.power === 'sensor.dryer_leistung');
ok(dryer && dryer.watts === 50 && dryer.switch === null && dryer.source === 'ha:sensor.dryer_leistung', 'kW in W umgerechnet, ohne Schalter nur messen');
ok(suggestHaOutlets(null).outlets.length === 0, 'kaputte Antwort → leere Liste');

// 1b) assignment only with an unambiguous device name (never the switch of another printer)
const stc = (id, state, unit, cls) => ({ entity_id: id, state: String(state), attributes: { unit_of_measurement: unit, state_class: cls } });
const MORE = [
  st('sensor.printer_power', 100, 'W'), st('switch.printer', 'on'),
  st('sensor.printer_2_power', 90, 'W'),
  st('sensor.dryer_leistung', 40, 'W'), st('switch.dryer_light', 'off'),
  st(idOf('sensor', LAMP_PLUG, '_power'), 5, 'W'), st('switch.lamp', 'on'),
  st('sensor.mill_power', 5, 'W'), st(idOf('switch', MILL_PLUG), 'on'), st('switch.mill_plug', 'on'),
  stc('sensor.workbench_energy_today', 1.2, 'kWh', 'total_increasing'), stc('sensor.workbench_energy', 12, 'kWh', 'measurement'),
  stc('sensor.workbench_total', 30, 'kWh', 'total_increasing'), st('sensor.workbench_power', 20, 'W'),
  stc('sensor.saw_energy_month', 3, 'kWh', 'total_increasing'), stc('sensor.saw_daily', 1, 'kWh', 'total_increasing'), st('sensor.saw_power', 1, 'W'),
];
const m = Object.fromEntries(suggestHaOutlets(MORE).outlets.map((o) => [o.power, o]));
ok(m['sensor.printer_power'].switch === 'switch.printer', 'Drucker 1: eigener Schalter (exakter Name)');
ok(m['sensor.printer_2_power'].switch === null && m['sensor.printer_2_power'].source === 'ha:sensor.printer_2_power', `Drucker 2 bekommt NICHT den Schalter von Drucker 1 (${m['sensor.printer_2_power'].switch})`);
ok(m['sensor.dryer_leistung'].switch === null, `Trockner bekommt nicht dryer_light (${m['sensor.dryer_leistung'].switch})`);
ok(m[idOf('sensor', LAMP_PLUG, '_power')].switch === 'switch.lamp', 'lamp_steckdose ↔ lamp: nur „Steckdose“ als Unterschied → zugeordnet');
ok(m['sensor.mill_power'].switch === null, 'zwei mögliche Schalter → im Zweifel keiner');
ok(m['sensor.workbench_power'].energy === 'sensor.workbench_total', `Gesamtzähler (total_increasing, „total“) vor einfachem Energiesensor, nie Tageszähler (${m['sensor.workbench_power'].energy})`);
ok(m['sensor.saw_power'].energy === null, `nur Tages-/Monatszähler → kein Energiesensor (${m['sensor.saw_power'].energy})`);
ok(!suggestHaOutlets(MORE).energy.some((e) => /today|daily|month/.test(e)), 'Tages-/Monatszähler stehen nicht in der Auswahl');

// 2) access
ok(haConnection({ ha_url: 'http://ha:8123/', ha_token: 't' }, { SUPERVISOR_TOKEN: 'x' }).url === 'http://ha:8123', 'eingetragener Zugang hat Vorrang');
const auto = haConnection({}, { SUPERVISOR_TOKEN: 'sup' });
ok(auto.url === SUPERVISOR_CORE_URL && auto.token === 'sup' && auto.auto === true, 'Add-on: Zugang automatisch über den Supervisor');
ok(haConnection({}, {}).url === '', 'ohne Eintrag und ohne Add-on: kein Zugang');
const half = haConnection({ ha_url: 'http://ha:8123' }, { SUPERVISOR_TOKEN: 'sup' });
ok(half.token === '' && half.auto === false && /kein Zugangsschlüssel/.test(half.hint || ''), 'Adresse ohne Schlüssel: nicht still der Supervisor, sondern Hinweis');
ok(haTestToken('http://evil:8123', '', {}, { SUPERVISOR_TOKEN: 'sup' }) === '', 'Test mit eigener Adresse: Supervisor-Schlüssel geht nicht mit');
ok(haTestToken('http://evil:8123', '', { ha_token: 'stored' }, { SUPERVISOR_TOKEN: 'sup' }) === 'stored', 'Test mit eigener Adresse: gespeicherter Schlüssel');
ok(haTestToken(SUPERVISOR_CORE_URL, '', {}, { SUPERVISOR_TOKEN: 'sup' }) === 'sup', 'Test an die Supervisor-Adresse: Supervisor-Schlüssel');

// 3) route in the server against an HA dummy
const ha = http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer secret') { res.writeHead(401); res.end(); return; }
  if (req.url === '/api/states') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(STATES)); return; }
  res.writeHead(404); res.end();
});
await new Promise((r) => ha.listen(0, '127.0.0.1', r));
const haUrl = `http://127.0.0.1:${ha.address().port}`;
const S = await startServer();
const call = client(S.H, { whoFirst: true, short: true });
try {
  await call('admin', 'POST', 'auth/setup', { name: 'admin', password: 'test-password-123' });
  const none = await call('admin', 'GET', 'power/ha-outlets');
  ok(none.s === 400 && /Home Assistant/.test(none.j.error), `ohne Zugang: verständlicher Hinweis statt Serverfehler (${none.s})`);
  const set = await call('admin', 'PUT', 'settings', { ha_url: haUrl, ha_token: 'secret' });
  const r = await call('admin', 'GET', 'power/ha-outlets');
  ok(r.s === 200 && r.j.outlets.length === 2 && r.j.auto === false, `Route liefert die Vorschläge (${r.s}; Einstellungen ${set.s})`);
  await call('admin', 'POST', 'users', { name: 'guest1', password: 'test-password-123', role: 'view' });
  await call('guest', 'POST', 'auth/login', { name: 'guest1', password: 'test-password-123' });
  ok((await call('guest', 'GET', 'power/ha-outlets')).s === 403, 'Rolle „Ansicht“ bekommt die Liste nicht');
} catch (err) { bad++; console.log('FEHLER', err.stack); }
const errs = S.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError|Unbehandelter Fehler/.test(x));
ok(errs.length === 0, 'keine Programmfehler im Log' + (errs.length ? ': ' + errs.join(' | ') : ''));
await S.stop(); ha.close();
console.log(`\n${good} OK, ${bad} Fehler`);
process.exit(bad ? 1 : 0);
