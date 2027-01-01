# Contributing to Layerholm

What is here: the entry point for people who want to change the code, and a map of the developer docs.
What is elsewhere: the details in `docs/`, setup and use for end users in [layerholm/INSTALLATION.md](layerholm/INSTALLATION.md) and in the booklets `docs/quickstart.md`, `docs/handbook.md`, `docs/setup.md` and `docs/introduction.md`.

Everything users see (screens, messages, help, booklets) is German and stays German. Everything under the surface is English: code, comments, file names, identifiers, database, stored values, configuration and these developer docs. Old German names exist only as data in `legacy/` folders (see [docs/tests-and-checks.md](docs/tests-and-checks.md), section "German names").

File and function names in the docs match the code. When something no longer matches, fix the doc in the same commit. `tests/unit/doc-links.test.mjs` checks links and file names (`tools/doc-links.mjs`), `tests/unit/doc-names.test.mjs` the names, routes and command options in backticks (`tools/doc-names.mjs`).

## Licence and sign-off

Layerholm is licensed under AGPL-3.0-only with the additional terms in [NOTICE](NOTICE) (versions up to v2026.12.29: MIT). Your contribution comes in under the same licence and terms. If you contribute from outside, sign off every commit (`git commit -s`, line `Signed-off-by`): with it you certify that you may give the code, as set out in the Developer Certificate of Origin, https://developercertificate.org/. The project owner's own commits need no sign-off.

The address of the source code that the program shows stands in `layerholm/public/source-link.js` (app) and `layerholm/gateway/public/guest-head.js` (guest gateway). Someone who offers a modified version puts the address of their own source there.

## Start

1. Install Node.js 24. The app has no npm dependencies and no build step.
2. Run `node server.js` in `layerholm/` to start the app on port 3000. For work on the code, set `HOST`, `DATA_DIR` and `NO_BOT` first ([docs/tests-and-checks.md §2](docs/tests-and-checks.md#2-run-locally)): then it listens on this computer only, keeps its own data and starts no bot. Run `node tools/check.mjs` in the repository root for the whole check chain. Run `node tools/check.mjs --no-tests` for the quick checks (about 40 seconds).
3. Read [CLAUDE.md](CLAUDE.md) for the rules every change follows (check chain, duties, Git, texts).

## The docs

| File | Sections | Content |
|---|---|---|
| [docs/architecture.md](docs/architecture.md) | §1, §5, §11 | Folders in the repository, request flow, core, database, browser side, feature switches, security model, guest gateway, notes on single areas |
| [docs/tests-and-checks.md](docs/tests-and-checks.md) | §2, §3, §4 | Running locally, environment variables, check tools, tests |
| [docs/checklists.md](docs/checklists.md) | §6 | Step by step: new field, new feature, new table, new printer type, bug in a calculation |
| [docs/code-rules.md](docs/code-rules.md) | §7 | Length, depth, JSDoc, comments, file headers, texts |
| [docs/glossary.md](docs/glossary.md) | §8 | Terms, finding keys, words with two meanings |
| [docs/operations-and-packages.md](docs/operations-and-packages.md) | §9, §10 | Python part, building packages, update and rollback from the scripts' point of view |
| [docs/decisions.md](docs/decisions.md) | | Why Layerholm is built this way and what you should not change |
| [docs/quickstart.md](docs/quickstart.md), [docs/handbook.md](docs/handbook.md), [docs/setup.md](docs/setup.md), [docs/introduction.md](docs/introduction.md) | | The four user booklets as Markdown; `tools/build-booklets.mjs` builds HTML and PDF from them |
| [docs/legal/](docs/legal/) | | Disclaimer, licences, third-party notices, record of processing |
| [docs/CHECK-CHANGELOG.md](docs/CHECK-CHANGELOG.md) | | What the review runs found and changed |

Refer to a section like this: `docs/architecture.md §5.6`. The numbers stay unique across all files.

## Where to look

| You want to | Read |
|---|---|
| run the app locally or find an environment variable | [docs/tests-and-checks.md](docs/tests-and-checks.md) §2 |
| run all checks or write a test | [docs/tests-and-checks.md](docs/tests-and-checks.md) §3 and §4 |
| follow a request through the server, add a module, change a table or a page | [docs/architecture.md](docs/architecture.md) §5 |
| work on the guest gateway | [docs/architecture.md](docs/architecture.md) §5.11 |
| add a field, a feature or a table | [docs/checklists.md](docs/checklists.md) |
| know the rules for code and comments | [docs/code-rules.md](docs/code-rules.md) |
| understand a term or a finding key such as `A2-705` | [docs/glossary.md](docs/glossary.md) |
| build or ship a package | [docs/operations-and-packages.md](docs/operations-and-packages.md) §10 |
| know why something is the way it is | [docs/decisions.md](docs/decisions.md) |
| change a user booklet | the matching Markdown file in `docs/`, then `node tools/build-booklets.mjs --pdf` |
| change a device drawing in the appendix of the manual | `tools/device-images.mjs` draws `booklets/images/devices/*.svg`: `node tools/device-images.mjs` |

## Where things live

| Folder | Content |
|---|---|
| `layerholm/` | the app (`server.js`, `lib/`, `public/`, `ai/`, `shared/`), the guest gateway in `layerholm/gateway/`, `install.sh`, Dockerfile |
| `homeassistant/` | the Home Assistant add-on (the program is added when the packages are built); `repository.yaml` in the root makes the repository addable in Home Assistant |
| `booklets/` | images and templates of the booklets |
| `scale/` | firmware and build guide of the DIY scale |
| `tools/` | check tools, package build, Windows setup, Proxmox script |
| `tests/` | integration tests (`tests/*-test.mjs`) and unit tests (`tests/unit/`) |
| `docs/` | the developer docs above |
