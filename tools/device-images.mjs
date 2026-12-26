// Draws the device images for the appendix of the manual (booklets/images/devices/*.svg).
// Own, simplified drawings, no manufacturer photos. Not to scale.
// Usage: node tools/device-images.mjs  (the appendix of the manual includes the files)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'booklets', 'images', 'devices');
fs.mkdirSync(OUT, { recursive: true });

// Colors (like the guide: dark gray, turquoise as the accent)
const C = {
  line: '#4a545b', body: '#eef1f3', body2: '#dde2e6', body3: '#c3cbd0', dark: '#2a3135',
  glass: '#d3e9ed', accent: '#1fb5a3', accentD: '#12877a', plate: '#3b4349', ground: '#e4e9ec',
};
const RAINBOW = ['#e63946', '#f4801f', '#f6c90e', '#43a047', '#1fb5a3', '#2f6fde', '#7b4fd1'];

const W = 240, H = 180, G = 164; // drawing area, ground line
/**
 * Put an SVG frame with a common line style around the drawing.
 * @param {string} inner drawing
 * @param {number} [w] width
 * @param {number} [h] height
 * @returns {string}
 */
const svg = (inner, w = W, h = H) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
<g fill="none" stroke="${C.line}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">
${inner}
</g>
</svg>
`;
const rect = (x, y, w, h, fill = C.body, rx = 0, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"${extra}/>`;
const line = (x1, y1, x2, y2, extra = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${extra}/>`;
const circ = (cx, cy, r, fill = C.body, extra = '') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"${extra}/>`;
const shadow = (cx, w) => `<ellipse cx="${cx}" cy="${G + 2}" rx="${w / 2}" ry="4" fill="${C.ground}" stroke="none"/>`;
const screen = (x, y, w = 16, h = 10) => rect(x, y, w, h, C.dark, 1.5) + rect(x + 2, y + 2, w - 4, h - 4, C.accent, 1, ' stroke="none"');
// Spool from the front (circle) – flange, filament, hub
/**
 * Draw a spool from the front: flange, filament in its color, hub.
 * @param {number} cx center x
 * @param {number} cy center y
 * @param {number} r Radius
 * @param {string} col Filamentfarbe
 * @returns {string} SVG
 */
const spool = (cx, cy, r, col) => circ(cx, cy, r, C.body2) + circ(cx, cy, r * 0.78, col, ' stroke="none"') + circ(cx, cy, r * 0.32, C.body)
  + circ(cx, cy, r * 0.12, C.dark, ' stroke="none"');
// Spool from the side (rectangle with filament)
const spoolSide = (x, y, w, h, col) => rect(x, y, w, h, C.body2, 2) + rect(x + 2.5, y + h * 0.12, w - 5, h * 0.76, col, 1, ' stroke="none"');
// Print head (small block with a nozzle)
const head = (x, y, w = 18, h = 14, col = C.dark) => rect(x, y, w, h, col, 2) + `<path d="M${x + w / 2 - 3} ${y + h} h6 l-3 5 z" fill="${C.body3}"/>`;
// small printed part on the plate
const part = (x, y, col = C.accent) => `<path d="M${x} ${y} h14 l-2 -10 h-10 z" fill="${col}" stroke="${C.line}"/>`;

const files = {};

// ---------- Printers ----------
// Bambu, enclosed (X1C, P1S, P2S …)
files['box'] = svg(`${shadow(120, 140)}
${rect(52, 28, 136, 136, C.body, 8)}
${rect(60, 36, 120, 104, C.glass, 4, ' fill-opacity=".75"')}
${line(60, 50, 180, 50, ` stroke="${C.body3}"`)}
${head(108, 52)}
${rect(72, 112, 96, 6, C.plate, 1)}
${part(113, 112, RAINBOW[5])}
${screen(62, 146, 22, 12)}
${line(150, 152, 176, 152, ` stroke="${C.body3}"`)}
${rect(52, 22, 136, 8, C.body2, 3)}`);

// Bambu H2D: wide, two nozzles
files['h2d'] = svg(`${shadow(120, 186)}
${rect(28, 26, 184, 138, C.body, 8)}
${rect(36, 34, 168, 106, C.glass, 4, ' fill-opacity=".75"')}
${line(36, 48, 204, 48, ` stroke="${C.body3}"`)}
${rect(98, 50, 44, 16, C.dark, 2)}
<path d="M108 66 h6 l-3 5 z M126 66 h6 l-3 5 z" fill="${C.body3}"/>
${rect(50, 116, 140, 6, C.plate, 1)}
${part(96, 116, RAINBOW[0])}${part(130, 116, RAINBOW[2])}
${screen(38, 146, 26, 12)}
${rect(28, 20, 184, 8, C.body2, 3)}`);

// Bambu A1: open, the bed moves back and forth
files['a1'] = svg(`${shadow(120, 170)}
${rect(40, 146, 160, 18, C.body, 4)}
${rect(46, 40, 10, 108, C.body2, 2)}${rect(184, 40, 10, 108, C.body2, 2)}
${rect(40, 32, 160, 10, C.body, 3)}
${rect(46, 74, 148, 8, C.body3, 2)}
${head(104, 70, 22, 18)}
${rect(66, 136, 108, 6, C.plate, 1)}
${part(108, 136, RAINBOW[3])}
${screen(150, 150, 20, 10)}`);

// Bambu A1 mini – cantilever from the left
files['a1mini'] = svg(`${shadow(116, 130)}
${rect(58, 146, 120, 18, C.body, 4)}
${rect(60, 36, 14, 112, C.body2, 3)}
${rect(66, 76, 92, 9, C.body3, 2)}
${head(126, 72, 20, 17)}
${rect(92, 136, 72, 6, C.plate, 1)}
${part(122, 136, RAINBOW[1])}
${screen(140, 150, 18, 10)}`);

// Prusa MK4 / MK4S / MINI – open frame
files['prusa'] = svg(`${shadow(120, 166)}
${rect(42, 148, 156, 16, C.body, 3)}
<path d="M58 148 V36 H182 V148" stroke-width="9" stroke="${C.dark}"/>
<path d="M58 148 V36 H182 V148" stroke-width="5" stroke="${C.body3}"/>
${rect(62, 84, 116, 7, C.body2, 2)}
${head(108, 76, 22, 20, C.accentD)}
${rect(70, 136, 100, 6, C.plate, 1)}
${part(113, 136, RAINBOW[0])}
${rect(42, 150, 34, 12, C.body2, 2)}${screen(46, 151, 26, 10)}`);

// Prusa CORE One / XL: closed cube, the XL with a tool changer
files['prusa-xl'] = svg(`${shadow(120, 176)}
${rect(32, 24, 176, 140, C.body, 4)}
${rect(40, 32, 160, 112, C.glass, 2, ' fill-opacity=".7"')}
${line(40, 46, 200, 46, ` stroke="${C.body3}"`)}
${[0, 1, 2, 3, 4].map((i) => rect(52 + i * 30, 36, 18, 12, [RAINBOW[0], RAINBOW[2], RAINBOW[3], RAINBOW[5], RAINBOW[6]][i], 2)).join('')}
${head(110, 70, 20, 16, C.accentD)}
${rect(54, 124, 132, 6, C.plate, 1)}
${part(114, 124, RAINBOW[5])}
${screen(36, 148, 26, 12)}`);

// Klipper (Voron, Sovol, Creality K1/K2): cube made of aluminium profiles
files['klipper'] = svg(`${shadow(120, 150)}
${rect(48, 24, 144, 140, C.glass, 2, ' fill-opacity=".55"')}
${[[48, 24, 144, 6], [48, 158, 144, 6], [48, 24, 6, 140], [186, 24, 6, 140], [48, 100, 144, 4]].map(([x, y, w, h]) => rect(x, y, w, h, C.dark, 1)).join('')}
${rect(56, 40, 128, 6, C.body3, 1)}
${head(110, 34, 20, 16, C.accentD)}
${rect(66, 92, 108, 6, C.plate, 1)}
${part(113, 92, RAINBOW[6])}
${line(70, 98, 70, 158, ` stroke="${C.body3}"`)}${line(170, 98, 170, 158, ` stroke="${C.body3}"`)}
${rect(102, 128, 36, 24, C.dark, 3)}${rect(105, 131, 30, 18, C.accent, 2, ' stroke="none"')}`);

// OctoPrint: older open printer with a Raspberry Pi next to it
files['octoprint'] = svg(`${shadow(110, 170)}
${rect(30, 150, 140, 14, C.body, 3)}
<path d="M44 150 V40 H156 V150" stroke-width="7" stroke="${C.dark}"/>
${rect(48, 82, 104, 7, C.body3, 2)}
${head(90, 76, 20, 18)}
${rect(52, 138, 96, 6, C.plate, 1)}
${part(93, 138, RAINBOW[2])}
${screen(36, 152, 22, 10)}
<path d="M170 156 C182 156 186 150 190 142" stroke="${C.body3}" stroke-width="2"/>
${rect(180, 124, 40, 26, '#3f9a52', 3)}
${rect(186, 129, 10, 8, C.dark, 1, ' stroke="none"')}${rect(200, 129, 14, 4, C.body3, 1, ' stroke="none"')}${rect(200, 136, 14, 4, C.body3, 1, ' stroke="none"')}
${line(184, 145, 216, 145, ' stroke="#f6c90e" stroke-dasharray="2 2"')}`);

// ---------- Multi-color units ----------
const four = [RAINBOW[0], RAINBOW[2], RAINBOW[3], RAINBOW[5]];
// AMS – flat box, four spools side by side, lid with window
files['ams'] = svg(`${shadow(120, 190)}
${rect(26, 74, 188, 90, C.body, 8)}
${rect(32, 64, 176, 22, C.glass, 6, ' fill-opacity=".8"')}
${four.map((c, i) => spoolSide(40 + i * 42, 70, 32, 58, c)).join('')}
${rect(26, 112, 188, 52, C.body, 6)}
${four.map((_, i) => circ(56 + i * 42, 128, 3, C.dark, ' stroke="none"')).join('')}
${line(40, 146, 200, 146, ` stroke="${C.body3}"`)}`);

// AMS 2 Pro: like the AMS, with drying (heat) and a display
files['ams2pro'] = svg(`${shadow(120, 190)}
${rect(26, 74, 188, 90, C.body, 8)}
${rect(32, 64, 176, 22, C.glass, 6, ' fill-opacity=".8"')}
${four.map((c, i) => spoolSide(40 + i * 42, 70, 32, 58, c)).join('')}
${rect(26, 112, 188, 52, C.body, 6)}
${screen(36, 122, 22, 12)}
${four.map((_, i) => circ(84 + i * 30, 128, 3, C.dark, ' stroke="none"')).join('')}
${[0, 1, 2].map((i) => `<path d="M${98 + i * 22} 58 c-5 -6 5 -10 0 -16 c-5 -6 5 -10 0 -16" stroke="${C.warn || '#e8590c'}" stroke-width="2"/>`).join('')}
${line(70, 148, 200, 148, ` stroke="${C.body3}"`)}`);

// AMS HT: one spool, with drying
files['amsht'] = svg(`${shadow(120, 100)}
${rect(72, 60, 96, 104, C.body, 8)}
${rect(78, 50, 84, 22, C.glass, 6, ' fill-opacity=".8"')}
${spoolSide(98, 56, 44, 64, RAINBOW[1])}
${rect(72, 110, 96, 54, C.body, 6)}
${screen(80, 120, 22, 12)}
${circ(136, 126, 3, C.dark, ' stroke="none"')}
${[0, 1].map((i) => `<path d="M${108 + i * 24} 44 c-5 -6 5 -10 0 -16 c-5 -6 5 -10 0 -16" stroke="#e8590c" stroke-width="2"/>`).join('')}`);

// AMS lite: open stand, four spools in a cross
files['amslite'] = svg(`${shadow(120, 150)}
${rect(66, 150, 108, 14, C.body, 4)}
${rect(114, 40, 12, 112, C.body2, 3)}
${spool(80, 64, 26, RAINBOW[0])}${spool(160, 64, 26, RAINBOW[2])}
${spool(80, 118, 26, RAINBOW[3])}${spool(160, 118, 26, RAINBOW[5])}
${circ(120, 92, 10, C.dark)}${circ(120, 92, 4, C.accent, ' stroke="none"')}`);

// ---------- Rainbow print ----------
// Vase in seven colors on the print plate, next to it the wipe tower with every color change
{
  const bands = [];
  const n = 70, top = 22, bottom = 150, cx = 112;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1); // 0 = bottom
    const y = bottom - (bottom - top) * (i + 1) / n;
    const h = (bottom - top) / n + 0.6;
    const r = 30 + 16 * Math.sin(Math.PI * (0.15 + t * 0.85)) - 8 * t; // bauchige Vase
    const col = RAINBOW[Math.min(RAINBOW.length - 1, Math.floor(t * RAINBOW.length))];
    bands.push(`<rect x="${(cx - r).toFixed(1)}" y="${y.toFixed(1)}" width="${(2 * r).toFixed(1)}" height="${h.toFixed(1)}" fill="${col}" stroke="none"/>`);
  }
  // fine layer lines
  const layers = [];
  for (let y = 26; y < 150; y += 4) layers.push(`<line x1="60" y1="${y}" x2="164" y2="${y}" stroke="#ffffff" stroke-opacity=".22" stroke-width=".8"/>`);
  const tower = RAINBOW.map((c, i) => `<rect x="196" y="${150 - (i + 1) * 12}" width="20" height="12" fill="${c}" stroke="none"/>`).join('');
  const poop = RAINBOW.slice(0, 5).map((c, i) => circ(236 + (i % 3) * 7, 146 - Math.floor(i / 3) * 6, 4, c, ' stroke="none"')).join('');
  files['rainbow'] = svg(`<clipPath id="vase"><path d="M${82} 150 C60 120 58 80 78 50 C86 38 92 30 96 22 H128 C132 30 138 38 146 50 C166 80 164 120 142 150 Z"/></clipPath>
<rect x="20" y="150" width="240" height="12" rx="2" fill="${C.plate}"/>
<line x1="24" y1="156" x2="256" y2="156" stroke="#5b656c" stroke-dasharray="3 5" stroke-width="1"/>
<g clip-path="url(#vase)">${bands.join('')}${layers.join('')}</g>
<path d="M82 150 C60 120 58 80 78 50 C86 38 92 30 96 22 H128 C132 30 138 38 146 50 C166 80 164 120 142 150 Z"/>
<ellipse cx="112" cy="22" rx="16" ry="3" fill="#ffffff" fill-opacity=".5"/>
${tower}${rect(196, 66, 20, 84, 'none')}
${poop}
<text x="206" y="58" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="9" fill="${C.line}" stroke="none">Wischturm</text>`, 280, H);
}

for (const [name, s] of Object.entries(files)) fs.writeFileSync(path.join(OUT, `${name}.svg`), s);
console.log(`Geräte-Bilder: ${Object.keys(files).length} Dateien in booklets/images/devices/`);
