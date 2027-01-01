# Layerholm – Glossary

What is here: terms, finding keys and words with two meanings in the code. What is elsewhere: structure in [architecture.md](architecture.md), rules in [code-rules.md](code-rules.md).

Many terms come from the German interface. Where you find a German word in the UI or in an old identifier, the table gives it in quotation marks with the English meaning; new identifiers are English.

---

## 8. Glossary

| Term | Meaning in the code |
|---|---|
| **„Rolle“** (filament spool) | a spool of filament, `spool` in the code (table `spools`, page `#spool?id=…`, QR `/S/<id>`); never `role` or `roll`. `role` is the user role (`userRole`) or the power role of an outlet (`outletRole`), see "Words with two meanings" below |
| **„Sorte“** (variety) | manufacturer + material + colour (key `hersteller|material|farbe`, `lib/inventory/varieties.js`), with a fixed number, QR `/T/<nr>` |
| **M9** | Owner decision: the app has no guests. Guests, their wishes and messages live in the gateway (own process, own database); the app only syncs state with it ([architecture.md](architecture.md#511-guest-gateway-gateway)) |
| **Barometer** | The "Schulden-Barometer" (debt barometer) at the end of `node tools/check.mjs`: counts of known code debts (long functions, long lines, German identifiers, ...) from `tools/code-state.json`. A count may fall, never rise; a rise turns the check red ([tests-and-checks.md](tests-and-checks.md#3-check-tools)) |
| **„Steckbrief“** (variety profile) | data about a variety (table `sorts`: density, TD value, notes, calibration) |
| **„Deckel“** (lid) | printed QR lid for the spool hub with a running number (`lib/library/lid.js`, QR `/R/<nr>`; from 901 on heat-resistant) |
| **„Fach“** (compartment) | shelf compartment or storage place with a compartment label (`locations`, `lib/labels/compartment-labels.js`, QR `/F/<code>`); in the AMS the place of a spool is also called „Fach“ (slot) |
| **„Lagerort“** (storage location) | table `locations` (nested through `parent_id`, `is_dry` = dry box) |
| **„Unterwegs“** (incoming; „Zulauf“ until 29.12.2026) | ordered but not yet arrived (table `incoming`, draft of the goods receipt) |
| **„Wareneingang“** (goods receipt) | a booked purchase (table `purchases`; spools, hotends and costs hang on it) |
| **„Platte“** (build plate) | print plate (table `plates`, one "is in the printer" per printer) |
| **„Hotend / Düse“** (hotend / nozzle) | table `hotends` |
| **AMS** | Bambu Automatic Material System (multi-colour unit), table `ams_units`, slots on the spool (`ams_unit_id`, `ams_slot`) |
| **HMS** | Bambu error codes (Health Management System), plain-text messages in `lib/printers/hms-texts.js` |
| **„Auftrag“** (order, job) | in the code: a print run reported by the printer (`printer_jobs`, `lib/printing/orders.js`, `createOrderSync`); it is booked as a **„Druck“** (print, `prints`). Beware of two further meanings: the **„Auftrags-Tafel“** (order board) and the invoice source `'auftrag'` mean a **project** (customer order, `projects`, `lib/billing/sales.js`). In new code: *print job* for the printer run, *project* for the customer order |
| **Booking / rebooking** (prints, „Buchen / Umbuchen“) | *capture* = create a print and charge spools (`savePrint`, `lib/printing/prints-capture.js`); *auto-book* = capture a printer job without the app as a print, at start or through the Telegram button (`createPrintBooking`, `lib/printing/print-auto-booking.js`); *rebook* = change or delete a captured print afterwards (`createPrintRebooking`, `lib/printing/prints-rebooking.js`) |
| **„Warteschlange“** (queue) | planned prints (`planned_prints`, `lib/printing/queue.js`) |
| **„Nachtpaket“** (nightly package) | nightly backup package `layerholm-JJJJ-MM-TT.tar` (YYYY-MM-DD; from 3 am, database + purchase receipts + own graphics, `lib/backup/backup.js`, `lib/core/package-info.js`) |
| **„Medienpaket“** (media package) | `layerholm-media-JJJJ-MM-TT.tar`: photos and clips only, **without the database** (`art: 'medien'`); weekly when no full backup runs or when it has failed for more than 14 days (`mediaDue`, `completeBroken`). The NAS keeps the two newest, locally likewise; if the current one is already on the NAS, only one stays locally (`surplusMedia`, `mediaLokalKeep` in `lib/core/retention.js`). Restoring (`importMedia` in `lib/core/package-info.js`) puts back photos and clips only |
| **„Komplettsicherung“** (full backup) | everything like a migration package including library and archive, to the NAS (subfolder "Komplett"), own schedule, never during a print |
| **„Stufen“** (retention tiers) | retention daily/weekly/monthly/yearly (`lib/core/retention.js`) |
| **„NAS-Kopie / Offsite“** (NAS copy) | copy of the backup on a network drive (`lib/backup/offsite.js`, `lib/backup/network-target.js`) |
| **„Belegarchiv“** (receipt archive) | receipts and customer data as files on a share (`lib/billing/receipt-archive*.js`) |
| **„Kaufbeleg“** (purchase receipt) | receipt for a printer or AMS (warranty), `lib/billing/purchase-receipt.js`; the **„Belegleser“** (receipt reader) reads receipts (`lib/billing/receipt-reader.js`) |
| **„Umzug“** (migration) | take everything in one file and restore it elsewhere (`lib/backup/migration.js`) |
| **„Kern“** (core) | the shared object of all core parts (`lib/core/core.js`); `core` in the code (type `CoreContent`); `createCore` returns `CoreApi` to `server.js` |
| **Core part** („Kern-Teil“) | factory with the parameter `core` from the list `PARTS` in `lib/core/core.js` (for example `createPrintCosts`): reads from the core and registers itself |
| **Extra module** („Zusatzmodul“) | larger module with its own file and its own dependencies (`create…({ db, … })`) that sets up a core part (mostly `createExtraModules`, `lib/core/extra-modules.js`), for example maintenance, library, sales |
| **„Werkbank“** (workbench) | `stockWorkshop` (English `workbench`; the old name stays in existing code, new names start with `workbench…`) (`lib/inventory/stock-workshop.js` + `stock-workshop-tables.js`): print wishes, calibration values, small parts, humidity, label helpers. In `server.js` it gets every API request before `handleApi` |
| **stockplus** | API area `/api/stockplus/…` of the stock tools (`lib/inventory/stock-tools.js`: leftover use, colour search, comparison, batch …); counterpart `druckplus` = print statistics |
| **assist** („Helfer“) | `createAssist` (`lib/bot/assist.js`, shared `assist-shared.js`): helpers around printers and stock: drying hints, idle shut-off, booking a print, start check, HMS texts; `assist` in the core, `core.late.assist` for earlier parts |
| **`comfort`** | API area `/api/comfort/…` (`lib/core/comfort-routes.js`): monthly report, ZIP export, start page and bar per user |
| **„Leiste“** (tab bar) | own bar at the bottom (phone) or at the left (tablet) per user account, feature `bottom_bar` (`lib/core/toolbar.js`, `public/tabbar.js`); without an own choice it is preset per user role (`toolbarDefault` in `public/tabbar.js`, role `workshop`: tablet, board, calendar, printers, AMS, filled up with `MAIN_TABS`); admins set it under *Darstellung* (appearance), everyone else under *Mein Konto* (my account) (`toolbarAccountSection`) |
| **„werkstatt“** | three meanings: (1) the user role `workshop`, shown as „Werkstatt“ (may change, may not administer, `lib/auth/auth.js`); (2) the **„Werkbank“** `stockWorkshop` (see above); (3) the **workshop tablet** („Werkstatt-Tablet“, page `#tablet`, `public/workshop-tablet.js`, feature `tablet`). When in doubt write "role Werkstatt", "workbench" or "tablet"; in code `userRole` (value `'workshop'`), `workbench…` or `tablet…`, never just `workshop` |
| **Feature** („Funktion“ in the app) | an area that can be switched off, from `lib/core/features.js` |
| **User roles** („Rollen der Benutzer“) | `admin`, `workshop` („Werkstatt“), `view` („Nur ansehen“, view only) from `ROLES` in `lib/auth/auth.js`, plus `guest` for the shadow accounts of gateway guests: `userRole` in the code, not to be confused with filament spools (`spool`) |
| **„Kundenart“** (customer type) | field on the customer: private person, company, club, authority (`customers.customer_type`, until NAMES_VERSION 5 `kundenart`); controls the dunning fees (`lib/billing/dunning-fees.js`) |
| **„Unkostenbeitrag“** (cost contribution) | money a friend gives for a print, kept as a note (feature `expense_share`, table `overhead_contributions`, page `#overhead`, `public/overhead-costs.js`); admin only, no receipt |
| **„Stand-Link“** (status link) | public read-only link of a project `/a/<key>` (feature `guest_link`, column `projects.public_token`); never "Gäste-Link" (guest link) in the app |
| **„Tafel“**, **„Kalender“** (board, calendar) | planning overviews of the projects (switches `board`, `calendar`), belong to every kind of use |
| **„Auslaufmodus“** (run-out mode) | invoicing feature off (for example after "Nur für mich"): receipts are read-only; an admin keeps booking and dunning open invoices (`runoutAllowed`) |
| **Review ID** („Prüf-ID“, scheme) | `<role><no>d<pass>-<no>`, for example `bt11-3` (operations, run 11, finding 3) or `a11c-4` (attacker, run 11, part c, finding 4). The reports are not in the repository; the comment in the code states the reason itself |
| **Review IDs** („Prüf-IDs“) in comments | Findings from the review runs (the reports are not part of the repository): letter = reviewer, number = run, then a running number. **A** attacker (A8a/A8c = partial runs in run 8), **F** domain tester, **J** junior developer, **BT** operations, **K** compliance (law, data protection), **D** designer/art director, **L** lay user. Example: `K6-8` = compliance, run 6, finding 8; a lower-case letter after the number is the pass (`F9b-07` = domain tester, run 9, 2nd pass). Exceptions from early runs: `A1-…`/`A2-…` with "Prüflauf 6/7" in front = attacker agent 1 or 2 (the number is the agent there, not the run), `Lb6-…` = lay user (run 6, part b), `N…`/`M…` = finding numbers of early runs without an agent letter (the run stands in front, for example "Prüflauf 29.11., N1", "Prüflauf 4, M2"), "Konzept 01.12., Etappe n" = rebuild after the concept of 1 December. **Rule:** The comment gives the reason so that it is understandable without the reports (which are not in the repository); the ID is only a pointer behind it. `node tools/code-check.mjs` measures this (measure `befund`): a comment with a key and fewer than five words of reason counts against the state, which may not rise. The explanation of the keys is also in the header of `tools/code-check.mjs`. |
| **Old name block** (`# B4`, `# D3` …) | the lines of one package in `lib/http/field-aliases.tsv`: old request fields that still work until the release after next. Each use is counted on "Mehr › Status › Alte Namen". Answers carry the new names only |
| **Legacy file** (`aliases-pN`, `names-pN`, `values-pN`, `steps`) | old German names as data, one file per package (N = 2 to 6): aliases for routes, fields, variables, switches and commands; database renames; stored value maps; the reserved version numbers. The only place where German names may stay besides alias tests and `tools/german-visible.tsv` |
| **Visible word** (`tools/german-visible.tsv`) | a German word that users see or type (Telegram word, hash route), listed with file and reason; never a name used only inside the program |

**Words with two meanings (R26).** Some German words became the same English word when the code was renamed. `node tools/ambiguous-names.mjs` (step "namen" of the chain, test `tests/unit/repo-guards.test.mjs`) reports every new identifier
(function, class, variable, parameter) whose word part is ambiguous and that carries no clarifying addition:

| Word in the name | meant | write instead |
|---|---|---|
| `role`, `roles` | user role, power role of an outlet (`roleOf`) or filament spool | `userRole`, `outletRole`, `spool` (the additions `user`, `guest`, `admin`, `auth`, `spool`, `filament`, `outlet`, `power`, `printer` clarify the name) |
| `roll`, `rolls` | filament spool | `spool`, `spools` |
| `workshop` | workbench (`stockWorkshop`), workshop tablet or user role "workshop" | `workbench…`, `tablet…` or `userRole` |

The existing count is in `tools/ambiguous-names-state.json` and may only shrink: whoever renames an old name lowers it with
`node tools/ambiguous-names.mjs --lower-state`; new names from the list are red. Further words (for example `order`) go into `RULES` at the top of the file.
When renaming, database columns, API paths, setting keys and values such as `'workshop'` stay untouched.
