# Layerholm: rebuild plan (REFACTOR)

What is here: the rebuild plan with the owner's decisions, the state and the findings of the outside review. What is elsewhere: structure of the code in [CONTRIBUTING.md](../CONTRIBUTING.md), why things are built this way in [decisions.md](decisions.md).

This file is the one list for all rebuilds: the outside review of 14.12.2026 (R1 to R31) and the move to English names under the surface (R32).
When an item is done, it goes into the table "State" with its commit. When everything is done, the result moves into the changelog and the file is removed.

## Decisions of the owner (14.12.2026)
| Question | Decision |
|---|---|
| Does `pforte/` (the gateway) move to `layerholm/pforte/`? (R1, R2, R4) | Yes |
| Node 24 as the only requirement, check command through `npm test` / `npm run check`? (R8) | Yes, without npm packages in the program |
| PDFs and `tools/global-names.md` in Git? (R12) | PDFs stay, the name list goes |
| Generate or compare package lists? (R17) | Comparison test |
| Length limit per file? (R22) | Yes, 1 100 lines, the stock may only fall |
| Target values (R23, R29, R31, R26) | Factories over 150 lines from 86 to 70 · warning from 30 days · permissions 0600 and 0640 · the checker reports double meanings in new files |
| Folder move in `lib/`? (R21) | Yes, together with R32, so every file moves only once |
| Move from the earlier version (R25) | Remove at once. All installations already run as Layerholm. Exception: the fixed bytes that existing data is encrypted with stay unchanged. |
| Language under the surface (R32) | English: files, folders, identifiers, database, settings, environment variables, API paths. Code comments and developer docs are English (owner 15.12.2026; the stock is converted later in the English project). Interface, messages, help and booklets stay German for users. |

## R32 · English under the surface
**Stock (rough):** about 195 of 330 files in `lib/` with a German name · about 15 folders in the data folder (`kaufbelege`, `bibliothek`, `zeitraffer`, host folder `./daten`) · about 50 environment variables (`PFORTE_AKTIV` …) · about 17 tables and 40 to 60 columns · stored state values (`neu`, `lager`, `leer`, `eingeladen`) · several dozen setting keys · about 25 of 114 API paths · gateway pages and sync (`/gast`, `/sync/stand`) · about 19 % of the functions. The scale firmware already uses `/api/scale/*`.
**Rules:** Behaviour stays the same. What an installation has stored (data folder, tables, settings, environment variables, paths), the app converts itself at start; it reads old names in a transition period. Backups with old names can still be restored. Every conversion has a test that starts an installation with old names.
**Steps:** (1) identifiers, file names, tests, tools, with sub-folders in `lib/` (R21) · (2) with migration: data folder, backup names, environment variables, settings, tables and columns, paths with redirect · (3) one by one: state values, sync between app and gateway, Home Assistant backup, scale (reflash, names in Home Assistant).

## Work packages and order
| Wave | Package | Items |
|---|---|---|
| A | Checkable on every machine | R5, R6, R7, R3, R20, R8, R16, R17, R18, R19, shaky tests |
| A | Operations and migration out | R25 (remove), R27, R28, R29, R30, R31 |
| B | Gateway into the app folder | R4, R1, R2 |
| C | English and code structure | R32 step 1 with R21, then R22, R23, R24, R26; then R32 step 2 |
| D | Docs | R9, R10, R14, R15, R11, R13, R12, guides as Markdown in `docs/` with direct links, PDFs from the same source |
| single | R32 step 3 | only by agreement per item |

