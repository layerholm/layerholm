# Layerholm – Running Locally, Check Tools and Tests

What is here: setting up the development environment, the check chain (`node tools/check.mjs`) and the tests. What is elsewhere: structure of the code in [architecture.md](architecture.md), code rules in [code-rules.md](code-rules.md), package building in [operations-and-packages.md](operations-and-packages.md).

---

## 2. Run locally

**Node:** The only requirement is **Node 24**, for the app (`layerholm/package.json`: `">=24"`, because of `node:sqlite`), the gateway (`gateway/package.json`:
`">=24"`, because of the permission system `--permission`), the packages (Docker `node:24-alpine`, Windows setup) and all tools. The examples in this
file call `node`; if Node is not on your path, replace it with the full path.[^node-path] TypeScript (for the type check only) lives
in `~/.local/share/layerholm-dev/ts` (Windows: `%LOCALAPPDATA%\layerholm-dev\ts`).

[^node-path]: On the owner's Windows development machine: `& "$env:LOCALAPPDATA\layerholm-dev\node\node.exe"` instead of `node`.
    If Node and TypeScript still sit there in a folder with a different name from an earlier setup, rename it or create a junction (`mklink /J "%LOCALAPPDATA%\layerholm-dev" "<old folder>"`). Alternatively set `LAYERHOLM_TS` to the folder with `node_modules`. `type-check.mjs` searches only in `layerholm-dev` and in `LAYERHOLM_TS`.

**Set up a development machine (from scratch).**

1. Get **Node 24** from nodejs.org (Windows: unpack the ZIP version to `%LOCALAPPDATA%\layerholm-dev\node`; Linux and macOS:
   any way you like, `node` must be on the path). The tools in `tools/` and `tests/` run on all three systems.
2. **TypeScript for the type check.** It does not belong in the app and not in the repository. The version is fixed, because
   `tools/type-state.json` (number of type messages per file) depends on it. A different version counts differently, and
   `type-check.mjs` and with it `build-packages.mjs` then report red, although the code did not get worse.

   ```powershell
   $ts = "$env:LOCALAPPDATA\layerholm-dev\ts"; New-Item -ItemType Directory -Force $ts | Out-Null
   Set-Content "$ts\package.json" '{"name":"layerholm-typpruefung","private":true,"dependencies":{"@types/node":"24.19.3","typescript":"5.9.3"}}'
   cd $ts; npm install
   ```

   The tools search in `%LAYERHOLM_TS%` or `%LOCALAPPDATA%\layerholm-dev\ts`, and on Linux and macOS in `~/.local/share/layerholm-dev/ts`.
   Without TypeScript, `type-check.mjs` ends with exit code 2. A package build on a machine without development tools sets
   `LAYERHOLM_NO_TS=1` for that.
3. **Introducing a new TypeScript version** (a deliberate decision, not a side effect): change the version in the `package.json` above,
   run `npm install`, then delete `tools/type-state.json` and write it again with `node tools/type-check.mjs --create-state`.
   `--lower-state` is meant only for improvements with the same version. Afterwards update this paragraph with the new version.

```bash
cd layerholm
# LAYERHOLM_HMS_URL: do not fetch printer error texts from the internet
PORT=3000 HOST=127.0.0.1 DATA_DIR="${TMPDIR:-/tmp}/layerholm-dev-daten" NO_BOT=1 LAYERHOLM_HMS_URL=http://127.0.0.1:9/hms-aus \
node --disable-warning=ExperimentalWarning --import ../tests/network-block.mjs server.js
```

In PowerShell you set the same values with `$env:PORT = '3000'; $env:HOST = '127.0.0.1'; $env:DATA_DIR = "$env:TEMP\layerholm-dev-daten"; $env:NO_BOT = '1'; $env:LAYERHOLM_HMS_URL = 'http://127.0.0.1:9/hms-aus'`.

**What programs the tests need.** A fresh clone is green with `node tools/check.mjs` on every machine (Windows, Linux, macOS). If a program
from the table is missing, only the affected part is skipped: the test runner first prints "Umgebung unvollständig: … fehlt" (environment incomplete: … missing), the test reports
`ÜBERSPRUNGEN` (skipped) with the name of the program, and nothing turns red. With `node tests/all.mjs --no-fonts` you simulate a machine without fonts. At the end the runner lists every skipped check with its reason under "NOT CHECKED on this machine": nothing in that list counts as tested. A check that depends on the platform or on a program calls `skip()` in the other branch, so that it shows up there.

