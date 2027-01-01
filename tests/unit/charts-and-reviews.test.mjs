// Charts, month review cards and badges

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { pluralSource, source, textCutSource } from './browser-source.mjs';
import { BADGE_DEFS, cleanStreakDays } from '../../layerholm/lib/billing/badges.js';

// ---------- charts ----------
// Unit test: charts as SVG (public/charts.js): bar, line, area, pie, axes, table, chosen chart type, pie only for shares.

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Escape HTML like basics.js. @param {any} v @returns {string} */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ctx = vm.createContext({ Math, String, Number, Array, Set, Map, Object, JSON, esc, fmtPct: (n) => `${n} %`,
  fmtNum: (n, d = 1) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d }),
  document: { querySelector: () => null }, api: async () => ({ types: {} }) });
vm.runInContext(`${pluralSource()}\n${textCutSource()}`, ctx);
vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'charts.js'), 'utf8'), ctx, { filename: 'charts.js' });
/** Fetch a name from the script. @param {string} n @returns {any} */
const g = (n) => vm.runInContext(n, ctx);
/** Value without foreign-realm types. @param {any} v @returns {any} */
const plain = (v) => JSON.parse(JSON.stringify(v));
/** Sample chart. @param {object} [extra] @returns {any} */
const spec = (extra = {}) => ({ id: 'spend_period', title: 'Ausgaben', labels: ['Jan 26', 'Feb 26', 'Mär 26'], xlabels: ['Jan', 'Feb', 'Mär'], values: [10, 30, 20],
  format: (v) => `${v} €`, unit: 'Betrag', ...extra });
/** Drawing. @param {any} s @param {string} kind @returns {string} */
const draw = (s, kind) => g('chartsDraw')(s, kind);

test('Balken: ein Rechteck je Wert, Achse und Beschriftung', () => {
  const svg = draw(spec(), 'bar');
  assert.equal((svg.match(/class="ch-bar"/g) || []).length, 3);
  assert.match(svg, /<svg viewBox="0 0 \d+ 210"/);
  assert.match(svg, /ch-lbl[^>]*>Feb</);
  assert.match(svg, /<title>Feb 26: 30 €<\/title>/);
  assert.match(svg, /role="img" aria-label="Ausgaben, Balkendiagramm mit 3 Werten/);
});
test('Linie und Fläche: Pfad mit Punkten, Fläche nur bei „area“', () => {
  const line = draw(spec(), 'line'), area = draw(spec(), 'area');
  assert.equal((line.match(/class="ch-dot"/g) || []).length, 3);
  assert.match(line, /class="ch-line" d="M/);
  assert.ok(!line.includes('ch-area'));
  assert.match(area, /class="ch-area"\s+d="M[^"]* Z"/);
});
test('Torte: nur bei Anteilen erlaubt, Legende mit Prozent, mehr als 6 Teile werden „Übrige“', () => {
  assert.deepEqual(plain(g('chartsKinds')(spec())), ['bar', 'line', 'area']);
  const share = spec({ share: true, labels: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], values: [8, 7, 6, 5, 4, 3, 2, 1] });
  assert.deepEqual(plain(g('chartsKinds')(share)), ['bar', 'line', 'area', 'pie']);
  const pie = draw(share, 'pie');
  assert.equal((pie.match(/class="ch-slice"/g) || []).length, 6);
  assert.match(pie, /Übrige/);
  assert.match(pie, /ch-legend/);
  assert.ok(!g('chartsKinds')(spec({ share: true, values: [0, 0, 0] })).includes('pie'), 'ohne positive Werte keine Torte');
});
test('Waagerechte Rubriken: Balken bleiben als antippbare Zeilen mit Link', () => {
  const rows = draw(spec({ horizontal: true, hrefs: ['#a', '#b', '#c'] }), 'bar');
  assert.match(rows, /<a href="#b" class="bar-row ch-mark" data-i="1">/);
});
test('Achse: runde Schritte, auch bei lauter Nullen und Negativem', () => {
  const s = g('chartsScale');
  assert.deepEqual(JSON.parse(JSON.stringify(s([0, 0]))), { lo: 0, hi: 1, ticks: [0, 1] });
  const r = s([10, 30, 20]);
  assert.ok(r.hi >= 30 && r.lo === 0 && r.ticks.length >= 3);
  assert.ok(s([-5, 10]).lo <= -5);
});
test('Tabelle als Alternative und Text wird maskiert', () => {
  const html = g('chartsHtml')(spec({ labels: ['<b>x</b>', 'y', 'z'] }));
  assert.match(html, /<details class="ch-table">/);
  assert.ok(!html.includes('<b>x</b>'));
  assert.match(html, /aria-pressed="true"[^>]*>Balken|class="on">Balken/);
});
test('gewählte Art gilt, eine nicht erlaubte Wahl fällt auf Balken zurück', () => {
  vm.runInContext("chartsPrefs = { spend_period: 'pie', other: 'line' }", ctx);
  assert.equal(g('chartsKind')(spec()), 'bar', 'Torte ist bei einer Zeitreihe nicht erlaubt');
  assert.equal(g('chartsKind')(spec({ id: 'other' })), 'line');
});

// ---------- month review cards ----------
// Month review cards and badge texts in the browser: which cards appear, what they show, how the picture is drawn.

/** Fake getComputedStyle for one theme. @param {Record<string, string>} theme variable → value @returns {() => object} */
const styleOf = (theme) => () => ({ getPropertyValue: (k) => theme[k] || '' });
/** The parts of the print costs, as pages.js has them. */
const costPartsSource = /const PAGES_ROUNDING_EUR = [\s\S]*?\nfunction pagesCostParts\(r\) \{[\s\S]*?\n\}/.exec(source('pages.js'))?.[0];
/** The month names, as period.js has them. */
const monthNamesSource = /^const PERIOD_MONTHS = .*$/m.exec(source('period.js'))?.[0];
/** Load a browser file with small stand-ins for the helpers it uses. */
const load = (file, extra = '', theme = {}) => {
  /** Stand-ins for the helpers the files use. */
  const ctx = { ROUTES: {}, fmtPct: (n) => `${n} %`, fmtNum: (n, d = 1) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d }),
    fmtKg: (kg) => `${kg} kg`, fmtEur: (n) => `${Number(n).toFixed(2)} €`,
    pagesFmtDur: (s) => `${Math.round(s / 60)} min`, pagesFmtHours: (h) => `${h} h`, esc: (s) => String(s), feat: () => true,
    getComputedStyle: styleOf(theme), document: { documentElement: {} }, stockMetersOf: (/** @type {any} */ _s, /** @type {number} */ g) => Math.round(g / 3),
    countText: (/** @type {number} */ n, /** @type {number} */ _d, /** @type {string} */ one, /** @type {string} */ many) => `${n} ${n === 1 ? one : many}` };
  const shared = file === 'month-review.js' ? source('review-picture.js') : '';
  vm.runInNewContext(`${pluralSource()}${costPartsSource}\n${monthNamesSource}\n${source(file)}\n${shared}\n${extra}`, ctx);
  return /** @type {any} */ (ctx);
};
const month = { month: '2026-11', prints: 4, ok: 3, hours: 12.5, kg: 0.8, cost: 7.5, material: 5, power: 2.5, longest_s: 7200, own_kwh: null,
  colors: [{ color: 'Blau', g: 500 }, { color: 'Rot', g: 300 }], materials: [{ material: 'PETG', g: 800 }] };

