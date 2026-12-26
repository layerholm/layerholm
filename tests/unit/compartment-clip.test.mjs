// Unit tests: rack clamp with label for the filament rack (lib/inventory/slot-holder.js, route in lib/labels/compartment-labels.js), over one
// strut (right or left, label flush inside or centered) or over two struts of racks standing side by side (centered).
// Run: node --test tests/unit/
// Checked: inner width = struts + play, wall thickness, latches on both walls (opposite each other, at the height of the nut seat), position of the label and of the
// struts, that the QR code is never mirrored, that the NFC recess does not touch the walls, that everything prints without supports,
// the test sizes A/B/C and that a valid 3MF with the variant in its name comes out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holderParts, holder3mf, CLAMP_PLAY } from '../../layerholm/lib/inventory/slot-holder.js';
import { readZipEntries } from '../../layerholm/lib/util/zip3mf.js';
import { createCompartmentLabels } from '../../layerholm/lib/labels/compartment-labels.js';

const URL_F = 'HTTPS://LAYERHOLM.EXAMPLE/F/1-01';
const STRUT_WIDTH = 8;
const WALL = 1.4;
const PLAY = 0.1;          // default ('Passung' A, fit) per side
const LABEL_T = 2;         // label thickness = front of the strut
const HOLE_Z = 10.5;        // nut seat behind the front of the strut
const RECORDING = 5.45;      // nut seat (diameter measured, across flats 5.5)
const NOSE_H = 0.9;
const EPS = 1e-6;

/**
 * Parts of a rack clamp.
 * @param {Record<string, any>} [extra] 'streben', 'seite', 'lage', nfc, 'passung'
 * @returns {import('../../layerholm/lib/profiles/basic-shapes.js').Parts}
 */
const clamp = (extra = {}) => holderParts({ url: URL_F, text: '1-01', mount: 'strut', ...extra });

/**
 * Bounding box [x0, x1, y0, y1, z0, z1] of a list of boxes and meshes.
 * @param {any[]} shapes
 * @returns {number[]}
 */
function frame(shapes) {
  const r = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (const s of shapes) {
    const points = s.kind === 'box' ? [s.v.slice(0, 3), s.v.slice(3)] : s.V;
    for (const p of points) for (let a = 0; a < 3; a++) { r[2 * a] = Math.min(r[2 * a], p[a]); r[2 * a + 1] = Math.max(r[2 * a + 1], p[a]); }
  }
  return r;
}

/**
 * Walls of the clamp: meshes that reach more than 10 mm behind the label, sorted by x.
 * @param {import('../../layerholm/lib/profiles/basic-shapes.js').Parts} p
 * @returns {number[][]} frame per wall
 */
const walls = (p) => p.white.filter((s) => s.kind === 'mesh' && frame([s])[5] - frame([s])[4] > 10).map((s) => frame([s])).sort((a, b) => a[0] - b[0]);
/**
 * Latches: meshes that begin far behind the label.
 * @param {import('../../layerholm/lib/profiles/basic-shapes.js').Parts} p
 * @returns {number[][]} frame per latch
 */
const noses = (p) => p.white.filter((s) => s.kind === 'mesh' && frame([s])[4] > LABEL_T + 3).map((s) => frame([s])).sort((a, b) => a[0] - b[0]);
/**
 * Label plate (everything up to 2.5 mm depth, also QR code and text).
 * @param {import('../../layerholm/lib/profiles/basic-shapes.js').Parts} p
 * @returns {any[]}
 */
const labelParts = (p) => p.white.filter((s) => frame([s])[5] <= 2.5).concat(p.black);

