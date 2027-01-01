# Layerholm – Checklists

What is here: step-by-step lists for recurring changes (new field, new feature, new printer type, tracking down a bug). What is elsewhere: structure in [architecture.md](architecture.md), rules in [code-rules.md](code-rules.md), checks in [tests-and-checks.md](tests-and-checks.md).

---

## 6. Checklists

### New field on a spool (`spools`), from the database to the interface

Example to follow: the field `lot` (batch). Search the code for the whole word: `\blot\b` (`lot` alone also matches
`slot`). `lot` goes through steps 1 to 5 and 10 (traceability) and also appears in the label photo (`lib/labels/label-photo.js`)
and in the stock tools (route `stockplus/batch`, `lib/inventory/stock-tools.js`). `lot` does **not** have steps 6, 7, 9 and the
Spoolman/Home Assistant output from 10 (CSV export `exportCsv('stock')`, import `toSpools`/
`spoolmanRows`, sample data, Spoolman, HA). Those are the places a new field gets only when needed.

0. **A text column** also gets a line in `lib/util/name-fields.js` (can a person's name stand there, and what happens to it on deletion);
   `tests/name-search-columns-test.mjs` turns red without it.
1. **Database:** in `lib/db/schema.js`, in a `migrate()` step, `addCol('spools', 'field', 'TEXT')` (for example next to
   `addSpoolSortAndQuoteColumns`, whose columns are one line each in `SPOOL_AND_SORT_COLUMNS`; never reorder an existing step). Then run
   `node --test tests/unit/app-schema-upgrade.test.mjs`: it compares a new database with an upgraded one.
2. **Server validation:** add `field: '<type>'` to `TABLES.spools.fields` in `lib/db/tables.js`. Otherwise
   `cleanRecord` discards the value on create and update. Special rules (dependent fields) go in `prepareSpoolUpdate`/`prepareCreate`
   (`lib/db/tables-rules.js`). The types are the keys of `VALUE_CLEANERS` in the same file; a `!` at the end makes the field required:
   `text`, `date`, `int`, `days` (never empty), `money`, `price`, `vat`, `url`, `hex`, `hexlist`, `serial`, `hotendserial`, `num`, `amount`,
   `amount_nonneg`, `bool`, `boolnull`, `dry`, `quantity`, `pack`, `extra`, `customer_type`, `printers`.
   A misspelled type does not show: no check fails, the value is just never stored. `int` and `num` also take negative numbers (`-3`):
   give the field its range in `RANGES` of `lib/db/table-numbers.js`.
   Give the field its German name in `lib/util/field-labels.js`, otherwise error messages show the user the internal name.
3. **Types:** `@typedef` of the spool in `public/types.js` (the server reads `DbRow` from `lib/core/types.js`; nothing to do there).
4. **Form:** `FIELDS.spools` in `public/stock-basics.js` (`k`, `l`, `type`, `hint`; `feat: 'key'` when the field
   belongs to a feature that can be switched off).
5. **Display:** spool card `public/spool-card.js`, stock list `public/stock-list.js`, search and filter there if needed.
6. **CSV export:** one line at the **end** of `STOCK_CSV_COLUMNS` in `lib/util/import-export.js`, so that the columns in the tables people already use keep their place (used by `exportCsv('stock')`; route `exportRoute` in
   `createImportRoutes`, same file).
   "Everything as ZIP" (`lib/backup/data-export.js`) takes all columns automatically.
   The import has to know the column by its heading (step 7), or `tests/csv-round-trip-test.mjs` turns red; a column that is left out on
   purpose gets a line with the reason in `NOT_IMPORTED` there.
7. **CSV/Excel import:** in `lib/util/importer.js` the column-name detection (`COLS`: field → possible column headings),
   the label (`COL_LABELS`) and the transfer (`toSpools`, for Spoolman `spoolmanRows`); `INSERT INTO spools (…)`
   in `createSpoolInserter` of `lib/util/import-helpers.js` (the duplicate key stands there too), template `public/templates/import-spools.csv`.
8. **Backup and migration:** nothing to do. Packages contain the whole database (`lib/core/package-info.js`).
9. **Sample data:** `seedSpool` in `lib/core/demo-seed.js`, if the field should be visible when trying out the app.
10. **Check further outputs:** Spoolman interface `lib/inventory/spoolman.js` (mapping of the spool), traceability
    `traceSpool` in `lib/http/routes-stock.js`, Telegram bot `lib/bot/bot-stock.js`, MCP `lib/ai/mcp.js`, Home Assistant
    `lib/core/extra-modules.js` (`haStockEntities`). Hide sensitive values for "Nur ansehen" (view only).
11. **Help:** keyword in `public/help-data.js`.
12. Tests: a test script that creates the field, changes it and finds it again in the export; `code-check` + `type-check`.

Alternative without a code change: **extra fields** (feature `custom_fields`, `lib/core/extra-fields.js`), with values as JSON in
`spools.extra`.

### New feature that can be switched off, with its own page

Model: repairs (`repairs`).

1. `lib/core/features.js`: entry in `FEATURES` with `key`, `group` (group: section in *Einstellungen › Funktionen*),
   `title`, `description`, `routes: ['pagename']`; `defaultOn: false` if it means storage, network access or danger,
   or is meant for few people only. The place in the list is the place in the interface.
2. Server module `lib/<name>.js` as a factory `create<Name>({ db, HttpError, send, readBody, featOn, … })` with
   `handle(req, res, parts)`. Own tables with `CREATE TABLE IF NOT EXISTS` in the factory and in the list at the top
   of `lib/db/schema.js`.
3. Lock when the feature is off: a line `<area>: { keys: ['<key>'] }` in `LOCK_PER_AREA`
   (`lib/core/feature-lock.js`). Then `/api/<area>/…` answers with 404, without code in the module. If another
   feature needs the same area, name both keys (OR).
4. Create it in `createExtraModules` (`lib/core/extra-modules.js`, `featOn: (k) => featOn(k)`); add the module to its
   `Object.assign(core, …)` and as a `@property` in `CoreExtraModules` (above it), and wire it in `areaHandler`
   (`lib/http/routes-table.js`): `name: ({ req, res, parts }) => modul.handle(req, res, parts)`.
5. Rights: a line in `PARTS` (`lib/auth/rights.js`) that names the area of the new first path part (`'own'` = the role alone decides); without it an account with rights per area cannot write there, and `tests/unit/rights.test.mjs` turns red. Admin only? Rule in `ADMIN_ONLY` (`lib/auth/auth.js`); also block customer and business data in `viewerAllowed`;
   if it controls devices, in `API_NEVER`. Log name in `AREAS` (`lib/http/audit-words.js`). Enter the area in `RATING`
   (`tests/unit/access-rights.test.mjs`); without an entry the test is red (the rights are a block list).
6. Browser: `public/<name>.js` with its own prefix (line `// Prefix: …` in the header), a `render…` function, at the top
   `if (!feat('<key>')) { … switched off …; return; }`, at the end `ROUTES.<page> = render…;`.
   Entry in `public/index.html` (group 4); then `node tools/browser-scripts.mjs` (writes `tools/type-check/tsconfig.browser.json`).
7. Navigation: five lists, as needed: `ROUTES` (page), `SUBNAV` (tabs at the top) and `MAIN_TABS` (bar at the bottom) in
   `public/router.js`, `MORE_GROUPS` (tiles) and `MORE_MENU` (menu and side menu on a PC) in `public/more.js`; plus
   the help entry in `public/help-data.js` and the page in `routes` of the `FEATURES` entry (otherwise
   `routeOff` does not hide it).
8. Check: `check-features.mjs`, `global-names.mjs`, `code-check.mjs`, `type-check.mjs`; a test script with the feature
   on and off (404), easiest as a case in `tests/feature-lock-test.mjs`.
9. Findability: the switch needs a link in `SETTINGS_PLACES` or `PAGE_PLACES` (`lib/core/features.js`), or an entry in `NOTHING_ELSEWHERE` of
   `tests/unit/findability.test.mjs` when there is nothing to set up.
10. A new figure that counts prints as succeeded or failed uses the conditions of `lib/db/open-print.js`. Without them a print whose outcome is still open counts as one of both.

### New field on the account or new event of the guest gateway

The gateway is a separate program ([section 5.11](architecture.md#511-guest-gateway-gateway)). A field touches several places, and one of them makes it disappear **without a message**.

1. **Database:** `SCHEMA` in `gateway/lib/db-schema.js` is frozen at `BASE_SCHEMA` (6). A new column or table is a step in the list `STEPS` of `gateway/lib/db-steps.js`: `{ version, run, back }`.
   - `run(db)` has to be safe to repeat: `addColumn(db, table, column, definition)`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`. A new table gets no foreign key.
   - `back(db)` is only needed when the previous gateway cannot work with the change; a rollback of the update calls it (`install.sh`, `rollback-windows.ps1`).
   - Raise `SCHEMA_VERSION` in `gateway/lib/db-schema.js` to the number of the new step. Never change a released step.
   - Freeze the schema of the version released before as `tests/fixtures/schema/gateway-schema<N>.sql`. `node --test tests/unit/gateway-schema-steps.test.mjs` upgrades each of these files and compares columns, indexes and defaults with a new database.
2. `gateway/lib/accounts.js`: handle the field on create, read and change.
3. `gateway/lib/commands.js`: input validation of the app's commands and the `SELECT` in `capsule` (the column list is fixed there).
4. `layerholm/lib/gateway/gateway-link.js`: `checkCapsuleAccount` builds the answer from a **fixed list**. A new field is missing in the app's capsule without anyone noticing until someone looks for it.
5. Guest pages (`gateway/public/`), if the field is visible.
6. Tests: `tests/unit/gateway-sign-in.test.mjs`, `tests/gateway-accounts-test.mjs`, `tests/gateway-app-test.mjs`. Control check: set the field in the gateway and verify that it arrives in the app's capsule.
7. A new **event** must match `^[a-z_]{1,40}$` and be processed in `gateway-link.js`. Otherwise `checkEvent` rejects the whole page.
8. Change shared files (`signature.js`, `protocol.js`, …) only in `layerholm/shared/` and bring the copies up to date with `sync-check.mjs --write` (write).

### New field on a wish of the guest gateway

A wish field lives in many places in two programs. If you forget one, the field is lost without a message (example from review run 11: `wunsch_bis` did not arrive in the app). Go through the list from the gateway to the interface:

Gateway (`gateway/`):
1. `lib/db-steps.js`: column in a new schema step (see checklist "New field on the account", step 1).
2. `lib/wish-input.js`: field in `FIELDS`, validation and limit; it is the first place where a guest value is rejected.
3. `lib/wishes.js`: create and change (`INSERT` and `UPDATE` with a column list).
4. `lib/wish-data.js`: view for the guest and `wishEvent` (payload to the app).
5. `lib/wish-sync.js`: answer to `GET /sync/wish` and `/sync/reconcile`.
6. `lib/rebuild.js`: accepting the wishes the app sends back on a rebuild.
7. `lib/info.js`: information about the guest.
8. `public/guest-new.js` and `public/guest-wishes.js`: input and display.

App (`layerholm/`):
9. `lib/gateway/gateway-wish-form.js`: strict validation of the gateway data, with own limits (do not take over the gateway's limits; the app validates for itself).
10. `lib/gateway/gateway-wish-import.js`: `INSERT` on create **and** `UPDATE` on change (the guard test in `tests/unit/gateway-wishes-changes.test.mjs` checks the `UPDATE` columns).
11. `lib/inventory/stock-workshop-tables.js`: column of the table `wishes` including migration; a new table also goes at the end of `tests/fixtures/schema/app-schema.sql` once it is released.
12. (Removed: the guest accounts moved to the gateway, see "M9" in the glossary. The numbers stay so that older notes still match.)
13. `lib/gateway/gateway-rebuild-steps.js`: send the wishes back on rebuild.
14. `lib/gateway/gateway-info.js` and `lib/guests/guest-info.js`: information about both parts.
15. `lib/printing/print-wishes.js` and `lib/guests/wish-guest.js`: output of the wishes to admin and guest.
16. Interface: `public/print-wishes.js` (admin); the guest interface lies in `gateway/public/`.
17. Tests and docs: `tests/unit/wish-consistency.test.mjs` checks that every guest field appears in the files named, so enter a new field there. Add a test that follows the field from the gateway into `wishes` and back, and extend this list when a place is added.

When the field changes, the protocol often changes too: rule and table at the end of `layerholm/shared/protocol.js`.

### New simple setting (one value in `settings`)

Required:

1. Default value in `DEFAULT_SETTINGS` (`lib/db/schema.js`).
2. Key in `SETTING_KEYS` (`lib/core/settings.js`). If it is missing there, `PUT /api/settings` answers 400 "Unbekannte Einstellung" (unknown setting).
3. Input validation: `biz_*` and entries from `TEXT_SETTINGS` count as text, `SETTING_NORMALIZERS` check limits and form (whole numbers with limits are entries of `lib/core/setting-limits.json`), everything else counts as a number.
   - A number also needs its key in `PLAIN_NUMBERS` (amounts: `MONEY_NUMBERS`) in `lib/core/stored-numbers.js`, so that a damaged value in the database falls back to the default. `tests/unit/stored-numbers.test.mjs` reports a number with a default or with limits that is missing there.
   - A number written directly into `DEFAULT_SETTINGS` or into code counts as a magic number and turns `code-check` red: name it as a constant in capitals or put its limits into `setting-limits.json`.
4. Input field and saving in the file of the matching form. `public/settings.js` is full (`code-check` turns red with every added line): a new form gets a file of its own like `public/settings-power.js`, named in `public/index.html`, `tools/type-check/tsconfig.browser.json` and `tools/module-map.json` (then `node tools/module-map-doc.mjs --write`), and is called in a group of the settings page.
5. The key in the type `SettingsView` (`public/pages.js`), otherwise the type check of the browser turns red.
6. Who may read it: `lib/core/settings-audience.js` (a test turns red without it). A value the page needs for "Nur ansehen" must not stand among the staff keys, that role gets `undefined` for them.
7. Name for error messages: `lib/util/field-labels.js`, otherwise the message shows the internal key.
8. Test: save the value, limits, an invalid value, the default after a fresh install.

When needed:

- Secret: if the name ends in `_pass`, `_password`, `_token`, `_secret`, `_key` or `_code`, `SECRET_KEY` (`lib/core/setting-save.js`) recognises it by itself. The browser then gets only `<name>_set`, and restoring an old backup does not bring it back.
- For administrators only: `ADMIN_PARTS` in `createSettingsForBrowser` (`lib/core/settings.js`), and `lib/core/view-visibility.js` if "Nur ansehen" should hide it.
- Value for the guest gateway: `GATEWAY_SETTING_KEYS`.
- Jump from the search `public/settings-jump.js`, help text `public/help-data.js`.
- Yes/no value: `YES_NO` (`lib/core/settings.js`), otherwise the app stores 5 or 0.5.
- A stored name is not renamed: the way back to v2026.12.29 reads the database as it is (`tests/unit/schema-way-back.test.mjs`).

### New environment variable

Required:

1. Read it with `environment('NAME')` (`lib/core/environment.js`): this reads `LAYERHOLM_NAME`. Only the existing names from the table in [tests-and-checks.md](tests-and-checks.md#2-run-locally) stay without the prefix (for example `PORT`, `HOST`, `DATA_DIR`, `NO_BOT`, `TZ`, `GATEWAY_*` of the gateway, `SUPERVISOR_TOKEN` of Home Assistant); the code reads them with `process.env` and they are not renamed. Every new variable is called `LAYERHOLM_<NAME>`.
2. A row in the table "Environment variables" in `docs/tests-and-checks.md` (§2). `tests/unit/doc-state.test.mjs` checks both directions: every variable that is read appears there, and every variable listed there is read.
3. An entry in `layerholm/OPERATION.md` if operators should set it.

When needed: `docker-compose.yml`, `install.sh`, `gateway/lib/config.js` (for the gateway), the Windows files, README and SECURITY. A rename also needs an entry in `shared/legacy-env.tsv` (the gateway gets a byte-identical copy in `gateway/lib/`, `shared/sync-check.mjs` checks it).

### New file in `lib/`

1. Enter the file in `tools/module-map.json` under its folder (`files`, for the interface also `ui`). Otherwise `tests/unit/module-map.test.mjs` is red.
2. The map is the source. The folder table in `docs/architecture.md` §5.10 is generated from it: `node tools/module-map-doc.mjs --write`. The topic list in §5.3 is maintained by hand and names only the most important files; the test checks there only that every name given still exists.
3. Never put a file of `lib/` loose in the root folder; put it in a subject folder.

### New table

1. Where does it belong? General data → `migrate()` in `lib/db/schema.js` (`CREATE TABLE IF NOT EXISTS` in a new
   step **at the end** of `migrate`); only for one module → in its factory and in the list at the top of `lib/db/schema.js`.
   The tables of the first version are in `lib/db/schema-tables.js`; leave them as they are. After a release, append the new `CREATE TABLE`
   to `tests/fixtures/schema/app-schema.sql` (existing statements are never edited).
2. Indexes for frequent queries in `ensureIndexes` (`lib/db/schema.js`).
3. Is simple read, create, change and delete enough? Entry in `TABLES` (`lib/db/tables.js`). Then `/api/<table>`
   exists including the recycle bin without further code. Otherwise write own routes (checklist above).
4. Export: sheet name in `NICE` (`lib/backup/data-export.js`); credentials and internal counters in `SKIP`, columns in `SECRET_COL`.
5. Sample data and reset: `lib/core/demo.js`. Tables that should stay on reset go in `NEVER` or `SETUP`;
   references in `REF`.
6. Check rights (`lib/auth/auth.js`), log name (`AREAS` in `lib/http/audit-words.js`), tests.

### New printer type (new connection)

Example to follow: `prusalink` (case-insensitive search in `layerholm/lib` and `layerholm/public`) or `creality`
(connection in its test phase, behind a feature switch). Since `lib/printers/printer-types.js` there is **one list**: `IFACES`,
`missingText`, `SEND_IFACES`, `controlCaps`, the ports of the diagnosis and `send_ext` of the queue are derived from it
(header of `lib/printers/printer-types.js`). Only what step 4 below names is still maintained by hand.

1. **Entry in `PRINTER_TYPES`** (`lib/printers/printer-types.js`): name, port, the text "… eintragen" (`fehlt`, "enter …"), default model, `http`,
   sending (extensions, port) and control, a feature switch if needed. New model codes in `PRINTER_MODELS`.
2. **Adapter** `lib/printers/adapters/<type>.js`: `create<Type>({ getConfig, onReport, getSpool, log })` with `start`,
   `stop`, `restart`, `live`, `raw` (Bambu message format), `fetchFile`, `snapshot` (list in the header of
   `lib/printers/adapters/index.js`); HTTP adapters use `createPoller` from `common.js`. Add `isConfigured(cfg)` and
   the entry `create` in `lib/printers/adapters/index.js`. Sending: upload function in `lib/printers/print-send.js`.
3. **A test shows the rest:** `node --test tests/unit/printer-types.test.mjs` compares the browser lists
   (`DRAWING_IFACES` in `public/printer-drawings.js`, `SETTINGS_PRINTER_PICK_MISSING` in `public/settings.js`,
   `SETTINGS_EV_IFACE_DEFAULT_MODEL` in `public/settings-events.js`) with the list and reports what is missing.
4. **Remaining list, not (yet) covered by the test, check by hand:** search in the home network (`lib/printers/discover.js` ports and detection per
   port, `registeredPrinters` with fixed ports in `lib/printers/printer-address.js`, texts `settingsFindPrinters…` in `public/settings.js`);
   import from other programs (`importIfaceFor` in `lib/util/import-export.js`, fixed model-to-type rule); manufacturer links of the
   maintenance (`public/maintenance.js`); help texts with search words (`public/help-data.js`); enumerations in texts
   (`lib/printing/queue.js`, `lib/printers/print-send.js`, `lib/core/features.js`, `public/setup.js`, `public/queue.js`,
   device list in the handbook `docs/handbook.md`, `INSTALLATION.md`/README); comment on `printers.iface` in
   `lib/db/schema.js`, `@property iface` in `lib/core/core.js`.
5. **Test phase:** own key in `lib/core/features.js` (group `expert`, `defaultOn: false`), in the entry in `PRINTER_TYPES`
   and through `feat` in `DRAWING_IFACES` (pattern `creality`).
6. **Tests:** without real hardware only with a dummy (fake Moonraker in `tests/link-test.mjs`, sending in
   `tests/send-test.mjs`). Rule from [section 7](code-rules.md#7-code-rules): make existing adapters more readable only, do not change their behaviour.
7. **Diagnosis:** HTTP adapters through `httpClient` (`common.js`) report their answers to `lib/printers/printer-listener.js` automatically;
   an adapter with its own connection needs a hook (`rawReport(keyPrinter(pid), source, data)`, pattern
   `lib/printers/bambu.js`) or a submitted class such as `subscribeSocket` (Creality).

### New kind of phone notification

1. `lib/mail/notifications.js`: entry in `NOTIFY_TYPES` with the German label for the settings. The key is English. The switch in the settings and the choice for Telegram and ntfy come from this list by themselves.
2. Send it where the event happens: `notify('<kind>', key, { title, text })`; `key` suppresses repeats until `clearNotify(key)`. A module that does not know the core gets `notify` as a dependency.
3. A feature that can be switched off: send only with `featOn('<key>')`.
4. Users who should know about it: keyword in `public/help-data.js` and a sentence in `docs/handbook.md` next to the other notifications.
5. `node --test tests/unit/notify-types.test.mjs`: every listed kind is sent somewhere, every sent kind is listed, each can be switched off. `lib/mail/notify-words.js` only translates old names of older versions; a new kind needs nothing there.

### New field at a product (finished parts, tables `products`, `product_variants`, `product_parts`)

1. Column in `ADDED_COLUMNS` (`lib/inventory/product-tables.js`), check of the input in `lib/inventory/product-input.js`, there also the `@returns` type.
2. Both column lists and the default variant in `lib/inventory/product-edit.js`. Without it there, a new product without variants cannot be saved.
3. Form and `proddSignature` in `public/product-dialogs.js`, type `Prod` in `public/product-stock.js`.
4. Confidential value: `productForView` (`lib/inventory/product-routes.js`). It is a list of what to leave out, so "Nur ansehen" sees everything else.
5. Text column: `lib/util/name-fields.js` (a test turns red without it). The export takes every column by itself.
6. A new table or column must be additive, so that v2026.12.29 still runs on the data: nothing removed or renamed, no new NOT NULL column without a default (`tests/unit/schema-way-back.test.mjs`).
7. Test, and the help text in `public/help-data.js` if the user has to know the field.

### New dashboard tile

1. `GLANCE_TILES` in `lib/core/glance.js`: `id`, `feats` (at least one on; `[]` = always), `also` (on as well), `area` (first part of the API path of the page with the same data; it decides who sees the tile), `method` if only those who may act should see it.
2. A loader with the same id in `createTileLoaders` (`lib/core/glance-tiles.js`). Read only what the app already holds. Do not catch errors: the page then says "Gerade nicht verfügbar." instead of pretending that there is nothing.
3. `public/glance.js`: `GLANCE_TITLES`, `GLANCE_LINKS`, `GLANCE_BODY`.
4. When the tile repeats entries of „Wartet auf dich“, add it to `GLANCE_REPEATS`.
5. Update the list of tiles in the description of feature `overview` (`lib/core/features.js`) and in the help.
6. Tests: `tests/unit/glance-wiring.test.mjs` turns red when a part is missing; the content goes into `tests/glance-dashboard-test.mjs`.

### New source of „Wartet auf dich“

The steps stand in the header of `lib/core/waiting-sources.js`. In addition:

1. Put the source id into a section of `WAITING_KINDS` (`public/waiting.js`), otherwise it appears under „Drucker und Drucke“.
2. `tests/unit/glance-wiring.test.mjs` checks the feature keys and the section; `tests/waiting-list-test.mjs` shows that the entry appears, leads there and vanishes.

### New field with personal data (customers, guests, wishes, projects, contributions)

A person can ask for everything stored about them and can have it anonymised. A new column needs both decisions.

1. Add the column as usual (see "New table" and the field checklists).
2. Run `node tests/personal-columns-test.mjs`. It turns red for the new column and names the code lists to change (information about a person, anonymising).
3. Enter the decision in `DECISIONS` of that test: `shown` or `gone`, otherwise a sentence that says why not.

### Tracking down a bug in a calculation

1. Where is the calculation? Print costs: pure functions at the top of `lib/printing/print-costs.js` (`pricePerGram`, `hoursCosts`,
   `withSurcharge` …), combined in `computeCost`; cost rates in `costRates`. Invoices: `split` and `linesFor`
   in `lib/billing/invoice-blocks.js`, cancellation amounts in `cancelAmounts` (`lib/billing/invoice-issue.js`). Retention:
   `lib/core/retention.js`. Receipt reader: `lib/billing/receipt-reader/rules.js`. Quote per project: server `projectQuote`; the
   rest (working time, margin, VAT, rounding) is calculated live by the interface in `public/projects.js`.
   `tests/unit/print-costs.test.mjs` holds every rate and rounding of the print costs with values worked out by hand: run it first, a red test
   names the rule. `tests/cost-sums-test.mjs` does the same for the sums of step 5.
2. Reproduce the case: first write a **unit test** in `tests/unit/` that shows the bug (work out the expected value by
   hand and write it down as a comment), then fix it.
3. Always round with `round2` (`lib/util/util.js`, commercial rounding through `toPrecision(15)`), never `toFixed` for calculating; inputs with a
   comma through `parseAmount`/`parseNumber`. Mind the order when summing (`costsSum` does not round).
4. Test anything date-dependent with a fixed "today".
5. Cost sums over prints appear in several places, each as its own SQL query over `prints.cost_total`.
   Whoever changes one checks the others too: `lib/billing/evaluations.js` (projects, period, failed prints), `lib/printing/prints-list.js`
   (sum row of the list, projects), `lib/printing/print-costs.js` (per printer), `lib/printing/print-statistics.js` (months, total),
   `lib/billing/period-compare.js` (comparison of two periods), `lib/printing/printer-profit.js` (earnings per printer: `cost_total` without the markup), `lib/printing/prints-archive.js` (average cost per file), `lib/billing/metrics.js` (Prometheus), `lib/billing/month-review.js` (month review: cards of a month), `lib/billing/monthly-report.js` (monthly report: the message
   that is sent), `lib/billing/sales.js` (person list, order board, projects), `lib/printing/print-wishes.js` (costs per wish), `lib/util/import-export.js` (CSV of the prints). Projects also carry the cost of finished parts
   taken from stock: `lib/inventory/project-stock.js`, worked out in `lib/inventory/product-costs.js`. Exception:
   "Materialwert verbraucht" (material value used) in `lib/billing/evaluations.js` is calculated from `usage_log` with the **current** spool price, not
   with the `cost_total` stored at print time. A difference between the two is therefore not a bug.
6. After the fix: `node tests/all.mjs`, `code-check`, `type-check`.
