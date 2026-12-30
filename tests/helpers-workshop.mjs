// A large, invented workshop for checks of pages, lists and pickers (owner rule: many printers, many spools).
//   const w = await startPrinterFarm('mid');   // 3 printers, 100 spools, 60 prints
//   const w = await startPrinterFarm('big');   // 12 printers, 20 multicolor units, 600 spools in 150 varieties, 1500 prints, 30 queued
//   w.s / w.call (admin) / w.printers / w.units / w.spools / await w.stop()
// All printers are stand-ins on loopback addresses (no real device). Sales features stay off.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer, client, waitUntil, TESTS } from './helpers.mjs';
import { fakeBambu } from './fake-bambu.mjs';
import { machine, startMock } from './fake-printers.mjs';

const FEATURES_ON = ['next_print', 'reprint_missing', 'printer_timeline', 'product_stock', 'humidity', 'dryer', 'waste', 'progress', 'heat_warning', 'live_control'];
const MAKERS = ['Bambu Lab', 'Sunlu', 'eSun', 'Polymaker', 'Prusament', 'Filament Unger', 'Extrudr', 'Creality'];
const MATERIALS = ['PLA', 'PLA Matte', 'PETG', 'ABS', 'ASA', 'TPU'];
const COLORS = [['Schwarz', '#000000'], ['Weiß', '#ffffff'], ['Grau', '#808080'], ['Rot', '#c1121f'], ['Blau', '#1d4ed8'], ['Grün', '#15803d'],
  ['Gelb', '#facc15'], ['Orange', '#f97316'], ['Violett', '#7c3aed'], ['Braun', '#7c4a21'], ['Silber', '#c0c0c0'], ['Türkis', '#14b8a6'], ['Pink', '#ec4899']];
const PLACES = ['Regal 1 / Fach', 'Regal 2 / Fach', 'Schrank Keller Brett', 'Trockenbox', 'Kiste'];
const NAMES = ['Halter', 'Gehäuse', 'Kabelclip', 'Vase', 'Schlüsselanhänger', 'Zahnrad', 'Lüfterkanal', 'Deckel', 'Wandhaken', 'Sortiereinsatz'];

/** [name, kind, model, units, state, message]. Unit entry: name of the unit or 'HT', '3P', 'MMU' */
const BIG = [
  ['H2D Werkstatt', 'bambu', 'H2D', ['AMS A', 'AMS B', 'AMS C'], 'printing'],
  ['H2D Halle', 'bambu', 'H2D', ['AMS A', 'AMS C'], 'idle'],
  ['P1S Regal links', 'bambu', 'P1S', ['AMS A', 'AMS C'], 'printing'],
  ['P1S Regal rechts', 'bambu', 'P1S', ['AMS A', 'AMS C'], 'printing'],
  ['P1S Büro', 'bambu', 'P1S', ['AMS C'], 'paused', true],
  ['X1C Büro', 'bambu', 'X1C', ['AMS A', 'AMS B', 'AMS C'], 'printing'],
  ['P3C Keller', 'bambu', 'P3C', ['AMS 3P', 'AMS C'], 'finished'],
  ['Voron 2.4 Halle', 'moonraker', 'VORON', ['MMU Voron Halle'], 'printing'],
  ['Voron 2.4 Büro', 'moonraker', 'VORON', ['MMU Voron Büro'], 'error'],
  ['Ender Klipper Garage', 'moonraker', 'VORON', ['MMU Ender'], 'idle'],
  ['Prusa MK4 links', 'prusalink', 'MK4', ['MMU Prusa links'], 'printing'],
  ['Prusa MK4 rechts', 'prusalink', 'MK4', ['MMU Prusa rechts'], 'offline'],
];
const MID = [
  ['H2D Werkstatt', 'bambu', 'H2D', ['AMS A', 'AMS B', 'AMS C'], 'printing', true],
  ['P1S Regal', 'bambu', 'P1S', ['AMS C', 'AMS HT'], 'printing'],
  ['P3C Keller', 'bambu', 'P3C', ['AMS 3P', 'AMS C'], 'paused', true],
];
export const SIZES = {
  mid: { printers: MID, spools: 100, varieties: 50, places: 14, prints: 60, queued: 8 },
  big: { printers: BIG, spools: 600, varieties: 150, places: 40, prints: 1500, queued: 30 },
};