test('Standard: eine Strebe, rechts, innen bündig – Innenweite 8,2 mm (Passung A), Wand 1,4 mm an der Schildkante', () => {
  const standard = clamp(), explicit = clamp({ struts: 1, side: 'right', placement: 'flush' });
  assert.deepEqual(standard, explicit);
  const a = clamp({ fitClass: 'A' });
  assert.deepEqual(walls(standard), walls(a), 'Standard = Passung A (nur ohne Punkte)');
  const [leftWall, right] = walls(standard);
  assert.ok(Math.abs(leftWall[0]) < EPS && Math.abs(leftWall[1] - WALL) < EPS, 'linke Wand 0 … 1,4');
  assert.ok(Math.abs(right[0] - leftWall[1] - (STRUT_WIDTH + 2 * PLAY)) < EPS, 'Innenweite 8,2');
  assert.ok(Math.abs(right[1] - right[0] - WALL) < EPS, 'rechte Wand 1,4');
  assert.deepEqual(standard.struts.map((s) => s.map((v) => Math.round(v * 100) / 100)), [[1.5, 9.5]]);
  assert.deepEqual(frame(labelParts(standard)).slice(0, 2), [0, 20]);
  assert.deepEqual(standard.size.map((v) => Math.round(v * 100) / 100), [20, 26.8, 17.5]);
});

test('Innenweite = Streben + 2 × Spiel für 1 und 2 Streben und alle Testgrößen', () => {
  for (const struts of [1, 2]) {
    for (const [fitClass, play] of Object.entries(CLAMP_PLAY)) {
      const [l, r] = walls(clamp({ struts: struts, fitClass }));
      assert.ok(Math.abs(r[0] - l[1] - (struts * STRUT_WIDTH + 2 * play)) < EPS, `${struts} Strebe(n), ${fitClass}`);
      assert.ok(Math.abs(l[1] - l[0] - WALL) < EPS && Math.abs(r[1] - r[0] - WALL) < EPS);
    }
  }
  assert.deepEqual(CLAMP_PLAY, { A: 0.1, B: 0.2, C: 0.3 });
});

test('Wände reichen 15,5 mm hinter die Strebenvorderseite und 16 mm hoch, unten am Schild', () => {
  for (const extra of [{}, { struts: 2 }, { nfc: true }]) {
    const p = clamp(extra), H = p.size[1];
    for (const w of walls(p)) {
      assert.ok(Math.abs(w[4] - (LABEL_T - 0.01)) < EPS && Math.abs(w[5] - (LABEL_T + 15.5)) < EPS, 'Tiefe');
      assert.ok(Math.abs(w[3] - H) < EPS && Math.abs(w[2] - (H - 16)) < EPS, 'Höhe');
    }
  }
});

test('Rastnasen an beiden Innenwänden gegenüber – Einzel- und Doppel-Klemme, mit NFC und im Testdruck', () => {
  /** Check the latch on the inside of this wall. @type {(p: any, wall: number[], direction: number) => void} */
  const check = (p, wall, direction) => {
    const [n] = noses(p).filter((x) => (direction > 0 ? Math.abs(x[0] - (wall[1] - 0.05)) < EPS : Math.abs(x[1] - (wall[0] + 0.05)) < EPS));
    assert.ok(n, 'Nase an dieser Wand');
    const width = n[3] - n[2], middleZ = (n[4] + n[5]) / 2, middleY = (n[2] + n[3]) / 2;
    assert.ok(Math.abs(n[1] - n[0] - NOSE_H - 0.05) < EPS, 'ragt 0,9 mm in die Klemme');
    assert.ok(Math.abs(width - 2 * (3.2 + 0.05)) < 1e-3, `Grundfläche Ø 6,4 (${width})`);
    assert.ok(Math.abs(middleZ - (LABEL_T + HOLE_Z)) < 1e-3, 'Höhe der Mutter-Aufnahme');
    assert.ok(Math.abs(middleY - (p.size[1] - 8)) < 1e-3, '8 mm über der Schild-Unterkante');
  };
  for (const extra of [{ side: 'right' }, { side: 'left' }, { placement: 'centered' }, { struts: 2 }, { nfc: true }, { fitClass: 'A', withoutCode: true }]) {
    const p = clamp(extra), [l, r] = walls(p), [n0, n1] = noses(p);
    assert.equal(noses(p).length, 2, `zwei Nasen (${JSON.stringify(extra)})`);
    check(p, l, 1);
    check(p, r, -1);
    assert.ok(Math.abs(n0[2] - n1[2]) < EPS && Math.abs(n0[4] - n1[4]) < EPS, 'gegenüber: gleiche Höhe und Tiefe');
  }
});

