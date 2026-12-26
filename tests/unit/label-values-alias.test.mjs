// german-all: allow legacy names (this test sends the old German label words on purpose: mount 'griff', 'flach', 'klemm', 'eigen' and kind 'rolle', 'teil', 'fach', 'deckel')
// Step 18 (package 6): the label holders and kinds are English (handle, flat, clip, own; spool, part, compartment, lid).
// An old request or an old stored word still works and leads to the same result and the same stored word as the new one.
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { createCompartmentLabels } from '../../layerholm/lib/labels/compartment-labels.js';
import { MOUNTS, MOUNT_BY_PREFIX } from '../../layerholm/lib/labels/compartment-label-inputs.js';
import { acceptValue } from '../../layerholm/lib/core/legacy-values.js';
import { HttpError } from './http-fakes.mjs';

/**
 * Stand-in for the send functions: says yes.
 * @returns {boolean}
 */
function yes() {
  return true;
}

/**
 * Stand-in for the base address of the QR codes.
 * @returns {string}
 */
function baseAddress() {
  return 'HTTPS://X.EXAMPLE';
}

/**
 * Stand-in for the day.
 * @returns {string}
 */
function today() {
  return '2026-12-22';
}

/**
 * Stand-in for the lid hole size.
 * @returns {number}
 */
function lidHole() {
  return 55;
}

/**
 * Stand-in for reading a request body.
 * @returns {Promise<object>}
 */
async function emptyBody() {
  return {};
}

/**
 * Stand-in for a transaction: runs the function at once.
 * @param {() => any} fn work
 * @returns {any}
 */
function runNow(fn) {
  return fn();
}

/**
 * In-memory database with the table of the print notes.
 * @returns {DatabaseSync}
 */
function newPrintDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE label_prints (mount TEXT NOT NULL, code TEXT NOT NULL, printed_at TEXT NOT NULL, PRIMARY KEY (mount, code))');
  return db;
}

/**
 * Stand-ins for sending an SVG and a 3MF file: they only record what was sent.
 * @param {string[]} names file names
 * @param {string[]} svgs pictures
 * @returns {{ sendSvg: (res: any, svg: string) => boolean, send3mf: (res: any, name: string) => boolean }}
 */
function sendStubs(names, svgs) {
  return {
    /**
     * Record an SVG.
     * @param {any} _res response
     * @param {string} svg picture
     * @returns {boolean}
     */
    sendSvg(_res, svg) {
      svgs.push(svg);
      return true;
    },
    /**
     * Record a 3MF file name.
     * @param {any} _res response
     * @param {string} name file name
     * @returns {boolean}
     */
    send3mf(_res, name) {
      names.push(name);
      return true;
    },
  };
}

/**
 * Label routes with a real in-memory database that records the print notes.
 * @returns {{ routes: ReturnType<typeof createCompartmentLabels>, names: string[], marks: () => string[], svgs: string[] }}
 */
function routesWithStubs() {
  const names = [], svgs = [];
  const db = newPrintDb();
  const ctx = { db, HttpError, today, logEvent: yes, qrBase: baseAddress, capHole: lidHole, send: yes, readBody: emptyBody, transaction: runNow, ...sendStubs(names, svgs) };
  /**
   * The mount words that were stored as print notes.
   * @returns {string[]}
   */
  function marks() {
    return db.prepare('SELECT mount FROM label_prints').all().map((row) => String(row.mount));
  }
  return { routes: createCompartmentLabels(/** @type {any} */ (ctx), /** @type {any} */ ({})), names, marks, svgs };
}

/**
 * Call the compartment label download.
 * @param {ReturnType<typeof routesWithStubs>} r routes with stubs
 * @param {string} query query string
 * @returns {any}
 */
function download(r, query) {
  return r.routes.compartmentLabels({ req: {}, res: {}, url: new URL(`http://h/api/labels/compartment.3mf?${query}`) });
}

/**
 * Call the label preview.
 * @param {ReturnType<typeof routesWithStubs>} r routes with stubs
 * @param {string} query query string
 * @returns {any}
 */
function preview(r, query) {
  return r.routes.previewLabel({ req: {}, res: {}, url: new URL(`http://h/api/labels/preview.svg?${query}`) });
}

test('the mounts are English and every prefix leads to a known mount', () => {
  assert.deepEqual(Object.keys(MOUNTS).sort(), ['clip', 'flat', 'handle', 'own', 'rod', 'strut']);
  for (const mount of Object.values(MOUNT_BY_PREFIX)) assert.ok(MOUNTS[mount], mount);
});

test('an old mount word gives the same file and the same print note word as the new one', () => {
  const pairs = [['griff', 'handle'], ['flach', 'flat'], ['klemm', 'clip'], ['strebe', 'strut'], ['stange', 'rod']];
  for (const [old, now] of pairs) {
    const a = routesWithStubs(), b = routesWithStubs();
    download(a, `mount=${old}&codes=1-01`); download(b, `mount=${now}&codes=1-01`);
    assert.deepEqual(a.names, b.names, old);
    assert.deepEqual(a.marks(), [now], `${old}: the print note stores the new word`);
  }
});

test('an unknown mount is refused (counterproof: the alias does not open the door for any word)', () => {
  const { routes } = routesWithStubs();
  assert.throws(() => download({ routes }, 'mount=quer&codes=1-01'), (e) => e.status === 400);
});

test('the old kind words of the preview and the sheet become the new ones', () => {
  for (const [old, now] of [['rolle', 'spool'], ['teil', 'part'], ['fach', 'compartment'], ['deckel', 'lid']]) {
    assert.equal(acceptValue('label.kind', old), now, old);
    assert.equal(acceptValue('label.kind', now), now, `${now} stays`);
  }
  const r = routesWithStubs(), { svgs } = r;
  preview(r, 'kind=deckel&no=7'); preview(r, 'kind=lid&no=7');
  assert.equal(svgs[0], svgs[1], 'old and new kind draw the same lid');
  preview(r, 'kind=fach&mount=handle&codes=1-01'); preview(r, 'kind=compartment&mount=handle&codes=1-01');
  assert.equal(svgs[2], svgs[3], 'old and new kind draw the same compartment label');
  assert.notEqual(svgs[0], svgs[2], 'a lid and a compartment label differ');
});
