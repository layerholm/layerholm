# Layerholm – Decisions

What is here: the basic decisions of the project, each with its reason, the counter-argument and the line you should not cross. What is elsewhere: how the code is built in [architecture.md](architecture.md), the rules in detail in [code-rules.md](code-rules.md).

Before every "I'll just tidy this up", ask yourself whether the thing is listed here. Then it is deliberate.

## 1. No npm packages in the program
- **Decision:** The app and the gateway run on Node 24 and its built-in modules. There is no `node_modules`, no lock file for packages, no build step and no framework in the browser. The only third-party code is `layerholm/public/vendor/jsQR.js`.
- **Reason:** The app runs in workshops without an administrator to look after it. Every dependency brings updates, security holes and a supply chain. An update consists of replacing a folder, without `npm install` and without a network.
- **Against:** You write some things yourself that a package would provide (mail sending, scheduling, PDF, Markdown).
- **Do not:** Do not pull in a package, not even "only for tests" or "only for development" inside the folder `layerholm/`. A tool outside the program (TypeScript for the type check) lives outside the project, see [tests-and-checks.md §2](tests-and-checks.md#2-run-locally). New third-party files need an entry in [legal/LICENSES.md](legal/LICENSES.md).

## 2. Own checker instead of ESLint and Prettier
- **Decision:** `tools/code-check.mjs` measures the rules of the project: functions at most 25 lines, at most two levels, JSDoc with content, lines at most 180 characters. `tools/type-check.mjs` calls `tsc` over JSDoc.
- **Reason:** The limits are tighter than anything standard rules offer. The checker knows the exception for factories and keeps a state that may not rise.
- **Against:** You maintain your own tool including its self-test (`tools/code-check-test.mjs`).
- **Do not:** Do not weaken a rule to make a finding disappear. An exception goes in `tools/code-exceptions.json` with `grund` and `ausweg`.

## 3. A state that may only fall
- **Decision:** Old defects (magic numbers, one-liners without JSDoc, duplicate lines, loose types) are stored as a number in `tools/code-state.json` and `tools/type-state.json`. A new value is an error. You write improvements down with `--lower-state` and commit them.
- **Reason:** The existing stock cannot be cleaned up in a day, but new defects should not be added.
- **Against:** A number does not say where the defect lies. The barometer at the end of `node tools/check.mjs` shows the trends, `--bericht <file>` shows the places.
- **Do not:** Never raise the state by hand. A number that rises is a finding.

## 4. Factories may be longer than 25 lines
- **Decision:** A function `create[A-Z]…` that consists almost only of inner functions may be up to 300 lines long. The target is at most 70 factories over 150 lines.
- **Reason:** The app wires its parts through factories with shared state. The small inner functions stay readable and testable one by one.
- **Against:** A 250-line factory is hard to take in. When it grows, split it by subject into two factories.
- **Do not:** Do not put control flow into the factory itself. More than three own control structures outside inner functions turn it into an ordinary, too long function.

## 5. Guests only through the gateway, a separate process
- **Decision:** Guests get access only through the guest gateway (`layerholm/gateway/`, „Gast-Pforte“). It is a separate program: own process and own database `gateway.db`, own user (UID 10100 under Docker), started with `node --permission`, and no outgoing `fetch` in the gateway code. The app has no guests.
- **Reason:** The gateway is the trust boundary to the internet. A bug in it must reach neither the main database nor the home network.
- **Against:** Two programs, two updates, a protocol between them (version and signature).
- **Do not:** The gateway imports nothing from `lib/` (`tests/unit/gateway-separation.test.mjs` checks this). Shared code lives in `layerholm/shared/` and is byte-identical in `layerholm/gateway/lib/` (`node layerholm/shared/sync-check.mjs`). Do not build guests back into the app.

## 6. No reverse proxy and no certificate management in the app
- **Decision:** The app speaks HTTP. For operation with an own certificate there is `HTTPS_PORT` with `TLS_CERT` and `TLS_KEY`. You set up a reverse proxy (Caddy) at system level, only on request (`https-setup.sh`, `gateway/gateway-https.sh`).
- **Reason:** Certificates, redirects and ports belong to the machine, not to the app. Whoever manages them in the program is liable for every misconfiguration on the internet.
- **Against:** Setting up HTTPS is an extra step.
- **Do not:** The gateway itself rejects requests from outside without HTTPS. This check stays, even when a proxy stands in front.

## 7. NAS copy through `smbclient`, not through an SMB server in Node
- **Decision:** Backups to a NAS or a Windows machine go through the program `smbclient` (`lib/backup/network-target-smb.js`). Samba provides the share for print files, and `install.sh` sets it up only when port 445 is free.
- **Reason:** Speaking SMB yourself is a job for maintained programs. An own server in Node would be a security hole in stock.
- **Against:** `smbclient` is a system package. If it is missing, the app says so and the feature stays off.
- **Do not:** Never put credentials on the command line. `smbclient` gets them through a short-lived file, and paths are checked strictly, because `smbclient` separates commands with `;`.

## 8. English under the hood, German at the surface
- **Decision:** Folders, files, identifiers, database, settings, environment variables and API paths are English. Code comments and developer docs (`docs/`, `CONTRIBUTING.md`) are English; the later English project converts the German texts that exist. The interface, messages, help and booklets for users are German. Hash routes in the browser (`#stock`, `#printer`) stay German, because they appear in mails, on labels and in saved start pages.
- **Reason:** Code, tools and error messages of libraries are English. Mixed names cost time at every search. The users speak German.
- **Against:** A German technical term („Rolle“, „Werkstatt“) does not always have an English counterpart without a double meaning. The glossary in [glossary.md](glossary.md) resolves this, and `tools/ambiguous-names.mjs` checks new names.
- **Do not:** No new German names. `tools/german-all.mjs` counts them, the state may not rise, and a new line with a German name turns the chain red.

## 9. Old names stay valid, the app converts at start
- **Decision:** What an installation has stored (data folder, tables, settings, environment variables, API paths), the app converts to the new names itself at start. It keeps reading old names and writes one line to the log. Backups with old names can still be restored. The tables for this are `shared/legacy-env.tsv` (variables) and `lib/http/api-aliases.tsv` (paths).
- **Reason:** Installations run in workshops without anyone reading beforehand what changes. An update must not break anything.
- **Against:** The transition layer stays in the code as long as old backups and scripts exist.
- **Do not:** The fixed bytes with which existing data is encrypted stay unchanged (`lib/core/format-ids.js`, test with control check). Do not remove an old name without a test that starts an installation with old names.

## 10. One repository, and German names that stay
- **Decision:** App, gateway, Home Assistant add-on, Windows setup, Proxmox script and the firmware of the scale live in one repository. Under the surface some German names stay on purpose: the wire of sync protocol 9, the information under Art. 15 DSGVO, the Telegram commands, the hash routes (they stand in mails, on labels and in saved start pages), the setup task `pforte` (the setup remembers the choice under this name) and the Windows service wrapper `layerholm-dienst.exe`.
- **Reason:** It is one product with several ways to run it. The names that stay are stored or sent by installations, older versions or devices outside the update.
- **Against:** The English rule has exceptions you must know.
- **Do not:** Do not rename one of these without a test that starts an installation with the old name and a way back to the previous version.