## State
| Date | Item | Commit |
|---|---|---|
| 14.12.2026 | Docker build from clone and package (part of R1, solved differently: the Dockerfile knew both layouts; replaced by R1) | 070eaff |
| 14.12.2026 | Plan merged, decisions entered | |
| 14.12.2026 | R25 migration removed, fixed format ids with test and counterproof | 46abb09 |
| 14.12.2026 | R27 Samba only when port 445 is free | 46abb09 |
| 14.12.2026 | R28 `install.sh --entfernen` (remove) with `--daten-behalten` (keep data) | 46abb09 |
| 14.12.2026 | R29 hint when the list is older than 30 days, docs for package care (virus signatures already warned after 3 days) | 46abb09 |
| 14.12.2026 | R30 table "what install.sh changes" in SECURITY.md and ANLEITUNG.md, test | 46abb09 |
| 14.12.2026 | R31 permissions table, status warning for permissions that are too open | 46abb09 |
| 14.12.2026 | R3, R8: `tools/check.mjs` (one command, `npm test`/`npm run check`), Node 24 in the docs | ae938da |
| 14.12.2026 | R5, R6: tests without fonts "skipped", umask test with counterproof | ee29ddd |
| 14.12.2026 | R7, R20: TypeScript search without HOME, state note in the JSON files | 2ec6027 |
| 14.12.2026 | R12, R16: `global-names.md` out of Git, browser file list from `index.html` | b03a6b2 |
| 14.12.2026 | R17, R18, R19: list comparison, Python test (unchecked: no Python here), Chrome search | c4b4416 |
| 14.12.2026 | R4: location of the gateway checked by path, not by the name of the clone folder (test from clone `layerholm` and `xyz` green) | 3c080df |
| 14.12.2026 | R1: `pforte/` to `layerholm/pforte/`; one Docker build for clone and package (Dockerfile without `APP_DIR`, context `layerholm/`, `.dockerignore` at the root and `composeFuerPaket` dropped; real `docker build` still open) | 76449dd |
| 14.12.2026 | R2: `code-check` reports unknown folders (return 2), `type-check` reports gateway files without a strict pattern (`gateway-setup-files.test.mjs` with counterproof) | 76449dd |
| 14.12.2026 | R32 scale: firmware, header, test and secrets English, device name layerholm-scale (firmware 2.7; unchecked on a real scale, not compiled) | see branch r12-waage-en |
| 15.12.2026 | R32 step 1 and R21: `lib/` into 23 topic folders, files English, `werkzeuge/` becomes `tools/`, `tests/einheit/` becomes `tests/unit/`, identifiers in `lib`, `server.js`, `pforte/lib`, `gemeinsam`, `tools` and `tests` English (German identifiers 7043 → 218, `tools/german-names.mjs` with state), map `tools/module-map.json` with test | branch r12-englisch1 |
| 15.12.2026 | R22: length limit 1 100 lines per file as a state ("long" in `tools/code-state.json`: four files, only shorter allowed, a new long file is red), self test with counterproof | branch r12-struktur |
| 15.12.2026 | R23: line "Ziele:" (targets) in the report (factories over 150 and over 250 lines, target 70, files over 1 100 lines), also in the barometer | branch r12-struktur |
| 15.12.2026 | R26: double meanings checkable: `tools/ambiguous-names.mjs` (the words `role`, `roll`, `workshop` without a clarifying addition in new names and parameters are red, stock of 49 names as state), part of the step "namen" (names), test with counterproof and two traps; glossary in CONTRIBUTING.md §8 adapted to the English names | branch r12-struktur |
| 15.12.2026 | R24: `server.js` split into `lib/http/server-start.js`, `request-security.js` (with `body-limits.js`) and `request-chain.js` (1 042 → 473 lines), all in the strict type list, `STRICT` switched to the English paths (the old patterns matched nothing after the rebuild), test `server-start.test.mjs` | branch r12-struktur |
| 15.12.2026 | R22: `public/help-data.js` (1 633 lines) split into `help-data.js` (topics) and `help-faq-1.js`, `help-faq-2.js` (questions), content unchanged (comparison of the loaded `HELP_DATA` list), test `help-texts.test.mjs`; files over 1 100 lines: 4 → 3 | branch r12-struktur |
| 15.12.2026 | R23: 16 big factories split (each time one part moved out as its own factory in the same file: power routes, archive list, job assignment, model files, accessories, start check, evaluations, purchase, table rules, package reader, goods receipt, NAS copy, diagnosis session, archive marks, redactor, sales board); factories over 150 lines: 86 → 70 (target reached), of which over 250: 23 | branch r12-struktur |
| 15.12.2026 | R32 step 2, environment variables: 51 names English, central table `legacy-env.tsv`, old names still work with a log line (app, `docker-entrypoint.sh`, `install.sh`, gateway), test with counterproof | branch r12-stufe2 (0002a778) |
| 15.12.2026 | R32 step 2, data folder: sub-folders and files English (`purchase-receipts`, `library`, `timelapse`, `queue`, `printfiles` …), atomic `rename` at start, both present: warning, Docker host folder `./data` with a hint on an empty mount, `install.sh`, Windows scripts and `.iss` updated | branch r12-stufe2 (f6968e30) |
| 15.12.2026 | R32 step 2, backup names: `layerholm-media-`, `-complete-`, `-migration-`, id file `layerholm-migration.json`; old names, ids and folders in the package can still be restored, test with counterproof | branch r12-stufe2 (67e0520c) |
| 15.12.2026 | R32 step 2, setting keys, tables, columns: migration at start in one transaction with a version number, backup before, old backups restorable, integration test with an old database and abort test (each with counterproof) | branch r12-stufe2 (8585e482, 53b7a0f9) |
| 15.12.2026 | R32 step 2b, API paths: 40 areas English, table `lib/http/api-aliases.tsv`, old paths still work (rewritten at the entrance before all checks, no redirect, one log line per path and hour), browser code with new paths only, test old against new with permission check and counterproof | branch r12-stufe2b (1ee19dc9, f6ee92f7) |
| 15.12.2026 | R32 step 2b, hash routes: stay German (links in mails, on labels, saved start pages and bars); test holds all 59 names | branch r12-stufe2b (4856c4ef) |
| 15.12.2026 | R32 step 2b, file names in `public/`: 112 files and `vorlagen` (templates) English with `git mv`, `/gen/features.js`, `/gen/rules.js`; cache `lh-offline-v2`, old caches drop out on activation; test public-names | branch r12-stufe2b (e4ddd552) |
| 15.12.2026 | R32 step 2b, small things from part a: `install.sh` moves `/etc/default/layerholm` and `pforte.env` to the new variable names (copy beside), mail server block full width at 375 px; each with a test | branch r12-stufe2b (67fbc1e4) |
| 15.12.2026 | R32 step 2b, counter of German identifiers: `public/` counts with its own state (1542, now 1524); lib, gateway, shared, tools, tests unchanged at 218 | branch r12-stufe2b (2c3430dd) |
| 15.12.2026 | R9: `ENTWICKLER.md` (today `CONTRIBUTING.md`) split in `docs/` (architecture, tests and checks, checklists, code rules, glossary, operations and packages; names English today, see E1a; section numbers stay), `ENTWICKLER.md` is the table of contents, references in the code to `docs/x.md §N`, link test `tools/doc-links.mjs` with unit test and counterproof (it found dead file names and a dead link) | branch r12-doku |
| 15.12.2026 | R10: `layerholm/ANLEITUNG.md` is now `INSTALLATION.md` (stays in the package main and windows), package lists, tests, README, help text updated | branch r12-doku (18733f28) |
| 15.12.2026 | R13: legal texts to `docs/recht/` (today `docs/legal/`), `PRUEF-CHANGELOG.md` to `docs/` (today `CHECK-CHANGELOG.md`), `layerholm/DRITTANBIETER.md` is a copy of the source (the package build takes the source, a test compares, `node tools/package-contents.mjs recht` renews it); package lists unchanged except for the name of the guide | branch r12-doku |
| 15.12.2026 | R14: `docs/decisions.md` with nine decisions (no npm packages, own checker, state may only fall, factories, gateway as its own process, no proxy in the app, smbclient, English under the surface, old names stay valid) | branch r12-doku |
| 15.12.2026 | R10: lead sentence "what is here / what is elsewhere" in every doc file (test with counterproof), `INSTALLATION.md` with a new title; the operating chapters stay there for now (see report) | branch r12-doku |
| 15.12.2026 | R15: explanation of the finding keys in the head of `tools/code-check.mjs`, new measure "finding key without reason" (state 36, may not rise), trap in `tools/code-check-test.mjs` | branch r12-doku |
| 15.12.2026 | R11: no test counts in the docs, table of environment variables without a date, five missing lines added, one outdated line removed; `tests/unit/doc-state.test.mjs` checks code against the table in both directions (with counterproof) | branch r12-doku |
| 15.12.2026 | G8: the three booklets are Markdown in `docs/handbook.md`, `setup.md`, `introduction.md` (readable on GitHub, table of contents with anchors). `tools/markdown.mjs` turns them into HTML, `tools/build-booklets.mjs` builds HTML and PDF from them; style in `booklets/vorlage-*.html` (templates), images stay in `booklets/images/`. The built HTML booklets are no longer in Git. Proof: same page as before, compared tree by tree; test `tests/unit/markdown.test.mjs` | branch r12-doku (6cd05411, 09322a98) |
| 15.12.2026 | R12: `tools/global-names.md` and the HTML booklets are in `.gitignore` (test), `build-booklets.mjs --pdf` replaces the PDF copies in `layerholm/public/` only when the content changed (time stamps do not count), so `git status` stays clean after a build without a text change | branch r12-doku (244b3b6a) |
| 15.12.2026 | Docker pull path: setup, `INSTALLATION.md` and help texts name the finished image `ghcr.io/layerholm/layerholm` (`docker compose pull`) beside the self-build, with the note that the image exists only after the first release | branch r12-doku (c41db93c) |
| 16.12.2026 | R32 E1a, guest gateway: `layerholm/pforte/` is now `layerholm/gateway/`, service `layerholm-gateway` (Windows `LayerholmGateway`, wrapper `layerholm-gateway-service.exe`), settings file `gateway.env`. An update from the old state converts service and file itself (copies `.vor-umbenennung`), the way back restores them (`.vor-rueckweg`); tests with counterproof for both directions | branch e1a |
| 16.12.2026 | R32 E1a, scripts and switches: `install.sh --rollback/--remove/--keep-data/--yes`, `proxmox-install.sh`, `https-setup.sh`, `rollback-windows.ps1`. The old names forward or still work, name the new name and record themselves in `<data folder>/legacy-names.tsv`; More › Status shows them under "Alte Namen" (old names) | branch e1a |
| 16.12.2026 | R32 E1a, GitHub layout: `repository.yaml` at the root (address `https://github.com/layerholm/layerholm`), `CONTRIBUTING.md` English, `REFACTOR.md` to `docs/refactor.md`, `anleitung/` to `booklets/`, `waage/` to `scale/`, `docs/recht/` to `docs/legal/`, English file names in `docs/` | branch e1a |
| 16.12.2026 | R32 E1d, browser code: identifiers in `layerholm/public/` (1 521 → 0) and `layerholm/gateway/public/` (219 → 0) English, by TypeScript rename with a check of all references (tests, tool lists, documentation); file head prefixes adapted. Open: object keys and names the browser gets from `lib/` (`lib/billing/money-rules.js`) | branch e1d |
| 16.12.2026 | R32 E1b open (not in E1a): user `layerholm-pforte`, data folder `/var/lib/layerholm-pforte`, `pforte.db`, `sync-schluessel.json`, `pforte-schluessel.json`, cookie `pforte_sitzung`, HA option `gast_pforte`, Windows data folder `Layerholm-Pforte`, task `pforte` in the setup, firewall rule, shell variables `PFORTE_*`, environment variable `JA`, PowerShell switches, `server.js` switches, command `package-contents.mjs recht`, image names in `booklets/images`, templates for error messages in `.github/ISSUE_TEMPLATE` | |
| 16.12.2026 | R32 E1b, state: converted are the guest gateway (`gateway.db`, `sync-key.json`, `separation.json`, `files/`, cookie `gateway_session`, log `gateway`), Linux user and data folder `layerholm-gateway`, Docker user `gateway`, HA option `guest_gateway` (the old one stays in the schema, both work), key copy `gateway-key.json`. **Open from E1b** (wire protocol done in E1b2, next line): stored state values in the app database (`spools.status` etc.) and in the gateway database, Windows data folder `Layerholm-Pforte`, names of `loeschliste.json` and `drucker-zertifikate.json` (on purpose not: way back and TOFU pin), task `pforte` in the setup (stays: Inno remembers the choice under this name), firewall rule "Layerholm Gast-Pforte" (visible German name) | branch e1b |
| 16.12.2026 | R32 E1c-a, state: converted are shell scripts (`GATEWAY_*`, `YES`, `PACKAGE`, `--dry-run`; old names with a hint and a note), PowerShell parameters (`-Data`, `-Library`, `-Yes`, `-Check`, `-NoPrompt` … with `[Alias()]` for the old ones), Pascal identifiers in `layerholm.iss`, `tools/` (8 → 0) and `tests/` (91 → 34; the rest belongs to the sync between gateway and app and comes with the protocol), tool switches and variables through `tools/legacy-flags.mjs`, `package-contents.mjs` (`list`, `copy`, `legal`), images in `booklets/images/` and the issue templates. **Stays**: `layerholm-dienst.exe` (update and way back cannot be checked without a real Windows), task `pforte`, autostart entry in the old spelling (way back), the `names-rollback.js` switches `--pruefen/--ja/--vorige` and `server.js --trennung-pruefen/--schluessel-erzeugen` (live in `lib/` and `server.js`) | branch e1ca |
| 16.12.2026 | R32 E1b2, state: wire protocol 10 with English names (paths, commands, events, fields, headers), one table `shared/sync-names.js` at the border; the new gateway 0.10.0 speaks 9 and 10, the new app starts with 10 and falls back to 9. Tested with real processes: new/new, new app/old gateway, old app/new gateway, swap during operation. **Open**: stored state values and German tables/columns of the gateway, removal of protocol 9 (later) | branch e1b2 |
| 16.12.2026 | R32 E1b3, state: stored state values of the app database English (`lib/db/values-migration.js`, `NAMES_VERSION` 2, DEFAULTs too), gateway database schema 6 with English tables, columns and values (migration at start, `--names-back` as way back), wire 10 English values, 9 German (`shared/sync-names.js`). **Open**: `invoices.type` and `data.type` of the receipts, removal of protocol 9 (later) | branch e1b3 |
| 16.12.2026 | R32 E1c-b, state: `german-names` is at 0 (before 143: `lib` 81, `gateway/lib` 23, `shared` 5, tests 34), renamed through the TypeScript language service including callers, imports, tests, `public/` and the browser scripts the server creates (`/gen/rules.js`, `/gen/features.js`). Tool switches: `names-rollback.js` `--previous/--check/--yes`, `gateway/server.js` `--create-key/--check-separation`, `shared/sync-check.mjs` `--write`; old names still work (hint, `lib/core/legacy-flags.js`, note in `legacy-names.tsv` for `names-rollback.js`). Way back: `install.sh` (`names_tool`) and `rollback-windows.ps1` (`Invoke-Tool`) read the tool that is called and send the old switches to an older version. Open: keys of objects with a German name (`{ verarbeite: handleEvent }`), `names-rollback.js --aside-loeschen`, parameters and properties (the counter counts declarations only). |
| 16.12.2026 | R32 E1b3, way back: brings app values (`--values-back`, decided by the `NAMES_VERSION` of the previous version) and gateway database (`--names-back-for`, schema 6 to 5) to the state of the previous version; Linux, Windows and Docker guide | branch rbfix |
| 16.12.2026 | F3: receipt types English (`invoices.type`, `data.type`, mail text modules: `invoice`, `credit_note`, `cancellation`, `quote`), `NAMES_VERSION` 3, way back in steps (`VALUE_SINCE`), archive and checksums untouched | branch f3 |
| 16.12.2026 | E2-rest 1: `delete-list.json` and `printer-certificates.json` instead of `loeschliste.json` and `drucker-zertifikate.json` (`E2_FILES`, way back through `filesUnknownTo`, test `e2-data-files`) | branch e2rest |
| 16.12.2026 | E2-rest 2: Windows data folder `Layerholm-Gateway` (setup renames it, way back and rollback restore `Layerholm-Pforte`; tested with stand-ins only) | branch e2rest |
| 16.12.2026 | E2-rest 3: `--drop-aside` instead of `--aside-loeschen` (old name through `OLD_FLAGS` in `names-rollback.js`, test `e2-flags`) | branch e2rest |
| 16.12.2026 | E2-rest 5: about 45 internal object keys (destructuring alias with a German key) English; only keys that appear neither in strings nor in `public/` nor in docs. The rest (stored fields, API, sync) stays, list in the report | branch e2rest |
| 16.12.2026 | E1e: switch keys in `ui.features` English (134 keys, table `lib/core/feature-names.js`; move at start and when old backups are restored, way back through `--values-back`, the API accepts old keys and counts them; gateway sync unchanged) | branch feat |
| 16.12.2026 | P0a: way back of the names in steps (`COLUMN_SINCE`, `TABLE_SINCE`, `SETTING_SINCE`, `lib/db/names-steps.js`; `--values-back` renames back what the previous version does not know, double columns stay aside). Tables still empty, no real rename; precondition for D1 to D4 | branch p0a |
| 16.12.2026 | P0c: API field names old → new: table `lib/http/field-aliases.tsv`, rewriter for body and query after the permission check, count under *Alte Namen*, log line per field and hour; no real entries yet | branch p0c |
| 16.12.2026 | B1: diagnosis recording (`lib/core/diagnosis.js`, `public/diagnosis.js`): answers and file (`format_version` 2) with English field names, old request name `sekunden` through `field-aliases.tsv` | branch b1 |
| 16.12.2026 | B2: scale and labels, about 50 names English (`lib/scale`, `nfc.js`, `public/scale*`); old fields of `PUT scale/config` and `POST scale/rest` through `field-aliases.tsv`, firmware paths unchanged | branch b2 |
| 16.12.2026 | D1: table `unkosten` → `overhead_contributions`, `users.dauerhaft` → `permanent`, `users.kennwort_stark` → `password_strong` (NAMES_VERSION 5, `TABLE_SINCE`/`COLUMN_SINCE`, way back through `--values-back`; status hint and `--drop-aside` for columns and settings put aside, `lib/db/names-aside.js`; the README of the export lists renamed sheets and columns) | branch d1 |
| 16.12.2026 | D2: twelve stock columns English (`customers.customer_type`, `hotends.tool_slot/slot_compartment/changer/missing`, `locations.materials/only_status/only_accessories`, `printers.camera_url`, `purchase_receipt_devices.receipt_id/included`, `spools.weigh_g`; NAMES_VERSION 6, `COLUMN_SINCE`, `VALUE_RENAMES` keyed by the new columns, old API fields in `field-aliases.tsv`, way back through `--values-back`) | branch d2 |
| 16.12.2026 | D3: 24 columns of the wishes, messages and photos English (`wishes.guest_reply/guest_hint/seen/more_colors/purpose/wanted_by/guest_read_until`, gateway columns `gateway_*`, `ready_for_pickup`, `pickup_hint`, `appointment_*`, `finished_photo*`, `wish_messages.sender/gateway_id`, `wish_images.gateway_id/message_gateway_id`; NAMES_VERSION 7, `COLUMN_SINCE`, `VALUE_RENAMES` keyed by the new columns, old API fields in `field-aliases.tsv`, line to the gateway unchanged, way back through `--values-back`) | branch d3 |
| 16.12.2026 | D4: guest gateway in the app database English (24 columns of seven `gateway_*` tables, `pforte_dateien` → `gateway_files`, `pforte_geloescht` → `gateway_deleted`; NAMES_VERSION 8, `TABLE_SINCE`/`COLUMN_SINCE`, line to the gateway and gateway database unchanged, answers of `gateway/status` and `gateway/deletion-log` with new names, way back through `--values-back`) | branch d4 |
| 16.12.2026 | K1: setting `backup_encryption` (`enabled`, `key`, `since`, German echo `an`, `schluessel`, `seit`) and package id `art` → `kind`; NAMES_VERSION 9, way back and old version stay encrypted, key never in plain text | branch k1 |
| 16.12.2026 | J1: setting keys `scale_geraete`, `scale_lager`, `scale_leser_key`, `scale_stufe2`, `geraet_kennung` → `scale_devices`, `scale_stock`, `scale_reader_key`, `scale_level2`, `device_id`, field `zuletzt` → `last_seen` in `scale_devices`; NAMES_VERSION 10, `SETTING_SINCE`, way back through `--values-back`, reader key never in plain text, firmware unchanged | branch j1 |
| 16.12.2026 | S1: 21 keys of the wishes in the sync (`wish`, `title`, `quantity`, `colors`, `parts_*`, `pickup`, `appointment_*`, `finished_print_photo` …) English inside, protocol 9 translated; `gateway_sent` stays byte-equal (`gateway-sent.js`); test `sync-protocol-s1-test` against 0d88cf96 |
| 16.12.2026 | S2: 29 keys of accounts and guests in the sync English inside, protocol 9 translated; event texts, capsule file and delete counter stay byte-equal; test `sync-protocol-s2-test` against 65eb403a |
| 17.12.2026 | S3: 44 keys of files, photos, information, self test and settings of the gateway in the sync English inside, protocol 9 translated; event texts, `quota.key`, `separation.json` stay German, no NAMES_VERSION needed; test `sync-protocol-s3-test` against 9d900838 |
| 18.12.2026 | S4: 14 command names in the sync English inside (app and gateway), protocol 9 translated (`commandToWire9`/`commandFromWire9`); event kinds were already English; nothing stored, no NAMES_VERSION, no new dialect; test `sync-protocol-s4-test` against d798786c |
| 17.12.2026 | F2: bugs from B4 fixed (rule `map` in `field-aliases.js`: free mappings such as `answers` in the catalog suggestion are not translated); about 130 internal names in `lib/gateway` and `lib/guests` English, glance parameters and trace of the guest deletion included. Stay German: wire keys without `INTERNAL_ENGLISH`, information under Art. 15, report and counter keys, action values, names from `gateway/lib` and `shared/`; no NAMES_VERSION needed | german-props production 582/2891 → 479/2483 |
| 16.12.2026 | B5: stock, printers, camera (`lib/inventory`, `lib/printers`, `lib/camera`, `public/printer.js`, `nozzles.js`, `accessories.js` and others): 28 answer and request names English; old request fields `aktion`, `antwort`, `lager` through `field-aliases.tsv`; columns and label options unchanged | branch b5 |