test('a month with prints gives eight cards; success rate is 75 %', () => {
  const { monthReviewCards } = load('month-review.js', 'this.monthReviewCards = monthReviewCards;');
  const cards = monthReviewCards(month);
  assert.equal(cards.map((c) => c.id).join(), 'prints,hours,filament,distance,costs,favourite,longest,success');
  assert.equal(cards.find((c) => c.id === 'success').big, '75 %');
  assert.equal(cards.find((c) => c.id === 'favourite').big, 'Blau');
  assert.ok(cards.find((c) => c.id === 'filament').lines.includes('Blau: 500 g'));
});

test('p19a N2: the cost card names every kind, so its lines add up to the sum', () => {
  const { monthReviewCards } = load('month-review.js', 'this.monthReviewCards = monthReviewCards;');
  const costs = { ...month, cost: 57.64, material: 41.6, power: 2.91, depreciation: 8, consumables: 2.13, parts: 1, markup: 2 };
  const card = monthReviewCards(costs).find((c) => c.id === 'costs');
  const sum = card.lines.reduce((total, line) => total + Number(/ (-?[\d.]+) €$/.exec(line)?.[1] || 0), 0);
  assert.equal(sum.toFixed(2), '57.64', card.lines.join(' | '));
});

test('no prints: no cards. No own power data: no savings line. With it: the line appears', () => {
  const { monthReviewCards } = load('month-review.js', 'this.monthReviewCards = monthReviewCards;');
  assert.equal(monthReviewCards({ ...month, prints: 0 }).length, 0);
  assert.ok(!monthReviewCards(month).find((c) => c.id === 'costs').lines.some((l) => /eigenem Strom/.test(l)));
  assert.ok(monthReviewCards({ ...month, own_kwh: 3.2 }).find((c) => c.id === 'costs').lines.some((l) => /eigenem Strom/.test(l)));
});

test('the label names the month in German', () => {
  const { monthReviewLabel } = load('month-review.js', 'this.monthReviewLabel = monthReviewLabel;');
  assert.equal(monthReviewLabel('2026-11'), 'November 2026');
  assert.equal(monthReviewLabel('2026-03'), 'März 2026');
});