test('Testdruck ohne QR-Code: einfarbig, schlichte Platte so hoch wie die Wände, Klemme unverändert', () => {
  for (const extra of [{}, { struts: 2 }, { side: 'left', placement: 'centered' }]) {
    const withValue = clamp({ ...extra, fitClass: 'B' }), without = clamp({ ...extra, fitClass: 'B', withoutCode: true });
    assert.equal(without.black.length, 0, 'kein QR-Code, keine Schrift');
    assert.deepEqual(without.size.map((v) => Math.round(v * 100) / 100), [20, 16, 18.1]);
    assert.deepEqual(walls(without).map((w) => [w[0], w[1], w[4], w[5]]), walls(withValue).map((w) => [w[0], w[1], w[4], w[5]]), 'Klemme gleich');
  }
  const { routes, sentList: sent } = routesWithStubs();
  routes.compartmentLabels({ req: {}, res: {}, url: new URL('http://h/api/labels/compartment.3mf?mount=strut&test=1&struts=1&side=right&placement=flush') });
  routes.compartmentLabels({ req: {}, res: {}, url: new URL('http://h/api/labels/compartment.3mf?mount=strut&test=1&struts=2') });
  assert.equal(sent[0].name, 'Regal-Klemme-rechts-buendig-Test-ohne-QR-A-B-C.3mf');
  assert.equal(sent[1].name, 'Regal-Doppelklemme-Test-ohne-QR-A-B-C.3mf');
  const parts = readZipEntries(sent[0].file, () => true);
  const meshes = [...String(parts['3D/Objects/object_1.model']).matchAll(/<mesh>[\s\S]*?<\/mesh>/g)].map((m) => m[0]);
  assert.equal(meshes.length, 3, 'drei Teile, je nur weiß');
  assert.ok(meshes.every(closedMesh));
  assert.match(String(parts['Metadata/model_settings.config']), /Regal Klemme rechts bündig Test C|Regal Klemme rechts buendig Test C/);
});

test('Nase mit Vorspannung: an der Strebenoberfläche breiter als die Aufnahme, Wand je Größe 0,1–0,45 mm aufgebogen', () => {
  const preload = {};
  for (const [fitClass, play] of Object.entries(CLAMP_PLAY)) {
    const p = clamp({ fitClass }), [l] = walls(p);
    const [n] = noses(p).filter((x) => Math.abs(x[0] - (l[1] - 0.05)) < EPS);
    const r0 = (n[3] - n[2]) / 2 - 0.05, h = n[1] - n[0] - 0.05; // 45°: the radius decreases by 1 mm per mm of distance to the wall
    const anStrut = 2 * (r0 - play);
    assert.ok(anStrut > RECORDING + 0.3, fitClass + ': Kegel an der Strebe ' + anStrut.toFixed(2));
    assert.ok(2 * (r0 - h) < RECORDING, 'Spitze passt in die Aufnahme');
    preload[fitClass] = Math.round(((2 * r0 - RECORDING) / 2 - play) * 1000) / 1000;
    assert.ok(preload[fitClass] > 0.1 && preload[fitClass] < 0.45, fitClass + ': Vorspannung ' + preload[fitClass]);
    assert.ok(l[5] - (LABEL_T + HOLE_Z + r0) >= 1.5, 'hinter der Nase mindestens 1,5 mm Wand');
  }
  assert.deepEqual(preload, { A: 0.375, B: 0.275, C: 0.175 });
});

