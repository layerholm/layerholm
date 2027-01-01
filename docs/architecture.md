# Layerholm – Architecture

What is here: folders in the repository, structure of the app (request flow, core, database, browser side, gateway) and notes on single areas. What is elsewhere: start and checks in [tests-and-checks.md](tests-and-checks.md), rules in [code-rules.md](code-rules.md), step-by-step lists in [checklists.md](checklists.md), terms in [glossary.md](glossary.md), package building in [operations-and-packages.md](operations-and-packages.md).

Names in backticks appear as they are in the code; see [glossary.md](glossary.md) for the terms.

---

## 1. Folders in the repository

| Folder/file | Content |
|---|---|
| `layerholm/` | **the program**: this folder is shipped (`server.js`, `lib/`, `public/`, `ai/`, `shared/`, `install.sh`, `Dockerfile` …) |
| `layerholm/shared/` | source of the files that the gateway has byte-identical in `gateway/lib/` (complete list: `SHARED_FILES` in `sync-check.mjs`; among them `signature.js`, `protocol.js`, `sync-names.js`, `password.js`, `totp.js`, `password-hash.js`, `material-choice.js`, `ip-shorten.js`, `legacy-env.js`, `legacy-env.tsv`, `data-guard.js`: one instance per data folder through a lock the operating system holds, `port-open.js`: a port that does not open ends with a sentence, `cut-text.js`: a long text is cut without breaking a character, `qr.js` with its source in `lib/util/`: the QR code for two-factor sign-in); bring the copies up to date with `sync-check.mjs --write` ([section 5.11](#511-guest-gateway-gateway)) |
| `layerholm/gateway/` | **guest gateway** („Gast-Pforte“): a small program of its own (Node 24, own database, two ports), off by default. It lies **in** `layerholm/`, in the same place in the clone and in the package, and is part of every package (Linux, Docker, add-on, Windows); `build-packages.mjs` and `package-contents.mjs` include it. Structure: [section 5.11](#511-guest-gateway-gateway) |
| `layerholm/server.js` | the entry point: opens the database, creates the modules and connects them with the three parts of the server in `lib/http/` (start-up `server-start.js`, security at the entrance `request-security.js` with `body-limits.js`, request chain `request-chain.js`). The generic CRUD (`TABLES`) lives in `lib/db/tables*.js` |
| `layerholm/lib/` | server modules (ES modules, `import`/`export`), entry into the core: `lib/core/core.js` |
| `layerholm/public/` | browser interface: classic scripts (no module system, no build), order in `public/index.html` |
| `layerholm/ai/` | Python part for order emails (see [section 9](operations-and-packages.md#9-python-part-order-emails)) |
| `tests/` | test scripts, unit tests, test data; **not** in the package (see [section 4](tests-and-checks.md#4-tests)) |
| `tools/` | check tools, package building, booklets and images of the guide (`build-booklets.mjs`, `guide-images.mjs`), Windows setup (`tools/windows/`), Proxmox script (`tools/proxmox/`) |
| `homeassistant/` | files of the Home Assistant add-on (the program is added during the package build) |
| `booklets/` | images of the booklets (`images/`) and the templates for style and page layout (`template-booklet.html`, `template-introduction.html`). The texts of the four booklets are Markdown in [quickstart.md](quickstart.md), [handbook.md](handbook.md), [setup.md](setup.md) and [introduction.md](introduction.md). `tools/build-booklets.mjs` turns them into HTML (`booklets/Layerholm-*.html`, not in Git), with `--pdf` into the PDFs; images: `tools/guide-images.mjs` |

The app has **no npm dependencies**: only Node built-ins (`node:sqlite`, `node:http`, `node:crypto` …). The only
third-party code in the program is the QR reader `layerholm/public/vendor/jsQR.js`; the Windows package adds Node.js and WinSW
(listed in `docs/legal/THIRD-PARTY.md` and `docs/legal/LICENSES.md`).

---

## 5. Architecture

### 5.1 Request flow

```
Browser ──HTTP──▶ lib/http/request-chain.js handleRequest (created by server.js)
                   ├─ setSecurityHeaders          (CSP, X-Frame-Options, nosniff …)
                   ├─ setTransportSecurity        (HSTS only with HTTPS or a trusted proxy)
                   ├─ normalizePath               (normalise the path ONCE: "//", trailing "/", "%61" → all checks see the same path)
                   ├─ rejectExternal              (access from outside only if allowed)
                   ├─ rejectRebinding             (foreign host name → 421, protection against DNS rebinding; LAYERHOLM_HOSTS)
                   ├─ handleKeyedRoutes           (/health, /dl/…, /api/v1 Spoolman, /metrics, /mcp: own key instead of login)
                   ├─ checkAuth                   (only with APP_PASSWORD: HTTP Basic)
                   ├─ sendPublicPages             (/a/<token> order page, /e/<token> invitation, /w/… → 404; lib/http/public-pages.js)
                   ├─ /api/… ─▶ handleApiRequest            ── API chain, order in the header of lib/http/request-chain.js
                   │            ├─ device (scale, chip reader with device key): only 5 and 7  (routes: lib/util/device-routes.js, each route with its method; scale stage 2 only with the switch scale_level2)
                   │            ├─ 1. isForeignSiteRequest → 403 (CSRF through Sec-Fetch-Site/Origin)
                   │            ├─ 2. auth.userOf / core.apiEntry.apiUser  (session or API key)
                   │            │     auth.handle   (/api/auth/*, /api/users)       lib/auth/auth.js
                   │            │     migration.handle (/api/migration)             lib/backup/migration.js
                   │            │     without login → 401
                   │            ├─ 3. auth.allowed(me, method, parts) → 403        roles admin/workshop/view
                   │            ├─ 4. demo, assistants, gateway, metrics, interface   (areas with their own check, ownAreas)
                   │            └─ distributeToRights   (also for internalApi: before it internalReject = 3., never /api/demo)
                   │                 ├─ 5. lockSwitchedOff → 404  feature off (lib/core/feature-lock.js, §5.6)
                   │                 ├─ 6. core.stockWorkshop.handle workbench (wishes, calib, planned, parts, humidity, labels, sort-card)
                   │                 └─ 7. handleApi
                   │                      ├─ ai.handle                 lib/ai/ai.js (/api/ai/…)
                   │                      ├─ core.handle               core: lib/http/routes-table.js (areaHandler, simpleRoutes)
                   │                      ├─ handleTrash, handleSpoolBulk, handleShopGroup   lib/db/tables-routes.js
                   │                      ├─ handleTable               generic CRUD for TABLES (lib/db/tables-routes.js)
                   │                      ├─ handlePurchaseRoutes      lib/inventory/goods-receipt.js (/api/receipt, import, purchases)
                   │                      ├─ handleIncoming            lib/inventory/inflow.js
                   │                      ├─ handleInfoRoutes          lib/core/info-routes.js (suggest, version, changelog, stats, backup)
                   │                      └─ otherwise 404
                   └─ otherwise: sendLegalText, redirectQrCode (/R/…, /S/…, /T/…, /D/…, /F/…; lib/http/public-pages.js),
                      serveStatic (lib/http/static.js: public/, /gen/features.js, /gen/rules.js)
                                                                  └─ file missing: sendUnknownPath – a path with a subfolder
                                                                     or extension → 404 page without scripts, otherwise the app
```
The feature lock (5) runs exactly once on every path, before the workbench or `handleApi`, also for devices and `internalApi`
(it used to stand in `handleApi` as well and therefore ran twice).

**Where things are (split of `server.js`, R24):** `server.js` stays the entry point: open the database, create modules (`createCore`, guest gateway,
recycle bin, login …) and connect them with the three parts. The three parts lie in `lib/http/` and are in the strict type list of `tools/type-check.mjs`:
- **Start-up** `server-start.js`: `createHttpServer`, `attachUpgrade` (WebSocket of the Spoolman interface), `installProcessGuards` (shutdown, safety net for
  unhandled errors), `openPort` (port, start line, Docker warning) and `startHttps` (own HTTPS, reload certificates).
- **Security** `request-security.js` (`createRequestSecurity`: HSTS, `rejectExternal`, `rejectRebinding`/`hostAllowed`, `checkAuth` for APP_PASSWORD; also `setSecurityHeaders`/CSP,
  `normalizePath`, `apiParts`) and `body-limits.js` (`bodyIdle`: body idle time and minimum rate).
- **Request chain** `request-chain.js`: `createRequestHandler` (`handleRequest`, keyed routes, device with key) and `createApiChain` (`handleApiRequest`: CSRF → login →
  roles → feature lock → workbench → `handleApi`; `internalReject` and `distributeToRights` for `internalApi`).
Already split out before: `lib/http/http-answer.js` (`send`, `readBody`, `sendSimplePage`, `sendRequestError`), `lib/http/static.js` (app files, generated scripts),
`lib/http/public-pages.js` (order, invitation, licence, QR), `lib/http/internal-api.js` (rebuild of request and response for `internalApi`).
Test: `tests/unit/server-start.test.mjs` (split, type list, order of the chain with dummies).

Why the 404 page: `index.html` loads with relative paths; under `/w/abc` they pointed nowhere. `<base href="/">` is ruled out
(`base-uri 'none'` in the CSP). Test: `tests/unknown-paths-test.mjs`.

- **Rights** (`allowed` in `lib/auth/auth.js`): admin may do everything; `ADMIN_ONLY`/`ADMIN_ALWAYS` lock areas for others;
  `viewerAllowed` ("Nur ansehen", view only) allows reading only, without customer and business data; `allowed` never lets guests (role `guest`) through: they exist only at the gateway, and the app opens no route for them; `API_NEVER` forbids API keys everything that triggers something on printers or outlets.
- **Generic CRUD:** `TABLES` in `lib/db/tables.js` describes per table the fields with type (`text`, `int`, `money`,
  `price` = money not negative, `betrag` = money, empty stays empty, `vat` = tax rate 0 or 1 to 100 %, `num` = decimal quantity (never for money: "1.234" would be 1.234), `int` = whole quantity ("1.000" = 1000), `date`, `hex`, `bool`, `url`, `serial`, `extra`; `!` = required) and the sort order. `handleTable`
  (`lib/db/tables-routes.js`) → `listTableRows`, `createRecord`/`updateRecord` (`lib/db/tables-rules.js`, through `cleanRecord`
  → `cleanValue` → `VALUE_CLEANERS` in `lib/db/tables.js`, then `prepareCreate`/`prepareUpdate`) and `deleteTableRow`
  (recycle bin). Tables in `TABLES`: `spools`, `hotends`, `expenses`, `shopping`, `shop_groups`, `locations`, `printers`,
  `plates`, `projects`, `customers`, `ams_units`, `overhead_contributions`.
- **Who creates what (server.js):** `createTablesAccess` (validate, `insert`, `getRow`, `transaction`) →
  `createTablesChecks`, `createTablesCreate`, `createTablesChange` → recycle bin, login, migration → `createCore`
  → AI, sample data, MCP → incoming, goods receipt, info routes, CRUD routes → `createStatic`, `createPublicPages`,
  `createInternalApi` (delivery, public pages, internal calls). The table rules need the core
  (`core.hexFromDb`, `core.logUsage` …), which only exists afterwards; they get it as a function `getCore` and call it
  only on a request.
- **Errors:** modules throw `HttpError(status, message)` (`lib/http/http-error.js`); `sendRequestError` (`lib/http/http-answer.js`)
  sends the message, and for 500 only a general text (details in the server log).
- **Internal calls:** `internalApi` (`lib/http/internal-api.js`) calls the app's own interface in the same process
  (sample data, MCP), with the same checks as a real request: `server.js` passes on `internalReject` (rights, never
  `/api/demo`) and `distributeToRights` (feature lock, workbench, `handleApi`) from `request-chain.js`; the answer goes through `rebuiltAnswer`.
- `server.js` calls the core `core` (return value of `createCore`, type `CoreApi`).

### 5.2 The core (`lib/core/core.js`)

`createCore(ctx)` creates a shared object `core` and calls the **core parts** from the list `PARTS` one after another
(`createBasics`, `createSettings`, `createPrintCosts` … up to `createImportRoutes`, `createFriends`), and last
`createApiEntry` from `lib/http/routes-table.js`. The order is deliberate (this is how tables, timers and printer connections
come into being); append new parts at the end.

- **Route parts per subject area:** The API handlers sit with their subject area, as a core part of their own at the end of `PARTS`
  (for example `createPurchasingRoutes` in `lib/inventory/purchasing-routes.js`, `createBackupRoutes` in `lib/backup/backups.js`,
  `createStocktaking` in `lib/inventory/stocktaking.js`). There is no longer a catch-all container "remaining routes" (formerly the files routen-zusatz and routen-bereiche); a limit or constant belongs in the file that uses it, not in the core.
  Response helpers without the core (`sendBuffer`, `sendFileStream`, `requireAdmin`) come from `lib/http/routes-helper.js`.

- **Reading:** Every part reads from `core` what earlier parts registered (`const { db, getSettings } = core;`).
- **Registering:** Every part describes its entries as `@typedef Core<Part>` directly above the factory (for example
  `CorePrintCosts` in `lib/printing/print-costs.js`, one `@property` per name with type and description) and registers them with
  `Object.assign(core, /** @satisfies {CorePrintCosts} */ ({ … }))`; the type check reports when the list and the code
  drift apart.
- **Areas:** `lib/core/core.js` groups the parts into areas (`CoreAreaBasics`, `…Stock`, `…Prints`,
  `…Costs`, `…Purchasing`, `…Printer`, `…Modules`, `…Routes`) and from them `CoreContent`. A new part goes into `PARTS` and into its
  area.
- **Parts created later: only through `core.late`:** `const { notify, assist: getAssist } = core.late;` gives per name
  a function that looks it up in the core only when called. If the name is a function, it is called with the arguments
  (`notify(…)`); if it is a module or value, the call without arguments returns the value (`getAssist().onReport(…)`).
  Modules outside the core (for example `lib/printing/orders.js`, `lib/power/power.js`) get such functions as a dependency
  (`getAssist: getAssist`). Reading `core.<name>` directly only on a request no longer exists.
- **Check at start:** The parts get an observer instead of the object. If a part reads a name that does not exist (yet),
  or asks `core.late` for an unknown name, the start aborts with a list of the places.
- **Values that a later part sets:** `core.timelapse` (set by `createExtraModules`) and `core.apiEntry` (set by
  `createApiEntry`) are in `CoreBase` and are `null` until then.

`createApiEntry` builds from `areaHandler` (first path part after `/api/` → handler) and `simpleRoutes` (action →
method → handler, `''` = without subpath, `'*'` = any subpath; selection with `routeHandler` from `lib/http/routes-helper.js`)
the table of all core routes and returns `CoreApi` to `server.js`.

**Core parts and extra modules:** Core parts are the factories with the parameter `core` (list `PARTS`). **Extra modules**
are larger modules with their own file and their own dependencies (`create…({ db, HttpError, … })`, no `core`) that a
core part creates and whose return value it registers in the core; most of them in `createExtraModules` (`lib/core/extra-modules.js`,
for example `createRepair`, `createPurchaseReceipt`, `createMaintenance`, `createAssist`).

### 5.3 Module map (`layerholm/lib/`)

| Area | Files |
|---|---|
| Request flow (from server.js) | `request-chain.js` (`handleRequest`, API chain), `request-security.js` (headers, host name, access from outside, APP_PASSWORD), `body-limits.js`, `server-start.js` (port, HTTPS, shutdown), `http-answer.js` (`send`, `readBody`, `sendSimplePage`, `sendRequestError`, gzip), `static.js` (app files from `public/`, generated scripts `/gen/…`, 404 page), `public-pages.js` (order status `/a/…`, invitation `/e/…`, licence, QR redirect), `internal-api.js` (`internalApi`: rebuilt request and response; the checks come from the API chain in `request-chain.js`) |
| Start, core, routes | `core.js`, `core-basics.js`, `routes-table.js` (entry), `routes-printer.js`, `routes-stock.js` (traceability, partial spools, consumption history), `routes-mail.js`, `routes-sales.js` (sales, invoice, run-out mode), `routes-filament-data.js` (colour tables, HueForge, filament database), `routes-spooltags.js` (filament chips), `routes-helper.js` (also `sendBuffer`, `sendFileStream`, `requireAdmin`), `extra-modules.js`, `ui-texts.js`, `http-error.js` (`HttpError`), `types.js` (JSDoc types only), `programs.js` (find and start Python, Tesseract, ffmpeg safely) |
| Generic CRUD (from server.js) | `tables.js` (`TABLES`, validate input, `insert`/`getRow`/`transaction`), `tables-rules.js` (rules on create and change), `tables-routes.js` (`/api/<table>`, recycle bin, bulk change, shop groups), `goods-receipt.js` (book a receipt, import, list, back to incoming, routes), `inflow.js`, `info-routes.js` |
| Database, settings, features | `schema.js`, `backfills.js` (what an update computes once, run again on a restore; empty for now), `settings.js`, `features.js`, `feature-key.js`, `feature-lock.js` (area → feature, 404), `project-contact.js` (project page and address), `report-way.js` (chosen way per account), `extra-fields.js`, `input-values.js`, `legacy-values.js` (old value → new value of a scope), `util.js`, `time-units.js`, `local-time.js` |
| Rules for server **and** browser (one version; the browser gets the source as `/gen/rules.js`) | `money-rules.js` (sales price, gross/net), `color-rules.js` (perceived colour distance and the four thresholds: almost equal / same spool / fits the print / similar), `profile-name.js` (profile name without "@printer"), `drying-rules.js` (`MATERIAL_WEEKS`, `matWeeks`: how long an open spool of each material may lie without drying) |
| Login, security, log | `auth.js`, `setup-code.js` (set-up code before the first account: file `setup-code.txt`, header `X-Setup-Code`, switch `LAYERHOLM_SETUP_CODE=0`), `login-addresses.js` (hint "devices on the same address"), `view-visibility.js` (`onlyView`, fields for "Nur ansehen"), `security.js` (outlets: dryer, emergency off, smoke detector), `log.js`, `trash.js`, `virus-scan.js`, `model-check.js` |
| Stock | `color-mixer.js` (colour recipe from your spools, approximation), `spool-photo.js` (photo per spool: JPEG metadata stripping, table `spool_photos`), `spool-booking.js` (save the remainder and deduct filament: one rule for all paths, 0.1 g), `varieties-merge.js` (varieties case-insensitive, merge duplicates at start), `stock-care.js` (drying log, empty spools with routes, empty-spool weight), `variety-profile.js` (variety profile `upsertSort`, routes `sorts`/`codes`), `stocktaking.js` (stocktaking, shortfall, routes `inventur`), `stock-workshop.js`, `stock-workshop-tables.js`, `stock-tools.js`, `stock-humidity.js`, `varieties.js` (variety numbers, `varietyWhere`, `varietyKey`), `airtight.js`, `small-parts.js`, `calibration.js`, `drying-advice.js`, `color-tables.js`, `filament-db.js`, `filament-templates.js`, `profiles.js`, `profile-reader.js`, `profile-prusa.js`, `profile-cura.js`, `profile-model.js`, `xml-reader.js`, `rfid-spools.js`, `spooltags.js`, `nfc.js`, `fallback-role.js` |
| Labels, QR, compartment labels | `lid.js`, `labels-routes.js`, `label-sheet.js` (paper labels, three layouts), `label-printers.js`, `spool-labels.js`, `label-photo.js`, `slot-holder.js` (compartment holder: label + mounting, `holderParts`, `holder3mf`), `lid-geometry.js` (QR lid, `capParts`), `pattern-geometry.js` (colour sample tiles, `swatchParts`), `basic-shapes.js` (part types `Shape`/`Parts`, cuboids, prisms, `pixelRuns`), `model-3mf.js` (3MF writer for Bambu Studio, `model3mf`, for all printed parts), `preview-svg.js` (SVG preview of the visible side), `pixel-font.js` (5×7 font and cuboid triangles for compartment holders, lids, colour samples and own clips), `qr.js` (QR generator, also for the two-factor setup), `zip.js` (ZIP writer, also 3MF and data export), `compartment-labels.js`, `compartment-label-inputs.js`, `own-clip.js`, `own-clips.js` |
| Purchasing, goods receipt | `purchase.js`, `purchasing-routes.js` (routes `shopping`), `prices.js`, `shop-search.js`, `importer.js`, `import-export.js`, `purchase-receipt.js` + `purchase-receipt-data.js`, `receipt-redaction.js` (purchase receipt to an AI outside the home network), `receipt-reader.js` + `billing/receipt-reader/` (PDF text, OCR, e-invoice, `rules.js`, `positions.js`) |
| Printers and prints | `printer-types.js` (the one list of printer types: port, sending, control, fields, default model; the other lists are derived from it, `tests/unit/printer-types.test.mjs` compares them), `printers/adapters/` (Bambu, Moonraker, OctoPrint, PrusaLink, Creality; `creality-cfs.js` reads the CFS slots of the K2 from the object `box`), `printer-state.js` (state model of all adapters: limit, merge and summarise messages in Bambu format, the internal exchange format, with `summarize`; `printers/adapters/common.js` first translates the other manufacturers into this format), `bambu.js` (the Bambu connection only: MQTT and camera image `snapshot`), `mqtt-packets.js` (MQTT packets for Bambu and Home Assistant), `bambu-send.js`, `ftps.js`, `discover.js`, `printer-connections.js`, `printer-messages.js`, `printer-idle.js`, `printer-lock.js` (lock a printer with a reason; queue and send refuse it), `status-light.js` (WLED lamp shows the printer state; home-network address only; off by default), `orders.js`, `order-message.js`, `order-history.js`, `print-auto-booking.js` (book printer jobs automatically or through a Telegram button, `createPrintBooking`), `prints-capture.js` (capture a print, consumption log), `prints-rebooking.js` (change, rebook or delete a captured print: `createPrintRebooking`), `prints-archive.js` (print archive), `prints-archive-download.js` (`GET archive/download?id=<print ID>`: file determined through the database only, no path from the request, no symlink, `X-Druckbar`), `prints-list.js` (print list, key figures, project overview), `print-files.js`, `print-start-check.js`, `print-control.js`, `print-send.js`, `ams-slot.js`, `ams-occupancy.js`, `ams-detection.js`, `assist.js`, `assist-shared.js`, `hms-texts.js`, `bambu-labels.js`, `bambu-ref.json`, `gcode-meta.js`, `zip3mf.js`, `timelapse.js`, `image-signature.js` (camera image/preview only with a real image signature, ≤ 10 MB), `extra-camera.js` (own camera next to the printer), `diagnosis.js` + `diagnosis-redact.js` + `printer-listener.js` (diagnosis recording) |
| Queue, planning | `queue.js`, `queue-material.js`, `schedule.js`, `scheduled-prints.js`, `print-time-factor.js`, `maintenance.js`, `repair.js` |
| Costs, evaluation | `print-costs.js`, `evaluations.js`, `print-statistics.js`, `monthly-report.js`, `metrics.js`, `power.js`, `power-evaluation.js`, `power-history.js`, `power-assignment.js`, `power-drying.js`, `power-strips-search.js`, `powersrc.js`, `pv.js`, `shelly-cloud.js` |
| Sales, invoices | `sales.js`, `invoice.js` + `invoice-*.js` (basics, blocks, places, payments, book, output, CII, UBL), `quote-photos.js` (product photos as positions in the quote), `reminder.js`, `pdf/` (PDF/A-3 without a library), `mail.js`, `mail-file.js` (read shared mail files .eml/.msg), `customer-info.js` + `guest-info.js` (information under Art. 15 GDPR), `name-search.js` + `name-fields.js` (find and remove names in free text; every text column is listed), `print-wishes.js`, `wish-files.js`, `dunning-fees.js` (cap on dunning fees) |
| For friends and acquaintances ([section 5.7](#57-usage-type-and-capability-check)) | `friends.js` (core part), `invitations.js` (help for sharing the gateway link and wish buttons; the file name dates from the time of app invitations), `wish-photo.js` (photo without metadata), `material-help.js` (material help for lay people), `what-costs.js` ("Was kostet das?", what does it cost), `glance.js` (page "Auf einen Blick", at a glance) |
| Library | `library.js`, `library-*.js` (storage, intake, models, folders, paths, sources, routes), `model-meshes.js`, `mesh-job.js` with `mesh-worker.js` (meshes are read in a worker thread, limit on the unpacked size), `hueforge.js` |
| Backup, migration | `backup.js`, `device-id.js` (device identifier, does not travel along), `backups.js`, `retention.js`, `package-info.js`, `migration.js`, `offsite.js`, `network-target.js`, `network-target-smb.js`, `network-target-package.js`, `windows-share.js` (Windows: sign-in to `\\nas\…` with the stored credentials), `receipt-archive.js`, `receipt-archive-receipts.js`, `receipt-archive-customers.js`, `backup-worker.js`, `backupcheck-worker.js`, `backup-test.js`, `plain-packages.js` (unencrypted packages in the folder `backups`: count and delete on click), `storage.js`, `cleanup.js` (tidy up data with a selection: list per kind, delete after confirmation, feature `data_cleanup`, routes `storage/files`), `data-export.js`, `demo.js` |
| Notifications, connections | `notifications.js`, `notify.js`, `bot.js` + `bot-*.js` (Telegram), `homeassistant.js`, `ha-connection.js`, `spoolman.js`, `interface.js` (API keys, webhooks), `mcp.js`, `status.js`, `comfort-routes.js`, `custom-view.js`, `tabbar.js` |
| AI | `ai.js` + `ai-*.js` (order emails, see [section 9](operations-and-packages.md#9-python-part-order-emails)), `llm.js` (one AI connection for bot, prices, receipts; answer ≤ 2 MB, `redirect: 'error'`), `bot-ai.js` |

### 5.4 Database

- SQLite through `node:sqlite` (`DatabaseSync`), file `<DATA_DIR>/layerholm.db`, WAL mode; opened in `server.js`.
- **Test mode for selling** (`lib/billing/test-mode.js` route `invoices/test-mode`, `lib/billing/test-data.js`, `public/test-mode.js`). Setting `invoice_test`; only the route writes it. Records made during the test carry `invoices.is_test` / `customers.is_test` (payments and reminders through their invoice); numbers `TEST-…` use own counters and never enter `invoice_numbers_issued`. Old values of the orders the test changed: table `test_project_state` (NAMES_VERSION 23). Going live = safety backup, then `purgeTestData` in one transaction. Restoring a backup keeps the current state (`testBeforeRestore`/`testAfterRestore`), Every version since v2026.12.26 knows the test mode, so a way back leaves the test data as it is. A new query that adds up or exports invoices must leave out `is_test`. Tests: `tests/test-mode*-test.mjs`.
- **Data from before the beta** (database without `PRAGMA user_version` 23) is not read: `lib/core/legacy/pre-beta.js` shows a notice instead (`tests/pre-beta-legacy-test.mjs`). The gateway does the same for its own folder (`gateway/legacy/pre-beta.js`: schema below 6, German stored words, or only the old file names; `tests/gateway-pre-beta-real-old-legacy-test.mjs`), and the way back refuses a previous version without the `NAMES_VERSION` marker. There is no renaming step any more. `lib/db/names-migration.js` only carries `NAMES_VERSION` for the way back scripts of earlier versions and must stay. The schema only adds to the one of v2026.12.29 (`tests/unit/schema-way-back.test.mjs`).
- **Data folder and environment variables.** Folders and files in the data folder keep their names; `lib/core/data-names.js` only knows the old ones (warning when both lie there, `PRINTFILES_DIR`/`LIBRARY_DIR` with an old name). `lib/core/env-start.js` translates old environment variables according to `shared/legacy-env.tsv` (one table for app, gateway, scripts and tests; the gateway has a copy in `gateway/lib/`, `shared/sync-check.mjs` keeps it equal).
- `setupSchema(db)` in `lib/db/schema.js` runs at every start and can be repeated any number of times:
  `createCoreTables` (purchases, spools, hotends, expenses, locations, shopping) → `addEarlySpoolColumns` →
  `addExpensePurchaseLink` → `migrateInTransaction` (`migrate()` in one transaction: `createBaseTables`,
  `migratePlatesJobsAndPower`, … `createPowerLogRevision` … last `addLateSteps`; do not change the order, append new steps at the
  end so that `migrate()` stays short) → table `incoming`.
  Columns are added with `addCol(table, column, definition)`, only if they are missing.
- `ensureIndexes(db)` runs only after all modules are created (some tables come into being there).
- **Own tables** are created by these modules themselves at start (list also in the header of `lib/db/schema.js`):
  `auth.js` (users, sessions) · `receipt-archive.js` (receipt_archive_files) · `demo.js` (demo_rows, demo_meta) ·
  `print-statistics.js` (model_profiles) · `purchase.js` (price_history, shop_links, shop_shipping) · `ai.js` (ai_jobs, ai_alias) · `stock-care.js` (dry_log, empty_spools, empty_spool_log) ·
  `stock-workshop-tables.js` (wishes, calib, parts, parts_log, model_parts, planned_parts, loc_sensors, humidity_log,
  sort_tags) · `library.js` (models, lib_sources) · `log.js` (app_log) · `reminder.js` (dunnings) · `stock-workshop-tables.js` also the columns photo, project_id, `purpose`, guest_read_until, workshop_read_until (and, old, link_id, public_token) on wishes · `auth.js` columns blocked_at, extended_at, permanent, password_strong on users and `guest`, `outside` on sessions · `maintenance.js`
  (maint_tasks, maint_log) · `profiles.js` (filament_profiles) · `invoice.js` (invoices, payments, invoice_logos) ·
  `repair.js` (repairs, repair_log; columns ticket_no/ticket_url for old tables in `addRepairTicket`) · `interface.js` (api_keys, webhooks) · `trash.js` (trash).
- Settings are stored as JSON per key in the table `settings` (defaults `DEFAULT_SETTINGS` in `lib/db/schema.js`,
  read through `getSettings()`/`settingsView()` in `lib/core/settings.js`).
- **Customer type** `customers.customer_type` (until NAMES_VERSION 5 `kundenart`; stored words `private` | `company` | `club` | `authority`, default `private`; field type `customer_type` in `lib/db/tables.js`): the step
  `addCustomerKind` in `lib/db/schema.js` creates it; only what the field says counts
  (`customerKindFrom`); the dunning reads it on the customer of the invoice (`claimFigures` in `lib/billing/dunning.js`), and the invoice also freezes it in `to.kundenart` (the frozen document keeps that key, a version before D2 reads it; `customerKindFrom` accepts both).
- **Restoring a backup** (`restoreBackup` in `lib/db/trash.js`, packages through `lib/core/package-info.js`): replaces all shared tables except
  `trash`, `ai_jobs`, `sessions`, `app_log` and, except for a migration to a new installation without accounts, the accesses (`users`, `api_keys`,
  `invitations`, `webhooks`, access settings; `ACCESS_TABLES`/`ACCESS_SETTINGS`; keys deleted in the meantime stay deleted)
  as well as the invoices (`invoices`, `payments`, `dunnings`, `invoice_logos`, `invoice_numbers_issued`; `RECEIPT_TABLES`). Projects and customers
  to which an invoice is attached also stay current (`computedRead`/`computedBack`); the invoice fields of the other projects
  (invoice, paid) are aligned with the invoices that were kept (`invoiceFieldsSync`). Migration import and NAS restore decide
  this when restoring (`accessesKeep: () => userCount() > 0` in `lib/backup/migration.js`). Counters (autoincrement, customer and invoice numbers)
  never fall (`counterKeepUp`). A package from another device, or a migration without accounts: NAS copy off (`deviceSync`, `lib/util/device-id.js`).
  Afterwards everyone is signed out.
- **Delete list** (`lib/db/delete-list.js`, file `delete-list.json` next to the database, previous version `delete-list.before.json`): every deletion
  of a guest (admin or deadline) and every anonymisation of a customer is noted BEFORE the deletion (number + salted check value of the name, no
  plain name) and applied again in the transaction of every restore. An unreadable list: deleting and restoring abort with 409. The list
  is part of the nightly, full and migration packages and is merged on restore, never replaced; it is kept permanently.
  Media packages do not restore wish files without a wish.

### 5.5 Browser side (`layerholm/public/`)

- **Classic scripts**, all sharing **one** global namespace. `public/index.html` loads them in four groups:
  1. Basics: `types.js`, `basics.js` (`$`, `api`, `state`, `toast`, `me`, `isAdmin`, `inputValue` …),
     `stock-basics.js` (form fields `FIELDS`, `loadSuggest`, storage-location helpers `loc…`, `tareOf`, `undoChange`),
     `gen/features.js` (generated by the server), `feature-switches.js` (`feat`, `routeOff`,
     `applyFeatures`), then `appearance.js`, `settings-groups.js`, `pv.js`, `nfc.js`, `scale.js`
  2. Forms and core pages (stock, goods receipt, purchasing, costs …), last `router.js` (creates `ROUTES`/`SUBNAV`
     and starts the app)
  3. Printers, AMS, prints, projects, settings …: `profile.js`, then `pages.js` (shared helpers), `more.js` last (registers the pages of this
     group in `ROUTES`; `MORE_MENU` and `MORE_GROUPS` = menu and tiles under „Mehr“ (more))
  4. further areas that register themselves (`ROUTES.reparaturen = renderRepairs;`), last `auth-ui.js` and
     `setup.js`
  Before all of them, in the head: `early.js` (device, appearance, `data-css`, see [section 7](code-rules.md#7-code-rules)).
- Code that runs at load time may use only names from files loaded earlier; inside functions everything is reachable
  (the app starts at `DOMContentLoaded`).
- **New file:** enter it in `index.html` only. `node tools/browser-scripts.mjs` generates the file list in `tools/type-check/tsconfig.browser.json`
  from it (`node tools/check.mjs` calls it before the type check); the type check
  still compares both and reports a deviation.
- **Prefix rule:** Every file has its own prefix, explained in the file header (line `// Prefix: stock – …`). All global
  names of the file begin with it (`stock…`, `STOCK_…`). Exceptions with a reason are in `tools/global-names.mjs`
  (`FILES_WITHOUT_PREFIX`, `EXCEPTIONS`): base names from `basics.js` and `stock-basics.js` (`$`, `api`, `FIELDS`,
  `loc…` …), the navigation lists (`ROUTES`, `SUBNAV`, `MAIN_TABS`), the `render…` functions of the pages.
  **Part files** (`PART_FILES`): When a large file is split by subject, the extracted files keep
  prefix and names of their parent file (`library-3d.js` → `library.js`, `invoice-print.js` → `invoice.js`); the tool
  then does not report the prefix as assigned twice. `node tools/global-names.mjs` warns about
  names without a prefix and writes `tools/global-names.md` (which name stands where, prefix per file). The file is a report that you generate yourself; it is not in Git (`.gitignore`), and no tool reads it.
  Keys in browser storage (`store.get('uiPref')` …) and HTML IDs are strings and keep their names.
- **Rules for server and browser** (`/gen/rules.js`, loaded in `index.html` before the subject files): when the browser calculates
  the same as the server, the rule exists only once in `lib/`: money (`money-rules.js`), colours (`color-rules.js`),
  profile name (`profile-name.js`), drying times (`drying-rules.js`: `MATERIAL_WEEKS`, `matWeeks`, in stock for the
  "trocknen" (dry) hint). Every file has a `…Script()` function that returns the source (functions through `${fn}`,
  constants as `const NAME = …`); `lib/http/static.js` assembles them into `/gen/rules.js`. Therefore: no
  imports, use only arguments and the constants delivered with it. The names are global without a prefix; enter types in
  `tools/type-check/browser-globals.d.ts` (section `/gen/rules.js`); `tests/unit/cost-rules.test.mjs`
  checks that the server and browser versions calculate the same and that no copy is left in `public/`.
- **Router** (`public/router.js`): page = `location.hash` (`#name?query`), `route()` calls `ROUTES[name]` (otherwise
  `renderStock`); `routerShowRouteOff` shows features that are switched off. `SUBNAV` = tabs at the top, `MAIN_TABS` = bar at the bottom.
- **Menu order** („Mehr“ and, on a PC, the side menu at the left, both from `MORE_MENU` through `moreMenuGroups`): Stock & varieties ·
  **Printing** (projects & cost calculator, orders: board & calendar, maintenance & repairs) · **Accounting** (invoices &
  dunning, customers, quote / offer) · evaluation · app. Tab groups in `SUBNAV`: projects · cost calculator · quote;
  board · calendar; invoices · dunning · customers. The page `#calculation` (`renderCalculation` in `public/projects.js`)
  leads to the quote in the project (choose an open project → project window at the section "Kalkulation / Angebot").
  `tests/navigation-test.mjs` checks the order, that every tile route has a page, and the groups of the feature list.
- **Jump targets into the settings** (`public/settings-jump.js`): `#settings?g=<group>&f=<field>&printer=<id>` opens
  the group (key from `grpOpen`, for example `printer`, `stock`, `power`, `notify`, `backup`), with `printer` also the
  printer card, scrolls there and briefly highlights the field. `f` is searched as `data-jump="…"`, then `id`, then `name`
  (feature switches: `f_<key>`). In the browser `jumpTarget(g, f, printer)` or `jumpLinkHtml(text, g, f, printer)`; in
  data (help) and server messages (`hash:` in `notify`, status lines) as fixed text. Always link hints such as `unter Einstellungen ›`
  …" (under settings › …) this way; `tests/unit/navigation.test.mjs` checks every link for an existing group and field.
- Types for the browser: JSDoc `@typedef` in `public/types.js`, page types (`PrinterLive`, `AmsUnitWithSlots`,
  `PrintRow` …) in `public/pages.js`, otherwise at the head of the files.
- **Browser module map** (prefix in parentheses; order as in `index.html`, full list with counts in
  `tools/global-names.md`, which `node tools/global-names.mjs` generates for you):

| Group / area | Files |
|---|---|
| Head | `early.js` (`early`: device, appearance, `data-css` before the first paint), `legacy/old-prefs.js`, `legacy/old-names.js` (values stored under earlier names), `gen/style.js` (generated by the server) |
| 1 Basics | `types.js` (types only), `basics.js` (base names without a prefix: `$`, `api`, `state`, `toast`, `inputValue`, `sellingPrice` …), `stock-basics.js` (stock base names without a prefix: `FIELDS`, `loadSuggest`, `locPath`/`locationOptions` …, `tareOf`, `undoChange`), `feature-switches.js` (`feat`), `appearance.js` (`display`: light/dark, style, background, figure), `settings-groups.js` (`grp`), `pv.js` (`pv`), `nfc.js` (`nfc`), `scale.js` (`scale`), `folds.js` (`fold`: blocks that fold on a phone), `terms.js` (`terms`: wording per printer type), `icons.js` (`icon`), `gen/rules.js` (rules shared with the server), `search-words.js` (`search`), `view-gate.js` (`gate`: what "Nur ansehen" sees), `power-tariff.js` (`tariff`), `scale-remaining.js` |
| 2 Forms, stock | `forms.js` (`form`: modal, fields from `FIELDS`), `filament-database.js` (`fdb`), `stock.js` (`stock`), `stock-list.js` (`list`), `sort-edit.js` (`variety`), `spool-actions.js` (`spool`), `remaining-weight.js` (`remaining`), `spool-card.js` (`card`), `qr-print.js` (`qr`), `scan.js` (`scan`), `form-changes.js` (`formChanges`), `leave-guard.js` (unsaved input), `charts.js` (`charts`), `spool-photo.js` (`sphoto`), `usb-scanner.js` (`usbscan`), `waste.js` (`waste`), `user-file-names.js`, `jump-page.js` (`jump`), `tour.js` (`tour`) |
| 2 Purchasing, costs | `goods-receipt.js` (`goodsReceipt`), `inflow.js` (`inflow`), `nozzles.js` (`nozzles`), `purchase.js` (`purchase`), `shopping-list.js` (`shoppingList`), `purchase-entry.js` (`entry`), `costs.js` (`costs`), `period.js` (`period`, period selection for overview, print statistics and costs), `analysis.js` (`analysis`); last `router.js` (`router`: `ROUTES`, `SUBNAV`, `MAIN_TABS`, start) |
| 3 Printers, prints | `profile.js` (`prof`), `pages.js` (`pages`: page types and helpers), `printer.js` (`printer`), `printer-camera.js` (`pcam`: camera button on the printer page), `ams-graphic.js` (`lv`), `ams.js` (`ams`), `print-form.js` (`pf`), `prints.js` (`prints`), `projects.js` (`project`), `plates.js` (`plate`), `colors.js` (`color`), `stocktaking.js` (`inv`) |
| 3 Settings, more | `settings.js` (`settings`, layout), `settings-events.js` (`settingsEv`), `settings-hapick.js` (`settings`: choose outlets and switches from Home Assistant), `settings-printer.js` (`prnSet`: printer cards open/closed, AMS per printer), `settings-jump.js` (`jump`: jump targets), `locations.js` (`locations`), `power.js` (`power`), `more.js` (`more`: `MORE_MENU`, `MORE_GROUPS`, registers group 3 in `ROUTES`), `settings-power.js` (`spower`), `status-light.js` (`slight`), `color-mixer.js` (`cmix`), `settings-list.js` (`settingsList`), `locations-list.js`, `locations-unit.js` (`locations`), `own-kinds.js` (`ownKinds`), `gfx-ams.js` (`gfx`) |
| 4 Graphics, appearance | `barcode.js` (`bc`), `gfx.js` (`gfx`), `printer-drawings.js` (`drawing`), `styles.js` (`styles`), `device.js` (`device`), `tabbar.js` (`toolbar`) |
| 4 Printer areas | `maintenance.js` (`maintenance`), `print-archive.js` (`archive`), `queue.js` (`queue`), `repair.js` (`rep`), `purchase-receipt.js` (`purchaseReceipt`), `purchase-receipt-devices.js` (`receiptDevice`: receipt dialog with devices), `calibration.js` (`calib`), `print-statistics.js` (`printStats`), `workshop-tablet.js` (`tablet`), `library-3d.js` (`library`: 3D view, preview images), `library.js` (`library`: page, model window), `library-settings.js` (`library`: settings › model library), `print-wishes.js` (`wish`), `usage-kind.js` (`usage`: printing for others), `what-costs.js` (`whatCosts`), `overhead-costs.js` (`overhead`), `friends.js` (`friend`: section in the project dialog), `invitations.js` (`invite`: sharing the gateway link, buttons on the page print wishes), `glance.js` (`glance`), `next-print.js` (`nextPrint`), `reprint.js` (`reprint`), `uncollected.js` (`uncollected`), `timeline.js` (`timeline`), `wall-display.js` (`wall`), `companion.js` (`companion`), `heat-warning.js` (`heat`), `printer-lock.js` (`plock`), `printer-notices.js` (`pnote`), `printer-sticker.js` (`psticker`), `printer-power.js` (`ppow`), `printer-sensors.js` (`psense`), `tab-progress.js` (`tabp`), `print-hints.js` (`phint`), `test-mode.js` (`testMode`) |
| 4 Stock areas | `order-suggestion.js` (`suggestion`), `drying.js` (`drying`), `illustrations.js` (`illustrations`: small decorative SVG drawings for the weighing and drying dialogs), `empty-spools.js` (`emptySpool`), `stock-tools.js` (`stockTool`), `small-parts.js` (`parts`), `humidity.js` (`humidity`), `labels.js` (`labels`), `sort-page.js` (`varietyPage`), `label-photo.js` (`labelPhoto`), `shipment-tracking.js` (`tracking`), `mail.js` (`mail`: order email → goods receipt), `scale-kit.js` (`scaleKit`), `scaling.js` (`scaling`), `accessories.js` (`acc`), `product-places.js` (`prodl`), `product-stock.js` (`prods`), `product-dialogs.js` (`prodd`), `product-assign.js` (`proda`), `product-project.js` (`prodp`), `product-invoice.js` (`prodi`), `label-image.js` (`limg`), `report-images.js` (`shot`), `report-window.js` (`report`) |
| 4 Money | `sales.js` (`sales`), `calendar.js` (`calendar`), `reminder.js` (`dunning`), `invoice.js` (`invoice`: issue, receipt window, payments, cancellation, credit note), `invoice-settings.js` (`invoice`: invoice details, text blocks), `invoice-print.js` (`invoice`: print view), `invoice-mail.js` (`invoice`: sending by email), `invoice-ledger.js` (`ledger`: page invoices, search, "Neue Rechnung" (new invoice)), `year-review.js` (`yearReview`), `month-review.js` (`monthReview`: cards of a month, PNG per card from a canvas), `badges.js` (`badges`: milestones, notice after start), `tax-rates.js` (`taxRate`), `sales-channels.js` (`chnl`), `quote-photos.js` (`qphoto`), `job-slip.js` (`slip`), `job-slip-settings.js` (`slipdef`) |
| 4 Settings › … | `storage.js`, `offsite.js`, `receipt-archive.js`, `backup.js`, `demo.js`, `extra-fields.js` (`xf`), `interface.js` (`interface`), `label-printers.js` (`labelPrinter`), `homeassistant.js` (`ha`: Home Assistant and Spoolman interface), `data-import.js` (`import`), `switchover.js` (`switchover`), `startpage.js` (`start`), `offline.js` (`offline`), `status.js` (`status`), `diagnosis.js` (`diag`: diagnosis recording per printer), `license-hint.js` (`license`), `start-notes.js` (`snote`), `update-prompt.js` (`upd`), `https-settings.js` |
| 4 Guests, wishes | `wish-day-load.js` (`wish`), `wish-material.js` (`wm`), `wish-for-guest.js` (enter a wish for a guest), `legal-texts.js` (`legal`), `gateway-guests.js` (`guestAdmin`), `gateway-reset.js` (`guestReset`), `gateway-emergency.js` (`emergency`), `gateway-pickup.js` (`pickup`), `gateway-catalog.js` (`catalog`), `gateway-rebuild.js` (`rebuild`), `waiting.js` (`waiting`: page „Wartet auf dich“) |
| 4 Help, login | `help-data.js` (`help`), `help.js` (`help`), last `auth-ui.js` (`auth`: login, accounts, two-factor, access from outside, guests) and `setup.js` (`auth`: setup wizard, short path for first-time users), `help-faq-1.js`, `help-faq-2.js` (`help`: frequent questions), `help-targets.js` (`helpTarget`) |
| own pages | `order.html` + `order.js` (public order page), `sw.js` (service worker, feature "offline") |
- `public/order.html` (public order page) and `public/sw.js` (service worker) have type checks of their own.

#### Dashboard and „Wartet auf dich“

Two views answer "what is going on" from data the app already holds. Both store nothing but the user's choice.

- **Dashboard** („Startübersicht“, feature `overview`, page `#glance`): `lib/core/glance.js` holds the tile list `GLANCE_TILES` (features, matching API area, so the rights
  are those of the page with the same data), `lib/core/glance-tiles.js` one loader per tile, `public/glance.js` title, link and body of each tile. A loader that fails
  empties only its own tile ("Gerade nicht verfügbar."). A loader therefore never catches the error and returns an empty result: that would say "nothing to do".
  Each user keeps order and hidden tiles in the setting `glance_layout`.
- **„Wartet auf dich“** (feature `waiting_list`, page `#waiting`, tile and number in the menu): `lib/core/waiting-sources.js` holds one entry per source,
  `lib/core/waiting.js` merges them and stores only the postponed keys (setting `waiting_snooze`, per account, one day), `public/waiting.js` groups them by kind.

Step lists: [new dashboard tile](checklists.md#new-dashboard-tile), [new source](checklists.md#new-source-of-wartet-auf-dich).

### 5.6 Feature switches

- **One list** of all features that can be switched off: `FEATURES` in `lib/core/features.js` (`key`, `group`, `title`,
  `description`, `routes`, `defaultOn: false` only for "off by default"). **Everything that sends commands to printers or switches outlets
  needs `defaultOn: false` and `warning`** (warning: confirmation when switching on, `public/feature-switches.js`; check:
  `tests/unit/access-rights.test.mjs`). Every such command also needs a confirmation in the call (`confirm: true`) and
  an entry in the event log (model: `printerControlLogged` in `lib/printers/print-control.js`). `group` places the feature under
  *Einstellungen › Funktionen* (settings › features; `stock`, `printing`, `purchasing`, `projects` = projects & orders, `accounting` = customers,
  invoices & accounting, `evaluation`, `integrations`, `comfort`, `expert`, `more`); icon and
  heading per group are in `FEAT_GROUPS_HEAD` (`public/feature-switches.js`). The order of the list is the order of
  the interface. The choice is stored in `settings.ui.features[key]`.
- **Server:** always `isOn(settings, key)` from `lib/core/features.js`, or the short forms `featOn(key)` (`server.js`),
  `featOn(key)` (`lib/core/status.js`, in the core through `core.featOn`). **Never read `ui.features` yourself**: whoever does
  rebuilds the defaults and drifts apart as soon as a `defaultOn` changes; `check-features.mjs` reports it.
  Unknown keys count as on.
- **Status when a feature is off (decision of 1 Dec):** if a whole area (first path part) belongs to the feature → **404**,
  as if it did not exist; if only one action in an otherwise visible area is off (for example `printer/control`, `comfort/startpage`,
  saving `comfort/tabbar`) → **403** with the hint "… ist unter Einstellungen › Funktionen ausgeschaltet" (… is switched off under settings › features). Every check place stands
  with its status in `tests/unit/access-rights.test.mjs`; enter new ones there.
- **"Mit Waage wiegen" (weigh with the scale; AMS menu, switch `scale_rest`, on by default):** `lib/scale/scale-rest.js` keeps a job in memory (spool, scale, 2 minutes); `lib/scale/scale-rest-target.js` chooses the target spool (lid or chip takes precedence over the chosen spool, hint text), `lib/scale/scale-rest-poll.js` answers the poll of the scale and numbers the jobs, `lib/scale/scale-scales.js` remembers the scales (setting `scale_devices`, name from the field `scale` of the measurement, at most 8). In `scaleReading` (`lib/scale/scale-measurement.js`) the job takes the stable measurement of the chosen scale before anything else, also before instant acceptance and stage 2; booking happens only through `POST /api/scale/rest/confirm` (result number `nr`, the spool stays `target_id`), routes `GET/POST /api/scale/rest`, `POST …/cancel`. These are app routes for signed-in users (view only: read), not for the device key. The scale learns about the job from `POST /api/scale/pending` (device key; open with stage 2 or `scale_rest`), answer `{ wait, rest }`: `rest` is `{ nr }` while the job of the asking scale (body field `scale`, default name) waits or shows a result, otherwise null. `nr` is new for every job (seconds since 2026, at least the stored `scale_job_nr` + 1) and is not `result.nr`. Firmware 2.8 then sends the weight also without chip, once per `nr`; a scale that only polls is registered while no scale is known. Shared test of firmware model and server: `tests/scale-rest-firmware-test.mjs`. Interface: `public/scale-remaining.js` (part of `scale.js`, prefix `scale`). Tests: `tests/scale-rest-test.mjs`, `tests/unit/scale-weighing*.test.mjs`. Not tested on a real scale.
- **Device key (scale): own routes only:** `lib/util/device-routes.js` (`DEVICE_PATHS`) lists every route individually with exactly one method (POST only). Since scale stage 2: `/api/scale/recent`, `/api/scale/pending`, `/api/scale/<n>/book`, only with the switch `scale_level2` (off by default; without the switch 401 like any foreign route; `pending` is also open with `scale_rest`). A new route = an entry there + a test in `tests/scale-level2-test.mjs` (control check: the same key on another route or with another method is rejected) + `tests/unit/scale-level2.test.mjs`. Answers to the scale ≤ 1000 bytes, names ≤ 32 characters (`lib/scale/scale-level2.js`). Stage 2 actions with the switch off: 403 (action in the visible area `scale`).
- **Switched off = locked on the server:** `lib/core/feature-lock.js` assigns API areas (first path part) to their
  features (`LOCK_PER_AREA`); if none of the named features is on, the area answers with 404, checked in
  `lib/http/request-chain.js` (`lockSwitchedOff`) after the rights check, also for internal calls and the scale. `LOCK_PER_AREA` is the list of areas and their keys.
  Special cases: the preview image of `library` stays for print wishes, `parts` is on with `small_parts` or `spare_parts`,
  `power/stats` hangs on `power_meter` alone (the socket assignment also serves `dryer`, `emergency_stop` and `smoke_alarm`).
  Deliberately **not** locked: `export/*.csv` (the feature "export" means only "Alles als ZIP", everything as ZIP), `profiles` (no key),
  and areas that several features or the core need: `projects` (prints, quote, invoice, order board), `shopping`
  (order suggestion, bot, MCP, minimum stock), `prints` (basis of almost all pages), `costs`/`stats` (cost page,
  overview, annual list), `emptyspools` (also remaining weight and tare), `stockplus` (a different feature per subpath),
  `homeassistant` (also PV, smoke detector, power), `mail` and `ai` (several features), `printer`/`ams` (printer page). Modules with their own
  check (for example `lib/core/repair.js`, `lib/billing/receipt-archive.js`, `salesRoutes`) throw `HttpError(404, …)` themselves.
  New feature with its own API area: a line in `LOCK_PER_AREA` and a case in `tests/feature-lock-test.mjs`.
- **Ways past the pages:** bot commands, Telegram files and order mails, MCP tools, Home Assistant sensors and metrics do not go through the
  API areas above. They ask `lib/core/feature-needs.js`. A new bot command or MCP tool needs its row there (`[]` = always on), or
  `tests/unit/feature-needs.test.mjs` turns red. The same test asks for every Home Assistant sensor (`HA_NEEDS`, or `HA_ALWAYS` with the
  reason) and for every metric that is written with all features off (`METRICS_ALWAYS`).
- **Browser:** `lib/http/static.js` delivers the list as `/gen/features.js` (`FEATURE_LIST`, `sendFeatureScript`);
  `public/feature-switches.js` asks with `feat(key)` and hides pages from `routes` with `routeOff(name)`.
- `tools/check-features.mjs` finds queried keys that are missing from the list, and direct accesses to
  `ui.features` (runs before the package build).

### 5.7 Usage type and capability check

- **Setting `usage_type`** (`ich` | `freunde` | `verkauf`; in the app only the names "Nur für mich" (only for me), "Für Freunde und Bekannte" (for friends and acquaintances), "Ich verkaufe" (I sell)):
  *Einstellungen › Drucken für andere* (settings › printing for others; group `andere`, `public/usage-kind.js`) and the first question of the setup (`authWizardWireUsage` in
  `public/setup.js`, saves "Nur für mich" as soon as it opens). Levels of the concept: `ich` = 0, `freunde` = 1, `verkauf` = the scope so far (levels 2/3 follow).
- **Capability check** in `lib/core/features.js`: per feature `usage` (from which type on it is part of the default), `usageFree` (below that off, from there free:
  receipt archive; board and calendar belong to every type with `usage: 'ich'`), `titleSlim` (name without "Ich verkaufe": "Projekt-Tafel", "Kalender", "Kalkulation", "Stand-Link"; keys stay
  `auftraege`, `kalender`, `kalkulation`, `gaeste`). Three pure functions `usageDefaults`, `usageKindOf`, `usageDeviations` run
  **unchanged in the browser too**: `browserScript()` writes their source into `/gen/features.js` (so use arguments only; types in
  `tools/type-check/browser-globals.d.ts`). Server: `usageKindOut(settings)`; browser: `featUsageKind()`, `featSlim()`, `featTitle(key)`,
  `featDeviations()` (`public/feature-switches.js`).
- **The individual switches stay stored** (`ui.features`). `PUT settings { usage_type }` sets only their defaults (`usageKindCheck` in
  `lib/core/settings.js`, before a `ui` sent along). If a switch deviates, the selection shows "angepasst" (customised). `isOn` stays unchanged.
- **Existing users:** without a stored type, `usageKindOf` derives it (sales feature with `defaultOn: false` on → `verkauf`, otherwise friends feature
  on → `freunde`, otherwise `ich`); nothing is written, no switch changes.
- **Stepping down = run-out mode:** pages and buttons for creating disappear, data stays. `invoiceRoutes` (`lib/http/routes-sales.js`) keeps allowing GET when
  `invoicing` is off (read, PDF, XML); in the browser `#invoices?lesen=1` (link under printing for others, exception in `route()`).
  **Open invoices** (`invoiceMod.openInvoices()`: open, partly paid, overdue) stay operable, deliberately narrow (`runoutAllowed`): admins
  only, only `POST invoices/<open invoice>/payment` and `…/reminder` (payment, dunning), plus the GET routes of dunning as long as anything is open, even if
  `dunning` is off. Cancellation, credit note, undoing a payment and new invoices stay 404. `GET invoices/open` → `{ anzahl }` (count) for the hint
  "Du hast noch X offene Rechnungen" (you still have X open invoices; `usageOpenShow`); in the receipt window `invoiceReceiptDialog` then shows only "+ Zahlung eintragen" (add payment) and the dunning.
- **Slim interface** (`featSlim()`): `moreSlimMenu` (`public/more.js`) without "Buchhaltung" (accounting; sales features switched on by hand under
  "Weitere"), quote without margin/VAT/customer/offer text ("Kosten je Stück", cost per piece; values as hidden fields so nothing is lost), without the purpose
  "Verkauf" (sale) in the print form, without margin/VAT in the print cost settings and without the section "Aufbewahrung und Belegarchiv" (retention and receipt archive) as long as there are no
  invoices (concept 3.4), project dialog with "🤝 Für Freunde" (for friends;
  `public/friends.js`) instead of "💼 Verkauf"; the status link shows `PROGRESS` (open → printed → handed over, `progressFrom` in `lib/billing/sales.js`, from
  `projects.stage` + `projects.handover`).
- **New features** (all can be switched off under *Funktionen*, lock in `LOCK_PER_AREA`): `blick` (`GET blick`), `waskostet` (`waskostet`,
  `what-costs/options`, `what-costs/file`), `overhead_contributions` (generic CRUD, table `overhead_contributions`, old path `unkosten`, admin only: `ADMIN_ALWAYS`)
  (the key `wunschlink`, formerly "Einladungen für Freunde", has been removed since M9; stored switches are ignored), `fortschritt` (columns `projects.person`,
  `projects.handover`, step `addFriendsColumns` in `lib/db/schema.js`).
- **Guests from outside:** only through the gateway with HTTPS, see [section 5.8](#58-security-model-guests-only-through-the-gateway-access-from-outside).
- **Notifications without personal data** (finding M7): wishes from guests report only "Neuer Druckwunsch eingegangen – Einzelheiten in der App" (new print wish received, details in the app)
  Wishes entered in the app report the same way (`WISH_NOTICE` in `lib/printing/print-wishes.js`), an accepted invitation without a name, the virus finding only
  with the wish number. The emergency stop names no account (`lib/auth/security.js`). Messages go through Telegram, ntfy, mail and Home Assistant.
- **Backup:** `wish-photos/` is in the nightly package, media package, full backup and migration; `quarantine/` (guests' models, grows over the
  years) only in the media package, full backup and migration, not every night (`WISH_FOLDER`, `NIGHT_FOLDER` in `lib/core/package-info.js`).
- **Old wish link:** the app no longer reads the old wish-link table; `/w/…` answers 404, `/api/public/wish/…` no longer exists
  (401 like any API without login). No migration hint in the app (there were no
  installations at users yet). Wishes from it stay. The public status of a wish (`stand()`) was dropped: **a decision made for security**.
  The guest sees status, answer or follow-up question and the progress of the accepted project (`state` in `wishPublic`, `progressFrom`) only when signed in;
  "Als Projekt annehmen" (accept as project) sets no `public_token`. `/a/<key>` remains only for projects with the feature "guest_link".
- **Rights:** guests have no rights in the app; their wishes arrive through the gateway (`lib/gateway/gateway-wish-import.js`). Admin actions `POST wishes/<id>/projekt|rueckfrage`. "Nur ansehen" sees no photos.
- **Photo** (`lib/guests/wish-photo.js`): the browser shrinks and re-saves it (`wishPhotoDataUrl`); the server removes APP1–APP15/COM (JPEG) or
  eXIf/tEXt/zTXt/iTXt/tIME (PNG): `jpegWithoutMetadata`, `pngWithoutMetadata`; stored as `<data>/wish-photos/<wish>.jpg|png` (not in the nightly package).
- **Material help** (`lib/inventory/material-help.js`): `MATERIAL_HELP_DEFAULT` (one line per material type) and `USE_PURPOSES` (decoration → PLA, outdoors → ASA/PETG,
  robust → PETG, heat-resistant → ASA/ABS/PC, soft → TPU, "bitte beraten" (please advise)). The setting `material_help` overrides or adds (empty text = no line);
  `helpFor` first looks for the whole name, then the base type ("PLA Matte" → PLA). The wish stores `purpose` (purpose); the admin sees purpose and material.
  `wishOptions` returns per purpose `materialSelection`: `passend` (suitable; `fittingMaterials`, order of the recommendation), `andere` (others), `empfohlen` (recommended),
  `none_fitting` (none suitable). The gateway's guest page (`gateway/public/guest-new.js`) and the admin form "Wunsch eintragen" (enter a wish; `wishMaterialChoice` in
  `public/print-wishes.js`) show only what the server sorts this way: suitable ones on top, preselect the recommendation, the rest sits behind "andere Materialien zeigen" (show other materials);
  "bitte beraten" or nothing suitable in stock: all, nothing preselected.
- **Message history** (`lib/guests/wish-history.js`, table `wish_messages`: `wish_id`, `sender` 'guest'|'workshop', `text` ≤ 1000, `created_at`):
  `wishPublic` returns `messages` (oldest first; `name` = `wishes.user_name`, or `workshopName` = `biz_name`, empty "Werkstatt"; never the
  admin name). The workshop writes through `POST wishes/<id>/question` (open wish → `query`, otherwise the status stays; `answer` = last message) and
  the reason on rejection (`PUT … { answer }`), both from the field on the card (`wishWriteHtml`, no `prompt`); messages of guests arrive from the gateway (event `message_new`). `createWishHistory` in `lib/inventory/stock-workshop-tables.js` takes over `answer`/`guest_reply` once (only wishes
  without a history); `guest_reply` is no longer written. Deleting: `historyDelete` when the wish is deleted and in `guestDataRemove`.
- **Read state and "new"** (`lib/guests/wish-history.js`): columns `wishes.guest_read_until` / `workshop_read_until` = highest read `wish_messages.id`
  (`addWishReadState` in `lib/inventory/stock-workshop-tables.js`; on creation the existing history counts as read). `historyFrom(…, sicht)` sets per message
  `id` and `unread` (message of the other side above the read state), `wishPublic(wish, sicht)` adds `unread_messages`; guests do not get `workshop_read_until`
  (the gateway does not know the column). Setting goes through the existing route `PUT wishes/<id> { read_until: true | <message number> }` (`readSet`); written only when the state rises. It changes neither `status` nor
  `seen`/`guest_hint`/the red number. `messageSave` also advances the sender's read state (whoever writes has read). Browser: what counts as read is
  what was shown expanded (`wishReadReport` in `public/print-wishes.js`).
- **Expandable cards:** admin (`wishIsOpen`) for new ones or when the wish counts in the red number;
  otherwise closed (title, status, number, last message on one line). The choice per device is in `localStorage` (`store` with the key `wishOpen`); a click redraws only
  the card (`wishCardClick`). History: the last 3 plus all new ones, the rest behind "ältere anzeigen (n)" (show older; `wishHistoryVisible`).
- **Reloading the wish page (admin)** (`wishReload` in `public/print-wishes.js`, state `wishPage`): likewise every 30 s with the head line, only while
  `#wishes` is open and visible (`wishPageOpen`; `hashchange` stops, `visibilitychange` pauses or reloads at once), back-off up to 5 min, 401 →
  `apiSessionExpired`. The page is split into `#w-link` (invitations, stays), `#w-hint` and `#w-list` (`wishListDraw`). The red number always updates
  (`wishNumbersSet`); only changed cards are redrawn (`wishCardsUpdate`, the open/closed choice stays), the whole list only when wishes
  are added or removed or switch between "Offen" (open) and "Erledigt" (done). While typing (`wishBusy`: focus in the list, text in a
  message field) it only notes it and shows "Neue Nachricht von <Gast> – antippen zum Aktualisieren" (new message from <guest>, tap to refresh; `wishWaitingShow`). The read state follows only after the user acts.
- **Course of a wish** (`lib/guests/wish-guest.js`, `lib/guests/wish-state.js`): status `new` → (`query`) → `accepted` → `printed` → `collected`; also
  `changed` ("Geändert", changed): the guest edited the wish or wrote a message. The app has no guest accounts (M9), so guests do both only in the gateway:
  `PUT /api/wishes/<ref>` changes their own wish while the gateway has it as `received` or `query` (`GUEST_CHANGEABLE`, at most 30 changes per account and
  24 hours, 429, `gateway/lib/wishes.js`), `POST …/message` and `…/withdraw` are the other actions. The app fetches the events (`wish_changed`, `message_new`,
  `wish_withdrawn`) and takes them over (`lib/gateway/gateway-wish-import.js`). The app route `PUT wishes/<id>` is for the workshop only (status, answer,
  `seen`, read state). The message to the owner
  (`wishGuestMessage`) has neither name nor content and comes only once until the workshop handles the wish (`guest_hint` becomes NULL on every
  admin action). **Red number** `GET wishes/count` = `new` + `changed` (`wishUpdateBadge` in `public/print-wishes.js`, admin/workshop only; tab
  `#wish-badge` in `TOOLBAR_CHOICE`, left menu through `DEVICE_SIDE_BADGE` in `device.js`). "✓ Gesehen" (seen; `PUT wishes/<id> { seen: true }`,
  only for `changed`) sets `wishes.seen = 1`: the wish stays "Geändert" and open, but no longer counts (`openCount`); if the
  guest changes or answers again, `seen` becomes 0. Guests do not get `seen` and `guest_hint` (the gateway knows neither column); for them "Gesehen" changes nothing.
  **Queue:** `planned_prints.wish_id` (placeholder on acceptance, every plate of a sliced library file; older ones added later through `wishes.planned_id`).
  `queueRows` returns `wish: { id, link }` → `🔗 Link öffnen` (open link; http/https only, `rel="noopener noreferrer"`) and `📎 Druckdatei verknüpfen` (link print file;
  upload through `planned/upload` or an existing entry with a file → `POST wishes/<id>/printfile { planned_ids }`, admin/workshop only; the
  placeholder drops out, small parts move along). `reconcile()` (`lib/guests/wish-state.js`) when reading the wishes: all entries done (print finished → `queueDone`, or `✓ Gedruckt` (printed))
  → `printed`; accepted as a project: project finished → `printed`, handed over → `collected` (never back). `Gedruckt` on the wish and `Für Druckwunsch` (for print wish)
  when capturing a print (`pfWishFieldHtml`) tick off the open entries.
- **"Was kostet das?"** (what does it cost; `lib/core/what-costs.js`): pure functions `whatCostsCompute`, `roundFriendly`, `printerDefaults` (estimates `MODEL_DEFAULTS`
  when price or lifetime is missing on the printer or the power is still 150 W). Friendship price (`down_1`) = material only, rounded down. A slicer file is
  read through `slicerFileRead`: G-code (also binary) is streamed by `headAndEnd` (only the first 8 MB and the last 2 MB are kept, file up to 2 GB), 3MF whole up to
  100 MB (ZIP needs the directory at the end); then `parse3mf`/`parseGcode`.
- Tests: `tests/usage-kind-test.mjs`,
  unit tests `tests/unit/what-costs.test.mjs` (also usage type and photo metadata), `tests/unit/guest-deletion.test.mjs` (what remains on deletion,
  material help), `tests/wish-flow-test.mjs` (purpose → materials, follow-up question/answer/"Geändert", red number, someone else's wish, locked after
  acceptance, link file, done → printed, bulk protection, read state per side, someone else's wish, reading without bulk protection),
  `tests/unit/wish-flow.test.mjs` (suitable materials, allow list, status from project/queue, guest page in `node:vm`: expand/collapse,
  "new", last 3 + "older", read-state message, no redraw while typing; admin card).

### 5.8 Security model: guests only through the gateway, access from outside

Owner decision (M9): The app has no guests. Whoever wants guests runs the gateway (own process, own database, see [section 5.11](#511-guest-gateway-gateway)). This removes the former guest quarantine, the guest sessions, the brake per guest and the safeguard "guests from outside" in the app.

- **Inside/outside** as everywhere: `comesFromOutside(req)` (`lib/auth/outside.js`). `X-Forwarded-For` (last entry) and `X-Forwarded-Proto` count **only** when the connection comes directly from a trusted proxy (127.0.0.0/8, ::1, or entered under `Zugriff von außen › Reverse-Proxy` (access from outside › reverse proxy), home-network addresses only, changeable only from the home network). A sender from the internet cannot cheat its way "inside" with a header. The other direction counts from anybody: an internet address in the last `X-Forwarded-For` entry of an unregistered proxy makes the request external and is turned away with a page naming the missing entry (`viaUnknownProxy`). Home network = private addresses, 100.64/10 (VPN), own IPv6 /64.
- **Role `guest`** exists only as the shadow account of a gateway guest. `auth.allowed` lets it reach no route of the app, a session of this account is discarded, `POST|PUT users` with this role gives 400. Whoever checks something with the role writes a hard rejection, not an allow list.
- **Passwords:** app accounts need at least 8 characters (`MIN_PASSWORD_LENGTH` in `lib/auth/auth.js`); accounts that sign in from outside also need two-factor sign-in. The strict policy (`shared/password.js`, `passwordRules`: at least 12 characters, upper-case and lower-case letter, digit, special character, not the name or "layerholm", no sequence or repetition, no common word) applies to the guest accounts of the gateway only, which carries an identical copy. The gateway checks it on the server and sends the list of unmet rules to the guest page.
- **Deletion and privacy notice** (`lib/guests/guest-data.js`, `lib/guests/guest-workshop.js`): `guestDataRemove` deletes **all** wishes of the guest, accepted ones too, with history (`wish_messages`), photo, file, the copy in the library and open queue entries. A copy of a guest file in the share of the print files goes too, but only with identical content and only if no record that stays needs it (`lib/guests/share-copy.js`). Projects, finished prints, costs and spool consumption stay, but lose name, wish number, wish text and guest files. The privacy notice (`gateway/public/privacy-text.js`) and the account area (`gateway/public/guest.js`) describe exactly this (plus log 90 days, `lib/util/log.js` `KEEP_DAYS`, and backups until the retention period ends); whoever changes the deletion changes the text with it. `infoFrame` delivers the frame of the information; the gateway's privacy notice is built by `gateway/public/privacy-text.js`; workshop name `biz_name` and setting `guest_privacy_contact` (free text, one line, ≤ 300 characters, `Drucken für andere`).
- Tests: `tests/guest-only-gateway-test.mjs`, `tests/unit/passwords.test.mjs`, `tests/unit/guest-deletion.test.mjs` (what remains on deletion, privacy notice), `tests/unit/gateway-messages.test.mjs`.

#### Rights per area

Three roles (`admin`, `workshop`, `view`) and, on top, areas per account that the admin allows or removes in the user window. `lib/auth/rights.js` is the one place: `AREAS` (seven areas with their names), `PARTS` (first path part after `/api/` → area, `'own'` = the role alone decides) and `allowedByAreas`, which `auth.allowed` calls for every account that has areas of its own.

- **Writing:** every first path part needs a line in `PARTS`. An unknown part is refused for accounts with areas; `tests/unit/rights.test.mjs` turns red for a route without a line.
- **Reading:** only the areas `customers` and `prices` decide what can be read; `lib/core/view-visibility.js` takes names and amounts out of the answers. `public/view-gate.js` hides the matching controls, the server decides.
- **Limits:** a granted area gives what the role `workshop` may do there, never more. Admin-only actions stay with the admin.
- **Stored** in `users.rights` (`storedRights`, `withRights`). With a removed area the stored role is `view`, so a version without areas grants nothing more than reading. A role changed by such a version makes the stored areas void.

#### Passkeys

`lib/auth/passkeys.js` (routes `/api/auth/passkeys` and `/api/auth/passkey/…`), checks in `lib/auth/webauthn.js` with `node:crypto` only, browser side `public/passkeys.js`. Table `passkeys` holds public keys, never a secret. The password always stays.

- A challenge works once, for two minutes, for one purpose and one address. The address needs a name (no IP address) and https or `localhost`.
- User verification (PIN or fingerprint) is required, so a passkey stands for password and second factor. Sign-in runs through the same throttle and the same rule for access from outside as a password.
- At most 10 per account. A new password set by an admin, a reset of the second factor, deleting the account and `--reset-password` remove them. `pass_mark` voids a passkey when a version without passkeys changed the password.
- Tests: `tests/unit/webauthn.test.mjs`, `tests/passkey-test.mjs`, `tests/passkey-edge-test.mjs` (stand-in device `tests/passkey-device.mjs`).

#### Sign-in for AI assistants (`lib/auth/assistant-*.js`)

Feature `mcp_oauth` (under `mcp`, off by default): an assistant connects to `/mcp` with OAuth 2.1 instead of an API key. Only over https; from outside only when access from outside is on. Not tried with a real assistant.

| File | Task |
|---|---|
| `assistants.js` | puts the parts together; `tidy` ends connections after a change (feature off, role, password, account deleted) |
| `assistant-oauth.js` | without a session: metadata, registration (RFC 7591), start of an authorization, token route, who a token at `/mcp` is |
| `assistant-token.js` | token endpoint: code with PKCE, refresh token rotation; a secret shown twice ends the connection |
| `assistant-consent.js` | `/api/oauth/…` for a signed-in admin: consent page (`public/assistant-connect.js`), list and disconnect |
| `assistant-flows.js` | waiting requests (10 minutes) and codes (1 minute, one use), in memory only |
| `assistant-rules.js` | addresses, names, PKCE, limits; no database |
| `assistant-store.js` | tables `auth_assistant_clients`, `auth_assistant_grants`, `auth_assistant_spent`; secrets as SHA-256 only |

A connection belongs to one admin, has the scope `read` or `read write`, and acts like an API key (`api: true`, so never what a key may not do). Access tokens live 1 hour; a connection unused for 90 days ends. Test: `tests/unit/assistant-sign-in.test.mjs`.

### 5.9 Images and answers from remote devices (printer, camera, AI)

Review run 4 (M2/M3, A4-R2/R5). The check happens centrally behind the adapters and, with the owner's approval, in `lib/printers/adapters/`:
- `lib/util/image-signature.js`: `imageKind` (JPEG/PNG/WebP/GIF by file header), `cameraImageCheck` (≤ `MAX_CAMERA_IMAGE_BYTES` = 10 MB, otherwise an error with
  `NO_IMAGE_TEXT`). `snapshot()` in `lib/printers/bambu.js` checks every camera image (route `printer/snapshot`, photo at the end of a print, Telegram); the time-lapse checks in
  `extra-modules.js`. `printerSnapshot` sets `Content-Type` by signature, `nosniff`; preview and photo at the end of a print (`imageFileSend`) likewise.
  `gcodeThumb` accepts only real PNG (also from PrusaLink `refs.download`; the file is stored only as comment lines anyway).
- Adapters (`common.js`): `readWithLimit(r)` reads camera images only up to 10 MB (also `Content-Length` beforehand) instead of `arrayBuffer()`
  (Moonraker, OctoPrint, PrusaLink, Creality). `isOnPrinter(url, base)` (http(s) only, same host name, port does not matter; printer on loopback: exactly the origin including port): camera addresses of Moonraker/OctoPrint
  (shared through `cameraImageFromPrinter`) and PrusaLink `refs.download` only at the printer itself. `fetchFollowingRedirects` rejects redirects to another host; Creality camera
  with `redirect: 'error'`. Test: `tests/unit/printer-connections.test.mjs`.
- Extra camera (feature `extra_camera`, `lib/camera/extra-camera.js`): column `printers.camera_url` (until NAMES_VERSION 5 `kamera_url`), entered by an admin only (`cameraUrlCheck`: http(s), without
  `@`/`#`, ≤ 300 characters). `printerConfig` returns it only when the feature is on; `snapshotRaw` in `lib/printers/bambu.js` then takes it instead of the
  printer camera (`redirect: 'error'`, `readWithLimit`, then `cameraImageCheck`). The time-lapse also fetches its images through `snapshot(printerConfig(pid))`.
  Test: `tests/unit/camera.test.mjs`.
- `lib/ai/llm.js`: answer at most 2 MB (`answerText`, also `Content-Length` beforehand), `redirect: 'error'`, own messages instead of internal error texts.
- Filament from the print file: above `MAX_BOOK_GRAMS_PER_PRINT` (5 kg) `print-auto-booking.js` does not book automatically (`quantityImplausible`).
- Tests: `tests/camera-image-test.mjs` (fake Moonraker with an internal page, > 10 MB, PNG with a false declaration), `tests/unit/ai-connection.test.mjs`.

### 5.10 Guide: subject area → files, and which helper for what

**Where things are.** The server lies in `layerholm/lib/`, sorted into subject folders. The machine-readable map is `tools/module-map.json` (per folder title, purpose, files, interface). The test `tests/unit/module-map.test.mjs` compares it with the folders: a new file belongs in the map, otherwise the test is red. Files in `layerholm/lib/` never lie loose in the root folder. The request flow is in `layerholm/server.js` (`handleRequest`, `handleApiRequest` with the section header "API-Kette" (API chain)).

| Folder | Content | Interface (`layerholm/public/`) |
|---|---|---|
| `ai/` | AI: AI connection (Ollama and others), queue, assignment of receipt items, MCP access. | `purchase-receipt.js` |
| `auth/` | Login and keys: Login, roles, password rules, encryption, backup keys and security checks. | `auth-link.js`, `auth-ui.js`, `source-link.js`, `assistant-connect.js`, `https-settings.js`, `setup.js`, `passkeys.js` |
| `backup/` | Backup and migration: Backups (also at night, in the background), restoring, migration, offsite targets, network targets, virus scan, data export. | `backup.js`, `offsite.js`, `test-result.js` |
| `billing/` | Invoices and receipts: Invoices, dunning, purchase receipts, receipt archive with receipt reader, sales, money rules, legal texts, evaluations. | `invoice.js`, `reminder.js`, `sales.js`, `offer.js`, `purchase-receipt.js`, `receipt-archive.js`, `quote-photos.js`, `analysis.js`, `legal-texts.js`, `job-slip.js`, `job-slip-settings.js`, `piece-texts.js`, `review-picture.js` |
| `bot/` | Bot and assistant: Telegram bot and assistant with commands for stock and workshop. | – |
| `camera/` | Camera: Camera image, time-lapse, reasons for missing images, extra cameras. | – |
| `core/` | Core: Wiring of the modules, feature switches, settings, environment, maintenance, tidying up, texts and hints, package information. | `settings.js`, `feature-switches.js`, `view-gate.js`, `maintenance.js`, `terms.js`, `icons.js`, `help.js`, `search-words.js`, `settings-power.js`, `help-targets.js`, `quick-search.js` |
| `db/` | Database: Schema, table access and rules, recycle bin, delete list, storage space, WAL. | `storage.js` |
| `gateway/` | Guest gateway (app side): Connection of the app to the guest gateway: sync, accounts, wishes, files, rebuild, messages. | `gateway-guests.js`, `gateway-rebuild.js`, `gateway-catalog.js`, `gateway-pickup.js`, `gateway-emergency.js`, `gateway-reset.js` |
| `guests/` | Guests and print wishes: Guest data, print wishes and their course, friends, customer information. | `print-wishes.js`, `wish-day-load.js`, `wish-material.js`, `friends.js`, `uncollected.js` |
| `http/` | HTTP: Answers and errors, route table and routes, static files, public pages, internal API, limits; server start-up, security at the entrance and request chain (split of server.js). | – |
| `inventory/` | Stock and purchasing: Spools, varieties, AMS, drying, empty spools, goods receipt, purchasing, accessories, small parts, prices, filament and colour data. | `spool-colors.js`, `history-chart.js`, `vat.js`, `stock.js`, `stock-filters.js`, `color-mixer.js`, `purchase.js`, `color-alarms.js`, `goods-receipt.js`, `drying.js`, `empty-spools.js`, `ams.js`, `accessories.js`, `small-parts.js`, `product-places.js`, `product-stock.js`, `product-dialogs.js`, `market.js`, `product-assign.js`, `product-project.js`, `product-invoice.js`, `folds.js`, `spool-picker.js`, `project-pick.js`, `location-picker.js` |
| `labels/` | Labels: Labels, compartment labels, spool labels, NFC tags, preview. | `labels.js`, `label-printers.js`, `nfc.js` |
| `library/` | Model library: Models, lids, 3MF generation, library rules. | `library.js`, `library-3d.js`, `license-hint.js` |
| `mail/` | Email and notifications: Mail sending, notifications and notification types. | `mail.js` |
| `pdf/` | PDF and images: PDF output (receipt PDF), images, fonts (TTF). | – |
| `power/` | Power and Home Assistant: Outlets, power sources, photovoltaics, Home Assistant connection. | `power.js`, `homeassistant.js`, `pv.js`, `power-tariff.js`, `printer-sensors.js` |
| `printers/` | Printers: Adapters (Bambu, Klipper, OctoPrint, PrusaLink and others), state model, sending and controlling prints, certificates, nozzles, calibration. | `printer.js`, `printer-help.js`, `printer-ams-mini.js`, `printer-camera.js`, `nozzles.js`, `calibration.js`, `status-light.js`, `printer-notices.js`, `printer-sticker.js`, `printer-page.js`, `skip-objects.js` |
| `printing/` | Prints and jobs: Jobs, capturing and booking prints, queue, planned prints, print costs and statistics. | `prints.js`, `print-grams.js`, `print-archive.js`, `layer-preview.js`, `print-statistics.js`, `queue.js`, `queue-pin.js`, `batch-start.js`, `operator.js`, `start-notes.js`, `plate-share.js`, `costs.js`, `reprint.js`, `waste.js` |
| `profiles/` | Profiles: Print profiles (Cura, Prusa), Hueforge, basic shapes and patterns. | `profile.js` |
| `scale/` | Scale: Scale: connection, selection, measurement, levels. | `scale.js`, `scale-remaining.js`, `scale-kit.js`, `scale-wifi.js` |
| `util/` | Helpers: Small helpers: time and date, text, file names, QR, barcode, zip, XML/HTML reader, import and export, log. | `shop-orders.js` |
| `ha/` | Home Assistant add-on: Carries stored values of renamed add-on options over to the new names at the start of the add-on. | – |

The guest gateway is a separate program in `layerholm/gateway/` with `gateway/lib/`. The app side of the connection lies in `lib/gateway/`. Files that app and gateway both need lie in `layerholm/shared/` and stand byte-identical in `gateway/lib/` (`node layerholm/shared/sync-check.mjs`).

**Which helper do I use for …** (look here before building your own):

| Task | Server | Browser |
|---|---|---|
| Escape HTML | `escHtml` (`util.js`) | `esc` (`basics.js`) |
| Read an amount from input (money: "1.234,56", "1.234" = 1234) | `parseAmount`, `germanDecimal` (`util.js`), `readAmount` (`input-values.js`, workbench modules) | `inputValue` (`basics.js`), `formData` (`forms.js`) |
| Read a quantity or measure from input (comma → point only, never for money) | `readNumber`, `readText` (`input-values.js`) | – |
| Round / show money | `round2`, `formatEuro` (`util.js`) | `fmtEur`, `fmtNum` (`basics.js`) |
| Date | `today` (`util.js`), `nowIso` (`input-values.js`), `MS_PER_DAY` … (`time-units.js`) | `fmtDate`, `localIsoDate`, `today`, `fmtDateTime(iso, { withoutYear, ersatz })` (`basics.js`) |
| Show a size in bytes | – | `fmtBytes` (`basics.js`) |
| Read a file (logo, attachment) | – | `fileAsDataUrl` (`basics.js`) |
| Lock a button during a request | – | `withBusy(button, action, text?, { staysBlocked? })` (`basics.js`), instead of your own `disabled = true` (the test `input-fields` guards this); `text` null = leave the label (image buttons); `staysBlocked` (stays locked): locked after success until the view is redrawn or left, or for "✓" buttons that apply only once |
| Error text from an error | `errorText` (`util.js`) | `fail` (`basics.js`) |
| Save a setting | `settingSet`, `settingRawSet`, `settingInstruction` (`setting-save.js`; in the core also `core.setSettingValue`); never your own `INSERT INTO settings` (a test enforces this) | – |
| Is a feature on? | `isOn(settings, key)` (`features.js`), the one rule; `featOn` in the modules is only a short name for it with the module's settings | `feat` (`feature-switches.js`) |
| Load a row, otherwise 404 | `mustExist(value, 'Rolle nicht gefunden')` (`http-error.js`) | – |
| Compare secrets (password hash, key, signature) | `sameConstantTime(a, b)` (`util.js`); never `timingSafeEqual` directly (a test enforces this) | – |
| Send a message that must not disturb | `quietReport(notify, type, key, message)` (`util.js`) | – |
| Upload a file (stream with a limit) | `requestInFile(req, target, maxBytes, HttpError)` (`routes-helper.js`) | – |
| Calculate days | `addDays(ymd, days)`, `MS_PER_DAY` (`time-units.js`) | – |
| Output printed parts as 3MF / preview | `model3mf([{ name, parts }], { title })` (`model-3mf.js`), compartment holder directly `holder3mf` (`slot-holder.js`); `previewSvg(parts)` (`preview-svg.js`) | – |
| Build parts (cuboid, prism, partial ring, pixel runs) | `box`, `prismZ`, `sweep`, `orient`, `pixelRuns` (`basic-shapes.js`) | – |
| Show grams, limit a percentage, limit a number | `formatGramsText`, `percentLimited` (`util.js`), `clampInt(value, min, max, default)` (`routes-helper.js`) | – |
| Send an answer | in the core `reply` (`core-basics.js`); otherwise `send` (JSON, compressed), `sendSimplePage` (page without scripts), `sendRequestError` (`http-answer.js`) | `api` (`basics.js`) |
| Read a request body with a limit, pages, search | `readBody` (JSON ≤ 2 MB, `http-answer.js`), `readRawLimited`, `requireObjectBody`, `pageParams`, `pageOf`, `queryMatcher` (`routes-helper.js`) | `pagesPagedList`, `pagesWireSearch`, `pagesWireOnce` (`pages.js`) |
| Cache an expensive evaluation over a whole table | key = state of the database: `SELECT total_changes()` (every change of this connection) + `PRAGMA data_version` (changes of other connections); do not cache inside a transaction; pattern `archiveGroupsStorage` (`prints-archive.js`), `settingsView` (`settings.js`); no list of places that must discard | – |
| Weeks until a material must be dried again | `matWeeks(material, default)` (`drying-rules.js`) | `matWeeks` (from `/gen/rules.js`) |
| Answer with a file, image or CSV instead of JSON, admins only | `sendBuffer(res, head, content)`, `sendFileStream(res, head, file)`, `requireAdmin(req)` (`routes-helper.js`) | – |
| Limit data from outside (printer, AI) | `jsonLimited` (`json-limits.js`), `messageLimit` (`printer-state.js`), `readWithLimit` (`printers/adapters/common.js`) | – |
| Charge a spool | `spoolCharge`, `remainingSave` (`spool-booking.js`) | – |
| External programs (Python, Tesseract, ffmpeg) | `programCandidates`, `ffmpegStart` (`programs.js`) | – |
| Group, median | `groupBy`, `median` (`util.js`) | – |
| Form / window | – | `formOpenModal`, `formSubmitWire`, `formInputHtml` (`forms.js`) |
| Hints, undo | – | `toast`, `toastWithButton`, `undoToast`, `actionToast`, `formLoadFailed` (`basics.js`) |
| Download a file | `attachmentHeader` (`util.js`) | `saveBlob`, `downloadFile` (`basics.js`) |

The own page `order.html` and the gateway pages (`gateway/public/`) do **not** load the app helpers, so they have
small versions of their own (for example `orderEsc` in `order.js`); `tests/unit/html-masking.test.mjs` keeps their escaping equal to `esc`.

### 5.11 Guest gateway (`gateway/`)

State after review run 11: milestones M1 to M8 built, tested only with dummies and test processes.

**What it is.** A program of its own for guests, separate from the app: own process, own database `gateway.db`, two ports. Guests redeem
an invitation link, create an account and sign in. The app fetches events (every 20 s) and sends commands. The gateway **never** calls the
app and has no `fetch` in its server code. Off by default, in two places: `GATEWAY_ENABLED=1` is missing (the gateway ends with a message and
exit code 0), and the app feature `guest_gateway` is off.

**Built (M1, M2):** invitation, account, login with password and optional TOTP, sessions, login brake, change password, delete your own account (button with password confirmation and privacy notice on the guest pages),
log of security-relevant events (`lib/util/log.js`, one line per event to stdout), signed sync interface, account capsule in the app. **Built since:** wishes and messages (M3), files with scan (M4), packages, Docker, add-on, Windows and self-test (M5), migration (M6), backup, information, deletion, deadlines and rebuild (M7), pickup, appointment, photo and catalogue editor (M8), handbook chapter and alarm on outage (`lib/gateway/gateway-outage.js`). **Not built:** M9, the Windows Defender connection (E5) and the hardening SEC-4. **Tried on real systems:** installation, update, rollback and service on Debian 12 and 13 (Proxmox containers), there also a real ClamAV with the EICAR test file; the Windows setup in a Windows 11 test VM; Docker on Debian 12; the add-on in a Home Assistant test VM; the gateway from the internet with guests on phones (messages, links). **Not tried:** continuous operation on Windows, Ubuntu, Raspberry Pi, photos and files from guests on phones.
**New invitation link.** `POST /api/gateway/guests/<id>/link` (`lib/gateway/gateway-guest-renew.js`) applies only to `status = 'invited'`: an account comes into being only on redemption, and the redemption is the first login. The app sends `account_create_invitation` with `replace: true`. The gateway (`invitationsReplace` in `commands.js`) then blocks all unused invitations of the same `ext_id` (`active = 0`) and refuses with 409 if an account already exists. The limit uses `createReportThrottle`: 3 per guest and hour, 20 in total (429). Without `replace` the behaviour stays as before.

**Order of the messages (app and gateway).** Both sort a wish's history by the time a message was written, then by number. The app adds two optional fields to the workshop message in `POST /sync/state`: `written_at` (seconds on the clock of the gateway; the app adds the difference it saw in the last `/sync/events` answer, field `time`) and `after_id` (highest number of a guest message the app had when the workshop wrote). The gateway stores in `messages.created_at` the value of `written_at`, never later than now and never earlier than the messages up to `after_id` or earlier workshop messages. A guest message is never stored before the newest message of the wish (gateway clock set back). Without `written_at` (older app) the arrival time counts. An older gateway with protocol 11 rejects the unknown fields with 400; the app then sends the message again without them (one refused request per message until the gateway is updated). Permission to write, "answer expected" and "unread" go by the message number (arrival), not by the shown order: a message that reached the gateway before a question is no answer to it. The app converts the time of guest messages back to its own clock (`writtenAt` in `lib/gateway/gateway-wish-import.js`). No new schema and no new protocol number. Tests: `tests/gateway-message-order-test.mjs`, `tests/unit/gateway-message-order.test.mjs`, `tests/unit/wish-message-order.test.mjs`.

**Question/info after acceptance.** `wish_messages.art` and `nachrichten.art` know `question` (question) next to `change` (change). The app sets `question` only in the status `accepted`/`printed` and does not change the status there. `gateway-wish-send.js` repeats a message rejected by an older gateway once without `kind`. The gateway returns `answer_expected` (answer expected: last message from the workshop, kind `question`, status not closed).

**Wish printed: project to "fertig" (done).** `projectFinish` in `lib/guests/wish-state.js` lifts a project from `request`/`quote`/`print` to `finished`. It runs only at the transition of the wish to `printed` (comparison, `wishSave`, `commit` of the parts list, `toProject`), never as a permanent rule; otherwise a project set back by hand would jump again at once. The card shows `stand.reprint_open` as long as a reprint is open and the project is not set back. `projectFinish` remembers the stage before in `projects.stage_before_finish`; `projectReopen` puts the project back there when the wish is reset from `printed` to `accepted` (`wishSave`, `wishPlan`, parts list change without a reprint row). It only acts if the remembered stage is set (cleared by every change of `stage` through the generic update and by `projectHandOver`), the stage is still `finished`, and no invoice, payment, handover or closing hangs on the project.

**Managing guests (part A).** `lib/gateway/gateway-guests.js` sends commands to the gateway. Under More › "Gäste" (`public/gateway-guests.js`) the admin invites a guest: name, link validity (1 to 30 days), account expiry or permanent. For this the app creates a guest user (`users.role = 'guest'`, `permanent = 1`, random password that nobody ever knows) and sends `account_create_invitation` with `ext_id = users.id`. Through this `ext_id` every gateway account belongs to exactly one app guest; if the guest deletes their account in the gateway, `gateway-guest-delete.js` also tidies up their app data. The table `gateway_guests` (`user_id`, `status` invited/active/blocked, `invitation_until`, `expires_at`, `permanent`, `account_id`) holds state and deadlines; the real deadline applies in the gateway, the app deadlines for guest accounts stay out of it. Routes (admin only, `ADMIN_ALWAYS` and `API_NEVER` in `lib/auth/auth.js`; without the feature `guest_gateway` 404): `GET gateway/status`, `GET|POST gateway/guests`, `PUT gateway/guests/<userId>` with `action` = `block`, `release`, `extend`, `permanent`, `limit` (set a deadline), `DELETE gateway/guests/<userId>`. The gateway decides first: if it rejects a command, the app answers 502 and changes nothing; if it reports 0 affected accounts, the app answers 409. On an error, inviting rolls back the user and the row. If the gateway is not reachable, the result is 409 (no queue for commands). The setting `gateway_guest_address` (only `https://host[:port]`, no path) builds the finished link. **Access from outside:** `GET|PUT gateway/access` (admin only, `lib/gateway/gateway-access.js`) sets the settings `gateway_external` (0/1) and `gateway_protection` (`two_factor` or `strong_password`; never "none"). The keys are deliberately not in the list of general settings, so that nobody bypasses the confirmation. Body `{ choice: off|two_factor|strong_password, confirmed? }`; loosening without `confirmed: true` gives 400. `lib/gateway/gateway-settings.js` sends both fields with `settings_set` only if the setting is set (existing installations stay untouched), on every change and after every sync, and remembers the gateway's answer for display. Test: `tests/unit/gateway-access.test.mjs`. `accountEvent` (from `gateway-link.js`, option `atAccount`) sets the row to active on `account_created` and deletes it on `account_deleted`.

**State after review run 11 (managing guests, deletion, interface).**

- **One invitation path:** The admin invites guests only on the page `#guests` (`public/gateway-guests.js`); it is called just `Gäste` (guests) everywhere. The page has the tabs `Gäste`, `Fristen` (deadlines) and `Löschungen` (deletions) and (with `guest_gateway_catalog`) `Materialberatung` (material advice). Without a connected gateway it shows instead the guide per installation type (Linux `install.sh`, Windows setup task, Docker `GATEWAY_ENABLED`, add-on option `guest_gateway` (formerly `gast_pforte`)) and the hint that the gateway may also run internally only; the assistant asks `nur im Heimnetz` (only in the home network) or `auch von außen (HTTPS-Proxy)` (also from outside, HTTPS proxy).
- **Wish for a guest (switch `guest_gateway_wish_for`, default off).** The admin picks a guest in the dialog "Druckwunsch" (admins only, only with the gateway on). `lib/gateway/gateway-wish-for-guest.js` does not create the wish itself: it sends the command `wish_for_guest` (a photo first as a loose guest image through `PUT /sync/wish-image?ext_id=N`, English `/sync/wish-image`), the gateway creates the wish of the guest account through the same code as the guest form (`createWithin` in `gateway/lib/wishes.js`, same checks and limits, `request_id` makes a repeat idempotent) and marks it in `workshop_wishes` (no foreign key, no schema step). The app then takes the wish over through the normal import by `gateway_ref` (event `wish_new`, reconcile, rebuild), so there is one row per wish and never a duplicate. The guest page shows `entered_by_workshop`. An older gateway answers 400 "Unbekannter Befehl" or 404 on the path; the app says it is too old and creates nothing, also no wish for the admin.
- **Self-deletion (E1):** When a guest deletes their account in the gateway, `gateway-guest-delete.js` really deletes their app data (messages, links, photos, files, wishes not accepted; in accepted wishes only their name). It enters them in the delete list, deletes at most 3 guests per hour, knows only known guest accounts and writes event and deletion logs. Switch `gateway_guest_delete`. The guest texts in `gateway/public/privacy-text.js` and `gateway/public/guest.js` must match.
- **Expired accounts (E4):** When the gateway deletes an expired account, the app deletes its part through the same path.
- **Interface (E3):** petrol and sand, dark mode, appointment as the main item on the guest page.
- **Alarm on outage (bt11-4):** `lib/gateway/gateway-outage.js` (`createOutageChecker`, `startOutageAlarm`) reports once after 10 minutes without an answer and once more when it is back. Notification type `gateway` in `NOTIFY_TYPES` (`lib/mail/notifications.js`), switchable off individually; the message runs with the key `null`, because `markSentOnce` remembers keys forever and a second outage would otherwise stay silent. The call stands before `server.listen` in `server.js`.
- **Guest API names.** Every answer of the guest interface is English. A guest page sends `X-Guest-Dialect: en2`; the gateway no longer looks at it. Request bodies also accept the German names of before. The tables are in `gateway/legacy/aliases-p2.tsv` (routes, fields, cookie, header, file names; read by `route-aliases.js` and `guest-names.js`). Inside the gateway everything is English; `GUEST_NAMES` in `guest-names.js` lists the three keys that carry another name on the page than inside (`sender` is `by`, `follow_up` is `query`, `justification` is `rationale`), and `guestBody` translates a request body to the inner names. The pages are served with `Cache-Control: no-store` and there is no service worker.
- **Gateway files at a glance** (by task): wishes `wishes.js`, `wish-api.js`, `wish-input.js`, `wish-data.js`, `wish-states.js`, `wish-messages.js`, `wish-sync.js`; pickup and appointment `wish-pickup.js`, `wish-appointment.js`; photo `photo-api.js`, `photo-check.js`, `photo-sync.js`; log of addresses `ip-log.js`; tidying up `cleanup.js`, `files-cleanup.js`; information `info.js`; migration `migration.js`; self-test `self-test.js`. Counterparts in the app: `lib/gateway/gateway-*.js` (rebuild: `gateway-rebuild*.js`, deletion: `gateway-deletion-flow.js`, `gateway-wish-delete.js`, `gateway-guest-delete.js`).
- **Operation:** `install.sh` rolls both parts back when the new gateway fails (`update_shared_back`) and checks them too on `--rollback` (`gateway_schema_hint`). The Home Assistant copy of the app database (`ha-backup.db`) lies with mode 600 under the owner of the app; the gateway may not read it (`APP_DATABASES` in `gateway/lib/self-test.js`). clamd does not reload at the same time under about 3.5 GB of memory (`ConcurrentDatabaseReload no`).
- **Decisions from the rest of review run 11 (D1 to D15, 10 Dec 2026).** What each decision means for behaviour; the paragraphs name the place in the code where it is fixed.
  - **D1 Self-deletion:** From the 4th self-deletion per hour the case goes into a queue of the app and is processed in the next free hour. Nothing expires. The table is called `gateway_delete_pending` (`lib/gateway/gateway-guest-delete.js`, catch-up after every pickup). The guest text (`privacy-text.js`) may promise this. The limit of 3 per hour stays as protection against a taken-over gateway.
  - **D2 API keys:** Keys (`lib/auth/auth.js`, `API_NEVER`) may not send messages to gateway guests and may not delete wishes of gateway guests (403). Reading stays, without names.
  - **D3 HSTS and cookie:** `gateway/lib/guest-api.js` sends `Strict-Transport-Security: max-age=15552000` (180 days, without subdomains) and names the session cookie `__Host-<name>` only when the connection is HTTPS (directly with `GATEWAY_COOKIE_SECURE`, or through a trusted proxy with `X-Forwarded-Proto: https`). Both names are read, both are deleted on logout.
  - **D4 Inside and outside:** `gateway/lib/inner-networks.js`. `GATEWAY_INNER_NETWORKS` (addresses or networks with a prefix, separated by commas) and `GATEWAY_DOCKER` (1 or 0; `layerholm/docker-entrypoint.sh` and both Dockerfiles set 1, because under `--permission` the gateway cannot read `/.dockerenv`). Empty list: under Docker every guest is outside, otherwise the rule "private address = inside" applies. Filled list: only matches are inside, also outside Docker.
  - **D5 clamd strict:** If `GATEWAY_CLAMD` is set, `GATEWAY_CLAMD_STRICT` is on by default (`0` switches it off). The gateway rejects files over the clamd limit with a clear text; without clamd the app scans as before. `gateway/lib/self-test.js` reports the state as `clamd: aus | an | streng` (off | on | strict) in the answer to `/sync/events`.
  - **D6 Service hardened:** `install.sh`, section "Dienst einrichten" (set up the service). Test: `tests/unit/install-service.test.mjs`. Installation, update, rollback and the service ran on Debian 12 and 13 in Proxmox containers. Not tried there: `systemd-analyze security layerholm`, printers, camera, Samba.
  - **D7 Add-on option:** `printfiles_private` (private print folder; formerly `druckordner_privat`) in `homeassistant/layerholm/config.yaml` (off by default). The entrypoint reads it from `/data/options.json` and exports `PRINTFILES_PRIVATE=1`, so that `lib/printing/queue.js` does not set the intake back to 777.
  - **D8 Time zone:** The app sends its time zone (setting `time_zone`, else `TZ_DISPLAY`, else Europe/Berlin; `lib/core/time-zone.js`) with the settings; the gateway calculates deadlines and appointments in it (`gateway/lib/wish-states.js` and `wish-appointment.js`). If it is missing, Europe/Berlin applies.
  - **D9 Plain name in the event:** As soon as the app has acknowledged an event (`POST /sync/ack`, `gateway/lib/commands.js`), the gateway removes the plain name from it. The 30 days for acknowledged events stay, but without the name.
  - **D10:** delete list for M9, see the section "Löschliste für M9" (delete list for M9) below.
  - **D11 Status of new wishes:** The app always sets wishes that newly come from the gateway to `new` (`lib/gateway/gateway-wish-import.js`). The workshop determines the status.
  - **D12 Guest change too late:** After acceptance the guest view shows the app's version: `/sync/state` carries the field `edition` (version: `title`, `link`, `material`, `quantity`; `versionFrom` in `lib/gateway/gateway-wish-send.js`) for this, valid from **protocol 7** (gateway 0.7.0). If a change from the guest comes afterwards, the app does not take it over, the guest gets a message, and the admin sees the hint "zu spät" (too late) on the wish (`guest_hint = spaet`, `tooLate()` in `lib/gateway/gateway-wish-import.js`).
  - **D13 Account duration:** The account duration counts from redemption (`gateway/lib/accounts.js`, `accountCreate`), not from the invitation. The event `account_created` carries `expires_at`.
  - **D14 Password check:** `scrypt` runs asynchronously (`gateway/lib/password-hash.js`, `crypto.scrypt`). `password-gate.js` limits how many checks run at the same time. Logins are throttled per account (`throttle.js`, key per account, not one shared key).
  - **D15 Blocking:** If the gateway is not reachable, blocking and unblocking a guest goes into a queue of the app (table `gateway_block_pending`, `lib/gateway/gateway-lock.js`) and is caught up after every successful pickup. The guest list carries the field `block_pending` for this.
- **Version numbers:** `GATEWAY_VERSION` and `LOG` are in `layerholm/shared/protocol.js` (source) and are copied to `gateway/lib/protocol.js`. `gateway/package.json` carries the same number as `GATEWAY_VERSION`; the test `tests/unit/gateway-setup-files.test.mjs` checks both and the version table at the end of `protocol.js`. The rule for when `LOG` rises is also there.
- **Troubleshooting the gateway.** (1) `journalctl -u layerholm-gateway`, `docker logs` or the add-on log: one line per event, without names and texts; a wrong status at the guest can be followed through `state_set ref=… stand=… rev=…` and `state_rejected` (`gateway/lib/handler.js`, `stateLog`). (2) App: the app's event log for sync, deletions, alarm and every status sent (level info, `lib/gateway/gateway-wish-send.js`); rejected statuses are counted by the page `#guests` (`state_rejected` in `gateway/status`). (3) Page `#guests`: state, disconnection, protocol version. (4) Never change `gateway.db` by hand; if it is broken, put the file aside and rebuild in the app. (5) Message "unterschiedliche Versionen" (different versions): install both parts from the same package. (6) Guests see 403: check `GATEWAY_PROXY` and `GATEWAY_PROXY_ADDRESSES`.
- **Renew the key, rebuild:** procedure for operators in the handbook and in `layerholm/OPERATION.md` (guest gateway). The protocol rule itself is in `shared/protocol.js`.

**Wishes and messages (M3, protocol 2, schema 3).** The guest makes a wish in the gateway (wizard with question catalogue `shared/material-choice.js`, list, history, messages). The app fetches it through the events `wish_new`, `wish_changed`, `wish_withdrawn` and `message_new`: `lib/gateway/gateway-wishes.js` (main module), `lib/gateway/gateway-wish-import.js` (create and update) and `lib/gateway/gateway-wish-form.js` (strict validation of the gateway data, conversion of statuses, offer from stock) read `GET /sync/wish` and create a wish for the guest user (`users.id = ext_id`; if the user is missing, the wish is skipped and reported in the event log). New columns on `wishes`: `gateway_ref`, `gateway_rev`, `gateway_sent`, `gateway_msg_until`, `gateway_guest_msg_until` (the module creates them on first use). **The app is authoritative:** after every pickup (`toPass` in `gateway-start.js`) status (new/changed → received, printed → finished), parts (n of m from `planned_prints` with `wish_id`) and new workshop messages go to the gateway through `POST /sync/state`, only on change; repetitions have no effect (`app_msg_id` = `wish_messages.id`). The offer (material, colours of the spools, no quantities) goes out with `offer_set` when it changes. If the admin deletes a wish, `onDeleted` sends `wish_delete` (one attempt). The comparison (`reconcile`, after the capsules and at every rebuild) compares `GET /sync/reconcile` with the app: missing wishes come from the gateway, on a deviation the app's status wins, and wishes the gateway no longer knows lose their connection (they stay in the app). **One protocol version:** app and gateway speak protocol 11; the header must carry that number (rule and version table are in `shared/protocol.js`).A version with another protocol shows the version window; gateway and app should still be updated together, but the order does not matter. **Deleted stays deleted:** the number of a deleted wish is in the table `gateway_deleted` (`lib/gateway/gateway-wish-delete.js`): events and comparison do not create it again, `wish_delete` is repeated at every pickup until it works. **Lock against races:** every status of the app names `expected_rev` (last known revision, `lib/gateway/gateway-wish-send.js`); if the guest has changed something in the meantime, `/sync/state` answers 409, and the app first fetches the guest's status. A rejected row (400) goes into the log and does not hold up the others. Tests: `tests/unit/gateway-wishes-app.test.mjs`, `tests/gateway-m3-app-test.mjs` (app against a real gateway), gateway side `tests/gateway-m3-test.mjs`.

**Files (M4, protocol 3, schema 4).** Guests attach a 3MF or STL file to a wish. Off by default: the gateway needs `GATEWAY_FILES=1`, the app the feature `guest_gateway_files`.

- Gateway: `lib/file-api.js` accepts the upload (`POST /api/dateien`, then assignment to the wish), `lib/file-check.js` checks size, extension and file header, `lib/files.js` writes to a temp file and renames with `rename`. `lib/files-quota.js` counts in the table `quota` (quota: 3 uploads and 150 MB per guest and day, 50 MB per file, 500 MB space). `lib/clamd.js` scans at once through the clamd socket (INSTREAM, plain Node, no child process). Without `GATEWAY_CLAMD` there is no instant scan; with `GATEWAY_CLAMD_STRICT=1` the gateway refuses when clamd is not reachable. `lib/file-sync.js` serves the app (`GET /sync/files/<id>`, `POST /sync/files/<id>/result`). `lib/files-cleanup.js` deletes uploads that were never submitted after 24 hours, and files after the result.
- App: the event `file_ready` (file ready) lands in `gateway_files` (`lib/gateway/gateway-files.js`). In the next round the app fetches the file signed and size-limited, checks SHA-256, calls `wish-files.js › outGateway` (model check, quarantine, second scan) and reports `checked` (checked) or `rejected` (rejected) with a reason. After six failed attempts the file counts as rejected. `file_virus` (wire name; `file_virus` inside) writes an entry to the event log.
- Guest page: `public/guest-file.js` (file choice, progress, status "wird geprüft / geprüft / abgelehnt" (being checked / checked / rejected)). The gateway delivers the field `datei` in the wish view for this.
- Errors per file: an error with one file does not stop the others. Too large, invalid data and 4xx from the gateway (except 408/429) reject the file at once, with a reason for the guest. Gateway not reachable and 507 (app storage low) stop the round without counting; everything else counts as a failed attempt. `GATEWAY_FILE_MAX_MB` is capped at 60, the most the app loads.
- Status of the wish: `fromGateway` (`lib/guests/wish-files.js`) accepts files only for wishes in `new`, `changed`, `query` (like the app upload). For an accepted wish "rejected" comes back with a reason, and the app file stays untouched.
- Deadlines on the guest port: the short deadline (30 s) applies to every request, also to uploads, until login, readiness, quota and space are checked (`liftShortDeadlineOn`). If an upload fails before that, the gateway closes the connection after the answer; the unread body does not hold it open.
- Quota: what arrived is counted, also on an abort. Replaced files lose their bytes only after the wish is committed (`cleanOrphans`); on a rollback everything stays as it was, and `dateien-aufraeumen` clears the leftovers.
- Deletion by the guest while the app has already fetched the file but not yet reported: the gateway deletes its copy, the app's report gets 404 and counts as done. The app's file on the wish stays; the workshop decides there.
- SEC-12: the test `gateway-separation.test.mjs` allows `net.connect` only in `lib/clamd.js`; everywhere else outgoing network access stays forbidden.
- The tests run against `tests/clamd-stub.mjs` (clean, found, error, timeout, not reachable). A real ClamAV has only seen the EICAR test file (Debian containers).

**Files.**

| File | Content |
|---|---|
| `gateway/server.js` | entry point; the helper command `--create-key` creates `sync-key.json` (never overwrites) |
| `gateway/lib/config.js` | all `GATEWAY_*` settings, file `gateway.env`, defaults and limits |
| `lib/start.js`, `lib/handler.js` | start with two listeners; guest port (`/health`, `/api/auth/*`, `/api/public/invitation/*`, pages `/guest` (old address `/gast` as alias), `/e/<key>`) and internal port (`/health`, `/sync/*`). What is on one port does not exist on the other |
| `lib/guest-api.js`, `lib/accounts.js`, `lib/sessions.js`, `lib/throttle.js`, `lib/totp.js`, `lib/password.js` | guest side: account, login, session (token only as SHA-256 in the database), brake (memory only), two-factor, password rules |
| `lib/sync.js`, `lib/commands.js`, `lib/signature.js`, `lib/protocol.js`, `lib/keys.js` | app side of the interface: `GET /sync/events`, `POST /sync/ack`, `POST /sync/command` (every `command_id` takes effect only once), `GET /sync/accounts-capsule` (with `?view=state`: the live state without secrets, `lib/state-view.js`, compared by the app in `lib/gateway/gateway-state-check.js`; an older gateway ignores the query); requests are signed |
| `lib/db.js`, `lib/helpers.js`, `lib/http-helpers.js` | schema (`events`, `accounts`, `invitations`, `sessions`, `nonces`, `seen_commands`, `settings`, `heartbeat`), transaction, JSON answers with security headers |
| `gateway/public/` | `guest.html`/`guest.js`, `invitation.html`/`invitation.js`, `reset.html` (reset link, switch `guest_gateway_reset`, runs on `invitation.js`), `gateway.css`: own small pages without the app's helpers |
| `layerholm/lib/gateway/gateway-guests.js`, `layerholm/public/gateway-guests.js` | invite and manage guests (part A, see above); prefix `guestAdmin` in the browser |
| `layerholm/lib/gateway/gateway-client.js`, `gateway-link.js`, `gateway-start.js` | app side: signed requests and pickup, capsule (encrypted, key `gateway-capsule.key` in the data folder), start from `server.js` |

**Polish of the guest view (M8, schema 5; protocol and gateway after merging with M6: 5 / 0.5.0).** Two switches, both off by default: *Gast-Pforte: Abholung* (pickup; `guest_gateway_pickup`) and *Gast-Pforte: Katalog-Editor* (catalogue editor; `guest_gateway_catalog`). When they are off, `shouldSend()` in `gateway-wish-send.js` is byte for byte the old state, the routes answer 404, and appointments, hints and photos are neither sent nor taken over (control checks in `tests/unit/gateway-m8-app.test.mjs`).
- **Ready for pickup:** The app sets a tick (`wishes.ready_for_pickup`) and a hint of up to 200 characters. `stateWithPickup` turns `finished` plus the tick into the status `ready_for_pickup`. The gateway shows status, hint and only the day (`ready_day`). Code: `lib/gateway/gateway-pickup.js`, routes in `lib/gateway/gateway-pickup-routes.js` (`PUT /api/gateway/wish/<id>/pickup`, admin only, 409 before "gedruckt").
- **Appointment:** The workshop proposes or confirms the guest's proposal, the guest proposes or agrees (`POST /api/wishes/<ref>/appointment` and `…/accept` in the gateway, event `appointment_guest`). Both raise `rev`. The app takes over the appointment only if `rev > gateway_rev` and `rev > app_rev` hold (`guestChange` in `gateway-wish-import.js`) and reports it with `notify('appointment')`. The app writes with `expected_rev`; a race gives 409. No calendar service. A decision counts for what was shown: `…/accept` sends `day` and `time`, the app sends `appointment_seen` with every appointment decision (confirm requires it), and a mismatch gives 409 without any change. The app first fetches the wish from the gateway. A guest page from before the update sends nothing and is asked to reload. Wish decisions carry `seen_mark` (`lib/guests/wish-seen.js`), parts changes `parts_mark`; both are optional. None of this changes the line between app and gateway.
- **Photo of the finished print:** The owner uploads it in the app (`PUT …/photo`, data URL). `createPhotoStorage` stores `<id>-done.jpg|png` in `wish-photos`, `gateway-photo-send.js` sends the bytes signed (`PUT /sync/photo?ref=`) and remembers the check value in `finished_photo_sent`. The gateway (`photo-check.js`) rewrites JPEG and PNG (segment and block list, image data only, no EXIF, no SVG, size and dimensions limited), delivers it with the right type, `nosniff`, `no-store` and sandbox CSP only to the owner of the wish. It disappears with the wish (E9, `photoRemove`, `wish_delete`, delete account). A rejection (400) goes into the log and is not repeated.
- **Catalogue editor (E12):** app setting `gateway_catalog` (JSON; the app raises `version` on every save). The area *Fragenkatalog der Pforte* (question catalogue of the gateway) in the settings (`public/gateway-catalog.js`) with a preview; routes `GET/PUT/DELETE /api/gateway/catalog` and `POST …/preview`. `catalogSend()` sends it with the command `catalog_set` only on change and after every sync. The gateway checks it again with the same `catalogCheck` (`shared/material-choice.js`) and stores it in its table `settings` under `catalog`. The wish keeps the version with which it came into being. App preview and gateway calculate alike (test `App und Pforte rechnen mit demselben Katalog gleich`, "app and gateway calculate the same with the same catalogue").
- **Features in the gateway:** The gateway does not know the app's switches itself. The app reports them with the command `features_set` (`pickup`, `catalog`; `lib/gateway/gateway-features.js`, on change and after every sync). Without a report, off applies. Pickup off: appointment card, hint and photo are missing in the guest view, `appointment`, `zusage` and `foto` answer 404, and when switched off the gateway clears hint, appointment and photos (rev stays). On switching on, the app sends all statuses and photos again. Catalogue off: the default catalogue applies, the one sent stays stored.
- **Error paths:** A photo error (network, 5xx) does not hold up status and messages. If the gateway rejects a photo (400), the app notes `rejected:<check value>` and shows the owner a hint. The appointment check is equally strict in app and gateway (`realTag`). If the guest changes the appointment while a change by the owner has not yet been sent, the guest wins, and the owner gets the message `appointment_conflict`. Every parser error in `photo-check.js` is a `PhotoError` (400); unpacked, at most 64 MB are allowed.
- **Assumptions:** The comparison row knows neither hint nor appointment nor photo. After a rebuild of the gateway the app therefore compares only status and parts; the photo marker is reset, hint and appointment go out again only on the next change. If you switch the catalogue off, the last one sent stays in the gateway.

**Photos of the guests (protocol 3, tables `guest_images` and `wish_images`).** Guests attach photos to a wish and to messages. Off by default: the app needs the feature `guest_gateway_photos` (it reports the field `guest_images` to the gateway through `features_set`, setting `feature_images`), and the gateway needs a reachable clamd (`GATEWAY_CLAMD`) or the explicit waiver `GATEWAY_IMAGE_SCAN=0`.

- Gateway: `lib/image-api.js` (`POST /api/images`, `GET` and `DELETE /api/images/<id>`, own photos only), `lib/images.js` (acceptance, scan, storage as BLOB in `guest_images`, attaching inside the transaction of wish and message, `/sync/images/<id>` for the app), `lib/image-clean.js` (rewrites JPEG, PNG and WebP: without EXIF, GPS, XMP, IPTC, colour profile, comments and attachment; checks structure, pixel limits 6000 px and 24 MP and, for PNG, the length after unpacking; no decoder). The JPEG orientation stays as a 34-byte EXIF with only the Orientation tag; for PNG and WebP it is dropped. The raw image is scanned, the cleaned one stored. Without a scanner: 503; on a find: 422 and event `file_virus`. Loose photos are deleted by `cleanup.js` after 24 hours; with wish, message and account they fall by cascade.
- App: `lib/gateway/gateway-images.js` notes the photos from the wish list and fetches them (4 per round, 8 attempts), `lib/guests/wish-images.js` checks size, SHA-256 and type from the magic bytes (the app does not clean again) and delivers with `nosniff`, a fixed file name, `sandbox` CSP and `no-store` through `GET /api/wishes/<id>/image?n=`. The role "Nur ansehen" does not get the route. Information (`guest_images`) and deletion run together with the guest and the wish.
- Limits: The rebuild of the gateway does not send photos back. HEIC and AVIF are rejected by the gateway with a message of their own (cannot be read cleanly without a decoder). Not tested against a real clamd, only against the tests' fake clamd.

**Variables for photos:** `GATEWAY_IMAGE_MAX_MB` (6, 1 to 25), `GATEWAY_IMAGES_PER_WISH` (6, 1 to 20, photos in messages count too), `GATEWAY_IMAGE_SCAN` (on; `0`, `off`, `false`, `nein` or `aus` explicitly switches the virus check off).

**Variables for files (M4):** `GATEWAY_FILES` (off), `GATEWAY_FILE_MAX_MB` (50, at most 60), `GATEWAY_FILES_SPACE_MB` (500), `GATEWAY_FILE_DAY_MB` (150), `GATEWAY_FILE_UPLOADS_PER_DAY` (3), `GATEWAY_FILE_APP_SILENT_HOURS` (48: when the app does not pick up, the gateway refuses uploads), `GATEWAY_CLAMD` (`unix:/run/clamav/clamd.ctl` or `tcp:<IP>:<port>`, empty = no instant scan), `GATEWAY_CLAMD_STRICT` (off).

### Guiding the guests, pass 3 (review run 11)

- **Restoring.** `GATEWAY_TABLES` in `lib/db/trash.js` stay with `accessesKeep`. `createDeleteList({ protokoll })` writes `art: 'zurueckgespielt'` (restored).
- **Journal.** `lib/db/wal-clear.js` (app), `walClear` in `gateway/lib/helpers.js` (gateway).
- **Rebuild and s3-4.** A deletion event that stood only in the lost gateway database cannot be rescued. `liste()` of the deletion flow contains the waiting self-deletions and protects these guests.
- **Information for the guest.** `gateway/lib/info-guest.js`; time keys in `TIME_KEY`, renames in `RENAME`.
- **Hints.** New counter `throttle_account` (gateway `hints.js`, app `gateway-client.js`, `gateway-start.js`).

### Rebuild, information and deletion flow of the guest gateway (M7)

- **Protocol 6.** `LOG` is in `layerholm/shared/protocol.js` and `gateway/lib/protocol.js` (compared by `sync-check.mjs`). New: `POST /sync/rebuild-accounts` (create only, never overwrite), `GET /sync/info/<id>` (16-hex account ID or `ext-<number>`, without hashes and secrets). `settings_set` takes `protection` and `from_outside` as optional; `account_delete` returns counters and also deletes the IP entries.
- **Protocol 8 (gateway 0.8.0, M9).** The routes `/sync/umzug-*` are dropped; the rebuild uses `/sync/rebuild-accounts` and `/sync/rebuild-wishes`. Always update gateway and app together.
- **Protocol 7 (gateway 0.7.0).** New is only the optional field `edition` in `/sync/state` (see D12). Gateway and app must be updated to 7 together; a partial update shows the version window (`reason: protocol`). In addition `/sync/events` returns the field `hints` (counters) and the self-test the field `clamd`.
- **Scale:** `GET scale/log?limit=N` (whole number from 1 to 500, otherwise 20, `lib/scale/scale-measurement.js`); "Alle anzeigen" (show all) in the settings calls `limit=500`.
- **Rebuild:** `lib/gateway/gateway-rebuild.js` (flow, note in `gateway-rebuild.pending`, detection of a new database through `gateway_db_id`) and `lib/gateway/gateway-rebuild-steps.js` (steps: catch up deleted ones, accounts from the capsules, invitations, wishes). Order: delete list first, then accounts, then wishes (higher `rev` wins), last `features_set` and catalogue. Guests without a capsule come from the app data (`gateway_guests` and shadow account). Routes `GET/POST gateway/rebuild` (POST needs `{confirmed:true}`). Switch `gateway_rebuild_auto`.
- **Follow-up D2:** `withStateOfApp` (`lib/gateway/gateway-rebuild-steps.js`) puts status, expiry and permanent from `gateway_guests` into the capsule; on block, release, extension and permanent the gateway writes an event `account_changed`. The version in `/sync/state` also carries `colors`, `note`, `purpose`, `wanted_by` (optional; missing = untouched, `null` = delete). The protocol stays 7, an older gateway rejects the new fields with 400. Guest information: `GET /api/auth/data-info` (gateway, signed in only). Login: 401 with `error_code` `locked` or `expired`, only after the correct password.
- **Information:** `gateway/lib/info.js` delivers the gateway's part, `lib/gateway/gateway-info.js` fetches it, merges the places per kind of data (`placesFrom`) and remembers cases without a connection (`gateway_inquiry_open`), which are caught up after the next round.
- **Deletion flow:** `lib/gateway/gateway-deletion-flow.js`. Tables `gateway_deletion` (queue) and `gateway_deletion_log`. A guest with a waiting deletion has `gateway_guests.status = deleting`, no sessions and `blocked_at`. The delete list is written before the app data is deleted. Switch `gateway_delete_queue`.
- **Deletion deadlines:** `lib/gateway/gateway-settings.js` maps `delete_days`, `ip_days`, `app_delete` (plus workshop name and contact) and sends only on change. Control panel in `public/gateway-rebuild.js` (prefix `rebuild`).
- **Backup:** The gateway folder is not in the package; in the add-on it is under `backup_exclude`. The capsules (`gateway-capsules.json`, `gateway-capsule.key`) stay in the backup, because the rebuild needs them.
- **Tests:** `tests/unit/gateway-data-export.test.mjs`, `tests/unit/gateway-setup-files.test.mjs` (the former process script with 100 guests and wishes no longer exists). The control check against the state before M7 is red.

### Removal in M9: guests only through the gateway

M9 removed the old app guest path and the migration. Guests exist only as gateway guests: a **shadow account** in `users` (role `guest`, password without a usable check value) plus a row in `gateway_guests`. They never sign in to the app (`lib/auth/auth.js` discards a session of this account, the routes for role `guest` are `false` everywhere). The user management knows only `admin`, `workshop`, `view`; `POST users` and `PUT users` with role `guest` give 400, shadow accounts do not appear in the list and can be neither changed nor deleted there (404).

- **Removed:** guest login, guest page (`/gast`, `guest.js`), invitations of the app (the file invitations.js, table `einladungen`, `/e/<key>`, `/api/public/einladung/…`), guest quarantine, the file gast-zugang.js, deadlines of the app (`gastKontenPflegen`, `gast_sperre_tage`, `gast_loesch_tage`), the app setting "Gäste von außen" (guests from outside), the migration (the files pforte-umzug*, routes `pforte/umzug`, tables `pforte_umzug_*`, `gast_ort`, routes `/sync/umzug-*` of the gateway) including the way back, and the feature `wunschlink`.
- **Migration** (`lib/guests/app-guests-remove.js`, at start and after restoring, idempotent): `appGuestsRemove` deletes accounts with role `guest` without a row in `gateway_guests`, including data (like self-deletion: wishes not accepted are gone, in accepted ones "gelöschter Gast" remains), enters them in the delete list and deletion log and creates once the admin message "N alte App-Gäste und M offene Wünsche entfernt; angenommene Wünsche bleiben ohne Namen. Gäste laufen jetzt über die Pforte." (N old app guests and M open wishes removed; accepted wishes stay without a name; guests now run through the gateway). After restoring, `guestAgain` also deletes without a row in `users` (the name then comes from `wishes.user_name`, m9p-1). `migrationLeftoversRemove` rescues the wish numbers from `pforte_umzug_wunsch` into `gateway_wish_ref` and clears the old tables and settings.
- **Stays:** `lib/gateway/gateway-rebuild*.js` with the table `gateway_wish_ref` (rebuild the gateway), the routes `/sync/rebuild-accounts` and `/sync/rebuild-wishes`, `guest-data.js` (what drops out when a guest is deleted), `wish-guest.js` (shared wish fields), `guest-info.js` (information for guests).
- **Protocol 8 (gateway 0.8.0).** The routes `/sync/umzug-*` are dropped, `/sync/rebuild-wishes` replaces `/sync/umzug-wuensche`. A gateway 0.7.0 does not know the new route, so the number rises and gateway and app must be updated together (partial update: version window, the app picks up nothing).
- **Tests:** `tests/guest-only-gateway-test.mjs` (role `guest`: 400, shadow account invisible and without access, old routes 404, a page without a gateway explains the installation paths), `tests/unit/customer-privacy.test.mjs` (migration), `tests/guest-wish-deleted-test.mjs`. The e2e tests build gateway guests with `guestCreate` from `tests/helpers.mjs`.

### Data breach: security messages and emergency lock (protocol 9, gateway 0.9.0)

- **Protocol 9 (gateway 0.9.0).** New: command `emergency_lock { on: boolean }`, in the answer of `/sync/events` the fields `integrity` (check value of the program files or `null`) and `emergency` (lock is on), and two new hint counters `virus` and `heavy_fetch`. A gateway 0.8.0 does not know the command and reports no check value, so the number rises. Update gateway and app together.
- **Notification type `gateway_security`** (`lib/mail/notifications.js`, on by default, urgent: quiet hours and ntfy priority 4 do not apply; in addition by email like every notification). `lib/gateway/gateway-security.js` hangs on the pickup as `reportAnswer` (`gateway-client.js`, `gateway-start.js`). Rules: at most one message per hour per type, the first value after a restart is only the baseline, a falling counter (change of day; the gateway sums today and yesterday) resets, text without names, addresses and contents.
- **Thresholds.** `throttle`, `throttle_account`, `virus`, `scan_error`: every rise since the last pickup. `heavy_fetch` (many fetches): more than 600 reading fetches of one account in a fixed hour (`gateway/lib/heavy-fetch.js`). An open page asks every 30 seconds (120 per hour); only a script reaches 600. Limit: an account with little content stays under the threshold even with constant fetching. The counter lives in memory only.
- **Home network unknown.** The answer of the gateway to the app carries `home_network_unknown: true` when it runs under Docker without `GATEWAY_INNER_NETWORKS`: every guest counts as outside there. The app shows that on the guests page and in the setup wizard. A gateway without the field behaves as before; no new protocol number. For the same reason it rewords the refusal "only in the home network" there. In the Home Assistant add-on the option `guest_proxy` (single IP addresses, `172.30.32.1` refused) makes `docker-entrypoint.sh` set `GATEWAY_PROXY`, `GATEWAY_PROXY_ADDRESSES` and `GATEWAY_COOKIE_SECURE`. A request with forwarding headers from an unregistered home or container address writes one hint line per address.
- **Check value.** `gateway/lib/integrity.js`: SHA-256 over `server.js`, `lib/**`, `public/**`, `legacy/**`, at start and then at most hourly. It goes out as `integrity_full`; `integrity` still carries the value without `legacy/` for an app from before that change. The app remembers the value per gateway version in `alert_state` (key `gateway_integrity`, at most 10 entries, `integrity_full` under `<version>+legacy`). New key: baseline, so updating an older gateway reports nothing. A different value under the same key: message. Limit: a gateway that lies itself also reports the wrong value.
- **Lock.** Gateway: `gateway/lib/emergency.js` (setting `emergency_lock` in `settings`, survives restarts). On locking: delete all sessions, set unused invitations to `active = 0`, set `from_outside` to 0. As long as it stands, `lib/guest-api.js` answers 503 "Vorübergehend geschlossen" (temporarily closed; pages: `public/closed.html`; only `/api/auth/info` and `/api/auth/logout` stay open), also from the home network. Lifting only takes the lock back.
- **Lock in the app.** `lib/gateway/gateway-emergency.js`, route `GET/POST gateway/emergency` (admin only, feature `guest_gateway`, POST needs `{ locked: true|false, confirmed: true }`). The wish is in `settings` (`gateway_emergency`, `gateway_emergency_open`, `gateway_emergency_since`). After every pickup `catchUpEmergency()` compares the wish with the gateway's `emergency` and sends again. If the gateway reports a lock that the app does not know, the app adopts it. The app never opens the gateway by itself. Inviting is 409 during a lock. Operation: `public/gateway-emergency.js` (area `Notfall: Datenpanne` (emergency: data breach) on the page `Gäste`, text template for guests with a copy button).
- **Tests:** `tests/unit/gateway-security.test.mjs` (reporter, many fetches, check value), `tests/unit/gateway-emergency.test.mjs` (the app's lock with dummies), `tests/gateway-emergency-test.mjs` (real gateway: command, signature, sessions, invitations, restart, lifting), `tests/gateway-emergency-app-test.mjs` (app against a real gateway, rights, restart of the app). Tested only against dummies and a local gateway, not with a real router or Proxmox.

### Sync protocol: one dialect

- **Only protocol 11.** App and gateway speak English names and values. Protocols 9 and 10 (German names or German words on the wire) belonged to versions from before the beta and are gone. A signed request with another protocol number gets the 401 reason `protocol`, which the app reports as a version mismatch. A German path gets a 404 whose text tells the user to update the app. The app reads the 404 of a gateway from before the beta as a version mismatch too (its body carries a German key).
- **Constants and signature.** `PROTOCOL_LATEST` and `HEADERS` are in `shared/protocol.js`; the signature covers method, path with query, time, nonce and the hash of the body (`shared/signature.js`).
- **The old words stay as data.** `shared/sync-names.js` with `shared/legacy/wire9.tsv` is still read for stored values of the app, for the database steps of the gateway (also the way back to an older version) and for old guest pages.
- **Tests:** `tests/sync-versions-legacy-test.mjs` runs the whole flow with this app against the gateway of v2026.12.29 and the other way round, both as real processes (`tests/sync-scenario.mjs`).

### Installation of the guest gateway (M5)

- **Package:** `tools/package-contents.mjs` holds the gateway list (`GATEWAY_FILES`, `GATEWAY_FOLDER`). `packageCopy` puts it under `gateway/` in every target. The archive is owned by root.
- **Linux:** `layerholm/install.sh`, section "Gast-Pforte (M5)". Test: `tests/unit/install-gateway.test.mjs` (functions from the script with dummies, key and self-test real). Switches: `NO_GATEWAY`, `WITH_GATEWAY`, `WITH_CLAMD`. `gateway.env` is created only if it is missing.
- **Docker/add-on:** `layerholm/docker-entrypoint.sh`, section "Gast-Pforte (M5)". `GATEWAY_ENABLED`, `GATEWAY_ONLY`, add-on option `guest_gateway` (formerly `gast_pforte`) (from `/data/options.json`).
- **Windows:** `tools/windows/layerholm.iss`, task `pforte`, section "Gast-Pforte (M5)" in `[Code]`. Test: `tests/unit/windows-gateway.test.mjs` (source only). The service steps (virtual account, icacls, deny in the data folder, `--permission`) were replayed on 9 Dec 2026 on the Windows test machine without ISCC.
- **Links in the gateway folder (security):** The folder belongs to the gateway user, a taken-over gateway could place links there against root (`gateway.env` → `/etc/passwd`). `install.sh` stops the gateway, removes links (`gateway_folder_backup`), creates `gateway.env` only with `set -C` (never over an existing file), uses `chown -h` and copies the key only from an ordinary file. `gateway-https.sh` writes on a copy and replaces it with `mv`. The entrypoint reads the key only without a link and, on an error, only does not start the gateway; the app keeps running. Tests: `install-gateway`, `docker-entrypoint`.
- **Print files folder in the container:** prints, queue and library are 777, so that Samba and the HA share can write. The user `gateway` can write there too. The gateway's self-test checks only the data folder, so the entrypoint warns in the log (`gateway_printfiles_warning`). Whoever lets only the app write there sets `PRINTFILES_PRIVATE=1` (770, all print folders, with or without gateway; the app keeps the queue and library inbox at that mode). A clean lock by group would only work with fixed groups for Samba, which we do not know.
- **Windows rights:** The deny for `NT SERVICE\LayerholmGateway` lies on the data folder and additionally directly on `library` (there is a direct allow for users there, which beats an inherited deny). A gateway folder created in advance is not adopted: files with a foreign owner or as a link are deleted, ownership and rights are set again recursively.
- **Update window:** `checkRequest` checks the protocol version only after the signature. The 401 answer then names `reason: 'protocol'`, the app recognises it (`versionWindow`) and counts no error.
- **Self-test:** `gateway/lib/self-test.js`, helper command `server.js --check-separation` (check separation; exit code 3 if app data is readable), `GATEWAY_APP_DATA` names the folders to check; "ok" only if every listed folder was there and blocked. `install.sh` keeps the current data folder in the list. The gateway reports the result in `/sync/events`.
- **HTTPS:** `gateway/gateway-https.sh` (Caddy, `--dry-run`; `--trocken` still applies). Test in the Linux install test.

**Gateway variables** (defaults in `config.js`): `GATEWAY_ENABLED` (off), `GATEWAY_DATA_DIR` (`gateway/data`), `GATEWAY_PORT` 3100 and `GATEWAY_HOST` `0.0.0.0` (guests), `GATEWAY_SYNC_PORT` 3101 and `GATEWAY_SYNC_HOST` `127.0.0.1` (for the app only), `GATEWAY_WINDOW_SEC` 120 (time window of the signature), `GATEWAY_MAX_BODY` 65536, `GATEWAY_EVENT_PAGE` 100, `GATEWAY_PROXY`, `GATEWAY_PROXY_ADDRESSES`, `GATEWAY_COOKIE_SECURE`, `GATEWAY_ALLOW_HTTP_FROM_OUTSIDE` and `GATEWAY_BROKEN_DB_ASIDE` (see below).

**HTTPS and proxy.** The gateway enforces HTTPS for requests from outside itself (`herkunft()` and `guest-api.js`): if a request comes from a
non-private address or with `X-Forwarded-For` but not encrypted, it answers every path under `/api/` with 403
(`HTTPS_NEEDED`), except `/api/auth/state`, `/api/auth/logout` and `/api/auth/info`. A request counts as encrypted only if it comes from a
**registered proxy** and carries `X-Forwarded-Proto: https`. For this:

- `GATEWAY_PROXY=1` switches on trust in `X-Forwarded-For` and `-Proto`. Without the variable these headers count as an attempt to deceive.
- `GATEWAY_PROXY_ADDRESSES` is the list of proxies (IP addresses, separated by commas, at most 16). Default: `127.0.0.1` and `::1`, that is a
  proxy **on the same device**. If the proxy runs on another device (NAS, Nginx Proxy Manager, Docker network), its address must be listed
  here. Otherwise all guests from outside get 403, although they use https.
- `GATEWAY_COOKIE_SECURE=1` always sets `Secure` on the session cookie (otherwise only for a request recognised as encrypted).
- `GATEWAY_ALLOW_HTTP_FROM_OUTSIDE=1` switches off the HTTPS requirement. Only for tests and for a network that you secured yourself (VPN);
  otherwise password and cookie travel in plain text.
- `GATEWAY_CAPSULE_KEY_FILE` (app side, default `gateway-capsule.key` in the app's data folder): path of the capsules' key file. With another location the key no longer lies next to the capsules.
- `GATEWAY_BROKEN_DB_ASIDE` (on by default): if `gateway.db` is not readable, the gateway puts the file aside as `gateway.db.broken-<time>`
  and starts with an empty database, so that it does not hang in a crash loop (invite guests again; the message is in the log).
  `0`, `false`, `nein` or `aus` switches this off; the gateway then aborts with an error. A database from a newer gateway
  is never put aside.

**Starting (development).** Easiest in the folder `gateway`: `npm start` (creates `data/` and starts with the permissions `--allow-fs-read=.` and `--allow-fs-write=./data`; key with `npm start -- --create-key`). But this writes `layerholm/gateway/data/sync-key.json` into the repository tree. The file and `gateway.env` are therefore in `.gitignore` (test `tests/unit/repo-guards.test.mjs`); still, better take a data folder outside. Without the permissions `node --permission server.js` aborts with `ERR_ACCESS_DENIED`. The call with an own data folder is in the header of `gateway/server.js` and in `gateway/layerholm-gateway.service`:

```powershell
$d = "$env:TEMP\pforte-daten"; New-Item -ItemType Directory -Force $d | Out-Null; $env:GATEWAY_DATA_DIR = $d; $env:GATEWAY_ENABLED = '1'
node --disable-warning=ExperimentalWarning --permission --allow-fs-read=$PWD\layerholm\gateway --allow-fs-read=$d --allow-fs-write=$d layerholm\gateway\server.js --create-key
node --disable-warning=ExperimentalWarning --permission --allow-fs-read=$PWD\layerholm\gateway --allow-fs-read=$d --allow-fs-write=$d layerholm\gateway\server.js
```

You connect the app with `GATEWAY_URL=http://127.0.0.1:3101` (only on the same device, otherwise `https://`) and `GATEWAY_KEY_FILE=<data folder>\sync-key.json` and the feature `guest_gateway`.
Setup as a service under Linux: header of `gateway/layerholm-gateway.service`. The header assumes that `gateway/` already lies under
`/opt/layerholm/gateway`. `install.sh` puts it there and sets up user, folders, key and service; by hand it works with
`cp -r gateway /opt/layerholm/gateway`. It may belong to `root`; the user `layerholm-gateway` needs only read permission
on it and write permission on the data folder. `GATEWAY_URL` and `GATEWAY_KEY_FILE` belong in the app's environment
(under Linux `/etc/default/layerholm`); the app reads them only at start, afterwards `systemctl restart layerholm`.

**Rules.**

- The gateway never imports anything from the app (test `tests/unit/gateway-separation.test.mjs`; in the server code also no `fetch`, in `gateway/public` no foreign addresses, no `eval`).
- Nine files exist twice: `signature.js`, `protocol.js`, `password.js`, `totp.js`, `password-hash.js`, `material-choice.js`, `ip-shorten.js`, `legacy-env.js`, `legacy-env.tsv` in `layerholm/shared/` (source) and `gateway/lib/` (byte-identical copy; the gateway may import nothing from the app). Change only the source and bring the copies up to date with `node layerholm/shared/sync-check.mjs --write` (without `--write` the tool only shows differences, return value 1). The test `tests/unit/gateway-sign-in.test.mjs` ("gemeinsame Quellen …", shared sources) checks that the copies are equal.
- The app imports from `shared/`: `signature.js` and `protocol.js` (`lib/gateway/gateway-client.js`), `password-hash.js` (`gateway-guests.js`), `totp.js` (`gateway-link.js`), `ip-shorten.js` (`lib/auth/auth.js`, `lib/util/log.js`), `material-choice.js` (`gateway-catalog.js`) and `legacy-env.js` (`lib/core/env-start.js`). Only `password.js` does not appear in the app. `sync-check.mjs` keeps the copies in `gateway/lib/` equal.
- `install.sh` and the `Dockerfile` copy `shared/` completely into the package, including `sync-check.mjs`. The tool finds `gateway/lib/` next to it there and changes nothing as long as both sides are equal.
- New event kinds must match `^[a-z_]{1,40}$`. Otherwise `checkEvent` in `lib/gateway/gateway-client.js` discards the **whole** page, and the comparison hangs.
- `code-check.mjs` checks `gateway/` too (names as for `lib/`, relative to `layerholm/`). A folder without an entry in `FOLDER_RULES` aborts the run with return code 2; it never silently falls back to "off". `type-check.mjs` checks the gateway strictly (`STRICT`, pattern `layerholm/gateway/…`); `tests/unit/gateway-setup-files.test.mjs` turns red when a gateway file matches no strict pattern. `tests/unit/gateway-separation.test.mjs` pins down the location `layerholm/gateway/` (by path, never by the name of the clone folder) and forbids relative imports out of the gateway folder.

**Tests.** `tests/unit/gateway-guests.test.mjs` (dummy of the gateway), `tests/gateway-guests-test.mjs` (app against a real gateway), `tests/unit/gateway-setup-files.test.mjs`, `gateway-sign-in.test.mjs`, `gateway-protocol.test.mjs`, `gateway-separation.test.mjs`; runs `tests/gateway-test.mjs`, `gateway-accounts-test.mjs`, `gateway-app-test.mjs`, `gateway-rights-system-test.mjs` (with a control check without `--permission`). `tests/gateway-helpers.mjs` starts the gateway as a real process; its start arguments are copied by hand from the service file.
Gateway tests run only from a drive letter (`--permission` does not tolerate a UNC path `\\computer\share`); `tests/gateway-helpers.mjs` therefore aborts at once with the hint, instead of "gateway does not start". Map the working folder to a drive (`net use Z: \\computer\share` or `subst`).

All gateway tests in one call: `node tests/all.mjs gateway backup-gateway-capsules unit`. Important: a name selects the script with exactly this name **and** all scripts that begin with `<name>-`. `all.mjs gateway` therefore starts (19 scripts: `gateway-test`, `gateway-app-test`, `gateway-accounts-test`, `gateway-m3-…` to `gateway-m8-…` and more)
`gateway-test.mjs`, `gateway-accounts-test.mjs`, `gateway-app-test.mjs` and `gateway-rights-system-test.mjs`, but not `backup-gateway-capsules-test.mjs`.

**Known gaps** (state after review run 11, rest): Deleted guest data stays readable in the WAL file of `gateway.db` as long as the process runs and until SQLite overwrites the pages. Old backups of the app contain deleted guests until the end of their retention (about 13 months); the delete list deletes them again after restoring. Capsule key and capsules lie together in the app's data folder by default (`GATEWAY_CAPSULE_KEY_FILE` separates them) and are missing from the packages. Removing the plain name from events applies only after the app's acknowledgement (D9, see "Decisions" in [section 5.11](#511-guest-gateway-gateway)). Built since review run 11: deletion across both parts (M7, section "Rebuild, information and deletion flow"), deadlines (`loesch_tage`, `ip_tage`, adjustable, section "Fristen" (deadlines) in `layerholm/OPERATION.md`), "gelöschter Gast" in wishes, follow-up questions and notes (projects and costs stay). Further decisions of the owner (8 Dec 2026): plain-text backups can be restored with active encryption only after a warning and confirmation; scale and chip reader share a key by default, a separate one can be chosen.

---

## 11. Notes on single areas

How individual areas work technically (installation for end users: `layerholm/INSTALLATION.md`, operation: `layerholm/OPERATION.md`).

- **Expensive sums** (`keptUntilChange` in `lib/util/change-cache.js`): keeps a result until something is written, on this connection or another. Inside a transaction it
  computes anew each time. `stamp` must name everything outside the database the result depends on, mostly the day. Callers share the result and must not change it.
  Used by `lib/printing/print-costs.js`, `lib/inventory/product-costs.js` and `lib/core/maintenance.js`. Test: `tests/unit/load-queries.test.mjs`.
- **Timeline per printer** (`lib/printing/timeline.js`, feature `printer_timeline`, page part in `public/timeline.js`): it only shows. The plan comes from `queueFit`
  (`lib/core/schedule.js`), the dates from `deadlineOf` (`lib/printing/next-print.js`). Change the plan there, not in the timeline.
- **Own HTTPS** (`lib/http/https-server.js` opens, changes and closes the server while the app runs, `https-choice.js` knows what counts over what and checks the files,
  `https-route.js` answers the settings page, `https-state.js` holds the state). The setting stores paths, never the content of certificate or key. The page can change it only on Windows
  without a container, everywhere else the environment decides.

- **Why a print was not booked automatically** (`lib/printing/print-auto-booking.js`): `bookReasons(job, { atStart })` follows the same path as `autoBook` and returns all
  reasons in the order of `REASON_RANG` (`off`, `skipped`, `same_print`, `unseen`, `offline`, `unwatched`, `too_short`, `ended`, `file`, `no_filament`, `no_spool`, `uncertain`, `quantity`, `resolved`, `unknown`); empty = `autoBook` books. `autoBook` remembers the reasons in
  `printer_jobs.book_reason` (JSON `[{ code, text }]`). `printer/jobs` returns per job `auto_reasons` from `openBookReasons`: reasons from now plus those that can be determined only
  at start (offline/end); without a file, more precisely from `lib/printing/orders.js` (`fileMissingReason`: fetching now, error, fetching off); when everything is
  resolved, the remembered ones show as "behoben" (resolved). Card: `printerJobReasonHtml` in `public/printer.js` (button through `link`/`knopf`, for example `#ams`). It stands
  in the tab "Erfassen" (capture; `#printer?t=record`) at the top of the section "Vom Drucker" (from the printer). Tests: `tests/unit/booking-reason.test.mjs`, `tests/booking-reason-test.mjs`.

- **Tab "Erfassen"** (`printerPrintStart('save')` in `public/printer.js`): one page made of `printerPrintStartJobsHtml` ("Vom Drucker": jobs,
  "Schon gebucht" (already booked); when empty only a short line) and `printerPrintStartFilesHtml` ("Selbst erfassen" (capture yourself): upload, files in the share, by hand); the
  cost calculator uses only the latter (`'calc'`). While jobs are running, a timer (`printerPrintStartTimer`) refreshes the page with `{ auto: true }`, and
  only if the list is still open afterwards (`printerPrintStartFree`: same address, no dialog, button `[data-pfreload]` present), so that a print form
  opened in the meantime is not overwritten. Old links `#printer?t=neu` are silently replaced by `printerTabFromLink` with `t=record`. Number on the tab:
  `routerPrintCounts.erfassen`. Tests: `tests/navigation-test.mjs`, `tests/pages-test.mjs`.

- **Filament profiles from the slicer** (`POST /api/profiles/import`, raw data, file name optional in the header `X-File-Name`, URI-encoded; interface
  `public/profile.js`, *Einstellungen › Lager*): `lib/profiles/profile-reader.js` recognises the format **by content**: ZIP (preset package Bambu/Orca, one level
  of packages inside the package), JSON (Bambu Studio; OrcaSlicer by Orca keys such as `adaptive_pressure_advance` or `inherits` "… @System"/"fdm_filament_…"),
  XML (Cura, `lib/profiles/profile-cura.js`), INI (PrusaSlicer/SuperSlicer, `lib/profiles/profile-prusa.js`; bundle inheritance "inherits = A; B" is resolved, `[filament:*…*]`
  are templates). Everything ends up in the **inner model** = profile JSON with Bambu keys (`lib/profiles/profile-model.js`): source in `layerholm_quelle`, values
  without a Bambu counterpart in `layerholm_extra` (`sourceFrom` and `extraFrom` in `lib/profiles/profile-model.js`); stored in `filament_profiles.raw`, the source additionally in `filament_profiles.source`. The comparison is made
  with the generic profile of the material from Bambu Studio (`bambu-ref.json`) or, with `GET /api/profiles/diff?name=…&vs=…`, with another own
  profile (`diffToProfile`: Bambu/Orca profiles count including inherited generic values; the keys compared are those that one of the two sets). The
  answer names the comparison profile in `compared` ({ kind: `generic`|`profil`, name, source_label }). Values without a comparison value come as rows with
  `extra: true` (known fields in their tab, otherwise "Sonstiges" (other)) and do not count as a change. The browser remembers the choice in the dialog per variety
  (`store` "profVergleich", `profVsGet`/`profVsSet` in `public/profile.js`); generic values of other slicers deliberately do not exist. Variety profile:
  Bambu/Orca fill missing values from the generic profile, PrusaSlicer/Cura show only their own values (one bed value).
  XML is read by `lib/util/xml-reader.js` (own reader): `<!DOCTYPE`/`<!ENTITY` are rejected, only the five fixed entities and `&#…;`, depth ≤ 64,
  ≤ 50,000 elements. Limits: 20 MB per file, ≤ 500 profiles per file, ZIP through `readZipEntries`. A new slicer: write a reader that returns an inner model,
  hook it into `profileOutText`, enter the source in `SOURCES`, add a test in `tests/unit/slicer-profiles.test.mjs`.

- **Device view (phone/tablet/PC):** `public/device.js`, choice per device in `localStorage.deviceView`, already set in `early.js` as `<html data-device>` (suggestion by width and touch, then one confirmation question). CSS in `style.css` ("Geräte-Ansicht"): tablet from 700 px width with a toolbar at the left, PC from 960 px with a side menu (tabs + all areas from `MORE_MENU`), stock list in columns, form pages limited to 980 px through `data-page`. Below that the phone bar always applies.
- **AMS live in the grid (PC):** `gfxAmsType` (graphic) and `lvLayoutRows`/`lvGeometry` (plain view) get an
  available space `fit` ({ w, h } in pixels, `lvAmsFit`: width of the live box, height 62 % of the window as in style.css; below
  900 px window width `null` = one column). The cells (rows from `gfxAmsRows`; an HT pair stays one cell, with two nozzles and no switch only
  units of the same nozzle pair up) are placed by a plan (`gfxAmsPlans`, `gfxAmsBestPlan`): units of the left nozzle (id 1) stand in
  the left columns, units of the right nozzle (id 0) in the right columns, no column mixes both; the plan with the largest display wins
  (capped at `GFX_AMS_MAX_SCALE` 1.6, tie → fewer columns). One column (phone): everything below each other, the right nozzle on top
  (`gfxAmsPlanStack`). Graphic: every cell is first drawn one below the other (y stays unique → pattern IDs) and then moved with
  `translate`; exits and loading paths carry their column `c`. Every column has its strand on the side facing the head
  (`gfxAmsPathGeometry`: left of the middle on its right, right of the middle on its left); the head stands in the middle (with two nozzles and no switch
  at the border between the left and the right nozzle columns). Strands near the middle go into the switch from above, the others from the side (`swIn`).
  Without a switch every column has one strand to its nozzle (only in the single column both nozzles share a column: `gfxAmsLane`). With a switch
  `gfxAmsRoutesViaSwitch` lays the coloured ways one after the other (lowest first) and picks the offset on the strand and in front of the switch
  that crosses no other way (checked with `gfxAmsConflicts`). The plain view uses the same functions with its own measures (`LV_PATH`).
  Labels: extra values (K) get their own line (`gfxAmsLabelLines`, row height + `gfxAmsRowExtra`), long names are cut (`gfxAmsClip`).
  On window resize, rearrange: `amsLiveFit`/`amsFitter` in `ams.js` (with the last fetched state, without a query).
  Tests `tests/unit/ams-grid.test.mjs`, `tests/unit/ams.test.mjs` (crossings and line lengths on the finished SVG; `AMS_REPORT=1` prints them,
  `LH_PUBLIC=<old public/>` runs against an old state), `tests/ams-view-edge-test.mjs` (Edge: text boxes, overflow, light and dark).
- **Sample data and reset:** *"Einstellungen › Datensicherung & Export"* (admin only). *Load* ("Einspielen") creates, according to the usage type (`usage_type`; none chosen = everything), invented printers, spools, an AMS, prints, queue entries, finished parts in stock, projects, costs, small parts and shopping lists, plus wishes (friends and selling) and customers with invoices and a reminder (selling), through the app's own interface (same checks as in the app) and remembers every row created this way (table `demo_rows`; printers are added by id, the background writes to that table) as well as changed settings. A sample printer has no address and never gets a connection: a stand-in answers with a fixed report and refuses every command (`lib/printers/sample-printer.js`). Sample invoices have their own number range (`BEISPIEL-<year>-001`, `nextSampleNo`), are not stored in the receipt archive, and sample rows raise no notification and earn no badge. *Remove* ("Entfernen") deletes exactly these rows (references to them from own entries are emptied or removed), plus invoices for sample projects, resets the settings unless they were changed since, and resets the counters for customer and invoice numbers. *Reset everything* ("Alles zurücksetzen"; password + the word "ZURÜCKSETZEN") first creates a backup "Stand vorher" (state before) and then deletes all data; accounts, printers, AMS and model library stay, settings optionally; the number ranges of customers, invoices and wishes keep running (never issued twice, delete list); own invoices only with a tick (hint: invoices and booking receipts are usually kept 8 years, books 10 years; resetting is at your own responsibility). **Factory state** (an additional tick, admin password + the words "KONTEN LÖSCHEN"): also deletes all accounts, sessions, printers, AMS, library entries and settings and switches access from outside off; afterwards the setup appears as on a fresh installation, and the first new account becomes admin. On the empty stock page the app offers admins "Mit Beispieldaten ausprobieren" (try it with sample data). Code: `lib/core/demo.js` (load and remove), `lib/core/demo-seed.js` (the data), interface `public/demo.js`. If own spools, prints, projects, customers or wishes exist, `POST demo/seed` answers 409 until the body has `mixed: true`.
- **Material check at start** (`material_check`, on by default): As soon as the print file is fetched, `checkJobStart` (`lib/printing/print-start-check.js`, through `assist`) compares the material types of the file with the occupied slots of the printer (live; `typeFits` as in the queue). If a type is missing entirely, the message "Material passt nicht" (material does not fit; type `start`). Colours are not checked here; printers without slot data are not checked.
- **Material traits** (`material_traits`): filter in stock, recognised by pattern from material, colour, manufacturer and note (`LIST_SPOOL_TRAITS` in `public/stock-list.js`): CF, GF, matte, silk, HS/HF, glow, transparent, multicolour, 2.85 mm, TPU hardness (Shore).
- **Shelf clip for the filament shelf** (`lib/inventory/slot-holder.js`, route `labels/compartment.3mf?mount=strebe&streben=1|2&seite=rechts|links&lage=buendig|mittig` in
  `lib/labels/compartment-labels.js`, selection in `public/qr-print.js`, remembered in `store` `qrUi`): U-clip behind the label (`CLAMP`: wall 1.4 at the root, thinner towards the back down to 1.0, depth 15.5 behind the
  front of the strut, height 16, play `CLAMP_PLAY` per side, default A = 0.1 → inner width 8.2 or 16.2; B/C only for the test print). Latching noses (`noseX`, truncated cone Ø 6.4 → 4.6, 0.9 mm (1.4 broke when clipping on),
  45°; wider than the receptacle 5.45 at the strut surface → rests at the edge of the hole, wall pre-tensioned) on both inner walls opposite each other, at the height of the nut receptacle (10.5 mm behind the front of the strut, 8 mm above the lower edge of the label); the double clip is
  always centred. `clampPosition` places clip and struts in the label (right: compartment side left; left: mirrored; "buendig" (flush) = compartment-side wall at the edge of the label).
  `withoutCode` = test print (route `&test=1`, `clampTestLabels`): A/B/C with a plain plate (16 mm high), without QR code, without print note. NFC pocket
  above the walls (`strutNfcPocketCenter`, label higher for it, `holderHeight`). `passung` (fit) A/B/C = test sizes with 1 to 3 dots on the wall end. `Parts.struts`
  for the preview. The interface was only measured from the shelf file and a third-party connector (no geometry taken over). File name
  `Regal-Klemme-<side>-<position>-…` or `Regal-Doppelklemme-…`. Test `tests/unit/compartment-clip.test.mjs` (inner width, noses, NFC, support-free, 3MF).
- **Accessories stock** (`accessories`, page `#accessories` = stock › accessories, `lib/inventory/accessories.js`, `public/accessories.js`): shows the cost items
  (`expenses`) of the categories `ACCESSORIES_CATEGORIES` (accessories, spare parts, tools, consumables) without `part_id` and without a credit note, with stock.
  The price stays **only** on the cost item (`price` = pack price); `expenses.pack_qty` = pieces per pack (goods receipt: quantity of the item),
  `expenses.stock_into` = merged into this item. The stock is in `accessory_stock` (per item rows with `qty`, `state` `lager`|`benutzung`|`weg` (in stock | in use | gone),
  `location` = name from `locations`, `printer_id`); if an item lacks the row (old or new from costs), `GET /api/accessories` creates it: everything in stock.
  Take out, correct, pack and merge change only rows and `pack_qty`/`stock_into`; costs, evaluation and costs per printer still count every expense
  exactly once. Unit price = Σ price ÷ Σ pieces (`stueckpreis`, to the cent), value = first quantity × sum ÷ pieces, then round (`valueFrom`).
  Demarcation: small parts (`parts`, category "Kleinteile") have their own stock with a minimum quantity and a parts list and do not appear here.
- **Merge partial spools** (`merge_partial`): `GET /api/partial-spools` = groups of opened spools of the same variety (manufacturer+material+colour, not in the AMS, remainder known); `POST /api/partial-spools {target_id, source_ids}` books the remainders onto the target, the sources become empty (note). No entry in `usage_log`: rewinding is not consumption.
- **GDPR** (admin only, feature `customers`): `GET /api/sales/gdpr/<customer>` = information as a JSON file (master data, orders, receipt header data); `POST … {confirm: "ANONYMISIEREN"}` empties all personal fields, the name becomes "Anonymisiert K…", guest links and `quote_for` of the projects are emptied. Invoices (`invoices`, frozen receipt data) stay unchanged (retention duty).
- **Traceability** (`part_traceback`): `GET /api/traceback/<print>`: printer, job from the printer, spools with batch (`lot`), purchase, store, drying, nozzles, plate, last 8 maintenance entries before the print date, project/customer (not for "Nur ansehen"), person.
- **Prometheus** (`prometheus`, off by default, `lib/billing/metrics.js`): `GET /metrics` before login, only with `Authorization: Bearer <key>` (or `?token=`), never from outside. Only the SHA-256 value is stored (setting `metrics_token`, not delivered like all `*_token`). `/api/metrics/token` GET/POST/DELETE (admin). Values: `layerholm_spools{status}`, `layerholm_filament_remaining_grams{material}`, `layerholm_prints_total{result}`, `…_filament_used_grams_total`, `…_print_seconds_total`, `…_print_cost_euros_total`, `layerholm_shopping_open`, `layerholm_queue_items`, per printer `…_printer_connected`, `…_printing`, `…_progress_percent`, `…_remaining_seconds`, `…_nozzle_celsius`, `…_bed_celsius`.
- **Backup in the background:** `runBackup` (nightly from 3 am (`BACKUP_FROM_HOUR` in `lib/backup/backups.js`), "Jetzt sichern" (back up now), network drive copy, a new backup after a failed check) calls `VACUUM INTO` in `lib/backup/backup-worker.js`: own thread, own read-only connection (WAL: fixed state), first `….db.tmp`, then rename. If one is already running, further calls wait for the same one, except "Jetzt sichern" (force): that starts a fresh one afterwards, otherwise changes since the start of the running one would be missing (`backupRun` in `lib/backup/backups.js`). If the thread fails, `VACUUM INTO` runs directly in the main thread (`direct` in `lib/backup/backups.js`). "Stand vorher" deliberately stays direct, because data changes right afterwards; for all paths (restoring a `.db` or a package, migration, reset everything) through the one function `beforeSave` in `lib/core/package-info.js` (unique name, the newest `BEFORE_KEEP` = 3 stay; `backupBefore` in `lib/backup/backups.js` only calls it).
- **Nothing long in the main thread:** Everything that goes over many files or starts a program runs asynchronously with pauses
  (`setImmediate` after every few dozen up to 200 files): storage guard (`files()` in `lib/db/storage.js`, one run at a time through
  `exclusive`, the archive is listed once per run), list of the share (`folderEntries` in `lib/printing/print-files.js`: remembered for 15 s
  and renewed when the folder's modification time changes, simultaneous calls share one promise), archive copies (`queueArchive` in
  `lib/printing/prints-archive.js`), linked library folders, virus scanner/ffmpeg/systemctl (`run`/`execFile` instead of `spawnSync`, result remembered).
  Write new code the same way: no `spawnSync`, no `readFileSync` of large files, no `statSync` in loops over folders.
- **Tables with a retention period** (`DAILY_CLEANUP_SQL` in `lib/backup/backups.js`): among others `job_events` 2 years, `printer_jobs.color_log/tray_log` 1 year.
  `power_log` deliberately stays hourly (condensing would be irreversible, `lib/power/shelly-cloud.js` fills gaps before the first own hour
  per outlet, the local day depends on the time zone; about 1 MB per outlet and year). Intermediate files of aborted backups are cleared by
  `cleanBackupLeftovers` (`lib/backup/backup.js`) at start and daily (older than 1 day).
- **Purchase receipts** (`kaufbelege`, `lib/billing/purchase-receipt.js` routes/files/receipt reader, `lib/billing/purchase-receipt-data.js` data): A receipt (`purchase_receipt_docs`: dealer, date,
  number, `total`, warranty, `positions` as JSON, file) belongs to one or more devices (`purchase_receipt_devices`, key `(kind, ref_id)` = at most one receipt per
  device; `amount` NULL = open, `included` (`inklusive` until NAMES_VERSION 5) = included in the delivery, 0 €, `position` = index in `positions`). Tables and takeover of the old
  1:1 table `kaufbelege` (one receipt per row with the previous price; the table stays) in `addPurchaseReceiptAssignment` (`lib/db/schema.js`).
  **Costs only once:** the amount of a printer = `printers.price` (written when saving, read from there; detaching or moving sets the old one to 0),
  the amount of an AMS only in `purchase_receipt_devices` → `ams_price` in `printerCosts` (`lib/printing/print-costs.js`) at the AMS's printer. A device that stands alone on a
  receipt is not taken away (409). Files are new `beleg-<id>-<random>.<extension>`, old `printer-…`/`ams-…` stay readable (`STORED_RE`).
  Positions: e-invoice exactly gross (`linesCii`/`linesUbl` in `billing/receipt-reader/e-invoice.js`), otherwise `positionsOutText` (`billing/receipt-reader/positions.js`);
  suggestion per device in the browser `receiptDeviceMatchPosition` (name/type against position text). Tests: `tests/purchase-receipt-several-test.mjs`, `tests/unit/purchase-receipts.test.mjs`.
- **Repair ticket:** `repairs.ticket_no`/`ticket_url` (`ticketFields` in `lib/core/repair.js`: link only http/https, otherwise 400); the browser shows the link only for
  `^https?://` with `target="_blank" rel="noopener noreferrer"`; search on `#repairs` filters in the browser (`repFilter`).
- **Shared helper functions:** `lib/util/util.js` (`escHtml`, `hexRgb`, `round2` (commercial rounding through `toPrecision(15)`), `parseAmount`, `csvCell`, `sleep`, `median`, `groupBy`; colour distance only through `colorGapHex` in `lib/inventory/color-rules.js`). External programs (Python, Tesseract, ffmpeg) only through `lib/core/programs.js` (`programCandidates`, `ffmpegStart`): one search order for all, on Windows full paths only, never the working folder. The various `norm` functions stay per module; they deliberately normalise differently.
- **Send directly** (`direct_send`, **off** by default, `defaultOn: false` with a warning): `POST /api/planned/<id>/send {printer_id, start, bed_clear, own_risk}`: starting requires `bed_clear` and `own_risk` for all printers, uploading only does not. Klipper/OctoPrint/PrusaLink only with the feature, Bambu still only with `live_control` + `bambu_send`. Every send is logged. "Direkt drucken" (print directly) in archive/library = `planned/from-archive|from-library`, then `#printer?t=queue&send=<id>` (opens the dialog for the recommended printer).
- **Printer choice** (`printer_pick`, on by default): `queue/fit` returns per printer `nozzle {ok, need, have}` (file `nozzle_diameter` against the reported nozzle diameter, Bambu `nozzle_diameter` or H2 `extruder.info[].diameter`, or the printer's installed hotends) and per entry `best {id, name, ready, why}`. `fits` = filament loaded **and** nozzle fits.
- **Hotend slot and suggestion when booking** (part of the feature `hotends`, `lib/printers/hotend-slot.js`): A hotend sits in a
  tool slot of a printer: `hotends.printer_id` + `tool_slot` (until NAMES_VERSION 5 `platz`; tool index from 0 as in the slicer T0 … Tn), optionally `changer` (`wechsler`)
  (sits in the nozzle changer of this slot) and `slot_compartment` (`platz_fach`). Names per model in `TOOL_MODELS`: H2D/H2C/X2D 0 = left, 1 = right
  (H2C right with changer, 6 slots), H3C/P3C/Prusa XL tool 1 … 9/7/5, one head "einzig" (single), unknown = count from live data or
  from the hotends entered (in hotend editing up to 8 tools can then be chosen). `printer/list` returns `tools` per printer. The readers set `werkzeug` (tool) per filament: 3MF through `<nozzle id=group_id extruder_id>` (H2C), otherwise `group_id`
  (H2D, from 0), otherwise `filament_map` (1-based, 1 = left); G-code through `filament_map`, with several extruders without a map filament i =
  tool i; one extruder → null. Live: Bambu reports `extruder.info[].id` 0 = right, 1 = left (`printerId` in the table);
  flow of the inserted nozzle from `device.nozzle.info[].type` (2nd character S/H/E/U, not tested on real hardware).
  `suggestFor(plate, printerId)` (`GET printfiles/<file>?printer=`): only hotends of the printer (without its own: those without assignment),
  per filament those of the slot, the one live inserted first; if size or flow do not fit, still one of the slot and `hotend_hints`.
  Without slot data as before (diameter + flow, none twice). Test: `tests/unit/hotend.test.mjs`.
- **Hotends and nozzle changer live (H2C)** (`hotend_detect`, on by default; `lib/printers/bambu-nozzles.js`, `lib/printers/hotend-detection.js`, test
  `tests/unit/h2c-nozzles.test.mjs`, `tests/h2c-hotends-test.mjs`): `device.nozzle.info[]` = hotends (`id` 0/1 = on the extruder, number like
  `extruder.info[].id`; 16 to 21 = changer slot 1 to 6 on extruder 0 = right), `exist` = bit mask of the occupied ids (only these count; an empty slot =
  its hotend sits on the head), `p_t` = runtime in s (assumption), `type` for example HS01 (assumption: 2nd character S/H = standard/high flow, digits 00/01 =
  stainless/hardened, `hotendTypeMeaning`). `merge` in `lib/printers/printer-state.js` replaces `nozzle.info` wholly per message (`GANZ_REPLACE`), otherwise
  removed hotends would stay. `summarize` returns `nozzles[].hotend` and `changer[]` ({compartment, occupied, at_head, diameter, type, sn, runtime_h}: slot, occupied, on head, diameter, type, serial number, runtime in hours);
  the H2C diameter per extruder comes from `nozzle.info`. Assignment: `hotends.serial` (field type `serial`, upper case without separators) → `printer_id`,
  `tool_slot`, `changer`, `slot_compartment` (the head keeps its slot), `lager` (stock) → `verbaut` (installed); checked in `onReport` (`lib/printers/printer-connections.js`) only when
  the nozzle data changed or once a minute, written only on change, never created. `printer/live` → `known_hotends` (serial number →
  {id|null, tool_slot, changer, compartment}) for "+ Hotend anlegen" (add hotend; `printerChangerHtml` in `public/printer.js`), `GET printer/hotends` = reported hotends with runtime
  (hotend list). Not tested on real hardware except for the recordings.
  **Replaced question:** `hotends.missing` (until NAMES_VERSION 5 `vermisst`) = `open` | `later` | empty. `replacedHotends` (pure, test `tests/unit/hotend.test.mjs`): an installed hotend
  of this printer with serial number and slot whose number is not reported while another one sits at its place (head without changer: same
  slot; changer: same slot + compartment, also the hotend on the head with an unambiguous compartment). No report, empty list, empty slot, compartment ↔ head = no question;
  reported again = question gone; set only once (`spaeter` stays). `printer/live` → `hotend_questions` (only `offen`; live view without tablet),
  hotend list from `hotends.missing`; answer `POST printer/hotends/remaining {id, answer: lager|defekt|entsorgt|spaeter}` (not "Nur ansehen"/API key):
  `lager` = status `lager`, printer/slot/compartment empty; `defekt`/`entsorgt` = `defekt`/`ausgemustert` (broken/retired) with `retired_at`, slot/compartment empty, printer stays; afterwards for
  "Defekt" only the offer "Reparatur melden …" (report repair; `repNewDialog`, prefilled). Browser: `nozzlesQuestionHtml`/`nozzlesWireAsk` in `public/nozzles.js`.
- **Set an AMS slot** (`ams_slot_edit`, off by default, `lib/inventory/ams-slot.js`): `POST /api/printer/ams-slot {id, ams_id|"ext", slot, material, color, temp_min?, temp_max?, confirm: true}` → MQTT `print.command = ams_filament_setting` (ams_id, tray_id, slot_id, tray_info_idx = generic profile GFL99/GFG99/…, tray_type, tray_color RRGGBBAA, nozzle_temp_min/max from `bambu-ref.json`). Rejected: not a Bambu, not connected, print running, slot with a chip, unknown material. Not yet tested on real hardware.
- **Extra fields** (`custom_fields`, `lib/core/extra-fields.js`): definition `settings.custom_fields` (GET/PUT `/api/extra-fields`, PUT admin only, max. 20), values as JSON in `spools.extra` / `sorts.extra`, checked on the server (only defined keys, type, choice).
- **API keys and webhooks** (`api_keys`, off by default, `lib/core/interface.js`): tables `api_keys` (SHA-256 only), `webhooks` (secret for HMAC). `Authorization: Bearer lh_…` → role "view" (read) or "workshop" (write), never from outside, no `auth/*` except `state`, no administration. Webhooks: from `notify()` for every notification type, independent of channel and quiet hours, POST JSON `{event,title,text,link,key,at}`; safety messages (kind `safety`, `lib/mail/notify-safety.js`) go to every active webhook with `event: "hms"` and `safety: true`; a message that moved to another kind carries `formerly`, so a webhook that chose the old kind still gets it under that name, headers `X-Layerholm-Event`, `X-Layerholm-Signature: sha256=<HMAC>`; administration `/api/interface/keys|hooks` (admin).
- **MCP** (`mcp`, off by default, `lib/ai/mcp.js`): `POST /mcp`, JSON-RPC 2.0 (Streamable HTTP, JSON answer; protocol 2025-06-18/2025-03-26/2024-11-05), API key required. Tools: `stock_search`, `stock_overview`, `printer_status`, `print_queue`, `recent_prints`, `shopping_list`, `shopping_list_add` (write keys only). They call the normal interface internally with the rights of the key.
- **Email** (`email`, off by default, `lib/mail/mail.js`): own SMTP sending (SSL/TLS, STARTTLS mandatory if chosen, unencrypted only without login), certificates checked. Settings `smtp_host|port|secure|user|pass|from|from_name` (`/api/mail/config`, admin; `smtp_pass` is never delivered), `/api/mail/test`. Notification channel `notify_channel = email` to `notify_email_to`. `/api/mail/receipt {invoice_id?, to, subject, text, html, xml}`: HTML = print view (the server embeds `print-receipt.css`), for receipts XRechnung from `xml()` in `lib/billing/invoice-output.js` as an attachment, Reply-To = `biz_email`, entry in the log.
- **Chips:** `lib/labels/spooltags.js`: read and write OpenSpool (`application/json`, protocol "openspool"), raw NDEF data (TLV 0x03) from the ESP32 → OpenPrintTag/OpenSpool. `GET /api/spooltag/encode?id=…&format=openspool`.
- **ZUGFeRD / PDF receipts** (`lib/billing/invoice-cii.js`, `lib/pdf/`): CII XML according to EN 16931 (guideline `urn:cen.eu:en16931:2017`, type 380/381), same tax logic as the XRechnung (`taxInfo` in `lib/billing/invoice-output.js`). PDF/A-3b without a library: `pdf/ttf.js` (read TrueType, subset with stable glyph numbers, check fsType), `pdf/pdf.js` (objects, CIDFontType2/Identity-H with ToUnicode, CalRGB instead of device colours: no ICC profile needed, XMP with pdfaid and Factur-X schema, attachment with AFRelationship "Alternative"), `pdf/images.js` (logo: JPEG, PNG with alpha as SMask), `pdf/receipt-pdf.js` (page layout like the print view). Font: `LAYERHOLM_FONT_DIR`, `<data>/fonts/Regular.ttf|Bold.ttf`, DejaVu (install.sh/Docker), Liberation, Windows Arial. Routes: `GET invoices/<id>/pdf[?zugferd=1]`, `GET invoices/<id>/cii`, `POST invoices/quote/<pid>?pdf=1`. Setting `einvoice_format` (xrechnung|zugferd).
- **Text blocks:** setting `mail_templates` = [{name, kind (`rechnung`|`storno`|`gutschrift`|`angebot`|`alle`), subject, text}], placeholders are filled in the browser (`invoiceTplFill`, `public/invoice-settings.js`). `mail/receipt` takes `format` (`xrechnung`|`zugferd`|`pdf`|`none`) or, for the offer, `project_id` + `offer`.
- **Label printer** (`label_printer`, off by default, `lib/labels/label-printer.js`, `public/label-printers.js`): The browser rasterises the SVG label at the printer resolution (1 bit per dot), the server builds Brother QL raster commands from it (mirrored, margin per roll, 90 or 162 bytes per line) or ZPL (`^GFA`) and sends them over TCP (port 9100). Setting `label_printers`; `GET/PUT /api/label-printers`, `POST …/<id>/test|drucken` (print).
- **Copy to NAS / network drive:** *Einstellungen › Datensicherung & Export › Kopie auf Netzlaufwerk / NAS* (settings › backup › copy to network drive / NAS): on/off, target (`\\server\share\folder` through smbclient or a folder such as `/mnt/backup`), user, password, domain, number of copies. Runs after the nightly backup and on "Jetzt sichern"; status and error message (notification type "Sicherung auf Netzlaufwerk fehlgeschlagen" (backup to network drive failed)). Code: `lib/backup/offsite.js`; share and folder access (smbclient, input validation, plain-text errors) in `lib/backup/network-target.js`, shared with the receipt archive.
- **Receipt archive** (feature `receipt_archive`, off by default; code `lib/billing/receipt-archive.js`, interface `public/receipt-archive.js`): *Einstellungen › Datensicherung & Export › Aufbewahrung und Belegarchiv* (retention and receipt archive). Routes (admin only, also for reading, `lib/auth/auth.js`): `GET/PUT /api/receipt-archive`, `POST /api/receipt-archive/test`, `POST /api/receipt-archive/run` `{ was: 'belege'|'kunden'|'beide' }` (what: receipts | customers | both); feature off → 404.
  - **Storage:** `<target>/Belege/<year>/<date>_<kind>_<number>.pdf` (+ `.xml` with `einvoice_format` = xrechnung; with zugferd a ZUGFeRD PDF, if data for it is missing: a normal PDF with a hint). Dunning notices: `<date>_<level title>_<invoice no>-M<level>.pdf`. Created through `attachmentsFor()` (invoices) or `dunning.mailParts()`, as with mail sending.
  - **Never overwrite:** per run every year folder is listed once. If a file is missing → write (folder: `flag: 'wx'`). If it is there and stands in `receipt_archive_files` (per target: name, size, comparison value) → skip, report a conflict if the size differs. If it is there without an entry (for example a new target, database restored) → read and compare: equal → adopt, different → conflict. The comparison value (`stableHash`) blanks out creation time and document ID of the PDFs, which are new on every creation.
  - **Customer data:** `<target>/Kundendaten/<YYYY-MM-DD_HH-MM-SS>/` with `kunden.csv`, `auftraege.csv`, `rechnungsausgangsbuch.csv` (BOM, `;`, `csvCell` from `lib/util/util.js` against formula injection). Afterwards `kunden.keep` versions stay (1 to 100, default 8); only folders with exactly this name pattern are deleted, and only those that contain just these three files (otherwise a hint in the status).
  - **Target:** `ziel: 'nas'` = target and access of the NAS copy (`offsite.access()`), `ziel: 'eigen'` (own) = own `target/user/domain` + `receipt_archive_pass`. Passwords never go to the browser (`pass_set`; `belegarchiv`, `receipt_archive_status` are in `ADMIN_PARTS`, `lib/core/settings.js`).
  - **Schedule** (local time of the server, timer every minute): receipts `beleg` (after POST invoice/cancellation/credit note/dunning, collected for 1.5 s; the first time and hourly after an error also by the timer) · `taeglich` (daily) · `woechentlich` (weekly) · `hand` (manual); customer data `taeglich` · `woechentlich` · `hand`. Due = last attempt before the last scheduled time (missed runs are caught up; never run before → right after switching on, within a minute). Separate, because receipts arrive one by one, while a customer data version displaces older ones. Runs go one after another (never two at once).
  - **Status and messages:** `receipt_archive_status.belege|kunden` (last, ok, number new/skipped, conflicts, hints, errors); *Mehr › Status* (row "Belegarchiv"), Home Assistant `belegarchiv_problem`; notification type `belegarchiv` (error once a day, every conflict once; no message on "Jetzt sichern").
- **Dunning** (`dunning`, `lib/billing/dunning.js`, `public/reminder.js`): table `dunnings` (invoice, level 1 to 3, date, payment deadline, fee, open amount, text). Levels payment reminder / 1st dunning / 2nd dunning; settings `dun_days` (waiting days per level, default 7/14/14), `dun_fees` (private customers, default 0/2/2 €, first level always 0, at most 5 € per level), `dun_flat_fee` (flat fee company/club/authority, default and
  maximum 40 €), `dun_pay_days` (10). **Cap** in `lib/billing/dunning-fees.js` (pure functions, unit test `tests/unit/invoicing.test.mjs`):
  `customerKindFrom(to)` recognises private/firma/verein/behoerde from the invoice data (the field `to.kundenart` wins; a real customer type is stored there later),
  `feeFrame({ kind, level, earlier, fees, flatFee })` → `{ suggestion, max, reason }` (suggestion, maximum, reason): level 1 free; private together ≤ 5 €; otherwise the flat fee once
  per invoice (club: suggestion 0). More than `max` → 400 with a reason; `reminder-list` returns per entry `customer_kind` and `fee_rules` (per level). `POST invoices/<id>/reminder` always creates the next level (another level → 409), `GET invoices/reminder-list`, `GET invoices/reminders/<invoice>`, `GET invoices/reminder/<id>/pdf` (receipt type "mahnung" without tax lines; fees of earlier levels as a separate line). Sending through `mail/receipt` with `dunning_id`. Daily notification when a level is due.
- **Build plates per printer:** columns `plates.printer_id` and `plates.size`. With more than one active printer the assignment is mandatory (`requirePlatePrinter` in `lib/db/tables-rules.js`). Selection in the browser through `printerPlatesForPrinter()` (`public/printer.js`): plates of the printer, otherwise those without assignment.
- **Retention "N days" → levels** (`levelsFromCount`, `lib/core/retention.js`): months count from the end of the daily level (for example 58 days really reach back 58 days). Checked for every weekday as "today" in `tests/unit/retention.test.mjs`.
- **Diagnosis recording** (`diagnostics`, on by default, admin only, never through API keys: `ADMIN_ALWAYS`/`API_NEVER` in `lib/auth/auth.js`;
  code `lib/core/diagnosis.js`, `lib/core/diagnosis-redact.js`, `lib/printers/printer-listener.js`, interface `public/diagnosis.js`, button in the printer card):
  - **Flow:** `POST /api/diagnosis/<printer>/start {seconds?}` (old name `sekunden` still works, `lib/http/field-aliases.tsv`; seconds: only 60, 120 or 300, empty = 60, otherwise 400; `LAYERHOLM_DIAGNOSIS_SHORT=1` allows 3 to 10 s in the test server only; 409 if one is already running or the printer is not
    connected), `GET /api/diagnosis/<printer>` (`{ state: 'keine'|'laeuft'|'fertig', seconds, rest_s, entries, bytes, discarded, file_name }`), `POST …/cancel`, `GET …/file` (finished file, 30 min in memory).
    Nothing is stored or sent; the browser saves the file with `saveBlob`.
  - **Listen only:** `lib/printers/printer-listener.js` keeps at most one receiver per printer. It is hooked in at three places where the app
    receives anyway: `httpClient` in `lib/printers/adapters/common.js` (one line: Moonraker, OctoPrint, PrusaLink; key = base URL),
    `onPublish` in `lib/printers/bambu.js` (MQTT, key = printer ID) and, for Creality, a WebSocket class with an additional `message` receiver
    (`subscribeSocket`, through `WebSocketImpl` from `syncPrinters` in `lib/printers/printer-connections.js`). The diagnosis sends nothing and queries nothing.
  - **Redacted** (`createRedactor`, one mapping per recording, same value → same placeholder): serial number, access code/API key/
    password and address from the printer settings are entered beforehand and replaced everywhere (also in the MQTT topic); also by key
    (`KEY_RULES`: sn, ssid, ip, mac, user, token …) and by pattern (IPv4/IPv6, MAC, email, `?token=`, `//user:pass@`, file names in text).
    Print files → `DRUCKDATEI_n.<extension>` (print file), folders → `ORDNER_n` (folder; firmware folders such as `cache`, `gcodes` stay). Base64 from 200 characters and texts
    over 4000 characters are shortened. Limits of the file per started minute 3000 messages or 5 MB, capped at 12000 or 16 MB (`diagnosisLimits`), beyond that counted as `discarded`.
  - **Evaluating the file:** header `printer` (`type`, `type_name`, `model_in_app`, `firmware_reported`/`model_reported` = fields found, with path),
    `adapter_settings` (without secrets), `recording` (`start`, `end`, `duration_s`, `entries`, `discarded_over_limit`, `limit`), `redacted.replaced` (count per kind).
    `app_raw_start`/`app_raw_end` = what the app had collected by then (Bambu: merged state, others: translated raw state in
    Bambu format), `app_values` = every 5 s `{ time, t_ms, values }` from `conn.live()` (what the interface shows), `entries` = `{ time, t_ms, source, kind, data, note? }`
    (`source` = MQTT topic, HTTP path or `websocket`). `format_version` 2 carries these English keys; files with `format_version` 1 (before 16.12.2026) have the German ones (the old names of the keys above: `erstellt`, `drucker`, `adapter_settings`, `aufzeichnung`, `unkenntlich`, "app_rohstand_beginn"/`ende`, "app_werte", `eintraege` with `zeit`, `quelle`, `art`, `daten`, `hinweis`) and are read the same way.
    Comparison: if a value stands in `entries` but is missing in `app_values` (for example CFS slots,
    chamber temperature), the adapter does not read the field or reads it under another name.
  - **Building a test from it:** replay typical messages from `entries[].data` as a dummy. Creality: text to `FakeWS.onmessage` in
    `tests/link-test.mjs`; Klipper/OctoPrint/PrusaLink: answer per `source` (path) in an HTTP dummy; Bambu: MQTT dummy from
    `tests/diagnosis-test.mjs` (`BAMBU_PLAIN`) or directly `summarize(message)` from `lib/printers/printer-state.js`. Expectation = what the tester sees at the printer.
    Placeholders may stay in the test; do not change numbers and states. Only then adapt the adapter ([section 7](code-rules.md#7-code-rules): only by agreement).
  - Tests: `tests/unit/diagnosis.test.mjs` (redaction, listener; trivial values such as None, null, true/false, empty and short numbers up to 4 digits stay and never count as an identifier, `isTrivial` in `lib/core/diagnosis-redact.js`), `tests/diagnosis-test.mjs` (dummies Bambu, Moonraker,
    OctoPrint, Creality; no commands; 403/404).
- **Barcode scan (goods receipt, stocktaking, scan button).** Order in `scanReadCodeFromFile` (`public/scan.js`): built-in
  browser detection for QR and barcodes (`BarcodeDetector`, only Chrome/Edge on Android/macOS), then jsQR, then the own reader
  `public/barcode.js` (EAN-13/8, UPC-A, Code 128: straight lines at three resolutions, then the **rotation search** `bcScanRotated`: image rotated
  in 20 angles; phone photos usually lie 15 to 35° askew; feature `barcode_rotate`), last the printed batch number through local text recognition
  (`lib/labels/label-number.js`, `POST codes/ocr`, feature `label_number`; needs Tesseract like the receipt reader, otherwise 503 and the app stays at
  "Nummer eintippen" (type in the number)). Spellings are unified by `lib/util/barcode.js` (`normCode`: UPC-A 12 → EAN-13, GTIN-14 without a leading 0;
  `codeVariants`: older 12-digit entries are still found; `findBatchesNumber`: "C29/005", also with O/0 and l/1 mix-ups).
  Stocktaking: "Mehrere Fotos auf einmal" (several photos at once; `invScanBatch`), input field for hand scanners with focus on the PC. Tests: `tests/unit/labels-codes.test.mjs`,
  `tests/unit/barcode-rotate.test.mjs` (self-drawn, rotated EAN-13), `tests/barcode-test.mjs` (spellings, older entries,
  text recognition with a Tesseract dummy). Measure on real photos: load a page with `barcode.js` in Edge headless and call `bcReadEanFromBitmap` per photo.
- **Reading the Creality K2 CFS** (`lib/printers/adapters/creality-cfs.js`, fixture `tests/data/k2-cfs-box.json`, tests `tests/unit/creality-cfs.test.mjs` and `tests/k2-cfs-test.mjs`).
  Format from two recordings of a real K2 (12 Dec 2026): `box.T1`…`T4` per unit, inside lists over 4 slots (`color_value` 7 characters with a leading 0, `material_type`
  Creality code, `vender`, `remain_len`), `filament` = letter A to D of the slot in the path, `box.same_material` = [code, colour, [slots], plain text]. Units that are not connected:
  `version` "-1", lists with "-1". Material codes: only 001001 = PLA is occupied, further ones are learned by `cfsSlots` from `same_material`, otherwise "Unbekannt (Code)" (unknown).
  `remain_len` is the remaining length in metres (public research HelixScreen), counts only above 0 and is passed on unchanged, not shown in the interface. Active slot: only if exactly one unit reports a letter.
  On a slot change `filament` is briefly empty (and the nozzle goes to 235/240 °C for purging): `holdSlot` keeps the last slot while printing.
  **Progress:** `display_status.progress` (equal to the printer display, 8 %/14 % in the recordings, `virtual_sdcard.progress` was at 6 %/12 %), as long as 0 the file position.
  **Remaining time:** `estimated_time` × (1 − progress); `/server/files/metadata` and `cur_print_data.metadata` are merged (`mergeMeta`); before that the
  print time was missing and the app extrapolated from the print duration (it stood at 112 min, rose on a slot change). Which remaining time the printer display shows is not in the recordings: untested.
  **Layer:** `virtual_sdcard.layer` stayed at 1 of 21 (up to 14 %), `print_stats.info` is empty, `z_pos` is unusable (5.00, then -0.18). The data hold no reliable source,
  the app keeps reporting the printer's value (untested; extrapolating from the file position would be invented).
  **Untested:** several CFS, original Creality spools with RFID, layer count.
- **Debiting the Creality CFS** (`cfs_debit`, on by default, needs `multi_slot`; `lib/inventory/cfs-debit.js`): Before the print the printer reports `print.filament_used_g` and `print.filament_colors` (adapter `moonraker.js`). Colour no. n in the slicer belongs to CFS slot n (T1A, T1B … = slot 1, 2 …; slot n = unit `floor((n-1)/4)`, place `(n-1)%4+1`); the spool that the app keeps in this slot is charged. If someone orders the colours differently in the slicer, the app books from the wrong spool. If the slot is empty or variety or colour does not fit, the print stays under "Zu erfassen" (to capture). Hooked into `planFor` (`lib/bot/assist-shared.js`), only if no print file with filament is there. Test: `tests/k2-cfs-test.mjs`.
- **Raise3D Pro2 / Pro2 Plus** (`lib/printers/adapters/raise3d.js`, feature `raise3d`, off by default): read only through the local "Remote Access API" (port 10800; switch it on at the printer under Machine › Developer, access password as the code). Login by signature; the password never goes over the wire. GET requests only; the app does not fetch the print file. Not yet tested on a real device. Drawing and type entry are in `public/printer-drawings.js`.
- **Camera gate** (`lib/camera/camera-gate.js`, setting `camera_gate`, on by default): Every camera image of a printer passes this point (time-lapse, photo at the end of a print, camera route, tablet, Telegram, settings test). At most one query at a time per printer (waiting callers get the same image), a minimum interval, after errors a pause with a growing interval; errors are counted. Reason: the H2C tolerates only few connections. Off: every call fetches directly.
- **Encrypted backups** (`lib/auth/encryption.js`, `lib/auth/backup-key.js`, setting `backup_encryption`, admin part only): a password (at least 10 characters) and a recovery code with 130 bits, which appears only once and is never stored. The password itself is not stored; in every package header stands the key wrapped with password and code. The nightly backup writes with the public part; only restoring and migration need the password. The setup can be skipped; until then packages lie in plain text and the overview warns. Switching on demands the confirmation "Passwort und Wiederherstellungscode weg = Sicherung weg" (password and code gone = backup gone). The setting stays current when restoring (`ACCESS_TARGETS` in `lib/db/trash.js`). Its fields are `enabled`, `key`, `since`; the German fields `an`, `schluessel`, `seit` are written alongside as an echo (`lib/auth/backup-setting.js`), so a previous version never sees the encryption as off. On reading, only-new and only-old forms are taken as they are; if both exist and differ, the previous version wrote last and its German fields win (repaired at the next start, `--values-back` writes the old form only). Packages carry `kind` in `layerholm-migration.json`; `art` of earlier packages is still read.
- **Tidying up with a selection** (`lib/core/cleanup.js`, *Einstellungen › Speicherplatz*): six selectable kinds (time-lapse, photos, print archive, print files, queue, backups); receipts, invoices and wish photos cannot be selected. The newest three nightly backups and the newest "Stand vorher" always stay, every deletion is in the log. Test: `tests/cleanup-test.mjs`.
- **Update check and "Problem melden"** (report a problem; `lib/core/update-check.js`, `update-release.js`, `update-prompt.js`, `public/update-prompt.js`; features `update_check` and `melden`): The update check is on by default (a stored "off" stays), asks twice a day (12 hours plus up to one hour of spread, first 1 to 6 minutes after the start, never while no account exists) at the GitHub releases (`redirect: 'error'`, answer capped at 512 KiB, `Retry-After` honoured on 403/429) and installs nothing. GitHub sees the server's address and the user agent. The release text is foreign text: it is reduced to plain text with bold before it leaves the server. Admins get the window "Update verfügbar"; "Später" and "Diese Version überspringen" are stored per account (`settings.update_marks`). "Problem melden" only opens a prefilled address (version, platform, device type, printer models) in the browser; the app sends nothing itself.