| 17.12.2026 | Z: closing package for the field names. `german-props` counts the names that stay on purpose apart (`tools/german-props-keep.tsv`, 547 names: 335 kept, 212 open; open stock production 210/1193, browser 63/175, tests 639/7100 unchanged); an unlisted German name fails the check. `props_only` merged into `woerter`: `german-names` now sees 543 hidden identifiers (stock set, not renamed). `Alte Namen` (old names) counts protocol 9 of an older gateway and the names the start moved (`legacyStoredNote`). CHANGELOG section on old names that stay valid until the version after next. Booklet PDFs not rebuilt | report z |
| 16.12.2026 | P0d: marker `INTERNAL_ENGLISH` in `shared/sync-names.js` (per key of the table `KEYS`, both directions and both dialects; sample key in the test, no entry in the code yet) | ready for S1 to S3 |
| 16.12.2026 | F1: about 95 purely internal names in `gateway/lib/*` English (table in the report `f1-feld-bericht.md`), plus the gateway tests. Stay German: `shared/` copies, SQL aliases, dictionary keys, the names `gateway/server.js` reads, and everything on the wire and in the answers of the guest pages | branch f1b |
| 16.12.2026 | G1: field names of the guest pages English (71 pairs in `gateway/lib/guest-names.js`); header `X-Guest-Dialect: en` selects the dialect of the answer, pages without the header still get German names; the information request stays German; draft `gp_entwurf` → `gp_draft` with takeover | the dialect without a header runs out when F1 renames the services |
| 16.12.2026 | B3: request and answer names of backup, move, package and receipt archive English (block `# B3` of the alias table, adapter `lib/backup/encryption-api.js` before `lib/auth/backup-key.js`); stored settings and package heads of the version before stay readable, no new `NAMES_VERSION` | report `b3-bericht.md` |
| 16.12.2026 | F6: 54 purely internal names (50 words) in `lib/db`, `mail`, `auth`, `library`, `profiles`, `power`, `util` English (table in the report `f6-bericht.md`). Stay German: `lib/ai/mcp.js`, `shared/`, `backup-*` echo, everything that callers outside these folders read | report f6 |
| 17.12.2026 | F3: 88 internal names in `lib/core`, `server.js` English; answer fields of clean-up, "what does that cost?", at-a-glance and others English, old requests through an alias (block `# F3`). Stay: stored things, the wire, option names for code in other folders | report f3 |
| 17.12.2026 | F5: 78 internal names (76 production, 2 browser) in `lib/camera`, `bot`, `backup`, `printers`, `printing` English; `state_de` is now `state_label`, `known_hotends` carries `tool_slot` and `changer` (table in the report `f5-bericht.md`). Stay German: names that `lib/auth/backup-*`, `tls-broker` (F4) and wish answers (B4) read, stored values | report f5 |
| 17.12.2026 | F4: about 75 purely internal names in `lib/inventory`, `lib/http`, `lib/scale`, `lib/billing` English (table in the report `f4-bericht.md`). Stay German: answer fields, columns, stored JSON fields, scale and gateway, keys of `core` (F3), state fields of the camera (F5). No new alias line, no `NAMES_VERSION` | report f4 |
| 17.12.2026 | N1: `GET purchase-receipts` answers with `receipts` and `other_devices`; `PUT printer/config` changes only sent fields; time of day in names of packages put aside and complete packages and schedule of the complete backup in the display time zone. Stay German: `geraete`, `typ` in the purchase receipt answers | branch n1 |
| 17.12.2026 | B4: request and answer names of the guest gateway in the app English (guests, status with self test, access, emergency, rebuild, catalog, pickup; block `# B4` of the alias table, translation at the edge in `lib/gateway/gateway-names.js`); wire, stored things and the information under Art. 15 stay German | test `tests/b4-names-test.mjs` |
| 17.12.2026 | F7: about 75 property and variable names in the browser English (`public/*.js`, browser 296 → 221 names), plus `data-*` attributes without CSS or test relation; `zubUi` and `pfPick` read the old keys once. Stay German: server fields, enum values, hash routes, information of the gateway | report f7 |
| 17.12.2026 | F8: about 130 names that appear only in tests (helper functions, local variables, properties of test objects) English; tests 639 → 508 names, 7100 → 5854 places. Names that are sent and read, old versions, check tools and environment variables stay. | |
| 18.12.2026 | F9: 493 hidden German identifiers (functions, constants, local variables) English, counter `german-names` 493 → 7; the 7 leftovers are also field names (`passung`, `rangliste`, `lage`, `bild`, `magie`) | |
| 18.12.2026 | Wish fields: nine field names of the wish answers English (`color_suggestion`, `in_stock`, `suggestions`, `none_fitting`, `unread_messages`, `appointment_check`, `purpose_text`, `project_material`; request field `fertig_bis` → `done_by` with an alias); app API and browser only, no database, no wire | |
| 18.12.2026 | log kinds: kinds in the deletion log of the app (`gateway_deletion(_log).kind`, NAMES_VERSION 11) and notice counter of the gateway (`quota.key`, `VALUES_VERSION` 1) stored in English, 22 log words of the gateway English; display German through a mapping, wire unchanged | |
| 18.12.2026 | api alias: period object (`until`, `all`, `dateChars`, `years`), storage areas (`parts`/`freed`) and request field `trotzdem` → `anyway` (alias) English, `senden` → `dispatch`/`permitted`, table check kinds; database and wire unchanged | |
| 18.12.2026 | app storage: update check (`update_stand` → `update_state`, fields `checked_ms`/`checked_at`/`error`, NAMES_VERSION 12), clean-up kinds (`timelapse`, `photos`, `archive`, `printfiles`, `queue`, old values accepted), label address of the compartment (`placement`, `fit_class`, alias), `backup-key.js` English, `encryption-api.js` dropped. Stays: `installation.json`. | |
| 18.12.2026 | external: fields of the MCP tools and the Home Assistant attributes English (old names stay in answers until the version after next, old inputs still work), class `mcp-ha` emptied except for 4 names; 5 test names English. Art. 15 German on purpose (question in the report). Database and wire unchanged | |
| 21.12.2026 | docker image: the finished image on ghcr.io is the normal way again (workflow on tag `v*`, Compose, guides), licence list and source code offer in the image (`docker-licenses.sh`), add-on with `image:` without a tag; package add-on without `image`. | |
| 21.12.2026 | names1: Telegram commands as a table word → command (`COMMAND_WORDS`), nine internal names and 58 value words (routes, colour words, states) as string keys instead of properties, 28 server fields English (six request fields with an alias in `field-aliases.tsv`); production 86 → 50 open names, 171 stay on purpose (rest see report). No database step, no protocol step. | |
| 21.12.2026 | names2: 28 ambiguous wire words (such as `art`, `grund`, `hinweis`, `katalog`, `fragen`, `farbe`; the full list is `INTERNAL_ENGLISH` in `shared/sync-names.js`) added to `INTERNAL_ENGLISH`: app and gateway name them English inside, protocol 9 stays German, protocol 10 unchanged; the guest dialect translates at the edge (`SERVICE_OTHER` for `von`, `rueckfrage`, `begruendung`). Stored: setting `pforte_katalog` of the app (NAMES_VERSION 13, part in `values-json.js`, way back `--values-back`) and settings `catalog`, `offer` and column `wishes.proposal` of the gateway (VALUES_VERSION 2, `db-values.js`, shared code `shared/json-keys.js`); the gateway goes back only as far as the previous gateway does not know the English keys. Information under Art. 15 and stored forms (delete list, deletion log counter, column `wish_messages.art`) stay German. Tests: `tests/unit/names2-legacy.test.mjs`. Open for Art. 15 with a label table, stored names and the rest of the server fields: see report. | branch namen2 |

