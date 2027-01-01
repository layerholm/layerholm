# Layerholm – Operations and Packages

What is here: the Python part for order emails, package building and distribution, update and rollback from the point of view of whoever changes the scripts. What is elsewhere: setup and use for users in [../layerholm/INSTALLATION.md](../layerholm/INSTALLATION.md), structure in [architecture.md](architecture.md).

---

## 9. Python part (order emails)

- **Where:** `layerholm/ai/`: `extract_order.py` and `parsers.py` (recognition of order emails: shop parsers, otherwise a
  language model; the owner's own code, "unchanged from the AI project"), `bridge.py` (bridge to Node).
- **What for:** Paste or share an order email, get a proposal for the goods receipt (`/api/ai/…`, `lib/ai/ai.js`).
- **How it starts:** `lib/ai/ai-queue.js` (`runBridge`) starts `python3 -I ai/bridge.py` per job
  (`LAYERHOLM_PYTHON` replaces `python3`), sends a JSON object over stdin (`mode: "parse"` = parser only, `"llm"` = with
  model) and reads the last output line as JSON. Only one AI job runs at a time, with a time limit; the
  shop parsers also run one after another (`runParseInTurn`, at most 5 waiting, otherwise 429), at most 20 mails wait
  for the AI (`MAX_OPEN_JOBS`). Python **3.9 or later** (`MIN_PYTHON`). "Connection refused" is retried only twice briefly,
  429 or a dropped connection up to 12 times. The address of the local AI has no default (empty = not set up).
  Assignment to stock (manufacturers, varieties, colours, learning from corrections) is in `lib/ai/ai-assignment.js`, settings in
  `lib/ai/ai-settings.js`.
- **Not covered:** code-check, type-check and the tests do **not** cover the Python part. Change it there only in
  agreement with the owner.
- The other AI features (bot questions, price fallback, label photo, receipts) run in Node through `lib/ai/llm.js`.

---

## 10. Building and distributing packages

- `node tools/build-packages.mjs` (do not run it casually: it writes `layerholm/VERSION`, the add-on version and
  the packages): first checks ([section 3](tests-and-checks.md#3-check-tools)), then builds
  `layerholm.tar.gz` (folder `layerholm/` without `data`, `daten`, `.claude`, `__pycache__`) for `install.sh` and Docker,
  `layerholm-ha-addon.tar.gz` (Home Assistant add-on: `homeassistant/layerholm` + `server.js`, `lib/`, `public/`, `ai/`
  …) and puts `proxmox-install.sh` next to them. `tests/` lies outside `layerholm/` and never goes into a package.
- `layerholm/install.sh`: installation and update on Debian/Ubuntu/Raspberry Pi OS (app to `/opt/layerholm`, data in
  `/var/lib/layerholm`). Proxmox: `tools/proxmox/proxmox-install.sh`.
- Docker: `layerholm/Dockerfile` (`node:24-alpine`, plus python3, samba-client, ffmpeg, clamav, tesseract …),
  `layerholm/docker-compose.yml`. One layout for both sources: clone and package have `Dockerfile`, `docker-compose.yml`, `.dockerignore` and `gateway/` in the folder `layerholm/`,
  and the build context is always this folder (`context: .`, no `APP_DIR`). The command is the same in both cases: `cd layerholm && docker build .`.
  `tests/unit/docker-build.test.mjs` checks every COPY source and `.dockerignore` against both rebuilt folders.
  The container path of the data is always `/data`.
  Ready-made image: `.github/workflows/docker-image.yml` builds on every tag `v*` (format `v1.2.3`, otherwise the run aborts) from the context `layerholm/`
  for `linux/amd64` and `linux/arm64` and pushes to `ghcr.io/layerholm/layerholm` (version number, `major.minor`, `latest`; no `latest` for pre-releases).
  The manual start only builds. The build context is `layerholm-paket/`, assembled by `node tools/package-contents.mjs copy main layerholm-paket` (same content as the package, including `scale-kit/`). Every action is pinned to a full commit SHA (version comment behind it),
  permissions `contents: read` and `packages: write`. For a new version of an action, fetch the SHA with `git ls-remote` and take a release at least two weeks old.
  The Dockerfile runs `layerholm/docker-licenses.sh` after `apk add`: it writes `/usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md` (every apk package with version, license, aports folder, plus the written source offer) and aborts if the list does not match `apk list --installed`.
  The Home Assistant add-on uses the same image: `homeassistant/layerholm/config.yaml` has `image: ghcr.io/layerholm/layerholm`, and the Supervisor pulls the tag `version`. Push the image first, then set `version`. `build-packages.mjs` removes the `image` line from the add-on package, which keeps building locally.
  The workflow writes `layerholm/VERSION` before the build (like `build-packages.mjs`). `docker-compose.yml` names the same image as `image` and keeps `build`
  for building from the folder. `tests/unit/docker-image-workflow.test.mjs` checks the workflow as text, with a control check; a run on GitHub is still missing.
- Windows: `tools/windows/build.ps1` + `layerholm.iss` (Inno Setup, service through WinSW) → `Layerholm-Setup.exe`;
  for a quick try without setup use `layerholm/start-windows.cmd`.
- **Legal texts in the package:** `LICENSE` and `THIRD-PARTY.md` (third-party notices) also lie in `layerholm/` (clone installation and Docker build need them there). `docs/legal/THIRD-PARTY.md` is the maintained source; renew the copy with `node tools/package-contents.mjs legal`. The package build always takes the source, and a test compares both.
- **Release text (read by the app):** the window "Update verfügbar" shows the body of the GitHub release. Write it in German for users. A section `## Kurz gesagt` with at most six bullet points is what the window shows. Without that section it shows the first six bullet points of the body; without any bullet point only the version and the link. Only headings, bullet points and bold are understood; HTML, images and links are removed, each point is cut at 200 characters. Drafts and pre-releases are never reported.
- **Release tags:** `v2026.12.24`, a second release of the same day `v2026.12.24-2` (month and day without leading zero). The app compares date and number of the day. Set `LAYERHOLM_RELEASE` to the tag of the release (for example `v2026.12.24`; or tag HEAD) before `build-packages.mjs`, so the package knows its own release. The Docker workflow also gives `-N` tags `latest`.
- **Version:** `layerholm/VERSION` (release date, number of the day if above 1, commit; `tools/version-text.mjs`) is created by the package build, shown at the bottom of settings and help and
  at the end of `install.sh`; without the file the app shows "Entwicklung" (development).
- In detail for end users: `README.md` (installation) and `layerholm/INSTALLATION.md`.

### Signing a release (update helper)

The update helper (Linux: `layerholm/helper/update-helper.sh`, Windows: `tools/windows/update-helper/`) installs only files signed with a key whose public part is in the
installed `release-signers`. Without a key line in the package the helper refuses everything and the app offers only the command;
`build-packages.mjs` says so loudly. With `LAYERHOLM_RELEASE` set it stops instead: a release without a key would leave the
button update dead in every installation. To build such a package on purpose: `node tools/build-packages.mjs --without-key`.

- **Create the key once** (owner, on their own computer): `node tools/release-key.mjs <folder outside the repository>`. ssh-keygen
  asks for a password, a key without one is deleted again. Keep the private key offline with a copy in a second place. Commit the
  changed `layerholm/helper/release-signers`, it holds only the public key.
- **For every release:** set `LAYERHOLM_RELEASE`, run `build-packages.mjs`, then
  `node tools/release-sign.mjs --key <private key> --release v2026.12.24`. `Layerholm-Setup.exe` of the same version has to lie next to the
  package; one call signs both and asks for the password once (`--without-setup` signs the package alone, then Windows offers no update on
  a click). Upload `layerholm.tar.gz`, `Layerholm-Setup.exe`, `layerholm-release.txt`, `layerholm-setup.txt` and the two `.sig` files to the
  release. A file that is rebuilt after signing has to be signed again.
- **Format:** `layerholm-release.txt` has the lines `layerholm-release 1`, `release=…`, `sha256=…`, `size=…`; the signature is
  `ssh-keygen -Y sign` with the namespace `layerholm-release`. It needs OpenSSH 8.1 or newer (added in 8.1, see
  openssh.org/txt/release-8.1). Debian 12 and Raspberry Pi OS (bookworm) ship 9.2, Ubuntu 22.04 ships 8.9 (package pages, read on
  2026-12-23).
- **Windows setup:** `layerholm-setup.txt` has the same four lines, the first is `layerholm-setup 1`, so neither file can stand in for the other.
  The helper checks the signature with Node itself (`release-signature.mjs`), because Windows may lack `ssh-keygen`. It also compares the product
  version of the setup with the release name (`VersionText` in `layerholm.iss`).
- **Changing the key:** `release-key.mjs <folder> --add` keeps the old line and adds the new one. Release that package signed with the
  OLD key, so installed helpers learn the new one. Later releases are signed with the new key; remove the old line when you stop
  supporting direct updates from before the change.
- **Key lost:** no signature, so installed helpers refuse new releases (nothing breaks, updating by hand works). Create a new key,
  release it, and tell users to run one update by hand: `install.sh` replaces the signers file of the helper.
- **Key stolen:** remove its line from `release-signers`, create a new key, publish a release and tell users in the release text to
  update **by hand** once (until then their helper still trusts the stolen key) or to switch the function off. Check the releases on
  GitHub and the access to the account.
- The helper reads the public release list; a draft or pre-release is refused.

### Update and rollback (`install.sh`, Windows setup)

For users the procedure is in `layerholm/INSTALLATION.md` (per way, „Aktualisieren“ and „Zurück zur vorigen Fassung“), details in `layerholm/OPERATION.md`. Here is the knowledge for whoever changes the script:

- **Folders next to `/opt/layerholm`:** `.new` (the unpacked new version before the swap), `.old` (the current one during the swap),
  `.previous` (the version before the last successful update, target of `--rollback`), `.failed` (the most recently discarded new version,
  every rollback overwrites it), `.service.old` (the previous service file), `.swap` (only while `--rollback` swaps).
- **Older folder names** (table `legacy/aliases-p1.tsv`, kind `dir-suffix`): only `--remove` still knows them, to delete them. A way back ends at
  v2026.12.26, and every script since then writes the names above. `shared/install-folders.txt` stays in the package: the scripts of v2026.12.26 to
  v2026.12.29 look for it after putting a version back.
- **No renaming:** `install.sh` renames neither data folders nor the gateway folder, user or files. A print folder mounted under its old name keeps
  being the folder of the share if `printfiles` links to it.
- **Switches:** `NO_PROBE=1` (probe off), `PROBE_SECONDS` (wait for the service, default 60), `STABLE_SECONDS` (observation in
  continuous operation, default 30, `0` = off), `HEALTH_HOST` (address for the check; `--rollback` now also sets it from `HOST=`).
- **Functions in the script:** `healthy` (service active and `/health` ok twice), `roll_back` (new version to `.failed`, journal to
  `/var/log/layerholm-update-fehler.log`, previous version back), `abort_rollback` (trap for the end of the SSH session), `same_version`
  (all program parts equal according to `diff -rq`: then `.previous` stays unchanged).
- **Limit:** The new `install.sh` writes the service file, `/etc/default/layerholm` and the Samba setting before the check. The
  rollback restores the service file from `.service.old`, the others not.
- **Windows:** `tools/windows/layerholm.iss` keeps the current version as `app.old`, creates the marker `app\.setup-running` (setup running)
  before copying and checks the service for 40 s. Until that check has passed, the version before it waits as `app.older`; afterwards one of the two
  goes: running the same setup again (same `VERSION`) keeps the older one as `app.old`. In silent mode the setup ends after a rollback with exit code 10, 11 or 12. The built setup ran in a Windows 11
  test VM (`tools/windows/setup-check.ps1`); continuous operation on Windows is untested.
- **Tests:** `tests/unit/install-swap.test.mjs` (plays through update and rollback with dummies, also under Git Bash) and
  `tests/unit/windows-setup.test.mjs` (source of the `.iss`). Trap: the assembled scripts are longer than the Windows command line
  (32,000 characters); the test therefore starts them through a file.