/** Throw on a refused call so a broken seed is seen at once. */
async function must(call, method, route, body, raw) {
  const r = await call(method, route, body, 'a', raw);
  if (r.status >= 400) throw new Error(`${method} ${route}: ${r.status} ${r.text.slice(0, 300)}`);
  return r.body;
}
/** Variety number i: maker, material, color. */
const variety = (i) => [MAKERS[i % 8], MATERIALS[(i + Math.floor(i / 8)) % 6], COLORS[(i * 5 + Math.floor(i / 6)) % 13]];
/** Storage place number i, named the way an old spreadsheet would. */
const place = (i) => `${PLACES[i % 5]} ${String(Math.floor(i / 5) + 1).padStart(2, '0')}`;

/** Spools and places through the CSV import, as after moving from a spreadsheet. */
async function importSpools(call, size) {
  const head = 'Hersteller;Material;Farbe;Farbcode;Rollengewicht g;Restgewicht g;Preis €;Kaufdatum;Shop;Lagerort;Status';
  const lines = Array.from({ length: size.spools }, (_, i) => {
    const [maker, material, [color, hex]] = variety(i % size.varieties), used = i % 3 === 0;
    const rest = used ? 150 + ((i * 37) % 800) : '';
    return [maker, material, color, hex, 1000, rest, '19,90', `${String((i % 27) + 1).padStart(2, '0')}.0${(i % 9) + 1}.2026`, 'Testshop',
      place(i % size.places), used ? 'angebrochen' : 'neu'].join(';');
  });
  const preview = await must(call, 'POST', 'import/file?name=spools.csv&kind=spools', Buffer.from(`﻿${[head, ...lines].join('\r\n')}`), 'text/csv');
  await must(call, 'POST', 'import/run', { token: preview.token, mapping: preview.mapping, skipDuplicates: false });
  const spools = await must(call, 'GET', 'spools');
  return spools.sort((a, b) => a.id - b.id);
}

/** AMS part of the report of a Bambu stand-in, built from what the app has loaded. */
function amsReport(p) {
  /** One compartment as the printer reports it. */
  const tray = (spool, i) => (spool ? { id: String(i), tray_type: spool.material.split(' ')[0], tray_color: `${(spool.color_hex || '#888888').slice(1)}FF`,
    tray_sub_brands: spool.material, remain: Math.round((spool.remaining_g ?? spool.weight_g) / 10), state: 11 } : { id: String(i) });
  let std = 0, ht = 0;
  const ams = p.units.filter((u) => u.type !== 'Externe Spule').map((u) => {
    const id = u.type === 'AMS HT' ? 128 + ht++ : std++;
    return { id: String(id), humidity: '4', humidity_raw: '23', temp: '25.0', tray: u.loaded.map(tray) };
  });
  const two = p.model === 'H2D';
  const device = two ? { extruder: { state: 2, info: [{ id: 0, snow: 0, temp: 215, diameter: '0.4' }, { id: 1, snow: 256, temp: 25, diameter: '0.6' }] } } : undefined;
  return { ams: { ams, tray_now: '0' }, nozzle_diameter: '0.4', ...(device ? { device } : {}) };
}
/** Full report of a Bambu stand-in. */
function bambuReport(p) {
  const state = { idle: 'IDLE', printing: 'RUNNING', paused: 'PAUSE', finished: 'FINISH' }[p.state] || 'IDLE';
  const job = state === 'IDLE' ? '' : p.job;
  return { command: 'push_status', gcode_state: state, mc_percent: p.percent, mc_remaining_time: state === 'RUNNING' ? 95 : 0, subtask_name: job,
    gcode_file: job ? `${job}.gcode.3mf` : '', task_id: job ? String(p.no) : '0', nozzle_temper: state === 'RUNNING' ? 215 : 25, bed_temper: 25,
    nozzle_target_temper: state === 'RUNNING' ? 215 : 0, bed_target_temper: 0,
    hms: p.message ? [{ attr: 0x07002000, code: 0x00020001 }] : [], print_error: p.message && state === 'PAUSE' ? 0x07008011 : 0,
    vt_tray: { id: '254', tray_type: 'PLA', tray_color: 'FF0000FF' }, ...amsReport(p) };
}