**Field names after Z.** The counter cannot reach 0. What stays: wire keys of protocol 9 (S4 decides), stored forms, the Art. 15 information, the scale firmware, Telegram commands, grammar words in `terms.js`, values used as keys. What is open: 56 server fields (need an alias and a browser change), 25 keys behind the guest interface of the gateway (`guest-names.js`), 131 internal names (many shared between `gateway/lib`, `shared/` and `lib/gateway`, or keys of the `core` object). Next steps: the open names move to English one package at a time and leave the list; the hidden identifiers of `german-names` (543) are a separate package.

**Guest names.** The 25 guest dialect names (class "open: guest dialect") are English inside the gateway (`purpose`, `wanted_by`, `changeable`, `answer_expected`, `outside`, `secret`, `isBlocked`, ...). The guest wire (both dialects) and the wire to the app are byte for byte as before (`guest-names.js` translates at the edge, `bodyService` for request bodies, `SERVICE_ENGLISH` lists what the services read in English); no database, no stored value, no names step. Tests: `tests/gateway-guest-names-real-old-legacy-test.mjs` (the real release v2026.12.17 against the new gateway, both dialects), `tests/sync-protocol-guest-names-test.mjs` (four pairs app/gateway and the change during operation), `tests/unit/guest-page.test.mjs`.

**Names212 (partial).** 66 of the 210 open production names are English (options, return values, factory keys; JSDoc types moved too). No database, no wire, no stored value changed, so no names step and no rollback step. Kept after review: names that are wire keys, Art. 15 keys, hash routes or stored (`pfad`, `kapsel`, `einstellungen`, `druckstatistik`, `loeschliste`, `zubehoer`, `uebergeben`, `datenschutzerklaerung`, `groesse_in_byte`). Still open: 56 server fields, 25 guest dialect keys, the rest of the internal names.

**Words (partial).** 16 more internal property names are English (`breite`/`hoehe`, `einmal`, `weiter`, `heute`, `unbekannt`, `jetzt`, `fertig`, `lesen`/`schreiben`/`speichern`, `melden`, camera broker `verbunden`/`geschlossen`, `platz`/`zustand` deps). No database, wire or stored value changed.

**Package 1 (namwerk).** One counter replaces `german-names` and `german-props`: `tools/german-all.mjs` counts German names in the categories A to K (identifiers, keys, stored values and SQL words, wire, routes, file names, CSS, environment variables and switches, log fields, tests, comments). There is no keep list. Old names live only in `legacy/` folders, in marked alias tests and in `tools/german-visible.tsv`. The state in `tools/german-all-state.json` may only fall, a diff lock against the base commit in `tools/german-all-base.txt` turns every new German line red, and the trap test `tests/unit/german-all-legacy.test.mjs` proves that each category is really found. The owner map `tools/name-owner-map.json` splits the work into six packages; each package gets its own legacy files (`aliases-pN.tsv`, `names-pN.json`, `values-pN.json`) and a reserved database step in `layerholm/legacy/steps.json` (p2 14, p3 15, p4 16, p5 17, p6 18). Package 1 owns tools, scripts, developer docs, templates, the Home Assistant add-on, test helpers and fixtures; it brings its area to 0. Packages 2 to 6 follow one after the other and bring their own areas to 0. The description is in [tests-and-checks.md](tests-and-checks.md), section "German names".

---

# Outside review of 14.12.2026 (R1 to R31)

What should be redone or structured better in Layerholm. **List only, no change yet**: nothing in this document is implemented yet.

State: `main` @ `5f6ae8e`, measured on 14.12.2026 on Linux (Node 24.13, Debian 13). Every item names the finding with file and line, what is better, how to check the result and what it costs (**S** ≈ an afternoon, **M** ≈ a day, **L** ≈ several days).

**All line numbers are a snapshot of 14.12.2026.** Check them before any work (`grep -n` in the named file); after the rebuilds R9 and R10, line numbers move across the whole document.

Important to know: the **code itself is in very good shape** (12 250 functions measured, 0 length, 0 depth, 0 JSDoc, 0 type errors, no npm dependencies). What has to be structured lies almost entirely around the code: checkability, repo layout, doc placement and operations.

---

## 1. Measured values of 14.12.2026 (starting point, so progress can be compared)

| Check step | Result |
|---|---|
| `node tools/code-check.mjs` | **green**: 940 files, 12 250 functions, length/depth/JSDoc/characters 0 errors, 309 functions exempt |
| `node tools/code-check-test.mjs` | green (self test, 21 traps) |
| `node tools/check-features.mjs` | green: 150 feature switches, all queries known |
| `node tools/global-names.mjs --check` | green: 3 774 names in 123 files, 0 duplicate |
| `node tools/type-check.mjs` | green: 0 errors (needs `HOME`, see R7) |
| `node tests/all.mjs` | **126 of 133 green in 89 s**: red are `belegarchiv`, `belegleser`, `mail`, `plates-dunning`, `zugferd` and 2 unit tests (causes: R5, R4, R6) |

Debt barometer (target values that may not rise, in `tools/code-state.json`, `tools/type-state.json`):

