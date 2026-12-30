// The AMS drawn on the printer page and on the workshop tablet is filled like the slot on the AMS page (Edge, MQTT stub, no real printer):
// the remainder of the app, the estimate of the AMS only where the app has none. P3C with its large AMS and an external slot numbered 247,
// H2C with an AMS 2 Pro (its drawing shows no AMS). On the printer page also the small overview of all inserted spools. Not tried on a device. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { mqttStub, spoolCreate, stubEnter } from './mqtt-stub.mjs';

requireEdge();
const SERIES = '01P00A000000928', EXT_LOW = 247, BIG_ID = 32;
/** One tray of a report; without a type it is empty. @param {number} id @param {string} [color] @param {number} [remain] @param {string} [chip] */
const tray = (id, color, remain, chip) => (color
  ? { id: String(id), tray_type: 'PLA', tray_color: `${color}FF`, remain, ...(chip ? { tray_uuid: chip } : {}) } : { id: String(id) });
const CHIP_H2C = 'B1B2C3D4E5F60718293A4B5C6D7E8F90', CHIP_P3C = 'C1B2C3D4E5F60718293A4B5C6D7E8F90';
/** AMS 2 Pro of the H2C: chip spool (AMS says 92 %), a foreign spool, an empty slot, a spool without known remainder. */
const std = { id: '0', trays: [tray(0, 'FF0000', 92, CHIP_H2C), tray(1, '00AA00', 60), tray(2), tray(3, '0000FF', 40)] };
/** AMS 3P of the P3C: other remainders in the app, one spool more in slot 5 (front row). */
const big = { id: String(BIG_ID), trays: [tray(0, 'FF0000', 92, CHIP_P3C), tray(1, '00AA00', 60), tray(2), tray(3, '0000FF', 40), tray(4, 'FFAA00', 10), tray(5), tray(6)] };
let units = [std], loaded = 0;
/** Report of the printer: printing from `loaded` (AMS number << 8 | slot). */
const message = () => ({ print: { gcode_state: 'RUNNING', mc_percent: 40, vir_slot: [{ ...tray(254, '222222', 55), tray_type: 'PETG' }],
  ams: { ams: units.map((u) => ({ id: u.id, humidity: '4', temp: '25', dry_time: '0', tray: u.trays })) },
  device: { extruder: { state: 1, info: [{ id: 0, snow: loaded, temp: 220 }] } } } });
const stub = await mqttStub(SERIES, message);
const server = await startServer({ env: { BAMBU_PLAIN: String(stub.port), RFID_SYNC_MS: '500', AMS_OUT_MS: '2000' } });
const call = client(server.H);
let printerId;

/** Fill level in percent of each drawn slot of the large AMS, slot order; null = drawn empty. Front row 62 high, back row 54, core 10. */
const DRAWN = `(() => {
  const spools = [...document.querySelectorAll('.lv-gfx svg.h2-svg > g[opacity]')].map((g) => {
    const winding = g.querySelector('rect[fill$="-wind)"]'), back = Number(g.getAttribute('opacity')) < 1 && (winding || g.getAttribute('opacity') === '0.7');
    return { back: !!back, pct: winding ? Math.round((Number(winding.getAttribute('height')) - 10) / ((back ? 54 : 62) - 14) * 100) : null };
  });
  const front = spools.filter((s) => !s.back), back = spools.filter((s) => s.back);
  // large AMS: slots 1-3-5-7 stand in front, 2-4-6 behind them
  return spools.map((_, i) => (i % 2 ? back : front)[Math.floor(i / 2)].pct);
})()`;
/** Percent written below the slots of the AMS page, in the order drawn. */
const WRITTEN = `[...document.querySelectorAll('#ams-live-box .lv-gfx svg text')].map((t) => t.textContent.trim())
  .filter((t) => /^(≈ )?\\d+ %$/.test(t)).map((t) => Number(t.replace(/\\D/g, '')))`;

/** Enter a spool of the app into a slot. @param {number} unit @param {number} slot @param {Record<string, any>} fields */
async function load(unit, slot, fields) {
  const spool = await spoolCreate(call, { manufacturer: 'Bambu Lab', status: 'opened', ...fields });
  await call('POST', 'ams/load', { unit_id: unit, slot, spool_id: spool.id });
}
/** Wait for the app unit of a type and fill it: the chip spool, unknown remainder in slot 4. @param {RegExp} type @param {string} chip @param {number} rest g */
async function unitFill(type, chip, rest) {
  /** The unit of that type, once it is there. */
  const unitOf = async () => (await call('GET', 'ams')).body.find((u) => type.test(u.type));
  ok(await waitUntil(async () => !!(await unitOf()), 20000), `Einheit ${type} erkannt`);
  const unit = (await unitOf()).id;
  await load(unit, 1, { color_hex: '#ff0000', remaining_g: rest, rfid: chip });
  await load(unit, 4, { color_hex: '#0000ff', color: 'Blau', remaining_g: null });
  return unit;
}
/** Open a page without the "what is new" window. @param {any} page @param {string} hash @param {string} ready */
async function open(page, hash, ready) {
  await page.open(hash, `document.querySelector(${JSON.stringify(ready)})`);
  await page.inPage('(document.querySelector("#modal[open]") && formModal.close(), true)');
}
/**
 * Small overview on the printer page: one button per slot and the external spool, the first one opens its spool.
 * @param {any} page
 * @param {string} name
 * @param {number} slots
 */