test('Linke Strebe ist das Spiegelbild der rechten – der QR-Code bleibt ungespiegelt', () => {
  for (const placement of ['flush', 'centered']) {
    for (const nfc of [false, true]) {
      const right = clamp({ side: 'right', placement, nfc }), leftOne = clamp({ side: 'left', placement, nfc });
      const W = right.size[0];
      assert.deepEqual(leftOne.size, right.size);
      const [rs] = right.struts, [ls] = leftOne.struts;
      assert.ok(Math.abs(ls[0] - (W - rs[1])) < EPS && Math.abs(ls[1] - (W - rs[0])) < EPS, `Strebe gespiegelt (${placement}, nfc ${nfc})`);
      const rw = walls(right), lw = walls(leftOne);
      assert.ok(Math.abs(lw[0][0] - (W - rw[1][1])) < EPS && Math.abs(lw[1][1] - (W - rw[0][0])) < EPS, 'Wände gespiegelt');
      assert.deepEqual(leftOne.black, right.black, 'QR-Code und Nummer gleich (nicht gespiegelt)');
    }
  }
});

test('Mittig: Schildmitte = Strebenmitte; Doppel-Klemme: Schildmitte = Stoß der beiden Streben', () => {
  for (const nfc of [false, true]) {
    for (const extra of [{ placement: 'centered' }, { placement: 'centered', side: 'left' }, { struts: 2 }, { struts: 2, side: 'left', placement: 'flush' }]) {
      const p = clamp({ ...extra, nfc });
      const [sx0, sx1] = frame(labelParts(p));
      const middle = (sx0 + sx1) / 2, struts = (p.struts[0][0] + p.struts[p.struts.length - 1][1]) / 2;
      assert.ok(Math.abs(middle - struts) < EPS, `${JSON.stringify(extra)}, nfc ${nfc}`);
      const [w0, w1] = [walls(p)[0][0], walls(p)[1][1]];
      assert.ok(w0 >= sx0 - EPS && w1 <= sx1 + EPS, 'Klemme ganz hinter dem Schild');
    }
  }
  const double = clamp({ struts: 2 });
  assert.equal(double.struts.length, 2);
  assert.ok(Math.abs(double.struts[0][1] - double.struts[1][0]) < EPS, 'Streben liegen aneinander');
  assert.equal(double.clamp.placement, 'centered');
});

test('Bündig: ins Fach ragen nur Wand und Spiel (1,5 mm), der Rest über die Außenseite der Strebe', () => {
  for (const nfc of [false, true]) {
    const right = clamp({ side: 'right', nfc }), leftOne = clamp({ side: 'left', nfc });
    const W = right.size[0];
    assert.ok(Math.abs(right.struts[0][0] - (WALL + PLAY)) < EPS && Math.abs(W - leftOne.struts[0][1] - (WALL + PLAY)) < EPS);
    assert.ok(Math.abs(W - right.struts[0][1] - (nfc ? 20.5 : 10.5)) < EPS, 'außen');
  }
});

/**
 * Grid points in a rectangle (x0 ≤ x < x1, y0 ≤ y < y1), added up step by step.
 * @param {number} x0 start x
 * @param {number} x1 end x (excluded)
 * @param {number} dx step x
 * @param {number} y0 start y
 * @param {number} y1 end y (excluded)
 * @param {number} dy step y
 * @returns {Array<[number, number]>}
 */
function grid(x0, x1, dx, y0, y1, dy) {
  const points = [];
  for (let x = x0; x < x1; x += dx) {
    for (let y = y0; y < y1; y += dy) points.push([x, y]);
  }
  return points;
}

/**
 * Does a box reach at the point (x, y) from at most zTo to at least zFrom?
 * @param {any[]} quader boxes of the label
 * @param {number} x x
 * @param {number} y y
 * @param {number} zUntil lower edge at most
 * @param {number} zFrom upper edge at least
 * @returns {boolean}
 */
const fullAt = (quader, x, y, zUntil, zFrom) => quader.some(({ v }) => x >= v[0] && x <= v[3] && y >= v[1] && y <= v[4] && v[2] <= zUntil && v[5] >= zFrom);

test('NFC-Mulde berührt die Wände nie – hinter den Wänden ist das Schild voll', () => {
  for (const extra of [{}, { side: 'left' }, { placement: 'centered' }, { struts: 2 }]) {
    const p = clamp({ ...extra, nfc: true });
    const quader = p.white.filter((s) => s.kind === 'box');
    const points = walls(p).flatMap(([wx0, wx1, wy0, wy1]) => grid(wx0 + 0.05, wx1, 0.3, wy0 + 0.05, wy1, 0.5));
    for (const [x, y] of points) {
      assert.ok(fullAt(quader, x, y, 1.8, 1.99), `${JSON.stringify(extra)}: Loch in der Rückseite bei x ${x.toFixed(2)}, y ${y.toFixed(2)}`);
    }
  }
});

