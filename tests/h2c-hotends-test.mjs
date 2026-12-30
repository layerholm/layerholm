// Hotend detection on the H2C with an MQTT mock (unencrypted via BAMBU_PLAIN, no real printer): printer/live returns
// hotends per extruder and the changer slots, unknown serial numbers are not created, a hotend with a registered
// serial number gets printer/place/changer/slot, printer/hotends returns the runtime, feature off → nothing. All values
// (including the serial numbers) are made up.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { mqttStub } from './mqtt-stub.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SERIES = '01P00A000000999';
const CODE = 'c0ffee12';
const PW = crypto.randomBytes(9).toString('hex');
/** made-up hotend serial number per id */
const sn = (id) => `ERFUNDEN${String(id).padStart(4, '0')}`;
const USED = [[0, 0.4, 'HS01'], [1, 0.4, 'HH01'], [16, 0.4, 'HS01'], [18, 0.4, 'HH01'], [19, 0.6, 'HS01'], [20, 0.2, 'HS00'], [21, 0.2, 'HS00']];
let runtime = 2125273;

/** State as from the H2C: slot 2 (id 17) empty, its hotend is on the right of the head (id 0). */
const message = () => ({ print: { gcode_state: 'IDLE', device: {
  extruder: { state: 0, info: [{ id: 0, snow: 0xffff, temp: 25 }, { id: 1, snow: 0xffff, temp: 25 }] },
  nozzle: { exist: USED.reduce((m, [id]) => m + 2 ** id, 0), src_id: 255, tar_id: 255,
    info: USED.map(([id, diameter, type]) => ({ id, diameter, type, sn: sn(id), wear: 0, p_t: id === 0 ? runtime : 3600, tm: 350 })) },
} } });
const att = await mqttStub(SERIES, message, 400);

const S = await startServer({ env: { BAMBU_PLAIN: String(att.port) } });
const api = client(S.H);
/** Set the feature switches (like 'Einstellungen › Funktionen'). */
async function toggle(f) {
  return (await setFeatures(api, f)).status;
}
/** Wait until the condition is met (at most ~10 s). */
async function wait(fn) {
  return waitUntil(fn, 30000, 250);
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  const p = (await api('POST', 'printers', { name: 'H2C-Attrappe' })).body;
  const cfg = await api('PUT', 'printer/config', { id: p.id, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES, code: CODE, model: 'H2C' });
  ok(cfg.status === 200, `H2C-Attrappe eingetragen (${cfg.status})`);
  const live = async () => (await api('GET', `printer/live?id=${p.id}`)).body;
  ok(await wait(async () => ((await live()).changer || []).length === 6), 'printer/live: 6 Wechsler-Fächer');
  const l = await live();
  const right = l.nozzles.find((z) => z.id === 0), links = l.nozzles.find((z) => z.id === 1);
  ok(right.diameter === 0.4 && right.hotend && right.hotend.sn === sn(0) && right.hotend.runtime_h === 590,
    `rechts: 0,4 mm, Hotend mit Laufzeit (${JSON.stringify(right.hotend)})`);
  ok(links.hotend && links.hotend.flow === 'High Flow' && links.hotend.material === 'gehärteter Stahl', `links: gehärtet, High Flow (${JSON.stringify(links.hotend)})`);
  ok(l.changer[1].occupied === false && l.changer[1].at_head === true && l.changer[3].diameter === 0.6, 'Fach 2 am Kopf, Fach 4 mit 0,6 mm');
  ok(l.known_hotends && l.known_hotends[sn(0)] && l.known_hotends[sn(0)].id === null && l.known_hotends[sn(0)].compartment === 2,
    `unbekannte Seriennummer: id null, Platz für „anlegen“ (${JSON.stringify(l.known_hotends && l.known_hotends[sn(0)])})`);
  const k0 = l.known_hotends[sn(0)];
  ok(k0.tool_slot === 1 && k0.changer === 1, `known_hotends: tool_slot und changer (${JSON.stringify(k0)})`);
  ok(!(await api('GET', 'hotends')).body.length, 'unbekannte Seriennummern werden nicht von selbst angelegt');

  // ---- Create hotend with serial number (like "create as new hotend" / by hand) → place is set ----
  const fresh = await api('POST', 'hotends', { name: 'Testhotend', size: 0.6, status: 'stock', serial: sn(19).toLowerCase() });
  ok(fresh.status < 300 && fresh.body.serial === sn(19), `Seriennummer gespeichert (groß): ${fresh.body.serial}`);
  runtime += 60; // changed nozzle data → new sync (otherwise after one minute at the latest)
  const line = async () => (await api('GET', 'hotends')).body.find((h) => h.id === fresh.body.id);
  ok(await wait(async () => (await line()).tool_slot === 1), 'Hotend aus Fach 4 bekommt Platz rechts');
  const h = await line();
  ok(h.printer_id === p.id && h.changer === 1 && h.slot_compartment === 4 && h.status === 'installed', `Drucker, Wechsler, Fach 4, verbaut (${JSON.stringify(h)})`);
  ok((await live()).known_hotends[sn(19)].id === fresh.body.id, 'printer/live kennt das Hotend jetzt');
  const reported = (await api('GET', 'printer/hotends')).body;
  ok(reported.length === 7 && reported.find((g) => g.sn === sn(0)).runtime_h === 590, `printer/hotends: 7 Hotends mit Laufzeit (${reported.length})`);

  // ---- Replaced: registered hotend on the left, the printer reports a different one there → question "where to put it?" ----
  const old = (await api('POST', 'hotends', { name: 'Altes links', size: 0.4, status: 'installed', serial: 'ERFUNDENALT1', printer_id: p.id, tool_slot: 0 })).body;
  runtime += 60;
  ok(await wait(async () => ((await live()).hotend_questions || []).some((f) => f.id === old.id)), 'printer/live: Frage zum ersetzten Hotend');
  ok((await api('GET', 'hotends')).body.find((x) => x.id === old.id).status === 'installed', 'nichts automatisch geändert');
  await api('POST', 'auth/login', { name: 'chef', password: PW }, 'a');
  await api('POST', 'users', { name: 'looker', password: PW, role: 'view' });
  await api('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
  const onlyView = await api('POST', 'printer/hotends/remaining', { id: old.id, answer: 'stock' }, 'v');
  ok(onlyView.status === 403, `Nur ansehen darf nicht antworten (${onlyView.status})`);
  const answer = await api('POST', 'printer/hotends/remaining', { id: old.id, answer: 'stock' });
  ok(answer.status === 200 && answer.body.status === 'stock' && answer.body.tool_slot === null && answer.body.printer_id === p.id,
    `Ins Lager: Status stock, Platz leer, Drucker bleibt (${JSON.stringify(answer.body)})`);
  ok(!((await live()).hotend_questions || []).length, 'Frage beantwortet → weg');

  // ---- Feature off: no assignment, no list, no known_hotends ----
  ok(await toggle({ hotend_detect: false }) === 200, 'Funktion „hotend_erkennung“ ausgeschaltet');
  await api('PUT', `hotends/${fresh.body.id}`, { tool_slot: null, changer: false, slot_compartment: null });
  runtime += 60;
  await att.reports(4); // the changed data has reached the app several times
  ok((await line()).tool_slot === null, 'Funktion aus: Platz bleibt, wie er eingetragen ist');
  ok(!(await api('GET', 'printer/hotends')).body.length && (await live()).known_hotends === null, 'Funktion aus: printer/hotends leer, known_hotends null');
} catch (e) {
  ok(false, `Ausnahme: ${e.stack || e}`);
} finally {
  await att.stop();
  S.stop();
}
