// Own filament templates for manufacturers that are missing from the free filament database (SpoolmanDB, lib/inventory/filament-db.js)
// or only partly in it. Only facts from the manufacturers' shops (line, material, color name, weight;
// as of 24.11.2026) – no texts, no images. Color codes only where the manufacturer gives them: Princore names RAL numbers for four
// basic colors (converted with the usual RAL reference values); otherwise null – the app then shows a color
// by the name, the exact code can be set when creating.
// Extrudr is fully in the filament database with color codes (about 590 varieties) and needs nothing here.
// Format like the filament database: m = manufacturer, mat = material, n = name/color, w = grams, hex, src = 'template'.

// Princore: RAL values from the shop (deep black 9005, signal white 9003, telegray 4 7047, anthracite gray 7016)
const PRINCORE_RAL = { Schwarz: '#0a0a0a', 'Weiß': '#f4f4f4', Telegrau: '#d0d0d0', Anthrazit: '#293133' };
/**
 * @typedef {object} FilamentTemplate
 * @property {string} m  manufacturer
 * @property {string} mat  Material
 * @property {string} n  name/color
 * @property {number} w  grams
 * @property {string | null} hex
 * @property {null} sw  empty spool weight, temperatures (st/et/bt) and diameter (d): unknown for templates
 * @property {null} st
 * @property {null} et
 * @property {null} bt
 * @property {null} d
 * @property {'template'} src
 */

/**
 * One product line: every color in every weight (weights outside, so that the order stays like in the shop).
 * @param {string} m manufacturer
 * @param {string} mat Material
 * @param {string} prefix line name before the color ('' = none)
 * @param {string[]} colors
 * @param {number[]} [weights]
 * @param {(color: string) => string | null} [hexOf]
 * @returns {FilamentTemplate[]}
 */
const line = (m, mat, prefix, colors, weights = [1000], hexOf = () => null) => weights.flatMap((w) => colors.map((c) => ({
  m, mat, n: prefix ? `${prefix} ${c}` : c, w, sw: null, st: null, hex: hexOf(c), et: null, bt: null, d: null, src: 'template' })));

/**
 * Princore line (with RAL color codes where known).
 * @param {string} mat
 * @param {string} prefix
 * @param {string[]} colors
 * @param {number[]} [weights]
 * @returns {FilamentTemplate[]}
 */
const princoreLine = (mat, prefix, colors, weights) => line('Princore', mat, prefix, colors, weights, (c) => PRINCORE_RAL[c] || null);

/**
 * Nobufil line (without color codes).
 * @param {string} mat
 * @param {string} prefix
 * @param {string[]} colors
 * @param {number[]} [weights]
 * @returns {FilamentTemplate[]}
 */
const nobufilLine = (mat, prefix, colors, weights) => line('Nobufil', mat, prefix, colors, weights);

const PRINCORE_PLA_COLORS = ['Schwarz', 'Weiß', 'Telegrau', 'Anthrazit', 'Aprikose', 'Flamingopink', 'Leuchtgelb', 'Hellgrün', 'Himmelblau', 'Karamell', 'Leuchtpink', 'Leuchtrot',
  'Limettengrün', 'Marineblau', 'Mittelmeerblau', 'Neongrün', 'Petrol', 'Reinorange', 'Reinrot', 'Rotorange', 'Signalgrün', 'Signalorange', 'Signalviolett',
  'Sonnengelb', 'Tannengrün', 'Türkis', 'Violett', 'Babyblau', 'Ozeanblau'];
const PRINCORE_PETG_COLORS = ['Schwarz', 'Weiß', 'Telegrau', 'Anthrazit', 'Gelb', 'Flamingopink', 'Hellgrün', 'Himmelblau', 'Karamell', 'Korallenrot', 'Leuchtpink', 'Limettengrün',
  'Mahagonibraun', 'Marineblau', 'Mittelmeerblau', 'Neongrün', 'Ozeanblau', 'Petrol', 'Pfirsich', 'Reinrot', 'Signalgrün', 'Signalviolett', 'Tannengrün', 'Transparent',
  'Türkis', 'Violett', 'Weinrot'];

