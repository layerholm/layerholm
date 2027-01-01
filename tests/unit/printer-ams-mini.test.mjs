// The small overview of the inserted spools on the printer page (tester's wish): every AMS and the external spool, a slot leads to
// its spool, nothing for a printer without an AMS. Browser function in a vm context, the spool drawing itself is stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './browser-source.mjs';

/** The function that is switched off in the running test. */
let off = '';
const { printerAmsMiniHtml } = loadScripts(['printer-ams-mini.js'], {
  esc: String, spoolPaint: (c) => c, lvNightOn: () => false,
    feat: (key) => key !== off, gfxAmsSpool: (uid, x, cy, r, color) => `<spool color="${color}"/>`, printerTrayPct: () => 40,
  printerIsPrintRunning: () => true, printerLvNozzles: (l) => l.nozzles,
  lvBlocksWithAppUnits: (l, units) => [...l.ams.map((a, i) => ({ ...a, appU: units[i] })), ...(l.ext.length ? [{ id: 'ext', name: 'Extern', ext: true, trays: l.ext,
    appU: units.find((u) => u.ext) }] : [])],
});
/** One tray as the printer reports it. */
const tray = (slot, type) => ({ slot, type: type || '', empty: !type, color: '#ff0000' });
const live = { print: {}, nozzles: [{ loaded: { ams: 0, slot: 2 } }], ams: [{ id: 0, name: 'AMS A', trays: [tray(1, 'PLA'), tray(2, 'PETG'), tray(3), tray(4)] }],
  ext: [tray(1, 'TPU')] };
const units = [{ id: 7 }, { id: 9, ext: true }];

test('every slot of the AMS and the external spool, each leading to its spool', () => {
  const html = printerAmsMiniHtml(live, units);
  assert.deepEqual([...html.matchAll(/data-lu="(\d+)" data-ls="(\d+)"/g)].map((m) => `${m[1]}/${m[2]}`), ['7/1', '7/2', '7/3', '7/4', '9/1']);
  assert.match(html, /aria-label="Fach 2, PETG, 40 %"/);
  assert.match(html, /aria-label="Externe Spule, TPU, 40 %"/);
  assert.match(html, /aria-label="Fach 3, Leer"/);
  assert.equal([...html.matchAll(/pr-mini-slot on/g)].length, 1, 'the slot the printer prints from is marked');
});

test('a unit the app does not know yet is shown, but not as a button', () => {
  const html = printerAmsMiniHtml(live, []);
  assert.ok(html.includes('PETG') && !html.includes('<button'));
});

test('a printer without an AMS shows nothing, also with an external spool', () => assert.equal(printerAmsMiniHtml({ ...live, ams: [] }, units), ''));

test('switched off under Funktionen it is gone', () => {
  off = 'ams_overview';
  try { assert.equal(printerAmsMiniHtml(live, units), ''); } finally { off = ''; }
  assert.notEqual(printerAmsMiniHtml(live, units), '');
});
