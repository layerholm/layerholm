// AMS: a manual swap stays (bug 1), drying marks only spools that were in the slot (bug 2). MQTT mock via
// BAMBU_PLAIN (no real printer, all values made up). Control: with the "ams_manual" feature switched off the swap is
// reverted by the chip sync (= old behavior).
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { mqttStub, stubEnter, spoolCreate } from './mqtt-stub.mjs';

const SERIES = '01P00A000000777';
const CHIP_A = 'AAAA0000AAAA0000AAAA0000AAAA0001';
const PW = crypto.randomBytes(9).toString('hex');
/** What the mock reports: chip in slot 1 ('' = none) and drying time in minutes. */
const state = { chip: CHIP_A, dry: 0 };

/** Report of an AMS with four slots; only slot 1 is occupied. */
const message = () => ({ print: { gcode_state: 'IDLE', ams: { ams: [{ id: '0', humidity: '4', humidity_raw: '30', temp: '25', dry_time: String(state.dry),
  tray: [0, 1, 2, 3].map((i) => (i === 0 ? { id: '0', tray_type: 'PLA', tray_color: 'FF0000FF', remain: 80, tray_sub_brands: 'PLA Basic',
    tray_uuid: state.chip || '00000000000000000000000000000000' } : { id: String(i) })) }] } } });
const att = await mqttStub(SERIES, message);

const S = await startServer({ env: { BAMBU_PLAIN: String(att.port), RFID_SYNC_MS: '500', DRY_MIN_MINUTES: '0' } });
const api = client(S.H);
try {
  const uid = await stubEnter(api, SERIES, PW, waitUntil);
  ok(uid !== null, 'AMS der Attrappe erkannt');
  /** Spool in slot 1 according to /api/ams (id or null). */
  const imCompartment = async () => { const u = (await api('GET', 'ams')).body[0]; return u && u.slot_list[0].spool ? u.slot_list[0].spool.id : null; };
  /** Spool in slot 1 according to /api/spools (list). */
  const listCompartment = async () => {
    const r = (await api('GET', 'spools')).body.find((x) => x.ams_slot === 1 && x.ams_unit_id);
    return r ? r.id : null;
  };
  /** Create a spool. */
  const fresh = (o) => spoolCreate(api, o);
  const A = await fresh({ manufacturer: 'Bambu Lab' });
  const B = await fresh({ manufacturer: 'eSun' });
  ok(await waitUntil(async () => (await api('GET', 'printer/rfid?uuid=' + CHIP_A)).status === 200, 15000), 'Chip im Fach 1 gemeldet (unbekannt)');
  await api('POST', 'printer/rfid', { uuid: CHIP_A, spool_id: A.id }); // assign a chip to a spool, as in the UI
  ok((await imCompartment()) === A.id, 'Rolle A (Chip verknüpft) liegt im Fach 1');

  // ----- Error 1: change by hand -----
  const w = await api('POST', 'ams/load', { unit_id: (await api('GET', 'ams')).body[0].id, slot: 1, spool_id: B.id, old_action: 'stock' });
  ok(w.status === 200, `Rolle wechseln: ${w.status}`);
  ok((await imCompartment()) === B.id && (await listCompartment()) === B.id, 'sofort: Live/Liste (ams) und Rollenliste (spools) zeigen B');
  await att.reports(6); // several chip syncs with chip A unchanged
  ok((await imCompartment()) === B.id && (await listCompartment()) === B.id, 'nach mehreren Chip-Abgleichen bleibt B im Fach (beide Quellen gleich)');

  // really swapped: spool A is physically put back in (chip gone, then back) → A counts
  const pid = (await api('GET', 'printers')).body.find((p) => p.name === 'Attrappe').id; // the printer of the dummy, not the empty default one
  /** The printer as the app sees it now. */
  const amsLive = async () => (await api('GET', `printer/live?id=${pid}`)).body.ams?.[0];
  state.chip = '';
  ok(await waitUntil(async () => !(await amsLive()).trays[0].rfid), 'der Chip ist weg gemeldet');
  await att.reports(4); // at least one chip sync (every 0.5 s, report every 0.3 s) without the chip
  state.chip = CHIP_A;
  ok(await waitUntil(async () => (await imCompartment()) === A.id, 12000), 'Chip kommt nach Fach-Wechsel wieder: Rolle A liegt wieder im Fach');

  // control: feature off = old behavior → the chip sync puts A back immediately
  await setFeatures(api, { ams_manual: false });
  await api('POST', 'ams/load', { unit_id: uid, slot: 1, spool_id: B.id, old_action: 'stock' });
  ok(await waitUntil(async () => (await imCompartment()) === A.id, 12000), 'Gegenprobe (Funktion aus, alter Stand): A verdrängt B wieder');
  await setFeatures(api, { ams_manual: true });

  // ----- Error 2: drying -----
  const C = await fresh({ manufacturer: 'eSun', color: 'Blau', color_hex: '#0000ff' });
  /** "Last dried" date of the spool (or null). */
  const dried = async (id) => (await api('GET', `spools/${id}`)).body.dried_at || null;
  // the mock has an AMS slot only with chip A; B and C are placed by hand in other slots (the unit has 4)
  await api('POST', 'ams/load', { unit_id: uid, slot: 2, spool_id: B.id, old_action: 'stock' });
  state.dry = 120; // drying starts: A (slot 1) and B (slot 2) are in from the start
  ok(await waitUntil(async () => (await api('GET', `printer/live?id=${pid}`)).body.ams?.[0]?.drying), 'die App sieht die Trocknung');
  await new Promise((r) => setTimeout(r, 2500)); // time passes inside the drying: a spool counts by its share of the whole drying
  await api('POST', 'ams/load', { unit_id: uid, slot: 3, spool_id: C.id, old_action: 'stock' }); // C is added in the middle of drying
  await new Promise((r) => setTimeout(r, 2500)); // second third of the drying, so B's later stay stays well under 90 %
  // B is taken out in the middle of drying and put back right away → only partly dried
  await api('POST', 'ams/unload', { unit_id: uid, slot: 2, action: 'stock', location: null });
  await api('POST', 'ams/load', { unit_id: uid, slot: 2, spool_id: B.id, old_action: 'stock' });
  await new Promise((r) => setTimeout(r, 2500)); // last third of the drying
  state.dry = 0; // drying is finished
  ok(await waitUntil(async () => !!(await dried(A.id)), 10000), 'Rolle A (die ganze Zeit im Fach) ist als getrocknet markiert');
  ok(!(await dried(C.id)), 'Rolle C (erst mitten in der Trocknung eingelegt) ist NICHT markiert');
  ok(!(await dried(B.id)), 'Rolle B (zwischendurch herausgenommen und wieder eingelegt) ist NICHT markiert');
} finally {
  await att.stop();
  await S.stop();
}
