// AMS: take over the slot assignment from the printer (function "ams_import"). MQTT stub, no real printer, all values made up.
//  - Spool in a slot in the app, printer reports the slot empty → follow-up question with spool and slot; nothing happens silently; answer "ins Lager" (to storage)
//  - Third-party spool without chip in the slot, app slot empty → proposal with follow-up question, only the answer assigns it; "nein" (no) does not ask again
//  - Bambu spool with chip: no follow-up question (handled by the chip match)
//  - Function off: no follow-up questions
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { AMS_WORD, OLD_ACTION_FIELD } from './legacy/german-data.mjs';
import { mqttStub, stubEnter, spoolCreate } from './mqtt-stub.mjs';

const SERIES = '01P00A000000778';
const CHIP_A = 'BBBB0000BBBB0000BBBB0000BBBB0002';
const PW = crypto.randomBytes(9).toString('hex');
/** What the stub reports: slot 1 with chip, slot 2 empty, slot 3 third-party spool (green, no chip) or empty. */
const state = { slot3: true };
/** Report of an AMS with four slots. */
const message = () => ({ print: { gcode_state: 'IDLE', ams: { ams: [{ id: '0', humidity: '4', humidity_raw: '30', temp: '25', dry_time: '0', tray: [
  { id: '0', tray_type: 'PLA', tray_color: 'FF0000FF', tray_uuid: CHIP_A, remain: 80, tray_sub_brands: 'PLA Basic' },
  { id: '1' },
  state.slot3 ? { id: '2', tray_type: 'PLA', tray_color: '00CC00FF', tray_sub_brands: 'PLA' } : { id: '2' },
  { id: '3' }] }] } } });
const att = await mqttStub(SERIES, message);

