// Compartment labels: QR labels for shelf compartments as 3MF (clamp for the shelf strut, Panda handle, Kallax compartment, clamp clip
// or own clip), preview as SVG, label → storage location assignment, list of printed labels and deleting them.
import { labelsDownloadName } from '../util/user-file-names.js';
import { holder3mf, holderParts, CLIP, MAGNETS, ROD, STRUT_PAGES, STRUT_LAYERS, STRUT_COUNT, STRUT_WORDS, STRUT_FILE_WORDS } from '../inventory/slot-holder.js';
import { acceptValue } from '../core/legacy-values.js';
import { capParts } from '../library/lid-geometry.js';
import { model3mf } from '../library/model-3mf.js';
import { previewSvg } from './preview-svg.js';
import { clipParts } from '../inventory/own-clip.js';
import { LABEL_CODE_RE, MOUNTS, MOUNT_BY_PREFIX, FLAT_FIXINGS, byNaturalCode } from './compartment-label-inputs.js';
import { qrLink } from '../util/qr-link.js';
import { binOfCode } from '../inventory/bins.js';

/** at most this many own clips in one 3MF (one print plate) */
const MAX_CLIPS_PER_FILE = 30;

/** Codes from an input: separated by whitespace, comma or semicolon, in capital letters. @param {unknown} raw @returns {string[]} */
const splitCodes = (raw) => String(raw || '').split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);

/**
 * Query value of a label request; an old spelling becomes the new one.
 * @param {URL} url request address
 * @param {string} key query field
 * @param {string} scope place of the value (legacy table)
 * @param {string} fallback value when the field is missing
 * @returns {string}
 */
const urlValue = (url, key, scope, fallback) => String(acceptValue(scope, url.searchParams.get(key) || fallback));

/**
 * Name of a shelf clamp: words with umlauts for a title, plain words for a file name.
 * @param {string} base name of the mount kind
 * @param {Record<string, any>} options struts, side, placement
 * @param {boolean} forTitle title (true) or file name
 * @returns {string}
 */
const clampName = (base, options, forTitle) => {
  const words = forTitle ? STRUT_WORDS : STRUT_FILE_WORDS;
  return (options.struts === 2 ? [base, 'Doppelklemme'] : [base, 'Klemme', words[options.side], words[options.placement]]).join(forTitle ? ' ' : '-');
};

/**
 * Compartment labels and their routes under labels/.
 * @param {import('./labels-routes.js').LabelContext} ctx
 * @param {ReturnType<typeof import('../inventory/own-clips.js').createOwnClips>} clips
 * @returns {Record<string, (route: import('./labels-routes.js').Route) => any>} route handlers (compartmentLabels, previewLabel …)
 */