test('the picture uses the colours of the theme and writes title, number and foot line', () => {
  const dark = { '--surface': '#182120', '--text': '#e6ecea', '--muted': '#9aa8a4', '--accent': '#2bb3a5', '--line': '#2c3936' };
  const { monthReviewDraw } = load('month-review.js', 'this.monthReviewDraw = monthReviewDraw;', dark);
  const fills = [], texts = [];
  /** Drawing calls the test needs; every other call does nothing. */
  const methods = {
    /** Every text is 100 px wide. @returns {{ width: number }} */
    measureText() { return { width: 100 }; },
    /** Record the drawn text. @param {string} t text @returns {void} */
    fillText(t) { texts.push(t); },
  };
  /** Fake drawing surface: records colours that are set, answers calls from methods. */
  const g = new Proxy(methods, {
    /** Colour set: remember it. @param {object} target methods @param {string} key property @param {any} v value @returns {boolean} */
    set(target, key, v) { if (key === 'fillStyle' || key === 'strokeStyle') fills.push(v); return true; },
    /** Known method or a no-op. @param {any} target methods @param {string} key name @returns {Function} */
    get(target, key) { return target[key] || (() => {}); },
  });
  /** Fake canvas. */
  const canvas = { getContext: () => g };
  monthReviewDraw(canvas, { title: 'Drucke', big: '4', lines: ['3 davon gelungen'] }, 'November 2026');
  assert.equal(canvas.width, 600);
  assert.ok(fills.includes('#182120') && fills.includes('#2bb3a5'), 'dark theme colours are used');
  assert.equal(texts.join('|'), 'Drucke|4|3 davon gelungen|Layerholm · November 2026');
});

// source guard: forbidden pattern: the month review file must not gain a call that sends data away
test('the saved picture stays on this device: no network calls in the file', () => {
  assert.doesNotMatch(source('month-review.js').replace(/api\('GET', `monthreview/, ''), /fetch\(|XMLHttpRequest|sendBeacon|https?:\/\//);
});

test('every badge has a text, and nothing else', () => {
  const { BADGES_TEXT } = load('badges.js', 'this.BADGES_TEXT = BADGES_TEXT;');
  assert.equal(Object.keys(BADGES_TEXT).sort().join(), BADGE_DEFS.map((d) => d.id).sort().join());
});

/** Browser storage that keeps its values in a plain object. @param {Record<string, string>} store @returns {any} */
const fakeStorage = (store) => ({ getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } });
test('badge notice: first check on a device is silent, later ones announce only new badges', async () => {
  const store = {}, toasts = [];
  const ctx = load('badges.js', 'this.check = badgesCheckNew;');
  ctx.localStorage = fakeStorage(store);
  let free = false;
  /** Collect the notices; one that finds no free place is not shown. @param {string} msg @param {string} _label @param {any} _click @param {() => void} shown */
  ctx.toastWhenFree = (msg, _label, _click, shown) => { toasts.push(msg); if (free) shown(); };
  let answer = { badges: [{ id: 'first_print', earned: true }, { id: 'prints_10', earned: false }] };
  /** Fake answer of GET badges. @returns {Promise<any>} */
  ctx.api = async () => answer;
  /** Run the check in the page context. @returns {any} */
  const run = () => vm.runInContext('check()', ctx);
  await run();
  assert.equal(toasts.length, 0, 'first check: silent');
  answer = { badges: [{ id: 'first_print', earned: true }, { id: 'prints_10', earned: true }] };
  await run();
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /Neues Abzeichen: 10 Drucke/);
  free = true;
  await run();
  assert.equal(toasts.length, 2, 'not shown the first time: announced again');
  await run();
  assert.equal(toasts.length, 2, 'announced once per device');
});

// ---------- badges streak ----------
// Streak badge: 30 days without a failed print, shown by at least 10 prints.

/** n good prints, one per day from a start date. */
const run = (start, n) => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10), success: 1 }));

test('30 days with 31 good prints count', () => {
  assert.equal(cleanStreakDays(run('2026-01-01', 31)), 30);
});
test('a failed print in the middle splits the run', () => {
  const rows = run('2026-01-01', 31);
  rows[15] = { ...rows[15], success: 0 };
  assert.equal(cleanStreakDays(rows), 0);
});
test('29 days are not enough', () => {
  assert.equal(cleanStreakDays(run('2026-01-01', 30)), 0);
});
test('a long gap with only a few prints does not count', () => {
  assert.equal(cleanStreakDays([{ date: '2026-01-01', success: 1 }, { date: '2026-03-01', success: 1 }]), 0);
});
test('the longest run counts, also after an earlier failure', () => {
  const rows = [...run('2026-01-01', 5), { date: '2026-01-06', success: 0 }, ...run('2026-02-01', 40)];
  assert.equal(cleanStreakDays(rows), 39);
});
test('badge ids are unique and every id has a target', () => {
  assert.equal(new Set(BADGE_DEFS.map((d) => d.id)).size, BADGE_DEFS.length);
  assert.ok(BADGE_DEFS.every((d) => d.target > 0));
});