test('NFC-Mulde (Ø 25,9 × 0,5) bei Einzel- und Doppel-Klemme: Schild 30 mm breit, Mulde ganz über den Wänden', () => {
  for (const extra of [{}, { side: 'left' }, { placement: 'centered' }, { struts: 2 }]) {
    const p = clamp({ ...extra, nfc: true }), [W, H] = p.size;
    assert.equal(W, 30);
    const wallTop = H - 16;
    // Scan the back: where does no box reach to z = 2? That is the recess (floor at 1.5 mm).
    const quader = p.white.filter((s) => s.kind === 'box');
    const nested = grid(0.1, W, 0.4, 0.1, H, 0.4).filter(([x, y]) => !fullAt(quader, x, y, 1.8, 1.99));
    for (const [x, y] of nested) assert.ok(fullAt(quader, x, y, 0.7, 1.49), 'Muldenboden 1,5 mm');
    const xs = nested.map((t) => t[0]), ys = nested.map((t) => t[1]);
    assert.ok(Math.max(...xs) - Math.min(...xs) >= 25, `Mulde breit genug (${JSON.stringify(extra)})`);
    assert.ok(Math.max(...ys) - Math.min(...ys) >= 25, 'Mulde hoch genug');
    assert.ok(Math.max(...ys) <= wallTop - 0.3 + 0.4, 'Mulde endet über den Wänden');
  }
});

/**
 * Triangles of all meshes of a part as vertices.
 * @param {any} part parts from holderParts
 * @returns {Array<number[][]>}
 */
const triangles = (part) => part.white.filter((x) => x.kind === 'mesh').flatMap((s) => s.T.map(([a, b, c]) => [s.V[a], s.V[b], s.V[c]]));

/**
 * Does the triangle point steeper than 45° downward (not degenerate)?
 * @param {number[][]} ecken [p, q, r]
 * @returns {boolean}
 */
function steepToBottom([p, q, r]) {
  const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], len = Math.hypot(...n);
  return !(len < 1e-9 || n[2] / len > -Math.SQRT1_2 - 1e-6);
}

test('Druck ohne Stützen: keine nach unten zeigende Fläche steiler als 45° über dem Schild', () => {
  for (const extra of [{}, { side: 'left' }, { struts: 2 }, { fitClass: 'C' }]) {
    for (const [p, q, r] of triangles(clamp(extra)).filter(steepToBottom)) {
      assert.ok(Math.max(p[2], q[2], r[2]) <= LABEL_T + EPS, `Überhang bei z ${p[2].toFixed(2)} (${JSON.stringify(extra)})`);
    }
  }
});

test('Testgrößen A/B/C haben 1/2/3 Punkte oben auf der Wand, ohne Angabe keine', () => {
  /** Number of points behind the wall end. @type {(p: any) => number} */
  const points = (p) => p.white.filter((s) => s.kind === 'box' && s.v[2] > LABEL_T + 14).length;
  assert.equal(points(clamp()), 0);
  assert.deepEqual(['A', 'B', 'C'].map((g) => points(clamp({ fitClass: g }))), [1, 2, 3]);
  assert.deepEqual(['A', 'B', 'C'].map((g) => points(clamp({ fitClass: g, struts: 2 }))), [1, 2, 3]);
});

test('Unbekannte Strebenzahl, Seite, Lage oder Passung → Fehler 400', () => {
  assert.throws(() => clamp({ struts: 3 }), (e) => e.status === 400);
  assert.throws(() => clamp({ side: 'top' }), (e) => e.status === 400);
  assert.throws(() => clamp({ placement: 'crooked' }), (e) => e.status === 400);
  assert.throws(() => clamp({ fitClass: 'D' }), (e) => e.status === 400);
  assert.throws(() => clamp({ fitClass: 'toString' }), (e) => e.status === 400);
});