export function createCompartmentLabels(ctx, clips) {
  const { db, HttpError, send, readBody, transaction, today, logEvent, qrBase, capHole: capGet, sendSvg, send3mf } = ctx;
  const upsertLabelMap = () => db.prepare('INSERT INTO label_map (code, location) VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET location = excluded.location');
  const locationExists = (name) => !!db.prepare('SELECT 1 FROM locations WHERE name = ?').get(name);

  /** Mount from ?mount= (default shelf strut). @param {URL} url @returns {string} */
  function mountOf(url) {
    const mount = String(acceptValue('label.mount', url.searchParams.get('mount') || 'strut'));
    if (!MOUNTS[mount]) throw new HttpError(400, 'Unbekannte Halterung');
    return mount;
  }
  /** Compartment codes from ?codes= (unique, checked). @param {URL} url @returns {string[]} */
  function compartmentCodes(url) {
    const codes = [...new Set(splitCodes(url.searchParams.get('codes')))];
    if (!codes.length) throw new HttpError(400, 'Keine Fächer angegeben');
    const bad = codes.find((c) => !LABEL_CODE_RE.test(c));
    if (bad) throw new HttpError(400, `„${bad}“: nur Buchstaben, Ziffern und -, höchstens 8 Zeichen`);
    return codes;
  }
  /**
    * Clamp clip: thickness/depth of the edge in mm (comma allowed), rounded to 2 decimal places.
   * @param {URL} url
    * @param {string} key thick | depth | d (rod diameter)
    * @param {number[]} range [smallest, largest value]
    * @param {number} fallback when not given
   * @returns {number}
   */
  function clampMm(url, key, [lo, hi], fallback) {
    const raw = url.searchParams.get(key);
    if (raw == null || raw === '') return fallback;
    const value = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(value) || value < lo || value > hi) {
      throw new HttpError(400, `${{ thick: 'Dicke der Kante', d: 'Stangendurchmesser' }[key] || 'Tiefe'}: ${String(lo).replace('.', ',')} bis ${hi} mm`);
    }
    return Math.round(value * 100) / 100;
  }
  /** Flat label: adhesive tape, screws or magnet (with magnet size). @param {URL} url @returns {{ fix: string, magnet?: string }} */
  function flatFixing(url) {
    const fix = urlValue(url, 'fix', 'label.fix', 'adhesive');
    if (!FLAT_FIXINGS.includes(fix)) throw new HttpError(400, 'Unbekannte Befestigung');
    if (fix !== 'magnet') return { fix };
    const magnet = url.searchParams.get('magnet') || '8x2';
    if (!MAGNETS[magnet]) throw new HttpError(400, 'Unbekannte Magnetgröße');
    return { fix, magnet };
  }
  /**
    * Shelf clamp: over one strut (?struts=1, default) or two side by side (?struts=2), strut
   * (?side=right|left) and placement of the sign (?placement=flush|centered); default right, flush inside. The double clamp
   * always sits centered over both struts, so side and placement do not apply there.
   * @param {URL} url
   * @returns {{ struts: number, side: string, placement: string }}
   */
  function strutSide(url) {
    const struts = Number(url.searchParams.get('struts') || STRUT_COUNT[0]);
    const page = urlValue(url, 'side', 'label.side', STRUT_PAGES[0]), placement = urlValue(url, 'placement', 'label.placement', STRUT_LAYERS[0]);
    if (!STRUT_COUNT.includes(struts)) throw new HttpError(400, 'Klemme: über 1 oder 2 Streben');
    if (!STRUT_PAGES.includes(page)) throw new HttpError(400, 'Strebe: rechts oder links');
    if (!STRUT_LAYERS.includes(placement)) throw new HttpError(400, 'Lage des Schilds: bündig oder mittig');
    return struts === 2 ? { struts, side: STRUT_PAGES[0], placement: 'centered' } : { struts, side: page, placement };
  }
  /**
    * Rod clip: fit A/B/C from the test print (?fit_class=, default A) – the real labels get the same size.
   * @param {URL} url
   * @returns {{ fitClass?: string }}
   */
  function rodFit(url) {
    const fitClass = url.searchParams.get('fit_class');
    if (!fitClass) return {};
    if (!['A', 'B', 'C'].includes(fitClass)) throw new HttpError(400, 'Passung: A, B oder C');
    return { fitClass };
  }
  /**
    * Settings per mount (clamp clip, flat label and shelf clamp have some).
   * @param {string} mount
   * @param {URL} url
   * @returns {Record<string, any>}
   */
  function mountOptions(mount, url) {
    if (mount === 'clip') return { thick: clampMm(url, 'thick', CLIP.thick, CLIP.stdThick), depth: clampMm(url, 'depth', CLIP.depth, CLIP.stdDepth) };
    if (mount === 'flat') return flatFixing(url);
    if (mount === 'strut') return strutSide(url);
    if (mount === 'rod') return { d: clampMm(url, 'd', ROD.d, ROD.std), ...rodFit(url) };
    return {};
  }
  /**
    * Name of the mount for a file (without umlauts) or a title; for the shelf clamp with variant, side and position
    * ("Regal-Klemme-rechts-buendig", "Regal-Doppelklemme").
   * @param {string} mount
   * @param {Record<string, any>} options
    * @param {boolean} [forTitle] title/object name with spaces and umlauts
   * @returns {string}
   */
  function mountName(mount, options, forTitle = false) {
    if (mount === 'rod') return `${MOUNTS[mount]}-${String(options.d).replace('.', ',')}mm${options.fitClass && options.fitClass !== 'A' ? `-${options.fitClass}` : ''}`;
    if (mount !== 'strut') return MOUNTS[mount];
    return clampName(MOUNTS[mount], options, forTitle);
  }

  /**
    * 3MF of the labels: finished mount or own clip (code on the chosen surface).
   * @param {string} mount
   * @param {string[]} codes
   * @param {Record<string, any>} options
   * @param {URL} url
    * @param {string} base base address of the QR codes
   * @returns {Buffer}
   */
  function compartmentFile(mount, codes, options, url, base) {
    if (mount !== 'own') {
      const nfc = url.searchParams.get('nfc') === '1';
      const name = mountName(mount, options, true), side = mount === 'strut' ? ` (${name.split(' ').slice(1).join(', ')})` : '';
      const holders = codes.map((c) => ({ url: qrLink(base, 'F', c), text: c, name: `${name} Fach ${c}`, mount, nfc, ...options }));
      return holder3mf(holders, { title: `${MOUNTS[mount]}-Etiketten${side}` });
    }
    clips.requireCustomClips();
    const id = clips.clipIdOf(url.searchParams.get('clip')), meta = clips.clipMeta(id), face = clips.clipFace(meta, url), triangles = clips.clipTriangles(id);
    if (codes.length > MAX_CLIPS_PER_FILE) throw new HttpError(400, `Höchstens ${MAX_CLIPS_PER_FILE} eigene Clips pro Datei`);
    const holders = codes.map((c) => ({ name: `${meta.name} ${c}`, parts: clipParts(triangles, face, { url: qrLink(base, 'F', c), text: c }) }));
    return model3mf(holders, { title: `${meta.name}-Etiketten` });
  }
  /**
    * Test print of the shelf clamp: the chosen variant in sizes A/B/C (1/2/3 dots), plain plate without QR code
    * and text, single color – saves material and needs no compartments (no print note).
   * @param {import('node:http').ServerResponse} res
    * @param {Record<string, any>} options struts, side, placement or d (rod clip)
    * @param {string} [mount] strut (shelf clamp) or rod (rod clip)
   * @returns {boolean}
   */
  function clampTestLabels(res, options, mount = 'strut') {
    const title = mountName(mount, options, true);
    const items = ['A', 'B', 'C'].map((fitClass) => ({ url: 'TEST', mount, withoutCode: true, name: `${title} Test ${fitClass}`, ...options, fitClass }));
    return send3mf(res, `${mountName(mount, options)}-Test-ohne-QR-A-B-C.3mf`, holder3mf(items, { title: `${title} Testdruck A B C` }));
  }
  /**
   * Compartment labels: /api/labels/fach.3mf?mount=strut|handle|flat|clip|rod|own&codes=1-01,1-02 - with a print note per code
   * (shelf clamp additionally &struts=1|2&side=right|left&placement=flush|centered, rod clip &d=<mm>; &test=1 = test print without QR code, without compartments).
   * @param {import('./labels-routes.js').Route} route
   * @returns {boolean}
   */
  function compartmentLabels({ req, res, url }) {
    const mount = mountOf(url);
    if ((mount === 'strut' || mount === 'rod') && url.searchParams.get('test') === '1') return clampTestLabels(res, mountOptions(mount, url), mount);
    const codes = compartmentCodes(url), options = mountOptions(mount, url);
    let file;
    try { file = compartmentFile(mount, codes, options, url, qrBase(req)); } catch (e) { throw new HttpError(e.status || 500, e.message); }
    const markPrinted = db.prepare('INSERT INTO label_prints (mount, code, printed_at) VALUES (?, ?, ?) ON CONFLICT(mount, code) DO UPDATE SET printed_at = excluded.printed_at');
    for (const code of codes) markPrinted.run(mount, code, today());
    return send3mf(res, labelsDownloadName(mountName(mount, options), codes), file);
  }

  /** GET labels/map?code=K-1 → { code, location }. @param {import('./labels-routes.js').Route} route @returns {boolean} */
  function readLabelMapping({ res, url }) {
    const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
    const row = db.prepare('SELECT location FROM label_map WHERE code = ?').get(code) || binOfCode(db, code);
    return send(res, 200, { code, location: row ? row.location : null, ...(row?.bin ? { bin: row.bin } : {}) }), true;
  }
  /** PUT labels/map { code, location } ('' = delete the assignment). @param {import('./labels-routes.js').Route} route @returns {Promise<boolean>} */
  async function saveLabelMapping({ req, res }) {
    const body = await readBody(req);
    const code = String(body.code || '').trim().toUpperCase();
    if (!LABEL_CODE_RE.test(code)) throw new HttpError(400, 'Ungültiges Etikett');
    const location = String(body.location || '').trim();
    if (!location) db.prepare('DELETE FROM label_map WHERE code = ?').run(code);
    else {
      if (!locationExists(location)) throw new HttpError(400, 'Lagerort nicht gefunden');
      upsertLabelMap().run(code, location);
    }
    return send(res, 200, { code, location: location || null }), true;
  }
  const labelLocations = () => new Map(db.prepare('SELECT code, location FROM label_map').all().map((x) => [x.code.toUpperCase(), x.location]));
  /**
    * All known labels (created or assigned) with storage location: [{ code, mount, location }].
   * @param {import('./labels-routes.js').Route} route
   * @returns {boolean}
   */
  function listLabelCodes({ res }) {
    const locations = labelLocations();
    const rows = new Map();
    for (const p of db.prepare('SELECT mount, code FROM label_prints').all()) {
      const code = p.code.toUpperCase();
      rows.set(code, { code, mount: p.mount, location: locations.get(code) || null });
    }
    for (const [code, location] of locations) if (!rows.has(code)) rows.set(code, { code, mount: MOUNT_BY_PREFIX[code[0]] || 'strut', location });
    return send(res, 200, [...rows.values()].sort(byNaturalCode)), true;
  }
  /**
   * Set the labels of a storage location: PUT labels/assign { location, codes: ['K-2', …] } – other locations lose these codes.
   * @param {import('./labels-routes.js').Route} route
   * @returns {Promise<boolean>}
   */
  async function assignLabelsToLocation({ req, res }) {
    const body = await readBody(req);
    const location = String(body.location || '').trim();
    if (!locationExists(location)) throw new HttpError(400, 'Lagerort nicht gefunden');
    const codes = [...new Set((Array.isArray(body.codes) ? body.codes : []).map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
    const bad = codes.find((c) => !LABEL_CODE_RE.test(c));
    if (bad) throw new HttpError(400, `„${bad}“ ist kein gültiges Etikett (z. B. K-2, P-1, 1-01)`);
    transaction(() => {
      db.prepare('DELETE FROM label_map WHERE location = ?').run(location);
      const upsert = upsertLabelMap();
      for (const code of codes) upsert.run(code, location);
    });
    return send(res, 200, { location, codes }), true;
  }
  /**
   * Compartment labels created so far per mount: { strut: [{ code, printed_at, location }], handle: [...], …, rod: [...] }.
   * @param {import('./labels-routes.js').Route} route
   * @returns {boolean}
   */
  function listPrintedLabels({ res }) {
    const out = { strut: [], handle: [], flat: [], clip: [], rod: [], own: [] };
    const locations = labelLocations();
    for (const row of db.prepare('SELECT mount, code, printed_at FROM label_prints').all()) {
      const { mount } = row;
      if (out[mount]) out[mount].push({ code: row.code, printed_at: row.printed_at, location: locations.get(row.code.toUpperCase()) || null });
    }
    for (const mount of Object.keys(out)) out[mount].sort(byNaturalCode);
    return send(res, 200, out), true;
  }
  /**
    * Preview of the visible side as SVG: /api/labels/preview.svg?kind=compartment&mount=…&code=1-01 or kind=lid&no=7.
   * @param {import('./labels-routes.js').Route} route
   * @returns {boolean}
   */
  function previewLabel({ req, res, url }) {
    const base = qrBase(req);
    const nfc = url.searchParams.get('nfc') === '1';
    if (acceptValue('label.kind', url.searchParams.get('kind')) === 'lid') {
      const no = Math.max(1, Math.floor(Number(url.searchParams.get('no')) || 1));
      return sendSvg(res, previewSvg(capParts({ url: qrLink(base, 'R', no), text: String(no), nfc, hole: capGet(url) }), { round: true }));
    }
    const mount = mountOf(url), code = compartmentCodes(url)[0];
    // mount is checked by mountOf (own clips have no preview here)
    const holder = { url: qrLink(base, 'F', code), text: code, mount: /** @type {any} */ (mount), nfc, ...mountOptions(mount, url) };
    let svg;
    try { svg = previewSvg(holderParts(holder)); } catch (e) { throw new HttpError(e.status || 500, e.message); }
    return sendSvg(res, svg);
  }
  /** Before deleting: storage location and print note per code. @param {import('./labels-routes.js').Route} route @returns {boolean} */
  function labelDeleteInfo({ res, url }) {
    return send(res, 200, splitCodes(url.searchParams.get('codes')).map((code) => {
      const mapping = db.prepare('SELECT location FROM label_map WHERE code = ?').get(code);
      return { code, location: mapping ? mapping.location : null, printed: !!db.prepare('SELECT 1 FROM label_prints WHERE upper(code) = ?').get(code) };
    })), true;
  }
  /** Delete compartment labels: print note and assignment to the storage location. @param {import('./labels-routes.js').Route} route @returns {Promise<boolean>} */
  async function deleteLabels({ req, res }) {
    const body = await readBody(req);
    const codes = [...new Set((Array.isArray(body.codes) ? body.codes : []).map((c) => String(c).trim().toUpperCase()).filter((c) => LABEL_CODE_RE.test(c)))];
    if (!codes.length) throw new HttpError(400, 'Keine Fächer angegeben');
    transaction(() => {
      for (const code of codes) {
        db.prepare('DELETE FROM label_prints WHERE upper(code) = ?').run(code);
        db.prepare('DELETE FROM label_map WHERE upper(code) = ?').run(code);
      }
    });
    logEvent('info', 'Etiketten', `Fachschilder gelöscht: ${codes.join(', ')}`);
    return send(res, 200, { ok: true, deleted: codes }), true;
  }
  return { compartmentLabels, readLabelMapping, saveLabelMapping, listLabelCodes, assignLabelsToLocation, listPrintedLabels, previewLabel, labelDeleteInfo,
    deleteLabels };
}