| Measure | State | Note |
|---|---|---|
| Magic numbers | 3 531 | biggest levers: `lib/auth/auth.js` 21, `lib/printers/bambu.js` 19, `lib/billing/evaluations.js` 13 |
| One-liners without JSDoc | 661 | |
| duplicate lines (70 tokens) | 286 | |
| `catch` with a fallback value and no reason | 74 | |
| Factories over 150 lines | 86 | factory = the legal way out of the 25-line rule |
| `noImplicitAny` in the loose run | 1 857 | |
| `strictNullChecks` | 596 | |
| justified exceptions | 12 | all `length`: 9× `layerholm/public/printer-drawings.js`, 1× `layerholm/public/gfx.js`, 2× `layerholm/lib/http/routes-table.js`, each with a reason and a way out |

---

### Terms this document assumes
All terms are explained in the repo (`CONTRIBUTING.md` §5 to §8); the short version, so nobody has to search:

- **State**: a measured value fixed in `tools/code-state.json` / `tools/type-state.json` that may not rise; lowering only with `--lower-state` (R20)
- **Factory**: function `create[A-Z]…` that may be up to 300 lines as a whole; legal way out of the 25-line rule (`CONTRIBUTING.md` §7)
- **Gateway** (then called "pforte"): second, sealed-off process `pforte/` for guest access: own ports (3100/3101), own `pforte.db`, own user (UID 10100), `node --permission`, no `fetch` in the server code
- **Workshop layer**: the layer in `server.js` that gets every API request *before* `handleApi` (`core.stockWorkshop`, `lib/stock-workshop*.js`)
- **Core / part**: `layerholm/lib/core/core.js` with the list `PARTS`; every module joins as a `create…` part, append new parts at the end
- **STRICT**: pattern list in `tools/type-check.mjs:29–34`; its files must be checked without a silent `any`
- **Review id / finding key**: `A2-705`, `bt11-3` …: letter = reviewer role, number = review run; the reports do not belong in the repository, the comment must name the reason itself (R15)
- **Ratchet**: principle of the states: improvements reached may not fall back
- **Appliance**: "one purpose, one box": `layerholm/install.sh` sets up half the system in its own LXC (Samba, Caddy, ClamAV, Tesseract …), section 6

### Start and rules of the game (first this, then the items)

1. Clone, then set up TypeScript for the type check (appendix section 9; without `HOME`, `type-check.mjs` does not find it, R7).
2. Smoke test: `node --test "tests/unit/*.test.mjs"` (no network, no ports). Then per item the small group: `node tests/all.mjs gateway`, `… sec ssrf login`.
3. **Never run two `tests/all.mjs` in parallel**: the scripts use fixed ports (among others 3962, 3971–3998). On a reviewer machine without `systemd`/`apt`, full runs make sense only group by group.
4. Before every commit, the check chain is green (appendix section 9). Commit state lowerings made with `--lower-state` **too**, otherwise the next run turns red.
5. Items with the line **DECISION (owner)** are not simply implemented: ask first (table before section 8).
6. This environment (container) has **no** fonts `fonts-dejavu-core` (→ 5 test scripts + 2 unit tests red, R5), no `ffmpeg`, `tesseract`, `clamav`, `smbclient`, `python3` (R18) and no Chrome (R19). Node 24 and TypeScript are installed.

---

## 2. P0: make it checkable and reproducible

### R1 · `pforte/` belongs in the app folder: the Dockerfile already points there
**Is:** The Docker path and the repo disagree about the place of the gateway. `layerholm/Dockerfile:30` does `COPY pforte ./pforte` with build context `layerholm/`, so it expects `layerholm/pforte/`, **and that does not exist in a Git clone**: `tools/package-contents.mjs:18` states that the gateway lies "in the repository next to `layerholm/`", and only `tools/build-packages.mjs:63` puts it under `layerholm/pforte/` in the build folder. The build context of the Dockerfile is therefore made for the **package**, not for the repository: `docker compose up -d --build` from a clone fails ("COPY failed: pforte"), from the unpacked package it runs. The same picture in `layerholm/install.sh:27` (`SWAP` names `pforte` relative to the app folder). Visible consequence in the working tree: an untracked, byte-equal copy `layerholm/pforte/` (76 files, own `package.json`), created by copying/building; it is no repository content.
**Target:** put the one truth where all three consumers (Docker, `install.sh`, package build) expect it anyway: `layerholm/pforte/`. Then the Dockerfile error is **solved by the move without touching the Dockerfile**, there is no double file any more, and `tools/package-contents.mjs` needs no separate gateway path.
**Steps:** `git mv pforte layerholm/pforte` (delete the untracked copy first, afterwards it is the move) · `tools/package-contents.mjs:18` (`PFORTE` under `APP`) and `:99–101` (`copyPackage` without a second approach, otherwise a double head `layerholm/pforte/pforte`) · `tests/gateway-helpers.mjs:7` and `:9` · `tests/unit/gateway-separation.test.mjs:89–93` (the test forbids the move so far: first switch it to the real intent, see R4) · `tools/code-check.mjs:48,676` **and** `tools/type-check.mjs:29–34` (both hang on the prefix `pforte/`, see R2) · `tools/global-names.mjs` (folder list) · `tools/type-check/tsconfig.*.json` · keys in `tools/code-state.json` and `tools/type-state.json` (`pforte/…` → `layerholm/pforte/…`) · `.gitignore` (`/pforte/data/` → `layerholm/pforte/data/`) · docs: `CONTRIBUTING.md` §1 + §5.11, `README.md` §guest gateway, `layerholm/pforte/HTTPS-ANLEITUNG.md`, comments in `docker-compose.yml`. Do not touch: `layerholm/Dockerfile`, `layerholm/install.sh`, `pforte/layerholm-pforte.service`; they already name the target place.
**DECISION (owner):** gateway move yes/no, see R4. Yes: build R1 + R2 + R4 together.
**Check:** `node tests/all.mjs gateway` · `node tools/build-packages.mjs` and counter check `node tools/package-contents.mjs list main` (package content may be identical except for the paths) · **the decisive test:** `cd layerholm && docker build -t layerholm-test .` from a fresh clone must run through (an error today).
**Risk:** M: the most likely slip is the state keys (R20) and the prefix pair in R2.

### R2 · After a move, code rules **and** strict type check silently drop away for the gateway
**Is:** Two places hang on the path prefix `pforte/`. (1) `tools/code-check.mjs:659` picks the rules by the **first path part**: `return (FOLDER_RULES[folder] || {})[kind] || 'off';`; `FOLDER_RULES` (`:43–52`) knows `lib`, `public`, `tools`, `pforte`, `tests`. If a file is later called `layerholm/pforte/lib/…`, the first path part is `layerholm` → **all rules `off`**, with no error message; the gateway (637 functions) would from then on be measured without any brake. (2) `tools/type-check.mjs:29–34` lists strictly checked files as patterns, among them `/^pforte\/.*\.js$/` ("guest gateway: without a silent any from the start"); after the move the pattern no longer applies, `noImplicitAny` drops for the whole gateway without replacement and the type state no longer applies there. Both switch silently: no checker turns red because of it.
**Target:** switch both places to a prefix search (`layerholm/pforte` instead of "first path part" or an anchored root pattern) and secure them: do not set unknown folders to `off` without a word but report them, and in `type-check.mjs` check that every gateway file hits a strict pattern.
**Check:** `node tools/code-check.mjs`: the table "per directory" must still show `pforte/lib`/`pforte/public`/`pforte` with the function counts 449 / 184 / 4 · `node tools/type-check.mjs --list` must still name gateway files in the strict run · `node tools/code-check-test.mjs`.
**Cost:** S.

### R3 · There is no command that checks everything
**Is:** Five to six commands in the right order, spread over `CONTRIBUTING.md:124–143` and `CHECK-CHANGELOG.md:32–42`. `layerholm/package.json` has only `start`. The only orchestrator is `tools/build-packages.mjs`, and it checks lint and type, **but never tests**.
**Target:** `tools/check.mjs` with one pass: `check-features` → `code-check` → `type-check` → `global-names --check` → `code-check-test` → `tests/all.mjs` (options `--without-tests`, `--only <area>`, `--sequential`), exit 0/1/2 like the single tools, and at the end the sums from the debt barometer (so that "green" means something again). `build-packages.mjs` imports the same.
**Check:** an intentional error in a file → `node tools/check.mjs` must turn red before tests run.
**Cost:** S.

### R4 · An architecture test depends on the folder name of the clone folder
**Is:** `tests/unit/gateway-separation.test.mjs:92` checks "the gateway is not in the app folder" like this: `assert.notEqual(path.basename(path.dirname(PFORTE)), 'layerholm')`. Whoever clones the repository into a folder `layerholm` (the obvious name, here `/root/layerholm`) gets **red without anyone breaking anything**. On the reviewer's machine the test ran red.
**Target:** in two steps, so the test is not rebuilt twice. (1) *Always:* replace the name guess with a real criterion, for example `const GATEWAY_INSIDE = !path.relative(APP, PFORTE).startsWith('..')` as a constant with a comment, and the test checks exactly this state against the target. (2) *Depending on the decision below:* fix the target: "outside" (R1 drops) or "inside, but only through the positive list in `tools/package-contents.mjs` in the package" (then the test accompanies R1).
**DECISION (owner):** Does `pforte/` move to `layerholm/pforte/`? Yes ⇒ R1, R2 and R4 are **one** job on one day (order: test intent first, then `git mv`). No ⇒ only step (1) from here, R1 and R2 drop, and the Dockerfile build from the clone stays a known defect (then note it in `README.md` and in the `Dockerfile` comment).
**Check:** `node --test tests/unit/gateway-separation.test.mjs` from a clone named `layerholm` **and** from one named `xyz`: both must be green, because the folder name decides nothing in future.
**Cost:** S (alone), M together with R1 + R2.