/** Start the stand-in of one printer; returns its connection data and the redirects its address needs. */
async function fakePrinter(p, n) {
  if (p.kind === 'bambu') {
    const ip = `127.0.0.${20 + n}`, serial = `01S00A0000000${String(n).padStart(2, '0')}`, code = 'c0ffee12';
    const fake = await fakeBambu({ serial, code, folders: { '/cache': [], '/': [], '/model': [] } });
    const timer = setInterval(() => { if (p.units) fake.report(bambuReport(p)); }, 700);
    const map = Object.fromEntries(Object.entries(fake.ports).map(([real, port]) => [`${ip}:${real}`, port]));
    /** Stop reporting and close the stand-in. */
    const stop = () => { clearInterval(timer); fake.stop(); };
    return { config: { ip, serial, code }, map, stop };
  }
  const m = machine(p.kind, Date.now);
  if (p.state === 'offline') m.online = false;
  else m.state = p.state;
  if (p.state === 'printing') Object.assign(m, { job: { name: p.job, no: p.no, began: Date.now() - 3_600_000, seen: 0 }, percent: p.percent });
  const fake = await startMock(m);
  return { config: fake.config, map: {}, stop: fake.stop };
}

/** Type and number of slots of a multicolor unit, from its name. @param {string} wanted @returns {[string, number]} */
function unitKind(wanted) {
  if (wanted === 'Externe Spule' || wanted === 'AMS HT') return [wanted, 1];
  if (wanted === 'AMS 3P') return [wanted, 7];
  return wanted.startsWith('MMU') ? ['MMU', 5] : ['AMS 2 Pro', 4];
}

/** Create one unit; a name another printer already has taken gets the printer behind it. */
async function createUnit(call, p, wanted, sort) {
  const [type, slots] = unitKind(wanted), body = { type, slots, printer_id: p.id, sort };
  let name = wanted, r = await call('POST', 'ams_units', { name, ...body });
  if (r.status >= 400) {
    name = `${wanted} (${p.name})`;
    r = await call('POST', 'ams_units', { name, ...body });
  }
  if (r.status >= 400) throw new Error(`ams_units ${name}: ${r.text}`);
  return { id: r.body.id, name, type, slots, loaded: Array(slots).fill(null) };
}

/** Put spools into a unit; some slots stay empty. */
async function fillUnit(call, unit, offset, free) {
  for (let slot = 1; slot <= unit.slots; slot++) {
    if ((slot + offset) % 4 === 0) continue;
    const spool = free.pop();
    await must(call, 'POST', 'ams/load', { unit_id: unit.id, slot, spool_id: spool.id });
    unit.loaded[slot - 1] = spool;
  }
}

/** Multicolor units of one printer (plus its external spool) with loaded spools. */
async function addUnits(call, p, free) {
  p.units = [];
  const list = [...p.unitNames, ...(p.kind === 'bambu' ? ['Externe Spule'] : [])];
  for (const [i, wanted] of list.entries()) {
    const unit = await createUnit(call, p, wanted, i * 10);
    await fillUnit(call, unit, i + p.id, free);
    p.units.push(unit);
  }
}

/** Nozzles: eleven, the H2D printers have a left and a right one. */
async function addHotends(call, printers) {
  const sizes = [0.4, 0.6, 0.2, 0.8, 0.4, 0.4, 0.6, 0.4, 0.4, 0.4, 0.6];
  for (const [i, size] of sizes.entries()) {
    const installed = i < 4, p = printers[installed ? Math.floor(i / 2) % printers.length : i % printers.length];
    await must(call, 'POST', 'hotends', { name: `Düse ${size} ${i % 2 ? 'gehärtet' : 'Standard'}`, size, manufacturer: 'Bambu Lab',
      status: installed ? 'installed' : 'stock', printer_id: p.id, ...(p.model === 'H2D' ? { tool_slot: i % 2 } : {}),
      ...(installed ? {} : { location: 'Kiste 01' }) });
  }
}