/**
 * Every edge of a mesh must occur equally often in the opposite direction (closed, equally oriented hull).
 * @param {Array<Array<number|string>>} T triangles
 * @returns {boolean}
 */
function closedT(T) {
  const edges = new Map();
  for (const [a, b, c] of T) for (const [p, q] of [[a, b], [b, c], [c, a]]) edges.set(`${p}>${q}`, (edges.get(`${p}>${q}`) || 0) + 1);
  return [...edges].every(([k, n]) => edges.get(k.split('>').reverse().join('>')) === n);
}
/**
 * Closed hull of a <mesh> from the 3MF.
 * @param {string} xml
 * @returns {boolean}
 */
const closedMesh = (xml) => closedT([...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].map((m) => [m[1], m[2], m[3]]));

/**
 * Six times the volume of a mesh (triple products; positive for triangles oriented outward).
 * @param {{ V: number[][], T: number[][] }} s Netz
 * @returns {number}
 */
function volume(s) {
  let vol = 0;
  for (const [a, b, c] of s.T) {
    const [p, q, r] = [s.V[a], s.V[b], s.V[c]];
    vol += p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
  }
  return vol;
}

test('Netze der Klemme (Wände, Nasen) sind geschlossen und nach außen orientiert', () => {
  for (const extra of [{}, { struts: 2 }, { side: 'left', nfc: true }]) {
    for (const s of clamp(extra).white.filter((x) => x.kind === 'mesh')) {
      assert.ok(closedT(s.T), 'closed');
      assert.ok(volume(s) > 0, 'Volumen positiv');
    }
  }
});

test('3MF je Variante gültig: alle Netze geschlossen, nur Schilder (kein Zusatzteil), Variante im Namen', () => {
  const variants = [{ struts: 1, side: 'right', placement: 'flush' }, { struts: 1, side: 'left', placement: 'centered' },
    { struts: 2, side: 'right', placement: 'centered' }];
  for (const v of variants) {
    const items = ['1-01', '1-02'].map((c) => ({ url: `HTTPS://X.EXAMPLE/F/${c}`, text: c, name: `Regal ${v.struts} ${v.side} Fach ${c}`, mount: 'strut', ...v }));
    const parts = readZipEntries(holder3mf(items, { title: 'Test' }), () => true);
    assert.ok(parts['3D/3dmodel.model'] && parts['3D/Objects/object_1.model'] && parts['[Content_Types].xml']);
    const objects = String(parts['3D/Objects/object_1.model']);
    const meshes = [...objects.matchAll(/<mesh>[\s\S]*?<\/mesh>/g)].map((m) => m[0]);
    assert.equal(meshes.length, 4, 'je Schild weiß + schwarz');
    assert.ok(meshes.every(closedMesh), 'alle Netze geschlossen');
    assert.ok(!/NaN|Infinity/.test(objects));
    const settings = String(parts['Metadata/model_settings.config']);
    assert.equal((settings.match(/<object id=/g) || []).length, 2);
    assert.ok(settings.includes(`Regal ${v.struts} ${v.side} Fach 1-01`));
  }
});

/**
 * Compartment label routes with dummies (database, answer) – only compartmentLabels and previewLabel are needed.
 * @returns {{ routes: Record<string, Function>, sentList: Array<{ name: string, file: Buffer }>, svgs: string[] }}
 */
function routesWithStubs() {
  const sent = [], svgs = [];
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  const db = { prepare: () => ({ run() {}, get() { return null; }, all() { return []; } }) };
  const ctx = {
    db, HttpError, send() { return true; }, readBody: async () => ({}), transaction: (fn) => fn(), today: () => '2026-11-28', logEvent() {},
    qrBase: () => 'HTTPS://X.EXAMPLE', capHole: () => 55,
    sendSvg: (_res, svg) => { svgs.push(svg); return true; },
    send3mf: (_res, name, file) => { sent.push({ name, file }); return true; },
  };
  const routes = createCompartmentLabels(/** @type {any} */ (ctx), /** @type {any} */ ({}));
  return { routes, sentList: sent, svgs };
}

