// german-all: allow legacy names (this test feeds the browser name tables with the old German names on purpose)
// The interface reads old AND new answer fields and values (layerholm/public/legacy/old-names.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOURCE = fs.readFileSync(new URL('../../layerholm/public/legacy/old-names.js', import.meta.url), 'utf8');
/**
 * Load the browser file into a fresh context and return its functions.
 * @param {string} [source] file text
 * @returns {any} the functions of the file
 */
function load(source = SOURCE) {
  const ctx = vm.createContext({});
  const names = 'legacyAnswer, legacyErrorAnswer, legacyValue, legacyRequest, legacyWireValue, LEGACY_VALUES, LEGACY_SEND_OLD, legacyStoredField: legacyStored, legacyStatusAction';
  vm.runInContext(`${source}\nthis.api = { ${names} };`, ctx);
  return /** @type {any} */ (ctx).api;
}
const o = load();
/**
 * Copy out of the vm realm so deepEqual compares plain objects.
 * @param {any} value any JSON value
 * @returns {any} a plain copy
 */
function plain(value) { return JSON.parse(JSON.stringify(value)); }

test('answers: old field names become the new ones, new names win, other routes stay', () => {
  assert.deepEqual(plain(o.legacyAnswer('invoices/open', { anzahl: 3 })), { count: 3 });
  assert.deepEqual(plain(o.legacyAnswer('invoices/open', { count: 4, anzahl: 3 })), { count: 4 });
  const wishes = o.legacyAnswer('wishes', { items: [{ nachrichten: [{ art: 'change', von: 'guest', neu: true }], stand: { text: 'x' } }] });
  assert.deepEqual(plain(wishes), { items: [{ messages: [{ kind: 'change', sender: 'guest', unread: true }], state: { text: 'x' } }] });
  assert.deepEqual(plain(o.legacyAnswer('spools', { anzahl: 3 })), { anzahl: 3 }, 'a route without a rule is not touched');
  assert.equal(o.legacyAnswer('wishes', null), null);
});

test('error answers: hint and certificate fields', () => {
  assert.deepEqual(plain(o.legacyErrorAnswer({ error: 'x', hinweis: 'h', certificate: { gueltig_bis: 'd', fehler: 'e' } })),
    { error: 'x', hint: 'h', certificate: { valid_until: 'd', error: 'e' } });
});

test('values: old spelling maps to the new one, new and unknown stay', () => {
  assert.equal(o.legacyValue('usage', 'verkauf'), 'selling');
  assert.equal(o.legacyValue('usage', 'selling'), 'selling');
  assert.equal(o.legacyValue('featureGroup', 'einkauf'), 'purchasing');
  assert.equal(o.legacyValue('invoiceState', 'ueberfaellig'), 'overdue');
  assert.equal(o.legacyValue('storageLevel', 'knapp'), 'low');
  assert.equal(o.legacyValue('storageLevel', 'voll'), 'full');
  assert.equal(o.legacyValue('storageLevel', 'low'), 'low', 'the new word stays');
  assert.equal(o.legacyValue('protection', 'zwei_faktor'), 'two_factor');
  assert.equal(o.legacyValue('invoiceState', 'something else'), 'something else');
  assert.equal(o.legacyValue('invoiceState', null), null);
});

test('requests: the wire carries the old names until a server package removes the entry', () => {
  const body = { kind: 'question', text: 't' };
  assert.deepEqual(plain(o.legacyRequest('wishes/5/question', body)), { kind: 'question', text: 't' }, 'the server accepts the new field now');
  assert.deepEqual(body, { kind: 'question', text: 't' }, 'the caller object is not changed');
  assert.equal(o.legacyWireValue('protection', 'two_factor'), 'two_factor', 'the server accepts the new word, the browser sends it');
  assert.equal(o.legacyWireValue('invoiceState', 'overdue'), 'overdue', 'a server package that accepts the new spelling deletes its kind: it goes out as it is');
  assert.equal(o.LEGACY_SEND_OLD.size, 0, 'every server package accepts the new words: nothing goes out in the old spelling any more');
  assert.equal(o.legacyWireValue('usage', 'selling'), 'selling', 'a kind that is not listed goes out as it is');
});

test('counterproof: without the tables the old names would stay', () => {
  const emptied = SOURCE.replace(/const LEGACY_ANSWER_FIELDS = \[[\s\S]*?\n\];/, 'const LEGACY_ANSWER_FIELDS = [];');
  const broken = load(emptied);
  assert.deepEqual(plain(broken.legacyAnswer('invoices/open', { anzahl: 3 })), { anzahl: 3 });
});