/** Finished prints of the last months, each drawing from a spool. */
async function addPrints(call, w, count) {
  const pool = w.free;
  for (let i = 0; i < count; i++) {
    const day = new Date(Date.UTC(2026, 11, 28) - Math.floor((count - i) * (300 / count)) * 86_400_000).toISOString().slice(0, 10);
    await must(call, 'POST', 'prints', { name: `${NAMES[i % 10]} ${i + 1}`, date: day, printer_id: w.printers[i % w.printers.length].id,
      duration_s: 1800 + (i % 9) * 900, result: i % 17 === 0 ? 'failed' : 'good', items: [{ spool_id: pool[(i * 7) % pool.length].id, grams: 4 + (i % 11) }] });
  }
}

/** Queue entries from invented print files. */
async function addQueue(call, count) {
  for (let i = 0; i < count; i++) {
    const [, material, [, hex]] = variety(i);
    const gcode = `; generated by PrusaSlicer\n; estimated printing time (normal mode) = ${1 + (i % 4)}h 5m 0s\n; filament used [g] = ${20 + i}\n`
      + `; filament_type = ${material.split(' ')[0]}\n; filament_colour = ${hex}\n; nozzle_diameter = 0.4\nG28\n${'G1 X1 Y1\n'.repeat(20)}`;
    await must(call, 'POST', `planned/upload?name=${encodeURIComponent(`${NAMES[i % 10]}_Auftrag_${i + 1}.gcode`)}`, Buffer.from(gcode), 'application/octet-stream');
  }
}

/** Printer records and their stand-ins (the app is restarted later with the redirects). */
async function addPrinters(call, size, w) {
  const map = {};
  for (const [n, [name, kind, model, unitNames, state, message]] of size.printers.entries()) {
    const p = { name, kind, model, unitNames, state, message, no: n + 1, percent: 20 + ((n * 13) % 70), job: `${NAMES[n % 10]} Serie ${n + 1}` };
    p.id = (await must(call, 'POST', 'printers', { name, active: true })).id;
    p.fake = await fakePrinter(p, n);
    Object.assign(map, p.fake.map);
    w.printers.push(p);
  }
  return map;
}

/** Connect every printer in the app. */
async function connect(call, printers) {
  for (const p of printers) await must(call, 'PUT', 'printer/config', { id: p.id, iface: p.kind, model: p.model, enabled: true, live: true, fetch: false, ...p.fake.config });
}

/** Restart the app so that it dials the stand-ins of the Bambu printers. */
function restartRedirected(s, map) {
  const redirect = pathToFileURL(path.join(TESTS, 'workshop-redirect.mjs')).href;
  return s.restartServer({ LAYERHOLM_WORKSHOP_REDIRECT: JSON.stringify(map), NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${redirect}` });
}

/** Stop the stand-ins and the app and remove its data folder. @param {Record<string, any>} w @returns {() => Promise<void>} */
function stopper(w) {
  return async () => {
    for (const p of w.printers) p.fake.stop();
    await w.s.stop();
    fs.rmSync(w.s.data, { recursive: true, force: true, maxRetries: 5 });
  };
}

/**
 * Start the app with the invented workshop.
 * @param {'mid'|'big'} [sizeName]
 * @returns {Promise<Record<string, any>>} { s, call, size, printers, spools, stop }
 */
export async function startPrinterFarm(sizeName = 'mid') {
  const size = SIZES[sizeName];
  let s = await startServer({ noPrinter: true, keepData: true, env: { TZ: 'Europe/Berlin' } });
  const call = client(s.H);
  await must(call, 'POST', 'auth/setup', { name: 'chef', password: 'Password-for-the-test-9' });
  await must(call, 'PUT', 'settings', { auto_book: 0, ui: { features: Object.fromEntries(FEATURES_ON.map((k) => [k, true])), usage: 'personal' } });
  const w = { size, printers: [], call };
  const map = await addPrinters(call, size, w);
  s = await restartRedirected(s, map);
  w.spools = await importSpools(call, size);
  w.free = [...w.spools];
  for (const p of w.printers) await addUnits(call, p, w.free);
  await addHotends(call, w.printers);
  await addPrints(call, w, size.prints);
  await addQueue(call, size.queued);
  await connect(call, w.printers);
  w.s = s;
  w.live = await waitUntil(async () => {
    const r = await call('GET', `printer/live?id=${w.printers[0].id}`);
    return r.status === 200 && /RUNNING/.test(r.text);
  }, 30000, 500);
  w.stop = stopper(w);
  return w;
}
