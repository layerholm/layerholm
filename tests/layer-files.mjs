// G-code and 3MF files made for the layer preview tests, in the way each slicer writes its comments.
import { zipBuild } from './zip-build.mjs';

/** A square of 20 mm with its corner at (x, y) at the current height, extruding relative. @param {number} x @param {number} y */
export const square = (x, y) => [`G0 X${x} Y${y} F9000`, `G1 X${x + 20} Y${y} E1`, `G1 X${x + 20} Y${y + 20} E1`, `G1 X${x} Y${y + 20} E1`, `G1 X${x} Y${y} E1`].join('\n');

const START = 'M83\nG28\nG1 Z5 F600\nG1 X0 Y1 E5 ; priming line of the printer, before the first layer\n';

/** Bambu Studio: settings on top, CHANGE_LAYER, Z_HEIGHT, FEATURE, flush block, filament change. @param {number} [layers] */
export function bambu(layers = 3) {
  const head = '; HEADER_BLOCK_START\n; CONFIG_BLOCK_START\n; filament_colour = #FF0000;#00FF00\n; printable_area = 0x0,256x0,256x256,0x256\n; CONFIG_BLOCK_END\n';
  const body = Array.from({ length: layers }, (_, n) => `; CHANGE_LAYER\n; Z_HEIGHT: ${((n + 1) * 0.2).toFixed(1)}\nG1 Z${((n + 1) * 0.2).toFixed(1)}\n` +
    `; FEATURE: Outer wall\n${square(100, 100)}\n; FEATURE: Sparse infill\nG0 X105 Y105\nG1 X115 Y115 E1\nT1\n; FLUSH_START\nG1 X40 Y40 E2\n; FLUSH_END\n` +
    '; FEATURE: Prime tower\nG1 X50 Y40 E1\n; FEATURE: Support interface\nG1 X60 Y40 E1\nT255\nT1000\nT0\n');
  return head + START + body.join('');
}

/** OrcaSlicer: LAYER_CHANGE, Z:, TYPE:, arcs, settings at the end. */
export function orca() {
  return `${START};LAYER_CHANGE\n;Z:0.3\nG1 Z0.3\n;TYPE:Internal solid infill\nG0 X110 Y100\nG2 X90 Y100 I-10 J0 E1\n;TYPE:Skirt\nG3 X110 Y100 I10 J0 E1\n` +
    ';LAYER_CHANGE\n;Z:0.5\nG1 Z0.5\n;TYPE:Gap infill\nG0 X50 Y50\nG1 X60 Y50 E1\n; filament_colour = #112233\n';
}

/** PrusaSlicer: absolute extrusion with G92 E0, Z-hop between the moves, its own words. */
export function prusa() {
  return 'G90\nM82\nG92 E0\n;LAYER_CHANGE\n;Z:0.2\n;HEIGHT:0.2\nG1 Z0.2 F720\nG1 E-.8 F2100\nG1 Z0.6\nG1 X10 Y10\nG1 Z0.2\nG1 E0.8\n;TYPE:External perimeter\n' +
    'G1 X30 Y10 E2\nG92 E0\nG1 X30 Y30 E1\n;TYPE:Wipe tower\nG1 X40 Y30 E2\n' +
    ';TYPE:Support material\nG1 X50 Y30 E3\n; extruder_colour = "";""\n; bed_shape = 0x0,250x0,250x210,0x210\n';
}

/** Cura: ;LAYER:n without a height, TYPE: words in capitals. */
export function cura() {
  return 'G90\nM82\nG92 E0\n;LAYER_COUNT:2\n;LAYER:0\nG0 X10 Y10 Z0.27\n;TYPE:WALL-OUTER\nG1 X20 Y10 E1\n;TYPE:SKIN\nG1 X20 Y20 E2\n;TYPE:FILL\nG1 X10 Y20 E3\n' +
    ';TYPE:SUPPORT\nG1 X10 Y30 E4\n;TYPE:PRIME-TOWER\nG1 X15 Y30 E5\n;LAYER:1\nG0 Z0.47\n;TYPE:WALL-INNER\nG1 X20 Y30 E6\n';
}

/** What the queue reads of each plate: without it a 3MF counts as not sliced. @param {number} n */
const plateInfo = (n) => `<plate><metadata key="index" value="${n}"/><metadata key="prediction" value="3600"/><metadata key="weight" value="12"/>` +
  '<filament id="1" type="PLA" color="#FF0000" used_g="12"/></plate>';

/** A sliced 3MF with one G-code entry per plate. @param {string[]} plates */
export const sliced3mf = (plates) => zipBuild([['3D/3dmodel.model', '<model/>'],
  ['Metadata/slice_info.config', `<config>${plates.map((_, n) => plateInfo(n + 1)).join('')}</config>`],
  ...plates.map((g, n) => /** @type {[string, string]} */ ([`Metadata/plate_${n + 1}.gcode`, g])),
  ['Metadata/plate_1.gcode.md5', 'abc']]);

/** Straight lines across the ring, around its hole. @param {number} gap mm between two lines */
function infill(gap) {
  const out = [];
  /** One line from y = a to y = b. @param {number} x @param {number[]} ends */
  const add = (x, [a, b]) => out.push(`G0 X${128 + x} Y${(128 + a).toFixed(2)}`, `G1 Y${(128 + b).toFixed(2)} E1`);
  for (let x = -36; x <= 36; x += gap) {
    const outer = Math.sqrt(39 * 39 - x * x), inner = Math.abs(x) < 17 ? Math.sqrt(17 * 17 - x * x) : 0;
    for (const ends of inner ? [[-outer, -inner], [inner, outer]] : [[-outer, outer]]) add(x, ends);
  }
  return out;
}

/** A ring of 40 mm with a hole, lines of infill, a support block and a prime tower, two filaments: something to look at. @param {number} layers */
export function showpiece(layers) {
  const out = ['; filament_colour = #1F6FB2;#F2F2F2', '; printable_area = 0x0,256x0,256x256,0x256', 'M83'];
  /** A full circle of radius r around the middle. @param {number} r */
  const ring = (r) => `G0 X${128 + r} Y128\nG3 X${128 + r} Y128 I${-r} J0 E2`;
  for (let n = 0; n < layers; n++) {
    out.push('; CHANGE_LAYER', `; Z_HEIGHT: ${((n + 1) * 0.2).toFixed(2)}`, `G1 Z${((n + 1) * 0.2).toFixed(2)}`, 'T0', '; FEATURE: Outer wall', ring(40), ring(16),
      '; FEATURE: Inner wall', ring(39.55), ring(16.45), `; FEATURE: ${n % 20 === 0 ? 'Top surface' : 'Sparse infill'}`);
    out.push(...infill(n % 20 === 0 ? 0.6 : 4));
    out.push('; FEATURE: Support');
    for (let y = 0; y <= 20; y += 2) out.push(`G0 X${180} Y${110 + y}`, `G1 X${196} E1`);
    out.push('T1', '; FEATURE: Prime tower');
    for (let y = 0; y <= 20; y += 0.8) out.push(`G0 X${60} Y${180 + y}`, `G1 X${85} E1`);
  }
  return out.join('\n');
}