async function overview(page, name, slots) {
  const found = await page.inPage('document.querySelectorAll(".pr-mini button[data-lu]").length');
  ok(found === slots, `${name}: Übersicht mit ${found} Fächern, erwartet ${slots}`);
  await page.inPage('(document.querySelector("#modal[open]") && formModal.close(), document.querySelector(".pr-mini button").click(), true)');
  const opened = await waitUntil(async () => /Fach 1/.test(await page.inPage('document.querySelector("#modal[open]")?.textContent || ""')), 8000);
  ok(!!opened, `${name}: Antippen öffnet die Rolle in Fach 1`);
  await page.inPage('(formModal.close(), true)');
  // with the function switched off the drawing stays and the overview goes
  /** Switch the function and wait for the page. @param {boolean} on @returns {Promise<boolean>} */
  const drawn = (on) => page.inPage(`(state.settings.ui.features.ams_overview = ${on}, dispatchEvent(new HashChangeEvent("hashchange")), true)`).then(() =>
    waitUntil(() => page.inPage(`!!document.querySelector(".view .pr-svg") && !!document.querySelector(".pr-mini") === ${on}`), 8000));
  ok(await drawn(false), `${name}: ausgeschaltet ist die Übersicht weg, die Zeichnung bleibt`);
  ok(await drawn(true), `${name}: eingeschaltet ist sie wieder da`);
}
/**
 * AMS page, printer page and tablet on the four screens. `drawn`: slots of the large AMS. `listed`: filled slots of the AMS page, external last.
 * @param {any} edge
 * @param {any} page
 * @param {string} model
 * @param {(number|null)[]} drawn
 * @param {number[]} listed
 */
async function screens(edge, page, model, drawn, listed) {
  await eachScreen(edge, async ({ tag, width }) => {
    const shot = `${model}-${tag.replaceAll(' ', '-')}`;
    await open(page, '#ams', '#ams-live-box .lv-gfx svg');
    const written = await page.inPage(WRITTEN);
    ok(JSON.stringify(written) === JSON.stringify(listed), `${model} ${tag}: AMS-Seite ${written.join('/')} %`);
    await page.check(tag, `${model} AMS-Seite`, width);
    await page.shot(`ams-${shot}`);
    for (const [name, hash] of [['Drucker-Seite', '#printer'], ['Tablet', '#tablet?t=printer']]) {
      await open(page, hash, '.lv-gfx svg');
      const seen = await page.inPage(DRAWN);
      ok(JSON.stringify(seen) === JSON.stringify(drawn), `${model} ${tag}: ${name} gezeichnet ${JSON.stringify(seen)}, erwartet ${JSON.stringify(drawn)}`);
      await page.check(tag, `${model} ${name}`, width);
      await page.inPage('(document.querySelector("#modal[open]") && formModal.close(), true)');
      await page.shot(`${hash.slice(1, 7)}-${shot}`);
      if (hash === '#printer') await overview(page, `${model} ${tag}`, model === 'P3C' ? 12 : 5); // every slot, empty ones too, and the external spool
    }
  });
}

try {
  await stubEnter(call, SERIES, crypto.randomBytes(9).toString('hex'), waitUntil);
  await call('PUT', 'settings', { usage_type: 'private' });
  await setFeatures(call, { tablet: true });
  printerId = (await call('GET', 'printers')).body.at(-1).id;
  await call('PUT', 'printer/config', { id: printerId, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES, model: 'H2C' });
  await unitFill(/^(?!.*(3P|HT|extern))/i, CHIP_H2C, 300);
} catch (e) { ok(false, e.stack); }
await edgeSession('edge-drawing-rest-', server, call, async (page, edge) => {
  await screens(edge, page, 'H2C', [], [30, 60, 40, 55]); // the drawing of the H2C shows no AMS
  [units, loaded] = [[std, big], EXT_LOW << 8]; // a P3C with its AMS 3P and an AMS 2 Pro beside it
  await call('PUT', 'printer/config', { id: printerId, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES, model: 'P3C' });
  await call('POST', 'ams_units', { name: 'AMS 3P', type: 'AMS 3P', slots: 7, printer_id: printerId }); // the detection runs only once a minute
  const unit = await unitFill(/3P/i, CHIP_P3C, 200);
  await load(unit, 5, { color_hex: '#ffaa00', color: 'Gelb', remaining_g: 750 });
  /** What the app says the printer is doing. */
  const live = async () => (await call('GET', 'printer/live')).body;
  ok(await waitUntil(async () => (await live()).nozzles?.[0]?.loaded?.ext === true, 20000), 'Fach 247 gilt als extern');
  // the AMS page writes the large AMS row by row: front (slots 1 and 5), then back (slots 2 and 4)
  await screens(edge, page, 'P3C', [20, 60, null, 40, 75, null, null], [30, 60, 40, 20, 75, 60, 40, 55]);
});
await stub.stop();
process.exit(process.exitCode || 0);
