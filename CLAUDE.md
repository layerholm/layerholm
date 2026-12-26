# Layerholm: notes for Claude and co-developers

What is here: the rules every change follows (check chain, duties, Git, texts). What is elsewhere: structure and checklists in [CONTRIBUTING.md](CONTRIBUTING.md) and `docs/`.

Workshop app for 3D printers. Node.js 24 (ES modules, JSDoc types), SQLite through `node:sqlite`, no npm dependencies.
The interface and its texts are German. Structure, code rules and checklists are in [CONTRIBUTING.md](CONTRIBUTING.md) and the files under `docs/`. Read them first.

## Folders
- `layerholm/`: the app (server `server.js`, `lib/`, interface `public/`, `shared/`, `ai/`, installers and Dockerfile)
- `layerholm/gateway/`: the guest gateway, a program of its own. It imports nothing from the app (`tests/unit/gateway-separation`)
- `tools/`: check tools, package build (`build-packages.mjs`), Windows setup, Proxmox script
- `tests/`: `tests/unit/*.test.mjs` (node --test) and `tests/all.mjs` (full run)
- `docs/handbook.md`, `docs/setup.md`, `docs/introduction.md`: sources of the booklets. `booklets/` holds images and templates. `node tools/build-booklets.mjs --pdf` builds the PDFs
- `scale/`: firmware and build guide of the scale
- `homeassistant/` and `repository.yaml` (root): the Home Assistant add-on and the repository file for the address `https://github.com/layerholm/layerholm`
- `docs/refactor.md`: the rebuild plan (state of the English names, decisions of the owner)

Clone and release package have the same layout: the gateway lives in `layerholm/gateway/`, the Docker build runs in the folder `layerholm/`. Still check installation paths from **both** sources.

## Check chain (all green, otherwise not done)
Everything in one command: `node tools/check.mjs` (or `npm test` in the folder `layerholm/`; `--no-tests` for the quick checks). Missing system programs report "skipped", never red. The single steps:
```
node tools/code-check.mjs        # judge by the return code; "risen" is an error
node tools/type-check.mjs
node tools/global-names.mjs --check
node tools/check-features.mjs
node layerholm/shared/sync-check.mjs
node tools/german-all.mjs        # German names (categories A to K) per package; the state may only fall; a new line with a German name turns it red
node --test tests/unit/*.test.mjs
node tests/all.mjs               # must be green without a retry; a red test is a bug you fix (find the cause), not retry
```
Code rules in short: functions at most 25 lines, named functions with a JSDoc line, lines at most 180 characters.
The state in `tools/code-state.json` may not rise.

## Duty with every change
- New functions can be switched off and are off by default when they touch printers, outlets or send data outside. One exception, approved by the owner: a new installation searches GitHub for new versions (on by default, twice a day, can be switched off).
- Every change gets a test **and** a counterproof: with the old state the test must be red.
- Think of the neighbouring paths: create, edit, delete, rebook, restore a backup, every role (admin, workshop, view only), guest through the gateway.
- Look at the interface at 375 px and 1280 px width.
- Check installation paths from **both** sources: a fresh `git clone` and the release file. Follow the guide word for word.
- What did not run on real devices is marked as untested, visibly, in the app, in the help and in the docs.
- No tests against real printers, outlets or external services. Only stand-ins.
- Language: what users see (interface, messages, help, handbook, setup, `INSTALLATION.md`, "What is new") is German; an English interface comes later. Everything under the surface is English: folders, files, identifiers, database, stored values, configuration, code comments, test names and developer docs (`docs/`, `CONTRIBUTING.md`, `docs/refactor.md`). The only German allowed is visible text. Write new things in English right away. Old names stay only as data in `legacy/` folders (aliases, migration, way back), see `docs/tests-and-checks.md`, section "German names" (owner 15.12.2026 and 21.12.2026).

## Git
- Commits only as `densch-labs <360298322+densch-labs@users.noreply.github.com>`, never with a private address.
- The folder `privat/` and `CLAUDE.local.md` are not in git and never enter the repository.
- The former name of the app appears nowhere in the repository, not in tests or docs either (`grep -rIi` must find nothing). The fixed bytes that existing data is encrypted with are stored as hex in `layerholm/lib/core/format-ids.js` and never change.

## Texts
Docs, help, README and release texts: short active sentences, address the reader with "you" (German texts: "du"), no dashes as punctuation, no filler words.