| Program | What for | If it is missing |
|---|---|---|
| Node 24 | everything | nothing works |
| Font (`fonts-dejavu-core`; Windows: Arial; otherwise `LAYERHOLM_FONT_DIR` with `Regular.ttf` and `Bold.ttf`) | PDF receipts in the tests `receipt-archive`, `receipt-reader`, `mail`, `plates-dunning`, `zugferd` | PDF parts skipped, XML parts run |
| TypeScript ([section 2](#2-run-locally), point 2) | type check | step `typ` skipped |
| `python3` or `python` | syntax of `layerholm/ai/*.py` and `tests/python` | step `python` skipped |
| `ffmpeg` | time-lapse video (`timelapse`, `camera-rtsps`) | parts skipped |
| `bash` (Windows: Git for Windows) | install scripts, `docker-entrypoint` (unit tests `install-*`) | tests skipped |
| `git` and a clone with `.git` | `repo-guards`, the name search in `format-ids`, `doc-identifiers` | test skipped (also for a copy without `.git`) |
| Edge (`EDGE_PATH`) | interface test `header-line` | test skipped |
| Chrome or Chromium (`CHROME`) | doc build only (`build-booklets.mjs --pdf`, `guide-images.mjs`), not the tests | message with the places searched |
| `tesseract`, `clamd`, `smbclient`, printers, mail | not needed: the tests use dummies | – |

Rule for names: the names without a prefix (`PORT`, `HOST`, `DATA_DIR`, `NO_BOT`, `TZ` and the others without `LAYERHOLM_`) are existing stock and stay; the code reads them with `process.env`. New variables are called `LAYERHOLM_<NAME>` and are read with `environment('NAME')` ([checklist](checklists.md)).

Environment variables (every variable the code reads appears in this table or in the chapter [guest gateway](architecture.md#511-guest-gateway-gateway); `tests/unit/doc-state.test.mjs` checks this in both directions. "Tests only" means the running app never sets it):

| Variable | Default | Effect |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `HOST` | `0.0.0.0` | address; for development use `127.0.0.1`, then the app is reachable only from your own machine |
| `DATA_DIR` | `layerholm/data` | data folder (database `layerholm.db`, `backups/`, `printfiles/` …). `layerholm/data/` is in `.gitignore`, but better take a folder outside the repository anyway |
| `PRINTFILES_DIR` | `<DATA_DIR>/printfiles` | network share for print files |
| `NO_BOT` | – | set = the Telegram bot does not start (`lib/core/extra-modules.js`, `lib/core/status.js`) |
| `APP_PASSWORD` | – | additional HTTP Basic protection in front of everything (`checkAuth`) |
| `TZ` / `TZ_DISPLAY` | `Europe/Berlin` | The zone of the app is a setting (`time_zone`, Settings > System). Order: setting, then `TZ_DISPLAY`, then `Europe/Berlin` (`lib/core/time-zone.js`). `server.js` sets `process.env.TZ` to the chosen zone, whatever `TZ` was. `TZ` in `util.js` is a live binding: a change applies at once. SQL uses `local_offset()` instead of the modifier `localtime` |
| `LAYERHOLM_HMS_URL` | Bambu address | list of printer error texts; in tests always `http://127.0.0.1:9/hms-aus` |
| `LAYERHOLM_NO_NETWORK_PROFILE` | off | `1`: on Windows no PowerShell query of the network profile (status page shows "nicht lesbar", not readable); `tests/helpers.mjs` sets it for all test servers (`lib/backup/windows-network.js`) |
| `LAYERHOLM_CAMERA_DIAGNOSIS` | off | `1`: on "Bild holen" (get image; camera port 322 of the H2/X1 series) the app writes the RTSP sequence to the server log (area "Kamera"): methods, status lines and names of the header fields, never their values, never the access code (`lib/camera/camera-reason.js`). Remove it again after the test |
| `LAYERHOLM_FFMPEG` | `ffmpeg` on the search path | full path to ffmpeg for the camera image (port 322) and time-lapse (`lib/core/programs.js`) |
| `LAYERHOLM_TESSERACT`, `LAYERHOLM_FONT_DIR`, `SMBCLIENT`, `HTTPS_PORT`/`TLS_CERT`/`TLS_KEY` | – | text recognition, fonts for PDF receipts, smbclient program, own HTTPS |
| `LAYERHOLM_SCAN_PORTS` | `80,8080` | additional ports for the search for outlets in the home network (comma list, for tests and special cases; `lib/power/power-scan.js`) |
| `LAYERHOLM_PYTHON` | `python3`, then `python` | Python for the order-email part (on Windows usually `python`; before: `KI_PYTHON`, still accepted) and for the step `python` of `tools/check.mjs` |
| `LAYERHOLM_TS` | see [section 2](#2-run-locally) | tools only: folder with TypeScript for `tools/type-check.mjs` |
| `GERMAN_ALL_SHOWN` | tools only: how many findings per category `tools/german-all.mjs` prints (default 15) |
| `GIT` | `git` | tools only: program that `tools/build-packages.mjs` calls for the commit in `VERSION` |
| `IMAGES_OUT` | `booklets/images` | tools only: target folder of `tools/guide-images.mjs` |
| `LAYERHOLM_HOSTS` | – | further own names of the app (comma list, for example an own domain); **security-relevant**: other `Host` names get 421 (protection against DNS rebinding, `configuredHosts`/`rejectRebinding` in `server.js`) |
| `LIBRARY_DIR` | `<DATA_DIR>/library` | folder of the model library; the app also sets it itself when an own folder is chosen in settings (`lib/library/library.js`); read by the storage guard, backup and package |
| `DATA_FOLDER_WARNING` | on | `0` switches off the Docker warning that `/data` is not a mount point of its own from the host (`lib/backup/docker-data.js`: start log, event log and a hint under "Einstellungen › Speicherplatz" (settings › storage); only with `GATEWAY_DOCKER=1` or `/.dockerenv`, never in the add-on) |
| `PUBLIC_PORT` | – | port under which the app is reachable from outside (for example Docker port forwarding), for displayed addresses (`lib/core/ui-texts.js`) |
| `DRY_MIN_MINUTES` | `20` | how long the AMS must dry until the spools count as "zuletzt getrocknet" (last dried) (`lib/inventory/ams-occupancy.js`; mainly for tests) |
| `RFID_SYNC_MS` | `15000` | tests only: interval of the chip comparison of the Bambu spools in ms (`lib/inventory/rfid-spools.js`) |
| `GATEWAY_CHECK_MS` | `300000` | tests only: how often the app compares the guest gateway with its own list when nothing else asks for it (`lib/gateway/gateway-state-check.js`) |
| `AMS_OUT_MS` | `60000` | tests only: how long a slot must be empty according to the printer until the app asks "Rolle raus" (spool out) (`lib/inventory/ams-adopt.js`) |
| `NO_LOG_HOOK` | – | set = the console is not mirrored into the app log (`app_log`) (`lib/core/core-basics.js`) |
| `LAYERHOLM_REPO` | from `package.json` | GitHub address for "Fehler melden" (report a bug), "Problem melden" (report a problem; diagnosis dialog) and the update check (`server.js`, `lib/core/update-check.js`) |
| `LAYERHOLM_STARTER` | – | set by `start-windows.ps1` (`start-windows`): the message about a taken port then names the switches of that script (`shared/port-open.js`) |
| `LAYERHOLM_UPDATE_URL` | – | tests only: address the update check asks for the latest release (dummy on 127.0.0.1; otherwise GitHub releases of the project page). The check is on by default, so `tests/all.mjs`, `tests/helpers.mjs`, `tests/network-block.mjs`, `tools/check.mjs` and `tools/guide-images.mjs` point it at a closed port |
| `LAYERHOLM_UPDATE_STATE_DIR` | `/var/lib/layerholm-update` | tests only: folder the app reads the state of the update helper from (`lib/core/update-helper.js`). It changes what the app shows, never what the helper does |
| `SSH_KEYGEN` | `ssh-keygen` (Windows: the one of Git) | the program that `tools/release-key.mjs` and `tools/release-sign.mjs` call |
| `BODY_IDLE_MS`, `BODY_STARTUP_MS` | 120000 and 30000 | tests only: idle and start-up deadline when receiving a request body (`lib/http/body-limits.js`) |
| `JSON_BODY_DEADLINE_MS` | 60000 | tests only: deadline for a JSON request body (`lib/http/http-answer.js`) |
| `LAYERHOLM_FIELD_ALIASES_FILE` | unset | tests only: path of a tab separated file whose lines are added to `lib/http/field-aliases.tsv` (probe renames without a real one) |
| `LAYERHOLM_DIAGNOSIS_SHORT` | – | tests only: `1` allows a 3 to 10 s diagnosis (`lib/core/diagnosis.js`) |
| `GATEWAY_URL`, `GATEWAY_KEY_FILE` | – | **app side of the guest gateway** (`lib/gateway/gateway-start.js`): address of the internal port. Always `https://`; only when app and gateway run on the **same device** is `http://127.0.0.1:3101` allowed (guide: `gateway/HTTPS-GUIDE.md`), and the path to the file `sync-key.json`. If one is missing, nothing happens. The feature `guest_gateway` must also be on |
| `GATEWAY_ENABLED`, `GATEWAY_DATA_DIR`, `GATEWAY_PORT`, `GATEWAY_HOST`, `GATEWAY_SYNC_PORT`, `GATEWAY_SYNC_HOST`, `GATEWAY_WINDOW_SEC`, `GATEWAY_MAX_BODY`, `GATEWAY_EVENT_PAGE`, `GATEWAY_PROXY`, `GATEWAY_PROXY_ADDRESSES`, `GATEWAY_COOKIE_SECURE`, `GATEWAY_ALLOW_HTTP_FROM_OUTSIDE`, `GATEWAY_BROKEN_DB_ASIDE`, `GATEWAY_CAPSULE_KEY_FILE` | see 5.11 | **the gateway itself** (`gateway/lib/config.js`); can also stand in `gateway.env` in the gateway's data folder. The environment wins over the file |
| `SUPERVISOR_TOKEN` | – | set by Home Assistant in the add-on; the app recognises the add-on by it (`lib/core/status.js`, `lib/library/library-paths.js`) |
| `SUPERVISOR_URL` | `http://supervisor` | address of the Supervisor API for `lib/ha/options-migration.js` (only the tests change it) |
| `BAMBU_PLAIN`, `SMBCLIENT_SCRIPT` | – | **tests only:** Bambu MQTT unencrypted on this port (dummy), smbclient dummy as a Node script |
| `ProgramFiles`, `ProgramW6432` | (Windows) | search for the Windows Defender scanner (`lib/backup/virus-scan.js`) |

**Test account:** On the first visit (`http://127.0.0.1:3000`) the setup appears; the first account becomes admin.
Without the interface: `POST /api/auth/setup` with `{"name": "chef", "password": "<at least 8 characters>"}` (works only while
there is no account yet; `handleSetup` in `lib/auth/auth.js`). The server asks for the set-up code it wrote to `setup-code.txt` in the data
folder: send it as header `X-Setup-Code`, or start a development server with `LAYERHOLM_SETUP_CODE=0`. Further accounts: `POST /api/users` with `role` = `admin`,
`werkstatt`, `ansicht` or `gast` (`ROLES` in `lib/auth/auth.js`). Forgot the password: `node server.js --reset-password` (reset password)
deletes all accounts, `--reset-2fa` (reset 2FA) switches off two-factor sign-in.

**Sample data:** *Einstellungen › Datensicherung & Export* (settings › backup; admin only) › "Beispieldaten einspielen" (load sample data), or `POST /api/demo/seed`.
`POST /api/demo/remove` removes exactly these rows again, `POST /api/demo/reset` resets everything (`lib/core/demo.js`).
The sample data goes through the normal interface and does not talk to printers or channels.

**Caution when trying things out:** With a real printer connection, Telegram, ntfy, MQTT or Home Assistant, the
app talks to real devices and services. Enter none of these while developing and set `NO_BOT=1`.

---

## 3. Check tools

Call all of them from the repository folder, for example `node tools/code-check.mjs`.

**One command for everything:** `node tools/check.mjs` (or `npm test` in the folder `layerholm/`) runs the chain in the right order: `check-features`,
`code-check`, `type-check` (before it, `browser-scripts.mjs` creates the file list of the browser type check from `public/index.html`), `global-names --check`,
`shared/sync-check`, `code-check-test`, Python syntax, then `tests/all.mjs`. The tests start only when everything before is green. At the end come the totals from the "Schulden-Barometer" (debt barometer: number of known legacy items per rule, state in `tools/code-state.json`; every number may fall, never rise, see [glossary](glossary.md#8-glossary)).
Options: `--no-tests` (also `npm run check`), `--nur <area>` (`--nur` = only; areas `funktionen`, `code`, `typ`, `namen`, `abgleich`, `selbsttest`, `python`, `unit`, `tests`, `tests:sec+ssrf`),
`--sequential`, `--continue`, `--strict`, `--show`. Exit code 0 green (anything skipped is named), 1 red, 2 wrong call or `--strict` with something skipped.

| Tool | checks | Exit code |
|---|---|---|
| `tools/check.mjs` | the whole chain in one call (see above) | 0 green, 1 red, 2 wrong call or missing prerequisite with `--strict` |
| `tools/code-check.mjs` | code rules ([section 7](code-rules.md#7-code-rules)) for `layerholm/server.js`, `lib/**/*.js`, `public/*.js` (without `public/vendor`), `tools/*.mjs` and `tests/` (without `tests/data`): length, depth, factories, JSDoc on every named multi-line function (also methods, object properties, assignments such as `res.write = …`) with a description sentence and one tag per line, line length, no silent catch (empty block or `.catch(() => {})` only with a comment on the same line). A run over everything additionally runs `global-names.mjs --pruefen` and checks the **state** `tools/code-state.json` (extra rules in `tools/code-rules-extra.mjs`): totals of magic numbers (not in `tests/`; the value of an UPPER-CASE constant does not count, other names in the same line do), duplicate lines (70 equal tokens), one-liners without JSDoc, catch with a fixed fallback value without a comment (`catch { return null; }`, `.catch(() => false)`: write the reason down) and long lines in `tests/` may not rise, factories over 150 lines may not grow or newly appear, and **files over 1,100 lines** (`MAX_FILE`) may not get longer or newly appear (state section "lange", long). The line "Ziele:" (targets) in the report names factories over 150 and over 250 lines against the target of 70 (display only) and the number of long files. Options `--report` (report), `--json`, `--warnings`, `--lower-state` (write an improvement down), single files (without state; outside the project exit code 2) | 1 on violations outside `tools/code-exceptions.json` or a risen state, 2 on measuring errors |
| `tools/code-check-test.mjs` | self-test of code-check (measures the trap file `tools/code-check-trap.txt`, factory rule, JSDoc content, silent catch, catch with fallback value, magic numbers, foreign file, duplicate places, state) | 1 on deviation |
| `tools/type-check.mjs` | types through JSDoc (`tsc` with `checkJs`, produces nothing); server and browser separately (`tools/type-check/tsconfig.*.json`). The server runs twice: normal and **strict** (`tsconfig.server-strict.json`, `noImplicitAny`); in the strict run only the files from `STRICT` in the tool count (`lib/core/core*.js`, `lib/http/routes-*.js`, `lib/mail/routes-mail.js`, `lib/printing/print-costs.js`, `lib/core/feature-lock.js`, `lib/db/tables-rules.js`, `lib/http/http-error.js`, three purchasing and stock files, `lib/gateway/gateway-*.js`, the gateway and the four server parts `lib/http/server-start.js`, `request-security.js`, `request-chain.js`, `body-limits.js`; please add a new file there). Outside `STRICT`, `noImplicitAny` and a third run with `strictNullChecks` (`tsconfig.server-nullchecks.json`) count per file against `tools/type-state.json`; the totals may not rise. The tsc runs go in parallel (output in fixed order, about 7 s instead of about 18 s). Options `--nur server\|browser`, `--liste` (list), `--code TS2345`, a file part as filter, `--lower-state` | 1 on type errors or a risen state; if TypeScript is missing: 2 (explicitly skipped only with `LAYERHOLM_NO_TS=1`). TypeScript is searched in `%LAYERHOLM_TS%` or `%LOCALAPPDATA%\layerholm-dev\ts` |
| `tools/check-features.mjs` | every feature key only once in `lib/core/features.js`; every queried key (`feat…('…')` such as `feat`/`featOn`/`featureOn`, `functionAn('…')`, `…FeatOn('…')`, `isOn(…, '…')`) is in the list; **nobody reads `ui.features` directly** (allowed only in `DIRECT_ALLOWED` in the tool: `lib/core/features.js`, `lib/core/settings.js`, `lib/core/demo.js`, `public/feature-switches.js`) | 1 on deviation |
| `tools/global-names.mjs` | duplicate global names of the browser scripts (error) and names without the prefix of their file (warning; the prefix comes from the line `Präfix: …` in the file header); writes `tools/global-names.md` (`--check`: check only, `--counts`: totals) | 1 on duplicate names |
| `tools/german-all.mjs` | counts German names in all categories A to K per package (see the section "German names" below); state `tools/german-all-state.json` may only fall; diff lock; unit test `german-all-legacy.test.mjs` | 1 on a risen state or a new German line |
| `tools/ambiguous-names.mjs` | reports identifiers with a double meaning (`role`, `roll`, `workshop` without a clarifying addition, glossary in [section 8](glossary.md#8-glossary)); the existing count `tools/ambiguous-names-state.json` may only shrink (unit test `repo-guards.test.mjs`, part of the step "namen" of `check.mjs`); `--liste` names the hits with the unambiguous form, `--lower-state` writes a smaller count down | 0 green, 1 new name |
| `tools/rename-field.mjs` | `node tools/rename-field.mjs <old> <new> --files <file>... [--dry-run]` renames an identifier word for word in code only; strings, SQL texts, template text, regular expressions, comments and files outside the list are reported, not changed; a new name that is already used is refused (`--force`); `--strict` returns 3 when something was only reported (unit test `check-tools.test.mjs` with trap and counter-test); `tools/js-segments.mjs` splits the source | 0 done, 2 wrong call or clash, 3 reported with `--strict` |
| `tools/route-callers.mjs` | `node tools/route-callers.mjs` lists every HTTP route no part of the interface calls; routes for devices and scripts stand in `EXCEPTIONS` with their reason (unit test `route-callers.test.mjs`); `tools/js-segments.mjs` splits the source | 0 nothing, 1 findings |

## German names (tools/german-all.mjs)

One counter covers every German name under the surface. It replaced `german-names.mjs` and `german-props.mjs`. There is no keep list.

**Categories.** A identifiers (variables, functions, classes, parameters, imports), B keys and properties (object keys, `.name`, JSON keys), C stored values and SQL words (one-word strings, words in SQL texts), D wire, MCP tools, Home Assistant options and firmware, E routes, F file and folder names, G CSS classes, ids and data attributes, H environment variables, config keys and script switches, I log fields, J everything of A to I inside tests, K German comment lines (counted per line, also in developer docs).

**What is allowed.** Only three places may carry German names:
- `legacy/` folders at any depth: old names as data for migration, way back and aliases.
- Alias, rollback and legacy tests (the file name has `alias`, `rollback` or `legacy` in it) whose first lines carry the marker `// german-all: allow legacy names (<reason>)`. The marker counts only in such files.
- `tools/german-visible.tsv`: visible text only, for example Telegram words that users type or hash routes in the address bar. One line per word: word, file or glob, reason. A line without a reason is an error. Never list a name that is used only inside the program.
Free text with spaces or capitals in strings is visible text and is not looked at. User docs (`docs/quickstart.md`, `docs/handbook.md`, `setup.md`, `introduction.md`, `docs/legal/`, the booklets, `CHANGELOG.md`, `INSTALLATION.md`, `DOCS.md`, `BUILD.md`) stay German and do not count.

**Detection.** A name is German when it has an umlaut or a part (camelCase, snake_case, kebab-case) is in `words` of `tools/german-words.json`. A name in `not_german` there is never German. A part of five or more letters with a German ending or letter group (`-ung`, `-keit`, `-heit`, `-lich`, `-schaft`, `sch` inside a word) is a suspect. A suspect counts as a hit until you add the part to `tools/english-ok.json` (English word) or `words` (German word).

**Two locks.**
1. The state `tools/german-all-state.json` holds the upper limit per package and category. A value may only fall. `node tools/german-all.mjs --lower-state` writes lower values, never higher ones.
2. The diff lock: a line added since the base commit in `tools/german-all-base.txt` that carries a German name or a German comment turns the chain red at once. Without the base commit the lock reports "skipped".

**Owner map.** `tools/name-owner-map.json` assigns every file of the repository to exactly one package 1 to 6, so the packages never share a file. Explicit entries in `files` win over the first matching glob in `rules`. `shared` names the files all packages touch (CHANGELOG, the state, `german-visible.tsv`) and the rule for each. A new file needs a rule or an entry, otherwise `tests/unit/german-all-legacy.test.mjs` fails.

**Legacy files per package.** Each package writes its own files in `layerholm/legacy/` (gateway: `layerholm/gateway/legacy/`). `layerholm/shared/legacy-files.js` loads and merges them (a copy lives in `gateway/lib/`, kept equal by `shared/sync-check.mjs`):
- `aliases-pN`: kind, old, new, note (kinds: route, field, env, flag, file, mcp, wire-key, wire-path, header, command).
- `names-pN`: database renames (`step`, `settings`, `tables`, `columns`). `lib/db/names-migration.js` merges them into its rename tables.
- `values-pN`: stored value maps (`step`, `values: [{ table, column, map }]`). `lib/db/values-migration.js` merges them.
- `steps`: the reserved version numbers, base 13, p2 = 14, p3 = 15, p4 = 16, p5 = 17, p6 = 18. A package is in use when it has a names or values file. `NAMES_VERSION` in `lib/db/names-migration.js` stays a plain number (the way back reads it from the source) and must be at least the highest step in use; `tests/unit/legacy-files.test.mjs` checks this. Never reuse or renumber a step.

**Self test (counterproof).** `tools/legacy/german-all-traps.json` holds one trap per category with deliberately German names. `tests/unit/german-all-legacy.test.mjs` requires that each trap is found in its own category, that clean English code has no hit, that the diff lock catches a new German line and that every file has one owner. If a detection fails silently, this test turns red.

**Use.** `node tools/german-all.mjs` prints the table (packages by categories) and checks both locks. Options: `--list` with `--category A`, `--package 3` and `--file text`; `--json`; `--lower-state`; `--create-state`; `--no-diff`; `--base <commit>`; `--root <folder>`. Exit code 0 ok, 1 state risen or diff lock hit, 2 wrong call.

**Type check and core:** The core is typed ([section 5.2](architecture.md#52-the-core-libcorecorejs)). Whoever reads a name from `core` that no part registers
(typo, renamed function) gets an error TS2339 ("Property … does not exist on type
'Kern'") in `type-check.mjs`, also for `core.late`. What the type check does not see (wrong order of the parts) is reported by the server at
start with a clear error message ("Kern: createX liest „y“, bevor ein späterer Teil es anlegt …", meaning createX reads "y" before a later part creates it).

**When:** `node tools/check.mjs` before every commit. `tools/build-packages.mjs` calls the same chain (without tests; TypeScript is mandatory) and builds no package when a step is red.
When a state falls (existing stock reduced), write it down with `--lower-state` and commit it too.

**Gaps in the state files are intended.** `tools/code-state.json` and `tools/type-state.json` list only files with at least one measured value above 0 (example: `code-state.json` has a good 400 of about 940 checked files; the gateway files with all 0 are missing). **A missing file counts as 0, and a new value above 0 is an error at once.** When writing (`--create-state`, `--lower-state`) the tools say how many files with all 0 were not included. You do the comparison with the measurement using `node tools/code-check.mjs --report`.

---

## 4. Tests

### Windows setup check (tools/windows/setup-check.ps1)
The Pascal code of `tools/windows/layerholm.iss` cannot run in the test chain, so the built setup is checked for real in a throwaway Windows VM. Run it after every change to the setup.

1. Take a snapshot of the VM. The script deletes Layerholm and its data folders.
2. Build the two setups on any Windows PC (prerequisites as in `tools\windows\build.ps1`): `powershell -ExecutionPolicy Bypass -File tools\windows\setup-check-build.ps1 -Node <node.exe> -WinSW <WinSW-x64.exe> -Iscc <ISCC.exe> -Out <folder>`. It writes `<folder>\Layerholm-Setup.exe` and `<folder>\broken\Layerholm-Setup.exe` (server ends just before it opens its port, after the database update, for the rollback checks). For the update from a previous version, also build an older commit (`git archive <commit>`). Run `-Only older` a second time with a build from before the English names (commit `8585e482~1`): then the rollback also restores the data.
3. Copy the two setups and `setup-check.ps1` with `setup-check-gui.ps1` (same folder) into the VM. In an elevated PowerShell on its desktop:
   `powershell -ExecutionPolicy Bypass -File setup-check.ps1 -Setup Layerholm-Setup.exe -BrokenSetup broken\Layerholm-Setup.exe -OldSetup old\Layerholm-Setup.exe -Gui -DestroyData`
4. Every check prints `OK` or `FEHLER`; the exit code is the number of failures. `-Only fresh,scope` runs single blocks (`fresh`, `update`, `rollback`, `older`, `scope`, `folder`, `gateway`, `planted`, `uninstall`, `legacy`, `gui`). Roll the snapshot back afterwards.

`-Gui` walks the wizard with window messages (ready page, finish page, set-up code, notice about a public network; it switches the network category to public for one run and back). Not covered: the password window of `rollback-windows.ps1` for an encrypted backup, an older installation whose guest gateway still lies in `pforte\`, and reachability from a second computer.

### Tests run the code, they do not read it
A check whose condition comes from the text of an app or project file stays green when the line is there and the behaviour is broken. Run the function, click in the browser (`tests/edge-cdp.mjs`) or read the server answer; measure CSS claims (44 px, contrast, wrapping) in the browser.
Reading source is allowed for guards only: a name is gone, app and gateway agree, a link is valid, the documentation names a command. Mark them with the reason:
`// source guard: <reason>` on the line, above the statement or above the `test()`; `// source guard (file): <reason>` in the head of a file that holds guards only.
`node tools/test-source-checks.mjs` counts unmarked checks per file against `tools/test-source-state.json` (`--list` shows them, `--lower-state` records a fall). The unit test `test-source-guard` turns red when a file rises; a new file starts at 0. It needs TypeScript like the type check.


```bash
node tests/all.mjs            # all test scripts and unit tests
node tests/all.mjs sec ssrf   # only these scripts
node tests/all.mjs unit    # unit tests only
node --test "tests/unit/*.test.mjs"     # unit tests directly (node:test), or: tests/all.mjs unit
```

- **Test scripts** `tests/*-test.mjs`: each runs on its own, starts its own server if needed (`server.js` with an
  empty temp data folder, `127.0.0.1` only) and reports lines `OK …`, `FEHLER …` (error) or `ÜBERSPRUNGEN …` (skipped).
  Shared helpers in `tests/helpers.mjs` (`APP`, `APP_URL`, `DATA`, `ok`, `skip`, `startServer`, `client`, `freePort`).
  A script ends its servers itself: `await s.stop()` after the last check (with `sharedServer()` too), otherwise the run keeps its data folder.
  Fixed test data in `tests/data/` (sample e-invoices `zf/`, self-signed test certificate `tls/`), the
  smbclient dummy in `tests/receipt-archive-smb.mjs`.
- **Unit tests** `tests/unit/*.test.mjs` (`node:test`) for pure calculation functions and modules with an in-memory database:
  print costs, retention, `round2`/`parseAmount`, receipt reader rules, invoice rounding and cancellation rules
  (`invoicing`), 3MF limits (`input-limits`), migration size, shipping distribution, long-term, AI queue with a
  Python dummy (`ai-connection`, `runBridge` as a dependency), AI address and time limit (`ai-connection`), message of the
  nightly backup (`backup-runs`), HTML characters in mails, `errorText` in the log, redaction of the diagnosis (`diagnosis`), jump targets into the settings including all links to them (`navigation`, loads the browser script in `node:vm`), filament profiles from all slicers including the XML reader (`slicer-profiles`, invented profiles, in-memory database); AMS live in the grid (`ams-grid`, loads gfx.js and ams-graphic.js in `node:vm`); shelf clip over 1 or 2 struts, left/right, flush/centred, NFC, test sizes (`compartment-clip`); template `template-core-factory`. `tests/unit/index.js` makes sure that
  `node --test tests/unit/` accepts the folder (equivalent: `node --test "tests/unit/*.test.mjs"`).
- **Producer against reader** (a renamed value, attribute or field turns red):
  - `tests/unit/value-contracts.test.mjs` with `value-contracts.mjs`: for stored and sent states the words are collected from the code, on the writing and on
    the reading side. `tests/value-flows-test.mjs` confirms them against real flows and switches every notification kind off.
  - `tests/unit/notify-types.test.mjs`: every kind that is sent is listed in `NOTIFY_TYPES` and the other way round; each one reaches a fake ntfy and stays
    silent when switched off.
  - `tests/unit/markup-css.test.mjs`: ids, classes, form fields, data attributes and links into the settings that are
    read also have to be written.
  - `tests/unit/sql-old-values-legacy.test.mjs`: no SQL text of app or gateway names a renamed column together with its old word.
  - `tests/scale-answer-fields-test.mjs`: every field the scale firmware reads exists in a real answer. `tests/api-fields-edge-test.mjs`: the same for the
    fields the pages of app and guest gateway ask for.
  - `tests/every-button*-edge-test.mjs` (shared sweep `every-button.mjs`): every button, switch and select of all pages and settings areas is clicked at
    1280 and 375 px; delete and booking buttons also with „yes“. A refusal that is right in a test is named one by one (`REFUSALS`), each with its reason.
    `SWEEP=#page` limits a run, `SWEEP_LIST=1` names every click.
  - `tests/double-sweep-*-edge-test.mjs`: the same sweep as double taps (`SWEEP_DOUBLE=1`, `every-button-double.mjs`). The page holds every changing request
    for 700 ms and answers it itself; the same request leaving twice is a finding. `DOUBLE_PRESSED=<file>` and `node tests/double-tap-missing.mjs <file>`
    list the locked buttons no run reached; those belong into the table of `tests/double-tap-edge-test.mjs`.
  - Every Edge test: when the test is killed, its Edge processes end too (`edgeWatch` in `tools/temp-run.mjs`, checked by `tests/edge-orphan-test.mjs`).
  - `tests/offline.mjs`: imported by tests that click around, so that their servers reach only this machine also when started on their own.
- **Runner** `tests/all.mjs`: up to 4 scripts at once (own ports per script), summary green/red, exit code 1 on errors, `--show` shows
  all output. It sets `LAYERHOLM_HMS_URL=http://127.0.0.1:9/hms-aus` and `LAYERHOLM_NO_NETWORK_PROFILE=1` and loads the
  **network block** `tests/network-block.mjs` through `NODE_OPTIONS`, also into the test servers: only connections to this machine are allowed, DNS for foreign
  names and multicast are rejected and shown per test ("Netzsperre hat abgewiesen: …", network block rejected). Whoever starts a script on its own
  uses `node --import ./tests/network-block.mjs tests/x-test.mjs` or simply `tests/all.mjs x`.
- **Abort ends the whole tree.** `tools/check.mjs` and `tests/all.mjs` start their children with `treeSpawn` (`tools/process-tree.mjs`): on Linux each child leads its own process group,
  on Windows `taskkill /T /F` ends the child with everything below it. Ctrl+C, SIGTERM, SIGHUP and the end of the runner kill all children (test script, app server,
  gateway, Edge). A single script that runs longer than 10 minutes (25 for a button sweep) is ended the same way and counts as red (`LAYERHOLM_TEST_TIMEOUT_S` shortens the limit); a single
  unit test gets 5 minutes (`node --test --test-timeout`). If the runner itself is killed without any chance to react (SIGKILL, `taskkill /F`), test scripts and
  servers notice it within 2 s and end themselves (`tests/parent-watch.mjs`, parent named in `LAYERHOLM_PARENT_PID`). Proof: `tests/abort-test.mjs`.
  Windows: libuv already ends the Node children of a Node process that dies; the tree kill and the watch are for what lies outside that job (detached servers, Edge).
  The runner also ends itself when the process that started it is gone (on Windows no signal tells it); `LAYERHOLM_KEEP_ORPHAN=1` keeps a run that is meant
  to outlive its starter. On Windows an Edge helper or a Git Bash script can leave the process tree; a small watcher ends every process that still names the run
  folder in its command line once the runner is gone. The random folder name belongs to one run, so no foreign process is hit.
- **Nothing stays in the system temp folder** (`tools/temp-run.mjs`). `tools/check.mjs` and `tests/all.mjs` create one folder
  `lh-run-<pid>-xxxxxx` per run and point `TEMP`, `TMP` and `TMPDIR` of every child to it (`LAYERHOLM_RUN_TEMP` tells a nested
  call to reuse it). The folder is removed at the end: green, red, crash, Ctrl+C and time limit. A script started on its own gets
  such a folder with its first `tempDir(prefix)`. What is still locked at the end (open database, a server that is ending) is
  removed by a small detached process. A runner that was killed hard leaves its folder; the next start removes folders of
  this name that are older than one day and whose process is gone. Links are never followed.
  **In a test always use `tempDir(prefix)`** (from `tests/helpers.mjs`, in unit tests from `tools/temp-run.mjs`), never
  `mkdtemp` in the system temp. Old program versions that tests take from git (`layerholm-old-<commit>`) are extracted once per run
  into the run folder. Proof: `tests/temp-cleanup-test.mjs`; `LAYERHOLM_TEST_SCRIPTS_DIR` lets it run example scripts through the real runner.
- A `node --test` started by hand has no time limit; only the run through `tests/all.mjs` ends a hanging test.
- **No fixed waits.** A test waits for the result (`waitUntil`, `waitInPage`, `settled` of the Edge helpers, `statePolls`, `syncRounds`, the `reports` of
  `tests/mqtt-stub.mjs`). Where the time itself matters (nothing may happen within it, an upper limit, a delay that is under test), the line says why in a
  comment. `tests/unit/test-habits.test.mjs` reports every fixed wait of 100 ms or more without one.
- **Keep-alive of test servers:** `tests/keep-alive-preload.mjs` raises the idle keep-alive of the app and gateway servers started by tests to 60 s (Node default 5 s), so a test process that stood still does not hit a closed connection (`tests/keep-alive-test.mjs`).
- **Starting a test server** (`startServer` in `tests/helpers.mjs`, the gateway in `tests/gateway-helpers.mjs`) waits up to 120 s for the start line and stops waiting as soon as
  the process ends. On a busy machine a cold start takes 30 s and more (`tests/start-wait-test.mjs` delays it by 40 s). Check `isReady` before the first request.
- **Rules for tests:** never the internet, never real printers, mail, Telegram, ntfy, MQTT or Home Assistant. There are
  local dummies for everything (fake SMTP, fake ntfy, fake HA, fake Moonraker …). The tests use fixed ports
  (among others 3962, 3971 to 3998) or free ports; so never start a second test run (`all.mjs`) in parallel.
- **Anything date-dependent** always with a fixed "today" in the test (see `NOW` in the receipt reader tests, `NOW` and the simulated clock
  in `tests/backup-test.mjs`), never with the real date.
- `tests/timelapse-test.mjs` needs `ffmpeg` for the video part; without ffmpeg it reports "übersprungen" (skipped).
- **Gateway tests and UNC paths (Windows):** In these tests the gateway starts under `node --permission`, and that does not tolerate a UNC path (`\\computer\share…`). `tests/gateway-helpers.mjs` then aborts at once with a hint. Map the working folder to a drive letter (`net use Z: \\computer\share` or `subst`) and start the tests from there. All other tests also run from a UNC path.
- New test: create `tests/<name>-test.mjs` (name after the content, for example `partial-spools-dsgvo-test.mjs`, no backlog numbers);
  `tests/all.mjs` reads the folder itself (`readdirSync`), there is no list to enter it in.
- **Template for a core factory with an in-memory database:** `tests/unit/template-core-factory.test.mjs` (example
  `computeCost`; trap: `setupSchema` creates a printer with price 0 through `insertDefaults`, so enter your own values first).