test('Download: Dateiname und Titel nennen Variante, Seite und Lage; andere Halterungen unverändert', () => {
  const { routes, sentList: sent } = routesWithStubs();
  /** Call the route. @type {(query: string) => void} */
  const load = (query) => routes.compartmentLabels({ req: {}, res: {}, url: new URL(`http://h/api/labels/compartment.3mf?${query}`) });
  load('mount=strut&codes=1-01');
  load('mount=strut&codes=1-01,1-02,1-03&struts=1&side=left&placement=centered');
  load('mount=strut&codes=1-01&struts=2&side=left&placement=flush');
  load('mount=handle&codes=P-1');
  assert.equal(sent[0].name, 'Regal-Klemme-rechts-buendig-Etiketten-1-01.3mf');
  assert.equal(sent[1].name, 'Regal-Klemme-links-mittig-Etiketten-1-01-bis-1-03.3mf');
  assert.equal(sent[2].name, 'Regal-Doppelklemme-Etiketten-1-01.3mf');
  assert.equal(sent[3].name, 'Panda-Etiketten-P-1.3mf');
  /** Title of the 3MF. @type {(i: number) => string} */
  const title = (i) => String(readZipEntries(sent[i].file, (n) => n === '3D/3dmodel.model')['3D/3dmodel.model']).match(/name="Title">([^<]*)</)[1];
  assert.equal(title(1), 'Regal-Etiketten (Klemme, links, mittig)');
  assert.equal(title(2), 'Regal-Etiketten (Doppelklemme)');
  assert.equal(title(3), 'Panda-Etiketten');
  const settings = String(readZipEntries(sent[1].file, (n) => n.endsWith('model_settings.config'))['Metadata/model_settings.config']);
  assert.ok(settings.includes('Regal Klemme links mittig Fach 1-02'), 'Objektname mit Variante, Seite und Lage (ü wird ue)');
  assert.throws(() => load('mount=strut&codes=1-01&side=quer'), (e) => e.status === 400);
  assert.throws(() => load('mount=strut&codes=1-01&placement=quer'), (e) => e.status === 400);
  assert.throws(() => load('mount=strut&codes=1-01&struts=3'), (e) => e.status === 400);
});

test('Vorschau zeigt die Strebe(n) an der gewählten Stelle', () => {
  const { routes, svgs } = routesWithStubs();
  /** Fetch the preview. @type {(query: string) => void} */
  const preview = (query) => routes.previewLabel({ req: {}, res: {}, url: new URL(`http://h/api/labels/preview.svg?kind=compartment&codes=1-01&${query}`) });
  preview('mount=strut&side=left&placement=flush');
  preview('mount=strut&struts=2');
  preview('mount=handle');
  assert.match(svgs[0], /<rect x="10\.5" y="26\.8" width="8"/);
  assert.match(svgs[1], /<rect x="2" y="26\.8" width="8"[\s\S]*<rect x="10" y="26\.8" width="8"/);
  assert.ok(!svgs[2].includes('stroke-dasharray'), 'Panda-Vorschau ohne Strebe');
});

test('Wände werden nach hinten dünner: 1,4 mm an der Wurzel, 1,0 mm am Wandende, innen gerade', () => {
  const p = clamp({ fitClass: 'A' }), [l, r] = walls(p), sp = p.clamp.play;
  for (const w of [l, r]) assert.ok(Math.abs(w[1] - w[0] - 1.4) < EPS, 'Wurzel 1,4 mm');
  const ends = p.white.filter((s) => s.kind === 'mesh' && frame([s])[5] - frame([s])[4] > 10).map((s) => s.V.filter((v) => Math.abs(v[2] - frame([s])[5]) < 1e-6).map((v) => v[0]));
  for (const xs of ends) assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 0.6) < EPS,
    `Wandende 1,0 mm = 0,6 Stirnfläche + 0,4 Einführschräge (${Math.max(...xs) - Math.min(...xs)})`);
  assert.ok(Math.abs(r[0] - l[1] - 8 - 2 * sp) < EPS, 'Innenweite unverändert');
});