### R5 · Tests turn red instead of skipped when a system package is missing
**Is:** On this machine fonts are missing (`fonts-dejavu-core`). The app reports the reason cleanly itself (a message that names the missing font package and the command `apt install fonts-dejavu-core`), but the test scripts turn that into 5×501 and then a cryptic `TypeError: The "path" argument must be of type string. Received undefined`; five test scripts (`belegarchiv`, `belegleser`, `mail`, `plates-dunning`, `zugferd`) count as broken. For `ffmpeg` (time lapse) and `tesseract` (through `LAYERHOLM_TESSERACT`) this is already solved better: there it says "skipped".
**Target:** (a) separate required and optional packages: fonts are required for the PDF tests → `tests/helpers.mjs` checks before and reports once "environment incomplete: fonts-dejavu-core missing"; (b) optional tests (OCR, ffmpeg, clamav) report `skip(...)`; (c) `CONTRIBUTING.md` §2 gets a table "which programs the tests need"; (d) the helper that returns the PDF load should throw the message text on 501 instead of `undefined`.
**Check:** identical test run with and without `apt install fonts-dejavu-core`: without it 0 ERRORS but a visible "skipped" line.
**Cost:** M.

### R6 · A permission test depends on the machine's `umask`
**Is:** `tests/unit/backup-d2.test.mjs:120–125` replaces the `chmod` helper with a recorder (`(file, mode) => set.push(...)`) and then checks the real file mode for `0o600`. The files are made with `fs.writeFileSync`; with `umask 0022` (normal case, measured here) they are `0o644` → red. On machines with `umask 0077` green.
**Target:** set `process.umask(0o077)` in the test (and restore it) **or** the recording helper also really chmods. In general: tests that check file permissions may never depend on the developer's environment.
**Check:** `umask 022 node --test tests/unit/backup-d2.test.mjs` and `umask 077 …`: both green.
**Cost:** S.

### R7 · The type check does not find TypeScript without `HOME`
**Is:** `tools/type-check.mjs:56` looks for the TypeScript folder through `process.env.LOCALAPPDATA` or `process.env.HOME`. Without `HOME` set (happens in non-login shells, some CI runners and services) the candidate list is empty → return 2 with the message that TypeScript is not set up, although it is there. The message (`:264–265`) also names only Windows paths, although Linux/macOS are searched: `~/.local/share/layerholm-dev/ts` has been part of it since `:56` but never appears in the output.
**Target:** use `os.homedir()`; extend the error message by `~/.local/share/layerholm-dev/ts`.
**Check:** `env -u HOME node tools/type-check.mjs` → return 0.
**Cost:** S.

### R8 · Versions and entry points contradict each other
**Is:** `layerholm/package.json` wants `"node": ">=22.13"`, `pforte/package.json` `">=24"`, Docker/Windows/`CONTRIBUTING.md:44` count on 24. There is no `test` script, and the docs call Node through `%LOCALAPPDATA%\layerholm-dev\node\node.exe`, as if there were only Windows.
**Target:** one documented development requirement (Node 24) and a `test`/`check` script in `layerholm/package.json` (or deliberately none, then justified in R3/`tools/check.mjs`); examples in `CONTRIBUTING.md` as `node …` with the Windows path only as a footnote.
**DECISION (owner):** Node 24 as the only requirement to the outside, and should there be `npm test`/`npm run check` (against "no npm in the program" speaks only the script line, not a package)?
**Check:** fresh clone → the commands of the docs work unchanged (test as a CI job).
**Cost:** S.

---

## 3. P1: docs and knowledge storage

### R9 · `CONTRIBUTING.md` is one file with 208 KB / 1 342 lines
**Is:** eleven sections in one document: start, check tools, tests, architecture (incl. §5.11 gateway, four sub-sections), checklists, code rules, glossary, Python, package build, notes. Good to read for a human, too big for tools and for "quick look-ups"; also Windows-centred (paths, PowerShell blocks).
**Target:** split by responsibility, keep section numbers and anchors: `docs/architecture.md`, `docs/tests-and-checks.md`, `docs/code-rules.md`, `docs/checklists.md`, `docs/glossary.md`, `docs/operations-and-packages.md`; `CONTRIBUTING.md` stays as one page of table of contents plus "where do I find what". Cross-references (§5.11, §7) across the code must follow: first make a list of all `§` references.
**Check:** new test `tests/unit/doc-links.test.mjs`: every file that links to `CONTRIBUTING.md §n` must hit an existing section; every file name in the docs must exist in the repo (model: `tests/unit/navigation.test.mjs` checks exactly that for the help texts).
**Cost:** M.

### R10 · `layerholm/ANLEITUNG.md` is called a guide but is the operations doc
**Is:** 122 KB, heading "Layerholm: setup on Proxmox", but the content is setup **and** use **and** update/way back for all four platforms. The real user booklets are `booklets/Layerholm-Handbuch.html` and `booklets/Layerholm-Einrichtung.html`. `tools/package-contents.mjs:27` delivers `ANLEITUNG.md` in the main package, `:30` in the Windows package.
**Target:** clear names and responsibilities: `layerholm/INSTALLATION.md` (setting up, update, way back, commands in the container) and use consistently in the booklet sources (`booklets/*.html`). In the head of each file one sentence "what is here / what is elsewhere".
**DECISION (owner):** Does `ANLEITUNG.md` stay in the delivery package (the user reads it on the server), or does the operations doc move to `docs/` and the package gets a short version?
**Check:** doc test from R9 + `node tools/package-contents.mjs list main` (must contain the new name).
**Cost:** M (many cross-references in README, DOCS.md, help texts).

### R11 · Outdated numbers in the docs
**Is:** `CONTRIBUTING.md:148` says "about 80 test scripts"; there are 132 (`tests/*-test.mjs`) and 235 unit tests. The environment variable table (`:78`) has "state 02.12.2026" but has long since grown.
**Target:** do not write numbers out but have them generated (a `--numbers` mode like in `global-names.mjs`) or word the docs without counts. In addition a rule: the variable table gets a test that sees every `process.env.*` in the code in the table and the other way round.
**Check:** new unit test `tests/unit/doc-state.test.mjs`.
**Cost:** S.

### R12 · Generated files lie in the repository without being recognisable as such
**Is:** `tools/global-names.md` (208 KB, generated, at least "do not change by hand" in the head), `tools/code-state.json` and `tools/type-state.json` (kept only with `--lower-state`), three PDFs in `layerholm/public/` together **21.6 MB** (`handbuch.pdf` alone 14.7 MB).
**Target:** it must be decided what Git should see: the PDFs are delivery files, they stay, but deserve a note in the head of `booklets/` and a build step test (`build-booklets.mjs --pdf` must create the three PDFs again). `global-names.md` is a report file → either out of Git (in the build folder/Actions artefact) or keep it, but then marked "read only" and the docs link only the short version. For the state JSONs R20 applies.
**DECISION (owner):** Should the three PDFs (21.6 MB) and `tools/global-names.md` (208 KB) stay in Git? Reason for "yes": no build duty when delivering; for "no": clone size and noise in `git status`.
**Check:** `git status` after `node tools/build-booklets.mjs --pdf` and `node tools/global-names.mjs` may not change anything unintended.
**Cost:** S.

### R13 · Eight documents in the root, two of them identical
**Is:** `README.md`, `DISCLAIMER.md`, `DRITTANBIETER.md`, `LIZENZEN.md`, `SECURITY.md`, `VERARBEITUNGSVERZEICHNIS.md`, `CHECK-CHANGELOG.md`, `CONTRIBUTING.md`; in addition `DRITTANBIETER.md` lies a second time with the same content in `layerholm/` (once for GitHub, once in the package as an `APP_FILES` entry, `tools/package-contents.mjs:23`).
**Target:** legal texts in `docs/legal/` (LICENSE and README stay on top), review changelog with the developer docs (`docs/`), and create the double `DRITTANBIETER.md` at build time instead of keeping it.
**Check:** all links from `README.md`, `homeassistant/layerholm/DOCS.md` and `SECURITY.md` (link test in the new doc test from R9); `package-contents.mjs list main` unchanged.
**Cost:** S.

### R14 · The most important basic decisions are not written down
**Is:** Why no npm packages, why SMB instead of WebDAV/upload, why the gateway as a second process, why Caddy only on request: that stands spread in comments (`layerholm/install.sh:572` "a reverse proxy belongs on system level, not in the app", file heads like `lib/http/tls-broker.js`, `lib/backup/network-target-smb.js`) and nowhere else. The rule "no npm packages" stands only as half a sentence in `CONTRIBUTING.md` §7.
**Target:** `docs/decisions.md` with five to ten short ADRs (decision / reason / what speaks against / what you must not do). Concrete candidates: no dependencies; SMB through the program `smbclient` instead of an SMB server in Node; no web server and no TLS separation in the app, but `HTTPS_PORT` for self-operation; guest entrance always in its own process (`--permission`, UID 10100, no `fetch`); browser without build and without modules; checker in the repo instead of ESLint.
**Check:** at the next outsider test ("why is it like this?") the answer must stand in one file.
**Cost:** S.

### R15 · Comments refer to reports that do not exist in the repo
**Is:** Finding keys like `A2-705`, `bt11-3`, `J8-06`, `f2d2-6` stand in hundreds of comments; the key explanation is in `CONTRIBUTING.md` §8, the reports themselves lie, according to `CHECK-CHANGELOG.md:5`, in the owner's private folder. For everyone outside the core circle this looks like rubbish.
**Target:** The rule ("the comment names the reason itself, the id is only a pointer") is good: make it visible by (a) moving the explanation from §8 into the code head of `tools/code-check.mjs` and (b) a check step that accepts a finding key only when a reason stands in the same comment (today only a doc rule, not measured).
**Check:** extend `tools/code-check-test.mjs` by the trap "id without reason".
**Cost:** S.

---

## 4. P2: tools and package build

### R16 · The browser script list is kept in two places in exactly the same order
**Is:** `layerholm/public/index.html` loads 125 `<script>` files; `tools/type-check/tsconfig.browser.json` lists 124 of them (without the server-generated `/gen/…`) in the same order. This is checked only in the type run (`tools/type-check.mjs:83` `checkLoadOrder()`, called in `:203`). A new file that stands only in `index.html` stays unchecked; if the order is wrong, type-check turns red without the developer guessing the connection.
**Target:** generate `tsconfig.browser.json` from `index.html` (script in `tools/`, call in `check.mjs`), the file stays in Git so diff and type run stay the same.
**Check:** create a new sample file in `public/`, maintain only `index.html`, `node tools/check.mjs --only type` must see it in the type check automatically.
**Cost:** S.

