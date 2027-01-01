// A click button or form that changes something keeps itself locked while the request runs (lockedClick, withBusy, guestWithLock or a window of
// formOpenModal), so a double tap acts once. A new button without a lock turns this test red. Buttons that must stay free are listed
// below, each with its reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempDir } from '../../tools/temp-run.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendingClicks } from './click-lock.helpers.mjs';

const ROOT = fileURLToPath(new URL('../../layerholm/', import.meta.url));
const WINDOW = 'only opens a window or a question; the button in there that sends locks itself';
const VIEW = 'only switches or redraws the view, nothing is created';
const PREVIEW = 'changes the open form and asks for a preview of the calculation, nothing is stored';
const DOWNLOAD = 'only downloads a file';
const LOGOUT = 'signs out; a second request changes nothing';
const ALWAYS_FREE = 'emergency stop: if the request hangs, the next press must go out at once; switching off twice does no harm';
const PER_TAP = 'counts or moves by one with every tap, on purpose';

/** Buttons without a lock of their own, by reason */
const FREE = {
  [WINDOW]: ['small-parts.js #pt-add', 'sort-edit.js #sort-calib-btn', 'sort-edit.js ub', 'stock-list.js [data-gsort]',
    'empty-spools.js [data-eed]', 'empty-spools.js #em-add', 'print-wishes.js #w-new', 'print-wishes.js #w-hint', 'purchase-receipt.js [data-receiptedit]',
    'small-parts.js [data-ptedit]',
    'small-parts.js #pt-add', 'sort-edit.js #sort-calib-btn', 'sort-edit.js ub', 'stock-list.js [data-gsort]',
    'empty-spools.js [data-eed]', 'empty-spools.js #em-add', 'print-wishes.js #w-new', 'print-wishes.js #w-hint', 'purchase-receipt.js [data-receiptedit]',
    'small-parts.js [data-ptedit]',
    'ams.js #modal [data-twin]', 'ams.js #ams-new-create', 'auth-ui.js #tfa-rec', 'auth-ui.js #tfa-off', 'costs.js [data-entrykey]',
    'costs.js #add-exp', 'feature-switches.js nb', 'friends.js #pj-what-costs', 'gateway-emergency.js #emergency-lock',
    'gateway-emergency.js #emergency-lift', 'glance.js #glance-what-costs', 'inflow.js #inflow-scan', 'invitations.js [data-invite-what-costs]',
    'nfc.js #stg-new', 'nfc.js #nfc-read', 'nozzles.js #add-hotend-single', 'nozzles.js [data-hedit]', 'print-form.js #pf-what-costs',
    'printer.js #pf-manual', 'printer.js [data-jmanual]', 'purchase-receipt-devices.js #receipt-device-read-stored',
    'settings-events.js [data-pdiag]', 'settings-printer.js #modal [data-amskb]', 'settings-printer.js [data-hedit]', 'setup.js #wz-find',
    'spool-actions.js #cr-scan', 'spool-actions.js #oc-scan', 'status.js #st-update-show', 'stock.js #add-single', 'stocktaking.js addLoc',
    'stocktaking.js [data-loc]', 'stocktaking.js #i-scanmany', 'stocktaking.js #ms-new', 'test-mode.js [data-test-live]',
    'invoice-ledger.js [data-ledgerproject]', 'invoice.js #modal [data-biz-return]', 'invoice.js #receiptdialog-credit', 'invoice.js #pd-issue',
    'reminder.js [data-dun]', 'reminder.js #dun-create'],
  [ALWAYS_FREE]: ['ams.js #b-emergency-stop'],
  [VIEW]: ['library.js #lib-selmode', 'library.js [data-lfold]', 'library.js [data-ltag]', 'purchase.js [data-purchasetab]', 'shopping-list.js [data-gtoggle]',
    'shopping-list.js [data-smore]', 'small-parts.js [data-ptcat]',
    'ams.js [data-av]', 'ams.js [data-ucollapse]', 'stocktaking.js #i-cancel', 'guest-new.js buttonEl', 'guest-new.js nein',
    'guest-wishes.js b', 'guest-wishes.js fresh', 'guest-wishes.js change', 'invitation.js k'],
  [PREVIEW]: ['print-form.js #pf-padd', 'print-form.js #pf-items [data-del]', 'print-form.js #pf-tf', 'print-form.js [data-ppdel]',
    'print-form.js [data-sale]'],
  [DOWNLOAD]: ['invoice.js #modal [data-bdl]', 'invoice.js #pd-offer-pdf', 'reminder.js [data-dunpdf]', 'reminder.js #dun-pdf'],
  [LOGOUT]: ['guest.js out'],
  [PER_TAP]: ['inflow.js #inflow-codeform', 'stocktaking.js #i-codeform', 'glance.js btn', 'inflow.js [data-inflowarrived]', 'tabbar.js card',
    'glance.js btn', 'inflow.js [data-inflowarrived]', 'tabbar.js card',
    'empty-spools.js [data-emv]', 'shopping-list.js [data-gmove]', 'small-parts.js [data-ptmv]'],
  'one handler for the whole list; each button it draws asks or locks in its own handler': ['charts.js root', 'gateway-catalog.js box', 'locations.js row', 'bins.js box',
    'print-wishes.js [data-wexpand],[data-older]'],
  'scans a code and then opens what it found': ['scan.js btn'],
  'invitationSubmit disables the main button itself and leaves a second call at once': ['invitation.js buttonEl', 'invitation.js yes', 'invitation.js no'],
  'settingsEvNotifyTest locks the button itself': ['settings-events.js #nf-test'],
  'orderSendAnswer disables the send button itself (page without basics.js), the server takes one answer only': ['order.js area'],
  'stores one choice, the same one twice changes nothing': ['appearance.js grid', 'setup.js [data-close]'],
};

const folders = [path.join(ROOT, 'public'), path.join(ROOT, 'gateway', 'public')];
/** Buttons that send without a lock, in both folders. @returns {string[]} */
const open = () => folders.flatMap(sendingClicks).filter((c) => !c.locked).map((c) => c.key);
const listed = Object.values(FREE).flat();

test('every button that posts is locked or listed with a reason', () => {
  assert.deepEqual(open().filter((key) => !listed.includes(key)), []);
});

test('the list names no button that is locked or gone', () => {
  const still = open();
  assert.deepEqual(listed.filter((key) => !still.includes(key)), []);
});

test('a new button without a lock is found, a locked one is not', () => {
  const dir = tempDir('click-lock-');
  const code = `async function save() { await api('POST', 'x'); }
$('#plain').addEventListener('click', () => save());
$('#block').addEventListener('click', lockedClick(() => { save(); }));
$('#locked').addEventListener('click', lockedClick(() => save()));
function own(send) {
  const later = () => save();
  $('#local').addEventListener('click', () => later());
  $('#handed').addEventListener('click', () => send(1));
  $('#own-locked').addEventListener('click', lockedClick(later));
}
$('#window').addEventListener('click', () => formOpenModal({ onSubmit: save }));
`;
  try {
    fs.writeFileSync(path.join(dir, 'new.js'), code);
    assert.deepEqual(sendingClicks(dir).filter((c) => !c.locked).map((c) => c.key), ['new.js #plain', 'new.js #block', 'new.js #local', 'new.js #handed']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