test('names-p5 billing: customer sums, reminder fields, values of the receipt reader, the archive and the VAT source', () => {
  assert.deepEqual(plain(o.legacyAnswer('sales/customers?id=3', [{ umsatz: 5, offen: 2, projects: [] }])), [{ revenue: 5, open: 2, projects: [] }]);
  assert.deepEqual(plain(o.legacyAnswer('invoices/reminder-list', { config: { pauschale: 40 }, items: [{ kundenart: 'private', fee_rules: [{ vorschlag: 1, grund: 'g' }] }] })),
    { config: { flat_fee: 40 }, items: [{ customer_kind: 'private', fee_rules: [{ suggestion: 1, reason: 'g' }] }] });
  assert.equal(o.legacyValue('vatSource', 'kunde'), 'customer');
  assert.equal(o.legacyValue('vatSource', 'setting'), 'setting');
  assert.equal(o.legacyValue('confidence', 'mittel'), 'medium');
  assert.equal(o.legacyValue('receiptSource', 'ki'), 'ai');
  assert.equal(o.legacyValue('archiveMode', 'woechentlich'), 'weekly');
  assert.equal(o.legacyValue('archivePhase', 'belege'), 'receipts');
  assert.equal(o.legacyValue('archiveTarget', 'eigen'), 'own');
  assert.equal(o.legacyRequest('purchase-receipts/receipt', { devices: [{ type: 'x' }] }).devices[0].type, 'x', 'purchase receipts: type goes out as type');
});

test('counterproof names-p5: without the new entries the old billing names would stay', () => {
  const kinds = ['invoiceState', 'archiveTarget', 'vatSource', 'confidence', 'receiptSource', 'archiveMode', 'archivePhase'];
  const emptied = SOURCE.replace(/const LEGACY_VALUES = \{[\s\S]*?\n\};/, `const LEGACY_VALUES = { ${kinds.map((k) => `${k}: {}`).join(', ')} };`);
  const broken = load(emptied);
  assert.equal(broken.legacyValue('vatSource', 'kunde'), 'kunde');
  assert.equal(broken.legacyValue('confidence', 'mittel'), 'mittel');
});

/** Old words of the P6 kinds of values and what they become. */
const P6_VALUE_CASES = {
  printerStatus: { aus: 'off', verbinde: 'connecting', verbunden: 'connected', fehler: 'error', abgelehnt: 'rejected' },
  scaleOrderState: { wartet: 'waiting', bereit: 'ready', abgelaufen: 'expired' },
  matchLevel: { sicher: 'sure', passt: 'fits', pruefen: 'check', anders: 'other' },
  strutSide: { rechts: 'right', links: 'left' },
  strutPlacement: { buendig: 'flush', mittig: 'centered' },
  labelMount: { strebe: 'strut', stange: 'rod', griff: 'handle', flach: 'flat', klemm: 'clip', eigen: 'own' },
  labelKind: { rolle: 'spool', teil: 'part', fach: 'compartment', deckel: 'lid' },
  amsAdoptKind: { raus: 'out' },
  stocktakeKind: { inventur: 'stocktaking' },
  filamentSource: { vorlage: 'template' },
  calibKind: { sorte: 'variety', rolle: 'spool' },
  bookReason: { aus: 'off', ende: 'ended',
    datei: 'file', kein_filament: 'no_filament', keine_rolle: 'no_spool', unsicher: 'uncertain', menge: 'quantity', behoben: 'resolved', unbekannt: 'unknown' },
  printResult: { gut: 'good', maengel: 'flawed', teil: 'partial', fehl: 'failed' },
  consumablesSource: { echt: 'real', pauschal: 'flat' },
  trackSwitch: { ja: 'yes', nein: 'no' },
  textSource: { eigen: 'own', ergaenzung: 'supplement' },
};

test('P6 kinds of values: old words map to the new ones', () => {
  for (const [kind, pairs] of Object.entries(P6_VALUE_CASES)) {
    for (const [old, name] of Object.entries(pairs)) {
      assert.equal(o.legacyValue(kind, old), name, `${kind}:${old}`);
      assert.equal(o.legacyValue(kind, name), name, `${kind}:${name} stays`);
    }
  }
  assert.equal(o.legacyValue('printerStatus', undefined), undefined);
});

test('P6 answers: the scale job answer, the printed labels and the hotend answer', () => {
  assert.deepEqual(plain(o.legacyAnswer('scale/rest', { an: true, scales: [] })), { enabled: true, scales: [] });
  assert.deepEqual(plain(o.legacyAnswer('scale/rest', { enabled: false, an: true })), { enabled: false });
  assert.deepEqual(plain(o.legacyAnswer('labels/printed', { strebe: [{ code: '1-01' }], griff: [], eigen: [] })), { strut: [{ code: '1-01' }], handle: [], own: [] });
  assert.equal(o.legacyWireValue('hotendHandling', 'stock'), 'stock', 'the hotend answer goes out in the new spelling');
  assert.deepEqual(plain(o.legacyAnswer('printer/jobs', { running: [{ knopf: 'Öffnen' }] })), { running: [{ button: 'Öffnen' }] });
  assert.deepEqual(plain(o.legacyAnswer('wishes', [{ bilder: [], kosten: { drucke: 2, amount: 1 } }])), [{ images: [], costs: { prints: 2, amount: 1 } }]);
});

test('P6 helpers: stored fields of the device and the camera action of a status line', () => {
  assert.equal(o.legacyStoredField('qrUi', { side: 'left', seite: 'rechts' }, 'side'), 'left');
  assert.equal(o.legacyStoredField('qrUi', { seite: 'rechts' }, 'side'), 'rechts');
  assert.equal(o.legacyStoredField('qrUi', { streben: '2' }, 'struts'), '2');
  assert.equal(o.legacyStatusAction('kamera:4'), 'camera:4');
  assert.equal(o.legacyStatusAction('camera:4'), 'camera:4');
});