### R17 · The package content stands in three places
**Is:** `tools/package-contents.mjs` is meant as a positive list and comments so ("install.sh, Dockerfile and the add-on copy the same program parts", `:11`); in fact the lists stand once more by hand in `layerholm/install.sh:27` (`SWAP="server.js package.json public lib ki gemeinsam …"`) and in `layerholm/Dockerfile:24–31` (`COPY` lines). A new directory under `layerholm/` ends up in the package today only if three files follow.
**Target:** one source. Proposal: `node tools/package-contents.mjs files Dockerfile` / `install.sh` writes the lines (generation on demand, result in Git), or a test that compares the three lists and names the difference.
**DECISION (owner):** generate package lists (one source, Dockerfile/script are written) or only a comparison test that holds the three hand lists together?
**Check:** test `tests/unit/package-content.test.mjs` (exists already for Windows: `tests/unit/package-content.test.mjs`); model available.
**Cost:** S.

### R18 · The Python part stands outside every check
**Is:** `layerholm/ki/` (`bridge.py`, `parsers.py`, `extract_order.py`, 1 578 lines) is not covered by `code-check.mjs` (only `.js`/`.mjs`), `type-check.mjs` and the test suite; `CONTRIBUTING.md:1113` says that expressly, and wants changes there only in agreement with the owner.
**Target:** a minimum of self-checking so broken Python is not first noticed by the user: `python3 -m compileall -q layerholm/ki` plus a small `unittest` folder, both as a step in `tools/check.mjs` (with a clean "skipped" when Python is missing; the AI unit tests already use a Python stand-in).
**Check:** build in a syntax error on purpose → `check.mjs` red.
**Cost:** M.

### R19 · The doc build assumes Windows defaults
**Is:** `tools/build-booklets.mjs` (`--pdf`) and `tools/guide-images.mjs` need Chrome; the default for `$CHROME` is `C:\Program Files\Google\Chrome\Application\chrome.exe`. On Linux the variable must be set, otherwise the build fails with a Windows path in the error message.
**Target:** find Chrome/Chromium on three systems itself (`google-chrome`, `chromium`, `chrome.exe`), the error message then names the three candidates plus `$CHROME`.
**Check:** `node tools/build-booklets.mjs --pdf` without `$CHROME` set on Linux.
**Cost:** S.

### R20 · The state files are understandable only from the code
**Is:** `tools/code-state.json` holds 401 of 940 files, namely only those with a measured value above 0 (`tools/code-rules-extra.mjs:291` filters `Object.values(w).some(n => n > 0)`). Whoever does not know that takes the file for outdated (66 gateway files are missing completely but are meant: missing entry = 0). The `note` key in the file says only "may not rise".
**Target:** add a rule in `CONTRIBUTING.md` §3 ("missing file = 0, a new value is an error at once") and extend the `note` key accordingly; with `--create-state` also print how many files with 0 are not written.
**Check:** after every state change compare `node tools/code-check.mjs --report` against the JSON.
**Cost:** S.

---

## 5. P3: code structure (low priority, but foreseeably needed)

### R21 · `layerholm/lib/` is a flat folder with 331 files
**Is:** only three sub-folders (`billing/receipt-reader/`, `pdf/`, `printers/adapters/`). The rest lies side by side, recognisable only by the prefix (`pforte-*` 31 files, of them 4 × `pforte-wunsch-*`, `rechnung-*` 9, `bibliothek-*` 7, `waage-*` 8, `strom-*` 6, `bot-*` 5). The signpost `CONTRIBUTING.md` §5.10 is a table that maps this by hand.
**Target:** consider it only when it gets less clear; if so, by topic (`stock/`, `printers/`, `money/`, `guest/`, `backup/`, `coast/` …) and **with** the same structure in the module map. Costs are real: state keys, type check config, import paths, doc cross-references, habits. Recommendation: for now only make the signpost (§5.10) machine-readable (JSON in the repo, docs and a test read from it), move later.
**DECISION (owner):** Want a folder move in `lib/` at all? Recommendation: for now only the map, move at the earliest from ~500 files.
**Check:** a new test compares the signpost table with the folder content.
**Cost:** S for the map, L for the move.

### R22 · There is no upper limit for file lengths
**Is:** functions (25 lines) and factories (300) are limited. Six files are over 1 000 lines: `public/help-data.js` 1 627, `public/gfx.js` 1 334, `public/settings.js` 1 258, `lib/auth/auth.js` 1 129, `server.js` 1 052, `lib/db/schema.js` 1 016 (`CHECK-CHANGELOG.md:29` lists "some long files" as accepted on purpose).
**Target:** introduce a rule analogous to `characters` as a state rule (`MAX_FILE`, measured only as a ratchet: the stock may not rise), then split the three biggest carefully; for `help-data.js` the content lies in help texts that fit better as data (JSON) or as single files per chapter.
**DECISION (owner):** Introduce an upper limit per file (proposal 1 100 lines as a ratchet), or deliberately leave long files allowed?
**Check:** on a branch delete `tools/code-state.json`, then `node tools/code-check.mjs --create-state` (the option applies only when no state file exists, `tools/code-check.mjs:866`), then count the ten biggest files against `HEAD`. Without deletion `--create-state` has no effect.
**Cost:** M.

### R23 · "Factory" is the legalised way out of the length rule
**Is:** 86 factories are over 150 lines (`code-state.json` → `factories`), 12 exceptions are on file, 309 functions count as exempt. The pattern is well justified (`CONTRIBUTING.md:1017`), but the trend is invisible: there is no value that says "there are more".
**Target:** the sum "factories over 150" and "of which over 250" as its own number in the check report, a target size in the backlog (for example −20 % by the next review run), and for the five biggest a split proposal after the pattern `createDemoRemove`.
**DECISION (owner):** target value for factories over 150 lines (proposal: 86 → 70 by the next review run).
**Check:** the number appears in the `code-check.mjs` output (today: one line in the running text).
**Cost:** S.

### R24 · `server.js` is start, security and API chain in one
**Is:** 1 052 lines, 60 functions: start up, headers/CSP, `rejectRebinding`, request chain, module creation. The part registration itself lies correctly in `lib/core/core.js` (`PARTS`, new parts at the end).
**Target:** three files as in the core pattern: `lib/server-start.js` (start up, ports, services), `lib/server-security.js` (headers, host check, body limits), `lib/server-chain.js` (order CSRF → auth → roles → feature lock → workshop layer → `handleApi`), `server.js` stays the call. The doc §5.1 already describes the chain exactly like this; only the structure does not follow.
**Check:** `node tests/all.mjs sec ssrf login` (the three security scripts exist already) + `node tools/type-check.mjs`; `server.js` is not in the `STRICT` list of `type-check.mjs`; whoever names the parts `lib/server-*.js` should add them there, otherwise the new code stays checked without strictness.
**Cost:** M.

### R25 · The former name layer is spread over 25 files
**Is:** `layerholm/lib/alter-name.js` plus the hard-coded old name in `layerholm/install.sh` (`OLD_NAME=…`, where `:580` checks old Caddy blocks), `layerholm/https-einrichten.sh:19`, `layerholm/lib/db/database-name.js`, Windows scripts, tests. Reason: existing installations, printed QR lids and certificates should keep running.
**Target:** keep a collection point, but with an expiry date: document from which version a rename no longer comes along automatically, and keep the old names centrally in one file (today also double in scripts).
**DECISION (owner):** From which version should the renaming of old installations end (today: unlimited, hence the old name in 25 files)?
**Check:** `node --test tests/unit/umbenennung.test.mjs tests/unit/install-umstieg.test.mjs tests/unit/install-swap.test.mjs` (a group-name run `tests/all.mjs alter name` does not exist and aborts with return 2) + doc section in `docs/decisions.md` (R14).
**Cost:** S.

### R26 · Two words with several meanings in the active code
**Is:** "role" means filament spool **and** user role; "workshop" means user role, workshop layer (`stockWorkshop`) and workshop tablet. This is resolved only in the glossary (`CONTRIBUTING.md` §8): the entry "job" (`:1070`) demands "print job" or "project" in new code, the entry "workshop" recommends the spellings "role workshop" / "workshop layer" / "tablet"; both are doc rules, nothing measured.
**Target:** make the rule checkable: a new key in `code-check.mjs` (or `check-features.mjs`) that reports foreign uses in new files, for example `userRole`/`spoolRole` instead of `role` in signatures; for the interface the glossary text still applies.
**DECISION (owner):** Name rule hard (checker reports) or soft (glossary + review)?
**Check:** extend the trap file `tools/code-check-trap.txt` by two cases.
**Cost:** S.

---

## 6. P4: operations: Layerholm behaves like an appliance image

The docs so far show the border: `layerholm/install.sh:572` ("a reverse proxy belongs on system level"), and still the same script installs `samba`, `clamav`, `avahi`, `tesseract` and optionally `caddy` in the LXC that `tools/proxmox/proxmox-install.sh` creates before. This is on purpose (one purpose, one box), but must be thought through cleanly.

### R27 · A Samba server is set up without asking
**Is:** `layerholm/install.sh:829–860` installs `samba`, creates user `druck`, writes a `[druckdateien]` section in `/etc/samba/smb.conf` and activates `smbd`. Caddy is at least checked for port 80 first (layerholm/install.sh:957–958 "port 80 is already taken"); for Samba the look at **445** is missing. A NAS that already serves shares gets two SMB servers and two user databases that way. In the Docker path the app does it right: `Dockerfile` holds only `samba-client`, and `docker-compose.yml` recommends the share "that your NAS already shares".
**Target:** the same check as for Caddy (`ss -ltn` on 445) with a clear hint and the proposal `NO_SAMBA=1` plus a bind mount for the print folder; document the disposal of the generated `SMB_PASSWORD`.
**Check:** installation on a machine with a running `smbd` → hint instead of a second share.
**Cost:** S.