export const FILAMENT_TEMPLATES = [
  // ---------- Princore (princore.de) ----------
  ...princoreLine('PLA', '', PRINCORE_PLA_COLORS, [1000, 2000, 5000]),
  ...princoreLine('PLA', '', ['Leuchtrot', 'Rotorange', 'Reinrot'], [500]),
  ...princoreLine('PLA Matt', 'Matt', ['Schwarz', 'Weiß', 'Telegrau', 'Anthrazit', 'Aprikose', 'Flamingopink', 'Hellgrün', 'Himmelblau', 'Karamell', 'Leuchtgelb', 'Leuchtpink',
    'Limettengrün', 'Marineblau', 'Mittelmeerblau', 'Petrol', 'Reinrot', 'Signalgrün', 'Signalorange', 'Signalviolett', 'Tannengrün', 'Türkis', 'Violett']),
  ...princoreLine('PLA', 'ECO', ['Schwarz'], [800]),
  ...princoreLine('PETG', '', PRINCORE_PETG_COLORS, [1000, 2000, 5000]),
  ...princoreLine('PETG Matt', 'Matt', ['Schwarz', 'Weiß', 'Telegrau', 'Anthrazit', 'Ozeanblau', 'Petrol', 'Signalgrün', 'Tannengrün']),
  ...princoreLine('PETG-CF', 'Carbon', ['Schwarz'], [800]),
  ...princoreLine('ASA-CF', 'Carbon', ['Schwarz', 'Grau'], [800]),
  ...princoreLine('PA12-GF', 'Nylon PA12 GF', ['Blau', 'Gelb', 'Grau', 'Leuchtpink', 'Natur', 'Neongrün', 'Neonorange', 'Olivgrün', 'Petrol', 'Rot', 'Violett'], [500, 900, 2000]),
  ...princoreLine('PA12-CF', 'Nylon PA12 CF', ['Schwarz'], [500, 900, 2000]),
  ...princoreLine('PA12-CF', 'Nylon PA12 CF FLEX', ['Schwarz'], [500, 900, 2000]),
  ...princoreLine('PA6-CF', 'Nylon PA6 CF15', ['Schwarz'], [500, 900, 2000, 3000]),
  ...princoreLine('PP-CF', 'PP CF Carbon PRO', ['Schwarz'], [500, 800, 1800]),
  ...princoreLine('PPS-CF', 'PPS CF', ['Schwarz'], [400, 750]),

  // ---------- Nobufil (nobufil.com) – all 1.75 mm lines per the shop ----------
  ...nobufilLine('PLA', 'PLA', ['White', 'Black']),
  ...nobufilLine('PLA', 'PLAx', ['Astro Black']),
  ...nobufilLine('PLA Matt', 'PLAx Matt', ['Artist Grey', 'White', 'Black']),
  ...nobufilLine('PLA', 'PLAx LW', ['White', 'Natural', 'Classic Grey'], [850]),
  ...nobufilLine('PLA-GF', 'PLAx GF', ['White']),
  ...nobufilLine('PLA-CF', 'PLAx CF', ['Anthracite', 'Black']),
  ...nobufilLine('PLA', 'Feinschmelzer PLAx', ['Sterling Silver FS3', 'Vivid Orange FS2', 'Oxford Caramel FS13', 'Mystic Blue FS1']),
  ...nobufilLine('PETG', 'PETG', ['Classic Grey', 'Candy Amber', 'Candy Smoke Grey', 'Candy Ice Blue', 'Candy Amethyst', 'Candy Rosé', 'Industrial Dark Grey', 'Industrial Red',
    'Dark Purple', 'Industrial Beige', 'Industrial Brown', 'Industrial Light Green', 'Industrial Orange', 'Industrial Teal', 'Bright Magenta', 'Neon Pink',
    'Industrial Turquoise', 'Industrial Blue', 'Candy Blue', 'Candy Green', 'Candy Red', 'Silver', 'Stainless Steel', 'Marble White', 'Pearl White', 'Neon Orange',
    'Neon Yellow', 'Lime Green', 'Astro Grey', 'Astro Black', 'Aluminium Grey', 'Blue', 'Yellow', 'White', 'Clear', 'Black']),
  ...nobufilLine('PETG Matt', 'PETG Matt', ['Industrial Beige', 'Industrial Brown', 'White', 'Industrial Blue', 'Classic Grey', 'Industrial Red', 'Industrial Light Green',
    'Safety Yellow', 'Industrial Orange', 'Industrial Petrol', 'Black']),
  ...nobufilLine('PETG', 'Feinschmelzer PETG', ['Churchill Green FS5', 'Imperial Ruby FS4', 'Mystic Blue FS1', 'Vivid Orange FS2', 'Sterling Silver FS3', 'Oxford Caramel FS13']),
  ...nobufilLine('PETG-GF', 'PETG GF', ['Lime Green', 'Industrial Teal', 'Industrial Turquoise']),
  ...nobufilLine('PETG-CF', 'PETG CF', ['Black', 'Dark Green', 'Dark Grey', 'Dark Blue', 'Dark Burgundy']),
  ...nobufilLine('PETG', 'PETG Glow in the Dark', ['Blue', 'Green']),
  ...nobufilLine('PCTG', 'PCTG', ['Neon Yellow', 'Industrial Light Green', 'Industrial Dark Grey', 'Industrial Red', 'Astro Black', 'Astro Grey', 'Industrial Teal',
    'Industrial Turquoise', 'Stainless Steel', 'Neon Orange', 'Industrial Orange', 'Industrial Blue', 'Candy Red', 'Candy Green', 'Candy Blue', 'Lime Green',
    'Aluminium Grey', 'White', 'Black']),
  ...nobufilLine('PCTG-CF', 'PCTG CF', ['Black']),
  ...nobufilLine('PC', 'PCx', ['Black']),
  ...nobufilLine('PC-CF', 'PCx CF', ['Black']),
  ...nobufilLine('ASA', 'ASA', ['Black']),
  ...nobufilLine('ASA-CF', 'ASAx CF', ['Black', 'Anthracite'], [850]),
  ...nobufilLine('ABS', 'ABSx', ['Industrial Green', 'Industrial Light Green', 'Industrial Brown', 'Industrial Beige', 'Industrial Petrol', 'Industrial Turquoise',
    'Industrial Orange', 'Industrial Light Grey', 'Industrial Dark Grey', 'Industrial Blue', 'Industrial Yellow', 'Industrial Teal', 'Industrial Red', 'Candy Blue',
    'Candy Neon Green', 'Candy Ice Blue', 'Candy Smoke Grey', 'Candy Green', 'Candy Red', 'Neon Pink', 'Neon Yellow', 'Neon Orange', 'Astro Red', 'Astro Blue',
    'Astro Black', 'Astro Grey', 'Astro Green', 'Astro Purple', 'Copper', 'Bronze', 'Stainless Steel', 'Silver', 'Aluminium Grey', 'Marble White', 'Pearl White', 'Arctic White',
    'White', 'Black', 'Lime Green', 'Bright Magenta', 'Baby Blue', 'Classic Grey', 'Dark Purple', 'Orchid Purple']),
  ...nobufilLine('ABS', 'ABSx Matt', ['Navy Blue', 'Olive Green', 'Stone Grey', 'Desert Sand', 'Black']),
  ...nobufilLine('ABS', 'ABSx Silk', ['Raspberry']),
  ...nobufilLine('ABS', 'ABSx ESD', ['Black'], [500]),
  ...nobufilLine('ABS', 'ABSx Glow in the Dark', ['Blue', 'Green']),
];
