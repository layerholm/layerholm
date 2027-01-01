// Printing pages (p17b): the spool lists name printer, slot and rest, the headings of the history count their rows, a paused or failing printer
// is never "kann los". Display functions of public/ run in a vm context.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut, iconHtml } from './browser-source.mjs';

/** Run cut-out functions of a page script with the given names of the page. @returns {any} value of the last expression */
const run = (file, names, globals) => {
  const text = source(file);
  return vm.runInNewContext(`${names.slice(0, -1).map((n) => cut(text, n)).join('\n')}\n${names.at(-1)}`, Object.assign(globals, { iconHtml }));
};
const PRINTERS = [{ id: 1, name: 'Eins' }, { id: 2, name: 'Zwei' }];
const UNITS = [{ id: 5, name: 'Spule am Drucker', slots: 1, printer_id: 2 }, { id: 6, name: 'AMS 1', slots: 4, printer_id: 1 }];

/** Label of a spool with these printers. @param {object} s spool @param {object[]} printers @returns {string} */
const label = (s, printers = PRINTERS) => run('print-form.js', [...['Place', 'Lent', 'Where', 'Label'].map((n) => `function pfSpool${n}`), 'pfSpoolLabel'], {
  /** Number of a roll as on its label. */
  stockSpoolNo: (x) => `Rolle ${x.id}`,
  feat: () => false,
  state: { printers, amsUnits: UNITS }, printersShown: (list) => list,
  stockSpoolTitle: () => 'Acme PLA Rot', stockRemainingInfo: (x) => (x.remaining_g == null ? null : { g: x.remaining_g }),
  fmtNum: (n) => String(n),
})(s);

test('Rollenauswahl: Drucker, Fach und Rest, bei einem Drucker ohne Druckernamen', () => {
  const holder = { id: 1, ams_unit_id: 5, ams_slot: 1, remaining_g: 300, location: 'Spule am Drucker' };
  const slot = { id: 2, ams_unit_id: 6, ams_slot: 3, remaining_g: 120 };
  assert.equal(label(holder), 'Acme PLA Rot · Rolle 1 · Zwei · Spule am Drucker · 300 g');
  assert.equal(label(slot), 'Acme PLA Rot · Rolle 2 · Eins · AMS 1 · Fach 3 · 120 g');
  assert.equal(label(slot, [PRINTERS[0]]), 'Acme PLA Rot · Rolle 2 · AMS 1 · Fach 3 · 120 g');
  assert.equal(label({ id: 3, location: 'Regal A', status: 'opened' }), 'Acme PLA Rot · Rolle 3 · Regal A · Rest unbekannt');
});

test('Verlauf: jede Überschrift zählt ihre Zeilen, laufende Drucke zählen nicht als „zu bewerten“', () => {
  const html = run('prints.js', ['function printsPendingGroupHtml', 'function printsPendingHtml', 'printsPendingHtml'], { printsRowHtml: (p) => `<row ${p.id}>` })(
    [{ id: 1, review: 2 }, { id: 2, review: 1 }, { id: 3, review: 1 }]);
  assert.match(html, new RegExp(/data-icon="wishes"><\/svg> Zu bewerten<\/span><span>2<\/span>[\s\S]*<row 2><row 3>/.source
    + /[\s\S]*data-icon="printer"><\/svg> Läuft<\/span><span>1<\/span>[\s\S]*<row 1>/.source));
  assert.match(html, /2 Drucke zu bewerten/);
});

test('Warteschlange: pausiert und Fehler statt „kann los“, ohne Bericht „Stand unbekannt“', () => {
  const status = run('queue.js', ['function queuePrinterStatusHtml', 'queuePrinterStatusHtml'],
    { queueNozzleTxt: () => '', queueFilamentHtml: (f) => f.type });
  const base = { fits: true, missing: [], busy: false, running: false };
  assert.match(status(base), /kann los/);
  for (const more of [{ paused: true }, { paused: true, busy: true }, { fault: true, fits: false }, { paused: true, running: true }]) {
    assert.doesNotMatch(status({ ...base, ...more }), /kann los/);
  }
  assert.match(status({ ...base, paused: true, busy: true }), /pausiert/);
  assert.match(status({ ...base, paused: true, running: true }), /pausiert/);
  assert.match(status({ ...base, fault: true, fits: false }), /Drucker meldet einen Fehler/);
  assert.equal(status({ ...base, fits: false, unknown: true }), ': Stand unbekannt');
});

test('AMS-Seite und Lager: jede Auswahl einer Rolle nennt Platz und Rest', () => {
  const globals = { iconHtml, dot: () => '', spoolDot: () => '', esc: (t) => t, stockSpoolTitle: () => 'Acme PLA Rot', pill: () => '', SPOOL_STATUS: {}, amsSameSortSp: () => false,
    pfSpoolWhere: () => 'Zwei · AMS 1 · Fach 3 · 120 g', lvTrayLabel: () => 'PLA' };
  const spool = { id: 4, manufacturer: 'Acme', material: 'PLA', color: 'Rot', location: 'alter Platz', status: 'opened', cap_no: null };
  const where = /Zwei · AMS 1 · Fach 3 · 120 g/;
  assert.match(run('ams.js', ['function amsPickSpoolItemHtml', 'amsPickSpoolItemHtml'], globals)(spool, null), where);
  assert.match(run('ams.js', ['function amsOpenNewHtml', 'amsOpenNewHtml'], globals)({ candidates: [spool], color: '', type: 'PLA', where: 'AMS 1' }), where);
  const chip = `const nfcAssignItemHtml = (s) => \`${source('nfc.js').split('const nfcAssignItemHtml = (s) => `')[1].split('`;')[0]}\`; nfcAssignItemHtml`;
  assert.match(vm.runInNewContext(chip, { ...globals })(spool), where);
  let body = '';
  /** Stand-ins for what the page offers. */
  const lid = { ...globals, spoolPickText: () => '',
    state: { spools: [spool] }, sortAZ: () => 0, formOpenModal: (o) => { body = o.body; }, scanWirePickSearch: () => {}, $$: () => [] };
  run('spool-card.js', ['function cardPickSpoolForCap', 'cardPickSpoolForCap'], lid)(7);
  assert.match(body, where);
});