### R28 · There is no remove path for Linux and Docker
**Is:** Windows has `uninstall-windows.ps1`; for Linux/Docker `ANLEITUNG.md` says only how to update and roll back. After removing the service, `smbd` (enabled!), `caddy` (enabled), users `druck`/`layerholm`/`pforte`, the `smb.conf` section and the Caddy block stay behind.
**Target:** `layerholm/install.sh --remove` (plus `--keep-data`): stop and disable both services, delete units, remove the Samba section with its user, remove the Caddy block only if we created it (detected by the mark `layerholm-proxy` that `:580` already uses), optionally the data folder; at the end print what is left.
**Check:** installation → remove → `apt-get --purge autoremove` proposal, `systemctl list-units | grep -c layerholm` = 0, `smbclient -L localhost -U druck` fails.
**Cost:** M.

### R29 · Foreign programs in the house, but no patch hint
**Is:** The appliance brings `samba`, `clamav`, `caddy`, `python3`, `tesseract`, `node` (NodeSource) and `fonts-dejavu`; `install.sh` sets up automatic security updates nowhere, and the app checks only **itself** for updates (`lib/core/update-check.js`). `CHECK-CHANGELOG.md:29` names the supply chain without checksums as a risk accepted on purpose; the question "who patches this?" is not answered by that.
**Target:** a section "who keeps the packages current" in the operations doc (proposal `unattended-upgrades` or a hint in the container section) and a hint in the app when `clamav` signatures or the HMS text list are older than X days (the checkers partly exist already).
**DECISION (owner):** threshold X for "signatures/HMS texts outdated" and whether the app may advise `apt update` (it installs nothing else on the system).
**Check:** document `apt list --upgradable` after installation; hint visible in *Settings › Maintenance*.
**Cost:** S.

### R30 · The app changes system files without listing them anywhere
**Is:** `install.sh` writes/backs up `/etc/samba/smb.conf`, `/etc/caddy/Caddyfile`, `/etc/default/layerholm`, `/etc/systemd/system/layerholm*.service` and puts them in its own backup list (layerholm/install.sh:639–640); when the project was renamed, `smb.conf` and `Caddyfile` were rewritten through `sed`. There is no place that says "Layerholm changes this and that on your system, and this is how you take it back".
**Target:** a table in `docs/decisions.md` (R14) **and** in `INSTALLATION.md` (R10): file, who writes it, since when, how to go back. Fits R28 (remove) and R29.
**Check:** every path in the table must appear in `install.sh` (test with grep on the table).
**Cost:** S.

### R31 · Secrets in three places, with different strictness
**Is:** `SMB_PASSWORD` in `/etc/default/layerholm` (for the share, world-readable depending on umask), `sync-schluessel.json` in the data folder (gateway ↔ app), acme.sh credentials in the container, passwords as scrypt hash in the database. For the gateway 0600 rules apply (`layerholm/lib/core/package-info.js:44`), which depend on the environment for files put back (R6).
**Target:** a table "what lies where, with which permissions, who reads along" in `SECURITY.md`, plus a diagnosis check that reports permissions that are too open in the four places (the diagnosis page already redacts values, `lib/core/diagnosis-redact.js`).
**DECISION (owner):** target permissions per file (proposal: `SMB_PASSWORD` file 0640, `sync-schluessel.json` 0600) and whether the diagnosis should warn or block.
**Check:** a `tests/unit/` test with permissions that are too open on purpose → the diagnosis reports.
**Cost:** M.

---

## 7. On purpose like this: please do not "tidy up"

| Stays as it is | Reason |
|---|---|
| no npm packages in the program, no build step, no front-end framework | `CONTRIBUTING.md` §7; the only third-party piece of code is `public/vendor/jsQR.js`, lists in `DRITTANBIETER.md`/`LIZENZEN.md` |
| own linter (`tools/code-check.mjs`) instead of ESLint/Prettier | hard own limits (25 lines, 2 levels, JSDoc with content) and ratchet states; `package-lock`/`node_modules` do not exist in the program on purpose |
| 25-line rule with factory exception | many small functions, 12 250 measured; exceptions only with a reason and a way out |
| finding ids in comments (`A2-705`, `bt11-3`) | marks from the AI review runs; rule: the reason stands in the comment, the id only as a pointer (R15 makes that measurable) |
| gateway as a second process with `node --permission`, UID 10100, own DB, without `fetch` | trust border to guests (`pforte/package.json`, `tests/unit/gateway-separation.test.mjs`) |
| `code-state.json` / `type-state.json` in Git | ratchet against falling back; change only with `--lower-state` (R20 explains the gaps) |
| paths `%LOCALAPPDATA%…` as *one* development way | exists and works; R8 only wants to unify the examples |
| Home Assistant add-on, Windows service, Proxmox script, ESP32 scale in one repo | one product, four ways to run it; `scale/` is documentation + firmware, no side program |

---

## 8. Decisions and order

### First these eight questions (afterwards 27 of 31 items can be worked off without asking)

| Question | Concerns | Recommendation in this document |
|---|---|---|
| Does `pforte/` move to `layerholm/pforte/`? | R1, R2, R4 | **yes**: Docker, `install.sh` and package build have long expected the place; the test in R4 must switch its intent first |
| Node version and `npm test`/`check` script? | R8 | Node 24 as the requirement, script **next to** `tools/check.mjs` (no program import) |
| PDFs (21.6 MB) and `tools/global-names.md` (208 KB) stay in Git? | R12 | PDFs yes (delivery), report file no |
| Package lists: generate or only compare? | R17 | compare (test), take on generation when the third list differs for the second time |
| File length upper limit? | R22 | yes, as a ratchet at 1 100 lines |
| Target value for factories > 150 lines, age warning threshold (R29), target permissions (R31), name policy (R26)? | R23, R29, R31, R26 | 70 factories · 30 days · 0600/0640 · checker reports only new files |
| Folder move in `lib/`? | R21 | no, only make the signpost map machine-readable |
| From which version does the automatic renaming of old installations end? | R25 | with the next main state, afterwards the old name only in `lib/alter-name.js` |

### Order

| Step | Items | Why first | Cost |
|---|---|---|---|
| 1 | R5, R6, R7 | So that a fresh clone turns green on every machine. Without that, every later statement "all green" is worthless. | S–M |
| 2 | R3, R20 | One command for everything and readable states: **precondition** for R16, R18 and R22, whose check steps use `check.mjs` or the states. | S–M |
| 3 | R4 (build in only the real check) + R1 + R2 | Gateway move only together with test intent and both prefix places, otherwise the gateway loses code rules and strict type check unnoticed. First settle the first question above. | M |
| 4 | Docs in this micro order: R9 → R10 → R14 → R15 → R11 → R13 → R12 | R9 splits `CONTRIBUTING.md` and so renews all line numbers: do it **before** R11 (numbers) and R13 (move of legal texts and links). R10 and R13 touch the same package lists (R17), so commit them in one go. | M |
| 5 | R27, R28, R30, R29, R31 | Operations and remove; independent of the code. R27 and R28 both change the Samba block `layerholm/install.sh:829–860`: one after the other, not in parallel. | M |
| 6 | R18, R19 | Complete the tools (needs `python3` or Chrome to check). | M |
| 7 | R22, R23, R24, R26, R25, R21 | Code rebuilds with the biggest use first; R21 (folder move) last or never. R20 (step 2) delivers the state base for R22 and R23. | M–L |

Interim state after step 3: a fresh clone is green on every machine, one command checks everything, and the gateway has its fixed place; the rest is care.

---

## 9. Appendix: how to check (state 14.12.2026)

```bash
# everything (R3: as long as no tools/check.mjs exists, one after the other)
node tools/check-features.mjs &&
node tools/code-check.mjs &&
node tools/type-check.mjs &&
node tools/global-names.mjs --check &&
node tools/code-check-test.mjs &&
node tests/all.mjs                       # 132 script tests + 235 unit tests, 4 at a time, ~90 s

# fast
node tests/all.mjs unit               # only unit tests
node tests/all.mjs gateway                # all scripts that begin with gateway-
node --test tests/unit/cost-rules.test.mjs
node tools/code-check.mjs --report layerholm/lib/core/core.js   # one file, return always 0

# after an improvement: fix the state and commit it too
node tools/code-check.mjs --lower-state
node tools/type-check.mjs --lower-state
```

**Rules for testing** (`CONTRIBUTING.md` §4): do not run two `tests/all.mjs` in parallel (fixed ports, among others 3962, 3971–3998); no network to the outside (the runner loads `tests/network-block.mjs` through `NODE_OPTIONS`); no real printers, mail, Telegram, ntfy, MQTT, Home Assistant; there are stand-ins for them; anything that depends on the date always with a fixed "today".

**Development environment** (Linux/macOS; Windows matches what `CONTRIBUTING.md` §2 describes):

```bash
# 1. Node 24 (app and gateway need 24)
# 2. TypeScript for the type check, from outside the house, fixed version:
TS=$HOME/.local/share/layerholm-dev/ts; mkdir -p "$TS"
printf '{"name":"layerholm-typecheck","private":true,"dependencies":{"@types/node":"24.19.3","typescript":"5.9.3"}}' > "$TS/package.json"
(cd "$TS" && npm install)
# 3. Programs without which tests turn red: fonts-dejavu-core (R5).
#    Optional and then "skipped": ffmpeg, tesseract-ocr + deu, clamav, smbclient.
```

This environment (container, Debian 13) has Node 24.13 and TypeScript by the pattern above; fonts, `ffmpeg`, `tesseract`, `clamav` and `smbclient` are missing, hence the seven red tests from section 1.
