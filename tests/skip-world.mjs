// World of the "leave out a part" tests: the app, one Bambu P1S stand-in with a sliced file of three labelled parts and one Klipper stand-in that
// knows exclude_object. No real printer; all names and numbers made up.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { client, setFeatures, waitUntil } from './helpers.mjs';
import { startBehind } from './batch-start-bambu.mjs';
import { fakeBambu } from './fake-bambu.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';
import { zipBuild } from './zip-build.mjs';

const SERIAL = '01S00A000000088', CODE = 'c0ffee12';
/** print.fun with bit 49: the printer says it can skip objects */
export const CAN_SKIP = '2000000000000';
/** The three parts: number as in the slice file and the square it covers in the pick picture */
export const PARTS = [{ id: 52, name: 'Disc', at: [4, 4] }, { id: 632, name: 'Ring', at: [24, 4] }, { id: 70000, name: 'Bracket', at: [4, 24] }];

/** One PNG chunk. @param {string} type @param {Buffer} data */
function chunk(type, data) {
  const head = Buffer.alloc(8), sum = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  head.write(type, 4);
  sum.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, sum]);
}

/** Paint the rectangle of one part. @param {Buffer} raw scan lines @param {{ size: number[], square: number[] }} o @param {typeof PARTS[0]} part */
function paint(raw, { size: [width], square: [w, h] }, { id, at: [x0, y0] }) {
  for (let i = 0; i < w * h; i++) raw.set([id & 255, (id >> 8) & 255, id >> 16], (y0 + Math.floor(i / w)) * (width * 3 + 1) + 1 + (x0 + (i % w)) * 3);
}

/**
 * An RGB picture, black, with a rectangle in the colour of each part's number.
 * @param {typeof PARTS} parts
 * @param {{ size: number[], square: number[] }} [o] picture and rectangle: width, height
 */
export function pickPng(parts = PARTS, o = { size: [40, 40], square: [10, 10] }) {
  const [width, height] = o.size, raw = Buffer.alloc(height * (width * 3 + 1)), ihdr = Buffer.alloc(13);
  for (const part of parts) paint(raw, o, part);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A sliced 3MF with these parts. @param {{ labelled?: boolean, picked?: typeof PARTS }} [o] */
export function partsFile({ labelled = true, picked = PARTS } = {}) {
  const objects = PARTS.map((p) => `<object identify_id="${p.id}" name="${p.name}" skipped="false"/>`).join('');
  const config = `<config><plate><metadata key="index" value="1"/><metadata key="label_object_enabled" value="${labelled}"/>${objects}`
    + '<filament id="1" type="PLA" color="#FF0000" used_g="30"/></plate></config>';
  return zipBuild([['Metadata/slice_info.config', config], ['Metadata/plate_1.gcode', 'G28\n'], ['Metadata/pick_1.png', pickPng(picked)]]);
}

/** The Bambu stand-in: reports a running print of the file "Trio" and takes parts away when told (unless deaf). */
async function fakeBambuPrinter() {
  const data = partsFile();
  const fake = await fakeBambu({ serial: SERIAL, code: CODE, folders: { '/': [], '/cache': [{ name: 'Trio.gcode.3mf', data }], '/model': [] } });
  const printer = { state: 'RUNNING', fun: CAN_SKIP, skipped: /** @type {number[]} */ ([]), deaf: false };
  /** One full report. */
  const report = () => fake.report({ command: 'push_status', gcode_state: printer.state, mc_percent: 30, subtask_name: 'Trio',
    gcode_file: '/data/Metadata/plate_1.gcode', task_id: '7', fun: printer.fun, s_obj: printer.skipped, nozzle_temper: 210, bed_temper: 60 });
  /** Answer of the printer: success, the parts go unless it is deaf. @param {any} request */
  fake.answer = (request) => {
    if (request.print?.command === 'skip_objects' && !printer.deaf) printer.skipped = [...printer.skipped, ...request.print.obj_list];
    return request.print ? { print: { ...request.print, result: 'success' } } : null;
  };
  return { fake, printer, timer: setInterval(report, 300) };
}

/** The Klipper stand-in with three parts on a 200 mm bed. */
async function fakeKlipper() {
  const fake = await startFakeMoonraker('K');
  fake.progress = 0.3;
  /** A 20 mm square. @param {string} name @param {number} x @param {number} y */
  const square = (name, x, y) => ({ name, center: [x + 10, y + 10], polygon: [[x, y], [x + 20, y], [x + 20, y + 20], [x, y + 20]] });
  fake.exclude = { objects: [square('DISC.STL_ID_0', 20, 20), square('RING.STL_ID_1', 100, 20), square('BRACKET.STL_ID_2', 20, 100)], excluded_objects: [] };
  return fake;
}

/** Create both printers. @param {(...a: any[]) => Promise<any>} call @param {any} klipper */
async function addPrinters(call, klipper) {
  const bambu = (await call('POST', 'printers', { name: 'P1S', active: true })).body;
  await call('PUT', 'printer/config', { id: bambu.id, iface: 'bambu', ip: '127.0.0.1', serial: SERIAL, code: CODE, model: 'P1S', enabled: true, live: true });
  const other = await addFakePrinter(call, 'Voron', klipper);
  return { bambu: bambu.id, klipper: other.id };
}

/**
 * Start app and stand-ins with an admin "chef"; the feature "skip_objects" is still off.
 * @returns {Promise<any>} { s, call, ids, printer (Bambu state), fake (Bambu), klipper, password, state(id), stop }
 */
export async function startSkipWorld() {
  const { fake, printer, timer } = await fakeBambuPrinter();
  const klipper = await fakeKlipper();
  const s = await startBehind(fake);
  const call = client(s.H), password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password });
  const ids = await addPrinters(call, klipper);
  /** The running job of a printer is known to the app. @param {number} id */
  const state = async (id) => (await call('GET', `printer/skip?id=${id}`)).body;
  /** Both printers report a running print that the app follows. */
  const followed = () => waitUntil(async () => (await call('GET', 'printer/list')).body.filter((p) => p.state === 'RUNNING').length === 2, 20000, 200);
  /** Stop everything. */
  const stop = async () => {
    clearInterval(timer);
    await s.stop();
    fake.stop();
    klipper.srv.close();
  };
  return { s, call, ids, printer, fake, klipper, password, state, followed, stop, setFeatures };
}
