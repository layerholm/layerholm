// Guard: every PUT of the app either looks at what the server holds before it writes (form-changes.js), so that an old window
// does not undo another device, or stands here with the reason why that cannot happen. A new PUT without a line turns this red.
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const DIR = new URL('../../layerholm/public/', import.meta.url);
/** offline.js holds the list of routes that may wait offline, it sends nothing by itself */
const SKIP = new Set(['offline.js']);

/** [file and top-level block, number of PUTs in it, { asks: name of the check in the block } or { because: reason }] */
const PUTS = [
  ['accessories.js accRowDialog', 1, { asks: 'formChangesCheck' }],
  ['accessories.js accSavePack', 1, { asks: 'formChangesOne' }],
  ['accessories.js accRenameDialog', 1, { asks: 'formChangesOne' }],
  ['ams-graphic.js document', 1, { asks: 'spoolStill' }],
  ['color-alarms.js colorAlarmSave', 1, { because: 'reads the alarms of now right before writing and changes only its own line' }],
  ['plate-share.js plateShareUndo', 2, { because: 'puts back exactly what the move from the same notice changed' }],
  ['plate-share.js plateShareChoose', 1, { because: 'sends only that this plate lies in the chosen printer now' }],
  ['appearance.js displaySaveUi', 1, { because: 'sends only the setting that was just changed' }],
  ['appearance.js displayUploadFigureImage', 1, { because: 'uploads the chosen picture' }],
  ['appearance.js displayUploadBackground', 1, { because: 'uploads the chosen picture' }],
  ['auth-ui.js authUserDialogSubmit', 2, { asks: 'formChangesCheck' }],
  ['auth-ui.js authExtProxiesSave', 1, { asks: 'formChangesOne' }],
  ['auth-ui.js authExtAccessToggle', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['auth-ui.js authBindSection', 1, { asks: 'formChangesOne' }],
  ['backup.js backupSaver', 1, { asks: 'formChangesSave' }],
  ['calendar.js calendarMoveTo', 1, { asks: 'formChangesTap' }],
  ['calendar.js calendarLimitsDialog', 1, { asks: 'formChangesCheck' }],
  ['calibration.js calibDialog', 1, { asks: 'calibEntryFree' }],
  ['charts.js chartsChoose', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['colors.js colorSaveColor', 1, { because: 'writes the colour picked just now' }],
  ['desiccant.js desiccantChanged', 2, { because: 'writes only the date of today, and the same button takes it back' }],
  ['empty-spools.js emptySpoolSend', 1, { asks: 'formChangesCheck' }],
  ['extra-fields.js xfWireSettings', 1, { asks: 'formChangesList' }],
  ['feature-switches.js featToggle', 1, { because: 'sends only the switch that was clicked' }],
  ['form-changes.js formChangesSettings', 1, { asks: 'formChangesCheck' }],
  ['start-notes.js snoteWire', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['forms.js formSendRecord', 1, { asks: 'formChangesCheck' }],
  ['gateway-catalog.js catalogSave', 1, { asks: 'formChangesConfirm' }],
  ['gateway-guests.js guestAdminAddressSave', 1, { asks: 'formChangesOne' }],
  ['gateway-guests.js guestAdminAddressReady', 1, { asks: 'formChangesOne' }],
  ['gateway-guests.js guestAdminWire', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['gateway-guests.js guestAdminAccessSave', 1, { asks: 'guestAdminAccessFree' }],
  ['gateway-guests.js guestAdminFeaturesOn', 1, { because: 'sends only the features switched on' }],
  ['gateway-pickup.js pickupSend', 1, { because: 'sends the decision that was clicked and the note typed on the card' }],
  ['gateway-pickup.js pickupPhotoUpload', 2, { because: 'sends the note only if typed, and the chosen photo' }],
  ['gateway-pickup.js pickupPhotoRemove', 1, { because: 'sends the note only if typed' }],
  ['gateway-rebuild.js rebuildWire', 1, { asks: 'formChangesOnly' }],
  ['glance.js glanceSave', 1, { because: 'own overview layout: the last arrangement wins' }],
  ['homeassistant.js haSmSave', 1, { asks: 'formChangesSave' }],
  ['homeassistant.js haSaver', 1, { asks: 'formChangesSave' }],
  ['homeassistant.js haSettingsSection', 1, { because: 'removes the password; the other fields are read just before' }],
  ['https-settings.js httpsSettingsSave', 1, { asks: 'formChangesOne' }],
  ['humidity.js humiditySave', 1, { asks: 'formChangesList' }],
  ['market.js mktPackDialog', 1, { because: 'the server refuses a save made from an old state of the box (rev)' }],
  ['inflow.js inflowAppReturnPartToIncoming', 1, { because: 'builds on the entry read just before' }],
  ['inflow.js inflowAppSaveDraftAsIncoming', 1, { asks: 'formChangesConfirm' }],
  ['inflow.js inflowSaveLine', 1, { because: 'reads the entry just before and changes one line' }],
  ['inflow.js inflowSaveExpected', 1, { asks: 'formChangesCheck' }],
  ['interface.js interfaceWireRows', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['interface.js interfaceSmtpSave', 1, { asks: 'formChangesSave' }],
  ['interface.js interfaceSmtpPinShow', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['interface.js interfaceSmtpTrustWire', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['interface.js interfaceSmtpWire', 1, { because: 'removes the password, sends nothing else' }],
  ['invoice-ledger.js ledgerDirectIssued', 1, { because: 'closes the project that was just invoiced, sends only that field' }],
  ['invoice-settings.js invoiceSaveLogo', 1, { because: 'uploads the chosen logo' }],
  ['invoice-settings.js invoiceWireBizSettings', 1, { asks: 'formChangesSettings' }],
  ['invoice-settings.js invoiceSaveTpl', 1, { asks: 'formChangesList' }],
  ['label-printers.js labelPrinterEditorSave', 1, { asks: 'formChangesList' }],
  ['library-3d.js libraryPutThumb', 1, { because: 'preview picture computed from the model file' }],
  ['job-slip-settings.js slipdefDialog', 1, { asks: 'formChangesList' }],
  ['job-slip.js slipHandOverDialog', 1, { because: 'reads the slip again right before and stops if the handover changed meanwhile' }],
  ['job-slip.js slipHandOverUndo', 1, { because: 'reads the slip again right before and stops if the handover changed meanwhile' }],
  ['job-slip.js slipMark', 1, { because: 'sets one box of one step, sends nothing else' }],
  ['job-slip.js slipShippingSave', 1, { asks: 'formChangesCheck' }],
  ['library.js librarySaveModel', 1, { asks: 'formChangesCheck' }],
  ['locations.js locationsSave', 2, { asks: 'formChangesCheck' }],
  ['mail.js mailAiSettingsSection', 1, { because: 'removes the key, sends nothing else' }],
  ['mail.js mailWireAiSave', 1, { asks: 'formChangesSave' }],
  ['maintenance.js maintenanceAdopt', 1, { because: 'sends only the four intervals of the maker that stand next to the button; every other field stays' }],
  ['maintenance.js maintenanceSendTask', 1, { asks: 'formChangesCheck' }],
  ['nozzles.js nozzlesSaveStatus', 1, { because: 'only the status and place just chosen; the list asks first (nozzlesStill in nozzlesSetStatus)' }],
  ['offsite.js offsiteSaver', 1, { asks: 'formChangesSave' }],
  ['offsite.js offsiteSettingsSection', 1, { because: 'removes the password; the other fields are read just before' }],
  ['own-kinds.js ownKindsSave', 1, { because: 'action on what the row shows, sends only the name just typed' }],
  ['passkeys.js passkeyRenameDialog', 1, { because: 'renames an own passkey, sends only the name just typed' }],
  ['piece-texts.js pieceDialog', 1, { because: 'the server refuses a list that changed since the window opened (409), nothing is overwritten' }],
  ['piece-texts.js pieceWire', 1, { because: 'one tick of one piece; the server refuses if that piece changed since the window opened (409)' }],
  ['plates.js plateSaved', 1, { because: 'the undo of retiring: brings back exactly the plate that was just retired' }],
  ['plates.js plateSend', 1, { asks: 'formChangesCheck' }],

  ['print-form.js pfWishDoneReport', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['power-tariff.js tariffSave', 1, { asks: 'formChangesList' }],
  ['print-form.js pfAskEmptiedSpools', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['print-grams.js printGramsBook', 1, { because: 'takes back the booking made a moment ago, only the rows it added' }],
  ['print-grams.js printGramsBoxAction', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['print-grams.js printGramsNeedless', 2, { because: 'single switch or choice with its way back, written the moment it is clicked' }],
  ['print-hints.js phintSave', 1, { asks: 'formChangesList' }],
  ['print-statistics.js printStatsModelDialog', 1, { asks: 'printStatsProfileFree' }],
  ['print-wishes.js wishRejectDialog', 1, { because: 'carries seen_mark: the server refuses an outdated page' }],
  ['print-wishes.js wishSetStatus', 1, { because: 'carries seen_mark: the server refuses an outdated page' }],
  ['print-wishes.js wishWireButtons', 1, { because: 'carries seen_mark' }],
  ['print-wishes.js wishWithdrawalSeen', 1, { because: 'seen marker only, after the guest withdrew' }],
  ['print-wishes.js wishReadReport', 1, { because: 'reading marker only' }],
  ['printer.js printerHotendAssign', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['prints.js printsOfferUndo', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['prints.js printsPrintDetailSave', 2, { asks: 'printsPrintDetailBody' }], // the second PUT asks through prodaStill
  ['product-assign.js prodaSave', 1, { because: 'writes the field of the print that this window saved a moment ago' }],
  ['product-dialogs.js proddSaveProduct', 1, { asks: 'proddStill' }],
  ['product-dialogs.js proddBookDialog', 1, { asks: 'proddStillBook' }],
  ['profile.js profAssignSave', 1, { asks: 'formChangesConfirm' }],
  ['projects.js projectSendChanges', 1, { asks: 'formChangesCheck' }],
  ['projects.js projectSaveCopies', 1, { asks: 'formChangesOne' }],
  ['projects.js projectWirePlannedList', 1, { because: 'sends only the done tick that was clicked' }],
  ['purchase-entry.js entrySave', 1, { asks: 'formChangesCheck' }],
  ['purchase-entry.js entryWireForm', 1, { asks: 'formChangesOne' }],
  ['purchase-receipt-devices.js receiptDeviceSave', 1, { asks: 'receiptDeviceFree' }],
  ['purchase-receipt.js purchaseReceiptWireReader', 1, { because: 'sends only the switch that was clicked' }],
  ['purchase-receipt.js purchaseReceiptUploadChosen', 1, { because: 'uploads the chosen file' }],
  ['purchase.js purchaseAppRefreshPastedPrice', 1, { because: 'fills in the title just read from the shop' }],
  ['purchase.js purchaseEditShopGroup', 1, { asks: 'formChangesCheck' }],
  ['pv.js pvSave', 1, { asks: 'formChangesCheck' }],
  ['qr-print.js qrDrawCompartmentPrinted', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['qr-print.js qrWireClipOptions', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['queue.js queuePrinted', 1, { asks: 'queueStill' }],
  ['queue.js queueWireOrder', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['queue.js queuePartsSave', 1, { asks: 'formChangesList' }],
  ['quote-photos.js qphotoSaveCaption', 1, { asks: 'formChangesOne' }],
  ['receipt-archive.js receiptArchiveSaver', 1, { asks: 'formChangesSave' }],
  ['receipt-archive.js receiptArchiveRender', 1, { because: 'removes the password; the other fields are read just before' }],
  ['remaining-weight.js remainingLearnTare', 1, { because: 'stores the weight just measured' }],
  ['remaining-weight.js remainingSave', 1, { because: 'stores the remaining weight just entered' }],
  ['remaining-weight.js remainingOfferEmpty', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['remaining-weight.js remainingWireReorder', 1, { because: 'stores the weight just measured' }],
  ['repair.js repSend', 1, { asks: 'formChangesCheck' }],
  ['report-window.js reportChoose', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['report-window.js reportSettingsSection', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['sales-channels.js chnlSave', 1, { asks: 'formChangesList' }],
  ['sales.js salesBoardMoveTo', 1, { asks: 'salesBoardStill' }],
  ['sales.js salesSendCustomer', 1, { asks: 'formChangesCheck' }],
  ['scale.js scaleWireLevel2', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['scale.js scaleWireConfig', 3, { because: 'single switch or choice, written the moment it is clicked' }],
  ['scan.js scanAskSortForCode', 1, { because: 'assigns the code just scanned' }],
  ['settings-events.js SETTINGS_EV_SECRET_REMOVE', 6, { because: 'each entry removes one stored secret, sends nothing else' }],
  ['settings-events.js settingsEvSendPrinter', 2, { asks: 'formChangesCheck' }],
  ['settings-events.js settingsEvSaveSmoke', 1, { asks: 'formChangesSave' }],
  ['settings-events.js settingsEvWireIdle', 1, { asks: 'formChangesSave' }],
  ['settings-events.js settingsEvSaveCloud', 1, { asks: 'formChangesSave' }],
  ['settings-events.js settingsEvSaveNotifyConfig', 1, { asks: 'formChangesCheck' }],
  ['settings-events.js settingsEvSaveTare', 1, { asks: 'settingsEvTareFree' }],
  ['settings-events.js settingsEvSaveTgTypes', 1, { asks: 'formChangesList' }],
  ['locations-list.js locationsSaveDry', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['settings-events.js settingsEvSaveQrBase', 1, { asks: 'formChangesOne' }],
  ['settings-hapick.js settingsEvSavePowerConfig', 1, { asks: 'formChangesConfirm' }],
  ['settings-hapick.js settingsEvSavePowerAccess', 1, { asks: 'formChangesCheck' }],
  ['offer.js offerSend', 1, { because: 'release, read mark and withdrawal carry no fields of their own' }],
  ['offer.js offerWire', 1, { because: 'marks the answer as read, the request carries nothing' }],
  ['offer.js offerWorkSave', 1, { because: 'sends the working steps only when they were changed in this window' }],
  ['settings-hapick.js settingsEvWireRelayOk', 1, { because: 'sends only which Tasmota device was confirmed with the button' }],
  ['settings-printer.js prnSetSendAmsUnit', 1, { asks: 'formChangesCheck' }],
  ['setup.js authWizardDone', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['setup.js authWizardGatewaySave', 1, { because: 'writes only an address changed in this window' }],
  ['setup.js authWizardKeepUsage', 1, { because: 'puts back the switches that differ, in the same tap as the answer' }],
  ['setup.js authWizardReachSave', 1, { because: 'writes only an answer changed in this window, and asks before it opens to the internet' }],
  ['shopping-list.js shoppingListMoveShopGroup', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['shopping-list.js shoppingListWireGroups', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['shopping-list.js shoppingListMoveShopItem', 2, { because: 'action on what the card shows, sends only the field it changes' }],
  ['shopping-list.js shoppingListWireItems', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['shopping-list.js shoppingListAppSaveChangedShipping', 1, { asks: 'formChangesList' }],
  ['small-parts.js partsSend', 1, { asks: 'formChangesCheck' }],
  ['small-parts.js partsBomSave', 1, { asks: 'formChangesList' }],
  ['sort-edit.js varietySend', 1, { asks: 'formChangesCheck' }],
  ['spool-actions.js spoolReelSave', 1, { because: 'answer to the question just asked' }],
  ['spool-actions.js spoolMarkDried', 1, { asks: 'spoolStill' }],
  ['spool-actions.js spoolTakeBack', 1, { because: 'the server takes it back only while the spool is still used up (_if_status)' }],
  ['spool-actions.js spoolChangeStatus', 1, { asks: 'spoolStill' }],
  ['spool-card.js cardHeavierAnswer', 1, { asks: 'spoolStill' }],
  ['spool-card.js cardSavePlace', 1, { asks: 'spoolStill' }],
  ['spool-card.js cardUpdateSpoolFromCard', 1, { asks: 'spoolStill' }],
  ['spool-photo.js sphotoSave', 1, { because: 'uploads the chosen photo' }],
  ['startpage.js startPageSection', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['status-light.js slightSave', 1, { asks: 'formChangesOne' }],
  ['status.js statusUpdateSwitch', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['stock-tools.js stockToolLent', 1, { asks: 'spoolStill' }],
  ['stock-tools.js stockToolLend', 2, { because: 'the window asks before (stockToolLendDialog); the second PUT follows the question' }],
  ['stock.js stockSaveSealMany', 1, { asks: 'spoolsStill' }],
  ['stock.js stockShowDrying', 1, { asks: 'spoolStill' }],
  ['stocktaking.js invMoveHere', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['stocktaking.js invApplyMissing', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['stocktaking.js invMoveMissing', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['stocktaking.js invPlaceFound', 1, { because: 'action on what the card shows, sends only the field it changes' }],
  ['styles.js stylesWire', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['tabbar.js toolbarSave', 1, { because: 'own tab bar: the last arrangement wins' }],
  ['uncollected.js uncollectedWire', 1, { because: 'single number, written the moment it is changed' }],
  ['tax-rates.js taxRateSave', 1, { asks: 'formChangesList' }],
  ['usage-kind.js usageGuestSave', 1, { asks: 'formChangesTexts' }],
  ['usage-kind.js usageLiabilityCatchUp', 1, { because: 'records the confirmation just given' }],
  ['usage-kind.js usageSwitch', 1, { because: 'switch of the kind of use, confirmed in the moment' }],
  ['usage-kind.js usageCustomersSwitch', 1, { because: 'single switch or choice, written the moment it is clicked' }],
  ['usage-kind.js usageLegalSave', 1, { asks: 'formChangesTexts' }],
  ['usage-kind.js usageQuestionSave', 1, { because: 'the answer to the question just asked' }],
];

/** Top-level block around each line of a file that writes with PUT. @returns {Map<string, { count: number, text: string }>} */
function putBlocks() {
  const found = new Map();
  for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.js') && !SKIP.has(f)).sort()) {
    const lines = fs.readFileSync(new URL(file, DIR), 'utf8').split(/\r?\n/);
    let block = '', start = 0;
    lines.forEach((line, i) => {
      const head = /^(?:async )?function (\w+)|^(?:const|let) (\w+)|^(\$\$?\(.*?\)|[A-Za-z_]\w*)[.(]/.exec(line);
      if (head) { block = head[1] || head[2] || head[3]; start = i; }
      if (/^\s*(\*|\/\/|\/\*)/.test(line) || !line.includes("'PUT'")) return;
      const end = lines.findIndex((l, j) => j > start && l.startsWith('}'));
      const entry = found.get(`${file} ${block}`) || { count: 0, text: lines.slice(start, end > i ? end + 1 : i + 1).join('\n') };
      entry.count += line.split("'PUT'").length - 1;
      found.set(`${file} ${block}`, entry);
    });
  }
  return found;
}

test('every PUT of the app is listed: it asks before overwriting, or says why it need not', () => {
  const found = [...putBlocks()].map(([key, e]) => `${key}: ${e.count}`).sort();
  assert.deepEqual(found, PUTS.map(([key, count]) => `${key}: ${count}`).sort());
});

test('a PUT that is said to ask does so in its own block', () => {
  const found = putBlocks();
  for (const [key, , how] of PUTS) {
    if (!how.asks) { assert.ok(how.because.length > 10, `${key} needs a reason`); continue; }
    assert.ok(found.get(key)?.text.includes(how.asks), `${key}: ${how.asks} is missing`);
  }
});

test('the own checks named above really ask', () => {
  const code = fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(new URL(f, DIR), 'utf8')).join('\n');
  for (const name of new Set(PUTS.map(([, , how]) => how.asks).filter((n) => n && !n.startsWith('formChanges')))) {
    const at = code.search(new RegExp(`function ${name}\\(`));
    // source guard: the table above is about where the code writes; only the source shows that a check named there asks
    assert.ok(at >= 0 && /formChanges\w+\(/.test(code.slice(at, code.indexOf('\n}', at))), `${name} does not ask`);
  }
});
