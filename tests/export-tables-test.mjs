// p18f N2: "All as ZIP" holds the data of the workshop, no bookkeeping of the app and no credentials. Every table of the database is named here,
// as exported or as left out. A new table makes this test red until somebody decides where it belongs (lib/backup/data-export.js).
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
import { tablesInCode } from './tables-in-code.mjs';
import { niceName, rawTableHeads } from '../layerholm/lib/backup/data-export.js';

/** Data of the workshop: in the ZIP (an empty one without a sheet name is dropped there) */
const EXPORTED = `accessory_stock ai_alias ams_units calib customers dry_log dunnings empty_spool_log empty_spools expenses filament_profiles gateway_block_pending
  gateway_delete_pending gateway_delete_times gateway_deleted gateway_deletion gateway_deletion_log gateway_files gateway_guests gateway_inquiry_open
  hotends humidity_log incoming inventories invoice_logos invoice_numbers_issued invoices label_prints loc_sensors locations maint_log
  maint_tasks model_parts model_profiles models nfc_tags overhead_contributions parts parts_log payments planned_parts planned_prints plates price_history
  print_items printer_jobs printers prints projects purchase_receipt_devices purchase_receipt_docs purchases repair_log repairs shop_groups shop_links
  shop_shipping shopping sort_codes sort_tags sorts spool_tare spool_tare_size spools usage_log webhooks wish_images wish_messages wish_parts wishes`;
/** Credentials, private content, large measurement series */
const PRIVATE = `ai_jobs alert_state api_keys app_log job_events label_map lib_sources notify_queue power_log power_log_rev power_meter printfile_archived
  quote_photos scale_log sessions settings spool_photos trash users`;
/** Bookkeeping of the app */
const BOOKKEEPING = `demo_meta demo_rows gateway_reset_links gateway_wish_ref receipt_archive_files spoolman_job_use test_project_state
  wish_traces`;
/** The words of a list. */
const words = (text) => text.split(/\s+/).filter(Boolean);

const S = await startServer(), call = client(S.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await call('POST', 'demo/seed', { mixed: true });
  const file = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const live = file.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => String(t.name));
  const all = [...new Set([...live, ...tablesInCode()])].sort();
  const known = [...words(EXPORTED), ...words(PRIVATE), ...words(BOOKKEEPING)];
  const unnamed = all.filter((t) => !known.includes(t));
  // source guard: a table that a feature creates on its first use is only visible in the code text
  ok(all.length > 80 && !unnamed.length, `every table is named (${all.length} tables, without a place: ${unnamed})`);
  // p19f 1: nobody reads "printer_jobs" or "shop_shipping" – every sheet and CSV file has a German name, and no two the same
  const sheetNames = words(EXPORTED).map((t) => niceName(t));
  const bare = words(EXPORTED).filter((t) => !niceName(t)), long = sheetNames.filter((n) => n && n.length > 31);
  ok(!bare.length && !long.length && new Set(sheetNames.map((n) => String(n).toLowerCase())).size === sheetNames.length,
    `every exported table has a German sheet name of its own (without: ${bare}, too long: ${long})`);
  const exported = rawTableHeads(file).map((t) => t.table);
  file.close();
  const wrong = exported.filter((t) => !words(EXPORTED).includes(t)), missing = live.filter((t) => words(EXPORTED).includes(t) && !exported.includes(t));
  ok(!wrong.length && !missing.length, `the export takes exactly the data tables (too much: ${wrong}, missing: ${missing})`);
  const zip = Buffer.from(await (await fetch(`${S.B}comfort/all.zip`, { headers: { cookie: call.jar.a } })).arrayBuffer()).toString('latin1');
  ok(zip.includes('csv/Rollen.csv') && !/csv\/(demo_|test_project_state|gateway_(deletion\.|wish_ref))/.test(zip), 'the ZIP has no bookkeeping sheet');
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