const S = await startServer({ env: { BAMBU_PLAIN: String(att.port), RFID_SYNC_MS: '500', AMS_OUT_MS: '2000' } });
const api = client(S.H);
try {
  const uid = await stubEnter(api, SERIES, PW, waitUntil);
  ok(uid !== null, 'AMS der Attrappe erkannt');
  /** Create a spool. */
  const fresh = (o) => spoolCreate(api, o);
  /** Follow-up questions from the app. */
  const amsOpen = async () => (await api('GET', 'printer/ams-open')).body;
  /** Fetch the spool as the app reports it. */
  const spool = async (id) => (await api('GET', `spools/${id}`)).body;

  const A = await fresh({ manufacturer: 'Bambu Lab' });
  ok(await waitUntil(async () => (await api('GET', 'printer/rfid?uuid=' + CHIP_A)).status === 200, 15000), 'Chip im Fach 1 gemeldet');
  await api('POST', 'printer/rfid', { uuid: CHIP_A, spool_id: A.id });
  const X = await fresh({ manufacturer: 'eSun', color: 'Schwarz', color_hex: '#111111', location: 'Regal 9' });
  const Y = await fresh({ manufacturer: 'Sunlu', color: 'Grün', color_hex: '#00cc00' });
  await fresh({ manufacturer: 'Sunlu', color: 'Rot', color_hex: '#ff0000' }); // does not match slot 3 by color

  // ----- spool out -----
  const unitName = (await api('GET', 'ams_units')).body.find((u) => u.id === uid).name;
  const second = (await api('POST', 'printers', { name: 'Zweiter', model: 'P1S' })).body;
  await api('POST', 'ams_units', { name: unitName, type: 'AMS 2 Pro', slots: 4, printer_id: second.id });
  await api('POST', 'ams/load', { unit_id: uid, slot: 2, spool_id: X.id, old_action: 'stock' }); // app: X in slot 2, printer: slot 2 empty
  ok(await waitUntil(async () => (await amsOpen()).some((o) => o.kind === 'out'), 15000), 'Fach 2 laut Drucker leer: Rückfrage „Rolle raus“');
  const out = (await amsOpen()).find((o) => o.kind === 'out');
  ok(out && out.spool.id === X.id && out.spool.manufacturer === 'eSun' && out.spool.material === 'PLA' && out.spool.color === 'Schwarz'
    && out.spool.remaining_g === 1000 && /2/.test(out.where), `Rückfrage nennt Hersteller, Material, Farbe, Rest, Fach: ${JSON.stringify(out)}`);
  ok(out.where.startsWith(`Attrappe · ${unitName}`), `zwei Einheiten heißen gleich, die Frage nennt den Drucker: ${out.where}`);
  ok((await spool(X.id)).ams_slot === 2, 'bis zur Antwort bleibt X im Fach 2 (nichts still geändert)');
  ok(!(await amsOpen()).some((o) => o.slot === 1), 'Bambu-Rolle mit Chip in Fach 1: keine Rückfrage');
  // Permissions: "Nur ansehen" (view only) and read keys must not answer (general rule viewerAllowed in lib/auth/auth.js: GET/HEAD only)
  const pwV = crypto.randomBytes(9).toString('hex'), pwW = crypto.randomBytes(9).toString('hex');
  await api('POST', 'users', { name: 'watcher', password: pwV, role: 'view' });
  await api('POST', 'auth/login', { name: 'watcher', password: pwV }, 'view');
  await api('POST', 'users', { name: 'worker', password: pwW, role: 'workshop' });
  await api('POST', 'auth/login', { name: 'worker', password: pwW }, 'work');
  await setFeatures(api, { api_keys: true });
  const lesKey = (await api('POST', 'interface/keys', { name: 'read', rights: 'read' })).body.key;
  const withKey = (await fetch(`${S.H}/api/printer/ams-open`, { method: 'POST', headers: { authorization: `Bearer ${lesKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ key: out.key, action: 'empty' }) })).status;
  const view = (await api('POST', 'printer/ams-open', { key: out.key, action: 'empty' }, 'view')).status;
  ok(view === 403 && withKey === 403, `„Nur ansehen“ (${view}) und Lese-Schlüssel (${withKey}) bekommen 403 auf POST amsoffen`);
  ok((await spool(X.id)).ams_slot === 2 && (await amsOpen()).some((o) => o.key === out.key), '… und nichts hat sich geändert (Rolle im Fach, Rückfrage offen)');
  // Control check: workshop (as with 'amsfach') may answer with the same call, so the 403 above comes from the permissions
  const answer = await api('POST', 'printer/ams-open', { key: out.key, action: 'stock', location: 'Trockner 1' }, 'work');
  ok(answer.status === 200, 'Gegenprobe: Werkstatt antwortet „ins Lager: Trockner 1“ (200)');
  const X2 = await spool(X.id);
  ok(X2.ams_unit_id === null && X2.location === 'Trockner 1' && X2.status !== 'empty', `X liegt jetzt im Lagerort „Trockner 1“ (${X2.location})`);
  await new Promise((r) => setTimeout(r, 2500)); // longer than AMS_OUT_MS (2 s): a question that came back would be open by now
  ok(!(await amsOpen()).some((o) => o.kind === 'out'), 'danach keine Rückfrage mehr');

  // ----- spool of another role -----
  ok(await waitUntil(async () => (await amsOpen()).some((o) => o.kind === 'new'), 15000), 'Fach 3 mit Fremdrolle ohne Chip: Vorschlag');
  const newO = (await amsOpen()).find((o) => o.kind === 'new');
  const ids = newO.candidates.map((c) => c.id);
  ok(newO.slot === 3 && ids.length === 1 && ids[0] === Y.id, `Vorschlag nennt nur die grüne Rolle (${JSON.stringify(ids)})`);
  ok((await spool(Y.id)).ams_unit_id === null, 'ohne Antwort wird nichts zugeordnet');
  await api('POST', 'printer/ams-open', { key: newO.key, [OLD_ACTION_FIELD]: AMS_WORD.assign, spool_id: Y.id }); // old field name (R32 B5): acts like action
  const Y2 = await spool(Y.id);
  ok(Y2.ams_unit_id === uid && Y2.ams_slot === 3, 'nach der Antwort liegt die grüne Rolle in Fach 3');

  // ----- Reject third-party spool: do not ask again -----
  state.slot3 = false;
  ok(await waitUntil(async () => (await amsOpen()).some((o) => o.kind === 'out' && o.slot === 3), 15000), 'Fach 3 geleert (nur noch die Fachnummer): die App sieht es');
  await api('POST', 'ams/unload', { unit_id: uid, slot: 3, action: 'stock', location: null });
  await att.reports(10); // longer than AMS_OUT_MS (2 s) with the slot reported without a type, then the foreign spool is back
  state.slot3 = true;
  ok(await waitUntil(async () => (await amsOpen()).some((o) => o.kind === 'new'), 15000), 'Fremdrolle wieder im Fach 3: Vorschlag kommt erneut');
  await api('POST', 'printer/ams-open', { key: (await amsOpen()).find((o) => o.kind === 'new').key, action: AMS_WORD.no });
  await new Promise((r) => setTimeout(r, 3000)); // longer than AMS_OUT_MS (2 s): the spool would be offered again by now
  ok(!(await amsOpen()).some((o) => o.kind === 'new'), '„nein“: dieselbe Fremdrolle wird nicht noch einmal angeboten');

  // ----- Function off (control check: then there are no follow-up questions) -----
  await setFeatures(api, { ams_import: false });
  await api('POST', 'ams/load', { unit_id: uid, slot: 2, spool_id: X.id, old_action: 'stock' });
  await new Promise((r) => setTimeout(r, 4000)); // twice AMS_OUT_MS: with the feature on a question would be open by now
  ok((await amsOpen()).length === 0, 'Funktion „AMS: Belegung vom Drucker übernehmen“ aus: keine Rückfragen');
  await setFeatures(api, { ams_import: true });
  ok(await waitUntil(async () => (await amsOpen()).some((o) => o.kind === 'out'), 15000), 'Funktion wieder an: Rückfrage kommt');
} finally {
  await att.stop();
  await S.stop();
}
