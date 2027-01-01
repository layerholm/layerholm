// Helpers around the printer – this file only assembles the parts:
//   print-auto-booking.js   booking via Telegram button, automatic booking, completing, rating
//   print-start-check.js is there enough filament, does the material fit? suggest a replacement spool
//   hms-texts.js           printer errors (HMS) in plain language
//   printer-messages.js   status messages: pause, quiet time, error codes, "bed cooled down"
//   ams-detection.js       set up AMS automatically, serial numbers
//   rfid-spools.js         recognize Bambu spools by their chip
//   printer-idle.js    report idle, switch printers off
//   heat-watch.js      warning when many printers heat at the same time
//   drying-advice.js  recommend drying, slow-moving stock
//   print-time-factor.js    how accurate is the slicer time?
//   scheduled-prints.js     scheduled prints per project
//   shelly-cloud.js        old power data from the Shelly Cloud
//   spool-labels.js    labels 62 × 29 mm
// Shared state (per printer) and shared helpers are in assist-shared.js.
import { createAssistShared } from './assist-shared.js';
import { createPrintBooking } from '../printing/print-auto-booking.js';
import { createStartCheck } from '../printing/print-start-check.js';
import { createHmsTexts } from '../printers/hms-texts.js';
import { createPrinterReports } from '../printers/printer-messages.js';
import { createAmsDetection } from '../inventory/ams-detection.js';
import { createRfidSpools } from '../inventory/rfid-spools.js';
import { createAmsAdopt } from '../inventory/ams-adopt.js';
import { createPrinterIdle } from '../printers/printer-idle.js';
import { createHeatWatch } from '../printers/heat-watch.js';
import { createDryingAdvice } from '../inventory/drying-advice.js';
import { matWeeks } from '../inventory/drying-rules.js';
import { timeFactor } from '../printing/print-time-factor.js';
import { createPlannedPrints } from '../printing/scheduled-prints.js';
import { createShellyCloud } from '../power/shelly-cloud.js';
import { labelSvg, createPartLabels } from '../labels/spool-labels.js';

// hmsKey is imported from this file by tests and routes – so pass it on here
export { hmsKey } from '../printers/hms-texts.js';

/**
 * Printer helpers. `deps` bundles the database, settings, messages, live printer data and power functions
 * from the server (see the call in lib/core/extra-modules.js); optional functions (energyCost, backupSplit, canWrite, typeFits,
 * inQuiet, onHms) are only used if present.
 * Order of creation: HMS texts, idle and drying start their own timers – in this sequence.
 * @param {Record<string, any>} deps
 * @returns {Record<string, Function>} helper functions
 */
export function createAssist(deps) {
  const shared = createAssistShared(deps);
  const booking = createPrintBooking(deps, shared);
  const startCheck = createStartCheck(deps, shared);
  const hms = createHmsTexts(deps, shared);
  const ams = createAmsDetection(deps, shared);
  const rfid = createRfidSpools(deps, shared);
  const adopt = createAmsAdopt(deps, shared);
  const reports = createPrinterReports(deps, shared, { hmsInfo: hms.hmsInfo, amsSync: ams.amsSync, amsSerialSync: ams.amsSerialSync, rfidSync: rfid.rfidSync,
    amsOccupancySync: adopt.amsOccupancySync });
  const idle = createPrinterIdle(deps, shared);
  const heat = createHeatWatch(deps);
  const drying = createDryingAdvice(deps, shared);
  const planned = createPlannedPrints(deps);
  const cloud = createShellyCloud(deps, shared);
  const partLabels = createPartLabels(deps);

  return {
    shelfWarmers: drying.shelfWarmers, amsSync: ams.amsSync, amsSerialSync: ams.amsSerialSync, partLabelSvg: partLabels.partLabelSvg,
    amsOpen: adopt.amsOpen, amsOpenSolve: adopt.amsOpenSolve,
    rfidSync: rfid.rfidSync, rfidState: rfid.rfidState, rfidCandidates: rfid.rfidCandidates, rfidLink: rfid.rfidLink, rfidCreate: rfid.rfidCreate,
    autoBook: booking.autoBook, openBookReasons: booking.openBookReasons, finalizeJob: booking.finalizeJob, rateButtons: booking.rateButtons, ratePrint: booking.ratePrint,
    photoPath: booking.photoPath, bookButtons: booking.bookButtons, bookJob: booking.bookJob,
    checkJobStart: startCheck.checkJobStart, spareFor: startCheck.spareFor, shortages: startCheck.shortages, unweighed: startCheck.unweighed, photo: shared.photo,
    hmsInfo: hms.hmsInfo, setOwnHmsText: hms.setOwnHmsText, refreshHms: hms.refreshHms, onReport: reports.onReport, onJobDone: reports.onJobDone,
    switchPrinter: idle.switchPrinter, offBlocked: idle.offBlocked, idleConfig: idle.idleConfig, heatCheck: heat.heatCheck, heatOf: heat.heatOf,
    dryAdvice: drying.dryAdvice, timeFactor: () => timeFactor(deps.db), plannedList: planned.plannedList, progressByProject: planned.progressByProject,
    addPlanned: planned.addPlanned,
    saveCloud: cloud.saveCloud, publicCloud: cloud.publicCloud, cloudTest: cloud.cloudTest, cloudImport: cloud.cloudImport, labelSvg, matWeeks,
  };
}
